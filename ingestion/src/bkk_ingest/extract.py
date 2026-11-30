"""Turn a fetched HTML page or PDF into title, heading sections, outgoing links and robots hints.

Everything read here is untrusted web content: it is only ever stored, chunked, or passed to a model
as quoted data. Titles are cleaned and length-limited before they are used as agency names.
"""

import io
import logging
import re
from dataclasses import dataclass, field

import pdfplumber
import trafilatura
from bkk_core.thai import normalise
from lxml import etree, html

from . import settings as S
from .urls import canonicalise

log = logging.getLogger(__name__)

_CONTROL = re.compile(r"[\x00-\x08\x0b-\x1f\x7f]")
_THAI = re.compile(r"[ก-๙]")
_LATIN = re.compile(r"[A-Za-z]")
_TITLE_SPLIT = re.compile(r"\s+[|\-–—:·•»]\s+|\s*[|•»]\s*")
_GENERIC_TITLES = {
    "หน้าแรก",
    "หน้าหลัก",
    "home",
    "homepage",
    "home page",
    "welcome",
    "index",
    "main",
    "ยินดีต้อนรับ",
    "untitled",
    "default",
    "เว็บไซต์",
}
_HEADING_TAGS = {"h1", "h2", "h3", "h4", "h5", "h6"}
MAX_TITLE_CHARS = 200
FALLBACK_BELOW_CHARS = 400  # trafilatura text shorter than this triggers the block-walk fallback


@dataclass
class Section:
    path: tuple[str, ...]  # heading path, outermost first
    text: str


@dataclass
class Link:
    url: str
    text: str


@dataclass
class Extracted:
    title: str = ""
    site_name: str = ""
    sections: list[Section] = field(default_factory=list)
    links: list[Link] = field(default_factory=list)
    visible_text: str = ""  # whole-page text, used by the evidence check
    noindex: bool = False
    nofollow: bool = False
    scanned_pdf: bool = False
    garbled_pdf: bool = False  # has a text layer, but it does not decode to readable text

    @property
    def text(self) -> str:
        """Whole main text with each new heading as its own line (used by the gates and the hash)."""
        parts: list[str] = []
        previous: tuple[str, ...] = ()
        for section in self.sections:
            if section.path and section.path != previous:
                parts.append(section.path[-1])
            previous = section.path
            if section.text:
                parts.append(section.text)
        return "\n\n".join(parts)


def clean_text(value: str, limit: int = MAX_TITLE_CHARS) -> str:
    return normalise(_CONTROL.sub(" ", value or "")).replace("\n", " ")[:limit].strip()


def split_name(title: str) -> tuple[str | None, str | None]:
    """Thai and English agency names from a page title such as "กรมการปกครอง | Department of ...".

    Returns only text that is literally in the title; generic words like "หน้าแรก" are dropped.
    """
    parts = [clean_text(p) for p in _TITLE_SPLIT.split(clean_text(title))]
    parts = [p for p in parts if p and p.lower() not in _GENERIC_TITLES and len(p) >= 3]
    thai = next((p for p in parts if _THAI.search(p)), None)
    english = next(
        (p for p in parts if not _THAI.search(p) and len(_LATIN.findall(p)) >= 4 and ".go.th" not in p.lower()),
        None,
    )
    return thai, english


def _robots_meta(tree: html.HtmlElement) -> tuple[bool, bool]:
    values = " ".join(
        (m.get("content") or "").lower()
        for m in tree.xpath("//meta[@name]")
        if (m.get("name") or "").lower() in ("robots", S.USER_AGENT_TOKEN)
    )
    return "noindex" in values or "none" in values, "nofollow" in values or "none" in values


def _links(tree: html.HtmlElement, page_url: str, drop_params: tuple[str, ...]) -> list[Link]:
    base_href = tree.xpath("string(//base/@href)")
    base = canonicalise(str(base_href), page_url) if base_href else page_url
    seen: set[str] = set()
    links: list[Link] = []
    for anchor in tree.xpath("//a[@href]"):
        rel = (anchor.get("rel") or "").lower()
        if "nofollow" in rel:
            continue
        url = canonicalise(anchor.get("href") or "", base or page_url, drop_params)
        if url is None or url in seen:
            continue
        seen.add(url)
        links.append(Link(url, clean_text(anchor.text_content(), 200)))
    return links


