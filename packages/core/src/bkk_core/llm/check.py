"""`make check-models`: prove the configured key and model ids work before a long run.

Makes three tiny real calls (structured output on the fast model, a streamed reply on the main model,
one embedding) and prints what they cost. Never prints the key.
"""

import asyncio
import sys

from ..config import get_settings
from . import ProviderError, get_embedder, get_llm

SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": ["language", "is_question"],
    "properties": {"language": {"type": "string", "enum": ["th", "en", "other"]}, "is_question": {"type": "boolean"}},
}


async def main() -> int:
    settings = get_settings()
    print(f"provider: {settings.llm_provider}")
    if settings.llm_provider == "fake":
        print("fake provider: nothing to check. Set LLM_PROVIDER and a key in .env.")
        return 0
    wanted = {
        "main (answers)": settings.llm_model_id,
        "fast (routing, classification)": settings.llm_fast_model_id,
        "embeddings": settings.embedding_model_id,
    }
    try:
        llm, embedder = get_llm(), get_embedder()
    except ProviderError as exc:
        print(f"FAILED: {exc}")
        return 1
    failed = 0

    try:
        available = set(await llm.list_models())  # type: ignore[attr-defined]
        print(f"key accepted; {len(available)} models listed")
        for role, model in wanted.items():
            note = (
                "listed" if model in available else "not in the list (some providers list embedding models elsewhere)"
            )
            print(f"  {role:32s} {model}  [{note}]")
    except ProviderError as exc:
        failed += 1
        print(f"FAILED to list models: {exc}")

    try:
        out = await llm.complete_json(
            role="fast", system="Classify the user's text.", user="ต่อใบขับขี่ต้องใช้เอกสารอะไรบ้าง",
            schema=SCHEMA, schema_name="preflight", max_tokens=200,
        )  # fmt: skip
        print(f"fast model, structured output: ok {out}")
    except ProviderError as exc:
        failed += 1
        print(f"FAILED fast model: {exc}")

    try:
        text = ""
        async for part in llm.stream_text(
            role="main", system="Reply in Thai with one short sentence.",
            messages=[{"role": "user", "content": "สวัสดี"}], max_tokens=200,
        ):  # fmt: skip
            text += part
        print(
            f"main model, streaming: ok ({len(text)} characters)" if text.strip() else "FAILED main model: empty reply"
        )
        failed += 0 if text.strip() else 1
    except ProviderError as exc:
        failed += 1
        print(f"FAILED main model: {exc}")

    try:
        vectors = await embedder.embed(["การแจ้งย้ายที่อยู่ที่สำนักงานเขต"])
        print(f"embeddings: ok, {len(vectors[0])} dimensions (schema expects {settings.embedding_dim})")
    except ProviderError as exc:
        failed += 1
        print(f"FAILED embeddings: {exc}")

    spend = llm.meter.usd + embedder.meter.usd
    print(f"estimated cost of this check: ${spend:.4f}")
    print("ALL OK" if not failed else f"{failed} check(s) FAILED")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
