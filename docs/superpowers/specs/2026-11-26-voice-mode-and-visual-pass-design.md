# Voice Mode and Visual Pass Design

## Intent

Let an older Thai user ask a government-service question by speaking and hear the answer spoken back, without reading small text or typing. In the same pass, replace the chat's current look (bordered card, green user bubble, grey composer, yellow AI-guidance box) with a calmer layout modelled on america.gov, because the voice screen and the typed chat share the same answer components.

Demo date: 2026-11-30. The work must be demonstrable on desktop Chrome and iPhone Safari by then.

## Goals

- A voice mode an older person can use with one big button: tap, speak, hear the answer, see it as large text.
- Spoken answers that are short, natural Thai, say where the information came from, and say clearly when it is only general AI guidance.
- The typed chat looks calm and readable: answers as plain text, provenance as a quiet line, a composer that does not look disabled.
- Speech services sit behind small interfaces so providers can be swapped by configuration.

## Non-goals

- Always-listening or wake-word hands-free mode.
- Speaker identification, voice cloning, or custom voices.
- Storing audio or transcripts on the server.
- The full block foundation (tool registry, panel/sheet layout, `/dev/blocks` gallery) and new data integrations (map, weather, PM2.5). They follow after the demo; this design only avoids blocking them.
- Native apps.

## Anti-goals (failure even if it technically works)

- A silent gap where the user cannot tell whether the app is listening, thinking, or broken.
- General AI guidance spoken in a way that sounds like official information.
- A demo on iPhone where no sound plays.
- User voice recordings sent to a provider whose terms allow training on them.

## Decisions made with the user (2026-11-26)

| Decision | Choice |
| --- | --- |
| Spoken answers (TTS) | Paxa Labs `paxa-tts-flash-v2`, subject to the bake-off below |
| Paxa plan | Free plan during development. The user buys Starter (฿199/month) before the 2026-11-30 demo so the public site may play Paxa audio. Until `PAXA_PUBLIC_OUTPUT=on` is set, production uses OpenAI TTS. |
| Evaluation | Bake-off in both directions, OpenAI vs Paxa, for speech-to-text and text-to-speech: accuracy, sound quality and latency. Results go to the user as a listening page; the user picks. |
| Scope cuts | Decided by the builder, not the user (see "Scope and order"). |
| After the user speaks (voice mode) | Show the words heard in large text and send automatically after about 1.5 s; a large "พูดใหม่" button cancels. The mic in the normal typed composer still puts text in the box for review. |
| Polite particles in speech | Spoken answers end with ค่ะ for a female voice and ครับ for a male voice. Written answers stay particle-free as the current spec says. |

## Approaches considered

### 1. Browser speech APIs (Web Speech recognition and speechSynthesis)

Free, no server work, live captions while speaking. Thai recognition is unavailable in Firefox, quality differs by browser, and audio goes to Google or Apple. Browser Thai voices vary widely and none match Paxa. Rejected: the demo must behave the same on every device, and the user chose Paxa for voice quality.

### 2. Speech-to-speech realtime model

One model listens and answers in audio with low latency. It bypasses our retrieval, citations, guidance labelling and report rules, which are the product's core. Rejected.

### 3. Streaming pipeline: live STT → existing chat with spoken text first → per-sentence streaming TTS (selected)

Every leg streams and the legs overlap, so the user hears the first sentence a few seconds after they stop talking instead of waiting for each step to finish. The text still goes through the existing `/api/chat` pipeline, so retrieval, citations, guidance separation and report routing all apply. Keys stay server-side (the browser gets only a short-lived transcription token).

(A batch variant — record, upload, transcribe, wait for the full answer, synthesize the whole reply — was the first draft. Estimated 8–10 s of silence per turn; rejected on 2026-11-26 after the user asked for the smoothest possible flow. Batch transcription remains as a fallback.)

## Architecture

