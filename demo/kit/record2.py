# Records the BotBuffet demo, scene by scene, each scene held to its voiceover length.
# Usage: python3 record.py <outdir>   (writes video .webm and marks.json)
import json, re, sys, time, pathlib
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent      # demo/
KIT = ROOT / "kit"
OUT = pathlib.Path(sys.argv[1]); OUT.mkdir(parents=True, exist_ok=True)
LIVE = "https://prompt20.com/tools/botbuffet/"
W, H = 1920, 1080
PAD = 0.7                                                    # seconds held after the voice ends
ZOOM = "1.3"
TERM = "http://127.0.0.1:7681/"
TERMLOG = pathlib.Path("/tmp/claude-1000/s/934943196424/scratchpad/term/out.log")
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"

def dur(scene):
    import subprocess
    return float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(ROOT / "vo2" / f"{scene}.mp3")]))

def cues(scene):
    out = []
    for blk in (ROOT / "vo2" / f"{scene}.srt").read_text().strip().split("\n\n"):
        lines = blk.strip().split("\n")
        m = re.findall(r"(\d+):(\d+):(\d+),(\d+)", lines[1])
        t = lambda g: int(g[0]) * 3600 + int(g[1]) * 60 + int(g[2]) + int(g[3]) / 1000
        out.append((t(m[0]), t(m[1]), " ".join(lines[2:])))
    return out

INIT = """
(() => {
  const boot = () => {
    if (document.getElementById("__cap")) return;
    const cap = document.createElement("div"); cap.id = "__cap";
    cap.style.cssText = "position:fixed;left:0;right:0;bottom:0;z-index:2147483646;background:rgba(15,23,42,.93);color:#fff;" +
      "font:500 30px/1.4 Inter,system-ui,sans-serif;padding:22px 80px 26px;border-top:4px solid #ea580c;text-align:center;" +
      "opacity:0;transition:opacity .25s;pointer-events:none";
    document.documentElement.appendChild(cap);
    const cur = document.createElement("div"); cur.id = "__cur";
    cur.style.cssText = "position:fixed;z-index:2147483647;width:26px;height:26px;pointer-events:none;left:-60px;top:-60px;transition:transform .12s;transform-origin:2px 2px";
    cur.innerHTML = '<svg width="30" height="30" viewBox="0 0 22 22"><path d="M2 2 L2 18 L6.5 14 L9.5 20.5 L12.2 19.3 L9.3 13 L15.5 13 Z" fill="#111" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/></svg>';
    document.documentElement.appendChild(cur);
    addEventListener("mousemove", (e) => { cur.style.left = e.clientX + "px"; cur.style.top = e.clientY + "px"; }, true);
    addEventListener("mousedown", () => (cur.style.transform = "scale(.8)"), true);
    addEventListener("mouseup", () => (cur.style.transform = "scale(1)"), true);
    window.__caption = (t) => { cap.style.zoom = String(1 / (parseFloat(document.documentElement.style.zoom) || 1)); if (!t) { cap.style.opacity = "0"; return; } cap.textContent = t; cap.style.opacity = "1"; };
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})();
"""

