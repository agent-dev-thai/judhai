"""Thai word tokenising shared by indexing and search, so both sides split text the same way."""

import re
import unicodedata

from pythainlp.tokenize import word_tokenize

_ZERO_WIDTH = re.compile("[​‌‍⁠﻿]")
_CONTROL = re.compile("[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")  # keeps tab, newline and carriage return
_SPACE = re.compile(r"[ \t ]+")
_KEEP = re.compile(r"[0-9A-Za-z฀-๿]")


def normalise(text: str) -> str:
    """Unicode NFC; zero-width and control characters removed; runs of spaces collapsed.

    Control characters matter: some PDFs carry NUL bytes in their text layer, and Postgres refuses them.
    """
    text = _CONTROL.sub("", _ZERO_WIDTH.sub("", unicodedata.normalize("NFC", text)))
    lines = [_SPACE.sub(" ", line).strip() for line in text.splitlines()]
    return re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()


def tokenize(text: str) -> list[str]:
    """Word tokens (Thai dictionary segmentation), whitespace and punctuation dropped."""
    return [t.strip() for t in word_tokenize(text, engine="newmm", keep_whitespace=False) if _KEEP.search(t)]


def to_tsv_text(text: str) -> str:
    """Tokens joined by spaces and lower-cased, for Postgres `to_tsvector('simple', ...)`."""
    return " ".join(tokenize(text)).lower()