def _block_text(element: etree._Element) -> str:
    tag = element.tag
    if tag == "table":
        rows = []
        for row in element.iter("row"):
            cells = [clean_text("".join(c.itertext()), 2000) for c in row.iter("cell")]
            rows.append(" | ".join(c for c in cells if c))
        return "\n".join(r for r in rows if r)
    if tag == "list":
        items = [clean_text("".join(i.itertext()), 4000) for i in element.iter("item")]
        return "\n".join(f"- {i}" for i in items if i)
    return normalise("".join(element.itertext()))


def _sections_from_xml(xml: str) -> list[Section]:
    parser = etree.XMLParser(resolve_entities=False, no_network=True, recover=True)
    root = etree.fromstring(xml.encode("utf-8"), parser)
    if root is None:
        return []
    main = root.find("main")
    body = main if main is not None else root
    stack: list[tuple[int, str]] = []  # (level, heading)
    sections: list[Section] = []
    buffer: list[str] = []

    def flush() -> None:
        text = normalise("\n".join(buffer))
        if text:
            sections.append(Section(tuple(h for _, h in stack), text))
        buffer.clear()

    for element in body:
        if not isinstance(element.tag, str):
            continue
        if element.tag == "head":
            heading = clean_text("".join(element.itertext()))
            if not heading:
                continue
            flush()
            rend = (element.get("rend") or "h2").lower()
            level = int(rend[1]) if rend in _HEADING_TAGS else 2
            while stack and stack[-1][0] >= level:
                stack.pop()
            stack.append((level, heading))
        else:
            text = _block_text(element)
            if text:
                buffer.append(text)
    flush()
    return sections


_BOILERPLATE_TAGS = (
    "nav",
    "header",
    "footer",
    "aside",
    "form",
    "script",
    "style",
    "noscript",
    "template",
    "svg",
    "iframe",
    "button",
    "select",
)
_BOILERPLATE_HINT = re.compile(
    r"(^|[\s_-])(nav|navbar|menu|footer|header|breadcrumb|cookie|consent|sidebar|"
    r"social|share|banner|modal|popup)([\s_-]|$)",
    re.IGNORECASE,
)
_BLOCK_TAGS = {"p", "li", "td", "th", "dd", "dt", "pre", "blockquote", "address", "caption", "figcaption"}
_CONTAINER_TAGS = _BLOCK_TAGS | _HEADING_TAGS | {"div", "table", "ul", "ol", "section", "article"}


def _has_block_child(el: html.HtmlElement) -> bool:
    return any(isinstance(d.tag, str) and d.tag in _CONTAINER_TAGS for d in el.iterdescendants())


def _fallback_sections(tree: html.HtmlElement) -> list[Section]:
    """Plain block walk of <body> with nav, header, footer, menus and banners removed.

    Used only when trafilatura keeps less than the minimum text: it drops link-only blocks, which on
    Thai government contact pages are often the phone numbers themselves.
    """
    body = tree.find("body")
    if body is None:
        return []
    for bad in body.xpath(".//" + "|.//".join(_BOILERPLATE_TAGS)):
        bad.drop_tree()
    for el in body.xpath(".//*[@class or @id or @role]"):
        hint = f"{el.get('class', '')} {el.get('id', '')} {el.get('role', '')}"
        if el.getparent() is not None and (_BOILERPLATE_HINT.search(hint) or el.get("role") == "navigation"):
            el.drop_tree()
    stack: list[tuple[int, str]] = []
    sections: list[Section] = []
    buffer: list[str] = []

    def flush() -> None:
        text = normalise("\n".join(buffer))
        if text:
            sections.append(Section(tuple(h for _, h in stack), text))
        buffer.clear()

    for el in body.iter():
        if not isinstance(el.tag, str):
            continue
        tag = el.tag.lower()
        if tag in _HEADING_TAGS:
            heading = clean_text(el.text_content())
            if heading:
                flush()
                level = int(tag[1])
                while stack and stack[-1][0] >= level:
                    stack.pop()
                stack.append((level, heading))
        elif tag in _BLOCK_TAGS or (tag == "div" and not _has_block_child(el)):
            # a div with only inline content (e.g. <div><a href="tel:...">0-2221-2141</a></div>) is a block too
            if any(
                isinstance(x.tag, str) and (x.tag in _BLOCK_TAGS or x.tag == "div" and not _has_block_child(x))
                for x in el.iterancestors()
            ):
                continue  # already taken with its block ancestor
            text = clean_text(el.text_content(), 4000)
            if text:
                buffer.append(text)
    flush()
    return sections


