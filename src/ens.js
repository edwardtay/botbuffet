// Resolve a gateway from an ENS name. Text records used:
//   url            gateway base URL (standard ENS key)
//   x402.catalog   catalog URL (optional; defaults to url + /catalog)
//   x402.network   payment network, e.g. hedera:testnet
//   x402.receipts  HCS topic id holding the sale receipts
import { createPublicClient, http } from "viem";
import { mainnet, sepolia } from "viem/chains";
import { normalize } from "viem/ens";

export async function resolveGateway(nameOrUrl) {
  if (!nameOrUrl.endsWith(".eth")) return { base: nameOrUrl.replace(/\/$/, ""), via: "url" };
  const chain = process.env.ENS_CHAIN === "mainnet" ? mainnet : sepolia;
  const client = createPublicClient({ chain, transport: http(process.env.ENS_RPC) });
  const name = normalize(nameOrUrl);
  const get = (key) => client.getEnsText({ name, key }).catch(() => null);
  const [url, catalog, network, receipts] = await Promise.all([get("url"), get("x402.catalog"), get("x402.network"), get("x402.receipts")]);
  if (!url && !catalog) throw new Error(`${name} has no url or x402.catalog text record on ${chain.name}`);
  const base = (url || catalog.replace(/\/catalog$/, "")).replace(/\/$/, "");
  return { base, catalog: catalog || `${base}/catalog`, network, receipts, via: `ENS ${name} (${chain.name})` };
}
