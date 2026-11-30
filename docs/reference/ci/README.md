# แจ้งครั้งเดียว

Design system for the AI for Bangkok Hackathon prototype "แจ้งครั้งเดียว ถึงคนที่ใช่": one chat box where Bangkok residents ask about city services, report a problem that gets split to the right agency, and follow its status.

> This is an independent hackathon prototype, not an official Bangkok Metropolitan Administration product. It uses no BMA emblem, wordmark or agency logo. Colours are our own approximations inspired by Bangkok's emerald identity colour and street palette, not official BMA values.

## Visual foundations

Apple-style restraint with a Bangkok accent. Grey ground (`bg`), white cards (`surface`), generous space, corners that grow with size (`radius-control` 10 → `radius-sheet` 28), soft low shadows (`shadow-card`). One accent, `emerald`, for the primary action, links, selection and the focus ring. The other hues (`swing-red`, `temple-gold`, `klong-blue`, `slate`, `indigo`) carry meaning only: a status or an agency. Never use them as decoration.

- Primary button: `emerald` fill, `on-emerald` text, at most one per view.
- Stale data: `temple-gold` on `gold-soft`. Overdue or error: `swing-red` on `red-soft`.
- Agency is shown by a coloured dot plus its Thai short name, never colour alone.
- Every text token pair meets WCAG AA in light and dark.

## Type

IBM Plex Sans Thai (Google Fonts), system fallback. Thai body text at 17/28. Weights 400 and 600 only, 500 for small labels. Dates always YYYY-MM-DD.

## Voice

Plain Thai, short sentences, verbs first on buttons ("ส่งเรื่อง", "ดูสถานะ"). Say what happens next and when. When no source covers a question, say "ไม่พบข้อมูล" and point to the district office; never guess. Every mocked number carries the MockTag.

## Using this system

Components live in `components/bundle.js` as `window.BKK` and expect React 18 on the page. Load `tokens.css` then `components/bundle.css`. Set `data-theme="dark"` on `<html>` for dark mode.
