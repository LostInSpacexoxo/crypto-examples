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
  if (levels > 20) throw new InputError('--levels cannot exceed 20.');
  const { client, symbol } = await connect(values);
  await poll(values, async () => {
    const { levels: [bids, asks] } = await client.getOrderBook({ coin: symbol });
    const bid = Decimal.parse(bids[0]?.px, 'Best bid');
    const ask = Decimal.parse(asks[0]?.px, 'Best ask');
    const rows = [...asks.slice(0, levels).reverse().map(({ px, sz }) => ({ side: 'ask', price: px, size: sz })),
      ...bids.slice(0, levels).map(({ px, sz }) => ({ side: 'bid', price: px, size: sz }))];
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
  let seen = new Set<number>();
  print(`${symbol}  time (UTC)                trade ID          side  price  amount`);
  await poll(values, async () => {
    const rows = await client.getRecentTrades({ coin: symbol });
    rows.sort((a, b) => a.time - b.time || a.tid - b.tid);
    for (const t of rows.slice(-limit)) {
      if (!seen.has(t.tid)) print(`${new Date(t.time).toISOString()}  ${t.tid}  ${t.side === 'B' ? 'buy' : 'sell'}  ${t.px}  ${t.sz}`);
    }
    seen = new Set(rows.map(t => t.tid));
  });
}

export async function funding(args: string[]) {
  const values = flags(args, ['limit']);
  const limit = integer(values, 'limit', 5);
  if (limit > 100) throw new InputError('--limit cannot exceed 100 funding observations.');
  const { client, symbol } = await connect(values);
  const [[meta, contexts], history] = await Promise.all([
    client.getPerpAssetContexts(), client.getFundingHistory({ coin: symbol, startTime: Date.now() - (limit + 1) * 3_600_000 }),
  ]);
  const current = contexts[meta.universe.findIndex(row => row.name === symbol)]?.funding;
  if (!current) throw new InputError('No current funding for this perpetual.');
  print(`${symbol}  current funding rate ${current}\nSettlement (UTC)          funding rate`);
  for (const row of history.sort((a, b) => b.time - a.time).slice(0, limit)) {
    print(`${new Date(row.time).toISOString()}  ${row.fundingRate}`);
  }
}
