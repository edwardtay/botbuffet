// Link every account in .env to testnet USDC (Hedera needs a token association before an account can hold it).
import "dotenv/config";
import { Client, PrivateKey, TokenAssociateTransaction } from "@hiero-ledger/sdk";
import { accountIdFor } from "../src/hedera.js";

const USDC = "0.0.429274";
for (const role of ["SELLER", "BUYER", "CHEF"].filter((r) => process.env[`${r}_KEY`])) {
  const key = PrivateKey.fromStringECDSA(process.env[`${role}_KEY`]);
  const id = await accountIdFor(process.env[`${role}_EVM`]);
  const client = Client.forTestnet().setOperator(id, key);
  try {
    const tx = await new TokenAssociateTransaction().setAccountId(id).setTokenIds([USDC]).freezeWith(client).sign(key);
    const r = await (await tx.execute(client)).getReceipt(client);
    console.log(`${role} ${id}: ${r.status}`);
  } catch (e) {
    console.log(`${role} ${id}: ${String(e.message).includes("ALREADY_ASSOCIATED") ? "already associated" : e.message}`);
  }
  client.close();
}
