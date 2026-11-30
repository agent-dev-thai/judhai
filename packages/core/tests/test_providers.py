"""Request shapes for the two real providers, checked with respx (no key, no network)."""

import json

import httpx
import pytest
import respx
from bkk_core.config import Settings
from bkk_core.llm import ProviderError
from bkk_core.llm.openai import OpenAIEmbeddings, OpenAILLM
from bkk_core.llm.openrouter import OpenRouterEmbeddings, OpenRouterLLM

SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": ["ok"],
    "properties": {"ok": {"type": "boolean"}},
}


def settings(**kw) -> Settings:
    base = dict(
        _env_file=None, openrouter_api_key="or-test", openai_api_key="oa-test", llm_model_id="main-model",
        llm_fast_model_id="fast-model", embedding_model_id="embed-model", embedding_dim=4,
    )  # fmt: skip
    return Settings(**{**base, **kw})


def chat_reply(content: str, cost: float | None = None) -> dict:
    usage = {"prompt_tokens": 100, "completion_tokens": 10}
    if cost is not None:
        usage["cost"] = cost
    return {"choices": [{"message": {"content": content}}], "usage": usage}


@respx.mock
async def test_openrouter_json_call_shape_and_reported_cost():
    route = respx.post("https://openrouter.ai/api/v1/chat/completions").respond(json=chat_reply('{"ok": true}', 0.0123))
    llm = OpenRouterLLM(settings())
    assert await llm.complete_json(role="fast", system="s", user="u", schema=SCHEMA, schema_name="x") == {"ok": True}
    body = json.loads(route.calls[0].request.content)
    assert route.calls[0].request.headers["authorization"] == "Bearer or-test"
    assert body["model"] == "fast-model" and body["max_tokens"] == 2000 and body["usage"] == {"include": True}
    assert body["response_format"]["json_schema"] == {"name": "x", "strict": True, "schema": SCHEMA}
    assert "temperature" not in body and "max_completion_tokens" not in body
    assert "reasoning_effort" not in body
    assert llm.meter.usd == pytest.approx(0.0123)


@respx.mock
async def test_openai_json_call_shape_and_table_price():
    route = respx.post("https://api.openai.com/v1/chat/completions").respond(json=chat_reply('{"ok": false}'))
    llm = OpenAILLM(settings(llm_fast_model_id="gpt-6-luna"))
    assert await llm.complete_json(role="fast", system="s", user="u", schema=SCHEMA, schema_name="x") == {"ok": False}
    body = json.loads(route.calls[0].request.content)
    assert route.calls[0].request.headers["authorization"] == "Bearer oa-test"
    assert body["model"] == "gpt-6-luna" and body["max_completion_tokens"] == 2000
    assert "max_tokens" not in body and "usage" not in body and "temperature" not in body
    assert body["reasoning_effort"] == "low"  # classification needs little thought
    assert llm.meter.usd == pytest.approx((100 * 0.10 + 10 * 0.50) / 1_000_000)


@respx.mock
async def test_openai_streaming_asks_for_usage_and_yields_text():
    sse = (
        'data: {"choices":[{"delta":{"content":"สวัส"}}]}\n\n'
        'data: {"choices":[{"delta":{"content":"ดี"}}]}\n\n'
        'data: {"choices":[],"usage":{"prompt_tokens":5,"completion_tokens":2}}\n\n'
        "data: [DONE]\n\n"
    )
    route = respx.post("https://api.openai.com/v1/chat/completions").respond(
        content=sse.encode(), headers={"content-type": "text/event-stream"}
    )
    llm = OpenAILLM(settings())
    parts = [p async for p in llm.stream_text(role="main", system="s", messages=[{"role": "user", "content": "hi"}])]
    body = json.loads(route.calls[0].request.content)
    assert "".join(parts) == "สวัสดี"
    assert (
        body["stream"] is True and body["stream_options"] == {"include_usage": True} and body["model"] == "main-model"
    )
    assert llm.meter.input_tokens == 5 and llm.meter.output_tokens == 2


@respx.mock
async def test_embeddings_dimensions_param_only_for_openai_and_length_is_checked():
    reply = {
        "data": [{"index": 1, "embedding": [0, 0, 0, 1]}, {"index": 0, "embedding": [1, 0, 0, 0]}],
        "usage": {"prompt_tokens": 7},
    }
    openai = respx.post("https://api.openai.com/v1/embeddings").respond(json=reply)
    openrouter = respx.post("https://openrouter.ai/api/v1/embeddings").respond(json=reply)
    assert await OpenAIEmbeddings(settings()).embed(["a", "b"]) == [[1, 0, 0, 0], [0, 0, 0, 1]]  # re-ordered by index
    assert json.loads(openai.calls[0].request.content) == {"model": "embed-model", "input": ["a", "b"], "dimensions": 4}
    await OpenRouterEmbeddings(settings()).embed(["a", "b"])
    assert "dimensions" not in json.loads(openrouter.calls[0].request.content)
    with pytest.raises(ProviderError, match="length 8"):
        await OpenAIEmbeddings(settings(embedding_dim=8)).embed(["a", "b"])


def test_missing_key_names_the_env_var():
    with pytest.raises(ProviderError, match="OPENAI_API_KEY is not set"):
        OpenAILLM(settings(openai_api_key=""))
    with pytest.raises(ProviderError, match="OPENROUTER_API_KEY is not set"):
        OpenRouterLLM(settings(openrouter_api_key=""))


@respx.mock
async def test_errors_never_echo_the_prompt_and_non_retryable_fails_fast():
    route = respx.post("https://api.openai.com/v1/chat/completions").mock(
        return_value=httpx.Response(400, json={"error": {"message": "bad request"}})
    )
    with pytest.raises(ProviderError) as info:
        await OpenAILLM(settings()).complete_json(
            role="fast", system="s", user="ข้อความลับของผู้ใช้", schema=SCHEMA, schema_name="x"
        )
    assert route.call_count == 1 and "ข้อความลับ" not in str(info.value)


@respx.mock
async def test_a_cut_off_reply_is_a_bad_output_with_the_reason_in_the_message():
    from bkk_core.llm import BadOutputError

    reply = {
        "choices": [{"message": {"content": ""}, "finish_reason": "length"}],
        "usage": {"prompt_tokens": 9, "completion_tokens": 400},
    }
    respx.post("https://api.openai.com/v1/chat/completions").respond(json=reply)
    with pytest.raises(BadOutputError, match="finish_reason=length, output_tokens=400, limit=400"):
        await OpenAILLM(settings()).complete_json(
            role="fast", system="s", user="u", schema=SCHEMA, schema_name="x", max_tokens=400
        )
