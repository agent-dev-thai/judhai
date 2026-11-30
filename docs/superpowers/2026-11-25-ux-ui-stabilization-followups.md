# UX/UI stabilization: follow-ups

Work that the stabilization branch (merged to `main` at `adbe0d5`, deployed 2026-11-25) left open on purpose. The final whole-branch review triaged every item below as safe to defer. Spec: `specs/2026-11-25-ux-ui-stabilization-design.md`.

## Parked after the final review

1. **Fixed 2026-11-26 (`01400df`).** ~~**Six-turn note sits one message early.** `contextStart` in `apps/web/src/lib/chat-transport.ts` counts `MAX_TURNS` sent turns, but the next request also includes the new user message, so it uses one fewer earlier turn than the note implies. The note also shifts down one message while a reply streams. Fix: count `MAX_TURNS - 1` and ignore a reply that is still streaming; correct the test name in `chat.test.tsx`. Do this with the next `chat.tsx` work.~~ It now counts `MAX_TURNS - 1` and holds still while a reply streams.
2. **"Not found" replies are dropped from request history.** They have no text, so `messageText` skips them and the model can see two user turns in a row. The server tolerates it. Send a short marker turn, as report/status replies do.
3. **District answer heuristic is loose.** Right after "Which district?", any reply naming a district counts as the answer ("how do I contact Bang Na district office?" drafts a report), and so does a short reply containing "district" without "?".

## Real bugs, small

- Empty `OPENAI_BASE_URL` makes `/api/chat` return 500 for every provider, fake included. `config.ts` falls back to the default only when the variable is unset. The SDK may read it at module load, so add a test with the fix.
- `squash()` in `apps/web/src/lib/demo-cases.ts` matches district names across word boundaries ("black silk" → Lak Si; "พระนคร" inside "พระนครศรีอยุธยา").
- Unknown report, case and district ids render a not-found page with HTTP 200. Return 404 or add `noindex`.

## Visual pass (done 2026-11-26, america.gov as reference)

Spec: `specs/2026-11-26-voice-mode-and-visual-pass-design.md`.

- ~~AI guidance shown as a yellow box over the whole answer.~~ Fixed (`380e798`, `3c4b324`): plain answer text with a muted label line above and a muted check line below, no fill.
- ~~Header wraps to three rows at 390px.~~ Fixed (`380e798`, `3c4b324`): below 640 px the secondary links fold behind a Menu disclosure; two rows at 390 px.
- ~~Composer's grey fill looks disabled.~~ Fixed (`380e798`): white floating pill with a 3:1 edge.
- ~~Report card title wraps word by word beside its badges.~~ Fixed (`2135335`): badges sit in a row under the title.
- ~~Agency labels squeeze into near-circles on case cards.~~ Fixed (`2135335`): the agency sits under the case title.
- `text-xs` remains on the related-pages domain and on the report card's item footer. Citation markers are now `text-sm` inline chips (`3c4b324`).

## Copy

- Native-speaker review of new Thai strings: `chat.contextWindow`, `answer.sourceRetrieved`, report/status starters, error kinds.
- "Reported on" label also appears on a draft's detail page.
- Remove on the last kept case is disabled with no explanation.
- Privacy link in the welcome notice no longer records acknowledgement; only OK does (intended).

## Accessibility and behavior

- Storage-warning live region is present at mount and may not be announced.
- Clear discards unsent composer text and shows the `?start=` starter copy again.
- Sources page can show up to three Retry buttons when the API is down.
- `dialog.tsx` calls a `next-intl` hook; a `closeLabel` prop would keep the primitive closer to stock.
- Sender label ids assume message ids have no whitespace.
- Selected table rows (`bg-muted`) would put muted text at 4.46:1 (unused today). Badge destructive ratio unchecked.
- Classifier still runs when a flow reply is pending (one extra model call).
- Submit route treats invalid JSON as "submit all cases"; body size relies on the platform limit.
- Markdown-decorated `GENERAL:` markers (`**GENERAL:**`) are not recognised.
- Malformed paths containing "." still reach Next's bare error page; on Vercel the edge rejects malformed escapes with 400 before the app runs.

## Tests and tooling

- `pnpm test:e2e` needs Postgres on `localhost:5433` and starts a second `next dev`; two runs in one checkout collide. Layout tests still use `APP_URL` (default `:3000`).
- Pinned e2e env list can drift from `config.ts`; add a test that compares them.
- Fixed `sleep()` calls remain in `e2e/chat-layout.test.ts` (clear-chat helper and others).
- Some negative assertions in `welcome-notice.test.tsx` are synchronous and can pass vacuously; its comments overstate what `WAIT` covers.
- Document-overflow tolerance of 1px in layout tests; assert 0 at normal sizes.
- Chrome path in the CDP harness defaults to macOS; set `CHROME_PATH` on CI.
- Stale `.next/e2e/dev/types` can break local `tsc` until the next e2e run.
- Missing tests: keyboard activation of the Privacy link, route change after Escape, outside click in e2e, Ask visual current state.
