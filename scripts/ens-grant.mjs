// Prints the one transaction the owner of botbuffet.eth signs to let BotBuffet's keys write records:
// the gateway key may set text and address records (it publishes every feed's name), and the Chef key
// may set only the text key agent.sources (it publishes its own inputs). Simulated before it is shown.
import "dotenv/config";
import { createPublicClient, http, parseAbi, encodeFunctionData } from "viem";
import { sepolia } from "viem/chains";
import { normalize } from "viem/ens";
const OWNER = process.argv[2] || "0x999A8DBc672A0DA86471e67b9A22eA2B1c91e101";
const c = createPublicClient({ chain: sepolia, transport: http("https://ethereum-sepolia-rpc.publicnode.com") });
const abi = parseAbi(["function setText(bytes name,string key,string value)", "function grantSetterRoles(bytes setter,address account) returns (bool)", "function grantRootRoles(uint256 roleBitmap,address account) returns (bool)", "function multicall(bytes[] calls) returns (bytes[])"]);
const e = (fn, args) => encodeFunctionData({ abi, functionName: fn, args });
const resolver = await c.getEnsResolver({ name: normalize("botbuffet.eth") });
const data = e("multicall", [[e("grantRootRoles", [0x11n, process.env.SELLER_EVM]), e("grantSetterRoles", [e("setText", ["0x00", "agent.sources", ""]), process.env.CHEF_EVM])]]);
const sim = await c.simulateBlocks({ blocks: [{ calls: [{ from: OWNER, to: resolver, data }] }] });
console.log(JSON.stringify({ to: resolver, data, simulated: sim[0].calls[0].status, gas: String(sim[0].calls[0].gasUsed) }));
