"use client";

import { type RefObject, useEffect } from "react";

/**
 * Smooth pointer parallax. Children with data-par="<px per unit>" are moved by
 * (pointer offset within the root, -0.5..0.5) * px. One rAF loop eases the
 * current value toward the target (frame-rate independent), writes transforms
 * directly (no React state), sleeps when settled or off-screen, and listens on
 * window so movement is continuous before the pointer enters the section.
 */
export function useParallax(root: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const mq = window.matchMedia("(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)");
    if (!mq.matches) return;
    const items = Array.from(el.querySelectorAll<HTMLElement>("[data-par]")).map((n) => ({ n, k: Number(n.dataset.par) }));
    let px = -1, py = -1, has = false;
    let cx = 0, cy = 0, tx = 0, ty = 0;
    let raf = 0, last = 0, visible = true;
    const RATE = 7; // ~ lerp 0.11 per 16ms frame

    const tick = (now: number) => {
      raf = 0;
      const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016);
      last = now;
      if (has) {
        const r = el.getBoundingClientRect();
        const inside = px >= r.left && px <= r.right && py >= r.top && py <= r.bottom;
        tx = inside ? (px - r.left) / r.width - 0.5 : 0;
        ty = inside ? (py - r.top) / r.height - 0.5 : 0;
      }
      const a = 1 - Math.exp(-RATE * dt);
      cx += (tx - cx) * a;
      cy += (ty - cy) * a;
      const settled = Math.abs(tx - cx) < 0.0004 && Math.abs(ty - cy) < 0.0004;
      if (settled) { cx = tx; cy = ty; }
      for (const { n, k } of items) n.style.transform = `translate3d(${(cx * k).toFixed(2)}px,${(cy * k).toFixed(2)}px,0)`;
      if (!settled || (has && visible)) {
        // keep sampling while the pointer is around so scroll-under-cursor stays in sync
        if (!settled) raf = requestAnimationFrame(tick);
        else last = 0;
      } else last = 0;
    };
    const wake = () => { if (!raf && visible) { last = 0; raf = requestAnimationFrame(tick); } };
    const onMove = (e: PointerEvent) => { if (e.pointerType === "touch") return; px = e.clientX; py = e.clientY; has = true; wake(); };
    const onLeave = () => { has = false; tx = 0; ty = 0; wake(); };
    const onScroll = () => { if (has) wake(); };
    const io = new IntersectionObserver(([en]) => { visible = en.isIntersecting; if (visible) wake(); else if (raf) { cancelAnimationFrame(raf); raf = 0; } }, { rootMargin: "100px" });
    io.observe(el);
    for (const { n } of items) n.style.willChange = "transform";
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    document.documentElement.addEventListener("mouseleave", onLeave);
    window.addEventListener("blur", onLeave);
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("scroll", onScroll);
      document.documentElement.removeEventListener("mouseleave", onLeave);
      window.removeEventListener("blur", onLeave);
      for (const { n } of items) { n.style.transform = ""; n.style.willChange = ""; }
    };
  }, [root]);
}
