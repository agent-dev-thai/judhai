"""Read a page the way a visitor's browser does, for sites that are empty until their scripts run.

Some official sites send every URL the same small shell and fill it in with JavaScript (dlt.go.th, a Nuxt
app). Fetched plainly, every page is "too short". A domain marked `render: true` in seeds.yaml is instead
opened in headless Chrome and the page is read once it has settled.

The same rules apply as for any fetch, because the fetcher only renders a URL it has already been allowed
to GET: robots.txt, one request at a time per domain, the delay between them, the login guard. The browser
identifies itself with the crawler's own User-Agent, loads no images, fonts or media, and keeps no state
between runs. Nothing is typed or clicked.
"""

import asyncio
import logging
from dataclasses import dataclass
from typing import Any

log = logging.getLogger(__name__)

SETTLE_TIMEOUT_MS = 15_000  # wait this long for the page's own requests to finish, then read what is there
NAVIGATION_TIMEOUT_MS = 30_000
SKIPPED_RESOURCES = frozenset({"image", "media", "font"})


@dataclass
class Rendered:
    final_url: str
    html: str


class Renderer:
    """One headless browser, started on first use, one page at a time."""

    def __init__(self, user_agent: str, channel: str = "chrome") -> None:
        self._user_agent, self._channel = user_agent, channel
        self._lock = asyncio.Lock()
        self._playwright: Any = None
        self._browser: Any = None
        self._context: Any = None

    async def _start(self) -> None:
        from playwright.async_api import async_playwright  # imported here: most crawls never render

        self._playwright = await async_playwright().start()
        self._browser = await self._playwright.chromium.launch(channel=self._channel, headless=True)
        self._context = await self._browser.new_context(
            user_agent=self._user_agent, locale="th-TH", accept_downloads=False, service_workers="block"
        )

        async def lighten(route: Any) -> None:
            if route.request.resource_type in SKIPPED_RESOURCES:
                await route.abort()
            else:
                await route.continue_()

        await self._context.route("**/*", lighten)

    async def render(self, url: str) -> Rendered | None:
        """The page's HTML after its scripts have run, or None when the browser could not load it."""
        async with self._lock:
            if self._context is None:
                await self._start()
            page = await self._context.new_page()
            try:
                await page.goto(url, wait_until="domcontentloaded", timeout=NAVIGATION_TIMEOUT_MS)
                try:
                    await page.wait_for_load_state("networkidle", timeout=SETTLE_TIMEOUT_MS)
                except Exception:  # a page that never goes quiet (polling, analytics) is read as it stands
                    log.debug("page did not settle: %s", url)
                return Rendered(final_url=page.url, html=await page.content())
            except Exception as error:
                log.warning("could not render %s: %s", url, str(error).splitlines()[0][:200])
                return None
            finally:
                await page.close()

    async def aclose(self) -> None:
        if self._browser is not None:
            await self._browser.close()
        if self._playwright is not None:
            await self._playwright.stop()
        self._browser = self._context = self._playwright = None
