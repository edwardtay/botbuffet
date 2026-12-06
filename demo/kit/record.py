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

def dur(scene):
    import subprocess
    return float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(ROOT / "vo" / f"{scene}.mp3")]))

def cues(scene):
    out = []
    for blk in (ROOT / "vo" / f"{scene}.srt").read_text().strip().split("\n\n"):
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
    ctx = b.new_context(viewport={"width": W, "height": H}, record_video_dir=str(OUT), record_video_size={"width": W, "height": H})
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

    # Scene 1: the problem, on a title card.
    pg.goto((KIT / "title.html").as_uri())
    pg.evaluate("""() => setLines([
      "AI agents poll APIs <span>all day</span>.",
      "API owners earn <span>nothing</span> from them.",
      "Per-call gateways charge the same for <span>0 new items</span> as for 50."])""")
    time.sleep(1.2)
    with Scene("s1-problem") as s:
        s.at(0.3); pg.evaluate("reveal(0)")
        s.at(3.0); pg.evaluate("reveal(1)")
        s.at(11.6); pg.evaluate("reveal(2)")

    # Scene 2: the solution, on the live page.
    live()
    with Scene("s2-solution") as s:
        s.at(0.5); move_to(".sp-lede", 0.3, 0.5)
        s.at(4.5); scroll_to("#why-sec", 140)
        s.at(7.5); move_to(".why-c.fix", 0.4, 0.5)

    # Scene 3: the owner pastes an API and serves it.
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
        s.at(3.4); click(".tries button:nth-child(1)")
        s.at(5.8); click("#pvb")
        pg.wait_for_selector(".pvs", timeout=20000)
        s.at(8.4); move_to(".pvs", 0.35, 0.5)
        s.at(17.9); click(".presets label:nth-child(3)")
        s.at(19.0); click("#add [name=payTo]")
        pg.keyboard.type("0.0.11749946", delay=70)
        pg.evaluate("""() => { const f = document.querySelector('#add'); f.name.value = 'Node.js releases';
          f.description.value = 'New Node.js releases from GitHub, with notes and assets.'; }""")
        s.at(21.3)
        got = {}
        pg.on("response", lambda r: got.setdefault("r", r) if r.url.endswith("/feeds") and r.request.method == "POST" else None)
        # The owner key is a secret: mask it the moment the result renders.
        pg.evaluate("""() => new MutationObserver(() => document.querySelectorAll('#stage code').forEach((c) => {
          if (/^[0-9a-f]{20,}$/.test(c.textContent.trim())) c.textContent = '•••••••• (hidden in this video)'; }))
          .observe(document.getElementById('stage'), { subtree: true, childList: true, characterData: true })""")
        click("#add button[type=submit]")
        s.at(22.2); scroll_to("#top", 110, 900)
        s.at(23.4); move_to("#stage", 0.5, 0.15)
        s.at(26.0)
        if "r" in got:
            resp = got["r"].json()
            if resp.get("ownerKey") and not key_file.exists(): key_file.write_text(json.dumps({"ownerKey": resp["ownerKey"]}))
            marks[-1]["feeds_response"] = {k: v for k, v in resp.items() if k != "ownerKey"}
    pg.unroute("**/tools/botbuffet/feeds")

    # Scenes 4 and 5: replay of the real buyer-agent run.
    pg.goto((KIT / "terminal.html").as_uri())
    time.sleep(1.0)
    run1 = (ROOT / "run" / "1-buy.log").read_text().splitlines()
    run2 = (ROOT / "run" / "2-cap.log").read_text().splitlines()
    run4 = (ROOT / "run" / "4-delta.log").read_text().splitlines()
    cls = lambda l: "buy" if "bought" in l else "zero" if "paid $0" in l else "cap" if "over cap" in l else "dim"
    with Scene("s4-agent") as s:
        pg.evaluate("t => typeCmd(t)", "node scripts/agent.mjs https://prompt20.com/tools/botbuffet crypto-wire,ai-events 2 20")
        s.at(2.6); pg.evaluate("([t,c]) => line(t,c)", [run1[1], "dim"])
        s.at(4.6); pg.evaluate("([t,c]) => line(t,c)", [run1[2], "buy"])
        s.at(7.4); pg.evaluate("([t,c]) => line(t,c)", [run1[3], "buy"])
        s.at(15.6); pg.evaluate("([t,c]) => line(t,c)", ["… 20 seconds later …", "gap"])
        s.at(16.4); pg.evaluate("([t,c]) => line(t,c)", [run1[4], "zero"])
        s.at(17.0); pg.evaluate("([t,c]) => line(t,c)", [run1[5], "zero"])
        s.at(20.6); pg.evaluate("([t,c]) => line(t,c)", [run1[6], "buy"])
    with Scene("s4b-delta") as s:
        pg.evaluate("t => typeCmd(t, 18)", "node scripts/agent.mjs https://prompt20.com/tools/botbuffet hn-search-by-date 3 150")
        s.at(1.4); pg.evaluate("([t,c]) => line(t,c)", [run4[1], "dim"])
        s.at(2.4); pg.evaluate("([t,c]) => line(t,c)", [run4[2], "buy"])
        s.at(5.4); pg.evaluate("([t,c]) => line(t,c)", ["… 2.5 minutes later …", "gap"])
        s.at(6.2); pg.evaluate("([t,c]) => line(t,c)", [run4[3], "buy"])
        s.at(11.9); pg.evaluate("([t,c]) => line(t,c)", ["… 2.5 minutes later …", "gap"])
        s.at(12.3); pg.evaluate("([t,c]) => line(t,c)", [run4[4], "zero"])
    with Scene("s5-cap") as s:
        pg.evaluate("t => typeCmd(t, 18)", "MAX_PER_CALL=0.05 node scripts/agent.mjs https://prompt20.com/tools/botbuffet malaysia-events 1")
        s.at(2.4); pg.evaluate("([t,c]) => line(t,c)", [run2[1], "dim"])
        s.at(3.4); pg.evaluate("([t,c]) => line(t,c)", [run2[2], "cap"])

    # Scene 6: that payment on HashScan.
    pg.goto((KIT / "shot.html").as_uri())
    pg.evaluate("([s,u]) => load(s,u)", [(ROOT / "shots" / "tx-buy.png").as_uri(), "hashscan.io/testnet/transaction/0.0.9185802-1796523887-117399039"])
    with Scene("s6-tx") as s:
        s.at(0.8); pg.evaluate("box(30,90,640,40)")
        s.at(4.3); pg.evaluate("unbox()"); s.at(4.6); pg.evaluate("pan(300)")
        s.at(6.4); pg.evaluate("box(66,905,720,100)")

    # Scene 7: the Chef panel on the live page.
    live()
    with Scene("s7-chef") as s:
        scroll_to("#chef-sec", 140, 1600)
        s.at(3.0); move_to("#chef-lead", 0.5, 0.5)
        s.at(12.0); move_to("#c-earned", 0.5, 0.5)
        s.at(15.0); move_to("#c-profit", 0.5, 0.5)
        s.at(18.0); move_to("#c-spent", 0.5, 0.5)

    # Scene 8: the receipts topic on HashScan.
    pg.goto((KIT / "shot.html").as_uri())
    pg.evaluate("([s,u]) => load(s,u)", [(ROOT / "shots" / "topic.png").as_uri(), "hashscan.io/testnet/topic/0.0.11749953"])
    with Scene("s8-receipts") as s:
        s.at(0.6); pg.evaluate("box(60,390,1800,75)")
        s.at(6.0); pg.evaluate("box(60,540,1800,75)")
        s.at(11.0); pg.evaluate("pan(260)"); pg.evaluate("box(60,540,1800,75)")

    # Scene 9: the buffet, then the closing card.
    live()
    with Scene("s9-close") as s:
        scroll_to("#buffet-sec", 140, 1600)
        s.at(4.0); move_to("#feeds", 0.5, 0.4)
        s.at(9.6)
        pg.goto((KIT / "title.html").as_uri())
        pg.evaluate("""() => setLines(["You cook the data.", "Agents <span>pay to eat</span>.", "prompt20.com/tools/botbuffet"])""")
        s.at(10.9); pg.evaluate("reveal(0)")
        s.at(12.0); pg.evaluate("reveal(1)")
        s.at(13.4); pg.evaluate("reveal(2)")

    video = pg.video.path()
    ctx.close(); b.close()

(OUT / "marks.json").write_text(json.dumps({"video": str(video), "marks": marks}, indent=1))
print(json.dumps(marks, indent=1)[:2000])
