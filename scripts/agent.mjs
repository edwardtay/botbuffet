// A buyer agent that polls BotBuffet feeds the thrifty way: free peek first, pay only when there is
// something new, never above its caps. Prints what it spent next to what buying every full list each round would cost.
//   node scripts/agent.mjs [gatewayUrl] [feed,feed] [rounds] [intervalSec]
import "dotenv/config";
import fs from "node:fs";
import { x402Client } from "@x402/core/client";
import { wrapFetchWithPayment } from "@x402/fetch";
import { createClientHederaSigner } from "@x402/hedera";
import { ExactHederaScheme } from "@x402/hedera/exact/client";
import { PrivateKey } from "@hiero-ledger/sdk";
import { accountIdFor } from "../src/hedera.js";
import { resolveGateway, resolveFeed } from "../src/ens.js";

const [target = process.env.GATEWAY || "http://localhost:4020", feedArg = "crypto-wire,ai-events", roundsArg = "3", gapArg = "20"] = process.argv.slice(2);
const MAX_PER_CALL = Number(process.env.MAX_PER_CALL || 0.05);
const BUDGET = Number(process.env.BUDGET || 0.5);
const STATE = process.env.AGENT_STATE || "data/agent-state.json";

const found = await resolveGateway(target);
const gateway = found.base;
console.log(`found gateway ${gateway} via ${found.via}${found.receipts ? `, receipts topic ${found.receipts}` : ""}`);
// When the gateway came from an ENS name, the name owner's records must match what the gateway itself
// claims: a spoofed or hijacked URL cannot move payments to another network or point at another receipts trail.
if (found.via !== "url") {
  const cat = await (await fetch(found.catalog)).json();
  const bad = [];
  if (found.network && found.network !== cat.network) bad.push(`network ${cat.network}, ENS says ${found.network}`);
  if (found.receipts && found.receipts !== cat.receiptsTopic) bad.push(`receipts ${cat.receiptsTopic}, ENS says ${found.receipts}`);
  if (bad.length) { console.log(`gateway does not match its ENS records (${bad.join("; ")}), paying nothing`); process.exit(1); }
  console.log(`ENS records match the gateway: ${cat.network}, receipts ${cat.receiptsTopic}`);
}

const key = process.env.BUYER_KEY, evm = process.env.BUYER_EVM;
const account = await accountIdFor(evm);
const signer = createClientHederaSigner(account, PrivateKey.fromStringECDSA(key), { network: "hedera:testnet" });
// The cap is enforced on the terms the 402 actually asks for: the peek price is only a quote.
let lastCharge = 0, spentSoFar = 0, expectPayTo = null;
const capPolicy = (version, reqs) => reqs.filter((r) => {
  const usd = Number(r.amount ?? r.maxAmountRequired ?? Infinity) / 1e6;
  if (usd > MAX_PER_CALL || spentSoFar + usd > BUDGET) return false;
  if (expectPayTo && r.payTo !== expectPayTo) { console.log(`  402 asks to pay ${r.payTo}, but the feed's ENS name says ${expectPayTo}: refused`); return false; }
  lastCharge = usd;
  return true;
});
const payFetch = wrapFetchWithPayment(fetch, new x402Client().register("hedera:*", new ExactHederaScheme(signer)).registerPolicy(capPolicy));

const state = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, "utf8")) : { cursors: {} };
const money = (s) => Number(String(s).replace("$", ""));
let spent = 0, naive = 0;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

log(`buyer ${account}, gateway ${gateway}, caps: $${MAX_PER_CALL}/call, $${BUDGET} total`);
const feeds = feedArg.split(",");
for (let round = 1; round <= Number(roundsArg); round++) {
  for (const feed of feeds) {
    const since = state.cursors[feed];
    const full = await (await fetch(`${gateway}/api/${feed}/peek`)).json();
    naive += money(full.price); // what an agent re-downloading everything would pay this round
    const qs = since ? `?since=${encodeURIComponent(since)}` : "";
    const peek = since ? await (await fetch(`${gateway}/api/${feed}/peek${qs}`)).json() : full;
    if (!peek.newItems) { log(`${feed}: nothing new, paid $0`); state.cursors[feed] = peek.cursor; continue; }
    const price = money(peek.price);
    if (price > MAX_PER_CALL || spent + price > BUDGET) { log(`${feed}: ${peek.newItems} new at ${peek.price}, over cap, skipped`); continue; }
    // Found by name: the feed's own ENS name must say who gets paid, and the 402 must agree.
    if (found.name) {
      const named = await resolveFeed(`${feed}.${found.name}`);
      if (!named.payTo) { log(`${feed}: ${feed}.${found.name} has no HBAR address record, skipped`); continue; }
      expectPayTo = named.payTo;
      log(`${feed}: ${named.name} says pay ${named.payTo}`);
    }
    let res;
    lastCharge = 0;
    try { res = await payFetch(`${gateway}/api/${feed}${qs}`); }
    catch (e) { log(`${feed}: refused to pay (${e.message})`); continue; }
    if (!res.ok) { log(`${feed}: HTTP ${res.status} ${await res.text()}`); continue; }
    const body = await res.json();
    spent += lastCharge || price; spentSoFar = spent;
    state.cursors[feed] = body.cursor;
    const tx = res.headers.get("payment-response") ? JSON.parse(Buffer.from(res.headers.get("payment-response"), "base64").toString()).transaction : "?";
    log(`${feed}: bought ${body.count} items for $${(lastCharge || price).toFixed(4)} (tx ${tx}) e.g. "${(body.items[0]?.title || body.items[0]?.name || "").slice(0, 70)}"`);
  }
  fs.mkdirSync("data", { recursive: true });
  fs.writeFileSync(STATE, JSON.stringify(state, null, 2));
  if (round < Number(roundsArg)) await new Promise((r) => setTimeout(r, Number(gapArg) * 1000));
}
log(`spent $${spent.toFixed(4)}; buying every full list each round would have cost $${naive.toFixed(4)}`);
