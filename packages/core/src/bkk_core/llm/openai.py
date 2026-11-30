"""OpenAI's own API (a platform key, `sk-...`). A ChatGPT or Codex sign-in is not an API key.

Prices are estimates taken from OpenRouter's listing of the same models on 2026-11-24, not from
OpenAI's price list. Check them before relying on MODEL_BUDGET_USD.
"""

from ..config import Settings
from .compat import CompatEmbeddings, CompatLLM, Flavor


def _flavor(settings: Settings) -> Flavor:
    return Flavor(
        name="openai",
        base_url=settings.openai_base_url,
        key_env="OPENAI_API_KEY",
        token_param="max_completion_tokens",
        usage_body={},  # usage is always returned
        stream_usage_body={"stream_options": {"include_usage": True}},
        send_dimensions=True,  # text-embedding-3-* can be cut to EMBEDDING_DIM
        prices={
            "gpt-6-luna": (0.10, 0.50),
            "gpt-6.1-terra": (1.0, 5.0),
            "gpt-6.2-sol": (2.0, 10.0),
            "text-embedding-3-small": (0.02, 0.0),
            "text-embedding-3-large": (0.13, 0.0),
        },
        # Classifying a page needs little thought. Measured 2026-11-27 on three indexed pages with
        # gpt-6-luna: "low" gave the same kind and district at 10-15% lower cost ("minimal" is refused).
        fast_reasoning_effort="low",
    )


class OpenAILLM(CompatLLM):
    def __init__(self, settings: Settings) -> None:
        super().__init__(settings, _flavor(settings), settings.openai_api_key)


class OpenAIEmbeddings(CompatEmbeddings):
    def __init__(self, settings: Settings) -> None:
        super().__init__(settings, _flavor(settings), settings.openai_api_key)
