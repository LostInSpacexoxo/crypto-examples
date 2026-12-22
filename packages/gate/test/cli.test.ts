import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, createHmac } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import test, { type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import type { SpotOrder } from 'gateio-api';

const key = 'FAKE_KEY_12345';
const secret = 'FAKE_SECRET_67890';
const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));
const symbol = 'BTC_USDT';
const pair = { id: symbol, quote: 'USDT', precision: 2, amount_precision: 3,
  min_base_amount: '0.001', min_quote_amount: '1', trade_status: 'tradable' };
const gridArgs = ['grid', '--lower', '90', '--upper', '110', '--levels', '4'];

async function mock(t: TestContext, onPost?: (count: number) => Promise<'drop' | void>) {
  const orders = new Map<string, SpotOrder>([['700', { id: '700', currency_pair: symbol, amount: '1', side: 'sell' }]]);
  const posted: SpotOrder[] = [];
  const deleted: string[] = [];
  const privateCalls: string[] = [];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url!, 'http://localhost');
    const path = url.pathname;
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const body = Buffer.concat(chunks).toString();
    res.setHeader('content-type', 'application/json');
    const send = (status: number, data: unknown) => {
      res.writeHead(status);
      res.end(JSON.stringify(data));
    };
    if (path === '/api/v4/spot/currency_pairs/BTC_USDT') return send(200, pair);
    if (path === '/api/v4/spot/tickers') return send(200, [{ currency_pair: symbol, highest_bid: '99', lowest_ask: '101' }]);

    const digest = createHash('sha512').update(body).digest('hex');
    const signed = [req.method, path, url.search.slice(1), digest, req.headers.timestamp].join('\n');
    const signature = createHmac('sha512', secret).update(signed).digest('hex');
    if (req.headers.key !== key || req.headers.sign !== signature) return send(401, { message: 'Invalid signature' });
    privateCalls.push(req.method!);
    if (req.method === 'POST' && path === '/api/v4/spot/orders') {
      const request: SpotOrder = JSON.parse(body);
      posted.push(request);
      const id = String(700 + posted.length);
      const order = { ...request, id };
      orders.set(id, order);
      if (await onPost?.(posted.length) === 'drop') return req.socket.destroy();
      return send(201, order);
    }
    if (req.method === 'GET' && path === '/api/v4/spot/orders' && url.searchParams.get('currency_pair') === symbol &&
        url.searchParams.get('account') === 'spot' && url.searchParams.get('status') === 'open') {
      return send(200, [...orders.values()]);
    }
    if (req.method === 'DELETE' && path.startsWith('/api/v4/spot/orders/') &&
        url.searchParams.get('currency_pair') === symbol && url.searchParams.get('account') === 'spot') {
      const handle = path.split('/').at(-1);
      const order = [...orders.values()].find(o => o.id === handle || o.text === handle);
      if (order?.id) {
        deleted.push(order.id);
        orders.delete(order.id);
        return send(200, { ...order, status: 'cancelled' });
      }
    }
    // Exercise errors from an endpoint that echoes credentials.
    send(404, { message: key + secret });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v4`, posted, deleted, privateCalls, orders };
}

function launch(t: TestContext, args: string[], url: string, keys = true, onOutput?: (output: string) => void) {
  const child = spawn(process.execPath, [cli, ...args, '--base-url', url], {
    env: { ...process.env, GATE_API_KEY: keys ? key : '', GATE_API_SECRET: keys ? secret : '', GATETRACE: '1' },
    stdio: ['ignore', 'pipe', 'pipe'], timeout: 10_000, killSignal: 'SIGKILL',
  });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', chunk => { stdout += chunk; onOutput?.(stdout); });
  child.stderr.on('data', chunk => { stderr += chunk; });
  t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); });
  const result = once(child, 'close').then(([code]) => {
    assert.ok(![key, secret].some(s => stdout.includes(s) || stderr.includes(s)), 'CLI disclosed a credential');
    return { code, stdout, stderr };
  });
  return { child, result };
}

test('signed place, list and cancel match the preview and isolate the requested order', async t => {
  const api = await mock(t);
  const place = ['order', 'place', '--price', '10.999', '--size', '1.0019', '--side', 'buy', '--client-id', 't-mock'];
  const preview = await launch(t, place, api.url).result;
  assert.equal(preview.code, 0);
  assert.equal(api.privateCalls.length, 0);
  const placed = await launch(t, [...place, '--live'], api.url).result;
  assert.equal(placed.code, 0, placed.stderr);
  assert.equal(api.posted[0].price, '10.99');
  assert.equal(api.posted[0].amount, '1.001');
  assert.ok(preview.stdout.includes('POST /spot/orders ' + JSON.stringify(api.posted[0])));
  const listed = await launch(t, ['order', 'list', '--live'], api.url).result;
  assert.equal(listed.code, 0);
  assert.match(listed.stdout, /"id": "701"/);
  const cancel = ['order', 'cancel', '--order-id', '701'];
  for (const args of [['order', 'list'], cancel]) assert.equal((await launch(t, args, api.url).result).code, 0);
  assert.equal((await launch(t, [...cancel, '--live'], api.url).result).code, 0);
  assert.deepEqual(api.privateCalls, ['POST', 'GET', 'DELETE']);
  assert.deepEqual([...api.orders.keys()], ['700']);
});

test('missing keys and exchange errors exit non-zero without leaking credentials', async t => {
  const api = await mock(t);
  for (const args of [['order', 'list'], gridArgs]) {
    const run = await launch(t, [...args, '--live'], api.url, false).result;
    assert.equal(run.code, 1);
    assert.match(run.stderr, /GATE_API_KEY and GATE_API_SECRET/);
  }
  assert.deepEqual(api.privateCalls, []);
  const error = await launch(t, ['order', 'cancel', '--order-id', '999', '--live'], api.url).result;
  assert.equal(error.code, 1);
  assert.match(error.stderr, /HTTP 404/);
});

test('live grid validates the full plan before submitting anything', async t => {
  const api = await mock(t);
  for (const args of [['--max-notional', '30'], ['--max-orders', '3']]) {
    assert.equal((await launch(t, [...gridArgs, ...args, '--live'], api.url).result).code, 1);
  }
  assert.deepEqual(api.privateCalls, []);
});

test('SIGINT cancels every order of this grid and preserves the pre-existing order', async t => {
  const api = await mock(t);
  let interrupted = false;
  const run = launch(t, [...gridArgs, '--live'], api.url, true, stdout => {
    if (!interrupted && stdout.includes('Grid active.')) {
      interrupted = true;
      run.child.kill('SIGINT');
    }
  });
  const result = await run.result;
  assert.equal(result.code, 0, result.stderr);
  assert.equal(interrupted, true);
  assert.equal(new Set(api.posted.map(o => o.text)).size, 4);
  for (const order of api.posted) assert.ok(result.stdout.includes('POST /spot/orders ' + JSON.stringify(order)));
  assert.deepEqual(api.deleted, ['701', '702', '703', '704']);
  assert.deepEqual([...api.orders.keys()], ['700']);
});

test('SIGTERM during POST waits for its ID and stops further placements', async t => {
  const api = await mock(t, async () => {
    run.child.kill('SIGTERM');
    await sleep(60);
  });
  const run = launch(t, [...gridArgs, '--live'], api.url);
  assert.equal((await run.result).code, 0);
  assert.deepEqual(api.deleted, ['701']);
  assert.deepEqual([...api.orders.keys()], ['700']);
});

test('lost placement acknowledgement triggers cleanup by the attempted client ID', async t => {
  const api = await mock(t, async count => count === 2 ? 'drop' : undefined);
  const run = await launch(t, [...gridArgs, '--live'], api.url).result;
  assert.equal(run.code, 1);
  assert.deepEqual(api.deleted, ['701', '702']);
  assert.deepEqual([...api.orders.keys()], ['700']);
});
