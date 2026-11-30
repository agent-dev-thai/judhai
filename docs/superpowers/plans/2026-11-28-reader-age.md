# Reader Age Band Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ask the reader's age band once, at the first chat question, and add an "About the reader" block to the answer instructions.

**Architecture:** A small browser module (`lib/reader.ts`) owns the stored choice. The chat transport adds `context.age_band` at send time; the server validates it and `answer.ts` appends a fixed block per band. The chat holds the first question behind a local `data-clarify` message of kind `age`; a chip stores the choice and calls `regenerate()`, which replaces that message with the real answer.

**Tech Stack:** Next.js route handlers, AI SDK `useChat`, zod, next-intl, vitest (`npm test` = jsdom unit project).

**Spec:** `docs/superpowers/specs/2026-11-28-reader-age-design.md`

## Global Constraints

- Bands, exactly: `under_20`, `20_39`, `40_59`, `60_plus`. Stored value is a band or `skip`. Storage key `reader.age-band.v1` in `localStorage`.
- The band never appears in a log line or the database.
- The app home (`components/site/app-home.tsx`) is not changed. The question renders through the existing `Clarify` part.
- Copy lives in `src/messages/th.json` and `src/messages/en.json` with key parity.
- A message that `detectEmergency` matches is never held.
- All commands run from `apps/web`.

## Review Focus

1. A first message that describes an emergency: sent at once, no age question. (Task 2 test.)
2. Storage blocked (private mode): never asks, sends as before. (Task 1 test on `shouldAskAge`.)
3. Typing a new message while the age question is showing: counts as "prefer not to say", the question disappears, the new text is sent, and it is not asked again. (Task 2 test.)
4. Reload while the question is showing: the restored thread still shows live chips and a chip still answers the held question. (Covered by design: the question is an ordinary stored message; check by hand in Task 2.)
5. An unknown `age_band` value in a request: 422, as any invalid body. (Task 1 schema check in the transport/schema test.)

---

### Task 1: Band storage, request field, prompt block

**Files:**
- Create: `src/lib/reader.ts`, `src/lib/reader.test.ts`
- Modify: `src/lib/chat-types.ts` (`ChatContext`), `src/lib/chat-transport.ts` (`createChatTransport`), `src/server/chat.ts` (schema, pass to `answer`), `src/server/answer.ts` (input, instructions)
- Test: `src/lib/reader.test.ts`, `src/lib/chat-transport.test.ts`

**Interfaces (produced):**

```ts
// src/lib/reader.ts
export const AGE_BANDS = ["under_20", "20_39", "40_59", "60_plus"] as const;
export type AgeBand = (typeof AGE_BANDS)[number];
export type AgeChoice = AgeBand | "skip";
/** True only when storage is readable and holds no valid choice. */
export function shouldAskAge(): boolean;
/** The stored band; undefined for `skip`, nothing stored, or blocked storage. */
export function readerAgeBand(): AgeBand | undefined;
/** Stores the choice; kept in memory for this page view when the write fails. */
export function saveAgeChoice(choice: AgeChoice): void;
/** For tests. */
export function resetReaderForTest(): void;
/** The instruction block for a band (server). */
export function readerNote(band: AgeBand): string;
```

- `ChatContext` gains `age_band?: AgeBand`.
- `createChatTransport` merges `{ age_band: readerAgeBand() }` into `context` when defined; `buildChatRequestBody` stays pure.
- `chatRequestSchema.context` gains `age_band: z.enum(AGE_BANDS).optional()`; `chatStream` passes `ageBand: body.context.age_band` to `answer`.
- `answer` input gains `ageBand?: AgeBand`; instructions become `INSTRUCTIONS + EN_EXTRA? + readerNote? + VOICE_EXTRA?` (the reader block goes after `EN_EXTRA`, which continues the "Always" list, and before the voice block).

