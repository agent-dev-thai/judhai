"""Pick the model providers from settings."""

from functools import lru_cache

from ..config import get_settings
from .base import BadOutputError, EmbeddingProvider, LLMProvider, ProviderError, Role, SpendMeter
from .fake import FakeEmbeddings, FakeLLM

__all__ = [
    "BadOutputError",
    "EmbeddingProvider",
    "FakeEmbeddings",
    "FakeLLM",
    "LLMProvider",
    "ProviderError",
    "Role",
    "SpendMeter",
    "get_embedder",
    "get_llm",
]


@lru_cache
def get_llm() -> LLMProvider:
    settings = get_settings()
    if settings.llm_provider == "openrouter":
        from .openrouter import OpenRouterLLM

        return OpenRouterLLM(settings)
    if settings.llm_provider == "openai":
        from .openai import OpenAILLM

        return OpenAILLM(settings)
    if settings.llm_provider == "fake":
        return FakeLLM()
    raise ProviderError(f"Unknown LLM_PROVIDER: {settings.llm_provider!r} (use openrouter, openai or fake)")


@lru_cache
def get_embedder() -> EmbeddingProvider:
    settings = get_settings()
    if settings.llm_provider == "openrouter":
        from .openrouter import OpenRouterEmbeddings

        return OpenRouterEmbeddings(settings)
    if settings.llm_provider == "openai":
        from .openai import OpenAIEmbeddings

        return OpenAIEmbeddings(settings)
    if settings.llm_provider == "fake":
        return FakeEmbeddings(settings.embedding_dim)
    raise ProviderError(f"Unknown LLM_PROVIDER: {settings.llm_provider!r} (use openrouter, openai or fake)")
