#!/usr/bin/env node
import { funding, orderbook, trades } from './commands/market.js';
import { order } from './commands/order.js';
import { grid } from './commands/grid.js';
import { errorMessage, InputError, print, warn } from './lib/output.js';

const help = `coinbase-trading-examples <command> [options]

  orderbook [--levels 10] [--once] [--duration <sec>] [--interval <ms>]
  trades    [--limit 10] [--once] [--duration <sec>] [--interval <ms>]
  funding   [--symbol BTC_USDC-PERPETUAL] [--limit 5]
  order place --side buy|sell --price <quote> --size <base> [--client-id id]
  order list
  order cancel --order-id <id>
  grid [--lower <p>] [--upper <p>] [--levels 4]
       [--order-size <base> | --quote-per-order 15] [--max-notional 100] [--max-orders 10]

Spot commands default to --symbol BTC-USD. All commands accept --base-url <url>.
--sandbox and --testnet select the Advanced Trade static sandbox for spot commands.
Order and grid preview by default. --live requires COINBASE_API_KEY and COINBASE_API_SECRET.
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
