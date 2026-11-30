# LINE Integration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Everything the web chat does works in a one-to-one LINE chat with the project's Official Account, answered with polished Flex Message cards.

**Architecture:** A webhook route in the existing Next.js app verifies LINE's signature, returns 200, and processes events with `after()`. Each text message runs the existing chat pipeline in-process (`chatStream` → folded into one `ChatMessage`), the web's own `deriveNodes` turns that message into blocks, and a pure `flex/` module turns blocks into at most 5 LINE messages. Conversation state is a pseudonymous 24 h row in Postgres.

**Tech Stack:** Next.js 16 (route handlers, `after` from `next/server`), AI SDK 7 (`readUIMessageStream`), Postgres via `pg`, vitest (`unit` and `server` projects), LINE Messaging API over plain `fetch` (no SDK).

**Spec:** `docs/superpowers/specs/2026-11-27-line-integration-design.md`

## Global Constraints

Work in `apps/web`. Before using any Next.js API read the matching guide under `node_modules/next/dist/docs/` (the repo's `AGENTS.md`: this Next.js differs from older versions).

- Server side only, inside the existing app; no new service, no LIFF. Reply with the reply token only; never push.
- Signature: `X-Line-Signature` = base64 HMAC-SHA256 of the raw body with `LINE_CHANNEL_SECRET`, compared timing-safe. Wrong or missing: 401. Missing `LINE_CHANNEL_SECRET` or `LINE_CHANNEL_ACCESS_TOKEN`: 503. An empty `events` array (LINE's verify ping): 200.
- LINE limits: at most 5 messages per reply; Flex JSON measured in UTF-8 BYTES (LINE documents 30 KB per bubble and 50 KB per carousel; Thai is 3 bytes per character): at most 28 000 bytes per bubble and 45 000 bytes per carousel message (code: `jsonBytes`, `MAX_BUBBLE_BYTES`, `MAX_CAROUSEL_BYTES` in `flex/limits.ts`; verified against LINE's Messaging API reference on 2026-11-27); carousel at most 12 bubbles, all bubbles in one carousel the same `size`; the location action is allowed only in quick replies, never in Flex; quick replies at most 13 items, label at most 20 characters; `altText` required, at most 400 characters; text message at most 5000 characters; loading animation for one-to-one chats only.
- Thread: last 6 turns (`MAX_TURNS` in `lib/chat-transport.ts`), redacted text only, 24 h expiry, key = HMAC-SHA256(LINE user ID, `LINE_CHANNEL_SECRET`) as hex. Assistant turns are written with the web's own `messageText()`. The raw LINE user ID is never stored or logged; message text is never logged.
- Own daily cap: `usage_daily.line_requests`, `DAILY_LINE_LIMIT` (0 or unset = no cap). The per-minute limiter is `allowRequest` from `server/chat.ts`, keyed by the user key.
- Cited answer text and general AI guidance are never in the same card. Sample data keeps the label "จำลอง". Thai only.
- Colours (literals, from `globals.css`): primary `#0b6b4b`, foreground `#0f1b2d`, muted `#5b6573`, accent `#e8f3ee`, secondary `#f0f2f4`, destructive `#c8372d`, destructive-soft `#fbe9e7`, warning `#946000`, warning-soft `#fbf1dc`, info `#1f6fb2`, info-soft `#e7f0f9`; agency dots bma `#0b6b4b`, mea `#946000`, mwa `#1f6fb2`, doh `#48546a`, police `#3f4bb8`, other `#6e6e73`.
- Commits end with the trailers from the session's attribution instructions (`Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` and the `Claude-Session:` line). Tests: `pnpm test <file>` (unit project) and `pnpm test:server <file>` (server project, needs the local Postgres the existing server tests already use). Baseline before this work: 776 unit and 138 server tests pass.

## Review Focus

Failure modes the spec implies; each has a test in the named task.

1. A long answer (thousands of Thai characters, many sources) must be split or trimmed to fit LINE's limits, never rejected. Task 5, Task 9.
2. A text message over 1000 characters (the pipeline rejects it) gets a polite Thai reply, not silence or a 500. Task 10.
3. A 13-digit national ID in a message is redacted before it reaches storage: the thread row and the privacy card never contain it. Task 10.
4. LINE's verify ping (empty events) returns 200, and events from groups or rooms are ignored without error. Task 11.
5. LINE rejects a Flex message (400): the user still gets the same content as plain text, and the failure is logged by error type only. Task 10.

---

## File Structure

New, under `apps/web/src/server/line/`:
- `types.ts`: LINE message, action, quick-reply and webhook-event types.
- `signature.ts`: `verifyLineSignature`.
- `client.ts`: `createLineClient` (reply, startLoading, validateReply).
- `threads.ts`: user key, thread store, event dedupe.
- `handler.ts`: `handleLineEvent`.
- `flex/tokens.ts`, `flex/kit.ts`, `flex/limits.ts`: colours, Flex builders, LINE-limit enforcement.
- `flex/markdown.ts`: Markdown → Flex text components; Thai date.
- `flex/answer.ts`, `flex/blocks.ts`, `flex/flow.ts`: cards for answers, blocks, report and case flows.
- `flex/compose.ts`: parts → ordered, size-safe messages; system messages; plain-text fallback.
- `gallery.ts`: `!gallery` pages from the block fixtures.

New elsewhere: `server/chat-fold.ts` (`runChat`), `app/api/line/webhook/route.ts`, `scripts/line-validate.ts`, `scripts/line-rich-menu.ts`.
Modified: `server/config.ts`, `server/usage.ts`, `server/chat.ts` (extract `chatStream`), `infra/schema.sql`, `tests/server/setup.ts`, `docs/DEPLOY.md`.

---

### Task 1: Configuration, schema and LINE daily cap

**Files:**
- Modify: `apps/web/src/server/config.ts`, `apps/web/src/server/usage.ts`, `infra/schema.sql`, `apps/web/tests/server/setup.ts`
- Test: `apps/web/tests/server/line-usage.test.ts`

**Interfaces:**
- Produces: `config().line: { channelSecret: string; accessToken: string; dailyLimit: number; devGallery: boolean }`; `lineConfigured(): boolean` (both secrets non-empty), exported from `server/config.ts`; `takeLineSlot(): Promise<boolean>` from `server/usage.ts`.

- [ ] **Step 1: Write the failing test** `line-usage.test.ts`: `takeLineSlot` returns true, true, false with `DAILY_LINE_LIMIT=2`; always true with `DAILY_LINE_LIMIT=0`; a spent LINE cap does not stop `takeDailySlot()` (with `DAILY_CHAT_LIMIT=5`) and vice versa; `lineConfigured()` is false until both `LINE_CHANNEL_SECRET` and `LINE_CHANNEL_ACCESS_TOKEN` are set.
- [ ] **Step 2: Run** `pnpm test:server tests/server/line-usage.test.ts`. Expected: FAIL (`takeLineSlot` not exported).
- [ ] **Step 3: Implement.** In `infra/schema.sql` add `line_threads(user_key text primary key, history jsonb not null default '[]', district text, report_id text, place_question text, updated_at timestamptz not null default now())`, `line_events(event_id text primary key, created_at timestamptz not null default now())` and `alter table usage_daily add column if not exists line_requests int not null default 0`. Add the `line` block to `config()` from `LINE_CHANNEL_SECRET`, `LINE_CHANNEL_ACCESS_TOKEN`, `DAILY_LINE_LIMIT` (use the file's `number()` helper), `LINE_DEV_GALLERY === "on"`. Implement `takeLineSlot` as `takeDailySlot` is, on the `line_requests` column. Add `line_threads, line_events` to the truncate list in `tests/server/setup.ts`.
- [ ] **Step 4: Run** the new test and `pnpm test:server`. Expected: all pass.
- [ ] **Step 5: Commit** `feat(line): config, schema and daily cap`.

### Task 2: LINE protocol layer (types, signature, client)

**Files:**
- Create: `apps/web/src/server/line/types.ts`, `signature.ts`, `client.ts`
- Test: `apps/web/src/server/line/signature.test.ts`, `client.test.ts`

**Interfaces:**
- Produces (`types.ts`): `LineAction` (`message {label,text}` | `uri {label,uri}` | `location {label}` | `postback {label,data,displayText?}`); `QuickReply = { items: { type: "action"; action: LineAction }[] }`; `FlexComponent = { type: string; [key: string]: unknown }`; `LineMessage = { type: "text"; text: string; quickReply?: QuickReply } | { type: "flex"; altText: string; contents: FlexComponent; quickReply?: QuickReply }`; `LineEvent` (discriminated on `type`: `message` with `message.type` `text | location {latitude, longitude} | other`, `postback {data}`, `follow`, `unfollow`; each with `webhookEventId`, `replyToken?`, `source: { type: "user" | "group" | "room"; userId?: string }`, `deliveryContext?: { isRedelivery: boolean }`).
- Produces (`signature.ts`): `verifyLineSignature(rawBody: string, signature: string | null, secret: string): boolean`.
- Produces (`client.ts`): `type LineResult = { ok: true } | { ok: false; status: number }`; `interface LineClient { reply(replyToken: string, messages: LineMessage[]): Promise<LineResult>; startLoading(userId: string): Promise<void>; validateReply(messages: LineMessage[]): Promise<LineResult & { detail?: unknown }> }`; `createLineClient(accessToken: string, fetchImpl?: typeof fetch): LineClient`.

- [ ] **Step 1: Write failing tests.** `signature.test.ts`: a signature computed in the test with `node:crypto` is accepted; a changed body, a wrong secret, a null header and a header of different length are rejected. `client.test.ts` with a fake `fetchImpl`: `reply` POSTs `https://api.line.me/v2/bot/message/reply` with `Authorization: Bearer <token>` and JSON `{ replyToken, messages }`, returns `{ ok: false, status: 400 }` on a 400, never throws on a network error (returns `{ ok: false, status: 0 }`); `startLoading` POSTs `https://api.line.me/v2/bot/chat/loading/start` with `{ chatId, loadingSeconds: 20 }` and swallows failures; `validateReply` POSTs `https://api.line.me/v2/bot/message/validate/reply`.
- [ ] **Step 2: Run** `pnpm test src/server/line`. Expected: FAIL (modules missing).
- [ ] **Step 3: Implement** the three files. Signature: `timingSafeEqual` on equal-length buffers, false when lengths differ.
- [ ] **Step 4: Run** `pnpm test src/server/line`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(line): protocol types, signature check, API client`.

### Task 3: Thread store and event dedupe

**Files:**
- Create: `apps/web/src/server/line/threads.ts`
- Test: `apps/web/tests/server/line-threads.test.ts`

**Interfaces:**
- Consumes: `query` from `server/db.ts`; `MAX_TURNS` from `lib/chat-transport.ts`.
- Produces: `type Thread = { history: { role: "user" | "assistant"; text: string }[]; district?: string; reportId?: string; placeQuestion?: string }`; `userKey(userId: string, secret: string): string`; `loadThread(key: string): Promise<Thread>`; `saveThread(key: string, thread: Thread): Promise<void>`; `clearThread(key: string): Promise<void>`; `claimEvent(eventId: string): Promise<boolean>`.

- [ ] **Step 1: Write failing tests:** `userKey` is 64 hex characters, stable for the same input, differs per secret, and does not contain the user ID; save 8 turns then load returns the last 6 in order with district, reportId and placeQuestion intact; a row whose `updated_at` is 25 h old loads as an empty thread; `saveThread` for one user deletes other users' rows older than 24 h; `clearThread` removes the row; `claimEvent("e1")` is true then false; `line_events` rows older than 1 day are swept on claim.
- [ ] **Step 2: Run** `pnpm test:server tests/server/line-threads.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** with upserts; trim to `MAX_TURNS` on save; run the 24 h sweeps inside `saveThread` and `claimEvent`.
- [ ] **Step 4: Run** the test. Expected: PASS.
- [ ] **Step 5: Commit** `feat(line): pseudonymous thread store and event dedupe`.

### Task 4: Run the chat pipeline in-process

**Files:**
- Modify: `apps/web/src/server/chat.ts`
- Create: `apps/web/src/server/chat-fold.ts`
- Test: `apps/web/tests/server/line-run.test.ts`

**Interfaces:**
- Produces (`chat.ts`): `chatStream(body: ChatRequest, abortSignal?: AbortSignal): ReadableStream<InferUIMessageChunk<ChatMessage>>`; `chatResponse` keeps its signature and becomes `createUIMessageStreamResponse({ stream: chatStream(body, abortSignal) })`. No other behaviour changes.
- Produces (`chat-fold.ts`): `runChat(body: ChatRequest, abortSignal?: AbortSignal): Promise<ChatMessage>` folding the stream with `readUIMessageStream` from `ai` into the final assistant message (all parts, in order).

- [ ] **Step 1: Write failing tests** (fake provider): `runChat` for `"บัตรประชาชนหาย"` returns a message with a `data-answer` part and at least one `text` or `data-guidance` part; `runChat` for `"ไฟดับหน้าบ้าน แจ้งปัญหา"` returns a `data-clarify` part of kind `district`; then, with history `[user: that text, assistant: messageText(first result)]` and last user `"บางนา"`, it returns a `data-report` part (proves the web's `messageText` round-trips into `pendingIntent`); the same with the case question: history ends with the assistant turn `CASE_QUESTION.th` and the user sends a sample case id from `SAMPLE_CASE_IDS[0]`, result has a `data-case-status` part.
- [ ] **Step 2: Run** `pnpm test:server tests/server/line-run.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Extract the `createUIMessageStream` call in `chatResponse` into `chatStream` (verify in the `ai` v7 types that the stream is a `ReadableStream` of chunks); implement `runChat`.
- [ ] **Step 4: Run** the new test and `pnpm test:server`. Expected: all pass, including the existing `api.test.ts` chat tests unchanged.
- [ ] **Step 5: Commit** `refactor(chat): expose chatStream; add runChat for non-web front doors`.

### Task 5: Flex foundation: tokens, kit, limits

**Files:**
- Create: `apps/web/src/server/line/flex/tokens.ts`, `kit.ts`, `limits.ts`
- Test: `apps/web/src/server/line/flex/kit.test.ts`, `limits.test.ts`

**Interfaces:**
- Produces (`tokens.ts`): `COLOR` (the Global Constraints colours by name), `AGENCY_DOT: Record<AgencyTag, string>`.
- Produces (`kit.ts`), all returning `FlexComponent`: `txt(text: string, o?: { size?: "xs"|"sm"|"md"|"lg"|"xl"; weight?: "regular"|"bold"; color?: string; wrap?: boolean; flex?: number }): FlexComponent` (wrap defaults true, so unspaced Thai text wraps); `box(layout: "vertical"|"horizontal"|"baseline", contents: FlexComponent[], o?: { spacing?: string; padding?: string; background?: string; cornerRadius?: string; margin?: string }): FlexComponent`; `dot(color: string): FlexComponent`; `separator(): FlexComponent`; `uriButton(label: string, uri: string, o?: { primary?: boolean; color?: string }): FlexComponent`; `actionButton(action: LineAction, o?: { primary?: boolean }): FlexComponent`; `bubble(o: { header?: FlexComponent; body: FlexComponent[]; footer?: FlexComponent[]; tone?: "default"|"warning"|"danger"|"info"; size?: "kilo"|"mega"|"giga" }): FlexComponent` (tone sets the body background from the matching soft colour); `carousel(bubbles: FlexComponent[]): FlexComponent`.
- Produces (`limits.ts`): `clamp(text: string, max: number): string` (adds "…"); `altTextOf(text: string): string` (single line, at most 400 chars, never empty: falls back to "ข้อความใหม่"); `quickReplyOf(texts: string[]): QuickReply | undefined` (message actions, label = `clamp(text, 20)`, text = full text clamped to 300, at most 13); `fitMessages(messages: LineMessage[]): LineMessage[]` enforcing the Global Constraints limits (carousel cut to 12 bubbles; Flex JSON over 45 000 characters has bubbles dropped from the end of its carousel until it fits; more than 5 messages: keep the first 5 and drop the rest from the end, keeping any `quickReply` by moving it to the last kept message).

- [ ] **Step 1: Write failing tests:** `txt` of a 300-character unspaced Thai string has `wrap: true`; `quickReplyOf` with 15 inputs returns 13 items, a 40-character input gets a label of exactly 20 characters ending in "…" and keeps its full text; `altTextOf("")` is "ข้อความใหม่" and a 1000-character input is at most 400; `fitMessages` with 7 text messages returns 5, with the quickReply on the last; a carousel of 14 bubbles returns 12; a Flex message whose JSON is 60 000 characters comes back at most 45 000. (Review Focus 1.)
- [ ] **Step 2: Run** `pnpm test src/server/line/flex`. Expected: FAIL.
- [ ] **Step 3: Implement** the three files.
- [ ] **Step 4: Run** `pnpm test src/server/line/flex`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(line): flex kit and LINE-limit enforcement`.

### Task 6: Answer cards

**Files:**
- Create: `apps/web/src/server/line/flex/markdown.ts`, `answer.ts`
- Test: `apps/web/src/server/line/flex/markdown.test.ts`, `answer.test.ts`

**Interfaces:**
- Consumes: kit and limits from Task 5; `AnswerData`, `Citation` from `lib/chat-types`; `SourceRef` from `components/blocks/types`.
- Produces (`markdown.ts`): `markdownToFlex(text: string): FlexComponent[]` (paragraphs; `**bold**`/`__bold__` as bold spans; `-`/`*` list lines as "• " lines; `#` headings as bold; `[label](url)` as its label; `[n]` citation markers kept as written); `paginate(text: string, max: number): string[]` (splits on paragraph, then sentence, then hard limit, so no page exceeds `max`); `thaiDate(iso: string): string` (`"2026-11-27"` → `"27 พ.ย. 2569"`).
- Produces (`answer.ts`): `answerTextBubbles(text: string, o: { agency?: { name: string; tag?: AgencyTag } }): FlexComponent[]` (pages of at most 1800 characters, header "จาก {agency}" with the agency dot when given, "(2/3)" style page suffix; more than 12 pages: the 12th ends with a "ดูต่อบนเว็บ" uri button to `https://bkk-aio.vercel.app/th`); `sourcesBubble(sources: SourceRef[], o: { numbered: boolean; asOf?: string | null; stale?: boolean; translated?: boolean }): FlexComponent` (numbered rows with title, agency or domain and a uri button per source; footer line "ข้อมูล ณ {thaiDate}" using the `answer.asOf` copy in `src/messages/th.json`; stale adds the `answer.stale` text); `guidanceBubble(text: string): FlexComponent` (warning tone, titled `answer.generalTitle` + `answer.generalNote` from th.json, body `markdownToFlex`, footer line `answer.generalBody`); `uncertainBubble(text: string, actions: { label: string; href?: string; ask?: string }[]): FlexComponent`.

- [ ] **Step 1: Write failing tests:** `markdownToFlex("**ค่าธรรมเนียม** 20 บาท [1]")` has a bold span "ค่าธรรมเนียม" and keeps "[1]"; a markdown list becomes "• " lines; `paginate` of 5000 characters never returns a page over 1800 and rejoining loses no text; `thaiDate("2026-11-27") === "27 พ.ย. 2569"`; `answerTextBubbles` of 40 000 characters returns 12 bubbles whose last has a uri button to the web; `sourcesBubble` has one uri button per source with the exact url, shows "ข้อมูล ณ 27 พ.ย. 2569" for `asOf: "2026-11-27"`, and shows the stale text when `stale`; `guidanceBubble` JSON contains "คำแนะนำทั่วไปจาก AI" and `answerTextBubbles` JSON never does.
- [ ] **Step 2: Run** `pnpm test src/server/line/flex`. Expected: FAIL.
- [ ] **Step 3: Implement.** Import copy from `src/messages/th.json` (`answer.*`) instead of retyping Thai strings.
- [ ] **Step 4: Run** `pnpm test src/server/line/flex`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(line): answer, sources and guidance cards`.

### Task 7: Block cards

**Files:**
- Create: `apps/web/src/server/line/flex/blocks.ts`
- Test: `apps/web/src/server/line/flex/blocks.test.ts`

**Interfaces:**
- Consumes: kit; `BlockData` and `Place` from `components/blocks/types`; `allFixtures` from `components/blocks/fixtures`.
- Produces: `blockBubbles(block: BlockData): FlexComponent[] | null` and `blockPlainText(block: BlockData): string`. `blockBubbles` implements: `emergency`, `hotline`, `privacy-guard`, `callout`, `steps`, `checklist`, `text`, `uncertain`, `location-request` (a short bubble asking to share location or type a district), `map-list`, `place-card`, `table`, `fees`, `deadline`, `status-tracker`, `expandable`, `clarify-pick` (question bubble; its choices become quick replies in Task 9). Every other kind returns `null` and is shown with `blockPlainText` (a readable Thai summary of its fields, never empty).

Card rules: emergency is destructive-soft with a red heading, one large `tel:` button per number (digits only in the uri) and the `reassure` line; hotline has a `tel:` button; place cards show name, hours, an open/closed tag (success green `#0b6b4b` text on accent, or muted), distance when present, a `tel:` button when `phone` exists and a map button `https://www.google.com/maps/search/?api=1&query={lat},{lng}` when coordinates exist; `map-list` is one bubble per place; any block with `mock: true` carries a "จำลอง" tag.

- [ ] **Step 1: Write failing tests:** for every entry of `allFixtures`: `blockBubbles` is an array of bubbles each under 45 000 JSON characters, or `null` with `blockPlainText(block).trim() !== ""`; emergency fixture JSON has `tel:1669`-style uris for each number and no spaces in them; place-card with phone and coordinates has `tel:` and the maps uri; a `weather` block with `mock: true` falls back to plain text containing "จำลอง"; `steps` with `numbered: false` has no numeric badges.
- [ ] **Step 2: Run** `pnpm test src/server/line/flex/blocks.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** with the kit; keep each kind's builder small and reuse shared row helpers.
- [ ] **Step 4: Run** the test. Expected: PASS.
- [ ] **Step 5: Commit** `feat(line): block cards`.

### Task 8: Report, case-status and clarify

**Files:**
- Create: `apps/web/src/server/line/flex/flow.ts`
- Test: `apps/web/src/server/line/flex/flow.test.ts`

**Interfaces:**
- Consumes: `Report`, `ReportCase`, `CaseStatus`, `ClarifyData` from `lib/chat-types`; `draftDemoReport`, `getDemoCase`, `listDemoDistricts` from `lib/demo-cases`; copy from `src/messages/th.json` (`report.*`, `caseStatus.*`, `clarify.*`).
- Produces: `reportBubbles(report: Report): FlexComponent[]` (one bubble per case: issue, agency with dot, reason, ETA labelled "ตัวอย่าง" when `eta_is_mock`, note; the last bubble, only when `report.status === "draft"`, has a postback button `{ label: "ส่งเรื่อง (จำลอง)", data: "submit:" + report_id, displayText: "ส่งเรื่อง (จำลอง)" }`; a submitted report instead shows its ids and the "จำลอง" tag); `caseStatusBubbles(cases: CaseStatus[]): FlexComponent[]` (timeline steps with Thai labels, `plain` text, overdue tag, "จำลอง" tag when `is_mock`); `clarifyQuickReply(data: ClarifyData): QuickReply | undefined` (for kind `district`: a location action labelled "ส่งตำแหน่ง" plus the first 12 districts from `listDemoDistricts("th")` as message actions; otherwise one message action per option, labels clamped to 20 and values kept whole).

- [ ] **Step 1: Write failing tests:** a draft report from `draftDemoReport({ text: "ไฟดับ", district: "bang-na", locale: "th" })` has exactly one postback `submit:<report_id>` and a submitted copy has none; every ETA of a mock case is next to "ตัวอย่าง"; a case-status bubble for `getDemoCase(SAMPLE_CASE_IDS[0], "th")` contains every timeline step label; `clarifyQuickReply({ kind: "district", question: null })` has 13 items whose first is a `location` action; a clarify with 3 string options gives 3 message actions.
- [ ] **Step 2: Run** `pnpm test src/server/line/flex/flow.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the test. Expected: PASS.
- [ ] **Step 5: Commit** `feat(line): report, case-status and clarify cards`.

### Task 9: Compose messages and system messages

**Files:**
- Create: `apps/web/src/server/line/flex/compose.ts`
- Test: `apps/web/src/server/line/flex/compose.test.ts`

**Interfaces:**
- Consumes: `deriveNodes`, `plainAnswer` from `components/chat/derive-blocks`; Tasks 5-8; `messageText` from `lib/chat-transport`.
- Produces: `toLineMessages(message: ChatMessage, o: { district?: string }): { messages: LineMessage[]; askedForLocation: boolean; reportId?: string }`; `toFallbackMessages(message: ChatMessage): LineMessage[]` (plain `text` messages built from `plainAnswer`, guidance, sources as "[n] title url" lines, hotline and emergency numbers; each at most 4500 characters; at most 5); `welcomeMessages(): LineMessage[]`; `errorMessage(): LineMessage` (retry quick reply "ลองอีกครั้ง"); `unsupportedMessage(): LineMessage`; `tooLongMessage(): LineMessage` (says the 1000-character limit); `dailyLimitMessage(): LineMessage`; `rateLimitMessage(): LineMessage`; `clearedMessage(): LineMessage`; `districtSetMessage(name: string): LineMessage`. The copy for these is Thai, plain, no marketing; the welcome states what is kept for 24 h and that "ล้างประวัติ" clears it, with quick replies for the three intent options from `th.json` (`chat.intentOptions.*`).

Order and rules: build `thaiDeriveLabels(district)` (the same fields `useDeriveLabels` builds, from `th.json`), call `deriveNodes(message, { streaming: false, complete: true, textIsGuidance: answer?.general === true, labels })`. Emergency blocks first, then privacy-guard, then answer text bubbles, sources bubble, guidance bubble, other blocks, report/case-status bubbles. Carousel the bubbles of one group into one message; `quick-replies` block texts and the last clarify become the final message's quick reply via `quickReplyOf` / `clarifyQuickReply`; `location-request` sets `askedForLocation`. The `actions` block is skipped. Everything passes through `fitMessages`; every Flex message gets `altTextOf` of its first text.

- [ ] **Step 1: Write failing tests** using hand-built `ChatMessage`s: a cited answer gives one answer carousel, a sources bubble, and the guidance never inside the answer JSON; a guidance-only reply (`data-answer.general`) has no answer card, only the guidance card; a not-found answer shows the uncertain card and related pages; an emergency block message sorts first even if it arrived last; the result never exceeds 5 messages for a message with 30 blocks; a 30 000-character answer with 12 sources stays within every LINE limit (Review Focus 1); a `location-request` block sets `askedForLocation`; a report part returns its `reportId`; `toFallbackMessages` of a cited answer contains the answer text and each source url; every system message passes `fitMessages` unchanged.
- [ ] **Step 2: Run** `pnpm test src/server/line/flex/compose.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pnpm test src/server/line`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(line): compose messages from chat parts`.

### Task 10: Event handler

**Files:**
- Create: `apps/web/src/server/line/handler.ts`, `apps/web/src/server/line/gallery.ts`
- Test: `apps/web/tests/server/line-handler.test.ts`

**Interfaces:**
- Consumes: everything above; `redact` from `server/blocks`; `allowRequest`, `MAX_MESSAGE_CHARS` from `server/chat`; `nearestDistrict` from `lib/district-geo`; `submitDemoReport` from `lib/demo-cases`; `messageText`; `takeLineSlot`; `config`.
- Produces: `type LineDeps = { client: LineClient; secret: string; run?: typeof runChat }`; `handleLineEvent(event: LineEvent, deps: LineDeps): Promise<void>`; `galleryPage(page: number): { messages: LineMessage[]; hasMore: boolean }` (each `allFixtures` entry rendered through the same block path as real answers, at most 5 messages per page).

Behaviour: only `source.type === "user"` events with a `replyToken` are handled; one failing event never throws out of `handleLineEvent` (catch, log `{event: "line_error", type, error: error.name}`, reply `errorMessage()` when a token remains). `follow` → `welcomeMessages()`; `unfollow` → `clearThread`. Text: trim; "ล้างประวัติ" or "เริ่มใหม่" → `clearThread` + `clearedMessage()`; when `config().line.devGallery` and the text matches `!gallery` or `!gallery N` → `galleryPage`; more than `MAX_MESSAGE_CHARS` → `tooLongMessage()`; `allowRequest(key)` else `rateLimitMessage()`; `takeLineSlot()` else `dailyLimitMessage()`; then `startLoading`, load thread, `run({ messages: [...history, { role: "user", text: raw }], locale: "th", thread_id: undefined, context: { district, report_id } })`, `toLineMessages`, reply; if reply fails with status 400, reply `toFallbackMessages(message)` and log `{event: "line_flex_rejected"}`; on any other failure log the status only. When the pipeline fails (any rejection from `run`, including `ChatRunError`), reply `errorMessage()` and still save the user turn (redacted) to the thread with NO assistant turn, so the history ends with a user turn. Postback `retry` (the data of the retry chip in `errorMessage()`): when the thread's last history turn is a user turn, remove it from the history and run its text through the same path as a new text message (rate limit, daily cap, loading, save all apply); otherwise reply with a short Thai text saying there is no question to retry. Save the thread with the user turn as `redact(raw).text`, the assistant turn as `messageText(message)` clamped to 8000 characters (the pipeline's per-turn limit, `chatRequestSchema`), `placeQuestion` = the user's text when `askedForLocation` (else cleared), `reportId` from the result. Location message: `nearestDistrict` → set district, `districtSetMessage(name_th)`, and then continue the interrupted question, never by replaying a flow question: when the thread's last assistant history turn equals `DISTRICT_QUESTION.th` (from `server/report.ts`) the report flow is waiting for a district, so run the district text `"เขต" + name_th` as the user's next message (history keeps the district question as the last assistant turn, so `pendingIntent` accepts it); else when the thread has a `placeQuestion`, re-run that stored question with the new district in `context` and append its messages (total at most 5); else just confirm the district; no district (outside Bangkok) → a short Thai "outside Bangkok" text. Postback `submit:<id>`: `submitDemoReport(id, undefined, "th")`; success → reply `reportBubbles(report)` plus the case-status cards via the same compose path; `already_submitted`/`not_found` → short Thai text. Other message types (image, sticker, audio, video, file) → `unsupportedMessage()`.

- [ ] **Step 1: Write failing tests** with a fake `LineClient` recording calls and the fake LLM provider: text question → one `reply` with the cited-answer messages, `startLoading` called once with the user's id, thread saved with redacted history; "ล้างประวัติ" empties the thread; a 1200-character message → `tooLongMessage` and no `run` call (Review Focus 2); the text "บัตร 1234567890123 หาย" → the thread row and every reply payload contain no "1234567890123", and the reply includes the privacy-guard card (Review Focus 3); the fake client rejecting the first `reply` with status 400 → a second `reply` with `text` messages and a log line without any message text (Review Focus 5); location inside Bangkok sets `district` and, after a `askedForLocation` turn, answers the stored question with a places card; "แจ้งปัญหา ..." then a district name works across two events (the pending-flow history round-trips through the stored thread); `submit:<draft id>` replies with a submitted report; a pipeline failure (the fake LLM throwing) → `errorMessage()` with the `retry` postback, the user turn saved without an assistant turn, then a `retry` postback event re-runs that question and answers it; a `retry` with nothing to retry → short Thai text; a location share right after the report flow's district question → the report is drafted for that district without a classifier call; an image message → `unsupportedMessage`; a group source → no calls; `DAILY_LINE_LIMIT=1` and a second message → `dailyLimitMessage`; with `LINE_DEV_GALLERY=on`, "!gallery" replies with at most 5 messages and "!gallery 2" the next page; without the flag "!gallery" is an ordinary question.
- [ ] **Step 2: Run** `pnpm test:server tests/server/line-handler.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `handler.ts` and `gallery.ts`.
- [ ] **Step 4: Run** the test and `pnpm test:server`. Expected: all pass.
- [ ] **Step 5: Commit** `feat(line): event handler with commands, location and postbacks`.

### Task 11: Webhook route

**Files:**
- Create: `apps/web/src/app/api/line/webhook/route.ts`
- Test: `apps/web/tests/server/line-webhook.test.ts`

**Interfaces:**
- Consumes: `verifyLineSignature`, `claimEvent`, `handleLineEvent`, `createLineClient`, `lineConfigured`, `config`; `after` from `next/server` (read `node_modules/next/dist/docs/01-app/03-api-reference/04-functions/after.md` first).
- Produces: `POST(request: Request): Promise<Response>` with `export const runtime = "nodejs"`, `dynamic = "force-dynamic"`, `maxDuration = 60`.

Behaviour: not configured → 503 `{ error: { code: "line_not_configured" } }`; bad signature → 401 and nothing else runs; parse JSON; respond 200 `{}` and schedule with `after()` a loop over events that skips `isRedelivery` events and events whose `claimEvent(webhookEventId)` is false, then `await handleLineEvent` for each, independently.

- [ ] **Step 1: Write failing tests** calling `POST` with signed bodies, mocking `next/server`'s `after` (vitest `vi.mock`) to run the callback and expose its promise, and injecting a fake LINE client by mocking `createLineClient`: missing env → 503; wrong signature → 401 and the handler never called; `{ events: [] }` signed → 200 (Review Focus 4); a group-source event → 200 and no client calls (Review Focus 4); a text event → 200 and one reply; the same `webhookEventId` twice → one reply; an event with `isRedelivery: true` → no reply; two events where the first handler throws → the second is still handled.
- [ ] **Step 2: Run** `pnpm test:server tests/server/line-webhook.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the route.
- [ ] **Step 4: Run** the test, then `pnpm lint`, `pnpm typecheck` and `pnpm test`. Expected: all pass with no new lint errors.
- [ ] **Step 5: Commit** `feat(line): webhook route`.

### Task 12: Validation script, rich menu, deployment docs

**Files:**
- Create: `apps/web/scripts/line-validate.ts`, `apps/web/scripts/line-rich-menu.ts`
- Modify: `docs/DEPLOY.md`

**Interfaces:**
- Consumes: `galleryPage`, `createLineClient` (`validateReply`), `toLineMessages`.
- Produces: `node scripts/line-validate.ts` (needs `LINE_CHANNEL_ACCESS_TOKEN` in the environment) validates every `galleryPage` and the system messages with the LINE validate endpoint and exits non-zero on any rejection, printing the fixture code and LINE's error detail only. `node scripts/line-rich-menu.ts` creates the four-entry rich menu (ถามบริการ, แจ้งปัญหา, ติดตามเรื่อง, เบอร์ฉุกเฉิน; each a `message` action sending that phrase, the last sending "เบอร์ฉุกเฉิน"), uploads its image and sets it as default; it refuses to run without the token and prints what it did.

- [ ] **Step 1: Write both scripts.** For the rich-menu image (2500×843 PNG, four equal cells, primary green and white, the design kit's rounded look) render a local HTML page with the project's Playwright or Chrome, so the image is generated reproducibly by the script; if the result does not look right when viewed, make the script skip the rich menu with a clear message rather than ship a poor one (spec: decided by the builder).
- [ ] **Step 2: Add `docs/DEPLOY.md` entries:** the variables `LINE_CHANNEL_SECRET`, `LINE_CHANNEL_ACCESS_TOKEN` (both sensitive), `DAILY_LINE_LIMIT`, `LINE_DEV_GALLERY` (leave unset in production); the schema change (`infra/schema.sql` new tables and `usage_daily.line_requests`, applied to Neon the same way as earlier schema changes); LINE console setup: Messaging API channel, webhook URL `https://bkk-aio.vercel.app/api/line/webhook`, "Use webhook" on, auto-reply and greeting off; running `scripts/line-validate.ts` and `scripts/line-rich-menu.ts`; the privacy note (pseudonymous key, 24 h, "ล้างประวัติ").
- [ ] **Step 3: Run** `pnpm typecheck && pnpm lint && pnpm test && pnpm test:server && pnpm build`. Expected: all succeed.
- [ ] **Step 4: Manual device check (owner, after the channel exists):** with `LINE_DEV_GALLERY=on` locally or on a preview, send "!gallery", "!gallery 2" … and look at every card in light and dark mode and on a small phone; then send real messages: a cited question, a not-found question, "ช่วยด้วย หายใจไม่ออก", a place question with and without sharing location, a report through to "ส่งเรื่อง (จำลอง)", a status question with a sample id, "ล้างประวัติ", an image. Record anything that looks wrong as a follow-up.
- [ ] **Step 5: Commit** `feat(line): validation and rich-menu scripts, deployment docs`.
