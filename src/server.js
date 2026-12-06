import fs from "node:fs";
// BotBuffet: put a per-new-item meter on any JSON API. Agents pay in USDC on Hedera via x402.
import "dotenv/config";
import crypto from "node:crypto";
import path from "node:path";
import express from "express";
import { HTTPFacilitatorClient, x402ResourceServer } from "@x402/core/server";
import { paymentMiddleware } from "@x402/express";
import { ExactHederaScheme } from "@x402/hedera/exact/server";
import { tenants, receipts } from "./store.js";
import { fetchUpstream, select, quote, assertPublicUrl, findItems, nextCursor, parseCursor } from "./upstream.js";
import { initHcs, publishReceipt, receiptTopic, accountIdFor, readReceipts } from "./hedera.js";
import { seedShowcase } from "./showcase.js";
import { initChef, cook, ledger } from "./chef.js";
import { ENS_NAME, publishFeed } from "./ens.js";

const PORT = Number(process.env.PORT || 4020);
const NETWORK = "hedera:testnet";
const FACILITATOR = process.env.FACILITATOR_URL || "https://x402.org/facilitator";
const usd = (n) => `$${n.toFixed(6).replace(/0+$/, "").replace(/\.$/, "")}`;

// Hedera setup retries until the accounts exist, so a fresh deploy switches itself on once funded.
let SELLER = process.env.SELLER_ID || null;
let CHEF = null;
seedShowcase();
async function setupHedera() {
  if (!receiptTopic()) {
    try {
      const h = await initHcs({ key: process.env.SELLER_KEY, evm: process.env.SELLER_EVM });
      SELLER = h.accountId;
      console.log(`seller ${SELLER}, receipts topic ${h.topicId}`);
    } catch (e) { console.warn(`HCS off: ${e.message}`); }
  }
  if (!CHEF) {
    try { CHEF = await initChef(); } catch (e) { console.warn(`chef off: ${e.message}`); }
    if (CHEF && !tenants.get("events-roundup")) {
      tenants.upsert({
        slug: "events-roundup", name: "Upcoming in AI, security and robotics", owner: "The Chef (an agent)",
        description: "An agent buys the AI, security and robotics feeds and sells one roundup.",
        local: "chef", upstream: "", itemsPath: "items", idField: "id", dateField: "",
        payTo: CHEF, pricePerCall: 0.002, pricePerItem: 0.001, reserved: true, ownerKey: process.env.OWNER_KEY || crypto.randomBytes(16).toString("hex"), createdAt: new Date().toISOString(),
      });
    }
  }
  return Boolean(receiptTopic() && CHEF);
}
// Rebuild the receipt log from the public topic: the topic is the record, the file is a cache.
async function syncReceipts() {
  try {
    const onChain = await readReceipts(receiptTopic());
    const known = new Set(onChain.map((r) => r.tx));
    const localOnly = receipts.all().filter((r) => !known.has(r.tx)); // e.g. sales whose HCS write failed
    receipts.replace([...onChain, ...localOnly].sort((a, b) => String(a.at).localeCompare(String(b.at))));
    console.log(`receipts: ${onChain.length} from topic, ${localOnly.length} local only`);
  } catch (e) { console.warn(`receipt sync failed: ${e.message}`); }
}

const ready = await setupHedera();
if (receiptTopic()) await syncReceipts();
if (!ready) { const t = setInterval(async () => { if (await setupHedera()) { clearInterval(t); await syncReceipts(); } }, 60_000); }
const payToOf = (t) => (!t || t.payTo === "seller" ? SELLER : t.payTo);

