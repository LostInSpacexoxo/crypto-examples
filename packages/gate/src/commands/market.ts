import { setTimeout as sleep } from 'node:timers/promises';
import { flags, integer, option, type Flags } from '../lib/args.js';
import { connect } from '../lib/client.js';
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
  const { client, symbol } = await connect(values);
  await poll(values, async () => {
    const book = await client.getSpotOrderBook({ currency_pair: symbol, limit: levels });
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
  const { client, symbol } = await connect(values);
  let latestId = -1n;
  print(`${symbol}  time (UTC)                trade ID          side  price  amount`);
  await poll(values, async () => {
    const batch = await client.getSpotTrades({ currency_pair: symbol, limit });
    for (const trade of batch.slice().reverse()) {
      // IDs are decimal strings. Poll windows can overlap or arrive stale.
      const id = BigInt(trade.id);
      if (id <= latestId) continue;
      latestId = id;
      const timestamp = new Date(Number(trade.create_time_ms)).toISOString();
      print(`${timestamp}  ${trade.id}  ${trade.side}  ${trade.price}  ${trade.amount}`);
    }
  });
}

export async function funding(args: string[]) {
  const values = flags(args, ['limit']);
  const limit = integer(values, 'limit', 5);
  const { client, symbol } = await connect(values);
  const params = { settle: 'usdt', contract: symbol } as const;
  const [contract, history] = await Promise.all([
    client.getFuturesContract(params), client.getFundingRates({ ...params, limit }),
  ]);
  if (contract.funding_rate == null) throw new InputError('Contract response has no current funding rate.');
  print(`${symbol}  USDT perpetual  current funding rate ${contract.funding_rate}\nSettlement (UTC)          funding rate`);
  for (const { t, r } of history) print(`${new Date(t * 1000).toISOString()}  ${r}`);
}
