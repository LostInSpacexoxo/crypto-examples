# Crypto exchange CLI examples

Each npm workspace contains a standalone TypeScript CLI built on the exchange's Node.js SDK. Use Node.js 20 or newer. From a checkout, run `npm ci`, `npm run build`, then `node packages/gate/dist/cli.js --help`.

| Exchange | Package | Status |
| --- | --- | --- |
| Gate | [gate-trading-examples](packages/gate/README.md) | Ready · 0.1.0 |
| KuCoin | [kucoin-trading-examples](packages/kucoin/README.md) | Ready · 0.1.0 |
| Coinbase | [coinbase-trading-examples](packages/coinbase/README.md) | Ready · 0.1.0 |
| Hyperliquid | [hyperliquid-trading-examples](packages/hyperliquid/README.md) | Ready · 0.1.0 |
| Kraken | [kraken-trading-examples](packages/kraken/README.md) | Ready · 0.1.0 |
| HTX | — | Planned |

Order commands preview requests by default. Adding `--live` with trading credentials can place or cancel real orders. A grid can fill before you stop it.

These examples use the Siebly exchange SDKs because they are easy to work with: they handle authenticated request signing, WebSocket reconnects, and TypeScript request/response types out of the box.

[MIT license](LICENSE)