# A page that is nothing but "go to the other page": <script>window.location = '/x'</script> or a meta
# refresh. The crawler runs no scripts, so without this the target is never found (eleven Bangkok district
# offices open this way).
_SCRIPT_REDIRECT = re.compile(
    r"""(?:window\.|document\.|top\.|self\.)?location(?:\.href)?\s*=\s*["']([^"'\s]{1,300})["']"""
    r"""|location\.(?:replace|assign)\(\s*["']([^"'\s]{1,300})["']"""
    r"""|http-equiv=["']?refresh["']?[^>]{0,40}?url\s*=\s*["']?([^"'\s>]{1,300})""",
    re.IGNORECASE,
)
REDIRECT_ONLY_BELOW_CHARS = 60  # visible text; a real page that also redirects somewhere is left alone


def redirect_target(body: bytes, visible: str, url: str, drop_params: tuple[str, ...] = ()) -> str | None:
    """Where a page with no content of its own sends the browser, as a canonical URL."""
    if len(visible) >= REDIRECT_ONLY_BELOW_CHARS or len(body) > 20_000:
        return None
    found = _SCRIPT_REDIRECT.search(body.decode("utf-8", errors="replace"))
    if not found:
        return None
    target = canonicalise(next(group for group in found.groups() if group), url, drop_params)
    return target if target and target != canonicalise(url, url, drop_params) else None


# Cookie and personal-data consent banners are in every page's HTML. On some sites (mea.or.th, 2026-11-27)
# the extractor took the banner as the main text, so every page looked the same and was dropped as a
# duplicate. They are removed before anything is read.
_CONSENT_TOKENS = ("cookie", "consent", "pdpa", "gdpr")
_CONSENT_XPATH = " | ".join(
    f"//*[self::div or self::section or self::aside or self::dialog or self::form]"
    f"[contains(translate(@id, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz'), '{token}')"
    f" or contains(translate(@class, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz'), '{token}')]"
    for token in _CONSENT_TOKENS
)


def _load_without_banners(body: bytes) -> html.HtmlElement | None:
    tree = trafilatura.load_html(body)
    if tree is not None:
        for banner in tree.xpath(_CONSENT_XPATH):
            if banner.getparent() is not None and banner.tag != "body":
                banner.drop_tree()
    return tree


def extract_html(body: bytes, url: str, drop_params: tuple[str, ...] = ()) -> Extracted:
    tree = _load_without_banners(body)
    if tree is None:
        # Too little markup to parse; a bare script redirect is exactly that.
        target = redirect_target(body, "", url, drop_params)
        return Extracted(links=[Link(target, "redirect")] if target else [])
    noindex, nofollow = _robots_meta(tree)
    title = clean_text(str(tree.xpath("string(//title)")))
    site_name = clean_text(str(tree.xpath("string(//meta[@property='og:site_name']/@content)")))
    if not title:
        title = clean_text(str(tree.xpath("string(//h1)")))
    links = [] if nofollow else _links(tree, url, drop_params)
    body_el = tree.find("body")
    visible = ""
    if body_el is not None:
        for bad in body_el.xpath(".//script|.//style|.//noscript|.//template"):
            bad.drop_tree()
        visible = normalise(body_el.text_content())
    if not nofollow and not links:
        target = redirect_target(body, visible, url, drop_params)
        if target:
            links = [Link(target, "redirect")]
    xml = trafilatura.extract(
        _load_without_banners(body),
        url=url,
        output_format="xml",
        include_tables=True,
        include_formatting=True,
        include_comments=False,
        include_images=False,
        include_links=False,
        favor_recall=True,
    )
    sections = _sections_from_xml(xml) if xml else []
    if sum(len(sec.text) for sec in sections) < FALLBACK_BELOW_CHARS:
        fallback_tree = _load_without_banners(body)
        fallback = _fallback_sections(fallback_tree) if fallback_tree is not None else []
        # Prefer the block walk when it is longer, or when it found headings that trafilatura flattened
        # (trafilatura then also tends to keep the nav menu as the first paragraph).
        longer = sum(len(x.text) for x in fallback) > sum(len(x.text) for x in sections)
        structured = any(x.path for x in fallback) and not any(x.path for x in sections)
        if fallback and (longer or structured):
            sections = fallback
    return Extracted(title, site_name, sections, links, visible, noindex, nofollow)


