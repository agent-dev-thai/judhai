"""Provider interfaces. Callers depend on these, never on a vendor SDK."""

from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Any, Literal, Protocol

Role = Literal["main", "fast"]


@dataclass
class SpendMeter:
    """Running estimate of model spend in USD, used to stop ingestion at MODEL_BUDGET_USD."""

    usd: float = 0.0
    calls: int = 0
    input_tokens: int = 0
    output_tokens: int = 0
    by_model: dict[str, float] = field(default_factory=dict)

    def add(self, model: str, input_tokens: int, output_tokens: int, usd: float) -> None:
        self.calls += 1
        self.input_tokens += input_tokens
        self.output_tokens += output_tokens
        self.usd += usd
        self.by_model[model] = self.by_model.get(model, 0.0) + usd


class LLMProvider(Protocol):
    name: str
    meter: SpendMeter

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
        """One call that returns an object matching `schema` (JSON Schema)."""
        ...

    def stream_text(
        self, *, role: Role, system: str, messages: list[dict[str, str]], max_tokens: int = 2000
    ) -> AsyncIterator[str]:
        """Stream answer text. `messages` are `{role: user|assistant, content: str}`."""
        ...


class EmbeddingProvider(Protocol):
    name: str
    dim: int
    meter: SpendMeter

    async def embed(self, texts: list[str]) -> list[list[float]]:
        """One vector of length `dim` per input text, in order."""
        ...


class ProviderError(RuntimeError):
    """A model call failed after retries. The message never contains the prompt."""


class BadOutputError(ProviderError):
    """The provider answered, but the reply cannot be used (empty, cut off, or not the asked-for JSON).

    A problem with one input, not with the provider: callers should fail that item and carry on.
    """