// Every feed gets its own ENS name, <feed>.botbuffet.eth, whose HBAR address record says who must be paid.
// The gateway key writes these records (one queue, so transactions never race); buyer agents check the
// 402's payee against them before paying.
const PUBLIC_URL = (process.env.PUBLIC_URL || "https://prompt20.com/tools/botbuffet").replace(/\/$/, "");
let ensQueue = Promise.resolve();
function ensPublish(t) {
  if (!t || !SELLER) return;
  ensQueue = ensQueue.then(async () => {
    const r = await publishFeed(process.env.SELLER_KEY, { ...t, payTo: payToOf(t), url: t.url || `${PUBLIC_URL}/api/${t.slug}` });
    if (r && tenants.get(t.slug)) { tenants.upsert({ ...tenants.get(t.slug), ens: r.name }); }
    if (r) console.log(`ens ${r.name}${r.tx ? ` set in ${r.tx}` : " up to date"}`);
  }).catch((e) => console.warn(`ens ${t.slug}: ${e.shortMessage || e.message}`));
}
if (ready) {
  for (const t of tenants.all()) ensPublish(t);
  const r = tenants.get("events-roundup");
  if (r) ensPublish({ ...r, slug: "chef", url: `${PUBLIC_URL}/api/events-roundup`, name: "The Chef", description: "An agent with its own wallet: buys the AI, security and robotics feeds and sells events-roundup." });
}

const app = express();
// One proxy hop (the CapRover nginx) sits in front; req.ip is the address it saw.
app.set("trust proxy", 1);
// Public base URL, including the path prefix when served under prompt20.com/tools/botbuffet/.
const baseUrl = (req) => `${req.protocol}://${req.get("x-forwarded-host") || req.get("host")}${req.get("x-forwarded-prefix") || ""}`;
app.use(express.json({ limit: "32kb" }));
// Behind the prompt20 proxy the public path carries a prefix; put it back so x402 names the real URL.
app.use((req, res, next) => { const p = req.get("x-forwarded-prefix"); if (p && !req.originalUrl.startsWith(p)) req.originalUrl = p + req.originalUrl; next(); });
app.use((req, res, next) => { res.set("access-control-allow-origin", "*"); res.set("access-control-expose-headers", "*"); next(); });
app.use(express.static(path.resolve("public")));

const slugOf = (p) => p.split("/")[2];

// Price is quoted from the same cached snapshot the handler serves, so the agent pays for
// exactly the rows it gets: a base fee plus a fee per item.
async function priceFor(ctx) {
  const t = tenants.get(slugOf(ctx.path));
  if (!t) return usd(0.0001);
  const paid = !!(ctx.adapter.getHeader("payment-signature") || ctx.adapter.getHeader("x-payment"));
  const snap = await fetchUpstream(t, { paid });
  const { rows } = select(snap.rows, ctx.adapter.getQueryParams());
  return usd(quote(t, rows.length));
}

const resourceServer = new x402ResourceServer(new HTTPFacilitatorClient({ url: FACILITATOR }))
  .register(NETWORK, new ExactHederaScheme());

// Each sale becomes a public HCS message carrying what was delivered, not only that money moved.
resourceServer.onAfterSettle(async (ctx) => {
  const tc = ctx.transportContext || {};
  const raw = tc.responseBody ? Buffer.from(tc.responseBody) : Buffer.alloc(0);
  let body = {};
  try { body = JSON.parse(raw.toString("utf8")); } catch {}
  const r = {
    v: 1,
    tx: ctx.result.transaction,
    payer: ctx.result.payer,
    payTo: ctx.requirements.payTo,
    amount: ctx.requirements.amount,
    asset: ctx.requirements.asset,
    feed: body.feed,
    ens: tenants.get(body.feed)?.ens || undefined,
    payTo: ctx.requirements.payTo,
    items: body.count,
    since: body.since ?? null,
    cursor: body.cursor,
    sha256: crypto.createHash("sha256").update(raw).digest("hex"),
    at: new Date().toISOString(),
  };
  try { Object.assign(r, await publishReceipt(r)); } catch (e) { r.hcsError = String(e.message || e); }
  receipts.add(r);
});

// Reject a bad cursor before any payment terms are quoted.
app.use("/api", (req, res, next) => {
  if (!tenants.get(req.path.split("/")[1])) return res.status(404).json({ error: "unknown feed" });
  try { parseCursor(req.query.since); next(); } catch (e) { res.status(400).json({ error: e.message }); }
});

