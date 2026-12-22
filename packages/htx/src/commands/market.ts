import { setTimeout as sleep } from 'node:timers/promises';
import { flags, integer, option, type Flags } from '../lib/args.js';
import { connect, connectFunding } from '../lib/client.js';
import { exchangeDecimal, half } from '../lib/decimal.js';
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
    const { tick: book } = await client.getMarketDepth({ symbol, type: 'step0' });
    const bid = exchangeDecimal(book.bids[0]?.[0], 'Best bid');
    const ask = exchangeDecimal(book.asks[0]?.[0], 'Best ask');
    const rows = [...book.asks.slice(0, levels).reverse().map(([price, size]) => ({ side: 'ask', price, size })),
      ...book.bids.slice(0, levels).map(([price, size]) => ({ side: 'bid', price, size }))];
    const peak = Math.max(...rows.map(row => Number(row.size)));
    if (process.stdout.isTTY && !values.once) process.stdout.write('\x1b[2J\x1b[H');
    print(`${symbol}  spread ${ask.minus(bid)}  mid ${ask.plus(bid).times(half)}\nside        price        amount  depth`);
    for (const { side, price, size } of rows) {
      const bar = '#'.repeat(Math.max(1, Math.round(24 * Number(size) / peak)));
      print(`${side}  ${String(price).padStart(11)}  ${String(size).padStart(12)}  ${bar}`);
    }
  });
}

export async function trades(args: string[]) {
  const values = flags(args, ['limit', 'interval', 'duration'], ['once']);
  const limit = integer(values, 'limit', 10);
  if (limit > 1000) throw new InputError('--limit cannot exceed 1000 trades.');
  const { client, symbol } = await connect(values);
  let previous = new Set<number>();
  print(`${symbol}  time (UTC)                trade ID          side  price  amount`);
  await poll(values, async () => {
    const { data } = await client.getHistoryTrades({ symbol, size: limit });
    const rows = data.flatMap(group => group.data).sort((a, b) => a.ts - b.ts || a['trade-id'] - b['trade-id']).slice(-limit);
    const current = new Set<number>();
    for (const row of rows) {
      const id = row['trade-id'];
      if (!Number.isSafeInteger(id)) throw new InputError('Invalid trade ID.');
      if (!previous.has(id) && !current.has(id)) print(`${new Date(row.ts).toISOString()}  ${id}  ${row.direction}  ${row.price}  ${row.amount}`);
      current.add(id);
    }
    previous = current;
  });
}

export async function funding(args: string[]) {
  const values = flags(args, ['limit']);
  const limit = integer(values, 'limit', 5);
  if (limit > 50) throw new InputError('--limit cannot exceed 50 funding observations.');
  const { client, symbol } = await connectFunding(values);
  const params = { contract_code: symbol };
  const [{ data: current }, { data: history }] = await Promise.all([
    client.getLinearSwapFundingRate(params), client.getLinearSwapHistoricalFundingRate({ ...params, page_size: limit }),
  ]);
  if (current?.contract_code !== symbol || !current.funding_rate) throw new InputError('Missing current funding rate.');
  print(`${symbol}  current funding rate ${current.funding_rate}\nSettlement (UTC)          funding rate`);
  for (const row of history.data.sort((a, b) => Number(b.funding_time) - Number(a.funding_time)).slice(0, limit)) {
    print(`${new Date(Number(row.funding_time)).toISOString()}  ${row.funding_rate}`);
  }
}
