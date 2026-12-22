import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, createHmac } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import test, { type TestContext } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { pair, symbol } from './instrument.js';

const key = 'MOCK_KRAKEN_KEY';
const secret = Buffer.from('dummy mock secret').toString('base64');
const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));
const grid = ['grid', '--lower', '90', '--upper', '110'];
const order = ['order', 'place', '--price', '10.999', '--size', '2.0019', '--side', 'buy', '--client-id', 'mock-order'];
const txid = (n: number) => 'OABCDE-FGHIJ-' + String(n).padStart(6, '0');

async function mock(t: TestContext, onPost?: (count: number) => Promise<'drop' | void>) {
  const orders = new Map([[txid(0), 'pre-existing']]);
  const posted: string[] = [];
  const deleted: string[] = [];
  const signatures: string[] = [];
  const payloads: string[] = [];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url!, 'http://localhost');
    res.setHeader('content-type', 'application/json');
    const ok = (result: unknown) => res.end(JSON.stringify({ result, error: [] }));
    if (url.pathname === '/0/public/AssetPairs' && url.searchParams.get('pair') === symbol) return ok({ XXBTZUSD: pair });
    if (url.pathname === '/0/public/Depth') return ok({ XXBTZUSD: { bids: [['99','1',0]], asks: [['101','2',0]] } });
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const raw = Buffer.concat(chunks).toString();
    const { nonce, ...body } = JSON.parse(raw);
    const digest = createHash('sha256').update(String(nonce) + raw).digest();
    const signature = createHmac('sha512', Buffer.from(secret, 'base64')).update(url.pathname).update(digest).digest('base64');
    signatures.push(signature);
    const fail = () => { res.writeHead(400); res.end(JSON.stringify({ message: key + secret + signature })); };
    if (req.method !== 'POST' || req.headers['api-key'] !== key || req.headers['api-sign'] !== signature) return fail();
    payloads.push('POST ' + url.pathname + ' ' + JSON.stringify(body));
    if (url.pathname === '/0/private/AddOrder') {
      posted.push(body.cl_ord_id);
      const id = txid(posted.length);
      orders.set(id, body.cl_ord_id);
      if (await onPost?.(posted.length) === 'drop') return req.socket.destroy();
      return ok({ txid: [id] });
    }
    if (url.pathname === '/0/private/QueryOrders') {
      return ok({ [body.txid]: { cl_ord_id: posted[0], status: 'closed' } });
    }
    if (url.pathname === '/0/private/OpenOrders') {
      return ok({ open: Object.fromEntries([...orders.keys()].map(id => [id, { descr: { pair: 'XBT/USD', type: 'buy', price: '10' }, vol: '1' }])) });
    }
    if (url.pathname === '/0/private/CancelOrder') {
      const match = [...orders].find(([id, clientId]) => body.txid === id || body.cl_ord_id === clientId);
      if (match) {
        deleted.push(match[0]);
        orders.delete(match[0]);
        return ok({ count: 1 });
      }
    }
    fail();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, orders, posted, deleted, signatures, payloads };
}

function launch(t: TestContext, args: string[], api: Awaited<ReturnType<typeof mock>>, keys = true, onOutput?: (s: string) => void) {
  const child = spawn(process.execPath, [cli, ...args, '--base-url', api.url], {
    env: { PATH: process.env.PATH, KRAKEN_API_KEY: keys ? key : '', KRAKEN_API_SECRET: keys ? secret : '', KRAKENTRACE: '1' },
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
    assert.ok(![key, secret, ...api.signatures].some(s => output.includes(s)), 'CLI disclosed credentials or signatures');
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
  assert.match(result.stdout, /is already (closed|filled)/);
  assert.equal(api.deleted.length, 3);
  assert.deepEqual([...api.orders.values()], ['pre-existing']);
});
