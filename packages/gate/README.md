# gate-trading-examples

[![npm](https://img.shields.io/npm/v/gate-trading-examples.svg)](https://www.npmjs.com/package/gate-trading-examples)

A Node.js 20+ CLI for Gate spot order books, public trades, USDT perpetual funding rates, spot limit orders and one-shot grids. Market data uses REST polling. The only direct runtime dependency is the Siebly Gate SDK. [SDK on npm](https://www.npmjs.com/package/gateio-api) · [SDK on GitHub](https://github.com/sieblyio/gateio-api)

Built on `gateio-api` because it is easy to work with: it handles Gate API v4 request signing, WebSocket reconnects, and TypeScript types for spot and futures endpoints out of the box.

## Install from npm

Requires Node.js 20 or newer. Run it once without installing:

```sh
npx gate-trading-examples orderbook --once
npx gate-trading-examples funding --limit 5
```

Or install it globally:

```sh
npm install -g gate-trading-examples
gate-trading-examples --help
```

## Run from the repository (from GitHub)

From the repository root, install the locked dependencies and compile the CLI.

```sh
git clone https://github.com/LostInSpacexoxo/crypto-examples.git
cd crypto-examples
npm ci --ignore-scripts --no-audit --no-fund
npm run build
node packages/gate/dist/cli.js orderbook --once
node packages/gate/dist/cli.js trades --once
node packages/gate/dist/cli.js funding --limit 5
node packages/gate/dist/cli.js order place --symbol BTC_USDT --side buy --price 10000 --size 0.001
node packages/gate/dist/cli.js grid --symbol BTC_USDT --levels 4 --quote-per-order 15
```

## Install the standalone package locally

With the workspace built, run the following in a shell from the repository root. The temporary directory keeps this install independent of the workspace.

```sh
cd packages/gate
npm pack
tar -tzf gate-trading-examples-0.1.0.tgz
tarball="$PWD/gate-trading-examples-0.1.0.tgz"
pack_dir=$(mktemp -d)
cd "$pack_dir"
npm init -y
npm install --ignore-scripts --no-audit --no-fund "$tarball"
npx gate-trading-examples --help
npx gate-trading-examples orderbook --once
```

## Commands

| Command | Behavior |
| --- | --- |
| `orderbook` | Shows ten bid and ask levels, relative size bars, spread and mid-price. Set `--levels` to change depth. |
| `trades` | Polls the latest `--limit` trades (default 10) and prints new IDs oldest first. Busy markets can exceed one polling window. |
| `funding` | Shows the current USDT perpetual funding rate and `--limit` recent settlements (default 5). Rates are decimal fractions. |
| `order place` | Takes `--side buy\|sell`, `--price` in quote units and `--size` in base units. Prints the rounded notional and exact limit-order body. |
| `order list` | Previews the query. With `--live`, fetches the exchange's default page of open spot orders for the symbol. |
| `order cancel` | Previews or sends a cancellation for one `--order-id`. Accepts the exchange ID or the Gate client ID. |
| `grid` | Plans evenly spaced limit orders across a price band, including both endpoints. Buys below the mid-price and sells at or above it. In live mode it submits the grid once and waits for shutdown. |

All commands default to `--symbol BTC_USDT`. For `orderbook` and `trades`, `--once` returns after one snapshot, `--interval` sets the delay between requests in milliseconds (default 1000), and `--duration` bounds polling in seconds.

`--testnet` selects Gate's testnet. `--base-url` overrides the endpoint, including when used with `--testnet`. Supply the full API base, such as `http://127.0.0.1:8080/api/v4`. A bare origin gets the `/api/v4` prefix. Use a trusted endpoint because authenticated requests carry the API key. [Gate API base URLs](https://www.gate.com/docs/developers/apiv4/en/)

### Grid sizing and order IDs

The dry-run default band is 5% either side of the live bid/ask midpoint. Live grids require explicit `--lower` and `--upper`. The defaults are four levels, 15 quote units per order, a total cap of 100 quote units and a cap of 10 orders per run. Set `--order-size` for a fixed base amount or `--quote-per-order` for a quote budget. Set `--max-notional` and `--max-orders` to change the caps.

Both placement commands fetch the pair rules and round price and amount down to Gate's precision using decimal arithmetic. The grid checks every rounded base amount, quote notional and the sum across both sides before the first submission. Each request gets a fresh client ID. For `order place --client-id`, use `t-` followed by 1–28 ASCII letters, digits, dots, underscores or hyphens. [Gate spot order fields](https://www.gate.com/docs/developers/apiv4/en/spot/)

### Credentials and risk

Dry-runs need no credentials. `order` and `grid` require both `--live` and the environment variables `GATE_API_KEY` and `GATE_API_SECRET` to send authenticated requests. Use keys for the selected environment. The CLI has no telemetry or install scripts.

Live orders can fill immediately. The grid's notional cap limits the planned order value. It does not bound trading losses or fees. On Ctrl+C or SIGTERM, the grid waits for any pending placement and cancels this run's tracked orders. Fills are final. A machine crash, force-kill or network outage can leave orders open. Use the printed order IDs to check their status on Gate.

## Verification

- **Gate production public API** — Exercised order book and trades in single-snapshot and bounded polling modes, current and historical funding, the rounded order preview, the quote-budget grid preview and the default grid band and size.
- **Gate public testnet** — Exercised `orderbook --once --testnet --levels 1`.
- **Local HTTP mock only** — Exercised signed `order place`, `order list`, `order cancel` and `grid --live` with fake credentials. Tests check the wire signature and payload, both output streams, refusal on missing keys or cap violations, SIGINT, SIGTERM during placement and a dropped placement response. The mock seeds an unrelated order and verifies it survives cleanup.
- **Standalone install** — Packed the CLI, inspected the archive, installed it in an empty directory and exercised help and a public order book snapshot.

Run `npm run typecheck`, `npm run lint` and `npm test` from the repository root. Tests compile the TypeScript test files for Node's built-in test runner and use only loopback HTTP.

### Captured output

Captured from the production public API on 2026-12-22, using the five repository commands above. Both trading previews used public data only.

<details>
<summary>Order book</summary>

```text
BTC_USDT  spread 0.1  mid 45492.15
side        price        amount  depth
ask      45498.8      0.005002  #
ask      45498.5        0.0002  #
ask      45498.3        0.0593  ################
ask      45497.2        0.0302  ########
ask      45496.7         0.001  #
ask      45495.9      0.004025  #
ask      45495.8      0.021304  ######
ask      45494.6        0.0002  #
ask      45493.3        0.0002  #
ask      45492.2      0.001484  #
bid      45492.1      0.090652  ########################
bid        45489      0.066486  ##################
bid      45488.7      0.021999  ######
bid        45487      0.011002  ###
bid      45486.9        0.0002  #
bid      45485.8      0.021981  ######
bid      45485.6        0.0002  #
bid      45485.4        0.0002  #
bid      45484.3        0.0002  #
bid      45482.8      0.001048  #
```

</details>

<details>
<summary>Public trades</summary>

```text
BTC_USDT  time (UTC)                trade ID          side  price  amount
2026-12-22T15:08:46.847Z  243836157  sell  45493.3  0.0002
2026-12-22T15:08:46.849Z  243836158  sell  45493.3  0.000066
2026-12-22T15:08:46.889Z  243836159  sell  45492  0.0002
2026-12-22T15:08:46.889Z  243836160  sell  45492  0.000066
2026-12-22T15:08:47.170Z  243836161  sell  45488.6  0.50255
2026-12-22T15:08:47.190Z  243836162  sell  45488.6  0.005
2026-12-22T15:08:47.190Z  243836163  sell  45487.8  0.000073
2026-12-22T15:08:47.263Z  243836164  sell  45487.7  0.060122
2026-12-22T15:08:48.297Z  243836165  sell  45484.3  0.123229
2026-12-22T15:08:50.399Z  243836166  buy  45487  0.01071
```

</details>

<details>
<summary>Funding</summary>

```text
BTC_USDT  USDT perpetual  current funding rate 0.0000264
Settlement (UTC)          funding rate
2026-12-22T08:00:00.000Z  -0.0000351
2026-12-22T00:00:00.000Z  -0.0000775
2026-12-21T16:00:00.000Z  -0.0000115
2026-12-21T08:00:00.000Z  0.0000018
2026-12-21T00:00:00.000Z  0.0000349
```

</details>

<details>
<summary>Limit-order preview</summary>

```text
DRY RUN
Notional 10 USDT
POST /spot/orders {"currency_pair":"BTC_USDT","account":"spot","type":"limit","side":"buy","price":"10000","amount":"0.001","time_in_force":"gtc","text":"t-d98c74064bb3ce6728bc454e9db5"}
```

</details>

<details>
<summary>Grid preview</summary>

```text
DRY RUN  BTC_USDT  mid 45489.05
side  price  amount  notional (USDT)
buy  43214.5  0.000347  14.9954315
buy  44730.8  0.000335  14.984818
sell  46247.2  0.000324  14.9840928
sell  47763.5  0.000314  14.997739
Total notional 59.9620813 USDT  (cap 100)
POST /spot/orders {"currency_pair":"BTC_USDT","account":"spot","type":"limit","side":"buy","price":"43214.5","amount":"0.000347","time_in_force":"gtc","text":"t-6c68c4c82843c9a172e70ad5c732"}
POST /spot/orders {"currency_pair":"BTC_USDT","account":"spot","type":"limit","side":"buy","price":"44730.8","amount":"0.000335","time_in_force":"gtc","text":"t-0fd5f1c7a4a98608f0353caa92fa"}
POST /spot/orders {"currency_pair":"BTC_USDT","account":"spot","type":"limit","side":"sell","price":"46247.2","amount":"0.000324","time_in_force":"gtc","text":"t-b8043a81ca2ef3d423b313af554d"}
POST /spot/orders {"currency_pair":"BTC_USDT","account":"spot","type":"limit","side":"sell","price":"47763.5","amount":"0.000314","time_in_force":"gtc","text":"t-b706db5ee2d9d62ee62f1f4f9edb"}
```

</details>

### SDK trace behavior

In `gateio-api@1.8.0`, setting `GATETRACE` before importing the SDK enables full request-option logging. This public-only reproduction shows the headers in the trace.

```sh
GATETRACE=1 node --input-type=module -e "import { RestClient } from 'gateio-api'; await new RestClient().getSpotOrderBook({ currency_pair: 'BTC_USDT', limit: 1 });"
```

The CLI clears the switch before importing the SDK because signed request options contain the API key. The mock tests enable the switch in the parent environment to exercise this protection.

## License

[MIT](LICENSE) © 2026 LostInSpacexoxo
