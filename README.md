# Crypto exchange CLI examples

Each package contains a standalone TypeScript CLI for market data, funding, limit orders and grids. Use Node.js 22.13 or newer to run all six. From a checkout, run `npm ci`, then `npm run build`. Run `node packages/htx/dist/cli.js --help` to see the HTX commands.

| Exchange | Package and guide | SDK | Status |
| --- | --- | --- | --- |
| Gate | [gate-trading-examples](packages/gate/README.md) | [gateio-api on npm](https://www.npmjs.com/package/gateio-api) · [GitHub](https://github.com/sieblyio/gateio-api) | Ready · 0.1.0 |
| KuCoin | [kucoin-trading-examples](packages/kucoin/README.md) | [kucoin-api on npm](https://www.npmjs.com/package/kucoin-api) · [GitHub](https://github.com/sieblyio/kucoin-api) | Ready · 0.1.0 |
| Coinbase | [coinbase-trading-examples](packages/coinbase/README.md) | [coinbase-api on npm](https://www.npmjs.com/package/coinbase-api) · [GitHub](https://github.com/sieblyio/coinbase-api) | Ready · 0.1.0 |
| Hyperliquid | [hyperliquid-trading-examples](packages/hyperliquid/README.md) | [@siebly/hyperliquid-api on npm](https://www.npmjs.com/package/@siebly/hyperliquid-api) · [GitHub](https://github.com/sieblyio/hyperliquid-api) | Ready · 0.1.0 |
| Kraken | [kraken-trading-examples](packages/kraken/README.md) | [@siebly/kraken-api on npm](https://www.npmjs.com/package/@siebly/kraken-api) · [GitHub](https://github.com/sieblyio/kraken-api) | Ready · 0.1.0 |
| HTX | [htx-trading-examples](packages/htx/README.md) | [@siebly/htx-api on npm](https://www.npmjs.com/package/@siebly/htx-api) · [GitHub](https://github.com/sieblyio/htx-api) | Ready · 0.1.0 |

Order and grid commands preview requests by default. Adding `--live` with trading credentials can place or cancel real orders. A grid order can fill before shutdown.

These examples use the Siebly SDKs because their request signing, WebSocket reconnects and TypeScript types make the exchange APIs easy to work with.

[MIT license](LICENSE)
