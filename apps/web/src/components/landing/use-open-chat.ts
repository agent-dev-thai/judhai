"use client";

import { useRouter } from "@/i18n/navigation";
import { promptHandoffHash, setPendingPrompt } from "@/lib/thread-store";

/** Opens `/ask` and carries the text there. If this tab cannot store it, it travels in the URL fragment. */
export function useOpenChat() {
  const router = useRouter();
  return (text: string) => {
    const t = text.trim();
    if (!t) return router.push("/ask");
    const stored = setPendingPrompt(t) === "saved";
    router.push(stored ? "/ask" : `/ask${promptHandoffHash(t)}`);
  };
}
