# UX/UI Stabilization Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix every verified UX/UI audit defect while preserving the stock shadcn design system and completing Ask, mock Report, and mock Track as usable end-to-end journeys.

**Architecture:** Keep the existing Next.js App Router, AI SDK typed-message stream, and browser-owned thread. Add explicit shell, async-state, mock-data, provenance, and accessibility contracts through focused shared components rather than route-specific patches. Mock report/status objects are deterministic and shared by chat and detail routes.

**Tech Stack:** Next.js 16, React 19, TypeScript 5.9, next-intl, AI SDK 7, shadcn/Base UI, Tailwind CSS 4, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-25-ux-ui-stabilization-design.md`

## Global Constraints

- Keep stock shadcn/ui, the current semantic palette, IBM Plex Sans Thai, and current route structure.
- Reports and case statuses remain clearly labelled sample data; nothing is sent to a real agency.
- Official-source content and general AI guidance must be structurally separate.
- Never log full user questions.
- User-facing targets are at least 44×44 CSS px.
- UI copy lives in both message catalogs with key parity.
- Do not add a runtime dependency unless the existing stack cannot meet a requirement.

## Review Focus

- Long and restored conversations must keep the composer visible while preserving reader-controlled scroll position.
- Blocked/full browser storage must retain drafts in memory and disclose that reload recovery is unavailable.
- Mixed cited and uncited answers must never make AI guidance appear source-backed.
- Thai labels at 320px, 200% text, and zoom/reflow must not cause document-level horizontal overflow.
- Interrupted streaming, rate limits, and network/provider failures must preserve user work and offer the correct recovery.

---

### Task 1: Chat viewport and scroll ownership

**Files:**
- Modify: `apps/web/src/app/[locale]/layout.tsx`
- Modify: `apps/web/src/app/[locale]/ask/page.tsx`
- Modify: `apps/web/src/components/chat/chat.tsx`
- Modify: `apps/web/src/components/chat/prompt.tsx`
- Modify: `apps/web/src/components/ui/message-scroller.tsx`
- Test: `apps/web/src/components/chat/chat.test.tsx`
- Create: `apps/web/e2e/chat-layout.test.ts`

**Interfaces:**
- Produces: an ask-route shell where `[data-slot="message-scroller-viewport"]` is the sole vertical scroll owner and the prompt remains visible.

- [ ] Add failing component and browser-layout fixtures for a long restored thread, bounded composer, latest-message button, bottom-follow, and reader-controlled upward scrolling.
- [ ] Verify the fixtures fail because the document expands and composer falls below the viewport.
- [ ] Constrain the locale shell/ask route to the visual viewport, preserve non-chat page scrolling, and bound textarea growth with internal overflow.
- [ ] Localize and enlarge the latest-message control to a 44px target; preserve the primitive’s follow/suspend behavior.
- [ ] Verify desktop, mobile, short-height, and restored-thread assertions pass.

### Task 2: Persistent navigation, responsive shell, and page semantics

**Files:**
- Modify: `apps/web/src/components/site/header.tsx`
- Create: `apps/web/src/components/site/nav-link.tsx`
- Modify: `apps/web/src/components/site/demo-badge.tsx`
- Modify: `apps/web/src/app/[locale]/layout.tsx`
- Modify: `apps/web/src/app/[locale]/page.tsx`
- Modify: `apps/web/src/app/[locale]/how-it-works/page.tsx`
- Modify: `apps/web/src/app/[locale]/not-found.tsx`
- Modify: `apps/web/src/components/ui/card.tsx`
- Modify: both message catalogs
- Test: relevant site component tests

**Interfaces:**
- Produces: `NavLink` with route-aware `aria-current`; localized skip link; persistent demo status; home entry links with starter intents.

- [ ] Write failing tests for skip navigation, current-page state, persistent demo copy, task-specific home handoff, semantic headings, and no untranslated brand language metadata.
- [ ] Implement a wrapping narrow-width header with a primary Ask action and non-color-only current state.
- [ ] Convert static trust/how-it-works cards to semantic sections and make important titles real headings.
- [ ] Expand not-found recovery to Ask and Sources.
- [ ] Verify no horizontal-overflow classes/nowrap combinations remain in the header contract.

### Task 3: Trust, privacy, and typed answer provenance

**Files:**
- Modify: `apps/web/src/server/answer.ts`
- Modify: `apps/web/src/server/chat.ts`
- Modify: `apps/web/src/server/config.ts`
- Modify: `apps/web/src/lib/chat-types.ts`
- Modify: `apps/web/src/components/chat/message-parts.tsx`
- Modify: `apps/web/src/components/parts/answer-text.tsx`
- Modify: `apps/web/src/components/parts/answer-meta.tsx`
- Modify: `apps/web/src/components/parts/source-list.tsx`
- Modify: trust/privacy/notice copy in both message catalogs
- Test: answer, chat, message-parts, answer-meta tests

**Interfaces:**
- Produces: separate official and general-guidance data/text sections; numbered link citations; no question logging.

- [ ] Add failing tests for partially sourced answers, uncited guidance separation, numbered source identity, direct keyboard/touch citation links, stopped/incomplete output, and absence of questions in logs.
- [ ] Change answer generation so uncited guidance is emitted as a distinct typed part or distinct metadata-backed section rather than mixed text.
- [ ] Render each citation as a real 44px link with source title in its accessible name and a matching numbered source row.
- [ ] Remove full-question logging and update all trust/privacy/notice copy to the exact runtime contract.
- [ ] Add visible incomplete state and recovery for interrupted replies.

### Task 4: Mock report and status journeys

**Files:**
- Create: `apps/web/src/lib/demo-cases.ts`
- Modify: `apps/web/src/server/chat.ts`
- Modify: `apps/web/src/app/api/chat/route.ts`
- Create or modify report submission API route under `apps/web/src/app/api/`
- Modify: `apps/web/src/components/parts/report-split.tsx`
- Modify: `apps/web/src/components/parts/case-status.tsx`
- Modify: `apps/web/src/app/[locale]/report/[id]/page.tsx`
- Modify: `apps/web/src/app/[locale]/case/[id]/page.tsx`
- Modify: `apps/web/src/app/[locale]/districts/[slug]/page.tsx`
- Modify: both message catalogs
- Test: server API, report split, case status, and detail-page tests

**Interfaces:**
- Produces: `getDemoReport(id)`, `getDemoCase(id)`, deterministic draft/submit/status handlers shared by chat and routes.

- [ ] Add failing tests for district clarification, deterministic report split, simulated confirmation, report-to-case relationship, identifier resolution, unknown ID, and detail routes.
- [ ] Implement deterministic sample objects from existing typed `Report` and `CaseStatus` contracts; do not imply real submission.
- [ ] Replace `NOT_BUILT` responses with report/status typed parts and contextual clarification.
- [ ] Support remove/restore while editing, logical focus after changes, and explicit “nothing is sent” confirmation.
- [ ] Render useful report, case, and district detail pages with localized dates and re-entry links.

### Task 5: Async state, errors, persistence, and destructive recovery

**Files:**
- Modify: `apps/web/src/hooks/use-remote.ts`
- Modify: `apps/web/src/components/site/coverage-stat.tsx`
- Modify: `apps/web/src/components/site/last-crawl.tsx`
- Modify: `apps/web/src/components/site/domain-table.tsx`
- Modify: `apps/web/src/components/parts/clarify.tsx`
- Modify: `apps/web/src/lib/thread-store.ts`
- Modify: `apps/web/src/components/site/home-ask.tsx`
- Modify: `apps/web/src/components/chat/chat.tsx`
- Modify: both message catalogs
- Test: hook, site, thread-store, home-ask, and chat tests

**Interfaces:**
- Produces: discriminated `RemoteState<T>` with loading/success/empty/error and retry; storage operations that report degradation.

- [ ] Write failing tests for explicit loading/empty/error/retry, settled search announcements, retained stale data, blocked storage, prompt handoff failure, draft restoration, clear confirmation, focus restoration, and status announcement.
- [ ] Refactor `useRemote` to expose state and retry without hiding stale data.
- [ ] Apply the state contract to coverage, crawl, domain search, and district picker.
- [ ] Make thread storage return outcomes; warn when persistence is unavailable and preserve pending home text through a non-silent fallback.
- [ ] Preserve/restore submitted text on error, distinguish retryable/rate/daily/offline states, and confirm or undo clear.

### Task 6: Accessibility, contrast, motion, dates, and responsive details

**Files:**
- Modify: `apps/web/src/app/globals.css`
- Modify: `apps/web/src/components/ui/button.tsx`
- Modify: `apps/web/src/components/ui/input-group.tsx`
- Modify: `apps/web/src/components/ui/dialog.tsx`
- Modify: `apps/web/src/components/ui/spinner.tsx`
- Modify: `apps/web/src/components/ui/popover.tsx`
- Modify: `apps/web/src/components/ui/hover-card.tsx`
- Modify: `apps/web/src/components/ui/trace.tsx`
- Modify: `apps/web/src/components/ui/table.tsx`
- Modify: `apps/web/src/components/chat/chat.tsx`
- Modify: `apps/web/src/components/parts/source-list.tsx`
- Create: `apps/web/src/components/site/local-date.tsx`
- Test: accessibility and component tests

**Interfaces:**
- Produces: `LocalDate({ value, dateStyle? })` with localized visible text and `<time datetime>`; semantic sender labels; one localized live status.

- [ ] Add failing tests for sender labels, one localized waiting status, localized dates, dialog overflow contract, named table overflow region, 44px targets, and reduced-motion classes.
- [ ] Strengthen light/dark field boundaries and focus indicators to 3:1 and primary hover text to 4.5:1.
- [ ] Bound dialogs to the viewport with internal scrolling; make spinner decorative when labelled status text exists.
- [ ] Add reduced-motion overrides to motion primitives.
- [ ] Apply localized semantic dates and accessible scroll-region/table/source-row behavior.

### Task 7: Welcome notice regression and copy parity

**Files:**
- Modify: `apps/web/src/components/site/welcome-notice.tsx`
- Modify: `apps/web/src/components/site/welcome-notice.test.tsx`
- Modify: both message catalogs
- Test: locale-key parity test

**Interfaces:**
- Produces: persisted acknowledgement only from the explicit action; free dismiss does not equal acknowledgement.

- [ ] Reproduce and isolate the existing welcome-notice timeout.
- [ ] Fix dialog state/event handling without raising test timeout.
- [ ] Add tests for explicit acknowledgement, Escape dismissal, re-opening after non-acknowledged dismissal, and viewport-bounded content.
- [ ] Add automated Thai/English leaf-key parity validation.

### Task 8: Integrated browser verification and cleanup

**Files:**
- Modify/Create: browser-level tests under `apps/web/e2e/`
- Modify: `docs/spec/02-ux.md` and `docs/spec/07-frontend-reference.md` only where behavior changed

**Interfaces:**
- Consumes all prior tasks; produces release evidence only.

- [ ] Run focused tests after each task and fix only regressions caused by that task.
- [ ] Run `pnpm test`, `pnpm test:server`, `pnpm test:e2e`, `pnpm typecheck`, `pnpm lint`, and `pnpm build`.
- [ ] Run real-browser smoke checks for Ask, Report, Track, long-thread scrolling, 390×844, 320px reflow, keyboard navigation, and reduced motion.
- [ ] Review the final diff for unrequested refactors, untranslated strings, dead links, raw ISO dates, sub-44px targets, and misleading trust/demo copy.
- [ ] Request an independent code review, apply verified findings, repeat the full validation suite, and commit the complete change with required attribution.
