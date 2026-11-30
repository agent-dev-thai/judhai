"""Chat and embeddings over an OpenAI-compatible HTTP API. OpenRouter and OpenAI both speak it;
the few differences between them live in `Flavor`.

Prices are USD per 1M tokens and only feed the spend estimate that stops ingestion at
MODEL_BUDGET_USD. A model missing from the table counts as $0, and a warning is logged once.
"""

import asyncio
import json
import logging
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Any

import httpx

from ..config import Settings
from .base import BadOutputError, ProviderError, Role, SpendMeter

log = logging.getLogger(__name__)
RETRY_STATUS = {408, 409, 429, 500, 502, 503, 504, 529}


@dataclass(frozen=True)
class Flavor:
    name: str
    base_url: str
    key_env: str  # shown in the error when the key is missing
    token_param: str  # request field that caps output tokens
    usage_body: dict[str, Any]  # asks a non-streaming call to report usage (and cost, where offered)
    stream_usage_body: dict[str, Any]  # the same for a streaming call
    send_dimensions: bool  # send `dimensions` with embedding requests
    prices: dict[str, tuple[float, float]] = field(default_factory=dict)
    fast_reasoning_effort: str | None = None  # sent with JSON calls from the fast model (classification)


class _Client:
    def __init__(self, settings: Settings, flavor: Flavor, api_key: str) -> None:
        if not api_key:
            raise ProviderError(f"{flavor.key_env} is not set")
        self.settings = settings
        self.flavor = flavor
        self.name = flavor.name
        self.meter = SpendMeter()
        self._unpriced: set[str] = set()
        self.http = httpx.AsyncClient(
            base_url=flavor.base_url,
            headers={"Authorization": f"Bearer {api_key}"},
            timeout=httpx.Timeout(120.0, connect=15.0),
        )

    def _cost(self, model: str, input_tokens: int, output_tokens: int, reported: float | None) -> float:
        if reported is not None:
            return float(reported)
        if model not in self.flavor.prices:
            if model not in self._unpriced:
                self._unpriced.add(model)
                log.warning("no price for %s: its spend counts as $0, so MODEL_BUDGET_USD will not stop it", model)
            return 0.0
        price_in, price_out = self.flavor.prices[model]
        return (input_tokens * price_in + output_tokens * price_out) / 1_000_000

    async def _post(self, path: str, body: dict[str, Any], attempts: int = 4) -> dict[str, Any]:
        delay = 1.0
        for attempt in range(1, attempts + 1):
            try:
                response = await self.http.post(path, json=body)
            except httpx.HTTPError as exc:
                if attempt == attempts:
                    raise ProviderError(f"{path}: network error {type(exc).__name__}") from exc
            else:
                if response.status_code < 300:
                    data = response.json()
                    if "error" in data:
                        raise ProviderError(f"{path}: {str(data['error'])[:200]}")
                    return data
                if response.status_code not in RETRY_STATUS or attempt == attempts:
                    raise ProviderError(f"{path}: HTTP {response.status_code} {' '.join(response.text.split())[:300]}")
            await asyncio.sleep(delay)
            delay *= 2
        raise ProviderError(f"{path}: gave up")

    async def list_models(self) -> list[str]:
        """Model ids this key can use. For the preflight check."""
        response = await self.http.get("/models")
        if response.status_code >= 300:
            raise ProviderError(f"/models: HTTP {response.status_code} {response.text[:200]}")
        return sorted(str(m.get("id")) for m in response.json().get("data", []))

    async def aclose(self) -> None:
        await self.http.aclose()


