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
    const { data: book } = levels <= 20 ? await client.getOrderBookLevel20({ symbol }) : await client.getOrderBookLevel100({ symbol });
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
  if (limit > 100) throw new InputError('--limit cannot exceed the 100-trade KuCoin window.');
  const { client, symbol } = await connect(values);
  let latestId = -1n;
  print(`${symbol}  time (UTC)                trade ID          side  price  amount`);
  await poll(values, async () => {
    const { data } = await client.getTradeHistories({ symbol });
    const batch = data.map(t => ({ id: BigInt(t.sequence), time: Math.trunc(t.time / 1e6), side: t.side, price: t.price, size: t.size }));
    batch.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    for (const trade of batch.slice(-limit)) {
      if (trade.id <= latestId) continue;
      latestId = trade.id;
      print(`${new Date(trade.time).toISOString()}  ${trade.id}  ${trade.side}  ${trade.price}  ${trade.size}`);
    }
  });
}

export async function funding(args: string[]) {
  const values = flags(args, ['limit']);
  const limit = integer(values, 'limit', 5);
  if (limit > 100) throw new InputError('--limit cannot exceed 100 funding observations.');
  const { client, symbol } = await connectFunding(values);
  const end = Date.now();
  const [{ data: current }, { data: history }] = await Promise.all([
    client.getFundingRate({ symbol }),
    client.getFundingRates({ symbol, from: end - (limit + 1) * 8 * 3_600_000, to: end }),
  ]);
  if (!Number.isFinite(current.value)) throw new InputError('Contract response has no current funding rate.');
  print(`${symbol}  current funding rate ${current.value}\nSettlement (UTC)          funding rate`);
  for (const row of history.sort((a, b) => b.timepoint - a.timepoint).slice(0, limit)) {
    print(`${new Date(row.timepoint).toISOString()}  ${row.fundingRate}`);
  }
}