- [ ] **Step 1: Failing tests.** `reader.test.ts`: nothing stored → `shouldAskAge()` true, `readerAgeBand()` undefined; after `saveAgeChoice("60_plus")` → false / `"60_plus"`; after `saveAgeChoice("skip")` → false / undefined; a junk stored value counts as nothing stored; `localStorage.getItem` throwing → `shouldAskAge()` false; `readerNote("60_plus")` contains "60 or over" and every band's note contains "Never mention". `chat-transport.test.ts`: `chatRequestSchema` accepts `context.age_band: "60_plus"` and rejects `"old"` (import from `@/server/chat` only if it loads in jsdom; otherwise assert on a schema test in `reader.test.ts` using `z.enum(AGE_BANDS)`).
- [ ] **Step 2:** `npm test -- reader chat-transport` → fails (module missing).
- [ ] **Step 3:** Implement per the interfaces above.
- [ ] **Step 4:** `npm test -- reader chat-transport` → passes; `npm run typecheck` clean.
- [ ] **Step 5:** Commit `feat(web): reader age band in the request and the answer instructions`.

### Task 2: Ask at the first send

**Files:**
- Create: `src/lib/emergency.ts` (the emergency section moved out of `src/server/blocks.ts`, which re-exports `detectEmergency` and `emergencyDirectory`, as it already does for `redact`)
- Modify: `src/components/parts/clarify.tsx` (`ClarifyChoice` gains `ageChoice?: AgeChoice`, set when `data.kind === "age"` from the option's `value`), `src/components/chat/chat.tsx`, `src/messages/th.json`, `src/messages/en.json` (`chat.ageAsk.question`, `chat.ageAsk.options.<band|skip>`; `pages.privacy.items.reader`), `src/app/[locale]/privacy/page.tsx` (list the new item)
- Test: `src/components/chat/chat.test.tsx`

**Interfaces:**
- Consumes: `shouldAskAge`, `saveAgeChoice`, `AGE_BANDS`, `AgeChoice` from Task 1.
- Produces: `isAgeAsk(message: ChatMessage | undefined): boolean` in `src/lib/reader.ts` (an assistant message with a `data-clarify` part of kind `age`).

Behaviour in `ChatThread`:
- `send(text)`: after the existing bookkeeping (`lastSent` is set), if the thread's last message is the age question → `saveAgeChoice("skip")`, drop that message, send `text`. Else if the thread is empty, the starter is not `report` or `status`, `shouldAskAge()` and `detectEmergency(text, locale)` is null → `setMessages([user message, age question message])` and return without a request. Else send.
- `onClarify(choice)`: when `choice.ageChoice` is set → `saveAgeChoice`, clear intent and failure, `regenerate()`.
- `createSession` exposes `messages()` so `send` reads the current thread without becoming a new callback on every message.

- [ ] **Step 1: Failing tests** in `chat.test.tsx`. Add `window.localStorage.setItem("reader.age-band.v1", "skip")` plus `resetReaderForTest()` to the file's `beforeEach` so existing tests keep sending at once. New `describe("age question")`, each test clearing that key first:
  - first question shows "คุณอายุช่วงไหน" and the five chips, `fetch` not called; clicking "60 ปีขึ้นไป" calls `fetch` once with `messages: [{ role: "user", text: <the question> }]` and `context.age_band: "60_plus"`, the question text is gone, and a second question sends without asking;
  - "ไม่ระบุ" sends with no `age_band` in the body and stores `skip`;
  - typing a second message instead of a chip sends both user turns, no `age_band`, question gone;
  - "ช่วยด้วย พ่อหมดสติ" as the first message calls `fetch` at once.
- [ ] **Step 2:** `npm test -- chat.test` → new tests fail.
- [ ] **Step 3:** Implement. Thai copy: question "ขอถามหนึ่งข้อก่อนตอบ คุณอายุช่วงไหน จะได้อธิบายให้เหมาะกับคุณ (ถามครั้งเดียว)"; chips "ต่ำกว่า 20 ปี", "20–39 ปี", "40–59 ปี", "60 ปีขึ้นไป", "ไม่ระบุ".
- [ ] **Step 4:** `npm test` (whole unit project) and `npm run typecheck && npm run lint` → clean. Then run the app and try: first question, chip, second question; reload while the question shows.
- [ ] **Step 5:** Commit `feat(web): ask the reader's age band once, at the first question`.

### Task 3: Spec

**Files:** `docs/spec/03-api-data.md` (request `context`), `docs/spec/01-product.md` (rule 7), `docs/spec/README.md` (decision 19).

- [ ] **Step 1:** Add `age_band` to the request example and one bullet on what it does; extend rule 7 ("an optional age band, kept in the browser, is the one exception"); add decision 19 dated 2026-11-28.
- [ ] **Step 2:** Commit `docs: reader age band (decision 19)`.
