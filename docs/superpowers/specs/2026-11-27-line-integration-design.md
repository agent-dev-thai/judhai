# LINE Integration Design

## Intent

Let anyone use everything the web chat does from an ordinary LINE chat with the project's Official Account: ask about government services, report a problem, track a case, get emergency numbers, find the nearest district office. Answers come back as polished Flex Message cards, not walls of text.

Context: hackathon demo. The judges will open the Official Account on their own phones and use it as a real member of the public would, so it must work for strangers with no explanation, look finished, and not break on odd input. Nothing in the app is built for a controlled walkthrough.

## Goals

- Full parity of capability with the web chat: ask (cited answers, labelled general guidance, not-found), report (district and issue clarification, split by agency, mock submit), status (mock case timeline), help, emergency, places (district offices, map-style list), quick-reply chips.
- Flex cards that match the existing design language (green `#0b6b4b`, agency dots, rounded cards, the numbered-source pattern) and read well at LINE's card sizes.
- A natural LINE experience: one-to-one chat, typing/loading indicator while the answer is prepared, quick replies, a welcome message, a rich menu with the main entry points, the share-location button where the web asks for a district.
- Same trust rules as the web: cited text and general AI guidance are never mixed; mock data is labelled "จำลอง"; sensitive values are redacted before the model, storage and logs.

## Non-goals

- A separate bot service, LIFF or any web view inside LINE (decided with the user, 2026-11-27).
- Voice in or out, images, stickers (a polite "not supported" reply), group and room chats, English UI, broadcast or push campaigns, account linking, real agency submission.
- Changing the answer pipeline's behaviour. LINE is a new front door to it.

## Anti-goals (a failure even if it technically works)

- Silence: a judge sends a message and nothing comes back, or the loading indicator ends with no reply.
- A card that renders blank or is rejected by LINE (invalid Flex JSON) for some answer.
- General AI guidance that looks official, or mock data that looks real.
- Storing or logging a raw LINE user ID, message text or a sensitive value.
- A LINE message that quietly spends model money without the daily cap.

## Constraints

- Server side only, in the existing Next.js app (`apps/web`) on Vercel + Neon. No new service.
- The app keeps nothing between requests; the web client sends history. LINE has no client, so state lives in Postgres.
- LINE specifics the builder must verify against current LINE docs before relying on them: webhook signature is `X-Line-Signature` = base64 HMAC-SHA256 of the raw body with the channel secret; reply tokens are single-use and short-lived; a reply carries at most 5 messages; text messages at most 5000 characters; a Flex bubble at most 30 KB and a carousel at most 50 KB of JSON (UTF-8 bytes, so Thai text costs 3 bytes per character; the build keeps margins of 28 000 and 45 000 bytes), a Flex carousel at most 12 bubbles with all bubbles the same `size`, the location action only in quick replies; Flex `altText` is required; quick replies at most 13 items, labels at most 20 characters; the loading animation applies to one-to-one chats only; webhooks are redelivered (`isRedelivery`). Replies are free while push messages count against a monthly quota, so the bot replies and does not push.
- The Vercel function limit is 60 s (`maxDuration`); the web chat already fits inside it.
- Requests are free of charge to the user but cost model money: the existing per-minute limiter and `DAILY_CHAT_LIMIT` must apply.

## Approaches considered

1. **Webhook route inside the existing app, calling the chat pipeline in-process (chosen).** One deploy, reuses `chatResponse()`, the rate limit, daily cap, redaction and Postgres. The cost is the 60 s function limit, which the web chat already respects.
2. **Separate bot service calling `/api/chat` over HTTP.** Cleaner separation but a second deployment, service-to-service auth, double rate limiting. Rejected by the user.
3. **LIFF (the web chat inside LINE).** Fastest, but not a chat with Flex cards. Rejected by the user; could be added later as a link.

Chosen by the user: approach 1.

## Design

### Request flow

`POST /api/line/webhook` (nodejs runtime, `maxDuration = 60`):

