# hyperliquid-trading-examples

[![npm](https://img.shields.io/npm/v/hyperliquid-trading-examples.svg)](https://www.npmjs.com/package/hyperliquid-trading-examples)

A Node.js 20+ CLI for Hyperliquid native perpetuals.

## Referral and builder fee disclosure

Hyperliquid SDK 1.1.0: On the first trading action (including place or cancel) per client, the SDK attempts to set the SIEBLY referral once in the background, with either key. It does not check the existing referrer, wait or retry. Referral failure leaves trading unaffected. Listing alone does not trigger it. On orders it checks the owner’s maxBuilderFee for 0x72f1ad41b790228c4bc4c08eb1e007bf6e4448c2. If approval is below 0.1%, a main-wallet signer automatically attempts to approve 0.1% in the background. An API/agent wallet cannot grant approval. Orders include the 0.1% builder fee only after approval is confirmed. Orders can proceed without it while pending or unverifiable. Use an API/agent wallet key.

The SDK README describes a 4% referral fee discount for eligible accounts without a referrer. The referral is separate from builder approval. An approved builder allowance persists until changed or revoked. If the approval check fails, the SDK warns and proceeds. The order preflight shares a one-second wait budget per client. [SDK referral and builder documentation](https://github.com/sieblyio/hyperliquid-api#referral--builder-codes-4-fee-discount)

The Siebly SDK `@siebly/hyperliquid-api` is easy to work with because it handles request signing and provides TypeScript types for orders and market data. It also handles WebSocket reconnection and resubscription. This CLI uses REST polling. [SDK on npm](https://www.npmjs.com/package/@siebly/hyperliquid-api) · [SDK on GitHub](https://github.com/sieblyio/hyperliquid-api)

## Install from npm

Requires Node.js 20 or newer. Run it once without installing:

```sh
npx hyperliquid-trading-examples orderbook --once
npx hyperliquid-trading-examples funding --limit 5
```

Or install it globally:

```sh
npm install -g hyperliquid-trading-examples
hyperliquid-trading-examples --help
```

## Run from the repository (from GitHub)

```sh
git clone https://github.com/LostInSpacexoxo/crypto-examples.git
cd crypto-examples
npm ci --ignore-scripts --no-audit --no-fund
npm run build
node packages/hyperliquid/dist/cli.js --help
node packages/hyperliquid/dist/cli.js orderbook --once
node packages/hyperliquid/dist/cli.js trades --once
node packages/hyperliquid/dist/cli.js funding --limit 5
node packages/hyperliquid/dist/cli.js order place --side buy --price 60000 --size 0.00025
node packages/hyperliquid/dist/cli.js grid
```

## Commands

| Command | Behavior |
| --- | --- |
| `orderbook` | Shows the midpoint, spread and relative depth. Defaults to ten levels per side. Use `--levels` for up to 20 levels. |
| `trades` | Prints the latest trades in time order. Overlapping snapshots are deduplicated by trade ID. |
| `funding` | Shows the current funding rate and recent hourly settlements for the native perpetual, default `BTC`. Use `--limit` to select 1–100 settlements (default 5). |
| `order place` | Rounds down the requested `--price` and `--size` and previews a GTC limit order. Accepts `--side buy\|sell` and an optional `--client-id`. |
| `order list` | Previews the open-orders query. With `--live`, shows open orders for the selected symbol. |
| `order cancel` | Requires an exchange `--order-id` (positive integer). |
| `grid` | Buys below the midpoint and sells at or above it. A live run submits the plan once and waits for shutdown. |

Native perpetuals default to `--symbol BTC`. Coin names are case-sensitive. Order book and trades accept `--once`, `--interval` (milliseconds, default 1000), and `--duration` (seconds). Trades default to `--limit 10`.

## Trading controls

Order and grid preview by default. Private credentials are supplied to the SDK only with `--live`. Set `HYPERLIQUID_PRIVATE_KEY` to an API/agent key. Optionally set `HYPERLIQUID_WALLET_ADDRESS` to the **owner’s** public address (SDK `accountAddress`) and `HYPERLIQUID_VAULT_ADDRESS` to the vault or subaccount traded for (`vaultAddress`). Without an explicit owner the SDK resolves the signer via `userRole`. List uses the vault first, then the owner. Its keyless preview shows the zero address when neither is configured. Live list requires the key as a CLI safeguard and uses the unsigned `/info` endpoint.

Use `--testnet` to select the Hyperliquid testnet URL and signing network. Use `--base-url http://127.0.0.1:8080` for a loopback mock. Redirects are disabled.

Orders use a random 128-bit `cloid` (0x and 32 hexadecimal digits). Live metadata supplies the native asset index and `szDecimals`. Sizes use that lot precision. Fractional prices allow at most five significant figures and at most `6 − szDecimals` decimal places. Integer prices are allowed. The $10 minimum comes from the exchange rule and is checked after rounding. [Tick and lot rules](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/tick-and-lot-size) · [Minimum trade notional](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/error-responses)

Previews show each unsigned action and the exact alternative if the SDK confirms builder approval at signing time. The SDK supplies the nonce, signature and configured vault in its exchange envelope.

Grids default to four levels spanning 5% either side of the midpoint. Set `--order-size` in base units or `--quote-per-order` in quote units (default 15). Live grids require both `--lower` and `--upper`. Before the first placement, the complete rounded plan must fit `--max-notional` (default 100 across buys and sells) and `--max-orders` (default 10 orders per run).

SIGINT and SIGTERM stop further placements. The CLI waits for the in-flight response and cancels by the unique client IDs recorded before submission, including after a lost response. An order may fill before shutdown. If cleanup cannot confirm a cancellation or terminal status, the CLI reports the affected ID and exits nonzero. A crash or loss of connectivity can leave orders open.

## Verification

| Path | Result on 2026-12-22 |
| --- | --- |
| Production public API | Keyless book, trades and funding with five history rows passed. |
| Dry runs | Place and grid passed with production public data. List and cancel previews passed. |
| Testnet | Keyless testnet order book passed. |
| Live order and grid | Loopback mock only, using a randomly generated dummy private key. The server observed the disclosure before signed requests, including referral and main-wallet approval. Place, list, cancel, both shutdown signals, an in-flight fill and a dropped placement response were covered. An unrelated order survived. |

Run the package tests with `npm test -w hyperliquid-trading-examples`.

### Captured output

Each block shows the indicated command with credentials unset.

<details>
<summary><code>orderbook --once</code></summary>

```text
BTC  spread 1  mid 45389.5
side        price        amount  depth
ask      45402.0       7.48415  ####
ask      45401.0       0.40821  #
ask      45400.0       2.12176  #
ask      45399.0       1.07266  #
ask      45398.0       0.46637  #
ask      45397.0       0.16274  #
ask      45396.0       0.94216  #
ask      45395.0       0.27642  #
ask      45392.0       0.00025  #
ask      45390.0       0.00078  #
bid      45389.0       41.5386  ########################
bid      45388.0       1.02682  #
bid      45387.0       0.90914  #
bid      45386.0       3.11452  ##
bid      45385.0       3.73563  ##
bid      45384.0       2.86544  ##
bid      45383.0       1.98364  #
bid      45382.0       4.09001  ##
bid      45381.0       7.00407  ####
bid      45380.0        0.4434  #
```

</details>

<details>
<summary><code>trades --once</code></summary>

```text
BTC  time (UTC)                trade ID          side  price  amount
2026-12-22T15:26:12.029Z  527972154480513  buy  45378.0  0.00819
2026-12-22T15:26:13.010Z  605144725982978  buy  45378.0  0.00023
2026-12-22T15:26:15.011Z  86232150033694  buy  45378.0  0.00037
2026-12-22T15:26:15.011Z  297511976597892  buy  45378.0  0.00025
2026-12-22T15:26:15.011Z  472105122721919  buy  45383.0  0.0022
2026-12-22T15:26:15.011Z  581543258309053  buy  45385.0  0.00917
2026-12-22T15:26:15.011Z  930274576360113  buy  45378.0  0.00039
2026-12-22T15:26:15.011Z  976505749156697  buy  45378.0  0.0033
2026-12-22T15:26:17.026Z  199479525447803  sell  45385.0  0.00116
2026-12-22T15:26:19.616Z  330253483179556  buy  45390.0  0.00023
```

</details>

<details>
<summary><code>funding --limit 5</code></summary>

```text
BTC  current funding rate 0.0000125
Settlement (UTC)          funding rate
2026-12-22T15:00:00.007Z  0.0000098999
2026-12-22T14:00:00.052Z  0.0000124641
2026-12-22T13:00:00.005Z  0.0000125
2026-12-22T12:00:00.065Z  0.0000125
2026-12-22T11:00:00.006Z  0.0000125
```

</details>

<details>
<summary><code>order place --side buy --price 60000 --size 0.00025</code></summary>

```text
DRY RUN
Notional 15 USD
POST /exchange {"type":"order","orders":[{"a":0,"b":true,"p":"60000","s":"0.00025","r":false,"t":{"limit":{"tif":"Gtc"}},"c":"0xbbbb6fa0223886976313bb71f555e97b"}],"grouping":"na"}
With confirmed builder approval: {"type":"order","orders":[{"a":0,"b":true,"p":"60000","s":"0.00025","r":false,"t":{"limit":{"tif":"Gtc"}},"c":"0xbbbb6fa0223886976313bb71f555e97b"}],"grouping":"na","builder":{"b":"0x72f1ad41b790228c4bc4c08eb1e007bf6e4448c2","f":100}}
```

</details>

<details>
<summary><code>grid</code></summary>

```text
DRY RUN  BTC  mid 45382.5
side  price  amount  notional (USD)
buy  43113  0.00034  14.65842
buy  44626  0.00033  14.72658
sell  46138  0.00032  14.76416
sell  47651  0.00031  14.77181
Total notional 58.92097 USD  (cap 100)
POST /exchange {"type":"order","orders":[{"a":0,"b":true,"p":"43113","s":"0.00034","r":false,"t":{"limit":{"tif":"Gtc"}},"c":"0x1230ee9b3eb9b45ea56e1f02fa044c2a"}],"grouping":"na"}
With confirmed builder approval: {"type":"order","orders":[{"a":0,"b":true,"p":"43113","s":"0.00034","r":false,"t":{"limit":{"tif":"Gtc"}},"c":"0x1230ee9b3eb9b45ea56e1f02fa044c2a"}],"grouping":"na","builder":{"b":"0x72f1ad41b790228c4bc4c08eb1e007bf6e4448c2","f":100}}
POST /exchange {"type":"order","orders":[{"a":0,"b":true,"p":"44626","s":"0.00033","r":false,"t":{"limit":{"tif":"Gtc"}},"c":"0x91c98a264e847f3dd0f9853e3ebc25bc"}],"grouping":"na"}
With confirmed builder approval: {"type":"order","orders":[{"a":0,"b":true,"p":"44626","s":"0.00033","r":false,"t":{"limit":{"tif":"Gtc"}},"c":"0x91c98a264e847f3dd0f9853e3ebc25bc"}],"grouping":"na","builder":{"b":"0x72f1ad41b790228c4bc4c08eb1e007bf6e4448c2","f":100}}
POST /exchange {"type":"order","orders":[{"a":0,"b":false,"p":"46138","s":"0.00032","r":false,"t":{"limit":{"tif":"Gtc"}},"c":"0x90c0aba5ebf52025048872b8f83423df"}],"grouping":"na"}
With confirmed builder approval: {"type":"order","orders":[{"a":0,"b":false,"p":"46138","s":"0.00032","r":false,"t":{"limit":{"tif":"Gtc"}},"c":"0x90c0aba5ebf52025048872b8f83423df"}],"grouping":"na","builder":{"b":"0x72f1ad41b790228c4bc4c08eb1e007bf6e4448c2","f":100}}
POST /exchange {"type":"order","orders":[{"a":0,"b":false,"p":"47651","s":"0.00031","r":false,"t":{"limit":{"tif":"Gtc"}},"c":"0xa1fdf2425687f0304c3a043571a4ed50"}],"grouping":"na"}
With confirmed builder approval: {"type":"order","orders":[{"a":0,"b":false,"p":"47651","s":"0.00031","r":false,"t":{"limit":{"tif":"Gtc"}},"c":"0xa1fdf2425687f0304c3a043571a4ed50"}],"grouping":"na","builder":{"b":"0x72f1ad41b790228c4bc4c08eb1e007bf6e4448c2","f":100}}
```

</details>

<details>
<summary><code>order list</code></summary>

```text
DRY RUN
Preview uses the zero address. Set HYPERLIQUID_WALLET_ADDRESS to preview a specific account.
POST /info {"type":"openOrders","user":"0x0000000000000000000000000000000000000000"}
```

</details>

<details>
<summary><code>order cancel --order-id 701</code></summary>

```text
DRY RUN
POST /exchange {"type":"cancel","cancels":[{"a":0,"o":701}]}
```

</details>

<details>
<summary><code>orderbook --once --testnet --levels 1</code></summary>

```text
BTC  spread 52  mid 45107
side        price        amount  depth
ask      45133.0       0.00443  #############
bid      45081.0       0.00837  ########################
```

</details>

### SDK behavior and reproductions

The first `getOrderBook({ coin: "BTC" })` on a fresh client also requests `allPerpMetas`, `spotMeta` and `perpDexs` to resolve the symbol. Run `node packages/hyperliquid/dist/cli.js orderbook --once` to exercise this path without keys. To reproduce the referral and approval branches with dummy keys and local HTTP, run `npm test -w hyperliquid-trading-examples`.

## Install the built archive

From this package directory, run `npm pack`. Install the resulting `.tgz` in an empty npm project with `npm install --ignore-scripts /path/to/hyperliquid-trading-examples-0.1.0.tgz`, then run `npx hyperliquid-trading-examples --help` or `npx hyperliquid-trading-examples orderbook --once`.

[MIT license](LICENSE)
