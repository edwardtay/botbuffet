// The showcase: curated datasets from our own sites, metered through the same public /feeds path
// any API owner uses. Added only if missing, so owner edits survive restarts.
import crypto from "node:crypto";
import { tenants } from "./store.js";

// Showcase feeds are reserved: /feeds can never replace them, whatever key is sent.
const OWNER = process.env.OWNER_KEY || crypto.randomBytes(16).toString("hex");

const SHOWCASE = [
  { slug: "ai-events", name: "Flagship AI events", owner: "prompt20.com",
    description: "Flagship AI keynotes, conferences and expos.",
    upstream: "https://events.prompt20.com/api/events", itemsPath: "events", idField: "id" },
  { slug: "security-events", name: "Flagship security events", owner: "pwnsy.com",
    description: "Black Hat, DEF CON, Pwn2Own and the top academic venues.",
    upstream: "https://events.pwnsy.com/api/events", itemsPath: "events", idField: "id" },
  { slug: "robotics-events", name: "Flagship robotics events", owner: "robo2u.com",
    description: "Major robotics expos and conferences.",
    upstream: "https://events.robo2u.com/api/events", itemsPath: "events", idField: "id" },
  { slug: "malaysia-events", name: "Events in Malaysia", owner: "malaysia4u.com",
    description: "1,000+ events across Malaysia.",
    upstream: "https://events.malaysia4u.com/api/events", itemsPath: "events", idField: "id" },
  { slug: "crypto-wire", name: "Crypto news wire", owner: "web3wagmi.com",
    description: "Vetted crypto news in English and Chinese.",
    upstream: "https://news.web3wagmi.com/api/news?category=general", itemsPath: "items", idField: "link", dateField: "pubDate",
    pricePerItem: 0.0002 },
];

// payTo "seller" is resolved to the gateway seller account at request time.
export function seedShowcase(payTo = "seller") {
  for (const s of SHOWCASE) {
    const cur = tenants.get(s.slug);
    // Keep owner-set prices and payee; refresh the showcase wording.
    if (cur) { tenants.upsert({ ...cur, name: s.name, description: s.description, reserved: true, ownerKey: OWNER }); continue; }
    tenants.upsert({ pricePerCall: 0.001, pricePerItem: 0.0005, dateField: "", ...s, payTo, reserved: true, ownerKey: OWNER, createdAt: new Date().toISOString() });
  }
}