# Thai PDFs often lose the vowel sara am: "น้ำ" comes out as "น้ า", "ดำเนิน" as "ด าเนิน". A Thai word
# never starts with "า", so a space before it (after a consonant, with or without a tone mark) is always
# this artefact and can be repaired safely.
_BROKEN_SARA_AM = re.compile("([\u0e01-\u0e2e][\u0e48-\u0e4b]?)[ \t]+\u0e32")


# Thai fonts carry alternative drawings of vowels and tone marks (lower, or shifted left, to sit well on a
# tall or a short letter) at private-use code points, and many PDFs give those code points as the text:
# "ข\uf70bอมูล" for "ข้อมูล". A search for the word never matches that. Map each back to the real character.
# U+F700–F71A is the Windows Thai set; every code that occurs in the index (2026-11-25) was checked
# against the words around it. U+F88A–F898 is the older Mac set, in threes per mark: F88B, F88E and F897
# were checked the same way, the rest follow the set's layout.
_THAI_GLYPH_VARIANTS = str.maketrans(
    {
        0xF700: "\u0e10",  # ฐ without its lower part
        0xF701: "\u0e34",
        0xF702: "\u0e35",
        0xF703: "\u0e36",
        0xF704: "\u0e37",
        **{
            code: mark
            for base in (0xF705, 0xF70A, 0xF713)
            for code, mark in zip(range(base, base + 5), "\u0e48\u0e49\u0e4a\u0e4b\u0e4c", strict=True)
        },
        0xF70F: "\u0e0d",  # ญ without its lower part
        0xF710: "\u0e31",
        0xF711: "\u0e4d",
        0xF712: "\u0e47",
        0xF718: "\u0e38",
        0xF719: "\u0e39",
        0xF71A: "\u0e3a",
        **{
            base + i: mark
            for base, mark in zip(range(0xF88A, 0xF899, 3), "\u0e48\u0e49\u0e4a\u0e4b\u0e4c", strict=True)
            for i in range(3)
        },
    }
)


def restore_thai_glyph_variants(text: str) -> str:
    return text.translate(_THAI_GLYPH_VARIANTS)


def repair_thai_pdf_text(text: str) -> str:
    return _BROKEN_SARA_AM.sub("\\1\u0e33", restore_thai_glyph_variants(text))


# Older Thai PDFs store text as single bytes in the Thai code page with no note of which code page it is,
# so it is read as Western European: "คู่มือ" comes out as "¤Ù‹Á×Í". Every byte still maps to one Thai
# character, so the text can be recovered exactly. Bytes 0x80–0x9F are the same glyph variants as U+F700
# and up (see above), in the same order.
_THAI_BYTES: dict[int, str] = {b: bytes([b]).decode("tis-620") for b in [*range(0xA1, 0xDB), *range(0xDF, 0xFC)]}
_THAI_BYTES.update(
    {
        0x80: "\u0e10",
        0x81: "\u0e34",
        0x82: "\u0e35",
        0x83: "\u0e36",
        0x84: "\u0e37",
        **{base + i: mark for base in (0x86, 0x8B, 0x9B) for i, mark in enumerate("\u0e48\u0e49\u0e4a\u0e4b\u0e4c")},
        0x90: "\u0e0d",
        0x98: "\u0e31",
        0x99: "\u0e4d",
        0x9A: "\u0e47",
        0xDE: "\u0e0d",  # ญ: its own byte, 0xAD, is the soft hyphen in Western code pages, so fonts move it here
        0xFC: "\u0e38",
        0xFD: "\u0e39",
        0xFE: "\u0e3a",
    }
)


def _byte_of(char: str) -> int | None:
    """The single byte this character stands for when Thai bytes were read as Western European."""
    code = ord(char)
    if code <= 0xFF:
        return code
    try:
        return char.encode("cp1252")[0]  # 0x80–0x9F come out as "‹", "˜", "™" and the like
    except UnicodeEncodeError:
        return None


