/** The bot's public LINE Official Account basic ID (public, not a secret). */
export const LINE_BASIC_ID = "@911kquuv";

/** Add-friend link; public/line/qr.svg encodes this same default. */
export const LINE_ADD_URL = process.env.NEXT_PUBLIC_LINE_ADD_URL ?? `https://line.me/R/ti/p/${LINE_BASIC_ID}`;
