#!/usr/bin/env node
import { funding, orderbook, trades } from './commands/market.js';
import { order } from './commands/order.js';
import { grid } from './commands/grid.js';
import { errorMessage, InputError, print, warn } from './lib/output.js';

const help = `htx-trading-examples <command> [options]

  orderbook [--levels 10] [--once] [--duration <sec>] [--interval <ms>]
  trades    [--limit 10] [--once] [--duration <sec>] [--interval <ms>]
  funding   [--symbol BTC-USDT] [--limit 5]
  order place --side buy|sell --price <quote> --size <base> [--client-id id]
  order list
  order cancel --order-id <id>
  grid [--lower <p>] [--upper <p>] [--levels 4]
       [--order-size <base> | --quote-per-order 15] [--max-notional 100] [--max-orders 10]

Spot commands default to --symbol btcusdt. The SDK has no testnet option.
--live requires HTX_API_KEY and HTX_API_SECRET. Place, list and grid also require HTX_ACCOUNT_ID.
Use --base-url <url> for local mocks. Order and grid preview by default.
Live grids require both band endpoints. Ctrl+C cancels this run's grid orders.`;

const [command, ...args] = process.argv.slice(2);
try {
  if (!command || [command, ...args].some(arg => arg === '--help' || arg === '-h')) print(help);
  else {
    switch (command) {
      case 'orderbook': await orderbook(args); break;
      case 'trades': await trades(args); break;
      case 'funding': await funding(args); break;
      case 'order': await order(args); break;
      case 'grid': await grid(args); break;
      default: throw new InputError('Unknown command. See --help.');
    }
  }
} catch (error) {
  warn(errorMessage(error));
  process.exitCode = 1;
}
