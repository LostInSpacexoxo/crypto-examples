import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import test, { type TestContext } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { pair, symbol } from './instrument.js';

const key = 'MOCK_HTX_KEY';
const secret = 'MOCK_HTX_SECRET';
const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));
const grid = ['grid', '--lower', '90', '--upper', '110'];
const order = ['order', 'place', '--price', '10.999', '--size', '2.0019', '--side', 'buy', '--client-id', 'mock-order'];
const txid = (n: number) => String(10000 + n);

async function mock(t: TestContext, onPost?: (count: number) => Promise<'drop' | 'duplicate' | void>) {
  const orders = new Map([[txid(0), 'pre-existing']]);
  const posted: string[] = [];
  const deleted: string[] = [];
  const signatures: string[] = [];
  const payloads: string[] = [];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url!, 'http://localhost');
    res.setHeader('content-type', 'application/json');
    const ok = (data: unknown) => res.end(JSON.stringify({ status: 'ok', data }));
    const fail = () => { res.writeHead(400); res.end(JSON.stringify({ detail: req.url, secret })); };
    if (!url.searchParams.has('AccessKeyId')) {
      if (url.pathname === '/v1/settings/common/market-symbols' && url.searchParams.get('symbols') === symbol) return ok([pair]);
      if (url.pathname === '/market/depth') return res.end(JSON.stringify({ status: 'ok', tick: { bids: [[99,1]], asks: [[101,2]] } }));
      if (url.pathname === '/market/history/trade' && url.searchParams.get('symbol') === symbol) {
        const trade = (id: number) => ({ 'trade-id': id, ts: id, amount: 1, price: 99, direction: 'buy' });
        return ok([{ data: [trade(3), trade(2)] }, { data: [trade(1)] }]);
      }
      if (url.searchParams.get('contract_code') === 'BTC-USDT') {
        if (url.pathname.endsWith('/swap_funding_rate')) return ok({ contract_code: 'BTC-USDT', funding_rate: '-0.01' });
        if (url.pathname.endsWith('/swap_historical_funding_rate') && url.searchParams.get('page_size') === '2') {
          return ok({ data: [{ funding_time: '1000', funding_rate: '0.002' }, { funding_time: '2000', funding_rate: '0.003' }] });
        }
      }
      return fail();
    }
    const signature = url.searchParams.get('Signature') ?? '';
    signatures.push(signature);
    const query = url.search.slice(1).split('&Signature=')[0];
    // SDK 1.2.0 uses "http:" as its signing domain for a plain HTTP loopback URL.
    const expected = createHmac('sha256', secret).update([req.method, 'http:', url.pathname, query].join('\n')).digest('base64');
    if (url.searchParams.get('AccessKeyId') !== key || expected !== signature) return fail();
    for (const field of ['Signature', 'SignatureVersion', 'SignatureMethod', 'Timestamp', 'AccessKeyId']) url.searchParams.delete(field);
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const raw = Buffer.concat(chunks).toString();
    const body = raw ? JSON.parse(raw) : {};
    payloads.push(req.method + ' ' + url.pathname + url.search + (raw ? ' ' + raw : ''));
    if (req.method === 'POST' && body.channel_code !== 'AA8568bd0c') return fail();
    if (url.pathname === '/v1/order/orders/place' && body['account-id'] === '123' && body.symbol === symbol) {
      posted.push(body['client-order-id']);
      const id = txid(posted.length);
      orders.set(id, body['client-order-id']);
      const outcome = await onPost?.(posted.length);
      if (outcome === 'drop') return req.socket.destroy();
      if (outcome === 'duplicate') {
        return res.end(JSON.stringify({ status: 'error', 'err-code': 'invalid-client-order-id', 'err-msg': req.url }));
      }
      return ok(id);
    }
    if (url.pathname === '/v1/order/openOrders' && url.searchParams.get('account-id') === '123' && url.searchParams.get('symbol') === symbol) {
      return ok([...orders.keys()].map(id => ({ id: Number(id), symbol, price: '10', amount: '1', type: 'buy-limit' })));
    }
    const cancel = /^\/v1\/order\/orders\/(\d+)\/submitcancel$/.exec(url.pathname);
    if (cancel || url.pathname === '/v1/order/orders/submitCancelClientOrder') {
      const match = [...orders].find(([id, clientId]) => cancel ? cancel[1] === id : body['client-order-id'] === clientId);
      if (!match) return fail();
      deleted.push(match[0]);
      orders.delete(match[0]);
      return ok(cancel ? match[0] : 7);
    }
    if (req.method === 'GET' && url.pathname.startsWith('/v1/order/orders/')) {
      const byClient = url.pathname.endsWith('/getClientOrder');
      const index = byClient ? posted.indexOf(url.searchParams.get('clientOrderId') ?? '') : posted.findIndex((_, i) => txid(i + 1) === url.pathname.split('/').pop());
      if (index < 0) return fail();
      const id = txid(index + 1);
      const state = orders.has(id) ? 'submitted' : deleted.includes(id) ? 'canceled' : 'filled';
      return ok({ symbol, state, 'client-order-id': posted[index] });
    }
    fail();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, orders, posted, deleted, signatures, payloads };
}

