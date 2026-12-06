# Writes the narration for a live recording from what the buffet quotes right now, then voices it.
# Usage: python3 prep.py   (writes scenes-live.json and vo2/*.mp3 + .srt)
import json, subprocess, pathlib, urllib.request, time
ROOT = pathlib.Path(__file__).resolve().parent.parent
TTS = "/tmp/claude-1000/s/934943196424/scratchpad/tts/bin/edge-tts"
VOICE, RATE = "en-SG-WayneNeural", "+0%"
API = "https://prompt20.com/tools/botbuffet/api"
def peek(feed):
    req = urllib.request.Request(f"{API}/{feed}/peek", headers={"user-agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36"})
    return json.load(urllib.request.urlopen(req, timeout=30))
def cents(usd):
    c = round(float(usd.strip("$")) * 100, 1)
    return f"{c:g} cents" if c != 1 else "one cent"
cw, ai, my = peek("crypto-wire"), peek("ai-events"), peek("malaysia-events")
S = [
 ("s1-open", "Hey, this is BotBuffet. AI agents hit APIs all day. If you run an events board or a news wire, they read it for free. You can't really sell a bot an API key or a monthly plan. It shows up, takes what it needs, and leaves."),
 ("s2-solution", "And the gateways that do charge agents bill per call, so an agent pays the same for zero new items as for fifty. BotBuffet charges per new item instead, in USDC on Hedera, through x402. Checking what's new is free."),
 ("s3-owner", "Let me serve an API. I'll take the GitHub releases list for Node.js and hit Let's cook. It finds the list of items on its own, and shows what an agent would pay: under two cents the first time, then a fraction of a cent for every ten new releases. I'll keep the suggested price, paste my Hedera account, and serve it. That's it. It's now a paid endpoint for agents, and the original API is untouched."),
 ("s4-agent", "Now the buyer side. This is a small agent with its own Hedera wallet and a spending cap. It peeks for free, pays through x402, and gets only the new items."),
 ("s4b-paid", f"So that's {cw['newItems']} news stories for {cents(cw['price'])}, and {ai['newItems']} AI events for {cents(ai['price'])}. I've told it to check again ten seconds later."),
 ("s4c-zero", "Nothing's new, so it pays nothing."),
 ("s5-cap", f"Caps are built in. Point it at the Malaysia events feed with a five cent cap, and it sees a {cents(my['price'])} quote and skips it. No money moves."),
 ("s6-tx", f"Here's the crypto wire payment on HashScan. {cents(cw['price']).capitalize()} in USDC, straight from the buyer's account to the seller's."),
 ("s7-delta", "Earlier I ran the same agent on Hacker News, which moves fast. First visit, twenty stories for two cents. Two and a half minutes later, two new stories, for three tenths of a cent. Both receipts are right here."),
 ("s8-chef", "The Chef is an agent too. It buys new events from the AI, security and robotics feeds, cooks them into one roundup, and sells it at its own price. Server restarts made it restock today, so it's ten cents down for now."),
 ("s9-ledger", "Every sale also writes a receipt to a Hedera Consensus Service topic: the payment, the buyer, the feed, the item count, and a hash of what was delivered. The gateway only trusts receipts its own account wrote, and rebuilds its books from them."),
 ("s10-close", "Our own sites are first on the buffet, and any JSON API can be next. BotBuffet. You cook the data. Agents pay to eat."),
]
(ROOT / "vo2").mkdir(exist_ok=True)
for sid, say in S:
    for _ in range(4):
        r = subprocess.run([TTS, "--voice", VOICE, f"--rate={RATE}", "--text", say, "--write-media", str(ROOT / "vo2" / f"{sid}.mp3"), "--write-subtitles", str(ROOT / "vo2" / f"{sid}.srt")], capture_output=True, timeout=90)
        if r.returncode == 0: break
        time.sleep(3)
    else: raise SystemExit(f"tts failed: {sid}")
json.dump({"quotes": {"crypto-wire": cw, "ai-events": ai, "malaysia-events": my}, "scenes": [{"id": i, "say": s} for i, s in S]}, open(ROOT / "scenes-live.json", "w"), indent=1)
print({k: (v["newItems"], v["price"]) for k, v in {"cw": cw, "ai": ai, "my": my}.items()})
