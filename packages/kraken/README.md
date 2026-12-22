# kraken-trading-examples

[![npm](https://img.shields.io/npm/v/kraken-trading-examples.svg)](https://www.npmjs.com/package/kraken-trading-examples)

A Node.js 20+ CLI for Kraken spot market data, limit orders and grids, with perpetual funding from Kraken Futures.

The Siebly SDK `@siebly/kraken-api` is easy to work with because it handles request signing and provides TypeScript types for orders and market data. It also handles WebSocket reconnection and resubscription. This CLI uses REST polling. [SDK on npm](https://www.npmjs.com/package/@siebly/kraken-api) · [SDK on GitHub](https://github.com/sieblyio/kraken-api)

## Install from npm

Requires Node.js 20 or newer. Run it once without installing:

```sh
npx kraken-trading-examples orderbook --once
npx kraken-trading-examples funding --limit 5
```

Or install it globally:

```sh
npm install -g kraken-trading-examples
kraken-trading-examples --help
```

## Run from the repository (from GitHub)

```sh
git clone https://github.com/LostInSpacexoxo/crypto-examples.git
cd crypto-examples
npm ci --ignore-scripts --no-audit --no-fund
npm run build
node packages/kraken/dist/cli.js --help
node packages/kraken/dist/cli.js orderbook --once
node packages/kraken/dist/cli.js trades --once
node packages/kraken/dist/cli.js funding --limit 5
node packages/kraken/dist/cli.js order place --side buy --price 60000 --size 0.00025
node packages/kraken/dist/cli.js grid
```

## Commands

| Command | Behavior |
| --- | --- |
| `orderbook` | Shows the midpoint, spread and relative depth. Defaults to ten levels per side. Use `--levels` for up to 100 levels. |
| `trades` | Prints the latest trades in time order. Later polls use Kraken’s last-trade cursor. |
| `funding` | Uses `DerivativesClient` for the current absolute rate and recent absolute and relative rates, default `PF_XBTUSD`. Use `--limit` to select 1–100 settlements (default 5). |
| `order place` | Rounds down the requested `--price` and `--size` and previews a GTC limit order. Accepts `--side buy\|sell` and an optional `--client-id`. |
| `order list` | Previews the open-orders query. With `--live`, shows the returned page of spot open orders for the selected symbol. |
| `order cancel` | Requires an exchange `--order-id` (Kraken txid). |
| `grid` | Buys below the midpoint and sells at or above it. A live run submits the plan once and waits for shutdown. |

Spot commands use `SpotClient` and default to `--symbol XBT/USD`. `BTC/USD` is accepted as an alias. Order book and trades accept `--once`, `--interval` (milliseconds, default 1000), and `--duration` (seconds). Trades default to `--limit 10`.

## Trading controls

Order and grid preview by default. Private credentials are supplied to the SDK only with `--live`. Set `KRAKEN_API_KEY` and `KRAKEN_API_SECRET` (base64 secret). They map to `SpotClient({ apiKey, apiSecret })`. Futures funding always uses a public client.

The installed SDK rejects `testnet: true`. Spot has no public testnet and Kraken retired its public Futures demo. The CLI rejects `--testnet` for both clients before sending a request. [Kraken testing environment](https://support.kraken.com/articles/360024809011-api-testing-environment-derivatives) Use `--base-url http://127.0.0.1:8080` for a loopback mock. Redirects are disabled.

Live asset-pair metadata supplies the price tick, volume precision, lot multiplier, minimum size and minimum cost. The CLI rejects orders below either minimum after rounding. Each order gets a random UUID as its `cl_ord_id`. An explicit ID may be a dashed or compact UUID, or 1–18 ASCII letters, digits, underscores or hyphens. The private payload preview includes the SDK’s fixed broker field. The signer adds the nonce and authentication headers at submission. [Kraken Add Order](https://docs.kraken.com/api-reference/trading/add-order)

Grids default to four levels spanning 5% either side of the midpoint. Set `--order-size` in base units or `--quote-per-order` in quote units (default 15). Live grids require both `--lower` and `--upper`. Before the first placement, the complete rounded plan must fit `--max-notional` (default 100 across buys and sells) and `--max-orders` (default 10 orders per run).

SIGINT and SIGTERM stop further placements. The CLI waits for the in-flight response and cancels by the unique client IDs recorded before submission, including after a lost response. An order may fill before shutdown. If cleanup cannot confirm a cancellation or terminal status, the CLI reports the affected ID and exits nonzero. A crash or loss of connectivity can leave orders open.

## Verification

| Path | Result on 2026-12-22 |
| --- | --- |
| Production public API | Keyless book, trades and funding with five history rows passed. |
| Dry runs | Place and grid passed with production public data. List and cancel previews passed. |
| Testnet | Retired Futures demo. Verified that `funding --testnet` exits with status 1. |
| Live order and grid | Loopback mock only, using dummy API credentials. The server verified nonce-based signatures with SDK tracing requested in the child environment. Place, list, cancel, both shutdown signals, an in-flight fill and a dropped placement response were covered. An unrelated order survived. |

Run the package tests with `npm test -w kraken-trading-examples`.

### Captured output

Each block shows the indicated command with credentials unset.

<details>
<summary><code>orderbook --once</code></summary>

```text
XBTUSD  spread 0.1  mid 45361.95
side        price        amount  depth
ask  45368.20000         0.677  ########################
ask  45368.10000         0.251  #########
ask  45367.30000         0.001  #
ask  45365.50000         0.213  ########
ask  45365.00000         0.028  #
ask  45364.20000         0.516  ##################
ask  45364.10000         0.338  ############
ask  45363.00000         0.516  ##################
ask  45362.80000         0.001  #
ask  45362.00000         0.321  ###########
bid  45361.90000         0.001  #
bid  45361.00000         0.365  #############
bid  45360.60000         0.001  #
bid  45360.30000         0.182  ######
bid  45360.20000         0.610  ######################
bid  45359.50000         0.026  #
bid  45358.10000         0.154  #####
bid  45358.00000         0.513  ##################
bid  45356.40000         0.001  #
bid  45356.10000         0.001  #
```

</details>

<details>
<summary><code>trades --once</code></summary>

```text
XBTUSD  time (UTC)                trade ID          side  price  amount
2026-12-22T15:26:13.693Z  122941047  sell  45345.70000  0.00133333
2026-12-22T15:26:14.256Z  122941048  buy  45345.50000  0.00052500
2026-12-22T15:26:14.539Z  122941049  buy  45349.70000  0.00021611
2026-12-22T15:26:14.762Z  122941050  sell  45353.70000  0.00052400
2026-12-22T15:26:15.107Z  122941051  sell  45353.70000  0.00000097
2026-12-22T15:26:15.107Z  122941052  sell  45353.70000  0.00274103
2026-12-22T15:26:15.453Z  122941053  buy  45353.80000  0.00052500
2026-12-22T15:26:16.183Z  122941054  buy  45354.50000  0.00006438
2026-12-22T15:26:16.363Z  122941055  buy  45354.50000  0.00052500
2026-12-22T15:26:18.455Z  122941056  buy  45361.00000  0.00052500
```

</details>

<details>
<summary><code>funding --limit 5</code></summary>

```text
PF_XBTUSD  current absolute funding rate 0.5049518693024848
Settlement (UTC)          absolute rate  relative rate
2026-12-22T15:00:00.000Z  0.5049518693024848  0.000011113683333333
2026-12-22T14:00:00.000Z  0.6154844710259016  0.000013645695833333
2026-12-22T13:00:00.000Z  0.7734090970816516  0.000017122958333333
2026-12-22T12:00:00.000Z  0.9171234147058485  0.000020280716666667
2026-12-22T11:00:00.000Z  0.9850986918368598  0.000021626645833333
```

</details>

<details>
<summary><code>order place --side buy --price 60000 --size 0.00025</code></summary>

```text
DRY RUN
Notional 15 USD
POST /0/private/AddOrder {"pair":"XBTUSD","ordertype":"limit","type":"buy","volume":"0.00025","price":"60000","timeinforce":"GTC","cl_ord_id":"1e5a399f-8d2e-4771-b1ed-b204e974bc76","broker":"AA56 N84G TOOP ELJQ"}
```

</details>

<details>
<summary><code>grid</code></summary>

```text
DRY RUN  XBTUSD  mid 45361.95
side  price  amount  notional (USD)
buy  43093.8  0.00034807  14.999658966
buy  44605.9  0.00033627  14.999625993
sell  46117.9  0.00032525  14.999846975
sell  47630  0.00031492  14.9996396
Total notional 59.998771534 USD  (cap 100)
POST /0/private/AddOrder {"pair":"XBTUSD","ordertype":"limit","type":"buy","volume":"0.00034807","price":"43093.8","timeinforce":"GTC","cl_ord_id":"4d93c725-bc57-43d3-9f89-268ca1069098","broker":"AA56 N84G TOOP ELJQ"}
POST /0/private/AddOrder {"pair":"XBTUSD","ordertype":"limit","type":"buy","volume":"0.00033627","price":"44605.9","timeinforce":"GTC","cl_ord_id":"246213a9-da37-40b8-b73a-a686f4dfe579","broker":"AA56 N84G TOOP ELJQ"}
POST /0/private/AddOrder {"pair":"XBTUSD","ordertype":"limit","type":"sell","volume":"0.00032525","price":"46117.9","timeinforce":"GTC","cl_ord_id":"f26c8085-e354-44ca-9ddd-85961e4a78ca","broker":"AA56 N84G TOOP ELJQ"}
POST /0/private/AddOrder {"pair":"XBTUSD","ordertype":"limit","type":"sell","volume":"0.00031492","price":"47630","timeinforce":"GTC","cl_ord_id":"d9834cae-be96-4f86-a700-d76859c70445","broker":"AA56 N84G TOOP ELJQ"}
```

</details>

<details>
<summary><code>order list</code></summary>

```text
DRY RUN
POST /0/private/OpenOrders {"broker":"AA56 N84G TOOP ELJQ"}
```

</details>

<details>
<summary><code>order cancel --order-id OABCDE-FGHIJ-000001</code></summary>

```text
DRY RUN
POST /0/private/CancelOrder {"txid":"OABCDE-FGHIJ-000001","broker":"AA56 N84G TOOP ELJQ"}
```

</details>

<details>
<summary><code>funding --testnet</code></summary>

```text
Kraken Spot has no testnet and the public Futures demo is retired. Use --base-url with a local mock.
```

</details>

### SDK behavior and reproductions

Constructing `new DerivativesClient({ testnet: true })` with SDK 1.3.0 throws. The SDK reads `KRAKENTRACE` at import time and tracing can print signed request options. The CLI clears it before importing the SDK. With a dummy-key Spot client pointed at the local mock, `getOpenOrders()` sends a JSON body containing `nonce` and `broker: "AA56 N84G TOOP ELJQ"`. Run `npm test -w kraken-trading-examples` to exercise this behavior and check both output streams.

## Install the built archive

From this package directory, run `npm pack`. Install the resulting `.tgz` in an empty npm project with `npm install --ignore-scripts /path/to/kraken-trading-examples-0.1.0.tgz`, then run `npx kraken-trading-examples --help` or `npx kraken-trading-examples orderbook --once`.

[MIT license](LICENSE)