function launch(t: TestContext, args: string[], api: Awaited<ReturnType<typeof mock>>, keys = true, onOutput?: (s: string) => void, account = '123') {
  const child = spawn(process.execPath, [cli, ...args, '--base-url', api.url], {
    env: { PATH: process.env.PATH, HTX_API_KEY: keys ? key : '', HTX_API_SECRET: keys ? secret : '', HTX_ACCOUNT_ID: account, HTXTRACE: '1' },
    stdio: ['ignore', 'pipe', 'pipe'], timeout: 15_000, killSignal: 'SIGKILL',
  });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', chunk => {
    stdout += chunk;
    onOutput?.(stdout);
  });
  child.stderr.on('data', chunk => { stderr += chunk; });
  t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); });
  const result = once(child, 'close').then(([code]) => {
    const output = stdout + stderr;
    assert.ok(!['AccessKeyId=', 'Signature=', key, secret, ...api.signatures, ...api.signatures.map(encodeURIComponent)].some(s => output.includes(s)), 'CLI disclosed credentials or signatures');
    return { code, stdout, stderr };
  });
  return { child, result };
}

test('place, list and cancel match previews and isolate the requested order', async t => {
  const api = await mock(t);
  const cancel = ['order', 'cancel', '--order-id', txid(1)];
  for (const args of [order, ['order', 'list'], cancel]) {
    const dry = await launch(t, args, api, false).result;
    assert.equal(dry.code, 0, dry.stderr);
    assert.match(dry.stdout, /DRY RUN/);
    const live = await launch(t, [...args, '--live'], api).result;
    assert.equal(live.code, 0, live.stderr);
    assert.ok(dry.stdout.includes(api.payloads.at(-1)!));
    if (args[1] === 'list') assert.ok(live.stdout.includes(txid(1)));
  }
  assert.deepEqual([...api.orders.values()], ['pre-existing']);
  assert.equal(api.signatures.length, 3);
});

test('missing keys, dry runs, missing bands and exceeded caps never send signed requests', async t => {
  const api = await mock(t);
  for (const args of [order, ['order', 'list'], grid]) {
    const run = await launch(t, [...args, '--live'], api, false).result;
    assert.equal(run.code, 1);
    assert.match(run.stderr, /--live requires/);
  }
  const dry = await launch(t, grid, api).result;
  assert.equal(dry.code, 0, dry.stderr);
  assert.match(dry.stdout, /DRY RUN/);
  assert.equal(dry.stdout.split('POST ').length - 1, 4);
  for (const args of [['grid'], [...grid, '--max-orders', '3'], [...grid, '--max-notional', '30']]) {
    assert.equal((await launch(t, [...args, '--live'], api).result).code, 1);
  }
  assert.deepEqual(api.signatures, []);
  const rejected = await launch(t, ['order', 'cancel', '--order-id', txid(999), '--live'], api).result;
  assert.equal(rejected.code, 1);
  assert.match(rejected.stderr, /HTTP 400/);
});

