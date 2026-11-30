"""`bkk-ingest seed`: apply the schema and load data/ into the database. Safe to run again."""

import json
from typing import Any

import yaml
from bkk_core import db
from bkk_core.config import repo_root
from bkk_core.trust import is_gov_suffix


async def load_domains() -> tuple[int, int]:
    """Upsert data/domains.yaml into `domains`. Returns (loaded, skipped)."""
    path = repo_root() / "data" / "domains.yaml"
    entries: list[dict[str, Any]] = (yaml.safe_load(path.read_text(encoding="utf-8")) or {}).get("domains") or []
    loaded = skipped = 0
    async with db.connection() as conn:
        for entry in entries:
            domain = str(entry.get("domain", "")).lower()
            tier = entry.get("tier")
            # A T1 entry must really be under .go.th; a T2 entry must carry checked evidence.
            evidence = entry.get("evidence") or []
            checked = any(item.get("check") == "passed" for item in evidence)
            if not domain or (tier == "T1" and not is_gov_suffix(domain)) or (tier == "T2" and not checked):
                skipped += 1
                continue
            await conn.execute(
                """
                insert into domains (domain, tier, status, agency_id, name_th, name_en, name_en_source,
                                     level, scope, crawl_tier, evidence, verified_by, verified_at)
                values (%(domain)s, %(tier)s, %(status)s, %(agency_id)s, %(name_th)s, %(name_en)s,
                        %(name_en_source)s, %(level)s, %(scope)s, %(crawl_tier)s, %(evidence)s,
                        %(verified_by)s, %(verified_at)s)
                on conflict (domain) do update set
                  tier = excluded.tier,
                  -- a domain flagged while crawling stays flagged: the file may be older than the flag
                  status = case when domains.status = 'flagged' then 'flagged' else excluded.status end,
                  agency_id = excluded.agency_id,
                  name_th = excluded.name_th, name_en = excluded.name_en,
                  name_en_source = excluded.name_en_source, level = excluded.level, scope = excluded.scope,
                  crawl_tier = excluded.crawl_tier, evidence = excluded.evidence,
                  verified_by = excluded.verified_by, verified_at = excluded.verified_at
                """,
                {
                    "domain": domain,
                    "tier": tier,
                    "status": entry.get("status", "needs_review"),
                    "agency_id": entry.get("agency_id"),
                    "name_th": entry.get("name_th"),
                    "name_en": entry.get("name_en"),
                    "name_en_source": entry.get("name_en_source"),
                    "level": entry.get("level"),
                    "scope": entry.get("scope", "national"),
                    "crawl_tier": entry.get("crawl_tier", "C"),
                    "evidence": json.dumps(evidence, ensure_ascii=False, default=str),
                    "verified_by": entry.get("verified_by"),
                    "verified_at": entry.get("verified_at"),
                },
            )
            loaded += 1
    return loaded, skipped


async def run() -> int:
    await db.apply_schema()
    print("schema: applied")
    loaded, skipped = await load_domains()
    print(f"domains: {loaded} loaded, {skipped} skipped (failed the trust check)")
    # TODO(phase 3, phase 4): districts.json, jurisdiction.yaml, mock_cases.json.
    await db.close_pool()
    return 0