```
browser                                          server (Next.js route handlers)

mic ══ WebRTC audio ══▶ OpenAI realtime transcription (server VAD)
 ▲                        │ partial + final transcript events (data channel)
 │   POST /api/voice/session ──▶ mints short-lived client secret (transcription session)
 │
 │  final transcript ──▶ useChat (voice: true) ──▶ POST /api/chat
 │                                                   intent → retrieve → answer
 │  ◀── data-spoken deltas, one sentence per line ◀──  (spoken text streamed FIRST,
 │                                                     then the full written answer)
 │  each completed sentence ──▶ POST /api/voice/speak ──▶ TTS provider, stream=true, PCM
 │  ◀── PCM chunks ◀──────────────────────────────────
 └─ Web Audio scheduler plays chunks gaplessly, sentence after sentence
```

### Latency plan

| Leg | How it is hidden |
| --- | --- |
| End of speech | Server VAD in the realtime session; partial words shown while speaking, so the user sees they are heard. |
| Transcription | Streams during speech; the final transcript arrives shortly after VAD fires. |
| 1.5 s review countdown | The chat request starts immediately (speculative); "พูดใหม่" aborts it. The countdown costs no time. |
| Classify + retrieve | Unchanged pipeline; run what can run concurrently. A cached "รอสักครู่นะคะ" plays if nothing is audible 1.5 s after the countdown ends. |
| Answer generation | In voice mode the model writes the spoken version first, one sentence per line, before the written answer and citations. |
| TTS | Each spoken sentence is sent to TTS the moment its line ends; the next sentence is synthesised while the current one plays (needs ≥ 2 concurrent TTS requests; Paxa free plan allows 1, so on the free plan sentences are synthesised one at a time). |
| Playback | PCM (`pcm`, 24 kHz, 16-bit mono) decoded into Web Audio buffers and scheduled back to back — no wait for a whole file, no gaps, and works on iOS versions without streaming-mp3 support. |
| Fixed phrases | Prompts, fillers, errors and the start tone are pre-synthesised audio files bundled with the app; they play instantly. |
| Warm-up | The first "เริ่ม" tap requests mic permission, creates and resumes the AudioContext (unlocks iOS audio), and fetches the transcription token before the first question. |

Estimated time from end of speech to first audible word: about 3–4 s, versus 8–10 s for the batch variant. These are estimates to be measured in the spike.

### Barge-in

Tapping the mic while audio plays stops the Web Audio scheduler, aborts pending `/api/voice/speak` requests and the chat stream, and starts listening. The mic is off while audio plays (half-duplex), so the speaker's output never feeds back into transcription.

### Paxa streaming STT

Paxa's live STT is a WebSocket the browser cannot authenticate to directly; it needs a long-lived relay, which Vercel functions cannot host. It is out of scope for the demo. Paxa batch STT (`/v1/stt`) can still be evaluated as the non-streaming fallback.

### Spike first (half a day, before the rest of voice work)

1. Mint a transcription client secret on the server and transcribe live Thai from a desktop Chrome and an iPhone Safari over WebRTC; confirm partial and final events and which transcription model works in realtime mode (community reports conflict; one OpenAI reference lists `gpt-4o-transcribe` for deprecation on 2027-02-26).
2. Stream Paxa `pcm` with `stream: true` through a route handler into a Web Audio scheduler; measure time to first audio on the free plan.
3. Measure end-of-speech to first audible word for one real question.

If step 1 fails, fall back to batch STT (OpenAI `transcribe` or Paxa `/v1/stt`) with MediaRecorder and keep the rest of the streaming design.

### Speech interfaces

```ts
interface SpeechToText {
  name: "openai" | "paxa";
  transcribe(audio: Blob, opts: { locale: "th" | "en"; signal?: AbortSignal }): Promise<string>;
}
interface TextToSpeech {
  name: "paxa" | "openai";
  speak(text: string, opts: { locale: "th" | "en"; voice: VoiceId; speed: number; signal?: AbortSignal }): Promise<ReadableStream<Uint8Array>>;
}
```

- Configuration: `STT_PROVIDER` (`openai` default after evaluation), `TTS_PROVIDER` (`paxa` when `PAXA_API_KEY` is set and `PAXA_PUBLIC_OUTPUT=on`, else `openai`), `PAXA_API_KEY`. With the fake LLM provider, voice mode is hidden.
- OpenAI STT through the AI SDK `transcribe` with `openai.transcription(...)`; OpenAI TTS through `generateSpeech` with `openai.speech(...)`. Paxa through `fetch` to `https://api.paxalabs.com/v1/tts` and `/v1/stt` with a bearer key. No new runtime dependency.
- Provider errors map to safe errors (no request bodies or text in logs), as `llm.ts` already does. Paxa `429`, `503` and `502` fall back to OpenAI TTS for that request.

