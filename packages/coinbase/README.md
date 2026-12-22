# coinbase-trading-examples

[![npm](https://img.shields.io/npm/v/coinbase-trading-examples.svg)](https://www.npmjs.com/package/coinbase-trading-examples)

A Node.js 20+ CLI for Coinbase spot order books, trades, perpetual funding, limit orders and one-shot grids. The Siebly SDK `coinbase-api` is easy to work with because it handles CDP request signing and supplies TypeScript types for the market and order endpoints. It is the only direct runtime dependency. [SDK on npm](https://www.npmjs.com/package/coinbase-api) · [SDK on GitHub](https://github.com/sieblyio/coinbase-api)

## Install from npm

Requires Node.js 20 or newer. Run it once without installing:

```sh
npx coinbase-trading-examples orderbook --once
npx coinbase-trading-examples funding --limit 5
```

Or install it globally:

```sh
npm install -g coinbase-trading-examples
coinbase-trading-examples --help
```

## Run from the repository (from GitHub)

```sh
git clone https://github.com/LostInSpacexoxo/crypto-examples.git
cd crypto-examples
npm ci --ignore-scripts --no-audit --no-fund
npm run build
node packages/coinbase/dist/cli.js --help
node packages/coinbase/dist/cli.js orderbook --once
node packages/coinbase/dist/cli.js trades --once
node packages/coinbase/dist/cli.js funding --limit 5
node packages/coinbase/dist/cli.js order place --side buy --price 10000 --size 0.001
node packages/coinbase/dist/cli.js grid
```

To install the built package in an empty directory, run the following from the repository root.

```sh
cd packages/coinbase
npm pack
tar -tzf coinbase-trading-examples-0.1.0.tgz
tarball="$PWD/coinbase-trading-examples-0.1.0.tgz"
cd "$(mktemp -d)"
npm init -y
npm install --ignore-scripts --no-audit --no-fund "$tarball"
npx coinbase-trading-examples --help
npx coinbase-trading-examples orderbook --once
```

## Commands

| Command | Behavior |
| --- | --- |
| `orderbook` | Prints spread, midpoint and relative size bars. Defaults to ten levels on each side. |
| `trades` | Shows the latest `--limit` trades (default 10) oldest first and skips IDs already printed. The side is the maker side reported by Coinbase. |
| `funding` | Defaults to `--symbol BTC_USDC-PERPETUAL --limit 5`. Shows the current rate and up to 100 recent hourly funding observations from Advanced Trade Global Derivatives. |
| `order place` | Takes `--side buy\|sell`, `--price` in quote units and `--size` in base units. Prints the rounded notional and GTC limit-order body. |
| `order list` | Previews the query. In live mode, lists the first page of open orders for the symbol. |
| `order cancel` | Previews or sends a cancellation for one exchange `--order-id`. Coinbase identifies the order by its ID alone. |
| `grid` | Places buys below the midpoint and sells at or above it. A live run submits the plan once, then waits for shutdown. |

Spot commands default to `--symbol BTC-USD`. Market data uses REST polling. Use `--once` for one book or trade snapshot, `--interval` for the delay in milliseconds (default 1000), or `--duration` for a time limit in seconds. A busy market can move beyond the trade window between polls.

## Trading controls

Order and grid commands print the private requests they would send. To submit them, supply `--live` and `COINBASE_API_KEY` (CDP key name) and `COINBASE_API_SECRET` (private key). PEM text accepts real newlines or literal `\n` escapes. For a local HTTP mock, set `--base-url http://127.0.0.1:8080`. Use a trusted endpoint because it receives authenticated requests in live mode. HTTP is accepted only on loopback. Redirects are disabled.

`--sandbox` and `--testnet` select the Advanced Trade static sandbox for spot commands. Its accounts and orders use fixtures. A public book request returned HTTP 404 in testing, so use a local mock for commands that need market data and instrument rules together. The Global Derivatives client has no SDK sandbox. [Coinbase sandbox documentation](https://docs.cdp.coinbase.com/coinbase-app/advanced-trade-apis/sandbox)

Both placement commands round down to the instrument’s price tick and base lot using decimal arithmetic and reject a rounded size or notional below the instrument minimum. Each order gets a unique client ID. An optional `--client-id` must start with `cbnode` followed by 1–122 ASCII letters, digits, underscores or hyphens. This preserves the exact preview when the SDK submits the order.

A dry-run grid defaults to four levels spanning 5% either side of the current midpoint. Set `--order-size` for a fixed base amount or `--quote-per-order` for a quote budget (default 15). Live grids require explicit `--lower` and `--upper`. The entire plan must fit both `--max-notional` (default 100 quote units across buys and sells) and `--max-orders` (default 10 orders per run) before placement begins.

On SIGINT or SIGTERM, the grid waits for a pending placement and requests cancellation of its own orders. Cleanup uses the acknowledged exchange IDs. After a lost placement response it searches open-order pages for the exact generated client ID and product before requesting cancellation. An order can fill before cancellation. A crash or network failure can leave orders open. Check the printed IDs if cleanup reports a failure.

## Verification

| Path | Result on 2026-12-22 |
| --- | --- |
| Production public API | Passed keyless book and trade snapshots, bounded polling, current funding and five historical rates. |
| Dry-run orders and grid | Passed place and grid using production public rules and prices. List and cancel previews ran locally. |
| Authenticated order and grid commands | Passed against loopback HTTP only, with fake keys. Verified signed place, list and cancel, grid caps, SIGINT, SIGTERM during placement, recovery after a dropped response and preservation of an unrelated open order. Tests check both output streams for credentials and signed headers. |
| Standalone archive | Packed, checked archive contents, installed in an empty directory, ran help and fetched a production order book. |

Run `npm run typecheck`, `npm run lint` and `npm test` from the repository root. Automated trading tests use only loopback HTTP.

### Captured output

Each block contains the output of the indicated command with credentials unset.

<details>
<summary><code>orderbook --once</code></summary>

```text
BTC-USD  spread 0.01  mid 45419.965
side        price        amount  depth
ask     45422.08    0.60037177  ####################
ask     45422.07          0.07  ##
ask     45422.06    0.22015427  #######
ask     45422.04    0.00305765  #
ask     45421.79    0.00022506  #
ask     45421.68    0.00022506  #
ask     45421.14     0.5078959  #################
ask     45420.88    0.00022506  #
ask     45420.77    0.00022506  #
ask     45419.97    0.72260238  ########################
bid     45419.96    0.00022506  #
bid     45419.38    0.00022506  #
bid     45419.05    0.00022506  #
bid     45418.47    0.00022506  #
bid     45418.14    0.00022506  #
bid     45417.56    0.00022506  #
bid      45417.4     0.0264216  #
bid     45417.23    0.00022506  #
bid     45416.65    0.00022506  #
bid     45416.41        0.0002  #
```

</details>

<details>
<summary><code>trades --once</code></summary>

```text
BTC-USD  time (UTC)                trade ID          side  price  amount
2026-12-22T15:19:09.958Z  1197565117  BUY  45416.32  0.00022506
2026-12-22T15:19:09.958Z  1197565118  BUY  45415.74  0.00014183
2026-12-22T15:19:10.148Z  1197565119  SELL  45416.66  0.00025501
2026-12-22T15:19:10.171Z  1197565120  BUY  45416.65  0.00000004
2026-12-22T15:19:10.296Z  1197565121  BUY  45416.65  0.00022502
2026-12-22T15:19:10.296Z  1197565122  BUY  45416.44  0.00022506
2026-12-22T15:19:10.296Z  1197565123  BUY  45415.74  0.00008323
2026-12-22T15:19:10.296Z  1197565124  BUY  45415.41  0.00022506
2026-12-22T15:19:10.296Z  1197565125  BUY  45414.83  0.00022506
2026-12-22T15:19:10.296Z  1197565126  BUY  45414.5  0.00022506
```

</details>

<details>
<summary><code>funding --limit 5</code></summary>

```text
BTC_USDC-PERPETUAL  current funding rate 0
Observation (UTC)         1h funding rate
2026-12-22T15:00:00.000Z  3.44321018226328e-7
2026-12-22T14:00:00.000Z  0.0000039928343127002905
2026-12-22T13:00:00.000Z  0.00000513473249558083
2026-12-22T12:00:00.000Z  0.000006647454415383662
2026-12-22T11:00:00.000Z  0.000005492098626175728
```

</details>

<details>
<summary><code>order place --side buy --price 10000 --size 0.001</code></summary>

```text
DRY RUN
Notional 10 USD
POST /api/v3/brokerage/orders {"product_id":"BTC-USD","side":"BUY","client_order_id":"cbnodebd3d6757-fc1b-4250-be31-3a3b63d0e9f1","order_configuration":{"limit_limit_gtc":{"base_size":"0.001","limit_price":"10000","post_only":false}}}
```

</details>

<details>
<summary><code>grid</code></summary>

```text
DRY RUN  BTC-USD  mid 45407.555
side  price  amount  notional (USD)
buy  43137.17  0.00034772  14.9996567524
buy  44650.76  0.00033594  14.9999763144
sell  46164.34  0.00032492  14.9997173528
sell  47677.93  0.00031461  14.9999535573
Total notional 59.9993039769 USD  (cap 100)
POST /api/v3/brokerage/orders {"product_id":"BTC-USD","side":"BUY","client_order_id":"cbnode7ebeeb36-f419-43ff-894b-3b94d4208e6c","order_configuration":{"limit_limit_gtc":{"base_size":"0.00034772","limit_price":"43137.17","post_only":false}}}
POST /api/v3/brokerage/orders {"product_id":"BTC-USD","side":"BUY","client_order_id":"cbnodeace9912a-afff-43eb-bf3c-9c67f68c61b2","order_configuration":{"limit_limit_gtc":{"base_size":"0.00033594","limit_price":"44650.76","post_only":false}}}
POST /api/v3/brokerage/orders {"product_id":"BTC-USD","side":"SELL","client_order_id":"cbnodeac4dbf67-9c20-4cc8-9f28-9126c2d26028","order_configuration":{"limit_limit_gtc":{"base_size":"0.00032492","limit_price":"46164.34","post_only":false}}}
POST /api/v3/brokerage/orders {"product_id":"BTC-USD","side":"SELL","client_order_id":"cbnode390ad555-a178-46a2-a8a4-a72be081d947","order_configuration":{"limit_limit_gtc":{"base_size":"0.00031461","limit_price":"47677.93","post_only":false}}}
```

</details>

<details>
<summary><code>order list</code></summary>

```text
DRY RUN
GET /api/v3/brokerage/orders/historical/batch {"product_ids":["BTC-USD"],"order_status":["OPEN"]}
```

</details>

<details>
<summary><code>order cancel --order-id 701</code></summary>

```text
DRY RUN
POST /api/v3/brokerage/orders/batch_cancel {"order_ids":["701"]}
```

</details>

### SDK behavior

In `coinbase-api@1.5.0`, `submitOrder` prefixes a client ID that does not start with `cbnode`. The CLI generates or validates the prefix before preview. The SDK also builds the CDP JWT URI using `url.slice(8)`. With an HTTP mock at `127.0.0.1` this turns the signed hostname into `27.0.0.1`. To reproduce, call `getOrders()` with a generated P-256 key and a loopback HTTP `baseUrl`, then inspect only the decoded `uri` claim in the mock. The signed-order test verifies the signature, subject, expiry, method and path, and accepts this observed loopback host spelling. The production SDK URL uses HTTPS.

The SDK reads `CBTRACE` at import time. For a public-only reproduction, the following prints SDK request options. The CLI clears the switch before loading the SDK so tracing cannot print signed requests.

```sh
CBTRACE=1 node --input-type=module -e "import { CBAdvancedTradeClient } from 'coinbase-api'; await new CBAdvancedTradeClient().getPublicProductBook({ product_id: 'BTC-USD', limit: 1 });"
```

## License

[MIT](LICENSE) © 2026 LostInSpacexoxo
