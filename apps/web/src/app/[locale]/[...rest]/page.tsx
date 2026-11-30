import { notFound } from "next/navigation";

/**
 * Any path under a valid locale that no route matches lands here, so the
 * localized not-found page (with the header and recovery links) renders
 * instead of Next's bare default 404.
 */
export default function CatchAllPage() {
  notFound();
}
