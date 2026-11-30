# Plan agent: one situation in, an ordered plan out

Status: approved in chat 2026-11-29 · for the 2026-11-30 demo · branch `feat/care-plan-agent`

## Why

The owner wants the assistant to help people get a real job done, not only answer one question. The persona is a working adult over 30 who looks after a home, children and ageing parents, has little time, and takes leave to visit offices. Their pain is not finding an answer; it is not knowing **what to do first**, so they go back to offices several times.

Asked today, "แม่ป่วยเส้นเลือดสมอง ใกล้ออกจาก รพ. ต้องดูแลที่บ้าน ต้องทำอะไรบ้าง" gets one search (one `query_th`), at most 5 sources that all cluster on bed-bound care (nhso, healthmap), half the reply as uncited guidance, no ordering and no question back. The index does hold pages for the other tasks (nhso.go.th 159 docs, disability card 43, old-age allowance 40, rd.go.th 284).

## Goal

For a message that describes a life situation needing several services, the assistant:

1. asks at most one short question back when the answer changes the plan (for example which health scheme the parent uses);
2. splits the situation into 3–6 tasks and searches each one separately, showing the searches as they run;
3. writes one plan, grouped by when to do each step, every step cited where the index supports it, and says when one document is needed by several steps so it is got first.

Demo scenario: the stroke-care question above, then the existing report flow ("ทางเท้าหน้าบ้านทรุด รถเข็นแม่ผ่านไม่ได้").

## Non-goals and anti-goals

- No submission to any government system, no forms filled, no personal data asked for or kept (principle 7 stands).
- No new visual design: only blocks already in the design kit (C25 searching, C32 clarify-pick) and the existing answer layout.
- Calendar export and print are cut for time; sharing uses the existing share action (the phone share sheet includes LINE).
- Voice mode and LINE do not get the plan flow; a plan message there is answered as an ordinary question.
  Changed 2026-11-29: LINE gets the plan as text (decision 22); only voice answers as an ordinary question.
- Anti-goal: the plan flow must never make the demo worse. Any failure in planning falls back to the ordinary answer.

## Approaches considered

| Approach | Trade-off | Verdict |
| --- | --- | --- |
| **A. Planner, then parallel retrieval, then the existing answer writer with a plan format** | Reuses the citation, guidance, sources and rendering code that already work; new code is small and server-side | **Chosen** |
| B. Tool-calling agent loop (model decides searches step by step) | More "agentic", but slower (sequential model turns), harder to stream into the existing parts, new failure modes on demo eve | Rejected for the demo; a roadmap item |
| C. New structured plan card (JSON plan → new block) | Nicest output, but needs a new design-kit block and a second rendering path for citations | Rejected: no design for it and no time to match one |

## Design

**Intent.** The classifier gains `plan`: the user describes a life situation and asks what to do, and it needs several government services or agencies (a parent needs care at home, a death in the family, a new baby, moving house). One specific question about one service stays `ask`. The keyword fallback never returns `plan`. A reply to the plan's own question is routed to `plan` without the classifier: the question always starts with a fixed lead ("ขอถามก่อนวางแผน" / "Before I plan this"), which the server recognises in the previous assistant turn.

**Planner** (`server/plan.ts`). One `llm.object` call on the fast model with the history, returning:

- `clarify`: `{ question, options[] }` or null. Null when the earlier turns already hold the lead question (asked once only) and in voice mode.
- `tasks`: 3–6 items `{ label, query_th }`; `label` is short and in the reader's language ("สิทธิผู้ป่วยติดเตียง").

With `clarify`, the reply is the lead plus the question as a `data-clarify` part (kind `plan`, option chips; the transport already sends a clarify question as the assistant turn's text) and nothing else.

**Retrieval.** One `retrieve` per task, in parallel, each with the task's `query_th` and the original district and scope hints. A `data-block` `searching` (C25) with fixed id lists the task labels and is re-written as each search finishes. The hits are merged: up to 3 per task in task order, deduplicated by chunk, at most 15 in all.

**Answer.** `answer()` takes optional pre-fetched `hits` and a `plan` flag. With the flag, its prompt numbers the sources grouped under their task, and the instructions add a plan format: group steps under short bold headings by when to do them (for example before leaving hospital, first week, within a month, at tax time); one numbered step per action with where to go and what to bring, cited; if one document serves several steps, say so in the first step and tell the reader to get it first; end with one line on what to prepare. Everything else (citations, `GENERAL:` guidance, refusal, sources, as-of date) is the existing behaviour. The output token cap rises for plans.

**Fallbacks.** Planner error or an invalid result → the ordinary `ask` path with the original message. A task whose search fails counts as empty. No hits at all → the existing general-guidance reply.

**Client.** Only a waiting label for the `plan` intent and the `plan` clarify kind (rendered by the existing chips). No new components.

**Spec.** Decision 22 (numbered 20 before the merge with main) in `docs/spec/README.md`; the flow added to `docs/spec/02-ux.md`; the demo script updated.

## Left to the builder

Prompt wording, the exact merge numbers, and test shape (few tests: pure functions plus one end-to-end check against the real provider, run by hand).
