# kucoin-trading-examples

[![npm](https://img.shields.io/npm/v/kucoin-trading-examples.svg)](https://www.npmjs.com/package/kucoin-trading-examples)

A Node.js 20+ CLI for KuCoin spot order books, trades, perpetual funding, limit orders and one-shot grids. The Siebly SDK `kucoin-api` is easy to work with because it handles signed requests using the key, secret and passphrase and supplies TypeScript types for the market and order endpoints. It is the only direct runtime dependency. [SDK on npm](https://www.npmjs.com/package/kucoin-api) · [SDK on GitHub](https://github.com/sieblyio/kucoin-api)

## Install from npm

Requires Node.js 20 or newer. Run it once without installing:

```sh
npx kucoin-trading-examples orderbook --once
npx kucoin-trading-examples funding --limit 5
```

Or install it globally:

```sh
npm install -g kucoin-trading-examples
kucoin-trading-examples --help
```

## Run from the repository (from GitHub)

```sh
git clone https://github.com/LostInSpacexoxo/crypto-examples.git
cd crypto-examples
npm ci --ignore-scripts --no-audit --no-fund
npm run build
node packages/kucoin/dist/cli.js --help
node packages/kucoin/dist/cli.js orderbook --once
node packages/kucoin/dist/cli.js trades --once
node packages/kucoin/dist/cli.js funding --limit 5
node packages/kucoin/dist/cli.js order place --side buy --price 10000 --size 0.001
node packages/kucoin/dist/cli.js grid
```

To install the built package in an empty directory, run the following from the repository root.

```sh
cd packages/kucoin
npm pack
tar -tzf kucoin-trading-examples-0.1.0.tgz
tarball="$PWD/kucoin-trading-examples-0.1.0.tgz"
cd "$(mktemp -d)"
npm init -y
npm install --ignore-scripts --no-audit --no-fund "$tarball"
npx kucoin-trading-examples --help
npx kucoin-trading-examples orderbook --once
```

## Commands

| Command | Behavior |
| --- | --- |
| `orderbook` | Prints spread, midpoint and relative size bars. Defaults to ten levels on each side. Accepts up to 100 levels. |
| `trades` | Shows the latest `--limit` trades (default 10) oldest first and skips IDs already printed. KuCoin returns a window of 100 trades. |
| `funding` | Defaults to `--symbol XBTUSDTM --limit 5`. Shows the current rate and up to 100 recent futures funding settlements. |
| `order place` | Takes `--side buy\|sell`, `--price` in quote units and `--size` in base units. Prints the rounded notional and GTC limit-order body. |
| `order list` | Previews the query. In live mode, lists the first page of open orders for the symbol. |
| `order cancel` | Previews or sends a cancellation for one exchange `--order-id`. |
| `grid` | Places buys below the midpoint and sells at or above it. A live run submits the plan once, then waits for shutdown. |

Spot commands default to `--symbol BTC-USDT`. Market data uses REST polling. Use `--once` for one book or trade snapshot, `--interval` for the delay in milliseconds (default 1000), or `--duration` for a time limit in seconds. A busy market can move beyond the trade window between polls.

## Trading controls

Order and grid commands print the private requests they would send. To submit them, supply `--live` and `KUCOIN_API_KEY`, `KUCOIN_API_SECRET` and `KUCOIN_API_PASSPHRASE`. For a local HTTP mock, set `--base-url http://127.0.0.1:8080`. Use a trusted endpoint because it receives authenticated requests in live mode. HTTP is accepted only on loopback. Redirects are disabled.

The SDK has no usable testnet URL. Both `--testnet` and `--sandbox` exit before any request. Use `--base-url` alone for a mock.

Both placement commands round down to the instrument’s price tick and base lot using decimal arithmetic and reject a rounded size or notional below the instrument minimum. Each order gets a unique client ID. An optional `--client-id` accepts 1–40 ASCII letters, digits, underscores or hyphens.

A dry-run grid defaults to four levels spanning 5% either side of the current midpoint. Set `--order-size` for a fixed base amount or `--quote-per-order` for a quote budget (default 15). Live grids require explicit `--lower` and `--upper`. The entire plan must fit both `--max-notional` (default 100 quote units across buys and sells) and `--max-orders` (default 10 orders per run) before placement begins.

On SIGINT or SIGTERM, the grid waits for a pending placement and requests cancellation of its own orders. Cleanup uses the client ID recorded before each POST, including when a placement acknowledgement is lost. [KuCoin synchronous cancellation](https://www.kucoin.com/docs-new/rest/spot-trading/orders/cancel-order-by-clientoid-sync) An order can fill before cancellation. A crash or network failure can leave orders open. Check the printed IDs if cleanup reports a failure.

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
BTC-USDT  spread 11.8  mid 45461.4
side        price        amount  depth
ask      45474.8    0.00363147  #
ask      45473.9      0.000535  #
ask      45473.2     0.0002224  #
ask      45472.7        0.5495  ########################
ask      45470.3         0.003  #
ask      45469.3    0.01257723  #
ask      45467.8    0.00020724  #
ask      45467.6    0.02710669  #
ask      45467.4    0.01655757  #
ask      45467.3         0.003  #
bid      45455.5    0.00049943  #
bid      45451.5      0.000535  #
bid        45450    0.00012307  #
bid      45449.1    0.00008443  #
bid      45448.4    0.00067945  #
bid      45444.6    0.00086563  #
bid      45444.1         0.002  #
bid      45441.1     0.0001093  #
bid      45440.5         0.002  #
bid      45439.7    0.00110103  #
```

</details>

<details>
<summary><code>trades --once</code></summary>

```text
BTC-USDT  time (UTC)                trade ID          side  price  amount
2026-12-22T15:19:09.409Z  25924166388957184  buy  45467.7  0.01698381
2026-12-22T15:19:09.423Z  25924166389874688  sell  45455.6  0.01335278
2026-12-22T15:19:09.429Z  25924166390792192  buy  45467.6  0.00773894
2026-12-22T15:19:09.429Z  25924166390923264  buy  45467.6  0.01950191
2026-12-22T15:19:09.777Z  25924166412681216  buy  45467.7  0.00763261
2026-12-22T15:19:09.777Z  25924166413336576  sell  45455.6  0.02595719
2026-12-22T15:19:09.785Z  25924166414647296  buy  45467.7  0.02320631
2026-12-22T15:19:09.787Z  25924166414778368  buy  45467.7  0.0192519
2026-12-22T15:19:09.883Z  25924166425526272  buy  45467.7  0.01196751
2026-12-22T15:19:09.950Z  25924166441910272  sell  45455.6  0.00571774
```

</details>

<details>
<summary><code>funding --limit 5</code></summary>

```text
XBTUSDTM  current funding rate 0.0001
Settlement (UTC)          funding rate
2026-12-22T08:00:00.000Z  0.000263
2026-12-22T00:00:00.000Z  0.00057
2026-12-21T16:00:00.000Z  0.000348
2026-12-21T08:00:00.000Z  0.000191
2026-12-21T00:00:00.000Z  0.00016
```

</details>

<details>
<summary><code>order place --side buy --price 10000 --size 0.001</code></summary>

```text
DRY RUN
Notional 10 USDT
POST /api/v1/hf/orders {"symbol":"BTC-USDT","type":"limit","side":"buy","price":"10000","size":"0.001","clientOid":"c608e6e3-4366-487f-9c7b-a51408902278","timeInForce":"GTC"}
```

</details>

<details>
<summary><code>grid</code></summary>

```text
DRY RUN  BTC-USDT  mid 45450.45
side  price  amount  notional (USDT)
buy  43177.9  0.00034739  14.999570681
buy  44692.9  0.00033562  14.999831098
sell  46207.9  0.00032461  14.999546419
sell  47722.9  0.00031431  14.999784699
Total notional 59.998732897 USDT  (cap 100)
POST /api/v1/hf/orders {"symbol":"BTC-USDT","type":"limit","side":"buy","price":"43177.9","size":"0.00034739","clientOid":"3967a526-30b9-49f2-a872-0c5724c8cc53","timeInForce":"GTC"}
POST /api/v1/hf/orders {"symbol":"BTC-USDT","type":"limit","side":"buy","price":"44692.9","size":"0.00033562","clientOid":"ab6d9db5-80dd-4dee-86d9-075553edcab6","timeInForce":"GTC"}
POST /api/v1/hf/orders {"symbol":"BTC-USDT","type":"limit","side":"sell","price":"46207.9","size":"0.00032461","clientOid":"19929f01-e92a-46d5-acea-5e844039ed86","timeInForce":"GTC"}
POST /api/v1/hf/orders {"symbol":"BTC-USDT","type":"limit","side":"sell","price":"47722.9","size":"0.00031431","clientOid":"770bd98c-ffe1-4495-b82c-95e85da29f47","timeInForce":"GTC"}
```

</details>

<details>
<summary><code>order list</code></summary>

```text
DRY RUN
GET /api/v1/hf/orders/active/page {"symbol":"BTC-USDT"}
```

</details>

<details>
<summary><code>order cancel --order-id 701</code></summary>

```text
DRY RUN
DELETE /api/v1/hf/orders/sync/701 {"orderId":"701","symbol":"BTC-USDT"}
```

</details>

### SDK behavior

In `kucoin-api@2.8.0`, the futures client implements both public funding methods using its private GET helper. A client constructed without credentials still sends these requests unsigned. Running `node packages/kucoin/dist/cli.js funding --limit 5` with no keys exercises both methods.

The SDK reads `KUCOINTRACE` at import time. For a public-only reproduction, the following prints SDK request options. The CLI clears the switch before loading the SDK so tracing cannot print signed requests.

```sh
KUCOINTRACE=1 node --input-type=module -e "import { SpotClient } from 'kucoin-api'; await new SpotClient().getTicker({ symbol: 'BTC-USDT' });"
```

## License

[MIT](LICENSE) © 2026 LostInSpacexoxo
