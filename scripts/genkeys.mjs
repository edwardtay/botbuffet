// Print a fresh seller and buyer ECDSA key pair in .env format.
import { PrivateKey } from "@hiero-ledger/sdk";
for (const role of ["SELLER", "BUYER", "CHEF"]) {
  const k = PrivateKey.generateECDSA();
  console.log(`${role}_KEY=${k.toStringRaw()}\n${role}_EVM=0x${k.publicKey.toEvmAddress()}`);
}
