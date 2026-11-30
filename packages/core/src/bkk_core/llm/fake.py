"""Offline provider for tests and demo mode. Deterministic; makes no network calls."""

import hashlib
import math
from collections.abc import AsyncIterator, Callable
from typing import Any

from ..thai import tokenize
from .base import Role, SpendMeter

Handler = Callable[[str, str], dict[str, Any]]


def _from_schema(schema: dict[str, Any]) -> Any:
    """Smallest value that satisfies a JSON Schema, used when no handler is registered."""
    if "enum" in schema:
        return schema["enum"][0]
    kind = schema.get("type")
    if isinstance(kind, list):
        kind = next((k for k in kind if k != "null"), "null")
    if kind == "object":
        props = schema.get("properties", {})
        return {key: _from_schema(props[key]) for key in schema.get("required", list(props))}
    if kind == "array":
        return []
    if kind in ("number", "integer"):
        return 0
    if kind == "boolean":
        return False
    if kind == "null":
        return None
    return ""


class FakeLLM:
    name = "fake"

    def __init__(self) -> None:
        self.meter = SpendMeter()
        self._json: dict[str, Handler] = {}
        self._text: Callable[[str, list[dict[str, str]]], str] | None = None

    def on_json(self, schema_name: str, handler: Handler) -> None:
        """Script the reply for one kind of structured call."""
        self._json[schema_name] = handler

    def on_text(self, handler: Callable[[str, list[dict[str, str]]], str]) -> None:
        """Script streamed answers."""
        self._text = handler

    async def complete_json(
        self,
        *,
        role: Role,
        system: str,
        user: str,
        schema: dict[str, Any],
        schema_name: str,
        max_tokens: int = 2000,
    ) -> dict[str, Any]:
        self.meter.add("fake", 0, 0, 0.0)
        handler = self._json.get(schema_name)
        return handler(system, user) if handler else _from_schema(schema)

    async def stream_text(
        self, *, role: Role, system: str, messages: list[dict[str, str]], max_tokens: int = 2000
    ) -> AsyncIterator[str]:
        self.meter.add("fake", 0, 0, 0.0)
        text = self._text(system, messages) if self._text else ""
        for i in range(0, len(text), 12):
            yield text[i : i + 12]


class FakeEmbeddings:
    """Hashed bag-of-words vectors: texts that share words land close together."""

    name = "fake"

    def __init__(self, dim: int = 1024) -> None:
        self.dim = dim
        self.meter = SpendMeter()

    def _one(self, text: str) -> list[float]:
        vec = [0.0] * self.dim
        for token in tokenize(text.lower()) or [text]:
            digest = hashlib.sha256(token.encode("utf-8")).digest()
            for k in range(0, 8, 2):
                index = int.from_bytes(digest[k : k + 2], "big") % self.dim
                vec[index] += 1.0 if digest[8 + k] % 2 else -1.0
        norm = math.sqrt(sum(v * v for v in vec)) or 1.0
        return [v / norm for v in vec]

    async def embed(self, texts: list[str]) -> list[list[float]]:
        self.meter.add("fake", 0, 0, 0.0)
        return [self._one(t) for t in texts]
