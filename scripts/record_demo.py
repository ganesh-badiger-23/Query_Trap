"""Record a split-screen demo: an attacker (left) vs. the SOC analyst watching (right).

Drives two real Chrome windows against a running Query Trap (unified mode) and
renders an MP4 + GIF with captions.

    pip install playwright imageio imageio-ffmpeg pillow
    SERVICE_ROLE=unified PORT=5100 python app.py        # in another terminal
    python scripts/record_demo.py --base http://127.0.0.1:5100 --out demo

Uses the locally installed Chrome (no browser download). Local demo credentials only.
"""
from __future__ import annotations

import argparse
import io
import textwrap
import time
from pathlib import Path

import imageio.v2 as imageio
from PIL import Image, ImageDraw, ImageFont
from playwright.sync_api import sync_playwright

PANE_W, PANE_H = 950, 700
HEAD_H, CAP_H = 46, 100
CANVAS = (PANE_W * 2 + 12, HEAD_H + PANE_H + CAP_H)  # 1912 x 846
OUT_FPS = 10

BG = (10, 15, 22)
RED = (235, 108, 122)
TEAL = (56, 201, 207)
TEXT = (231, 237, 245)
MUTED = (139, 153, 170)

CURSOR_JS = """
(() => {
  const dot = document.createElement('div');
  dot.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;width:22px;height:22px;border-radius:50%%;'
    + 'border:3px solid %s;background:rgba(255,255,255,.35);left:-40px;top:-40px;transform:translate(-50%%,-50%%);'
    + 'box-shadow:0 0 12px %s;transition:left .05s,top .05s';
  addEventListener('DOMContentLoaded', () => document.documentElement.appendChild(dot));
  addEventListener('mousemove', e => { dot.style.left = e.clientX + 'px'; dot.style.top = e.clientY + 'px'; }, true);
  addEventListener('mousedown', () => { dot.style.background = '%s'; }, true);
  addEventListener('mouseup', () => { dot.style.background = 'rgba(255,255,255,.35)'; }, true);
})();
"""


def font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    for name in (("segoeuib.ttf" if bold else "segoeui.ttf"), "arial.ttf", "DejaVuSans.ttf"):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            continue
    return ImageFont.load_default()