test('SIGINT cancels only this grid and sends the printed orders', async t => {
  const api = await mock(t);
  let interrupted = false;
  const run = launch(t, [...grid, '--live'], api, true, stdout => {
    if (!interrupted && stdout.includes('Grid active.')) {
      interrupted = true;
      run.child.kill('SIGINT');
    }
  });
  const result = await run.result;
  assert.equal(result.code, 0, result.stderr);
  assert.ok(interrupted);
  assert.equal(new Set(api.posted).size, 4);
  assert.equal(api.deleted.length, 4);
  for (const payload of api.payloads.slice(0, 4)) assert.ok(result.stdout.includes(payload));
  assert.deepEqual([...api.orders.values()], ['pre-existing']);
});

test('SIGTERM during placement waits for the response and stops further placements', async t => {
  const api = await mock(t, async count => {
    if (count === 2) { run.child.kill('SIGTERM'); await sleep(50); }
  });
  const run = launch(t, [...grid, '--live'], api);
  const result = await run.result;
  assert.equal(result.code, 0, result.stderr);
  assert.equal(api.posted.length, 2);
  assert.equal(api.deleted.length, 2);
  assert.deepEqual([...api.orders.values()], ['pre-existing']);
});

test('lost placement acknowledgement is cleaned up by its unique client ID', async t => {
  const api = await mock(t, async count => count === 2 ? 'drop' : undefined);
  const result = await launch(t, [...grid, '--live'], api).result;
  assert.equal(result.code, 1);
  assert.equal(api.posted.length, 2);
  assert.equal(api.deleted.length, 2);
  assert.deepEqual([...api.orders.values()], ['pre-existing']);
});

test('a fill before shutdown is confirmed by its own order status', async t => {
  const api = await mock(t);
  let interrupted = false;
  const run = launch(t, [...grid, '--live'], api, true, stdout => {
    if (!interrupted && stdout.includes('Grid active.')) {
      interrupted = true;
      api.orders.delete(txid(1));
      run.child.kill('SIGINT');
    }
  });
  const result = await run.result;
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /is filled/);
  assert.equal(api.deleted.length, 3);
  assert.deepEqual([...api.orders.values()], ['pre-existing']);
});

test('a duplicate client ID rejection never cancels the existing owner’s order', async t => {
  const api = await mock(t, async count => count === 2 ? 'duplicate' : undefined);
  const result = await launch(t, [...grid, '--live'], api).result;
  assert.equal(result.code, 1);
  assert.match(result.stderr, /HTX rejected/);
  assert.deepEqual(api.deleted, [txid(1)]);
  assert.deepEqual([...api.orders.values()], ['pre-existing', api.posted[1]]);
});

test('live placement requires an explicit spot account and the SDK testnet flag fails locally', async t => {
  const api = await mock(t);
  const missing = await launch(t, [...order, '--live'], api, true, undefined, '').result;
  assert.equal(missing.code, 1);
  assert.match(missing.stderr, /HTX_ACCOUNT_ID/);
  const testnet = await launch(t, ['funding', '--testnet'], api).result;
  assert.equal(testnet.code, 1);
  assert.match(testnet.stderr, /no testnet/);
  assert.deepEqual(api.payloads, []);
});

test('public snapshots use spot and swap response shapes and honor display limits', async t => {
  const api = await mock(t);
  const book = await launch(t, ['orderbook', '--once'], api).result;
  assert.equal(book.code, 0, book.stderr);
  assert.ok(book.stdout.includes('btcusdt  spread 2  mid 100'));
  const trades = await launch(t, ['trades', '--limit', '2', '--duration', '0.3', '--interval', '30'], api).result;
  assert.equal(trades.code, 0, trades.stderr);
  assert.deepEqual(trades.stdout.trim().split('\n').slice(1).map(line => line.split('  ')[1]), ['2', '3']);
  const funding = await launch(t, ['funding', '--limit', '2'], api).result;
  assert.equal(funding.code, 0, funding.stderr);
  assert.ok(funding.stdout.includes('BTC-USDT  current funding rate -0.01'));
  assert.deepEqual(funding.stdout.trim().split('\n').slice(2).map(line => line.split('  ')[1]), ['0.003', '0.002']);
  assert.deepEqual(api.signatures, []);
});
