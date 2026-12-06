# BotBuffet demo video (target 3:00, hard limits 2:00 to 4:00)

Record at 1920x1080 (720p minimum), voiceover only, no music. Browser zoom 110% so the code and numbers read on a phone.
Read at a normal pace: the narration below is about 430 words, close to 3 minutes.

## 0:00 to 0:20 The problem

**Screen:** a terminal polling an API in a loop, the same JSON scrolling past.

**Say:** "AI agents poll APIs all day. Most of what they get back they have already seen. If an API owner charges per call, the agent pays the same for zero new items as for fifty. Most API owners charge nothing at all, so the work of serving agents earns them nothing."

## 0:20 to 1:05 Paste any API

**Screen:** prompt20.com/tools/botbuffet. Click "Hacker News stories" (or paste the GitHub releases URL), press Let's cook.

**Say:** "BotBuffet turns any JSON API into one that agents pay for. I paste a URL and press Let's cook. It finds the list of items by itself and shows me what an agent would get. Thirty items: an agent pays one and a half cents the first time, then six tenths of a cent for every ten new ones. Nothing new costs nothing."

**Screen:** pick a price pill, type a Hedera account, press Serve it. Show the "Served" card with the peek and paid URLs.

**Say:** "I pick a price per item, give the Hedera account to be paid, and serve it. The API is now an x402 endpoint. Payment is in USDC on Hedera, and I never had to touch the original API."

## 1:05 to 1:50 An agent buys

**Screen:** terminal, `node scripts/agent.mjs https://prompt20.com/tools/botbuffet crypto-wire,ai-events 2 20`.

**Say:** "Here is a buyer agent. First it peeks for free: how many items are new since its last visit, and the exact price. Then it pays, through the standard x402 handshake, and gets only those items. A hundred and ninety stories for under four cents. Twenty seconds later it checks again. Nothing is new, so it pays nothing. Over the run it spent half of what flat per-call pricing would have cost, and it read no duplicates."

**Screen:** point at the spend cap line, then the "refused to pay" output from a run with `MAX_PER_CALL=0.0001`.

**Say:** "The agent has hard spending caps, checked against the payment terms the server actually asks for. If a price is over the cap, it refuses to sign."

## 1:50 to 2:30 The Chef, an agent that runs a business

**Screen:** scroll to The Chef panel: spent, earned, profit, sales. Click the wallet link to HashScan.

**Say:** "The Chef is an agent with its own wallet. Every half hour it peeks at three event feeds, buys only the new events, and cooks them into one roundup of upcoming AI, security and robotics events. Then it sells that roundup on the same buffet, at its own price. Its costs and its sales are real USDC payments on Hedera, and anyone can check them."

## 2:30 to 2:55 Every sale is on the record

**Screen:** the Receipts table, then HashScan topic 0.0.11749953 showing messages.

**Say:** "Every sale writes a receipt to a Hedera Consensus Service topic: the payment, the buyer, the feed, how many items, and a SHA-256 of exactly what was delivered. The gateway rebuilds its own records from that topic, so the public ledger is the source of truth. If the upstream API fails, the handler errors and the payment never settles."

## 2:55 to 3:10 Close

**Screen:** the On the buffet section with the five showcase feeds.

**Say:** "Our own sites are the first tenants: curated events boards and a crypto news wire. Any API owner can do the same in a minute. BotBuffet: agents pay per new item, and owners finally get paid for serving them."

## Before recording

- Fund check: buyer 0.0.11749949 has USDC; Chef 0.0.11749952 has USDC.
- Reset the buyer's cursors so the first run buys: `rm data/agent-state.json`.
- Have a second terminal ready with the over-cap run.
- If ENS is set up by then, swap the agent's URL for the ENS name and add one line: "The agent found the gateway from an ENS name's text records."