### Spoken answer (`data-spoken` part)

- Only when the request says `voice: true`, the answer step emits a typed `data-spoken` part that streams **before** the written answer: `{ text, general }`, where `text` grows one sentence per line.
- Produced by the answer model in the same call: the prompt asks for a spoken section first, one sentence per line, ended by a delimiter the server consumes (like `GENERAL:`); the written answer follows. Sentence boundaries come from those line breaks, because Thai has no reliable sentence punctuation. The written answer is never parsed on the client to make speech.
- Rules for the model's spoken section: Thai, 2–4 short sentences; steps as "ข้อแรก… ข้อสอง…"; no URLs, no `[n]` markers; phone numbers digit by digit; ends with ค่ะ (the demo voice is female). **The model never names a source, an agency, a date, or whether the information is official.**
- Provenance in speech is written by the server, never by the model (decided 2026-11-26 after the builder check):
  - If retrieval returned no hit above the threshold, the server speaks the fixed opening "อันนี้เป็นคำแนะนำทั่วไป ยังไม่มีเว็บราชการยืนยันนะคะ" before the first body line (held as described below, never before a refusal or not-found reply). Right after retrieval it sends an empty "answer is coming" signal so the client can play its cached filler.
  - Whenever the server speaks body text from an answer that ended with no valid citation (including the fallback that reads the first sentences of the written or guidance text when the model wrote no spoken section), the guidance opening comes first.
  - After generation, the server builds one closing line from the validated `data-answer`: with citations, "ข้อมูลจาก{agency} ณ วันที่{as-of in spoken Buddhist-era form}ค่ะ"; when the reply ended as guidance (`general: true`), "ส่วนนี้เป็นคำแนะนำทั่วไป ยังไม่มีเว็บราชการยืนยัน โปรดตรวจสอบกับหน่วยงานก่อนนะคะ"; when not found, the spoken not-found template replaces everything.
  - When retrieval found pages but the model will answer from its own knowledge, it writes a bare `GENERAL:` line before its spoken section and the server emits the guidance opening first. A model-declared status can only make speech under-claim; the validated closing decides the final label.
  - The no-hit opening is held until the start of the model's reply shows it is not a refusal; the client plays the cached filler meanwhile, so a refusal or not-found reply is never preceded by the guidance opening.
  - The model may say where to go (for example a district office) but never presents any office as the source of what it said. The closing "ข้อมูลจาก…" names the cited agency; spoken sentences themselves are not validated line by line against the sources.
  - So speech can under-claim but never over-claim official status.
- Report, status, help, refusal and not-found replies use fixed spoken templates built from the typed parts, not free generation.
- Voice: one fixed voice for the demo, female (`baitoey` unless the bake-off changes it). All bundled phrases use that voice. If Paxa fails for a turn, the whole answer switches to the OpenAI voice; voices never change mid-answer.
- English: voice mode is hidden on `/en` for the demo.

### Routes

- `POST /api/voice/session`: mints a short-lived OpenAI client secret for a transcription session (Thai or English, server VAD). Rate-limited and capped per day (see Limits); questions are counted once, at `/api/chat`. Never logs.
- `POST /api/voice/transcribe` (fallback): multipart audio, max 60 s and 5 MB, `locale`. Returns `{ text }` or a typed error kind (`no_speech`, `too_long`, `rate_limited`, `unavailable`). Never logs audio or text.
- `POST /api/voice/speak`: JSON `{ text, sig, speed }` for one sentence, max 400 characters; streams 16-bit mono PCM (`audio/pcm;rate=24000`). It only speaks text the server produced: each `data-spoken` line carries an HMAC `sig` over the text (key from env, short expiry), so the route is not an open TTS proxy. Bundled fixed phrases are static files and never hit this route.

### Limits and quota

- One voice question counts once against `DAILY_CHAT_LIMIT`, at `/api/chat`, exactly like a typed question.
- `/api/voice/session` is rate-limited per client (for example 10 per minute) and capped per day separately (for example 200); one token covers a whole voice session.
- `/api/voice/speak` is bounded by the signature (only text from our own answers) and the per-minute rate limit.

