# Deploying BKK AIO

The app is one Next.js project (`apps/web`) plus a Postgres database with pgvector. Indexing does not run on the host: it runs on a developer machine and the result is copied up.

```
developer machine                         hosted
crawl + index (Python) ──▶ local Postgres ──make push-index──▶ Postgres (Neon)
                                                                   ▲ read
                                                    Next.js app (Vercel): pages + /api
```

## What you need

- A Vercel account (the Hobby plan is enough for a non-commercial demo).
- A Postgres database with the `vector` extension. Neon works and can be created from Vercel's Storage tab, which also sets `DATABASE_URL` on the project.
- A model key (`OPENAI_API_KEY` or `OPENROUTER_API_KEY`).

## Steps

1. **Create the Vercel project** from `apps/web` (set it as the root directory). The framework is detected as Next.js.
2. **Create the database** and copy its connection string. Use the pooled connection string for the app.
3. **Set environment variables** on the project (Production):

   | Variable | Value |
   | --- | --- |
   | `DATABASE_URL` | the pooled connection string (set automatically by the Neon integration) |
   | `LLM_PROVIDER` | `openai` or `openrouter` |
   | `OPENAI_API_KEY` or `OPENROUTER_API_KEY` | the key. Mark it sensitive |
   | `LLM_MODEL_ID`, `LLM_FAST_MODEL_ID`, `EMBEDDING_MODEL_ID`, `EMBEDDING_DIM` | exactly the values used when the index was built |
   | `DAILY_CHAT_LIMIT` | for example `300`. Every answer costs model money; this caps the day |
   | `RATE_LIMIT_PER_MIN` | `20` |
   | `VOICE_SIGNING_SECRET` | a fresh random value of at least 32 characters, e.g. from `openssl rand -base64 32`. Mark it sensitive. Required for voice: without it voice mode and its entry buttons are hidden, `/api/voice/session` and `/api/voice/speak` answer 503, and typed chat works as before. Never reuse a local value |
   | `PAXA_API_KEY` | the Paxa Labs key (optional). Mark it sensitive. Paxa reads answers aloud only together with `PAXA_PUBLIC_OUTPUT=on`; otherwise OpenAI does |
   | `PAXA_PUBLIC_OUTPUT` | leave unset (or `off`) on Paxa's free plan, whose audio is for evaluation only. Set `on` only after Paxa Starter (or higher) is bought |
   | `PAXA_CONCURRENCY` | `1` while Paxa is on the free plan; `2` once Paxa Starter is bought (together with `PAXA_PUBLIC_OUTPUT=on`). How many speak requests one answer runs at once with the Paxa voice: a second request on the free plan is refused and the answer switches to the OpenAI voice. Ignored when answers use OpenAI, which always runs 2 |
   | `STT_PROVIDER` | optional. `openai` (default) listens live through OpenAI realtime; `paxa` records each turn and the server forwards it to Paxa's batch STT (needs `PAXA_API_KEY` and `PAXA_PUBLIC_OUTPUT=on`). Voice is hidden if the chosen service is not usable |
   | `TTS_PROVIDER` | optional. `auto` (default): Paxa when allowed, OpenAI as fallback. `paxa` or `openai`: only that service, with no fallback to the other |
   | `TTS_VOICE` | optional Paxa voice id; default `baitoey` |
   | `LLM_MAIN_REASONING` | optional reasoning effort for the answer model (`none`, `low`, …). Unset keeps the provider default. `low` roughly halved time to first word in one check but its answer quality is not evaluated, so it is off |
   | `LINE_CHANNEL_SECRET` | required for the LINE bot (see [LINE chat](#line-chat)); you get it when the channel is created. The channel secret. Mark it sensitive. Without it `/api/line/webhook` answers 503 |
   | `LINE_CHANNEL_ACCESS_TOKEN` | required for the LINE bot. The long-lived channel access token. Mark it sensitive. Without it `/api/line/webhook` answers 503 |
   | `DAILY_LINE_LIMIT` | cap on LINE questions per day, counted separately from `DAILY_CHAT_LIMIT` (`usage_daily.line_requests`). Unset or `0` means **no cap at all on model spend from LINE**: every question is a paid model call. Set it for the judging days, for example `300` |
   | `LINE_DEV_GALLERY` | leave unset in production. `on` makes the bot answer `!gallery` and `!gallery N` with every card design, for checking on a phone |

   Voice mode listens with OpenAI (the same `OPENAI_API_KEY`), so it is hidden when `LLM_PROVIDER` is `fake` or no OpenAI key is set. It is Thai only (`/th/voice`).

   The embedding model must match the index. A different model returns no useful search results.
4. **Copy the index up.** Put the database's direct (non-pooled) connection string in the local `.env` as `REMOTE_DATABASE_URL`, then run `make push-index`. Run it again after each crawl.
5. **Deploy**, then check `/api/health` and ask one question.

## Things to know

- **Cost.** Anyone with the URL can ask questions, and each answer is a paid model call. `DAILY_CHAT_LIMIT` is counted in the database, so it holds across serverless instances. The per-minute limit is per instance and only slows a single client down.
- **Schema changes.** `make push-index` runs `infra/schema.sql` on the hosted database, and every statement there is idempotent (`if not exists`). The voice-session counter (`usage_daily.voice_sessions`, a daily cap of 200 transcription secrets) arrives that way. To add it without pushing the index, run once: `psql "$REMOTE_DATABASE_URL" -c "alter table usage_daily add column if not exists voice_sessions int not null default 0"`. Until then the cap is not enforced (the counter fails open, like the chat cap).
- **Voice clips.** The fixed phrases voice mode plays (cues, the filler, errors, report lines) are files in `apps/web/public/voice/`, made with OpenAI's voice. After Paxa Starter is bought and `PAXA_PUBLIC_OUTPUT=on` is set, remake them in the Paxa voice so they match the answers, commit, and redeploy: `PAXA_PUBLIC_OUTPUT=on pnpm voice:phrases --provider paxa` in `apps/web` (reads `PAXA_API_KEY` from the root `.env`; only changed clips are remade).
- **Voice cost.** Each listening session is a paid OpenAI realtime transcription, capped at 200 sessions a day across visitors (`usage_daily.voice_sessions`) and 10 a minute per client. Each spoken line is one TTS request (60 a minute per client), and only text the server signed can be spoken.
- **Privacy.** The web chat does not store chat text on the server; questions are sent to the model provider to be answered. The LINE bot does keep a short, redacted conversation history for 24 hours: see [what the bot stores](#6-what-the-bot-stores).
- **Not official.** The first-visit notice says the service is a demo and not an official government service. Keep it when the URL is public.
- **Database size.** About 20 KB per indexed chunk including indexes. Check the host's free-plan storage limit against `select pg_size_pretty(pg_database_size(current_database()))`.

## LINE chat

The app is also a LINE bot: the webhook is `/api/line/webhook` (`apps/web/src/app/api/line/webhook/route.ts`). It reuses the same answering pipeline as the web chat, so the index and the model variables above apply unchanged.

### 1. Variables

The variables are in the table above. `LINE_CHANNEL_SECRET` and `LINE_CHANNEL_ACCESS_TOKEN` (both sensitive, both required) only exist once the channel is created, so they are set in step 5 of section 3, followed by a redeploy. Set `DAILY_LINE_LIMIT` at the same time. Leave `LINE_DEV_GALLERY` unset in production.

### 2. Schema

The LINE tables and column are in `infra/schema.sql` (`line_threads`, `line_events`, `usage_daily.line_requests`) and every statement is idempotent, so applying the whole file is safe to repeat. They arrive the same way as earlier schema changes: `make push-index` runs the file on the hosted database. To add them without pushing the index, apply the whole file once against the direct connection string:

```sh
psql "$REMOTE_DATABASE_URL" -f infra/schema.sql
```

Until the tables exist the bot does not work for questions. Every question loads the conversation from `line_threads` first, and that fails, so every question, "ล้างประวัติ" and the retry button get the "ขออภัย เกิดข้อผิดพลาด" error card. Only the welcome message and the fixed replies (see [section 5](#5-rich-menu-and-fixed-replies)) still work. Without `line_events` a redelivered event can be answered twice, and without `usage_daily.line_requests` the `DAILY_LINE_LIMIT` cap is not enforced. Apply the schema before the first message is sent: it is step 4 of section 3.

### 3. LINE console

1. In the LINE Developers console create a Messaging API channel (a LINE Official Account is created with it).
2. Messaging API tab: set the Webhook URL to `https://bkk-aio.vercel.app/api/line/webhook` and turn **Use webhook** on.
3. In the LINE Official Account Manager response settings turn **Auto-reply messages** off and **Greeting messages** off (the bot sends its own welcome; auto-reply would answer on top of it).
4. Apply the schema to the hosted database (Neon), from the repo root, with the direct connection string in the local `.env` as `REMOTE_DATABASE_URL` (see [section 2](#2-schema)). Safe to repeat. Skip it only if `make push-index` ran after the LINE tables were added.

   ```sh
   psql "$REMOTE_DATABASE_URL" -f infra/schema.sql
   ```

5. Issue a long-lived channel access token. Set it and the channel secret as `LINE_CHANNEL_ACCESS_TOKEN` and `LINE_CHANNEL_SECRET` (sensitive) on the Vercel project, together with `DAILY_LINE_LIMIT`, then **redeploy** (`make deploy`): environment changes only reach a new deployment.
6. After the redeploy, press **Verify** next to the Webhook URL. It must succeed: an empty `{ "events": [] }` that is signed correctly returns 200. Before the redeploy it fails (the webhook answers 503).
7. Add the bot as a friend with the QR code and send a message.

### 4. Check every card against LINE's validator

```sh
cd apps/web
LINE_CHANNEL_ACCESS_TOKEN=... pnpm line:validate     # or put the token in the repo-root .env
```

This asks LINE's own validation endpoint (`POST /v2/bot/message/validate/reply`) about every message the bot can produce: all gallery pages, the system messages (welcome, error, limits, cleared, district) and a few composed answers (cited, not found, emergency, report draft, case status). Nothing is sent to anyone. It prints one line per fixture (`OK`, or `REJECTED` with the fixture name and LINE's error detail) and exits non-zero if any is rejected or the token is missing. Run it after any change to the cards. It is a vitest file (`src/server/line/validate.live.test.ts`) that `pnpm test` skips unless `LINE_VALIDATE_LIVE=on` is set, which `pnpm line:validate` does.

### 5. Rich menu and fixed replies

```sh
cd apps/web
pnpm line:rich-menu            # needs LINE_CHANNEL_ACCESS_TOKEN
```

Creates the four-button menu (ถามบริการ, แจ้งปัญหา, ติดตามเรื่อง, เบอร์ฉุกเฉิน; each cell sends a text message): "ถามเรื่องบริการราชการ", "แจ้งปัญหา", "ติดตามเรื่องที่แจ้งไว้" and "เบอร์ฉุกเฉิน". The first and the last are fixed replies (below); "แจ้งปัญหา" and "ติดตามเรื่องที่แจ้งไว้" go through the normal report and status flow. It uploads `apps/web/public/line/rich-menu.png` and sets it as the default for all users. Running it again deletes the menu with the same name (`bkk-aio-main`) first and replaces it. If the script fails after deleting the old menu, run it again: that fixes it. `pnpm line:rich-menu --render` remakes the image first with headless Chrome (set `CHROME_PATH` when it is not at the macOS default); `--render-only` only remakes the image and needs no token. The bot works without a rich menu.

Fixed replies. The bot answers these exact texts itself (spaces around them are ignored; any other text, even one that contains them, is a normal question). They need no model call, are not counted against `DAILY_LINE_LIMIT`, are not rate limited, and do not read or change the conversation, so they work even when the cap is reached or the database is down (`apps/web/src/server/line/handler.ts`, `shortcuts.ts`, `rich-menu.ts`):

| Text | Sent by | Reply |
| --- | --- | --- |
| `เบอร์ฉุกเฉิน` | the emergency cell | the emergency numbers card (1669, 191, 1323, 1300) with call buttons |
| `ถามเรื่องบริการราชการ` | the ask cell | "พิมพ์คำถามได้เลย …" with three example questions as chips (บัตรประชาชนหาย ทำไง, เช็คเบี้ยผู้สูงอายุ, ต่อภาษีรถ: the web chat's chips, `home.chips` in `th.json`) |
| `ถามเรื่องบริการ` | the "ask" chip of the welcome, cleared and clarify replies (`chat.intentOptions.ask`) | the same prompt and chips |

"ล้างประวัติ" and "เริ่มใหม่" delete the conversation. A question that reads as an emergency (for example "ช่วยด้วย หายใจไม่ออก") gets the matching numbers card first even when the answer is refused by the rate limit or the daily cap, or fails.

### 6. What the bot stores

- Per LINE user: the last few messages of the conversation, the chosen district, the id of a report draft or submitted case, and a pending place question (`line_threads`). The key is a pseudonym: an HMAC of the LINE user id, not the id itself.
- Kept 24 hours since the last message, then deleted: every webhook request (LINE's Verify included) and every conversation read deletes rows older than 24 hours. The user can send "ล้างประวัติ" (or "เริ่มใหม่") to delete it at any time, and unfollowing the bot deletes it.
- With no traffic at all nothing runs the deletion. After the demo, delete by hand from the repo root:

  ```sh
  # what the 24-hour rule would delete
  psql "$REMOTE_DATABASE_URL" -c "delete from line_threads where updated_at < now() - interval '24 hours'"
  # after the demo: every conversation
  psql "$REMOTE_DATABASE_URL" -c "delete from line_threads"
  ```
- `line_events` holds only webhook event ids (to ignore redeliveries).
- The welcome message tells users this. The DPO has reviewed and accepted it.
- As on the web, messages are sent to the model provider to be answered, and the bot is a demo, not an official service.

### 7. Limits of the design

- Reply-only: the bot never pushes a message, so it cannot notify anyone when a case changes.
- One user is one conversation. Groups and multi-person chats are ignored.
- Text and location only; other message types get a short "text and location only" reply.
- LINE measures Flex message JSON in UTF-8 bytes (Thai is 3 bytes a character): 28 000 bytes per bubble and 45 000 per carousel are the limits the app keeps to (LINE's own are 30 KB and 50 KB). Larger content is trimmed, not sent broken.

### 8. Troubleshooting

| Symptom | Likely cause and what to do |
| --- | --- |
| Verify fails, or the log shows 401 from the webhook | `LINE_CHANNEL_SECRET` does not match the channel (wrong channel, or a stale value). Fix it in Vercel and redeploy |
| Webhook answers 503 | `LINE_CHANNEL_SECRET` or `LINE_CHANNEL_ACCESS_TOKEN` is missing on the deployment |
| The bot never replies | Webhook URL wrong or **Use webhook** off; or Auto-reply messages is still on in the Official Account Manager; or `DAILY_LINE_LIMIT` is reached (the user gets the daily-limit message) |
| A card is missing or replaced by plain text | LINE rejected the Flex message. Look for `line_flex_rejected` in the Vercel logs (it has the HTTP status), then run `pnpm line:validate` to find the fixture |
| Every question (and "ล้างประวัติ") gets the "ขออภัย เกิดข้อผิดพลาด" card, but the welcome and "เบอร์ฉุกเฉิน" work | The schema is not applied: `line_threads` does not exist. Run `psql "$REMOTE_DATABASE_URL" -f infra/schema.sql` ([section 2](#2-schema)); no redeploy needed |
| The user sees the "ขออภัย เกิดข้อผิดพลาด" card | Something failed while answering. Look for `line_error`, `line_run_failed` or `line_ask_failed` in the Vercel logs. `line_run_failed` with `ChatRunError` after about 40 s means the model did not answer in time (the run is stopped at 40 s so the reply still arrives). The "ลองอีกครั้ง" button re-runs the last question |
| Same reply twice | The first delivery timed out; `line_events` should ignore redeliveries, so check that the schema was applied |

### 9. Before the judges

Do all of these on the production deployment, in this order:

1. Apply the schema to Neon: `psql "$REMOTE_DATABASE_URL" -f infra/schema.sql` (section 3, step 4).
2. Set `DAILY_LINE_LIMIT` on the Vercel project (for example `300`) and redeploy. Unset means no cap on model spend.
3. `pnpm line:validate` in `apps/web` with the real `LINE_CHANNEL_ACCESS_TOKEN`: every line must be `OK`. A 401 on every line means the token is wrong, not that the cards are fine.
4. `pnpm line:rich-menu` in `apps/web`.
5. A pass on a real phone, in the LINE app:
   - add the bot as a friend (the welcome arrives);
   - tap each of the four rich-menu cells;
   - a question with a cited answer (for example "บัตรประชาชนหาย ทำไง") and one the index cannot answer;
   - a place question with no district ("สำนักงานเขตใกล้ฉัน"), answered once with a district chip and once with a location share;
   - report a problem → submit → track it;
   - distress wording ("ช่วยด้วย หายใจไม่ออก"): the numbers card comes first;
   - a message with a 13-digit national ID: the privacy notice, and the number is not echoed;
   - a sticker: the "text and location only" reply;
   - "ล้างประวัติ";
   - block the bot (its conversation is deleted).

## The current deployment

| | |
| --- | --- |
| URL | <https://bkk-aio.vercel.app> |
| Vercel project | `bkk-aio`, Hobby plan, functions in `sin1` (Singapore) |
| Database | Neon `bkk-aio-db` in Singapore, created through Vercel's marketplace, which sets `DATABASE_URL` on the project |
| First deployed | 2026-11-25, with 572 indexed pages |

Redeploy after a code change, from the repo root:

```sh
make deploy
```

It runs `vercel deploy --prod` in `apps/web` with the project's own Vercel login (`~/.vercel-poomsc`; set `VERCEL_CONFIG` to use another).

Refresh the hosted index after a crawl, from the repo root:

```sh
make push-index
```

Two things that cost time on the first deploy:

- A project created with `vercel project add` has no framework preset, so the build succeeds but every route returns 404. `apps/web/vercel.json` sets `"framework": "nextjs"`.
- For a minute after replacing a broken deployment, some URLs still return its cached 404.

Deployments are made from the CLI. The GitHub repository is not connected to Vercel, so a push does not deploy.
