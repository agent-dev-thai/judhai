# Reader age band: design (short)

## Intent

Simple personalisation. The first time someone chats, the assistant asks their age band once. The answer is added to the model's instructions as a line about the reader, so wording and the order of details suit them. Owner's request, 2026-11-28.

## Goals

- Ask once per browser, at the first question, in the chat itself.
- The first answer is already written for that reader.
- One tap, and "prefer not to say" is always there.

## Non-goals

- Exact age, date of birth, or any other profile field.
- Changing retrieval, citations, routing, report or status flows.
- Asking in voice mode or in LINE (voice uses a stored band when there is one; LINE is untouched).
- A settings screen to change the band later (clearing site data resets it). This includes a number-only reply that meant something else and was read as an age.

## Anti-goals

- Delaying a message that describes an emergency.
- The answer mentioning the reader's age, or stating an age rule that is not in the sources.
- The band reaching a log line or the database.

## Constraints

- Product rule 7 (no personal data): a band, not a number; kept in this browser's `localStorage`; the server keeps nothing and does not log it. The privacy page says so.
- The app home follows the design kit exactly, so it is not changed. The question uses the existing clarify part (question plus option chips).
- Copy in `messages/th.json` and `messages/en.json` with key parity.

## Approaches

1. **Ask in the chat at the first send (picked).** The first question is held, the assistant shows "which age band?" with chips, and one tap sends the held question with the band. First answer is personalised; home page untouched. Costs one tap before the first answer.
2. Ask in a dialog on entering the site, after the welcome notice. Simplest, but two dialogs before the user has tried anything.
3. Let the model ask in free text. Natural, but spends the first turn and needs age parsed from free text.

The owner did not object to 1 and added that the band should be kept in `localStorage` so it is not asked again.

## Design

- **Bands:** `under_20`, `20_39`, `40_59`, `60_plus`. Stored under `reader.age-band.v1` as the band, or `skip` for "prefer not to say" (so it is not asked again either).
- **When it asks:** the first send in an empty thread opened as the plain chat (no report or status starter), when nothing is stored, storage is readable, and the message is not an emergency (same detector the server uses). Otherwise the message is sent as usual.
- **How it asks:** the user's message appears in the thread, followed by a local assistant message with a `data-clarify` part of kind `age`. No request is made yet.
- **Answering:** a chip stores the choice and regenerates, which replaces the question with the real answer to the held message. The kit's option block reports a chip as its label, so the chat matches the label against the question's options. A typed reply that is an age the way people write it ("65 ค่ะ", "อายุ 19 ปี", "I'm 45", "60+") is taken as its band, and a short typed decline ("ไม่บอก", "skip") as "prefer not to say"; the reply is neither sent nor stored. Typing anything else also counts as "prefer not to say": the question is removed and the new text is sent after the held one. The question itself is never sent as a turn, and voice mode drops a pending one when it opens. (These points were settled while building and in review.)
- **Request:** the transport adds `context.age_band` from storage at send time, so the chat and voice mode both carry it. The server accepts only the four bands.
- **Prompt:** `answer.ts` appends an "About the reader" block after the fixed instructions. All bands: use it only for wording and for which details come first; never mention the age; facts and citations do not change; if the question is about someone else, answer about that person. Per band: under 20, explain official terms and say when a parent or guardian is needed; 60 and over, everyday words, short steps, phone or walk-in before online, point out a benefit for older people when the sources have one; the two middle bands only state the band.
- **Docs:** `03-api-data.md` (context), `01-product.md` rule 7, a decision row in the spec README, one privacy line.

## Left to the builder

Exact prompt wording and copy; test selection (a few: transport body, schema, prompt block, the ask-then-send flow).