## Voice mode experience

### Entry

- A large "คุยด้วยเสียง" button on the home hero and in the chat header. It opens `/[locale]/voice`, which shares the current tab's thread so a user can switch between voice and typing.
- First use shows one screen: what voice mode does, that speech goes to OpenAI and answers are read by Paxa, nothing is stored, and a big "เริ่ม" button. That tap also unlocks audio playback on iOS.

### Screen

- One column, white background, minimum 20 px text, 1.6 line height.
- Last exchange only, in large text: "คุณถาม" with the heard words, "ผู้ช่วยตอบ" with the spoken text (captions always shown), then the source note. Earlier turns are reachable by scrolling up.
- Bottom: a 96 px mic button with a text label under it that always says the current state.
- Secondary 56 px buttons: "ฟังอีกครั้ง", "พูดช้าลง / พูดเร็วขึ้น" (speed 0.7–1.1, default 0.85, remembered in local storage), "ดูคำตอบเต็ม" (opens the typed chat at this answer), "ปิด".

### States

| State | Seen | Heard |
| --- | --- | --- |
| Idle | "แตะแล้วพูดได้เลย" | — |
| Listening | pulsing ring (static under reduced motion), a large level meter that moves with the voice, "กำลังฟัง…" (live words only if a live-capable model is adopted; measured 2026-11-26: server-VAD models return text only after speech ends) | short start tone; the visit's first turn says "พูดได้เลยค่ะ" instead, and a turn that had to reconnect says "กำลังฟังค่ะ"; a spoken cue plays before the mic opens (the mic, "listening" and the 8 s silence timer start after it) |
| Heard | the final transcript in large text, a 1.5 s countdown, "พูดใหม่" (the answer is already being fetched) | — |
| Thinking | "กำลังหาคำตอบ…" | cached "รอสักครู่นะคะ" if nothing is audible 1.5 s after the countdown |
| Speaking | caption appears sentence by sentence, "แตะไมค์เพื่อพูดแทรก" | the answer |
| Error | plain sentence + one big action | the same sentence spoken |

- Listening stops when server VAD detects the end of speech, on a second tap, or at 60 s. Silence only (no speech in 8 s) returns to Idle with "ไม่ได้ยินเสียงค่ะ ลองแตะแล้วพูดใหม่นะคะ".
- Half-duplex: the mic is off while audio plays; tapping the mic stops playback and starts listening.
- Report flow by voice: the district question is spoken and answered by voice (matched against district names, as typed); before submitting, the assistant asks "ส่งเรื่องเลยไหมคะ" with large "ส่ง" and "ยังก่อน" buttons. Voice never submits without a tap. After the tap the submitted report replaces the draft in the shared thread (as in the typed chat), the screen says "ส่งเรื่องแล้วค่ะ ระบบนี้เป็นการสาธิต ยังไม่ได้ส่งถึงหน่วยงานจริงนะคะ" and shows the report and case numbers (copyable) and a link to the report page.
- Errors: microphone permission denied (spoken and shown, with a picture of where to allow it), offline, rate limited, service unavailable (falls back to showing the written answer).

### Accessibility

- Every state is in text as well as sound; a single polite live region announces state changes, not streamed text.
- Keyboard: Space or Enter on the mic toggles listening; Escape stops playback or listening.
- Respects reduced motion; contrast follows the existing contrast tests; targets ≥ 56 px, mic 96 px.

## Visual pass (typed chat and shared answer parts)

Reference: america.gov chat (white page, no frame, floating composer, neutral error card) and Morphic for answer-with-sources layout.

- Chat page: white background, no bordered card, content column about 720 px.
- User message: light grey pill, dark text. Assistant message: no bubble, normal body text.
- AI guidance: same text style as any answer, preceded by one muted line "ⓘ คำแนะนำทั่วไปจาก AI · ยังไม่มีหน้าราชการยืนยัน" and followed by one muted line "ตรวจสอบกับหน่วยงานก่อนดำเนินการ". No coloured fill.
- Composer: white floating pill with a soft shadow and visible border, round send button, mic button inside it (mic puts text in the box for review).
- Errors: neutral card attached above the composer: icon, one sentence, text-link action.
- Header: demo badge in neutral colours; Ask link not filled green when on the chat page; no three-row wrap at 390 px.
- Also fix from the follow-ups list: report card title wrapping beside badges, agency labels squeezing on case cards, six-turn note off by one.
- Stock shadcn components and the existing palette tokens; contrast tests must still pass.

