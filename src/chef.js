// The Chef: an agent with its own wallet that runs a small business on the buffet.
// It buys new plates from three event feeds over x402 (its paid input), cooks them into one
// "upcoming in AI, security and robotics" roundup, and sells that roundup on the buffet at a markup.
// Its profit and loss come straight from the payments it made and the receipts of what it sold.
import fs from "node:fs";
import path from "node:path";
import { x402Client } from "@x402/core/client";
import { wrapFetchWithPayment } from "@x402/fetch";
import { createClientHederaSigner } from "@x402/hedera";
import { ExactHederaScheme } from "@x402/hedera/exact/client";
import { PrivateKey } from "@hiero-ledger/sdk";
import { accountIdFor } from "./hedera.js";
import { receipts } from "./store.js";
import { ENS_NAME, resolveFeed, publishText } from "./ens.js";

const FILE = path.join(process.env.DATA_DIR || path.resolve("data"), "chef.json");
const SOURCES = [
  { feed: "ai-events", vertical: "AI" },
  { feed: "security-events", vertical: "Security" },
  { feed: "robotics-events", vertical: "Robotics" },
];
const FIELDS = "id,title,start_date,end_date,city,venue_name,organizer,primary_url,category";
const MAX_INPUT_PER_CALL = Number(process.env.CHEF_MAX_PER_CALL || 0.06);

const load = () => { try { return JSON.parse(fs.readFileSync(FILE, "utf8")); } catch { return { cursors: {}, pantry: {}, purchases: [] }; } };
const save = (s) => fs.writeFileSync(FILE, JSON.stringify(s));
let state = load();
let payFetch = null;
let expectPayTo = null;
export let chefAccount = null;

export async function initChef() {
  if (!process.env.CHEF_KEY) return null;
  chefAccount = await accountIdFor(process.env.CHEF_EVM);
  const signer = createClientHederaSigner(chefAccount, PrivateKey.fromStringECDSA(process.env.CHEF_KEY), { network: "hedera:testnet" });
  // Cap on the 402 terms themselves, so a price that moved after the peek can never overspend.
  // and on the payee: when the feed's ENS name says who must be paid, any other payTo is refused.
  const cap = (version, reqs) => reqs.filter((r) => Number(r.amount ?? Infinity) / 1e6 <= MAX_INPUT_PER_CALL && (!expectPayTo || r.payTo === expectPayTo));
  payFetch = wrapFetchWithPayment(fetch, new x402Client().register("hedera:*", new ExactHederaScheme(signer)).registerPolicy(cap));
  return chefAccount;
}

// One shopping round: peek each source for free, buy only when something is new.
export async function cook(base) {
  if (!payFetch) return { skipped: "no chef wallet" };
  const log = [];
  for (const s of SOURCES) {
    const since = state.cursors[s.feed];
    const qs = new URLSearchParams({ fields: FIELDS, ...(since ? { since } : {}) }).toString();
    const peek = await (await fetch(`${base}/api/${s.feed}/peek?${qs}`)).json();
    if (!peek.newItems) { log.push(`${s.feed}: nothing new`); continue; }
    const price = Number(String(peek.price).replace("$", ""));
    if (price > MAX_INPUT_PER_CALL) { log.push(`${s.feed}: ${peek.price} over cap`); continue; }
    const named = await resolveFeed(`${s.feed}.${ENS_NAME}`).catch(() => ({}));
    expectPayTo = named.payTo || null;
    let res;
    try { res = await payFetch(`${base}/api/${s.feed}?${qs}`); }
    catch (e) { log.push(`${s.feed}: refused to pay (${e.message})`); continue; }
    if (!res.ok) { log.push(`${s.feed}: HTTP ${res.status}`); continue; }
    const body = await res.json();
    const pr = res.headers.get("payment-response");
    const tx = pr ? JSON.parse(Buffer.from(pr, "base64").toString()).transaction : null;
    // Book what was actually charged: the base fee plus the per-item fee for what arrived.
    const t = await (await fetch(`${base}/catalog`)).json().then((c) => c.feeds.find((f) => f.slug === s.feed)).catch(() => null);
    const charged = t ? +(t.pricing.perCall + t.pricing.perItem * body.count).toFixed(6) : price;
    for (const it of body.items) state.pantry[`${s.feed}:${it.id}`] = { ...it, vertical: s.vertical };
    state.cursors[s.feed] = body.cursor;
    state.purchases.push({ feed: s.feed, items: body.count, usd: charged, tx, at: new Date().toISOString() });
    log.push(`${s.feed}: bought ${body.count} for ${peek.price}`);
  }
  save(state);
  // The Chef states its own inputs on its own name, signed with its own key.
  const sources = SOURCES.map((x) => `${x.feed}.${ENS_NAME}`).join(",");
  await publishText(process.env.CHEF_KEY, `chef.${ENS_NAME}`, "agent.sources", sources)
    .then((r) => r?.tx && log.push(`ens: agent.sources set in ${r.tx}`))
    .catch((e) => log.push(`ens: ${e.shortMessage || e.message}`));
  return { log };
}

// The dish: upcoming events across the three verticals, soonest first.
export function roundup() {
  const today = new Date().toISOString().slice(0, 10);
  // Ids are unique per source feed, not across feeds: key the dish by feed and id.
  return Object.entries(state.pantry)
    .map(([key, e]) => ({ ...e, id: key }))
    .filter((e) => (e.end_date || e.start_date || "") >= today)
    .sort((a, b) => String(a.start_date).localeCompare(String(b.start_date)))
    .map(({ _change, ...e }) => e);
}

// The books come from the public receipts: what the Chef's wallet paid, and what was paid to it.
export function ledger() {
  const all = receipts.all();
  const bought = all.filter((r) => r.payer === chefAccount);
  const spent = bought.reduce((n, r) => n + Number(r.amount || 0) / 1e6, 0);
  const sales = all.filter((r) => r.feed === "events-roundup" && r.payTo === chefAccount);
  const earned = sales.reduce((n, r) => n + Number(r.amount || 0) / 1e6, 0);
  return {
    account: chefAccount,
    earned: +earned.toFixed(6), spent: +spent.toFixed(6), profit: +(earned - spent).toFixed(6),
    sales: sales.length, buyers: new Set(sales.map((r) => r.payer)).size,
    purchases: bought.slice(-50).reverse().map((r) => ({ feed: r.feed, items: r.items, usd: Number(r.amount || 0) / 1e6, tx: r.tx, at: r.at })),
  };
}
