import math

from bkk_core.llm.fake import FakeEmbeddings, FakeLLM
from bkk_core.thai import normalise, to_tsv_text, tokenize
from bkk_core.trust import host_of, is_gov_suffix


def test_gov_suffix_is_decided_by_suffix_only():
    assert is_gov_suffix("bangkok.go.th")
    assert is_gov_suffix("WWW.Bangkok.GO.TH.")
    assert not is_gov_suffix("mwa.co.th")
    assert not is_gov_suffix("go.th.example.com")
    assert not is_gov_suffix("bangkok-go.th")
    assert not is_gov_suffix("usa.gov")


def test_host_of_strips_www_and_port():
    assert host_of("https://www.Bangkok.go.th:443/path?q=1") == "bangkok.go.th"
    assert host_of("webportal.bangkok.go.th/bangna") == "webportal.bangkok.go.th"


def test_thai_tokenise_and_normalise():
    assert normalise("สำนักงาน​เขต   บางนา\n\n\n\nเปิด") == "สำนักงานเขต บางนา\n\nเปิด"
    tokens = tokenize("สำนักงานเขตบางนา เปิด 08:30")
    assert "สำนักงานเขต" in tokens or "สำนักงาน" in tokens
    assert all(t.strip() for t in tokens)
    assert to_tsv_text("ABC ทางเท้า") == to_tsv_text("abc ทางเท้า")


async def test_fake_embeddings_are_deterministic_unit_vectors_and_lexical():
    emb = FakeEmbeddings(1024)
    a, b, c = await emb.embed(["แจ้งย้ายที่อยู่ สำนักงานเขต", "ย้ายที่อยู่ ต้องแจ้งที่สำนักงานเขต", "ภาษีรถยนต์ประจำปี"])
    assert len(a) == 1024 and abs(math.sqrt(sum(x * x for x in a)) - 1) < 1e-9
    assert (await emb.embed(["แจ้งย้ายที่อยู่ สำนักงานเขต"]))[0] == a
    dot = lambda x, y: sum(i * j for i, j in zip(x, y, strict=True))
    assert dot(a, b) > dot(a, c)


async def test_fake_llm_handlers_and_schema_fallback():
    llm = FakeLLM()
    schema = {
        "type": "object",
        "required": ["kind", "n"],
        "properties": {"kind": {"enum": ["a", "b"]}, "n": {"type": "integer"}},
    }
    assert await llm.complete_json(role="fast", system="", user="", schema=schema, schema_name="x") == {
        "kind": "a",
        "n": 0,
    }
    llm.on_json("x", lambda system, user: {"kind": "b", "n": len(user)})
    assert (await llm.complete_json(role="fast", system="", user="hey", schema=schema, schema_name="x"))["n"] == 3
    llm.on_text(lambda system, messages: "สวัสดี " * 5)
    assert "".join([part async for part in llm.stream_text(role="main", system="", messages=[])]) == "สวัสดี " * 5


def test_normalise_drops_nul_and_other_control_characters():
    assert normalise("คู่มือ\x00ประชาชน\x07 ขั้นตอน\n\tเอกสาร") == "คู่มือประชาชน ขั้นตอน\nเอกสาร"
