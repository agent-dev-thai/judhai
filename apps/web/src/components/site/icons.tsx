import type { SVGProps } from "react";

/** The ถามรัฐ kit's own line icons: 24-unit box, round caps and joins. Sizes are set by the caller. */
function Svg({
  strokeWidth = 1.9,
  children,
  ...props
}: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  );
}

type IconProps = SVGProps<SVGSVGElement>;

export const NewChatIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 3.5H6a2.5 2.5 0 0 0-2.5 2.5v12A2.5 2.5 0 0 0 6 20.5h12a2.5 2.5 0 0 0 2.5-2.5v-6" />
    <path d="M18.4 2.6a2.1 2.1 0 1 1 3 3L12.5 14.5l-4 1 1-4z" />
  </Svg>
);

export const ShareIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 2v13M16 6l-4-4-4 4M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
  </Svg>
);

export const TextSizeIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3 18L8.5 5 14 18M5.2 13.5h6.6M15.5 18l3-7 3 7M16.4 16h4.2" />
  </Svg>
);

export const MoreIcon = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="5.5" cy="12" r="1.6" fill="currentColor" stroke="none" />
    <circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" />
    <circle cx="18.5" cy="12" r="1.6" fill="currentColor" stroke="none" />
  </Svg>
);

export const PlusIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 5v14M5 12h14" />
  </Svg>
);

export const MicIcon = (p: IconProps) => (
  <Svg {...p}>
    <rect x="9" y="2.5" width="6" height="12" rx="3" />
    <path d="M5 10.5a7 7 0 0 0 14 0M12 17.5V21" />
  </Svg>
);

export const WaveformIcon = ({ strokeWidth = 2.2, ...p }: IconProps) => (
  <Svg strokeWidth={strokeWidth} {...p}>
    <path d="M4 10v4M8 6.5v11M12 3.5v17M16 7.5v9M20 10v4" />
  </Svg>
);

export const LockIcon = ({ strokeWidth = 2, ...p }: IconProps) => (
  <Svg strokeWidth={strokeWidth} {...p}>
    <rect x="4" y="11" width="16" height="10" rx="2.5" />
    <path d="M8 11V7.5a4 4 0 0 1 8 0V11" />
  </Svg>
);

export const ShieldCheckIcon = ({ strokeWidth = 2, ...p }: IconProps) => (
  <Svg strokeWidth={strokeWidth} {...p}>
    <path d="M20 13c0 5-3.5 7.5-7.7 9a1 1 0 0 1-.6 0C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.2-2.7a1.2 1.2 0 0 1 1.6 0C14.5 3.8 17 5 19 5a1 1 0 0 1 1 1z" />
    <path d="M9 12l2 2 4-4" />
  </Svg>
);

export const IdCardIcon = (p: IconProps) => (
  <Svg {...p}>
    <rect x="2" y="5" width="20" height="14" rx="3" />
    <circle cx="8" cy="11.5" r="2.2" />
    <path d="M5 16.5c.7-1.3 1.8-2 3-2s2.3.7 3 2M14 10h5M14 14h3" />
  </Svg>
);

export const HeartIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7z" />
  </Svg>
);

export const HomeIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3 10.5L12 3l9 7.5V20a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
    <path d="M9.5 22v-7h5v7" />
  </Svg>
);

export const ReceiptIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M5 2.5v19l2.3-1.4 2.4 1.4 2.3-1.4 2.3 1.4 2.4-1.4 2.3 1.4v-19L16.7 4l-2.4-1.5L12 4 9.7 2.5 7.3 4z" />
    <path d="M9 9h6M9 13h6" />
  </Svg>
);

export const PinIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0z" />
    <circle cx="12" cy="10" r="3" />
  </Svg>
);

/** The จัดให้ mark: a tick in three stacked layers (green, dark green, pale green) with a stem. Also `public/logo.svg`. */
export function BrandMark(p: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="546 88 290 392" aria-hidden="true" {...p}>
      <path
        d="M668 287 L827 128 L827 94 L668 253 L629.5 214.5 L612.5 231.5 Z"
        fill="#0a7a55"
      />
      <path
        d="M668 353 L827 194 L827 160 L668 319 L600.5 251.5 L583.5 268.5 Z"
        fill="#12261d"
      />
      <path d="M681.5 371.5 L827 226 L827 260 L698.5 388.5 Z" fill="#bfe6d5" />
      <path
        d="M562 296 L646 380 Q665 399 665 426 L665 474"
        fill="none"
        stroke="#0a7a55"
        strokeWidth="24"
        strokeLinejoin="round"
      />
    </svg>
  );
}
