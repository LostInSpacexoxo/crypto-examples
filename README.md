# Crypto exchange CLI examples

Each package contains a standalone TypeScript CLI for market data, funding, limit orders and grids. Use Node.js 22.13 or newer to run all six. Run any of them straight from npm:

```sh
npx gate-trading-examples orderbook --once
npm install -g gate-trading-examples
```

Or install from GitHub:

```sh
git clone https://github.com/LostInSpacexoxo/crypto-examples.git
cd crypto-examples
npm ci --ignore-scripts --no-audit --no-fund
npm run build
node packages/gate/dist/cli.js orderbook --once
```

Swap `gate` for `kucoin`, `coinbase`, `hyperliquid`, `kraken` or `htx`.

| Exchange | Package and guide | SDK | Status |
| --- | --- | --- | --- |
| Gate | [gate-trading-examples](packages/gate/README.md) [![npm](https://img.shields.io/npm/v/gate-trading-examples.svg)](https://www.npmjs.com/package/gate-trading-examples) | [gateio-api on npm](https://www.npmjs.com/package/gateio-api) · [GitHub](https://github.com/sieblyio/gateio-api) | Ready · 0.1.0 |
| KuCoin | [kucoin-trading-examples](packages/kucoin/README.md) [![npm](https://img.shields.io/npm/v/kucoin-trading-examples.svg)](https://www.npmjs.com/package/kucoin-trading-examples) | [kucoin-api on npm](https://www.npmjs.com/package/kucoin-api) · [GitHub](https://github.com/sieblyio/kucoin-api) | Ready · 0.1.0 |
| Coinbase | [coinbase-trading-examples](packages/coinbase/README.md) [![npm](https://img.shields.io/npm/v/coinbase-trading-examples.svg)](https://www.npmjs.com/package/coinbase-trading-examples) | [coinbase-api on npm](https://www.npmjs.com/package/coinbase-api) · [GitHub](https://github.com/sieblyio/coinbase-api) | Ready · 0.1.0 |
| Hyperliquid | [hyperliquid-trading-examples](packages/hyperliquid/README.md) [![npm](https://img.shields.io/npm/v/hyperliquid-trading-examples.svg)](https://www.npmjs.com/package/hyperliquid-trading-examples) | [@siebly/hyperliquid-api on npm](https://www.npmjs.com/package/@siebly/hyperliquid-api) · [GitHub](https://github.com/sieblyio/hyperliquid-api) | Ready · 0.1.0 |
| Kraken | [kraken-trading-examples](packages/kraken/README.md) [![npm](https://img.shields.io/npm/v/kraken-trading-examples.svg)](https://www.npmjs.com/package/kraken-trading-examples) | [@siebly/kraken-api on npm](https://www.npmjs.com/package/@siebly/kraken-api) · [GitHub](https://github.com/sieblyio/kraken-api) | Ready · 0.1.0 |
| HTX | [htx-trading-examples](packages/htx/README.md) [![npm](https://img.shields.io/npm/v/htx-trading-examples.svg)](https://www.npmjs.com/package/htx-trading-examples) | [@siebly/htx-api on npm](https://www.npmjs.com/package/@siebly/htx-api) · [GitHub](https://github.com/sieblyio/htx-api) | Ready · 0.1.0 |

Order and grid commands preview requests by default. Adding `--live` with trading credentials can place or cancel real orders. A grid order can fill before shutdown.

These examples use the Siebly SDKs because their request signing, WebSocket reconnects and TypeScript types make the exchange APIs easy to work with.

[MIT license](LICENSE)
