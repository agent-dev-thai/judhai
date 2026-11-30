"use client";

import { type CSSProperties, type ElementType, type ReactNode, useEffect, useRef, useState } from "react";

/** Scroll reveal. Shows at once for reduced motion, no IntersectionObserver, or when the page does not scroll. */
export function Reveal({
  as: Tag = "div",
  v = "",
  className = "",
  style,
  children,
  onSeen,
}: {
  as?: ElementType;
  v?: "l" | "r" | "";
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
  onSeen?: () => void;
}) {
  const ref = useRef<HTMLElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches || window.location.search.includes("static");
    const scrollable = document.documentElement.scrollHeight > window.innerHeight + 200;
    if (!el || reduce || typeof IntersectionObserver === "undefined" || !scrollable) {
      setSeen(true);
      onSeen?.();
      return;
    }
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          setSeen(true);
          onSeen?.();
          io.disconnect();
        }
      },
      { threshold: 0.15, rootMargin: "0px 0px -8% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <Tag ref={ref} className={`lp-rv ${v} ${seen ? "in" : ""} ${className}`} style={style}>
      {children}
    </Tag>
  );
}

export const lines = (s: string) => s.split("\n").flatMap((l, i) => (i ? [<br key={i} />, l] : [l]));
