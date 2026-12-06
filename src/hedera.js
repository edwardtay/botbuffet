// Hedera helpers: resolve account ids from EVM addresses, and write sale receipts to an HCS topic.
import { Client, PrivateKey, TopicCreateTransaction, TopicMessageSubmitTransaction } from "@hiero-ledger/sdk";
import { config } from "./store.js";

export const MIRROR = "https://testnet.mirrornode.hedera.com";

export async function accountIdFor(evmOrId) {
  if (/^0\.0\.\d+$/.test(evmOrId)) return evmOrId;
  const r = await fetch(`${MIRROR}/api/v1/accounts/${evmOrId}`);
  if (!r.ok) throw new Error(`no Hedera account for ${evmOrId} (fund it at portal.hedera.com/faucet)`);
  return (await r.json()).account;
}

let client = null;
let topicId = null;
let operatorId = null;

export async function initHcs({ key, evm }) {
  const accountId = await accountIdFor(evm);
  operatorId = accountId;
  client = Client.forTestnet().setOperator(accountId, PrivateKey.fromStringECDSA(key));
  topicId = process.env.HCS_TOPIC || config.get().topicId;
  if (!topicId) {
    const tx = await new TopicCreateTransaction().setTopicMemo("BotBuffet sale receipts").execute(client);
    topicId = (await tx.getReceipt(client)).topicId.toString();
    config.set({ topicId });
  }
  return { accountId, topicId };
}

export const receiptTopic = () => topicId;

// One compact JSON message per sale. Mirror node makes it public and timestamped.
export async function publishReceipt(receipt) {
  if (!client || !topicId) return null;
  const tx = await new TopicMessageSubmitTransaction()
    .setTopicId(topicId)
    .setMessage(JSON.stringify(receipt))
    .execute(client);
  const rcpt = await tx.getReceipt(client);
  return { topicId, sequence: Number(rcpt.topicSequenceNumber) };
}

// Every sale is on the topic, so the topic can rebuild the local receipt log after a restart.
// The topic has no submit key, so only messages this gateway's own account submitted count;
// anything else posted to it is ignored.
export async function readReceipts(topic = topicId, submitter = operatorId) {
  if (!topic || !submitter) return [];
  const out = [];
  let url = `${MIRROR}/api/v1/topics/${topic}/messages?limit=100&order=asc`;
  while (url) {
    const r = await (await fetch(url, { signal: AbortSignal.timeout(15_000) })).json();
    for (const m of r.messages || []) {
      if (m.payer_account_id !== submitter) continue;
      try { out.push({ ...JSON.parse(Buffer.from(m.message, "base64").toString("utf8")), topicId: topic, sequence: m.sequence_number }); } catch {}
    }
    url = r.links?.next ? MIRROR + r.links.next : null;
  }
  return out;
}
