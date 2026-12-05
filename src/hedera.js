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

export async function initHcs({ key, evm }) {
  const accountId = await accountIdFor(evm);
  client = Client.forTestnet().setOperator(accountId, PrivateKey.fromStringECDSA(key));
  topicId = process.env.HCS_TOPIC || config.get().topicId;
  if (!topicId) {
    const tx = await new TopicCreateTransaction().setTopicMemo("Wire Desk sale receipts").execute(client);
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