class CompatLLM(_Client):
    def _model(self, role: Role) -> str:
        return self.settings.llm_model_id if role == "main" else self.settings.llm_fast_model_id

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
        model = self._model(role)
        data = await self._post(
            "/chat/completions",
            {
                "model": model,
                self.flavor.token_param: max_tokens,
                "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
                "response_format": {
                    "type": "json_schema",
                    "json_schema": {"name": schema_name, "strict": True, "schema": schema},
                },
                **self.flavor.usage_body,
                **(
                    {"reasoning_effort": self.flavor.fast_reasoning_effort}
                    if role == "fast" and self.flavor.fast_reasoning_effort
                    else {}
                ),
            },
        )
        usage = data.get("usage") or {}
        tokens_in, tokens_out = usage.get("prompt_tokens", 0), usage.get("completion_tokens", 0)
        self.meter.add(model, tokens_in, tokens_out, self._cost(model, tokens_in, tokens_out, usage.get("cost")))
        choice = (data.get("choices") or [{}])[0]
        content = choice.get("message", {}).get("content") or ""
        try:
            parsed = json.loads(content)
        except json.JSONDecodeError as exc:
            # finish_reason "length" means the token limit was used up (reasoning counts toward it).
            raise BadOutputError(
                f"{schema_name}: model did not return JSON "
                f"(finish_reason={choice.get('finish_reason')}, output_tokens={tokens_out}, limit={max_tokens})"
            ) from exc
        if not isinstance(parsed, dict):
            raise BadOutputError(f"{schema_name}: model returned {type(parsed).__name__}, expected object")
        return parsed

    async def stream_text(
        self, *, role: Role, system: str, messages: list[dict[str, str]], max_tokens: int = 2000
    ) -> AsyncIterator[str]:
        model = self._model(role)
        body = {
            "model": model,
            self.flavor.token_param: max_tokens,
            "stream": True,
            "messages": [{"role": "system", "content": system}, *messages],
            **self.flavor.stream_usage_body,
        }
        async with self.http.stream("POST", "/chat/completions", json=body) as response:
            if response.status_code >= 300:
                await response.aread()
                raise ProviderError(f"/chat/completions: HTTP {response.status_code} {response.text[:200]}")
            async for line in response.aiter_lines():
                if not line.startswith("data:"):
                    continue
                payload = line[5:].strip()
                if payload == "[DONE]":
                    break
                try:
                    event = json.loads(payload)
                except json.JSONDecodeError:
                    continue
                if "error" in event:
                    raise ProviderError(f"/chat/completions: {str(event['error'])[:200]}")
                usage = event.get("usage")
                if usage:
                    tokens_in, tokens_out = usage.get("prompt_tokens", 0), usage.get("completion_tokens", 0)
                    self.meter.add(
                        model, tokens_in, tokens_out, self._cost(model, tokens_in, tokens_out, usage.get("cost"))
                    )
                delta = (event.get("choices") or [{}])[0].get("delta", {}).get("content")
                if delta:
                    yield delta


class CompatEmbeddings(_Client):
    def __init__(self, settings: Settings, flavor: Flavor, api_key: str) -> None:
        super().__init__(settings, flavor, api_key)
        self.dim = settings.embedding_dim

    async def embed(self, texts: list[str]) -> list[list[float]]:
        if not texts:
            return []
        model = self.settings.embedding_model_id
        body: dict[str, Any] = {"model": model, "input": texts}
        if self.flavor.send_dimensions:
            body["dimensions"] = self.dim
        data = await self._post("/embeddings", body)
        rows = sorted(data.get("data") or [], key=lambda row: row.get("index", 0))
        vectors = [row["embedding"] for row in rows]
        if len(vectors) != len(texts) or any(len(v) != self.dim for v in vectors):
            got = len(vectors[0]) if vectors else 0
            raise ProviderError(
                f"/embeddings: expected {len(texts)} vectors of length {self.dim}, got {len(vectors)} of length {got}"
            )
        usage = data.get("usage") or {}
        tokens = usage.get("prompt_tokens") or usage.get("total_tokens") or 0
        self.meter.add(model, tokens, 0, self._cost(model, tokens, 0, usage.get("cost")))
        return vectors
