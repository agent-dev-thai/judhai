"""OpenRouter: one key for chat and embeddings. Prices are its public listing on 2026-11-24."""

from ..config import Settings
from .compat import CompatEmbeddings, CompatLLM, Flavor

OPENROUTER = Flavor(
    name="openrouter",
    base_url="https://openrouter.ai/api/v1",
    key_env="OPENROUTER_API_KEY",
    token_param="max_tokens",
    usage_body={"usage": {"include": True}},
    stream_usage_body={"usage": {"include": True}},
    send_dimensions=False,
    prices={
        "anthropic/claude-opus-5.5": (4.0, 20.0),
        "anthropic/claude-haiku-5.5": (0.10, 0.50),
        "baai/bge-m3": (0.01, 0.0),
    },
)


class OpenRouterLLM(CompatLLM):
    def __init__(self, settings: Settings) -> None:
        super().__init__(settings, OPENROUTER, settings.openrouter_api_key)


class OpenRouterEmbeddings(CompatEmbeddings):
    def __init__(self, settings: Settings) -> None:
        super().__init__(settings, OPENROUTER, settings.openrouter_api_key)