app.use(paymentMiddleware({
  "GET /api/:slug": {
    accepts: {
      scheme: "exact",
      network: NETWORK,
      payTo: async (ctx) => {
        const to = payToOf(tenants.get(slugOf(ctx.path)));
        if (!to) throw new Error("seller account not funded yet");
        return to;
      },
      price: priceFor,
      maxTimeoutSeconds: 120,
    },
    description: "Metered JSON feed: pay a base fee plus a fee per new item. Free quote at /api/:slug/peek.",
    mimeType: "application/json",
    serviceName: "BotBuffet",
  },
}, resourceServer, undefined, undefined, true));

// ---------- free routes ----------

app.get("/catalog", (req, res) => {
  const base = baseUrl(req);
  res.json({
    gateway: "BotBuffet",
    network: NETWORK,
    asset: "USDC (0.0.429274)",
    receiptsTopic: receiptTopic(),
    feeds: tenants.all().map((t) => ({
      slug: t.slug, ens: t.ens || null, name: t.name, description: t.description, owner: t.owner,
      pricing: { perCall: t.pricePerCall, perItem: t.pricePerItem, currency: "USD" },
      peek: `${base}/api/${t.slug}/peek`, fetch: `${base}/api/${t.slug}`,
      params: ["since (ISO cursor)", "fields (comma list)", "q (text filter)", "limit"],
    })),
  });
});

// Free quote: how many items match, the price to fetch them, and the cursor to use next time.
app.get("/api/:slug/peek", async (req, res) => {
  const t = tenants.get(req.params.slug);
  if (!t) return res.status(404).json({ error: "unknown feed" });
  try {
    const snap = await fetchUpstream(t);
    const { rows } = select(snap.rows, req.query);
    res.json({ feed: t.slug, newItems: rows.length, total: snap.rows.length, price: usd(quote(t, rows.length)), cursor: nextCursor(snap, rows, req.query) });
  } catch (e) { res.status(e.status || 502).json({ error: String(e.message || e) }); }
});

// Paid route. Runs only after the payment verifies; a non-2xx here means the payment never settles.
app.get("/api/:slug", async (req, res) => {
  const t = tenants.get(req.params.slug);
  if (!t) return res.status(404).json({ error: "unknown feed" });
  try {
    const snap = await fetchUpstream(t, { paid: true });
    const { rows, items } = select(snap.rows, req.query);
    const body = { feed: t.slug, count: items.length, cursor: nextCursor(snap, rows, req.query), since: req.query.since || null, items };
    const json = JSON.stringify(body);
    res.set("x-content-sha256", crypto.createHash("sha256").update(json).digest("hex"));
    res.type("application/json").send(json);
  } catch (e) { res.status(e.status || 502).json({ error: String(e.message || e) }); }
});

app.get("/receipts", (req, res) => res.json({ topic: receiptTopic(), receipts: receipts.all().slice(-200).reverse() }));

