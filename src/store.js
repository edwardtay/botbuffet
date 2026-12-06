// File-backed state: tenants, first-seen index per tenant, receipts.
import fs from "node:fs";
import path from "node:path";

const DATA = process.env.DATA_DIR || path.resolve("data");
fs.mkdirSync(path.join(DATA, "seen"), { recursive: true });

const file = (name) => path.join(DATA, name);
const readJson = (name, fallback) => {
  try { return JSON.parse(fs.readFileSync(file(name), "utf8")); } catch { return fallback; }
};
const writeJson = (name, value) => {
  const tmp = file(name) + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
  fs.renameSync(tmp, file(name));
};

export const config = {
  get: () => readJson("config.json", {}),
  set: (patch) => writeJson("config.json", { ...readJson("config.json", {}), ...patch }),
};

export const tenants = {
  all: () => readJson("tenants.json", []),
  get: (slug) => readJson("tenants.json", []).find((t) => t.slug === slug),
  upsert(t) {
    const list = readJson("tenants.json", []).filter((x) => x.slug !== t.slug);
    list.push(t);
    writeJson("tenants.json", list);
    return t;
  },
};

// id -> ISO time the gateway first saw the item. Drives ?since= deltas.
export const seen = {
  get: (slug) => readJson(`seen/${slug}.json`, {}),
  set: (slug, map) => writeJson(`seen/${slug}.json`, map),
};

export const receipts = {
  add(r) { fs.appendFileSync(file("receipts.jsonl"), JSON.stringify(r) + "\n"); },
  replace(list) { fs.writeFileSync(file("receipts.jsonl"), list.map((r) => JSON.stringify(r)).join("\n") + (list.length ? "\n" : "")); },
  all() {
    try {
      return fs.readFileSync(file("receipts.jsonl"), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
    } catch { return []; }
  },
};
