// Send HBAR from a funded portal account to the seller, buyer and chef EVM addresses.
// Sending HBAR to a new EVM address creates its Hedera account on the spot.
import "dotenv/config";
import { Client, PrivateKey, TransferTransaction, Hbar, AccountId } from "@hiero-ledger/sdk";

const from = process.env.FUNDER_ID;
const raw = (process.env.FUNDER_KEY || "").replace(/^0x/, "");
if (!from || !raw) throw new Error("set FUNDER_ID and FUNDER_KEY in .env");
const client = Client.forTestnet().setOperator(from, PrivateKey.fromStringECDSA(raw));
const each = Number(process.env.FUND_HBAR || 100);
for (const role of ["SELLER", "BUYER", "CHEF"]) {
  const to = AccountId.fromEvmAddress(0, 0, process.env[`${role}_EVM`]);
  const tx = await new TransferTransaction().addHbarTransfer(from, new Hbar(-each)).addHbarTransfer(to, new Hbar(each)).execute(client);
  console.log(role, process.env[`${role}_EVM`], (await tx.getReceipt(client)).status.toString());
}
client.close();