// Free dry run for the paste-an-API screen: fetch once, find the item list, show what agents would get.
app.post("/preview", async (req, res) => {
  if (!allowPreview(req.ip)) return res.status(429).json({ error: "too many previews from here; try again later" });
  try {
    const b = req.body || {};
    await assertPublicUrl(b.upstream);
    const r = await fetch(b.upstream, { headers: { accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(15_000) });
    if (!r.ok) throw new Error(`the API answered ${r.status}`);
    const found = findItems(await r.json(), b.itemsPath);
    const first = found.items[0] || {};
    const fields = Object.keys(first).slice(0, 40);
    const guess = (keys) => keys.find((k) => k in first) || "";
    const sample = {};
    for (const k of fields.slice(0, 8)) { const v = first[k]; sample[k] = typeof v === "string" && v.length > 140 ? v.slice(0, 140) + "…" : v; }
    res.json({
      items: found.items.length, itemsPath: found.itemsPath, fields, sample,
      idField: guess(["id", "uuid", "slug", "link", "url", "guid"]),
      dateField: guess(["updated_at", "updatedAt", "pubDate", "published_at", "date", "created_at", "start_date"]),
    });
  } catch (e) { res.status(400).json({ error: String(e.message || e) }); }
});

// Anyone can meter their own JSON API: give the URL, prices and the Hedera account to pay.
// Registration limits: a few new feeds per address per hour, a global hourly ceiling, and a total cap.
const MAX_FEEDS = 300;
function limiter(perHour) {
  const hits = new Map();
  return (ip) => {
    const cut = Date.now() - 3_600_000;
    const list = (hits.get(ip) || []).filter((t) => t > cut);
    if (list.length >= perHour) return false;
    list.push(Date.now()); hits.set(ip, list);
    if (hits.size > 10_000) hits.clear();
    return true;
  };
}
const allowRegistration = limiter(5), allowPreview = limiter(60);
// Owner names of the showcase sites stay with the showcase feeds.
const RESERVED_OWNER = /prompt20|pwnsy|robo2u|malaysia4u|web3wagmi|botbuffet/i;

app.post("/feeds", async (req, res) => {
  try {
    const b = req.body || {};
    const slug = String(b.slug || "").toLowerCase();
    if (!/^[a-z0-9-]{3,40}$/.test(slug)) throw new Error("slug: 3 to 40 chars, a-z 0-9 -");
    const existing = tenants.get(slug);
    if (existing && (existing.reserved || !b.ownerKey || existing.ownerKey !== b.ownerKey)) throw new Error("that slug is taken");
    if (RESERVED_OWNER.test(String(b.owner || "")) || RESERVED_OWNER.test(String(b.name || ""))) throw new Error("that owner name is reserved");
    if (!existing) {
      if (tenants.all().length >= MAX_FEEDS) throw new Error("the buffet is full for now");
      if (!allowRegistration(req.ip)) return res.status(429).json({ error: "too many new feeds from here; try again in an hour" });
    }
    await assertPublicUrl(b.upstream);
    const payTo = await accountIdFor(String(b.payTo || ""));
    const perCall = Number(b.pricePerCall ?? 0.001), perItem = Number(b.pricePerItem ?? 0.0005);
    if (!(perCall >= 0 && perCall <= 1 && perItem >= 0 && perItem <= 1)) throw new Error("prices must be between 0 and 1 USD");
    const probe = await fetch(b.upstream, { headers: { accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(15_000) });
    const found = findItems(await probe.json(), b.itemsPath);
    const t = tenants.upsert({
      slug, name: String(b.name || slug).slice(0, 80), description: String(b.description || "").slice(0, 280),
      owner: String(b.owner || "").slice(0, 80), upstream: b.upstream, itemsPath: found.itemsPath,
      idField: b.idField || "", dateField: b.dateField || "", payTo, pricePerCall: perCall, pricePerItem: perItem,
      ownerKey: b.ownerKey || crypto.randomBytes(12).toString("hex"), createdAt: new Date().toISOString(),
    });
    ensPublish(t);
    res.json({ ok: true, ens: `${slug}.${ENS_NAME}`, items: found.items.length, itemsPath: found.itemsPath, fetch: `/api/${slug}`, peek: `/api/${slug}/peek`, ownerKey: t.ownerKey });
  } catch (e) { res.status(400).json({ error: String(e.message || e) }); }
});

app.get("/chef", (req, res) => res.json(ledger()));

// Reports whether the data folder is a mounted volume, so a redeploy that would wipe state is visible.
const DATA = process.env.DATA_DIR || path.resolve("data");
function volumes() {
  try {
    return fs.readFileSync("/proc/mounts", "utf8").split("\n").map((l) => l.split(" ")[1])
      .filter((m) => m && !/^\/(proc|sys|dev|etc)(\/|$)/.test(m) && m !== "/");
  } catch { return []; }
}
app.get("/health", (req, res) => {
  const v = volumes();
  res.json({ ok: true, seller: SELLER, topic: receiptTopic(), dataDir: DATA, dataPersistent: v.includes(DATA), volumes: v });
});

app.listen(PORT, () => {
  console.log(`BotBuffet on :${PORT}`);
  const shop = () => !CHEF ? null : cook(`http://127.0.0.1:${PORT}`).then((r) => console.log("chef", JSON.stringify(r))).catch((e) => console.warn("chef", e.message));
  setTimeout(shop, 5_000);
  setInterval(shop, Number(process.env.CHEF_EVERY_MIN || 30) * 60_000);
});
