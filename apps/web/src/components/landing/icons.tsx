import type { ReactNode } from "react";

export function Ic({ size = 20, stroke = "currentColor", sw = 2, children }: { size?: number; stroke?: string; sw?: number; children: ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}
export const MicIc = ({ size = 22 }: { size?: number }) => (
  <Ic size={size} stroke="#0F1B2D"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></Ic>
);
export const UpIc = ({ size = 22 }: { size?: number }) => (
  <Ic size={size} stroke="#FFFFFF" sw={2.4}><path d="M12 19V5M5 12l7-7 7 7" /></Ic>
);
export const LineIc = ({ size = 22 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="#FFFFFF" aria-hidden="true">
    <path d="M12 3C6.5 3 2 6.6 2 11c0 3.1 2 5.8 5 7.3-.1.9-.5 2.2-1.4 3.2 2.3-.3 4.2-1.4 5.3-2.3.4 0 .7.1 1.1.1 5.5 0 10-3.6 10-8S17.5 3 12 3z" />
  </svg>
);
export const ShieldIc = ({ size = 14, stroke = "#0B6B4B" }: { size?: number; stroke?: string }) => (
  <Ic size={size} stroke={stroke}><path d="M20 13c0 5-3.5 7.5-7.7 9a1 1 0 0 1-.6 0C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.2-2.7a1.2 1.2 0 0 1 1.6 0C14.5 3.8 17 5 19 5a1 1 0 0 1 1 1z" /><path d="M9 12l2 2 4-4" /></Ic>
);
export const PhoneIc = ({ stroke }: { stroke: string }) => (
  <Ic size={17} stroke={stroke}><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z" /></Ic>
);
