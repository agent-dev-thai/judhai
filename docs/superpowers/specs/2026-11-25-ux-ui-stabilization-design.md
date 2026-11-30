# UX/UI Stabilization Design

## Intent

Make BKK AIO’s three core journeys understandable, trustworthy, accessible, and recoverable on desktop and mobile. The immediate defect is chat scrolling, but the audit also found product-contract, state, and accessibility failures that would remain even after the layout is fixed.

## Goals

- Keep the chat composer and controls visible while the message list owns vertical scrolling.
- Make Ask, mock Report, and mock Track work end to end without dead links.
- Make claims about sources, AI guidance, demo behavior, and privacy match runtime behavior.
- Give loading, empty, error, interrupted, storage-failure, destructive, and completion states explicit recovery.
- Make citations, navigation, messages, dialogs, results, and controls usable with keyboard, touch, screen readers, zoom, text expansion, reduced motion, and narrow viewports.
- Preserve stock shadcn/ui, the existing semantic palette, IBM Plex Sans Thai, and current route structure.

## Non-goals

- Sending reports to a real government system.
- Real case-status integrations, accounts, analytics, or server-side chat persistence.
- A new brand, component library, animation language, or visual redesign.
- Expanding beyond Thai and English.

## Constraints

- Reports and case statuses remain clearly labelled sample data.
- Official claims and general AI guidance must never share an unlabelled presentation.
- User questions must not be written to application logs.
- Every user-facing control has a 44×44 CSS-pixel target unless a larger surrounding target provides the hit area.
- Light and dark themes must retain WCAG AA text contrast and 3:1 component/focus contrast.
- UI copy stays in `messages/th.json` and `messages/en.json` with key parity.

## Approaches considered

### 1. Patch only the chat height

Fast, but leaves dead-end report/status journeys, misleading trust and privacy claims, inaccessible citations, and ambiguous loading/error states. Rejected because it treats the screenshot rather than the product.

### 2. Stabilize the core journey

Fix the shell and scroll model, complete the existing mock flows, align product claims with runtime behavior, standardize state and recovery behavior, improve result hierarchy, and close the accessibility gaps. This keeps the established visual system and route architecture. Selected because it addresses every verified audit defect without expanding product scope.

### 3. Replace the visual system

A broader redesign could create a more distinctive appearance, but it would conflict with the stock-shadcn constraint and would not solve product-contract or state-model defects by itself. Rejected.

## Information architecture

Global header:

1. Product name / Home
2. Primary action: Ask
3. Sources
4. How it works
5. Privacy
6. Persistent “Demo, not a government service” status
7. Language switch

Home retains three task entries. Each starts the selected flow rather than opening an undifferentiated chat:

- Ask: opens chat with Ask intent.
- Report: opens chat with a localized report starter and clearly says submission is simulated.
- Track: opens chat with a localized status starter and clearly says status is sample data.

One report may contain several agency cases. The interface explains this before submission and repeats it on completion.

## Behavioral contracts

### Chat shell and scrolling

- The ask route occupies the visual viewport below the header.
- The document does not vertically scroll during normal chat use; the message viewport is the scroll owner.
- Storage/demo controls and the composer stay outside the scroll container.
- The composer grows to a bounded maximum, then scrolls internally.
- A restored thread starts at the latest message.
- Streaming follows the latest content only while the reader is already at the end.
- Manual upward scrolling suspends auto-follow and reveals a 44px “latest message” control.
- Mobile keyboard, orientation, zoom, and text expansion keep the focused composer reachable.

### Ask and provenance

- Official-source content and general AI guidance are separate typed sections.
- Every official claim uses a numbered citation link that works without hover.
- Citation numbers map to numbered source rows with title, agency, domain, date, and stale state.
- An interrupted response is labelled incomplete and offers retry.
- A failed request restores the submitted text to the composer and explains whether retry is immediate, delayed, or unavailable.
- Visible history older than the active six-turn context is disclosed non-intrusively.

### Mock report

- If district is missing, ask for it.
- Produce a deterministic sample split into one or more agency cases from the user’s text.
- Before simulated submission, show agency, reason, ETA, channel, and sample-data status; cases can be removed and restored.
- Submission explicitly confirms that no agency receives anything.
- Completion gives copyable report and case identifiers and links to working detail pages.

### Mock status

- Resolve an identifier from the message, then the current thread’s last report, otherwise ask for one and offer demo identifiers.
- Show agency, current status, expected finish, overdue/needs-information state, and timeline.
- Report and case detail routes render the same sample objects and provide a return to chat.

### Remote and persistence states

All remote surfaces expose `loading`, `success`, `empty`, and `error`; refresh failure may retain stale data with a visible warning. Errors provide retry. Search result counts announce only after a request settles.

If browser storage is unavailable or full, chat continues in memory but shows a warning that reload/navigation recovery is unavailable. Home-to-chat handoff never silently discards the prompt.

### Destructive actions and focus

- Clearing a non-empty chat requires confirmation; completion moves focus to the composer and announces the result.
- Removing a draft case supports Restore until submission and moves focus logically.
- Dialog dismissal is not described as acknowledgement; persisted acknowledgement requires the explicit button.

### Responsive and accessible behavior

- A localized skip link is the first focusable element.
- The header reflows without horizontal document scrolling and marks the current route with `aria-current` plus a non-color-only style.
- Messages expose localized sender labels.
- Dialogs have a viewport-bounded, internally scrollable body.
- Reduced motion disables movement while retaining state changes.
- Dates use locale-aware visible formatting and semantic `<time datetime>` values.
- Important card titles are real headings with correct levels.
- Source-table horizontal scrolling uses one named, keyboard-accessible region.

## Visual hierarchy

Keep the current palette and shadcn geometry. Introduce consistent roles:

- Page title
- Section title
- Result heading
- Result body
- Decision-relevant metadata

Cards are reserved for interactive choices and cohesive records. Static trust and explanatory content use simple sections or divided lists. Decision-relevant provenance never uses the smallest text role.

## Acceptance evidence

- Long-thread browser fixtures at 1440×900, 390×844, 320px reflow, short landscape, 200% text, and 400% zoom.
- `document.scrollHeight <= document.clientHeight + tolerance` on the chat route.
- `messageViewport.scrollHeight > messageViewport.clientHeight` with a long thread.
- Composer remains within the visual viewport.
- Keyboard-only completion of Ask, mock Report, mock Track, citation opening, search, dialog, retry, clear, and case removal/restore.
- Automated checks for contrast tokens, locale-key parity, heading/sender semantics, async states, privacy logging, and mock object detail routes.
- Full unit, server, e2e, typecheck, lint, and production build verification.

## Known limits

Screen-reader announcement quality across VoiceOver/Safari, NVDA/Firefox, and JAWS/Chrome needs manual device coverage beyond automated DOM checks. The implementation must avoid token-by-token live announcements and provide one coherent completion announcement, but formal assistive-technology conformance remains a separate verification activity.
