// The showcase: curated datasets from our own sites, metered through the same public /feeds path
// any API owner uses. Added only if missing, so owner edits survive restarts.
import { tenants } from "./store.js";

const SHOWCASE = [
  { slug: "ai-events", name: "Flagship AI events", owner: "prompt20.com",
    description: "Frontier-lab keynotes, tier-1 research conferences and AI expos, hand-vetted by organizer.",
    upstream: "https://events.prompt20.com/api/events", itemsPath: "events", idField: "id" },
  { slug: "security-events", name: "Flagship security events", owner: "pwnsy.com",
    description: "Black Hat, DEF CON, the big-four academic venues, Pwn2Own and top policy summits.",
    upstream: "https://events.pwnsy.com/api/events", itemsPath: "events", idField: "id" },
  { slug: "robotics-events", name: "Flagship robotics events", owner: "robo2u.com",
    description: "Major robotics expos, world championships and premier conferences.",
    upstream: "https://events.robo2u.com/api/events", itemsPath: "events", idField: "id" },
  { slug: "malaysia-events", name: "Events in Malaysia", owner: "malaysia4u.com",
    description: "Over a thousand events across Malaysia, gathered from official and venue sources.",
    upstream: "https://events.malaysia4u.com/api/events", itemsPath: "events", idField: "id" },
  { slug: "crypto-wire", name: "Crypto news wire", owner: "web3wagmi.com",
    description: "Vetted English and Chinese crypto sources, with the same story grouped across outlets.",
    upstream: "https://news.web3wagmi.com/api/news?category=general", itemsPath: "items", idField: "link", dateField: "pubDate",
    pricePerItem: 0.0002 },
];

// payTo "seller" is resolved to the gateway seller account at request time.
export function seedShowcase(payTo = "seller") {
  for (const s of SHOWCASE) {
    if (tenants.get(s.slug)) continue;
    tenants.upsert({ pricePerCall: 0.001, pricePerItem: 0.0005, dateField: "", ...s, payTo, ownerKey: process.env.OWNER_KEY || "showcase", createdAt: new Date().toISOString() });
  }
}
