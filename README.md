# BotBuffet

Charge AI agents per new item from your API.

Live at https://prompt20.com/tools/botbuffet/ (Hedera testnet). Receipts: [HCS topic 0.0.11749953](https://hashscan.io/testnet/topic/0.0.11749953).

## Problem

**For API owners.** A curated events board or news wire gets polled by AI agents all day and earns nothing from them. API keys and monthly plans do not fit a bot that visits once, and card fees of about 30 cents rule out a $0.001 sale.

**For agents.** The x402 gateways we found charge per call, so an agent pays the same for zero new items as for fifty, then spends tokens rereading what it already has.

## Solution

BotBuffet sits in front of any JSON API. The owner pastes the URL, picks a price per item and gives a Hedera account to be paid. Agents check for free how many items are new since their last visit and the exact price, then pay in USDC on Hedera through x402 for those items only. An empty check costs $0. Every sale writes a receipt to a Hedera Consensus Service topic with the payment and a SHA-256 of what was delivered.

## Proof (Hedera testnet, Dec 6 2026)

- A buyer agent bought 190 crypto news stories for $0.039 and 66 AI events for $0.034. On its next check nothing was new and it paid $0; buying both full lists again would have cost another $0.073.
- On the Hacker News feed the agent paid $0.021 for the first 20 stories, then $0.003 for the 2 stories posted in the next two and a half minutes, then $0 when nothing was new ([receipt 17](https://hashscan.io/testnet/topic/0.0.11749953) carries the cursor it bought from).
- The Chef, an agent with its own wallet, bought new events from three feeds and sold the merged roundup of 169 upcoming events for $0.171.
- With a cap of $0.05 per call, the buyer agent peeked at the Malaysia events feed, saw a $0.251 quote for 500 new items, skipped it, and no money moved.
- A second wallet ran the "Buy a plate yourself" steps from a fresh clone, starting from `botbuffet.eth`: the feed's ENS name named the Chef as payee, the 402 agreed, and it paid $0.171 for the roundup (`demo/run/9-second-wallet.log`).

**Who has paid so far.** Every payment above came from our own test wallets (buyers `0.0.11749949` and `0.0.11758774`, plus the Chef). No outside customer has bought yet. The Chef's books on the page are real but count only these sales: it spent $0.525, partly because redeploys wiped its stock before the data volume was mounted and it bought the same events again, and it earned $0.513 from three roundup sales to our two test wallets.

## Why now

x402 gives agents a standard way to pay inside an HTTP request, and USDC on Hedera settles sales worth a fraction of a cent. Agents already poll feeds on a schedule; per-item pricing is what makes that polling worth selling to.

## How it works

| Step | Endpoint | Cost |
| --- | --- | --- |
| Find the gateway | `GET /catalog` lists every feed, its prices and endpoints | free |
| Look over the buffet | `GET /api/:feed/peek?since=<cursor>` returns `newItems`, `price`, `cursor` | free |
| Take a plate | `GET /api/:feed?since=<cursor>&fields=a,b&q=text` answers 402, the agent pays, the gateway serves | base + per item |
| Keep the bill | HCS message per sale: payment tx, payer, feed, item count, cursor, SHA-256 of the body | public |

- **Any API.** `POST /feeds` with a URL, prices and a Hedera account to be paid. The gateway finds the list of items in the response by itself, or takes a path such as `data.items`.
- **Paging that never skips.** A page holds 500 items by default and up to 1,000 with `limit`. When a page is capped, the cursor carries the last item's change time and a hash of its id, so the next call starts right after it even when hundreds of items share one timestamp. A malformed cursor gets a 400 before any price is quoted.
- **Changes count.** The gateway hashes every item. A new id is `new`; a known id with a new hash is `updated` (an event that moved its date, a story that changed its headline). `?since=` returns both.
- **Smaller plates.** `?fields=` and `?q=` trim the response before the price is quoted, so the agent pays for and reads only what it needs.
- **Pay only on success.** If the upstream API fails, the handler answers an error and the payment never settles.
- **Verifiable delivery.** The response carries `x-content-sha256`; the same hash is on the HCS topic, so a buyer can prove what it received.
- **Spend caps on the buyer side.** The sample agent peeks first, skips empty polls, and refuses any plate above its per-call cap or total budget.

## Showcase feeds

Curated datasets from sites we run, metered through the same `/feeds` path any API owner uses:

| Feed | Source | Items |
| --- | --- | --- |
| `ai-events` | events.prompt20.com | flagship AI events, vetted by organizer |
| `security-events` | events.pwnsy.com | Black Hat, DEF CON, the big-four academic venues |
| `robotics-events` | events.robo2u.com | major robotics expos and conferences |
| `malaysia-events` | events.malaysia4u.com | 1,000+ events across Malaysia |
| `crypto-wire` | news.web3wagmi.com | vetted English and Chinese crypto news, grouped across outlets |
| `events-roundup` | the Chef agent | upcoming AI, security and robotics events merged from the three feeds above |

Two more feeds were added through the page during the demo: Hacker News stories (`hn-search-by-date`) and Node.js releases (`github-releases`).

## Buy a plate yourself

The live gateway takes real testnet payments from anyone. To buy the Chef's roundup with your own testnet wallet (about five minutes, all free testnet money):

```sh
git clone https://github.com/edwardtay/botbuffet && cd botbuffet && npm install
node scripts/genkeys.mjs BUYER > .env   # a fresh testnet key, stays on your machine
```

1. Send testnet HBAR to the `BUYER_EVM` address at portal.hedera.com/faucet. This creates your account.
2. Run `node scripts/associate.mjs`. It prints your account id (0.0.x) and links it to testnet USDC.
3. Get testnet USDC for that account id at faucet.circle.com (network: Hedera testnet).
4. Buy the roundup:

```sh
MAX_PER_CALL=0.25 node scripts/agent.mjs https://prompt20.com/tools/botbuffet events-roundup 1
```

The agent prints the price it paid and the HashScan transaction. Your purchase then shows on the Chef's earnings at prompt20.com/tools/botbuffet and as a receipt on HCS topic 0.0.11749953.

## Run it

```sh
npm install
node scripts/genkeys.mjs > .env        # or set SELLER_KEY/SELLER_EVM and BUYER_KEY/BUYER_EVM
# fund both EVM addresses at portal.hedera.com/faucet, then USDC for the buyer at faucet.circle.com
node scripts/associate.mjs             # link both accounts to testnet USDC (0.0.429274)
npm start                              # gateway on :4020, creates the HCS receipts topic on first run
node scripts/agent.mjs http://localhost:4020 crypto-wire,ai-events 3 20
```

## Names on ENS: who to find, who to pay

BotBuffet lives on ENS (ENSv2, Sepolia) as `botbuffet.eth`, and every feed is a subname of it.

| Name | Records | Written by |
|---|---|---|
| `botbuffet.eth` | `url`, `x402.catalog`, `x402.network` (`hedera:testnet`), `x402.receipts` (`0.0.11749953`) | the owner |
| `<feed>.botbuffet.eth` | HBAR address (coin type 3030): the account that must be paid; `url`, `description`, `x402.price` | the gateway key, when a feed is registered |
| `chef.botbuffet.eth` | HBAR address of the Chef's wallet; `agent.sources`: the three feed names it buys | the gateway key; `agent.sources` by the Chef's own key |

An agent needs only the name:

```sh
node scripts/agent.mjs botbuffet.eth hn-search-by-date,crypto-wire
```

1. It resolves `botbuffet.eth` and checks the records against the gateway's own catalog. If the payment network or the receipts topic differ, it pays nothing.
2. For each feed it resolves `<feed>.botbuffet.eth` and reads who must be paid.
3. It pays only if the x402 402 asks to pay that same account. Neither a spoofed URL nor the gateway itself can redirect a seller's money.

The Chef buys its inputs the same way, and it publishes its own sources on `chef.botbuffet.eth`. The owner granted it a PermissionedResolver role for that one text key: when it tried to set `url`, the resolver reverted.

Live runs on testnet:
- `demo/run/7-ens-payee.log`: each feed name named the payee and the 402 agreed, so it bought 16 new Hacker News stories for $0.017 and 190 crypto stories for $0.039.
- `demo/run/8-ens-refused.log`: we pointed `github-releases.botbuffet.eth` at another account for one run. The 402 still asked to pay the seller, so the agent refused, paid $0, and we restored the record.
- `demo/run/5-ens.log` and `6-ens-check.log`: earlier runs resolving the gateway from the name.

Code: `src/ens.js` (resolution, HBAR address encoding, record writes), `scripts/agent.mjs` (the payee check), `src/chef.js` (the Chef's check and its own record), `src/server.js` (`ensPublish`), `scripts/ens-grant.mjs` (the owner's one role-grant transaction, simulated before signing).

## Stack

Node and Express, `@x402/express` and `@x402/hedera` 2.33 with the x402.org facilitator on `hedera:testnet`, `@hiero-ledger/sdk` for the HCS topic, viem for ENS (ENSv2 on Sepolia: resolution, HBAR address records, record writes). Hedera testnet USDC is token `0.0.429274`.

## Built during ETHGlobal Agentic Markets

Everything in this repository was written during the event. The showcase datasets (the events boards and the news wire) existed before; BotBuffet only reads their public JSON APIs.