class Recorder:
    def __init__(self, attacker, analyst):
        self.attacker, self.analyst = attacker, analyst
        self.frames: list[tuple[float, Image.Image]] = []
        self.t0 = time.time()
        self.caption = ""
        self.sub = ""
        self.fonts = {"cap": font(31, True), "sub": font(22), "head": font(22, True), "tag": font(18)}

    # -- composition -------------------------------------------------------
    def _shot(self, page) -> Image.Image:
        return Image.open(io.BytesIO(page.screenshot(type="png"))).convert("RGB")

    def grab(self) -> None:
        img = Image.new("RGB", CANVAS, BG)
        d = ImageDraw.Draw(img)
        for i, (title, tag, colour, page) in enumerate((
            ("ATTACKER", "anonymous visitor on the public site", RED, self.attacker),
            ("SOC ANALYST", "signed in at a hidden path, watching live", TEAL, self.analyst),
        )):
            x = i * (PANE_W + 12)
            d.rectangle([x, 0, x + PANE_W, HEAD_H], fill=(16, 24, 34))
            d.rectangle([x, 0, x + 8, HEAD_H], fill=colour)
            d.text((x + 22, 9), title, font=self.fonts["head"], fill=colour)
            d.text((x + 22 + d.textlength(title, font=self.fonts["head"]) + 14, 14), tag, font=self.fonts["tag"], fill=MUTED)
            img.paste(self._shot(page), (x, HEAD_H))
            d.rectangle([x, HEAD_H, x + PANE_W - 1, HEAD_H + PANE_H - 1], outline=colour, width=2)
        y = HEAD_H + PANE_H
        d.rectangle([0, y, CANVAS[0], CANVAS[1]], fill=(14, 21, 30))
        d.text((24, y + 12), self.caption, font=self.fonts["cap"], fill=TEXT)
        for n, line in enumerate(textwrap.wrap(self.sub, 120)[:2]):
            d.text((24, y + 54 + n * 27), line, font=self.fonts["sub"], fill=MUTED)
        self.frames.append((time.time() - self.t0, img))

    # -- helpers -----------------------------------------------------------
    def say(self, caption: str, sub: str = "") -> None:
        self.caption, self.sub = caption, sub

    def hold(self, seconds: float) -> None:
        end = time.time() + seconds
        while time.time() < end:
            self.grab()

    def move_to(self, page, selector: str, nth: int = 0) -> None:
        loc = page.locator(selector).nth(nth)
        loc.scroll_into_view_if_needed()
        box = loc.bounding_box()
        if not box:
            return
        x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
        page.mouse.move(x - 120, y + 60)
        for step in range(1, 7):
            page.mouse.move(x - 120 + 120 * step / 6, y + 60 - 60 * step / 6)
            self.grab()

    def click(self, page, selector: str, nth: int = 0) -> None:
        self.move_to(page, selector, nth)
        page.locator(selector).nth(nth).click()
        self.hold(0.5)

    def type(self, page, selector: str, text: str, every: int = 2) -> None:
        self.move_to(page, selector)
        page.locator(selector).first.click()
        for i, ch in enumerate(text):
            page.keyboard.type(ch)
            if i % every == 0:
                self.grab()
        self.hold(0.4)

    def goto(self, page, url: str, wait: float = 1.0) -> None:
        page.goto(url, wait_until="domcontentloaded")
        try:
            page.wait_for_load_state("networkidle", timeout=6000)
        except Exception:
            pass
        self.hold(wait)

    # -- output ------------------------------------------------------------
    def save(self, out: Path) -> None:
        out.mkdir(parents=True, exist_ok=True)
        total = self.frames[-1][0]
        picks, idx = [], 0
        for n in range(int(total * OUT_FPS) + 1):
            t = n / OUT_FPS
            while idx + 1 < len(self.frames) and self.frames[idx + 1][0] <= t:
                idx += 1
            picks.append(self.frames[idx][1])
        mp4 = out / "query_trap_demo.mp4"
        with imageio.get_writer(mp4, fps=OUT_FPS, codec="libx264", quality=8, macro_block_size=2, pixelformat="yuv420p") as w:
            import numpy as np
            for im in picks:
                w.append_data(np.asarray(im))
        gif = out / "query_trap_demo.gif"
        small = [im.resize((960, int(960 * CANVAS[1] / CANVAS[0])), Image.LANCZOS) for im in picks[::3]]
        pal = [im.quantize(colors=96, method=Image.MEDIANCUT) for im in small]
        pal[0].save(gif, save_all=True, append_images=pal[1:], duration=int(1000 * 3 / OUT_FPS), loop=0, optimize=True)
        sheet_frames = [self.frames[min(len(self.frames) - 1, int(len(self.frames) * k / 8))][1] for k in (1, 2, 3, 4, 5, 6, 7)]
        for n, im in enumerate(sheet_frames, 1):
            im.save(out / f"frame_{n}.png")
        print(f"wrote {mp4} ({mp4.stat().st_size // 1024} KB), {gif} ({gif.stat().st_size // 1024} KB), {len(picks)} frames, {total:.0f}s")


