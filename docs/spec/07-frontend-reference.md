# 07 — Frontend reference

What we take from open-source chat UIs, and how the web app is built as a result. Researched 2026-11-24. We borrow structure and patterns only; no code is copied from these projects.

## Decisions

1. **Components are stock shadcn/ui.** Only colours and the font come from the design system. Radius, spacing, shadows and type scale stay at shadcn defaults.
2. **Chat streaming uses the AI SDK's UI message stream protocol**, written by a Next.js route handler and consumed with `useChat`. This replaces the hand-rolled event stream in spec v0.2, and the FastAPI service that first emitted it (decision 14).
3. **Folder structure follows the Vercel chatbot template**, cut down to what a no-account, single-thread app needs.

## What was reviewed

| Project | What it is | What we take | What we skip |
| --- | --- | --- | --- |
| [vercel/chatbot](https://github.com/vercel/chatbot) (about 21,000 stars) | The reference Next.js App Router chat app | Folder layout (`components/chat`, `components/ui`, `hooks`, `lib/ai`); one message component that switches on part type; greeting and suggested actions as the empty state | Auth, sidebar history, database persistence, artifacts, model selector |
| [miurla/morphic](https://github.com/miurla/morphic) (about 9,400 stars, Apache-2.0) | Answer engine with sources, the closest product shape to ours | A render layer keyed by part type; streaming helpers kept apart from UI; an `evals/` folder in the repo | Spaces, library, auth, usage budgets |
| [shadcn/ui AI Elements](https://ui.shadcn.com/docs/ai-elements) | Chat patterns built from shadcn components, copied into the repo by the CLI | The whole chat surface: message list, bubbles, prompt input, suggestions, sources, inline citation | Code, terminal, plan, sub-agent and tool components |
| [AI SDK UI](https://ai-sdk.dev/docs/ai-sdk-ui/stream-protocol) | `useChat` hook and its wire protocol | The protocol and the hook | The JavaScript server side; our server is Python |
| [vercel/ai `examples/next-fastapi`](https://github.com/vercel/ai/tree/main/examples/next-fastapi) | Official Next.js + FastAPI example of the protocol | The server pattern: a `StreamingResponse` with `text/event-stream` and the protocol header | |
| [assistant-ui](https://github.com/assistant-ui/assistant-ui) (about 13,400 stars, MIT) | Chat component library with its own runtime layer | Nothing. It is capable, but it adds a second component system and runtime on top of shadcn | |

Two findings that changed the plan:

- Vercel's separate AI Elements library says it is moving into shadcn/ui and will be deprecated at the end of November 2026. The shadcn version is the one to use, which fits the "stock shadcn" decision.
- The AI SDK docs state the stream protocol can be served from another language and name FastAPI, so a Python backend is a supported path, not a workaround.

## Theme

> **2026-11-27:** the palette moved to the ถามรัฐ kit (background #fafafa, text #0f1b2d, emerald #0b6b4b, muted #5b6573, accent #e8f3ee; dark mode re-tuned). The table below shows the earlier values; `globals.css` is the source of truth.

`apps/web/src/app/globals.css` sets shadcn's CSS variables from the design system's [`tokens.json`](../reference/ci/tokens.json). Hex values are used as they are.

| shadcn variable | Design-system token | Light | Dark |
| --- | --- | --- | --- |
| `--background` | `bg` | #f5f5f7 | #000000 |
| `--foreground`, `--card-foreground`, `--popover-foreground`, `--secondary-foreground` | `text` | #1d1d1f | #f5f5f7 |
| `--card`, `--popover` | `surface` | #ffffff | #1c1c1e |
| `--primary`, `--ring` | `emerald` | #0a7a55 | #34c38f |
| `--primary-foreground` | `on-emerald` | #ffffff | #04140e |
| `--secondary`, `--muted` | `surface-2` | #f0f0f3 | #2c2c2e |
| `--muted-foreground` | `text-2` | #6e6e73 | #a1a1a6 |
| `--accent` | `emerald-soft` | #e6f4ee | #0f3426 |
| `--accent-foreground` | `emerald` | #0a7a55 | #34c38f |
| `--destructive` | `swing-red` | #c8372d | #ff6b5e |
| `--border`, `--input` | `separator` | #3c3c4324 | #54545899 |

Extra variables for meaning, used only on Badge and Alert: `--warning` / `--warning-soft` (`temple-gold`, `gold-soft`), `--info` / `--info-soft` (`klong-blue`, `blue-soft`), `--destructive-soft` (`red-soft`), and one dot colour per agency tag (`emerald`, `temple-gold`, `klong-blue`, `slate`, `indigo`, and `text-2` for all other agencies).

- **Font (updated 2026-11-27, ถามรัฐ kit):** Sarabun (weights 400–700) as `--font-sans` for body text, and Sao Chingcha (Light, Regular, Bold, from the CI kit, `src/app/fonts/`) as `--font-heading` for h1/h2, the product name and big numbers, both through `next/font`.
- **Thai line height:** body text uses a relaxed line height (1.6) so tone marks and vowels above and below the line are not clipped. This is the one type setting kept from the design system, because it is a legibility need, not a style choice.
- **Dark mode (updated 2026-11-29):** off. The site is light only and ignores the system setting, because the landing art and the design kit have no dark version and a dark system theme left light text on the landing's white surfaces. The dark tokens and `dark:` classes stay in place but only apply under `<html data-theme="dark">`, which nothing sets; turning dark mode back on means designing a dark landing first. `next-themes` was removed because its inline script raises a React error when the layout re-renders in the browser.
- **Not carried over:** the design system's radius scale, shadow tokens, type scale and its React bundle. `--radius` stays at the shadcn default, which is also 10 px.

## Components

Everything is a stock shadcn component or a thin composition of them. No new primitives.

| Our piece | Built from |
| --- | --- |
| Message list | `message-scroller` (follows the stream only while the reader is at the bottom; has a 44 px scroll-to-end button; viewport is a labelled region and content is `role="log"`). On the ask route it is the only vertical scroller; see the layout contract in [02](02-ux.md#layout) |
| User and assistant messages | `message`, `bubble`: the user's message is a neutral pill (`secondary` tokens); the assistant's reply has no bubble |
| Ask box | `input-group` / Prompt Input as a white pill with a 3:1 edge, soft shadow and round send button; Enter sends, Shift+Enter adds a line |
| Example prompts | Suggestion |
| Source list under an answer | Sources pattern (`trace`, collapsible) |
| Citation marker in text | A numbered inline chip (`[n]`, text-sm, keeps the line height) whose accessible name includes the source title; its 44 px target is an invisible centred `::after` box; no hover card |
| Waiting and streaming | `spinner`, shimmer utility |
| Answer card, report split card, case page blocks | `card`, `item`, `separator` |
| Agency, status, MOCK, unverified, stale, demo-mode tags | `badge` with the extra colour variables |
| Case timeline | A list of `item` rows with a status `badge`; no custom timeline graphic |
| District picker | `command` in a `popover` |
| Language switch | `toggle-group` |
| Disclaimer, emergency notice, not-found | `alert` |
| Dates | `LocalDate`: `<time datetime>` with locale text (Thai: Buddhist year), day in Bangkok |
| First-visit notice, clear-chat confirmation | `dialog`, bounded to the viewport with a scrolling body |
| Sources page | `table`, `input`, `pagination` |
| Feedback | `button` (icon), `textarea` in a `popover` |

The names used elsewhere in this spec (AnswerCard, ReportSplitCard, CaseTimeline, AgencyTag, MockTag) are these compositions, not custom-drawn components.

## Chat architecture

```
browser                                   Next.js route handler (same app)
useChat ── POST /api/chat ──────────────▶ intent → retrieve → answer / split / status
   ▲        { messages (last 6 turns), locale, context }        │
   └────── SSE: UI message stream ◀──── text, source-url, data-*  └─ Postgres + pgvector (read only)
```

- **Client:** `useChat` with `DefaultChatTransport({ api })`. `prepareSendMessagesRequest` trims the body to the last six turns as text, plus `locale` and `context`. Messages live in the hook and in `sessionStorage`; the server stays stateless.
- **Server:** `createUIMessageStream` in `apps/web/src/server/chat.ts`, returned with `createUIMessageStreamResponse`. Each chunk is one `data: <json>` line with the header `x-vercel-ai-ui-message-stream: v1`; the stream ends with `data: [DONE]`. There is no separate API service (decision 14).
- **Rendering:** one `message-parts.tsx` switches on `part.type`. A new flow means one new part type and one new component, nothing else.
- **Typed parts:** the part types below are declared once in `lib/chat-types.ts` and used by the route handler as well, so client and server share one definition.

| Chunk | Carries | Rendered as |
| --- | --- | --- |
| `text-start`, `text-delta`, `text-end` | Answer text | Assistant bubble |
| `source-url` | One per citation: `sourceId`, `url`, `title` | Source list |
| `data-intent` | `{ intent, confidence }` | Not rendered; picks the waiting label |
| `data-guidance` | `{ text }`, updated in place while it streams | "General guidance from AI" section, separate from cited text |
| `data-spoken` | Only when the request has `voice: true`. `{ lines: [{ text, sig, kind: opening \| body \| closing }], general, done }`, one part with a fixed id that grows line by line and arrives before any written part | Voice mode speaks each new line; not rendered in the typed chat |
| `data-answer` | `{ answer_id, not_found, refused, general?, as_of, translated, citations: [{ url, domain, trust_tier, agency, fetched_at, is_stale }], related? }` | As-of line, stale and translation notices, not-found alert. `general: true` moves the streamed text into the guidance section |
| `data-block` | `{ kind, … }` (`BlockData`, `components/blocks/types.ts`), stable id `block-<kind>`. Server-emitted kinds only: `emergency` and `privacy-guard` (before everything else, from deterministic rules on the last message; `privacy-guard.original` is always empty), then after the answer `map-list` / `place-card` (id `block-map`: a place question with `context.district` set lists that district's office plus the 2 nearest, a named office gives one card; `distanceKm` is never set, the browser computes it from the visitor's in-memory position) or else `location-request` (not when a `handoff` card shows the service is online), `hotline`, `quick-replies`. Also from the server: `city-alert` before the answer; answer cards after it ([03 § Answer cards](03-api-data.md#answer-cards)); `weather` / `air-quality`; `booking`, `consent` and the success `callout` of the simulated booking; `doc-reader` for a photo. The client derives the other blocks | Answer blocks C30, C27, C17, C11–C14, C20–C23, C31, C34, C36, C37, C08/C09, C07, C15/C16, C21, C33, C29, C24, C19 |
| `data-clarify` | `{ kind, question, options }` | Question with option chips or the district picker |
| `data-report` | The `Report` object | Report split card |
| `data-case-status` | `{ cases: CaseStatus[] }` | Case blocks |
| `error` | `{ errorText }` | Generic error alert with retry |
| `start`, `finish`, `[DONE]` | Framing | |

Submitting a report is a normal `POST /reports/{id}/submit`; the client then replaces that message's `data-report` part with the response.

### States

`useChat` gives four statuses, and the UI follows them directly.

| Status | UI |
| --- | --- |
| `submitted` | Spinner in the message list; send button becomes Stop |
| `streaming` | Text streams in; Stop stays; the list sets `aria-busy` |
| `ready` | Input enabled |
| `error` | A message by failure kind (generic, rate limited, offline, invalid) and Retry except for invalid. The failed text goes back into the box. Server error text is never shown |

A reply that stops before `finish` is labelled incomplete with Try again. The server logs ids, intent, language, timing and error type only, never message text.

## Voice architecture

Design: [specs/2026-11-26-voice-mode-and-visual-pass-design.md](../superpowers/specs/2026-11-26-voice-mode-and-visual-pass-design.md).

```
browser                                          server (route handlers)
mic ══ WebRTC audio ══▶ OpenAI realtime transcription (server VAD)
 │   POST /api/voice/session ──▶ short-lived client secret (transcription session)
 │  final transcript ──▶ POST /api/chat { voice: true }
 │  ◀── data-spoken lines (signed), then the written answer
 │  each line ──▶ POST /api/voice/speak { text, sig, speed } ──▶ Paxa or OpenAI TTS, streamed PCM
 └─ PCM player (Web Audio) plays the chunks back to back
```

- **Listening** (`lib/voice/realtime-stt.ts`): `POST /api/voice/session` mints a 10-minute client secret for a transcription-only realtime session (`gpt-transcribe`, server VAD with 1200 ms silence and 500 ms prefix padding, near-field noise reduction, Thai keywords: the 50 districts and common services). The browser sends audio straight to OpenAI over WebRTC (`/v1/realtime/calls`); our server never receives audio. One connection is warmed on the "เริ่ม" tap and reused across turns (closed after 5 minutes idle, renewed after 25); the mic track is disabled except while listening. A turn joins every completed segment; no speech in 8 s or 60 s of listening ends it. `GET /api/voice/session` says whether voice can run here and how many speak requests to run at once, without minting anything. Limits: 10 secrets per minute per client and 200 per day across visitors (`usage_daily.voice_sessions`).
- **Listening, Paxa option** (`STT_PROVIDER=paxa`, `lib/voice/batch-stt.ts`, `POST /api/voice/transcribe`): the same `Listener` interface, so the controller is unchanged. Paxa's live STT is a WebSocket the browser cannot authenticate to, so the browser records one turn (MediaRecorder), finds its end from the mic level (1200 ms pause after speech, threshold calibrated on the first 300 ms), and sends it whole; the server forwards it to Paxa `/v1/stt` with the same Thai vocabulary. No live words while speaking. The audio passes through our server and is neither stored nor logged. `GET /api/voice/session` reports `stt` so the client picks the listener. `TTS_PROVIDER=paxa|openai` removes the Paxa→OpenAI fallback (`auto` keeps it).
- **Spoken answer** (`server/spoken.ts`): with `voice: true` the answer model writes a short spoken section first, one sentence per line; the server signs each line (HMAC-SHA256 with `VOICE_SIGNING_SECRET`, 10-minute expiry) and adds its own provenance lines (`opening`, `closing`). Report, status, help, refusal and not-found replies use fixed templates. Without a usable signing secret in production the route sends no `data-spoken` and voice is reported unavailable.
- **Speaking** (`/api/voice/speak`, `server/speech/tts.ts`): one signed line (≤ 400 characters) in, 24 kHz 16-bit mono PCM out (`audio/pcm;rate=24000`), `x-voice` names the voice. Paxa `paxa-tts-flash-v2` (`TTS_VOICE`, default `baitoey`) only when `PAXA_API_KEY` is set and `PAXA_PUBLIC_OUTPUT=on`; otherwise, or when Paxa fails before any audio, OpenAI `gpt-4o-mini-tts` voice `nova`. Once one line falls back, the client asks for OpenAI for the rest of the answer, so voices never change mid-answer. 60 requests per minute per client. Logs carry voice, length and timing, never text.
- **PCM player** (`lib/voice/pcm-player.ts`): one shared `AudioContext`, created and resumed inside the first tap (unlocks iOS). Streamed chunks are decoded to `AudioBuffer`s and scheduled back to back; the next line is fetched while one plays (2 requests at once with OpenAI, `PAXA_CONCURRENCY` with Paxa). `stop()` cuts playback and aborts pending requests (barge-in).
- **Fixed phrases** (`lib/voice/phrases.ts`, `phrase-catalog.ts`): start tone, "พูดได้เลยค่ะ", "กำลังฟังค่ะ", the "รอสักครู่นะคะ" filler, no-speech, error and report lines are static clips in `public/voice/*.pcm` with `manifest.json`, made by `pnpm voice:phrases` from the Thai message file. They never hit `/api/voice/speak`.
- **Voice screen** (`components/voice/`): `voice-machine.ts` is a pure state machine (intro, warming, idle, listening, heard, thinking, speaking, error) whose events carry a turn number so late results of an abandoned turn are dropped; `voice-controller.ts` runs its effects (listener, speculative chat request during the countdown, player, phrases, shared thread); `voice-mode.tsx` renders it. Spoken cues finish before the mic track is enabled.
- **Dev only:** `/[locale]/dev/voice-lab` (per-leg timings) is not found in production builds.

## Folder structure (`apps/web/src`)

```
app/
  [locale]/
    layout.tsx            # shell: header, disclaimer, footer
    page.tsx              # home
    ask/page.tsx
    report/[id]/page.tsx
    case/[id]/page.tsx
    districts/[slug]/page.tsx
    sources/page.tsx
    how-it-works/page.tsx
    privacy/page.tsx
    voice/page.tsx        # Thai only
  globals.css             # theme variables
components/
  ui/                     # shadcn, added by the CLI, not edited by hand
  chat/                   # chat.tsx, messages.tsx, message-parts.tsx, prompt.tsx, suggestions.tsx
  parts/                  # answer-meta.tsx, source-list.tsx, report-split.tsx, case-status.tsx, clarify.tsx
  site/                   # header.tsx, header-nav.tsx, demo-badge.tsx, locale-switch.tsx, coverage-stat.tsx
  voice/                  # voice-mode.tsx, voice-machine.ts, voice-controller.ts, voice-report.tsx, voice-entry.tsx
hooks/
lib/
  api.ts                  # typed REST calls
  chat-transport.ts       # DefaultChatTransport setup
  chat-types.ts           # message and part types
  voice/                  # realtime-stt.ts, pcm-player.ts, phrases.ts, phrase-catalog.ts, availability.ts
server/
  speech/                 # tts.ts, stt-session.ts, sign.ts, limits.ts, voices.ts
  spoken.ts               # spoken lines for data-spoken
i18n/                     # next-intl routing and request config
messages/                 # th.json, en.json
```

## Practices adopted

1. Render by part type, never by parsing answer text.
2. Keep the chat server stateless; the client owns the thread.
3. Follow the stream only while the reader is at the bottom, and give a way back.
4. Show a generic error and a retry; never show raw server errors.
5. Always offer Stop while a reply is streaming.
6. Give the empty thread a greeting and example prompts.
7. Render answer markdown with raw HTML off, and allow links only to URLs in the answer's citations.
8. Keep shadcn files in `components/ui` unedited so they can be updated by the CLI; put our compositions beside them. Exception (2026-11-25): focus-ring, field-edge and dialog-bounds fixes for WCAG contrast and zoom were made in a few `ui` files and must be kept when they are updated.
9. Keep evals in the repo and run them with one command.

## Versions and checks for phase 1

npm `latest` on 2026-11-24: `ai` 7.0.181, `@ai-sdk/react` 4.0.186, `next` 16.4.6, `next-intl` 4.16.0, `shadcn` CLI 4.23.0. Phase 1 pins exact versions that are at least 14 days old.

Verify against the installed versions before building on them:

| Check | Why |
| --- | --- |
| The exact shape of source parts | The AI SDK's protocol page and its streaming-data page describe them differently |
| How a transient data part is written on the wire | Not shown in the protocol docs. If unclear, `data-intent` is sent as a normal part and simply not rendered |
| Whether `message-scroller` pulls in an extra npm package (`@shadcn/react`) | The docs mention it; it affects version pinning |
| Licence of each shadcn component added | They are copied into the repo |

**Fallback:** if the protocol is not working end to end within half a day, drop `useChat` and read the same chunks with a small `fetch` stream reader. The chunk shapes and components do not change.


## Design-kit rebuild (2026-11-27)

The UI was rebuilt to match the exported ถามรัฐ design project (boards 01–09 and component sheets C·0–C·8), keeping the product name BKK AIO.

- **Routes:** `/` is the marketing landing page (`components/landing/**`, own nav, the app header hides itself there). `/ask` is the app: with no messages it shows the app home (greeting, topic tiles, voice hint, chips, composer; `components/site/app-home.tsx`); after the first message it is the chat. Map screen: `components/map/**`. Dev-only pages (not found in production): `/dev/blocks`, `/dev/answer`, `/dev/chat`, `/dev/map`, `/dev/voice-states`, `/dev/app-home`, `/dev/voice-lab`.
- **Answer blocks C01–C38:** typed in `components/blocks/types.ts` (`BlockData`), rendered by `BlockView` (`basics`, `places`, `flow` groups), labels in `messages/blocks/*.json`. One chat part, `data-block`, carries a block. The server emits emergency C30, privacy-guard C27, location-request C07, hotline C24 and quick-replies C19; the client derives C02 steps (markdown ordered lists), C05 sources, C06 action bar, C25 searching, C26 uncertain, C28 offline and C32 clarify-pick (`components/chat/derive-blocks.ts`). Since 2026-11-29 (decision 21) the client also derives C03 checklist (a bullet list after a lead line naming documents or things to bring), C04 callout (a line starting `ข้อควรระวัง:` / `Important:`, from `lib/answer-markup.ts`) and C38 expandable (two or more `###` sections after an opening paragraph) with `splitAnswer`, and leaves out C02 steps when a C36 visual guide shows them; `[n]` markers are stripped inside these blocks. Under a place's detail the browser adds C10 live queue (sample data with the MockBadge, stable per office and hour, only while open; BMA publishes no real-time queue) and C35 trip estimate (straight-line × 1.4 with rough speeds, labelled; the position never leaves the browser). Weather and PM2.5 from Open-Meteo carry `official: false`, so their source chip has no shield. The composer's + attaches a document photo (C29).
- **Text size:** the Aa toggle sets `html[data-text-size=large]` (100% / 125%); large mode scales text only, as in the kit.
- **Where this differs from 02-ux:** the header is the kit's glass pills (new chat, product name, Aa, more menu) and the demo badge lives in the more menu on phones; the composer edge is a hairline, not the 3:1 field edge; "new chat" resets the thread without a confirmation dialog.
