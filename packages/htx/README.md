# htx-trading-examples

[![npm](https://img.shields.io/npm/v/htx-trading-examples.svg)](https://www.npmjs.com/package/htx-trading-examples)

A Node.js 22.13+ CLI for HTX spot market data, limit orders and one-shot grids. Funding rates come from HTX USDT-margined linear swaps.

The Siebly `@siebly/htx-api` SDK is easy to work with because it signs requests, handles WebSocket reconnects and provides TypeScript types for orders and market data. This CLI uses REST polling. [SDK on npm](https://www.npmjs.com/package/@siebly/htx-api) · [SDK on GitHub](https://github.com/sieblyio/htx-api)

## Install from npm

Requires Node.js 22.13 or newer. Run it once without installing:

```sh
npx htx-trading-examples orderbook --once
npx htx-trading-examples funding --limit 5
```

Or install it globally:

```sh
npm install -g htx-trading-examples
htx-trading-examples --help
```

## Run from the repository (from GitHub)

```sh
git clone https://github.com/LostInSpacexoxo/crypto-examples.git
cd crypto-examples
npm ci --ignore-scripts --no-audit --no-fund
npm run build
node packages/htx/dist/cli.js --help
node packages/htx/dist/cli.js orderbook --once
node packages/htx/dist/cli.js trades --once
node packages/htx/dist/cli.js funding --limit 5
node packages/htx/dist/cli.js order place --side buy --price 60000 --size 0.00025
node packages/htx/dist/cli.js grid
```

## Commands

| Command | Behavior |
| --- | --- |
| `orderbook` | Shows the midpoint, spread and relative depth for `btcusdt`. Set `--levels` to display 1–100 levels per side (default 10). |
| `trades` | Prints the latest spot trades in time order, skipping trades already displayed in the previous snapshot. Set `--limit` to 1–1000 (default 10). |
| `funding` | Prints the current funding rate and recent settlements for `BTC-USDT`, newest first. Rates are fractions. Set `--limit` to 1–50 (default 5). |
| `order place` | Previews a rounded spot limit order. Requires `--side buy\|sell`, `--price` in quote units and `--size` in base units. Accepts `--client-id`. |
| `order list` | Previews the open-orders query. With `--live`, shows HTX’s default page for the specified account and symbol. |
| `order cancel` | Previews cancellation of one numeric exchange `--order-id`. With `--live`, reports the exchange acknowledgement. |
| `grid` | Plans buy orders below the spot midpoint and sell orders at or above it. A live run submits the plan once and waits for shutdown. |

Override any market with `--symbol`. Order books and trades support `--once`, `--interval` in milliseconds (default 1000), and `--duration` in seconds.

## Trading controls

Order and grid commands print the unsigned request path and parameters by default. Placement and grid previews use public market data. To preview exact account-specific payloads, set `HTX_ACCOUNT_ID` to your numeric spot account ID. With that variable unset, dry runs label and use example account `1`. The client IDs in the preview are the IDs used for submission in that invocation.

Authenticated requests require `--live`, `HTX_API_KEY` and `HTX_API_SECRET`. The keys map to `SpotClient({ apiKey, apiSecret })`. Live place, list and grid also require an explicit `HTX_ACCOUNT_ID`. HTX’s authenticated `getAccounts()` returns account IDs and types. Use the ID of your working spot account. Cancel takes the exchange order ID directly. SDK 1.2.0 has no testnet option. Use `--base-url http://127.0.0.1:8080` for a loopback mock. The CLI disables redirects.

The spot symbol settings supply price precision (`pp`), amount precision (`ap`) and minimum quote value (`minov`). The CLI rounds price and amount down before testing the minimums. The smallest amount is one lot or the stricter published `minoa` or `lominoa` when present. HTX marks these two legacy fields deprecated. A plan requires an online symbol with API trading enabled. [HTX spot market symbol settings](https://huobiapi.github.io/docs/spot/v1/en/#get-market-symbols-setting)

Each generated client ID combines the SDK channel prefix and a random UUID. For `--client-id`, use ASCII letters, digits, underscores or hyphens. The CLI adds `AA8568bd0c` if needed and enforces HTX’s 64-character limit on the complete ID. [HTX spot order placement](https://huobiapi.github.io/docs/spot/v1/en/#place-a-new-order)

Grids default to four levels from 5% below to 5% above the midpoint. Set `--order-size` in base units or `--quote-per-order` in quote units (default 15). Live grids require explicit `--lower` and `--upper` prices. Before any placement, the complete rounded plan must fit both `--max-notional` (default 100 quote units across both sides) and `--max-orders` (default 10 orders per run).

SIGINT and SIGTERM stop further placements and wait for an in-flight response. Cleanup cancels acknowledged orders by exchange ID. A lost placement response triggers cleanup by the client ID recorded before submission. The CLI checks each order for a terminal state, including fills, and reports any unconfirmed cleanup with its client ID and a nonzero exit status. Fills are final. A crash or prolonged outage can leave orders open.

## Verification

| Path | Result on 2026-12-22 |
| --- | --- |
| Public reads | Production `orderbook --once`, `trades --once` and `funding --limit 5` passed with credentials unset. |
| Dry runs | Place and grid passed with production public data. List and cancel printed local previews. |
| Authenticated order and grid | Loopback HTTP mock only, using dummy keys. Verified place, list, cancel, wire payloads, signatures, SIGINT, SIGTERM during placement, a dropped acknowledgement, a fill and a duplicate ID. Unrelated open orders survived grid cleanup. |
| Credentials in output | Checked stdout and stderr for dummy keys, signatures and signed query parameters, including an error response echoing the request URL and SDK tracing requested in the environment. |
| Testnet | `funding --testnet` exited with status 1 before making a request. |

Run `npm test -w htx-trading-examples` for the planner and local HTTP integration tests.

### Captured output

Each block contains the output of the indicated command with credentials and account ID unset.

<details>
<summary><code>orderbook --once</code></summary>

```text
btcusdt  spread 0.01  mid 45462.425
side        price        amount  depth
ask     45481.49      0.289605  #####
ask     45475.01      0.461806  #########
ask        45475      0.137849  ###
ask     45470.89      0.044013  #
ask     45470.88      0.038938  #
ask     45467.52       0.61632  ############
ask     45464.94       0.00033  #
ask     45462.47      0.038938  #
ask     45462.45      0.038938  #
ask     45462.43      0.040038  #
bid     45462.42      1.266233  ########################
bid     45457.67      0.038938  #
bid     45457.66       0.00033  #
bid     45447.71      0.038938  #
bid     45442.21      0.006756  #
bid      45440.6      0.000124  #
bid     45440.57      0.038938  #
bid     45440.53      0.038938  #
bid     45440.13      0.159698  ###
bid     45440.12      0.011716  #
```

</details>

<details>
<summary><code>trades --once</code></summary>

```text
btcusdt  time (UTC)                trade ID          side  price  amount
2026-12-22T15:35:48.554Z  103671675874  sell  45413.24  0.870819
2026-12-22T15:35:53.389Z  103671675875  buy  45443.44  0.00033
2026-12-22T15:35:53.390Z  103671675876  buy  45446.22  0.021964
2026-12-22T15:35:53.390Z  103671675877  buy  45446.22  0.318411
2026-12-22T15:36:00.315Z  103671675878  buy  45440.13  0.038938
2026-12-22T15:36:00.315Z  103671675879  buy  45440.54  0.038938
2026-12-22T15:36:00.315Z  103671675880  buy  45440.58  0.038938
2026-12-22T15:36:00.315Z  103671675881  buy  45440.58  0.80843
2026-12-22T15:36:00.345Z  103671675882  buy  45447.72  0.00033
2026-12-22T15:36:00.345Z  103671675883  buy  45447.72  0.007566
```

</details>

<details>
<summary><code>funding --limit 5</code></summary>

```text
BTC-USDT  current funding rate -0.000068886028929196
Settlement (UTC)          funding rate
2026-12-22T08:00:00.000Z  -0.000059946315298302
2026-12-22T00:00:00.000Z  -0.000110704568217261
2026-12-21T16:00:00.000Z  -0.000050323895018705
2026-12-21T08:00:00.000Z  -0.000092942817103122
2026-12-21T00:00:00.000Z  -0.000049932562066470
```

</details>

<details>
<summary><code>order place --side buy --price 60000 --size 0.00025</code></summary>

```text
DRY RUN
Preview uses example account 1. Set HTX_ACCOUNT_ID to preview your account.
Notional 15 USDT
POST /v1/order/orders/place {"account-id":"1","symbol":"btcusdt","type":"buy-limit","amount":"0.00025","price":"60000","source":"spot-api","client-order-id":"AA8568bd0c89a1efeb-9788-484a-a280-6457b736d398","channel_code":"AA8568bd0c"}
```

</details>

<details>
<summary><code>grid</code></summary>

```text
Preview uses example account 1. Set HTX_ACCOUNT_ID to preview your account.
DRY RUN  btcusdt  mid 45462.425
side  price  amount  notional (USDT)
buy  43189.3  0.000347  14.9866871
buy  44704.71  0.000335  14.97607785
sell  46220.13  0.000324  14.97532212
sell  47735.54  0.000314  14.98895956
Total notional 59.92704663 USDT  (cap 100)
POST /v1/order/orders/place {"account-id":"1","symbol":"btcusdt","type":"buy-limit","amount":"0.000347","price":"43189.3","source":"spot-api","client-order-id":"AA8568bd0c03563372-37e2-4969-a1ad-2d0b260c9ee5","channel_code":"AA8568bd0c"}
POST /v1/order/orders/place {"account-id":"1","symbol":"btcusdt","type":"buy-limit","amount":"0.000335","price":"44704.71","source":"spot-api","client-order-id":"AA8568bd0cbc43ea31-6bb0-427e-be55-46b0a5ee4d81","channel_code":"AA8568bd0c"}
POST /v1/order/orders/place {"account-id":"1","symbol":"btcusdt","type":"sell-limit","amount":"0.000324","price":"46220.13","source":"spot-api","client-order-id":"AA8568bd0cc739029b-01fa-40ac-b139-c3228690c3c3","channel_code":"AA8568bd0c"}
POST /v1/order/orders/place {"account-id":"1","symbol":"btcusdt","type":"sell-limit","amount":"0.000314","price":"47735.54","source":"spot-api","client-order-id":"AA8568bd0c7d84e96c-4b9f-43a4-ab21-4f116c8d0e5d","channel_code":"AA8568bd0c"}
```

</details>

<details>
<summary><code>order list</code></summary>

```text
DRY RUN
Preview uses example account 1. Set HTX_ACCOUNT_ID to preview your account.
GET /v1/order/openOrders?account-id=1&symbol=btcusdt
```

</details>

<details>
<summary><code>order cancel --order-id 12345</code></summary>

```text
DRY RUN
POST /v1/order/orders/12345/submitcancel {"symbol":"btcusdt","channel_code":"AA8568bd0c"}
```

</details>

<details>
<summary><code>funding --testnet</code></summary>

```text
The HTX SDK has no testnet option. Use --base-url with a local mock.
```

</details>

### SDK 1.2.0 behavior and reproductions

- Constructing a spot client with a plain HTTP loopback `baseUrl` and calling `getOpenOrders()` signs the host line as `http:`. The SDK’s host parser strips the HTTPS scheme only. The HTTP mock verifies the signature using that literal host. Run the package tests to reproduce with dummy credentials.
- `submitOrder({ ...params, 'client-order-id': 'example' })` warns with the order parameters because the ID lacks the SDK channel prefix. Submitting a prefixed ID avoids that warning. The SDK also adds `channel_code: "AA8568bd0c"` to nonempty private POST bodies. The place and cancel tests compare previews with the actual wire bodies.
- Setting `HTXTRACE=1` before importing the SDK enables request tracing that can include signed URLs. The CLI clears it before its dynamic SDK import. To exercise this guard, the mock tests set the variable before starting each CLI child.

## Install the built archive

From this package directory run `npm pack`. In an empty npm project, run `npm install --ignore-scripts /path/to/htx-trading-examples-0.1.0.tgz`, then `npx htx-trading-examples --help` or `npx htx-trading-examples orderbook --once`.

[MIT license](LICENSE)