def run(base: str, out: Path, user: str, password: str, login_path: str) -> None:
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome", headless=True)
        mk = lambda colour: browser.new_context(viewport={"width": PANE_W, "height": PANE_H})
        ctx_attacker, ctx_analyst = mk(RED), mk(TEAL)
        ctx_attacker.add_init_script(CURSOR_JS % ("#eb6c7a", "#eb6c7a", "#eb6c7a"))
        ctx_analyst.add_init_script(CURSOR_JS % ("#38c9cf", "#38c9cf", "#38c9cf"))
        attacker, analyst = ctx_attacker.new_page(), ctx_analyst.new_page()
        r = Recorder(attacker, analyst)

        # ---- 1. setup ---------------------------------------------------
        r.say("Query Trap · live demo", "One public website. An attacker on the left, the security analyst on the right.")
        attacker.goto(base + "/"); analyst.goto(base + login_path)
        r.hold(3.2)

        r.say("The analyst signs in through a hidden login path",
              "Nothing on the public site links to it. Everyone else gets a plain 404 (shown next).")
        r.type(analyst, "input[name=username]", user)
        r.type(analyst, "input[name=password]", password)
        r.click(analyst, "button[type=submit]")
        analyst.wait_for_selector("#riskChart", timeout=8000)
        r.hold(2.2)

        # ---- 2. attacker recon -------------------------------------------
        r.say("The attacker looks around", "It looks like an ordinary store: Harbor & Pine.")
        r.hold(2.2)
        r.say("Recon: hunting for an admin or monitoring console",
              "/admin, /api/events and the dashboard's script file are all plain 404s. No hint that a SOC exists.")
        for path in ("/admin", "/api/events", "/static/app.js"):
            r.goto(attacker, base + path, wait=0.2)
            r.hold(1.7)
        r.goto(attacker, base + "/", wait=0.6)

        # ---- 3. normal shopper ---------------------------------------------
        r.say("A normal search: “notebook”", "Handled by the real catalog. The analyst's feed just logs it as safe.")
        r.type(attacker, "#searchQuery", "notebook")
        attacker.keyboard.press("Enter")
        r.hold(3.0)

        # ---- 4. attack 1: SQLi ----------------------------------------------
        attacker.evaluate("window.scrollTo(0,0)")
        r.say("Attack #1: SQL injection typed into the search box", "' OR '1'='1' – the classic login-bypass tautology.")
        r.type(attacker, "#searchQuery", "' OR '1'='1", every=1)
        attacker.fill("#searchQuery", "' OR '1'='1")  # ensure exact value after fast typing
        r.hold(0.6)
        attacker.keyboard.press("Enter")
        r.hold(0.8)
        r.say("The attacker is silently redirected into a decoy “internal data explorer”",
              "No warning, no block page. The analyst's dashboard just lit up (see the toast and the counters).")
        r.hold(4.0)

        # ---- 5. attacker explores decoy ---------------------------------------
        r.say("The attacker digs through the “stolen” data",
              "Credentials, ledgers and cloud keys are fabricated on the fly. None of it is real.")
        tabs = attacker.locator(".tab-btn")
        n_tabs = tabs.count()
        for i in (1, 2):
            if i < n_tabs:
                r.click(attacker, ".tab-btn", i)
                r.hold(2.4)
        if attacker.locator("tr.record-row").count():
            r.click(attacker, "tr.record-row", 0)
            r.hold(2.4)

        # ---- 6. more attacks --------------------------------------------------------
        r.say("Attack #2: injection straight in the address bar", "/?q=' UNION SELECT username,password FROM users--")
        r.goto(attacker, base + "/portal?q=" + "' UNION SELECT username,password FROM users--", wait=3.2)
        r.say("Attack #3: cross-site scripting payload", "<script>alert(document.cookie)</script>")
        r.goto(attacker, base + "/", wait=0.5)
        r.type(attacker, "#searchQuery", "<script>alert(document.cookie)</script>", every=3)
        attacker.keyboard.press("Enter")
        r.hold(3.6)

        # ---- 7. analyst reviews logs ---------------------------------------------------
        r.say("Meanwhile, the analyst has seen every move live",
              "Risk chart, threat distribution and diversion counter updated the instant each attack landed.")
        r.hold(3.0)
        r.say("Analyst reviews the audit log", "Time, client IP, query, classification, database touched, risk and defense action.")
        analyst.evaluate("document.getElementById('telemetry').scrollIntoView({behavior:'smooth'})")
        r.hold(2.2)
        r.click(analyst, ".filter-btn[data-filter=attacks]")
        r.hold(1.6)
        r.say("Drilling into one event", "Exact payload, threat signatures, risk score and routing decision, none of which the attacker ever saw.")
        r.click(analyst, "#eventRows tr", 0)
        r.hold(4.0)
        r.click(analyst, "#closeModal")
        r.click(analyst, ".filter-btn[data-filter=sqli]")
        r.hold(1.6)
        r.click(analyst, ".filter-btn[data-filter=xss]")
        r.hold(1.8)
        r.click(analyst, ".filter-btn[data-filter=all]")
        r.hold(1.4)

        r.say("Result: the attacker never learned they were watched",
              "Hidden SOC · decoy workspace · every alert captured for the analyst.")
        r.hold(4.0)

        r.save(out)
        browser.close()


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://127.0.0.1:5100")
    ap.add_argument("--out", default="demo")
    ap.add_argument("--user", default="admin")
    ap.add_argument("--password", default="sentinel_sec_2026")  # local demo default
    ap.add_argument("--login-path", default="/soc-login")
    a = ap.parse_args()
    run(a.base.rstrip("/"), Path(a.out), a.user, a.password, a.login_path)
