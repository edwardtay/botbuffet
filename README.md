# BotBuffet

Charge AI agents per new item from your API.

Live at https://prompt20.com/tools/botbuffet/ (Hedera testnet). Receipts: [HCS topic 0.0.11749953](https://hashscan.io/testnet/topic/0.0.11749953).

## Problem

**For API owners.** A curated events board or news wire gets polled by AI agents all day and earns nothing from them. API keys and monthly plans do not fit a bot that visits once, and card fees of about 30 cents rule out a $0.001 sale.

**For agents.** The x402 gateways we found charge per call, so an agent pays the same for zero new items as for fifty, then spends tokens rereading what it already has.

## Solution

BotBuffet sits in front of any JSON API. The owner pastes the URL, picks a price per item and gives a Hedera account to be paid. Agents check for free how many items are new since their last visit and the exact price, then pay in USDC on Hedera through x402 for those items only. An empty check costs $0. Every sale writes a receipt to a Hedera Consensus Service topic with the payment and a SHA-256 of what was delivered.

## Proof (Hedera testnet, Dec 6 2026)

- A buyer agent bought 190 crypto news stories for $0.039 and 66 AI events for $0.034. On its next check nothing was new and it paid $0: half the cost of charging per call.
- The Chef, an agent with its own wallet, bought new events from three feeds and sold the merged roundup of 169 upcoming events for $0.171.
- With a cap of $0.0001 per call, the buyer agent refused a $0.251 payment request and no money moved.

## Why now

x402 gives agents a standard way to pay inside an HTTP request, and USDC on Hedera settles sales worth a fraction of a cent. Agents already poll feeds on a schedule; per-item pricing is what makes that polling worth selling to.

## How it works

| Step | Endpoint | Cost |
| --- | --- | --- |
| Find the gateway | ENS name text records (`url`, `x402.catalog`, `x402.network`, `x402.receipts`) or `/catalog` | free |
| Look over the buffet | `GET /api/:feed/peek?since=<cursor>` returns `newItems`, `price`, `cursor` | free |
| Take a plate | `GET /api/:feed?since=<cursor>&fields=a,b&q=text` answers 402, the agent pays, the gateway serves | base + per item |
| Keep the bill | HCS message per sale: payment tx, payer, feed, item count, cursor, SHA-256 of the body | public |

- **Any API.** `POST /feeds` with a URL, prices and a Hedera account to be paid. The gateway finds the list of items in the response by itself, or takes a path such as `data.items`.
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

## Run it

```sh
npm install
node scripts/genkeys.mjs > .env        # or set SELLER_KEY/SELLER_EVM and BUYER_KEY/BUYER_EVM
# fund both EVM addresses at portal.hedera.com/faucet, then USDC for the buyer at faucet.circle.com
node scripts/associate.mjs             # link both accounts to testnet USDC (0.0.429274)
npm start                              # gateway on :4020, creates the HCS receipts topic on first run
node scripts/agent.mjs http://localhost:4020 crypto-wire,ai-events 3 20
```

The agent also accepts an ENS name in place of the URL and resolves the gateway from its text records.

## Stack

Node and Express, `@x402/express` and `@x402/hedera` 2.33 with the x402.org facilitator on `hedera:testnet`, `@hiero-ledger/sdk` for the HCS topic, viem for ENS. Hedera testnet USDC is token `0.0.429274`.

## Built during ETHGlobal Agentic Markets

Everything in this repository was written during the event. The showcase datasets (the events boards and the news wire) existed before; BotBuffet only reads their public JSON APIs.