## Bake-off: OpenAI vs Paxa, both directions

The user wants both providers measured in both directions before choosing.

**Speech-to-text**
- Test set: about 20 Thai utterances typical of the product (ID card, passport, district office hours, a street-light report with a district name, a case number, a phone number), synthesised with several voices (including Paxa elder-sounding and v1 regional voices and OpenAI voices) at speed 0.8–1.0. Real older speakers are added after the demo if time runs short.
- Metrics: character error rate after Thai normalisation; district names and digits correct; latency from end of audio to final text.
- OpenAI measured in realtime (WebRTC) and batch; Paxa in batch, and in live mode only if a local Node script can hold its WebSocket (the deployed app still cannot).
- Note for the decision: Paxa's terms allow keeping inputs for training, and on our hosting Paxa STT means record-then-upload with no live words.

**Text-to-speech**
- The same 10 spoken answers (short, long, with phone numbers, dates, agency names, a guidance disclaimer) rendered by Paxa (`baitoey`, `khanomkrok`, `krayasat` at speeds 0.85 and 1.0) and OpenAI (two voices).
- Metrics: time to first audio byte (streaming), total time, mispronounced numbers/dates/agency names (checked by listening), and the user's own rating.

**Output**
- A private listening page: every clip playable side by side, transcripts with errors highlighted, latency tables. The user listens and picks the providers and the voice; the choice is recorded here.
- Budget: within Paxa's free 100 credits (about 11 min of TTS or 12 min of STT) and well under a dollar of OpenAI.

## Privacy and terms

- Audio is processed in memory and discarded; neither audio nor transcripts are logged or stored. In streaming mode the browser sends audio directly to OpenAI using a short-lived token our server issues; our server never receives the audio.
- The privacy page and welcome notice say: in voice mode your voice goes to OpenAI (or Paxa, if chosen) to be turned into text; answers are read aloud by Paxa (or OpenAI) from our answer text.
- Paxa may keep submitted text and audio for training and states no data region. Only our answer text is sent to Paxa unless Paxa STT is chosen. Before a launch beyond the demo, the data protection officer (dataprotection@daosurv.com) reviews voice handling, since older users may mention health matters.
- Paxa free-plan output is for evaluation only. The public demo uses OpenAI TTS until a paid Paxa plan is set (`PAXA_PUBLIC_OUTPUT=on`).
- The voice is labelled as an AI voice on the voice screen.

## Scope and order for the demo

1. Streaming spike (realtime STT over WebRTC, Paxa PCM streaming into Web Audio, measured latency). Runs in parallel with step 2.
2. Visual pass of the chat and answer parts (shared by voice mode).
3. Speech interfaces, routes, and the STT evaluation.
4. Voice mode screen and states, spoken answers, report-by-voice.
5. Privacy copy, tests, real-device check on iPhone Safari and Android Chrome.

If time runs short, cut in this order (builder's decision, 2026-11-26): (1) batch-upload fallback and the Android device check; (2) real older-speaker recordings in the bake-off; (3) visual pass beyond the chat page; (4) report-by-voice. Not cut: streaming, the bake-off itself, and server-written provenance in speech.

Block foundation work after the demo builds `data-spoken` and the speech interfaces into the block contract.

## Acceptance evidence

- Unit and server tests for the speech interfaces, routes (limits, errors, no logging), `data-spoken` rules, and the voice state machine.
- Browser tests at 390×844 and 1440×900 for voice mode states with stubbed audio and providers.
- Manual check on a real iPhone (Safari) and Android phone (Chrome): permission prompt, first audio plays, barge-in, speed change, report by voice.
- Full suite, typecheck, lint and build green; contrast tests green.

## Left to the builder

- Exact spoken-section delimiter and fallback call.
- Silence-detection thresholds within the ranges above.
- Presenting the bake-off results; the user chooses the providers and the voice from them (default until then: Paxa `baitoey` for speech, OpenAI realtime for listening).
- Exact Thai copy, reviewed by a native speaker before the demo.