def recover_thai_read_as_latin(text: str) -> str:
    """Thai text that was decoded as Western European, turned back into Thai. Other text is returned as is."""
    solid = [c for c in text if not c.isspace()]
    accented = sum(1 for c in solid if 0xA1 <= ord(c) <= 0xFB)
    thai = sum(1 for c in solid if "\u0e00" <= c <= "\u0e7f")
    if len(solid) < 200 or accented < 0.3 * len(solid) or thai > 0.1 * accented:
        return text
    out = []
    for char in text:
        byte = _byte_of(char) if ord(char) >= 0x80 else None
        out.append(_THAI_BYTES.get(byte, char) if byte is not None else char)
    return "".join(out)


# pdfplumber writes "(cid:31)" for a glyph the PDF gives no character for. A font with no character map
# yields pages of them, or of unrelated symbols; that text is useless to search and to a model.
_CID = re.compile(r"\(cid:\d+\)")
_LEADERS = re.compile(r"[.…_\-·•]{3,}")  # the dotted lines of a form to fill in are not a sign of anything
_EXPECTED = re.compile(r"[0-9A-Za-z\u0E00-\u0E7F.,;:()\[\]/\-–—'\"“”‘’…_•·%+]")
# Measured on the 2,439 documents indexed on 2026-11-25: readable PDFs score at most 0.09 on either
# measure (forms and tables included); the unreadable ones score 0.28 to 0.81.
GARBLED_SHARE = 0.20
# A scanned Thai page with a bad text layer reads as Latin letters that are not words ("I ri fifflm q fi
# UVI"). Real English has the commonest words in it; these files have almost none.
_LATIN_WORD = re.compile(r"[A-Za-z]+")
_COMMON_ENGLISH = frozenset("the of and to in for is on by with or be as at this that from are an not".split())
COMMON_WORD_SHARE = 0.03
FRAGMENT_SHARE = 0.30


def looks_garbled(text: str) -> bool:
    """True when extracted PDF text is mostly glyph codes or stray symbols rather than Thai or Latin text."""
    codes = len(_CID.findall(text))
    rest = re.sub(r"\s+", "", _LEADERS.sub("", _CID.sub("", text)))
    if codes + len(rest) < 200:
        return False  # too little to judge; the scanned-PDF rule deals with near-empty files
    if codes / (codes + len(rest)) > GARBLED_SHARE:
        return True
    words = _LATIN_WORD.findall(text)
    thai = sum(1 for char in rest if "\u0e00" <= char <= "\u0e7f")
    if len(words) >= 80 and thai < 0.05 * len(rest):
        common = sum(1 for word in words if word.lower() in _COMMON_ENGLISH)
        # ...and are full of fragments: one- and two-letter pieces, capitals in the middle ("vniLi").
        # A terse English table has few common words too, but its words are whole.
        fragments = sum(1 for word in words if len(word) <= 2 or (not word.isupper() and not word[1:].islower()))
        if common / len(words) < COMMON_WORD_SHARE and fragments / len(words) > FRAGMENT_SHARE:
            return True
    return bool(rest) and (len(rest) - len(_EXPECTED.findall(rest))) / len(rest) > GARBLED_SHARE


def extract_pdf(body: bytes, url: str, min_chars: int) -> Extracted:
    """Text layer only. A PDF with (almost) no text layer is a scan: OCR is out of scope."""
    texts: list[str] = []
    title = ""
    try:
        with pdfplumber.open(io.BytesIO(body)) as pdf:
            title = clean_text(str((pdf.metadata or {}).get("Title") or ""))
            pages = pdf.pages[: S.MAX_PDF_PAGES]
            for page in pages:
                texts.append(page.extract_text() or "")
            page_count = len(pages)
    except Exception as exc:  # pdfplumber raises many types on broken files
        log.info("pdf unreadable %s: %s", url, type(exc).__name__)
        return Extracted(scanned_pdf=True)
    raw = recover_thai_read_as_latin("\n\n".join(texts))
    if looks_garbled(raw):
        return Extracted(title=title, garbled_pdf=True)
    text = normalise(repair_thai_pdf_text(_CID.sub("", raw)))
    if len(text) < max(min_chars, 20 * page_count):
        return Extracted(title=title, scanned_pdf=True)
    if not title:
        title = clean_text(url.rsplit("/", 1)[-1])
    return Extracted(title=title, sections=[Section((), text)], visible_text=text)
