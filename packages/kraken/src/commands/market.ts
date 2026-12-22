import { setTimeout as sleep } from 'node:timers/promises';
import { flags, integer, option, type Flags } from '../lib/args.js';
import { connect, connectFunding } from '../lib/client.js';
import { Decimal, half } from '../lib/decimal.js';
import { InputError, print } from '../lib/output.js';

async function poll(values: Flags, snapshot: () => Promise<void>) {
  const interval = integer(values, 'interval', 1000);
  const seconds = Number(option(values, 'duration', 'Infinity'));
  if (values.duration !== undefined && (!Number.isFinite(seconds) || seconds <= 0)) {
    throw new InputError('--duration requires a positive number of seconds.');
  }
  if (interval > 2_147_483_647) throw new InputError('--interval exceeds the Node.js timer range.');
  const until = Date.now() + seconds * 1000;
  do {
    await snapshot();
    if (values.once || Date.now() >= until) return;
    await sleep(Math.min(interval, until - Date.now()));
  } while (Date.now() < until);
}

export async function orderbook(args: string[]) {
  const values = flags(args, ['levels', 'interval', 'duration'], ['once']);
  const levels = integer(values, 'levels', 10);
  if (levels > 100) throw new InputError('--levels cannot exceed 100.');
  const { client, symbol } = await connect(values);
  await poll(values, async () => {
    const { result } = await client.getOrderBook({ pair: symbol, count: levels });
    const [book] = Object.values(result);
    const bid = Decimal.parse(book.bids[0]?.[0], 'Best bid');
    const ask = Decimal.parse(book.asks[0]?.[0], 'Best ask');
    const rows = [...book.asks.slice(0, levels).reverse().map(([price, size]) => ({ side: 'ask', price, size })),
      ...book.bids.slice(0, levels).map(([price, size]) => ({ side: 'bid', price, size }))];
    const peak = Math.max(...rows.map(row => Number(row.size)));
    if (process.stdout.isTTY && !values.once) process.stdout.write('\x1b[2J\x1b[H');
    print(`${symbol}  spread ${ask.minus(bid)}  mid ${ask.plus(bid).times(half)}\nside        price        amount  depth`);
    for (const { side, price, size } of rows) {
      const bar = '#'.repeat(Math.max(1, Math.round(24 * Number(size) / peak)));
      print(`${side}  ${price.padStart(11)}  ${size.padStart(12)}  ${bar}`);
    }
  });
}

export async function trades(args: string[]) {
  const values = flags(args, ['limit', 'interval', 'duration'], ['once']);
  const limit = integer(values, 'limit', 10);
  if (limit > 1000) throw new InputError('--limit cannot exceed 1000 trades.');
  const { client, symbol } = await connect(values);
  let since: string | undefined;
  print(`${symbol}  time (UTC)                trade ID          side  price  amount`);
  await poll(values, async () => {
    const { result } = await client.getRecentTrades({ pair: symbol, count: limit, since });
    since = result.last;
    for (const rows of Object.values(result)) {
      if (!Array.isArray(rows)) continue;
      for (const [price, size, seconds, side, , , id] of rows.slice(-limit)) {
        print(`${new Date(seconds * 1000).toISOString()}  ${id}  ${side === 'b' ? 'buy' : 'sell'}  ${price}  ${size}`);
      }
    }
  });
}

export async function funding(args: string[]) {
  const values = flags(args, ['limit']);
  const limit = integer(values, 'limit', 5);
  if (limit > 100) throw new InputError('--limit cannot exceed 100 funding observations.');
  const { client, symbol } = await connectFunding(values);
  const [{ ticker }, { rates }] = await Promise.all([client.getTicker({ symbol }), client.getHistoricalFundingRates({ symbol })]);
  if (!Number.isFinite(ticker?.fundingRate)) throw new InputError('Contract response has no current absolute funding rate.');
  print(`${symbol}  current absolute funding rate ${ticker.fundingRate}\nSettlement (UTC)          absolute rate  relative rate`);
  for (const row of rates.sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp)).slice(0, limit)) {
    print(`${new Date(row.timestamp).toISOString()}  ${row.fundingRate}  ${row.relativeFundingRate}`);
  }
}
