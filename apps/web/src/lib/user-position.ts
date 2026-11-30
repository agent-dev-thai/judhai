/**
 * The visitor's position, kept ONLY in this tab's memory (never written to storage, URLs, requests or logs).
 * Set when the visitor taps "ใช้ตำแหน่งตอนนี้"; used to sort places by distance and to draw the "you are here"
 * dot. Cleared on "new chat" and when the tab closes.
 */
type Position = { lat: number; lng: number; at: number };

let current: Position | null = null;
const listeners = new Set<() => void>();

export function getUserPosition(): Position | null {
  return current;
}
export function setUserPosition(position: { lat: number; lng: number } | null): void {
  current = position ? { ...position, at: Date.now() } : null;
  listeners.forEach((l) => l());
}
export function subscribeUserPosition(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
