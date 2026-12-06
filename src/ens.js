// ENS is how agents find BotBuffet and how they know who must be paid.
//
// botbuffet.eth (ENSv2 on Sepolia) carries the gateway's text records:
//   url            gateway base URL (standard ENS key)
//   x402.catalog   catalog URL (optional; defaults to url + /catalog)
//   x402.network   payment network, e.g. hedera:testnet
//   x402.receipts  HCS topic id holding the sale receipts
// Every feed is a subname, <feed>.botbuffet.eth, carrying:
//   addr (coin type 3030, HBAR)  the Hedera account that must be paid for this feed
//   url, description, x402.price
// chef.botbuffet.eth is the Chef agent: its HBAR address, and agent.sources, which the Chef writes
// with its own key (a PermissionedResolver role scoped to that one text key).
import { createPublicClient, createWalletClient, http, parseAbi, encodeFunctionData, toHex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { mainnet, sepolia } from "viem/chains";
import { normalize, packetToBytes } from "viem/ens";

export const ENS_NAME = process.env.ENS_NAME || "botbuffet.eth";
export const HBAR = 3030; // SLIP-44 coin type for HBAR
const chain = process.env.ENS_CHAIN === "mainnet" ? mainnet : sepolia;
const rpc = process.env.ENS_RPC || (chain === sepolia ? "https://ethereum-sepolia-rpc.publicnode.com" : undefined);
const client = createPublicClient({ chain, transport: http(rpc) });

// A Hedera account 0.0.N as ENS stores it: shard (4 bytes), realm (8 bytes), number (8 bytes).
export function hbarToBytes(id) {
  const [s, r, n] = String(id).split(".").map(BigInt);
  return toHex((s << 128n) | (r << 64n) | n, { size: 20 });
}
export function bytesToHbar(hex) {
  if (!hex || hex === "0x") return null;
  const v = BigInt(hex);
  return `${v >> 128n}.${(v >> 64n) & 0xffffffffffffffffn}.${v & 0xffffffffffffffffn}`;
}

const text = (name, key) => client.getEnsText({ name: normalize(name), key }).catch(() => null);
const addr = (name, coinType) => client.getEnsAddress({ name: normalize(name), coinType: BigInt(coinType) }).catch(() => null);

export async function resolveGateway(nameOrUrl) {
  if (!nameOrUrl.endsWith(".eth")) return { base: nameOrUrl.replace(/\/$/, ""), via: "url" };
  const name = normalize(nameOrUrl);
  const [url, catalog, network, receipts] = await Promise.all([text(name, "url"), text(name, "x402.catalog"), text(name, "x402.network"), text(name, "x402.receipts")]);
  if (!url && !catalog) throw new Error(`${name} has no url or x402.catalog text record on ${chain.name}`);
  const base = (url || catalog.replace(/\/catalog$/, "")).replace(/\/$/, "");
  return { name, base, catalog: catalog || `${base}/catalog`, network, receipts, via: `ENS ${name} (${chain.name})` };
}

// The feed's own name: who must be paid for it, and where it is served.
export async function resolveFeed(name) {
  const [hbar, url, price] = await Promise.all([addr(name, HBAR), text(name, "url"), text(name, "x402.price")]);
  return { name, payTo: bytesToHbar(hbar), url, price };
}

// ---- writing records (the gateway key for feed names, the Chef key for its own agent.sources) ----
const abi = parseAbi([
  "function setText(bytes name, string key, string value)",
  "function setAddress(bytes name, uint256 coinType, bytes addressBytes)",
  "function multicall(bytes[] calls) returns (bytes[])",
]);
const dns = (n) => toHex(packetToBytes(n));
let resolverAddr = null;
async function resolver() {
  return (resolverAddr ||= await client.getEnsResolver({ name: normalize(ENS_NAME) }));
}
function writer(key) {
  if (!key || process.env.ENS_WRITE === "0") return null;
  const account = privateKeyToAccount(key.startsWith("0x") ? key : `0x${key}`);
  return createWalletClient({ account, chain, transport: http(rpc) });
}

// Write the records of one feed name in one transaction, skipping any that already hold the value.
export async function publishFeed(key, f) {
  const w = writer(key);
  if (!w) return null;
  const name = `${f.slug}.${ENS_NAME}`;
  const want = {
    url: f.url,
    description: f.description || f.name || "",
    "x402.price": `$${f.pricePerCall} + $${f.pricePerItem} per new item, USDC on hedera:testnet`,
  };
  const now = await resolveFeed(name);
  const calls = [];
  if (now.payTo !== f.payTo) calls.push(encodeFunctionData({ abi, functionName: "setAddress", args: [dns(name), BigInt(HBAR), hbarToBytes(f.payTo)] }));
  for (const [k, v] of Object.entries(want)) {
    if ((await text(name, k)) !== v) calls.push(encodeFunctionData({ abi, functionName: "setText", args: [dns(name), k, v] }));
  }
  if (!calls.length) return { name, tx: null };
  const hash = await w.writeContract({ address: await resolver(), abi, functionName: "multicall", args: [calls] });
  await client.waitForTransactionReceipt({ hash });
  return { name, tx: hash };
}

// One text record, written by whoever holds the role for that key.
export async function publishText(key, name, k, v) {
  const w = writer(key);
  if (!w) return null;
  if ((await text(name, k)) === v) return { name, tx: null };
  const hash = await w.writeContract({ address: await resolver(), abi, functionName: "setText", args: [dns(name), k, v] });
  await client.waitForTransactionReceipt({ hash });
  return { name, tx: hash };
}
