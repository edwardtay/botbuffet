# BotBuffet

Turn any JSON API into a buffet for AI agents. They pay by the plate, and only for what is new.

BotBuffet sits in front of any JSON API. An agent looks over the buffet for free (how many items are new or changed since its last visit, and the exact price), pays in USDC on Hedera through x402 for those items alone, and every plate served leaves a public bill on a Hedera Consensus Service topic with a SHA-256 of exactly what was delivered.

Live at https://prompt20.com/tools/botbuffet/ (Hedera testnet).

## Why

Every x402 gateway we found charges per request. An agent that polls a feed every hour pays the same for zero new items as for fifty, then spends tokens reading duplicates. BotBuffet prices each call as a base fee plus a fee per new or changed item, so an empty poll is free and an hourly poll of a news wire costs a fraction of re-buying the whole feed.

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
