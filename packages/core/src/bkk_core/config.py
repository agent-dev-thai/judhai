"""Settings read from the environment and the repo-root `.env` file."""

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


def _find_env_file() -> str | None:
    for folder in [Path.cwd(), *Path.cwd().parents]:
        candidate = folder / ".env"
        if candidate.is_file():
            return str(candidate)
    return None


def repo_root() -> Path:
    """The folder that holds `data/` and `infra/`."""
    for folder in [Path.cwd(), *Path.cwd().parents]:
        if (folder / "infra" / "schema.sql").is_file():
            return folder
    return Path.cwd()


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=_find_env_file(), extra="ignore")

    # models
    llm_provider: str = "fake"  # openrouter | openai | fake
    openrouter_api_key: str = ""
    openai_api_key: str = ""
    openai_base_url: str = "https://api.openai.com/v1"
    llm_model_id: str = "anthropic/claude-opus-5.5"
    llm_fast_model_id: str = "anthropic/claude-haiku-5.5"
    embedding_model_id: str = "baai/bge-m3"
    embedding_dim: int = 1024
    model_budget_usd: float = 20.0

    # database
    database_url: str = "postgresql://bkk:bkk@localhost:5433/bkk"

    # search and answers
    stale_days: int = 30
    similarity_threshold: float = 0.35
    hybrid_search: bool = True
    intent_min_confidence: float = 0.6

    # crawler
    crawler_contact: str = ""
    crawl_concurrency: int = 16
    max_total_pages: int = 50000


@lru_cache
def get_settings() -> Settings:
    return Settings()
