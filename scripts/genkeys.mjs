// Print fresh ECDSA key pairs in .env format: all roles, or only the ones named (node scripts/genkeys.mjs BUYER).
import { PrivateKey } from "@hiero-ledger/sdk";
const roles = process.argv.slice(2).map((r) => r.toUpperCase());
for (const role of roles.length ? roles : ["SELLER", "BUYER", "CHEF"]) {
  const k = PrivateKey.generateECDSA();
  console.log(`${role}_KEY=${k.toStringRaw()}\n${role}_EVM=0x${k.publicKey.toEvmAddress()}`);
}
