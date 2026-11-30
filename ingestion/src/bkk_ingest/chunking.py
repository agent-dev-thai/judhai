"""Thai-aware chunking: split at headings, then pack word tokens into ~300–500 token chunks with overlap.

A chunk boundary always falls between two PyThaiNLP tokens, so no word is ever cut. Each chunk keeps
the heading path of the section it came from ("การแจ้งย้าย > เอกสารที่ต้องใช้").
"""

from dataclasses import dataclass

from pythainlp.tokenize import word_tokenize

from .extract import Section

TARGET_TOKENS = 400
MAX_TOKENS = 500
MIN_TOKENS = 300
OVERLAP_TOKENS = 50
PATH_SEPARATOR = " > "
# A chunk is normally 1,500 to 2,500 characters. Text the tokeniser cannot split (long codes, tables run
# together) can make one "word" enormous; the embedding model rejects inputs past its limit, so cap it.
MAX_CHARS = 3500


@dataclass
class Chunk:
    ordinal: int
    heading_path: str
    text: str
    token_count: int


def _is_word(token: str) -> bool:
    return bool(token.strip())


def _pieces(text: str) -> list[str]:
    """Tokens that join back to exactly `text`; whitespace is kept as its own tokens."""
    return word_tokenize(text, engine="newmm", keep_whitespace=True)


def _count(pieces: list[str]) -> int:
    return sum(1 for p in pieces if _is_word(p))


def windows(pieces: list[str]) -> list[list[str]]:
    """Split pieces into windows of at most MAX_TOKENS words, OVERLAP_TOKENS words shared between neighbours.

    Windows start and end on word pieces, so a boundary never falls inside a token.
    """
    words = [i for i, p in enumerate(pieces) if _is_word(p)]
    total = len(words)
    if total <= MAX_TOKENS:
        return [pieces]
    out: list[list[str]] = []
    start = 0
    while True:
        if total - start <= MAX_TOKENS:
            end = total
        else:
            end = start + TARGET_TOKENS
            # prefer a line break in the last 100 words of the window
            for k in range(end, start + MIN_TOKENS, -1):
                gap = "".join(pieces[words[k - 1] + 1 : words[k]])
                if "\n" in gap:
                    end = k
                    break
        out.append(pieces[words[start] : words[end - 1] + 1])
        if end >= total:
            return out
        start = end - OVERLAP_TOKENS


def chunk_sections(sections: list[Section]) -> list[Chunk]:
    """Each section (text under one heading path) is chunked on its own, so a chunk's heading path is
    always the real one. A short section becomes a short chunk rather than borrowing a neighbour's path."""
    chunks: list[Chunk] = []
    for section in sections:
        for window in windows(_pieces(section.text)):
            body = "".join(window).strip()
            for part in _within_limit(body):
                chunks.append(
                    Chunk(len(chunks), PATH_SEPARATOR.join(section.path), part, max(1, _count(_pieces(part))))
                )
    return chunks


def _within_limit(text: str) -> list[str]:
    """`text` as is when it fits; otherwise pieces of at most MAX_CHARS, cut at whitespace where there is any."""
    parts: list[str] = []
    while len(text) > MAX_CHARS:
        cut = text.rfind(" ", MAX_CHARS // 2, MAX_CHARS)
        newline = text.rfind("\n", MAX_CHARS // 2, MAX_CHARS)
        cut = max(cut, newline)
        if cut <= 0:
            cut = MAX_CHARS
        parts.append(text[:cut].strip())
        text = text[cut:].strip()
    if text:
        parts.append(text)
    return [part for part in parts if part]
