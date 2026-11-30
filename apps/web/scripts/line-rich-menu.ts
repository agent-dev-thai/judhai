/**
 * The LINE rich menu: four buttons under the chat (ถามบริการ, แจ้งปัญหา, ติดตามเรื่อง, เบอร์ฉุกเฉิน).
 *
 *   pnpm line:rich-menu                # create the menu, upload public/line/rich-menu.png, make it the default
 *   pnpm line:rich-menu --render       # remake the image first (needs Chrome; set CHROME_PATH if not at the macOS default)
 *   pnpm line:rich-menu --render-only  # only remake the image; needs no token and calls no API
 *
 * Needs `LINE_CHANNEL_ACCESS_TOKEN` in the environment or the repo-root `.env`; it is never printed.
 * Idempotent: rich menus with the same name are deleted before the new one is created, so running it again
 * replaces the menu. If there is no image and Chrome is not available, it stops before calling LINE: the bot
 * works without a rich menu, and a poor one is worse than none.
 *
 * (`pnpm line:rich-menu` is `node scripts/line-rich-menu.ts`: Node runs the TypeScript directly.)
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { evaluate, launchChrome } from "../e2e/chrome.ts";
import { RICH_MENU_ENTRIES, RICH_MENU_HEIGHT, RICH_MENU_NAME, RICH_MENU_WIDTH, richMenuPayload, type RichMenuEntry } from "../src/server/line/rich-menu.ts";

const APP_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
const IMAGE = join(APP_DIR, "public", "line", "rich-menu.png");
const REPO_ENV = join(APP_DIR, "..", "..", ".env");
const API = "https://api.line.me/v2/bot";
const DATA_API = "https://api-data.line.me/v2/bot";
const MAX_IMAGE_BYTES = 1_000_000;

// --- the image ------------------------------------------------------------------------------------

// Simple 24x24 line icons (Lucide-style strokes), one per cell.
const ICONS: Record<RichMenuEntry["icon"], string> = {
  ask: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5"/><path d="M12 15.5h.01"/>',
  report: '<path d="m21.7 18-8-14a2 2 0 0 0-3.4 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3z"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  status: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="m9 14 2 2 4-4"/>',
  emergency:
    '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/>',
};

function imageHtml(): string {
  const cells = RICH_MENU_ENTRIES.map(
    (entry) => `<div class="cell ${entry.icon === "emergency" ? "alert" : ""}">
  <div class="badge"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${ICONS[entry.icon]}</svg></div>
  <div class="label">${entry.label}</div>
</div>`,
  ).join("\n");
  return `<!doctype html><html lang="th"><head><meta charset="utf-8"><style>
  * { box-sizing: border-box; margin: 0; }
  html, body { width: ${RICH_MENU_WIDTH}px; height: ${RICH_MENU_HEIGHT}px; overflow: hidden; }
  body { background: #e8f3ee; font-family: "Noto Sans Thai", "Sukhumvit Set", "Thonburi", "Leelawadee UI", sans-serif; display: grid; grid-template-columns: repeat(4, 1fr); }
  .cell { margin: 30px 15px; border-radius: 56px; background: #fff; color: #0b6b4b; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 44px; border: 4px solid #cfe5db; }
  .cell:first-child { margin-left: 30px; } .cell:last-child { margin-right: 30px; }
  .badge { width: 270px; height: 270px; border-radius: 50%; background: #e8f3ee; display: flex; align-items: center; justify-content: center; }
  .badge svg { width: 150px; height: 150px; }
  .label { font-size: 78px; font-weight: 700; line-height: 1.3; white-space: nowrap; }
  .alert { background: #0b6b4b; color: #fff; border-color: #0b6b4b; }
  .alert .badge { background: #fff; color: #0b6b4b; }
</style></head><body>
${cells}
</body></html>`;
}

async function renderImage(): Promise<void> {
  const chrome = await launchChrome();
  try {
    const page = await chrome.openPage();
    await page.send("Emulation.setDeviceMetricsOverride", { width: RICH_MENU_WIDTH, height: RICH_MENU_HEIGHT, deviceScaleFactor: 1, mobile: false });
    await page.send("Page.enable");
    await page.send("Page.navigate", { url: `data:text/html;charset=utf-8,${encodeURIComponent(imageHtml())}` });
    // Wait for layout and fonts before the capture.
    await evaluate(page, "document.fonts.ready.then(() => new Promise(r => setTimeout(r, 300)))");
    const shot = await page.send<{ data: string }>("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: RICH_MENU_WIDTH, height: RICH_MENU_HEIGHT, scale: 1 } });
    const png = Buffer.from(shot.data, "base64");
    if (png.byteLength > MAX_IMAGE_BYTES) throw new Error(`image is ${png.byteLength} bytes, over LINE's 1 MB limit`);
    mkdirSync(dirname(IMAGE), { recursive: true });
    writeFileSync(IMAGE, png);
    page.close();
    console.log(`rendered ${IMAGE} (${png.byteLength} bytes)`);
  } finally {
    await chrome.close();
  }
}

// --- LINE API -------------------------------------------------------------------------------------

async function line(token: string, url: string, init: RequestInit & { what: string }): Promise<Response> {
  const { what, ...rest } = init;
  const res = await fetch(url, { ...rest, headers: { Authorization: `Bearer ${token}`, ...rest.headers } });
  if (!res.ok) {
    // LINE's error body is a short message; the token is never part of it.
    const body = (await res.text().catch(() => "")).slice(0, 300);
    throw new Error(`${what} failed: HTTP ${res.status} ${body}`);
  }
  return res;
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.includes("--render-only")) {
    await renderImage();
    return;
  }
  if (existsSync(REPO_ENV)) process.loadEnvFile(REPO_ENV);
  const token = (process.env.LINE_CHANNEL_ACCESS_TOKEN ?? "").trim();
  if (!token) {
    console.error("LINE_CHANNEL_ACCESS_TOKEN is not set (environment or repo-root .env). Nothing was changed.");
    process.exit(1);
  }

  if (argv.includes("--render") || !existsSync(IMAGE)) {
    try {
      await renderImage();
    } catch (error) {
      console.error(`Could not make the rich menu image (${error instanceof Error ? error.message : "unknown error"}).`);
      console.error("Skipping the rich menu: the bot works without one. Nothing was changed on LINE.");
      process.exit(1);
    }
  }
  const image = readFileSync(IMAGE);
  if (image.byteLength > MAX_IMAGE_BYTES) {
    console.error(`${IMAGE} is ${statSync(IMAGE).size} bytes; LINE allows 1 MB. Nothing was changed.`);
    process.exit(1);
  }

  const list = (await (await line(token, `${API}/richmenu/list`, { what: "list rich menus" })).json()) as {
    richmenus?: { richMenuId: string; name: string }[];
  };
  const old = (list.richmenus ?? []).filter((menu) => menu.name === RICH_MENU_NAME);
  for (const menu of old) {
    await line(token, `${API}/richmenu/${menu.richMenuId}`, { method: "DELETE", what: "delete old rich menu" });
  }
  console.log(`deleted ${old.length} existing rich menu(s) named ${RICH_MENU_NAME}`);

  const created = (await (
    await line(token, `${API}/richmenu`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(richMenuPayload()),
      what: "create rich menu",
    })
  ).json()) as { richMenuId: string };
  const id = created.richMenuId;
  console.log(`created rich menu ${id}`);

  try {
    await line(token, `${DATA_API}/richmenu/${id}/content`, {
      method: "POST",
      headers: { "Content-Type": "image/png" },
      body: new Uint8Array(image),
      what: "upload rich menu image",
    });
    console.log(`uploaded image (${image.byteLength} bytes)`);
    await line(token, `${API}/user/all/richmenu/${id}`, { method: "POST", what: "set default rich menu" });
  } catch (error) {
    // Do not leave a half-made menu behind.
    await fetch(`${API}/richmenu/${id}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } }).catch(() => undefined);
    throw error;
  }
  console.log("set as the default rich menu for all users");
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "failed");
  process.exit(1);
});