1. Read the raw body. Verify `X-Line-Signature` with a timing-safe comparison. Missing or wrong signature: 401, nothing processed. Missing `LINE_CHANNEL_SECRET`/`LINE_CHANNEL_ACCESS_TOKEN`: 503; the rest of the app is unaffected.
2. Return 200 quickly and do the work after the response with Next's `after()` so LINE's webhook timeout is never the limit. Events are handled independently; one failing event must not stop the others.
3. Skip redelivered events and duplicates (unique `webhookEventId`, short retention).
4. Per event type: `follow` → welcome message; `message/text` → answer; `message/location` → district; `postback` → card button actions; other message types → a short "text and location only" reply; `unfollow` → delete that user's stored thread. Group and room sources are ignored.
5. For a text message: start the loading animation (about 20 s, renewed once if needed), enforce the per-user rate limit and LINE's own daily cap (see below; reuse `dailyLimitResponse` wording), load the thread, run the pipeline, convert the result to LINE messages, reply with the reply token. If the reply fails because the token expired, log the error type and drop it; do not push.
6. Save the new turn (redacted) to the thread.

### Using the pipeline in-process

`chatResponse()` builds a UI-message stream and wraps it in a `Response`. The builder should expose the underlying chunk stream (a small refactor that leaves the web route's behaviour unchanged) and fold it into the same message parts the web client builds (`data-answer`, `data-guidance`, `data-block`, `data-report`, `data-case-status`, `data-clarify`, text parts, source parts). The LINE route then works on parts, never on raw HTTP. Request body: the last 6 turns (`MAX_TURNS`, as on the web) from the stored thread, `locale: "th"`, `context: { district, report_id }` from the thread, `voice` unset.

### Thread state

New table in `infra/schema.sql` (applied to local and Neon): `line_threads(user_key text primary key, history jsonb, district text, report_id text, updated_at timestamptz)` plus a small `line_events(event_id text primary key, created_at)` for dedupe.

- `user_key` is an HMAC of the LINE user ID with a server secret, so the database holds no raw LINE ID. Because the bot never pushes, the raw ID is only needed transiently per request.
- History holds the last 6 turns as redacted text, each assistant turn written by the web's own `messageText()` (`lib/chat-transport.ts`) applied to the folded parts. That function already turns a clarify turn into its exact question, a report or case-status turn into its marker, and an answer into text plus guidance, which is what `pendingIntent` in `server/report.ts` matches on. It must be shared, not copied, so the two front doors cannot drift; a test must cover the flows "แจ้งปัญหา → district question → district name" and "case question → case id" through the LINE route without a classifier call. Rows older than 24 hours are deleted on write. The commands "ล้างประวัติ" and "เริ่มใหม่" clear the thread at once. Unfollow deletes it.
- The welcome message says in one plain Thai line what is kept and for how long, and how to clear it.
- A short note for the DPO review: this stores a pseudonymous identifier and conversation text for up to 24 h. Flag it to the DPO before the demo is promoted beyond the judges. It does not block building.

### Parts → LINE messages

A pure module, `server/line/flex.ts` (and helpers), turns parts into at most 5 LINE messages, in this order. Flex cards use the design tokens as literals (LINE has no CSS variables).

1. **Emergency** (`kind: "emergency"`) first when present: red-tinted card, one large tappable `tel:` button per number, the reassurance line.
2. **Privacy guard** notice, when a sensitive value was redacted: a small info bubble.
3. **Answer card**: heading with the agency dot and name, the answer text with its `[n]` markers kept, a divider, "ข้อมูล ณ {Buddhist-year date}", then the numbered sources as link rows (title, domain, trust tier). Stale sources get a "ข้อมูลอาจเก่า" tag. Long text is split across bubbles of one carousel rather than truncated.
4. **General guidance**: its own amber bubble labelled "คำแนะนำทั่วไปจาก AI · ไม่มีหน้าราชการยืนยัน", after the answer, never inside it. A not-found answer is a card of its own with the closest related pages as links.
5. **Blocks** in one carousel where possible: steps, checklist, callout, fees/table, deadline, status tracker, place cards (name, hours, open/closed, distance, phone button, map link), report split (one bubble per agency with reason, ETA marked sample, a "ส่งเรื่อง (จำลอง)" postback button), case status timeline. Any block kind without a mapping falls back to its plain text, never to nothing.
6. **Quick replies** attached to the last message: the quick-reply chips, clarify options (district list shows the first 12 plus a "ส่งตำแหน่ง" location button; the rest by typing a district name), and the web's clarify kinds `intent`, `district`, `issue`, `case`.

Every Flex message has a meaningful `altText` (the answer's first line, at most 400 characters). Mock blocks keep "จำลอง". If a card would exceed LINE's size limits, drop optional sections in a fixed order (related pages, source tier tags) before dropping content.

### Inputs beyond plain text

- **Location message**: resolve to a district with the existing `district-geo`, store it on the thread, confirm in one line, and re-ask the last question that needed a place so the judge sees the places card without retyping.
- **Chips and card buttons** use message actions (text appears as the user's own bubble) so history stays natural; the report submit button is a postback that calls the existing mock submit and replies with the submitted report and status cards.
- **Rich menu**: four entries (ถามบริการ, แจ้งปัญหา, ติดตามเรื่อง, เบอร์ฉุกเฉิน) created by a script, in the same visual language. The builder chooses how to produce the image; if it cannot be made to look right, ship without a rich menu rather than a poor one.
- **Dev gallery**: when `LINE_DEV_GALLERY=on`, the text `!gallery` replies with every card kind from the fixtures so the owner can check appearance on a real phone. Off in production.

### Errors

Any pipeline failure replies with an error card ("ขออภัย เกิดข้อผิดพลาด" and a retry quick reply). Invalid Flex rejected by LINE: log the error type and send the plain-text fallback of the same content. Logs carry event type, intent, latency, error type; never message text or any LINE ID.

### Daily cap

LINE has its own counter so judges on LINE and on the web cannot lock each other out: a `usage_daily.line_requests` column and `DAILY_LINE_LIMIT` (unset or 0 means no cap, as for the web), via a small generalisation of `takeDailySlot()` in `server/usage.ts`. Set both limits generously for the judging days; the owner chooses the numbers when deploying.

### Configuration

`LINE_CHANNEL_SECRET`, `LINE_CHANNEL_ACCESS_TOKEN`, `DAILY_LINE_LIMIT`, optional `LINE_DEV_GALLERY`. Add them to `docs/DEPLOY.md`, mark sensitive. The owner creates the Messaging API channel in the LINE Developers console, sets the webhook URL to `https://bkk-aio.vercel.app/api/line/webhook`, turns "Use webhook" on and auto-reply off, and puts the secrets in `.env` and Vercel (never in the chat).

## Verification

- Unit tests: signature check (valid, wrong, missing, tampered body); thread store (24 h expiry, clear, unfollow); the parts→messages mapper for every block kind and every answer outcome (cited, guidance, not-found, refused, emergency), asserting message count ≤ 5, size limits, altText present, and that guidance never appears inside the cited card.
- Every generated message is also checked against LINE's own message validation endpoint in a script run with the real channel token, so invalid Flex is caught before a judge sees it.
- Webhook integration test with signed fake payloads and the fake LLM provider: text, location, postback, follow, unfollow, redelivery, over-limit.
- The owner checks appearance on a real phone with the dev gallery, in light and dark mode, and on a small screen.
- Before calling it done: send real messages from a real LINE account covering ask, report-to-submit, status, emergency wording, a place question with and without location, and "ล้างประวัติ".

## Left to the builder

The exact Flex layout of each card (within the tokens above and LINE's limits), how the chunk stream is exposed from `chat.ts`, the rich-menu image, retention-sweep mechanics, and wording of the welcome and unsupported-type messages (Thai, plain, no marketing tone).

## Decisions

Made with the user (2026-11-27): in-process webhook in the existing app; no LIFF, no separate service; Flex cards, designed to look polished; for judges and the public; time pressure is not a constraint, quality is.

My calls, open to correction: a separate daily cap for LINE; 24 h pseudonymous thread storage with hash keys; no push messages, reply only; rich menu with four entries (ship without it if it looks poor); location message re-asks the last place question; unsupported message types get a polite reply; groups ignored; dev gallery behind an env flag.