marks = []
with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(user_agent=UA, viewport={"width": W, "height": H}, record_video_dir=str(OUT), record_video_size={"width": W, "height": H})
    ctx.add_init_script(INIT)
    pg = ctx.new_page()
    T0 = time.time()
    now = lambda: time.time() - T0
    mouse = {"x": W / 2, "y": H / 2}

    def move(x, y, steps=28):
        pg.mouse.move(x, y, steps=steps); mouse.update(x=x, y=y)

    def move_to(sel, dx=0.5, dy=0.5):
        bx = pg.locator(sel).first.bounding_box()
        move(bx["x"] + bx["width"] * dx, bx["y"] + bx["height"] * dy)

    def click(sel):
        move_to(sel); time.sleep(0.25); pg.locator(sel).first.click(); time.sleep(0.2)

    def scroll_to(sel, offset=110, ms=1400):
        pg.evaluate("""([s, off, ms]) => new Promise((r) => {
          const el = document.querySelector(s), z = 1;
          const y0 = scrollY, y1 = Math.max(0, el.getBoundingClientRect().top + scrollY - off / z), t0 = performance.now();
          const step = (t) => { const k = Math.min(1, (t - t0) / ms), e = k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
            scrollTo(0, y0 + (y1 - y0) * e); k < 1 ? requestAnimationFrame(step) : r(); };
          requestAnimationFrame(step); })""", [sel, offset, ms])

    class Scene:
        def __init__(self, sid):
            self.sid, self.d, self.cues = sid, dur(sid), cues(sid)
            self.shown = -1
        def __enter__(self):
            pg.evaluate("""() => { let m = document.getElementById('__sync'); if (!m) { m = document.createElement('div'); m.id = '__sync';
              m.style.cssText = 'position:fixed;left:0;top:0;width:6px;height:6px;background:#ff00ff;z-index:2147483647;pointer-events:none';
              document.documentElement.appendChild(m); }
              m.style.zoom = String(1 / (parseFloat(document.documentElement.style.zoom) || 1)); m.style.display = 'block'; }""")
            self.t = now(); self.synced = False; marks.append({"id": self.sid, "start": self.t, "voice": self.d}); return self
        def at(self, s):
            # Wait until s seconds into the scene, updating captions meanwhile.
            while now() - self.t < s:
                self.tick(); time.sleep(0.05)
            self.tick()
        def tick(self):
            e = now() - self.t
            if not self.synced and e > 0.4:
                self.synced = True
                try: pg.evaluate("() => { const m = document.getElementById('__sync'); if (m) m.style.display = 'none'; }")
                except Exception: pass
            i = next((k for k, c in enumerate(self.cues) if c[0] <= e < c[1] + 0.15), -1)
            if i != self.shown:
                self.shown = i
                try: pg.evaluate("t => window.__caption && window.__caption(t)", self.cues[i][2] if i >= 0 else "")
                except Exception: pass
        def __exit__(self, *a):
            self.at(self.d + PAD)
            marks[-1]["end"] = now()
            try: pg.evaluate("() => window.__caption && window.__caption('')")
            except Exception: pass

    def live(zoom=True):
        pg.goto(LIVE, wait_until="networkidle")
        if zoom: pg.evaluate(f"document.documentElement.style.zoom = '{ZOOM}'")
        pg.wait_for_function("() => !document.querySelector('#nfeeds') || document.querySelector('#nfeeds').textContent !== '…'", timeout=30000)
        pg.wait_for_function("() => document.querySelector('#c-profit') && document.querySelector('#c-profit').textContent !== '…'", timeout=30000)
        pg.wait_for_function("() => !document.querySelector('#receipts').textContent.includes('No sales yet')", timeout=30000)
        time.sleep(1.2)

    import random, math
    rnd = random.Random(7)

    # Human-paced input: curved mouse paths with easing, and uneven typing.
    def move(x, y, steps=None):
        x0, y0 = mouse["x"], mouse["y"]
        dist = math.hypot(x - x0, y - y0)
        n = steps or max(18, int(dist / 22))
        bend = rnd.uniform(-0.18, 0.18) * dist
        nx, ny = (-(y - y0) / dist, (x - x0) / dist) if dist else (0, 0)
        for i in range(1, n + 1):
            k = i / n; e = k * k * (3 - 2 * k)
            arc = math.sin(math.pi * e) * bend
            pg.mouse.move(x0 + (x - x0) * e + nx * arc, y0 + (y - y0) * e + ny * arc)
            time.sleep(0.008)
        mouse.update(x=x, y=y)

    def move_to(sel, dx=0.5, dy=0.5):
        bx = pg.locator(sel).first.bounding_box()
        move(bx["x"] + bx["width"] * dx + rnd.uniform(-4, 4), bx["y"] + bx["height"] * dy + rnd.uniform(-3, 3))

    def click(sel):
        move_to(sel); time.sleep(rnd.uniform(0.15, 0.35)); pg.locator(sel).first.click(); time.sleep(0.2)

    def human_type(text, scene=None):
        for i, ch in enumerate(text):
            pg.keyboard.type(ch)
            d = rnd.uniform(0.035, 0.11)
            if ch in " /-." and rnd.random() < 0.25: d += rnd.uniform(0.08, 0.22)
            t_end = time.time() + d
            while time.time() < t_end:
                if scene: scene.tick()
                time.sleep(0.01)

    def log_text():
        try: return TERMLOG.read_text(errors="ignore")
        except Exception: return ""

    def wait_log(scene, pattern, count=1, timeout=90):
        t_end = time.time() + timeout
        while len(re.findall(pattern, log_text())) < count and time.time() < t_end:
            scene.tick(); time.sleep(0.1)

    # Scene 1 and 2: the page itself.
    live()
    move(1180, 520, 30)
    time.sleep(1.0)
    with Scene("s1-open") as s:
        s.at(1.0); move_to(".sp-tag", 0.6, 0.5)
        s.at(5.5); scroll_to("#why-sec", 140, 1500)
        s.at(7.5); move_to(".why-c.bad", 0.45, 0.55)
    with Scene("s2-solution") as s:
        s.at(0.6); move_to(".why-c.bad:nth-child(2)", 0.45, 0.55)
        s.at(7.6); move_to(".why-c.fix", 0.45, 0.55)

    # Scene 3: serve an API from the page.
    live()
    key_file = OUT.parent / "owner-key.json"
    def add_key(route):
        req = route.request
        if req.method == "POST" and key_file.exists():
            body = json.loads(req.post_data or "{}"); body["ownerKey"] = json.loads(key_file.read_text())["ownerKey"]
            route.continue_(post_data=json.dumps(body))
        else:
            route.continue_()
    pg.route("**/tools/botbuffet/feeds", add_key)
    with Scene("s3-owner") as s:
        s.at(3.6); click(".tries button:nth-child(1)")
        s.at(5.9); click("#pvb")
        pg.wait_for_selector(".pvs", timeout=20000)
        s.at(8.0); move_to(".pvs", 0.35, 0.5)
        s.at(18.3); move_to(".presets", 0.3, 0.5)
        s.at(19.6); click("#add [name=payTo]")
        human_type("0.0.11749946", s)
        pg.evaluate("""() => { const f = document.querySelector('#add'); f.name.value = 'Node.js releases';
          f.description.value = 'New Node.js releases from GitHub, with notes and assets.'; }""")
        # The owner key is a secret: mask it the moment the result renders.
        pg.evaluate("""() => new MutationObserver(() => document.querySelectorAll('#stage code').forEach((c) => {
          if (/^[0-9a-f]{20,}$/.test(c.textContent.trim())) c.textContent = '••••••••••••••••'; }))
          .observe(document.getElementById('stage'), { subtree: true, childList: true, characterData: true })""")
        s.at(22.3); click("#add button[type=submit]")
        s.at(23.3); scroll_to("#top", 110, 900)
        s.at(24.6); move_to("#stage", 0.5, 0.15)
    pg.unroute("**/tools/botbuffet/feeds")

    # Scenes 4 and 5: the buyer agent, run live in a real terminal.
    pg.goto(TERM); pg.evaluate("window.termReady"); time.sleep(0.8)
    move(960, 620, 20); pg.mouse.click(960, 620)
    with Scene("s4-agent") as s:
        s.at(0.8); human_type("node scripts/agent.mjs https://prompt20.com/tools/botbuffet crypto-wire,ai-events 2 10", s)
        pg.keyboard.press("Enter")
        s.at(s.d + 0.2)
        wait_log(s, r"bought \d+ items", 2)
    with Scene("s4b-paid") as s:
        wait_log(s, r"nothing new", 2, 60)
    with Scene("s4c-zero") as s:
        wait_log(s, r"would have cost", 1, 30)
    with Scene("s5-cap") as s:
        s.at(0.4); pg.keyboard.type("clear"); pg.keyboard.press("Enter")
        s.at(0.9); human_type("MAX_PER_CALL=0.05 node scripts/agent.mjs https://prompt20.com/tools/botbuffet malaysia-events 1", s)
        pg.keyboard.press("Enter")
        wait_log(s, r"over cap", 1, 40)

    # Scene 6: the payment, live on HashScan.
    m = re.search(r"crypto-wire: bought .*?\(tx (\S+?)@(\d+)\.(\d+)\)", log_text())
    tx = f"{m.group(1)}-{m.group(2)}-{m.group(3)}" if m else None
    marks.append({"id": "_tx", "start": now(), "end": now(), "voice": 0, "tx": tx}); marks.pop()
    pg.goto(f"https://hashscan.io/testnet/transaction/{tx}", wait_until="networkidle", timeout=60000)
    time.sleep(3)
    try: pg.get_by_role("button", name="REJECT").click(timeout=6000)
    except Exception: pass
    time.sleep(1.5)
    with Scene("s6-tx") as s:
        s.at(0.8); move(700, 300)
        s.at(4.0); pg.mouse.wheel(0, 520); time.sleep(0.6)
        try: move_to("text=Token Transfers", 0.5, 0.5)
        except Exception: move(700, 640)

    # Scene 7 and 8: receipts and the Chef on the page.
    live()
    with Scene("s7-delta") as s:
        scroll_to("#receipts-sec", 120, 1400)
        s.at(4.0); move_to("#receipts tr:has-text('hn-search-by-date') >> nth=-1", 0.3, 0.5)
        s.at(9.0); move_to("#receipts tr:has-text('hn-search-by-date') >> nth=0", 0.3, 0.5)
        s.at(12.5); move_to("#receipts tr:has-text('hn-search-by-date') >> nth=0", 0.9, 0.5)
    with Scene("s8-chef") as s:
        scroll_to("#chef-sec", 140, 1500)
        s.at(2.5); move_to("#chef-lead", 0.4, 0.5)
        s.at(8.6); move_to("#c-spent", 0.5, 0.5)
        s.at(10.2); move_to("#c-earned", 0.5, 0.5)
        s.at(12.2); move_to("#c-profit", 0.5, 0.5)

    # Scene 9: the receipts topic, live on HashScan.
    pg.goto("https://hashscan.io/testnet/topic/0.0.11749953", wait_until="networkidle", timeout=60000)
    time.sleep(3)
    try: pg.get_by_role("button", name="REJECT").click(timeout=6000)
    except Exception: pass
    try: pg.get_by_text("Messages", exact=True).first.click(timeout=8000)
    except Exception: pass
    time.sleep(4)
    with Scene("s9-ledger") as s:
        s.at(0.8); move(900, 420)
        s.at(5.0); pg.mouse.wheel(0, 380)
        s.at(9.0); move(1300, 560)

    # Scene 10: back to the buffet, then the top of the page.
    live()
    with Scene("s10-close") as s:
        scroll_to("#buffet-sec", 140, 1500)
        s.at(2.0); move_to("#feeds", 0.5, 0.35)
        s.at(5.8); scroll_to("#top", 110, 1400)
        s.at(7.4); move_to(".sp-tag", 0.5, 0.5)

    video = pg.video.path()
    ctx.close(); b.close()
    (OUT / "marks.json").write_text(json.dumps({"video": str(video), "marks": marks, "tx": tx}, indent=1))
    print(json.dumps({"tx": tx, "n": len(marks)}))
