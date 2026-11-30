/**
 * Browser-side answer actions behind the C06 bar and the voice "listen" button. Signed TTS lines
 * exist only in voice mode, so reading aloud here uses the browser's own speech synthesis.
 */

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** The share sheet where there is one, otherwise a copy of the text (and link). */
export async function shareText(input: { title?: string; text: string; url?: string }): Promise<void> {
  try {
    if (typeof navigator.share === "function") {
      await navigator.share(input);
      return;
    }
  } catch {
    // Cancelled: nothing more to do.
    return;
  }
  await copyText(input.url ? `${input.text}\n${input.url}` : input.text);
}

let active: { text: string; onState: (speaking: boolean) => void } | undefined;

/** Reads `text` aloud; calling again with the same text stops it, with other text switches to it. */
export function toggleSpeak(text: string, onState: (speaking: boolean) => void): void {
  const synth = typeof window === "undefined" ? undefined : window.speechSynthesis;
  if (!synth || !text.trim()) return;
  const same = active?.text === text;
  const previous = active;
  active = undefined;
  synth.cancel();
  previous?.onState(false);
  if (same) return;
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = document.documentElement.lang === "en" ? "en-US" : "th-TH";
  const done = () => {
    if (active?.text === text) active = undefined;
    onState(false);
  };
  utterance.onend = done;
  utterance.onerror = done;
  active = { text, onState };
  onState(true);
  synth.speak(utterance);
}
