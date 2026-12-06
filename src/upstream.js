// Fetch any JSON API, find its list of items, track when each item first appeared,
// and answer delta / field / search queries over it.
import crypto from "node:crypto";
import dns from "node:dns/promises";
import net from "node:net";
import { seen } from "./store.js";
import { roundup } from "./chef.js";

const CACHE_MS = Number(process.env.UPSTREAM_CACHE_MS || 60_000);
const cache = new Map(); // slug -> { at, items }

// Refuse internal addresses so a registered "API" cannot reach the gateway's own network.
function isPrivate(ip) {
  if (net.isIPv6(ip)) {
    const v = ip.toLowerCase();
    if (v.startsWith("::ffff:")) return isPrivate(v.slice(7));
    return v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80");
  }
  const [a, b] = ip.split(".").map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

export async function assertPublicUrl(raw) {
  const u = new URL(raw);
  if (u.protocol !== "https:") throw new Error("upstream must be https");
  const addrs = await dns.lookup(u.hostname, { all: true });
  if (!addrs.length || addrs.some((a) => isPrivate(a.address))) throw new Error("upstream resolves to a private address");
  return u;
}

const getPath = (obj, p) => p.split(".").reduce((o, k) => (o == null ? o : o[k]), obj);

// Use the configured path, else the largest array of objects found near the top of the response.
// Lists of plain values (ids, strings) become { value } objects so every feature still works.
const asObjects = (arr) => arr.map((v) => (v && typeof v === "object" && !Array.isArray(v) ? v : { value: v }));

export function findItems(body, itemsPath) {
  const r = findItemsRaw(body, itemsPath);
  return { ...r, items: asObjects(r.items) };
}

function findItemsRaw(body, itemsPath) {
  if (itemsPath) {
    const v = getPath(body, itemsPath);
    if (Array.isArray(v)) return { items: v, itemsPath };
    throw new Error(`no array at "${itemsPath}"`);
  }
  if (Array.isArray(body)) return { items: body, itemsPath: "" };
  let best = null;
  const walk = (o, prefix, depth) => {
    if (!o || typeof o !== "object" || depth > 2) return;
    for (const [k, v] of Object.entries(o)) {
      const p = prefix ? `${prefix}.${k}` : k;
      if (Array.isArray(v) && v.length && typeof v[0] === "object") {
        if (!best || v.length > best.items.length) best = { items: v, itemsPath: p };
      } else walk(v, p, depth + 1);
    }
  };
  walk(body, "", 0);
  if (!best) throw new Error("no list of items found in the response");
  return best;
}

const ID_GUESSES = ["id", "uuid", "slug", "link", "url", "guid"];
export function itemId(item, idField) {
  const f = idField || ID_GUESSES.find((k) => item[k] != null);
  if (f && item[f] != null) return String(item[f]);
  return crypto.createHash("sha1").update(JSON.stringify(item)).digest("hex").slice(0, 16);
}

// A paid retry (one that carries a payment) may reuse a snapshot up to 5 minutes old, so the
// price it is charged matches the 402 quote it signed even if the cache expired in between.
const PAID_GRACE_MS = 5 * 60_000;
export async function fetchUpstream(tenant, { fresh = false, paid = false } = {}) {
  const hit = cache.get(tenant.slug);
  if (!fresh && hit && Date.now() - hit.at < (paid ? PAID_GRACE_MS : CACHE_MS)) return hit;
  let body;
  if (tenant.local === "chef") body = { items: roundup() };
  else {
  await assertPublicUrl(tenant.upstream);
  const res = await fetch(tenant.upstream, {
    headers: { accept: "application/json", "user-agent": "BotBuffet/0.1 (+gateway)" },
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw Object.assign(new Error(`upstream ${res.status}`), { status: 502 });
  const text = await res.text();
  if (text.length > 8_000_000) throw Object.assign(new Error("upstream response over 8 MB"), { status: 502 });
  body = JSON.parse(text);
  }
  const { items } = findItems(body, tenant.itemsPath);

  // Record first-seen time for every item; this is what makes ?since= work for any API.
  // Track each item's content hash: a new id is "new", a new hash on a known id is "updated".
  // changedAt drives ?since=, so agents also get edits (moved dates, new venues), not only additions.
  const map = seen.get(tenant.slug);
  const now = new Date().toISOString();
  let changed = false;
  const rows = items.map((item) => {
    const id = itemId(item, tenant.idField);
    const h = crypto.createHash("sha1").update(JSON.stringify(item)).digest("hex").slice(0, 12);
    let m = map[id];
    if (!m) {
      // Prefer the item's own publish time when the tenant names one; else the time we first saw it.
      // changedAt is always when the gateway first saw it, so a backdated story still reaches
      // every agent whose cursor is older than that moment.
      m = map[id] = { first: now, changedAt: now, h, updates: 0 };
      changed = true;
    } else if (m.h !== h) {
      m.h = h; m.changedAt = now; m.updates += 1;
      changed = true;
    }
    return { id, firstSeen: m.first, changedAt: m.changedAt, status: m.updates ? "updated" : "new", item };
  });
  if (changed) seen.set(tenant.slug, map);
  const entry = { at: Date.now(), fetchedAt: now, rows };
  cache.set(tenant.slug, entry);
  return entry;
}

function project(item, fields) {
  if (!fields.length) return item;
  const out = {};
  for (const f of fields) if (item[f] !== undefined) out[f] = item[f];
  return out;
}

// Apply the query an agent sent. Same function feeds the price quote and the paid response,
// so the agent is charged for exactly the rows it receives.
// A cursor is the time of the last change an agent saw, optionally followed by "~" and a hash
// of the last item's id. The id breaks ties when many items share one timestamp, so a
// capped page never skips the items after it.
export function parseCursor(v) {
  if (v === undefined || v === null || v === "") return null;
  const s = String(v);
  const i = s.indexOf("~");
  const t = i < 0 ? s : s.slice(0, i);
  const at = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(t) ? Date.parse(t) : NaN;
  if (Number.isNaN(at) || (i >= 0 && !/^[0-9a-f]{16}$/.test(s.slice(i + 1)))) throw Object.assign(new Error("since must be a cursor from a previous response or an ISO time"), { status: 400 });
  return { at, id: i < 0 ? null : s.slice(i + 1) };
}

// Ties are broken on a hash of the item id, so a cursor never reveals an item (a free peek
// would otherwise leak one id per call).
const tie = (r) => r.tie || (r.tie = crypto.createHash("sha256").update(String(r.id)).digest("hex").slice(0, 16));
const byChange = (a, b) => a.changedAt.localeCompare(b.changedAt) || (tie(a) < tie(b) ? -1 : tie(a) > tie(b) ? 1 : 0);

// Apply the query an agent sent. Same function feeds the price quote and the paid response,
// so the agent is charged for exactly the rows it receives.
export function select(rows, query) {
  const cur = parseCursor(query.since);
  const q = (query.q || "").toString().toLowerCase().trim();
  const fields = (query.fields || "").toString().split(",").map((s) => s.trim()).filter(Boolean);
  const limit = Math.max(1, Math.min(Math.floor(Number(query.limit)) || 500, 1000));
  let out = [...rows].sort(byChange);
  if (cur) out = out.filter((r) => { const t = Date.parse(r.changedAt); return t > cur.at || (cur.id !== null && t === cur.at && tie(r) > cur.id); });
  if (q) out = out.filter((r) => JSON.stringify(r.item).toLowerCase().includes(q));
  const capped = out.length > limit;
  out = out.slice(0, limit);
  return {
    capped,
    rows: out,
    fields,
    items: out.map((r) => (cur ? { _change: r.status, ...project(r.item, fields) } : project(r.item, fields))),
  };
}

export function quote(tenant, count) {
  const usd = tenant.pricePerCall + tenant.pricePerItem * count;
  return Math.max(usd, 0.0001);
}

// Next cursor: the snapshot time, unless the page was capped; then the last delivered change and
// its id, so the next poll picks up exactly where this one stopped.
export function nextCursor(snap, rows, query) {
  const { capped } = select(snap.rows, { ...query, fields: "" });
  if (!capped || !rows.length) return snap.fetchedAt;
  const last = rows[rows.length - 1];
  return `${last.changedAt}~${tie(last)}`;
}
