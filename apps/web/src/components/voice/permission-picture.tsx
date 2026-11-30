/**
 * Where a browser asks for the microphone: the address bar at the top, with the lock and microphone
 * icons, and the "อนุญาต" choice under them. Drawn here (no image file), in the palette's tokens so it
 * reads in light and dark mode. The words are in the caption and the label, not only in the drawing.
 */
export function PermissionPicture({ label, allow }: { label: string; allow: string }) {
  return (
    <svg
      role="img"
      aria-label={label}
      data-testid="voice-permission-picture"
      viewBox="0 0 320 170"
      className="h-auto w-full max-w-sm text-foreground"
    >
      {/* Browser top bar and address field. */}
      <rect x="1" y="1" width="318" height="168" rx="14" className="fill-card stroke-border" strokeWidth="2" />
      <rect x="1" y="1" width="318" height="56" rx="14" className="fill-muted" />
      <rect x="1" y="40" width="318" height="17" className="fill-muted" />
      <rect x="14" y="12" width="292" height="34" rx="17" className="fill-card stroke-border" strokeWidth="2" />
      {/* The lock. */}
      <g className="stroke-foreground" strokeWidth="2.2" fill="none" strokeLinecap="round">
        <rect x="30" y="26" width="14" height="11" rx="2" />
        <path d="M33 26v-3a4 4 0 0 1 8 0v3" />
      </g>
      {/* The address, as grey lines. */}
      <rect x="54" y="25" width="120" height="8" rx="4" className="fill-muted-foreground/40" />
      {/* The microphone with a slash: not allowed yet. */}
      <g className="stroke-foreground" strokeWidth="2.2" fill="none" strokeLinecap="round">
        <rect x="273" y="19" width="10" height="15" rx="5" />
        <path d="M268 29a10 10 0 0 0 20 0M278 39v4" />
        <path d="M266 18l24 24" className="stroke-destructive" />
      </g>
      {/* Rings where to tap: the lock and the microphone. */}
      <circle cx="37" cy="29" r="15" fill="none" className="stroke-primary" strokeWidth="3" />
      <circle cx="278" cy="29" r="17" fill="none" className="stroke-primary" strokeWidth="3" />
      {/* The pop-up with "Allow". */}
      <path d="M248 66l10-10 10 10" className="fill-card stroke-border" strokeWidth="2" />
      <rect x="150" y="66" width="156" height="84" rx="10" className="fill-card stroke-border" strokeWidth="2" />
      <rect x="164" y="80" width="96" height="8" rx="4" className="fill-muted-foreground/40" />
      <rect x="164" y="104" width="128" height="34" rx="8" className="fill-primary" />
      <text x="228" y="127" textAnchor="middle" className="fill-primary-foreground" fontSize="18" fontWeight="600">
        {allow}
      </text>
      {/* An arrow to "Allow". */}
      <path d="M112 122h34m-10-9l10 9-10 9" fill="none" className="stroke-primary" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
