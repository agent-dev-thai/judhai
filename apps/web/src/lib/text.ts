const THAI_SCRIPT = /[฀-๿]/;

/**
 * `lang` for text whose language is not the page's: source titles and agency
 * names stay in Thai on English pages and must be marked as such.
 */
export function langOf(text: string): "th" | undefined {
  return THAI_SCRIPT.test(text) ? "th" : undefined;
}

/** Only http(s) URLs are ever rendered as links. */
export function isHttpUrl(url: string): boolean {
  try {
    const { protocol } = new URL(url);
    return protocol === "https:" || protocol === "http:";
  } catch {
    return false;
  }
}

export function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** A route segment as typed. A malformed escape is kept as it is rather than throwing. */
export function decodeParam(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
