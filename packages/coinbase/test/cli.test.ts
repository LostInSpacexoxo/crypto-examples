import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { generateKeyPairSync, verify } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import test, { type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import type { limitOrder } from '../src/lib/plan.js';
import { pair, symbol } from './instrument.js';

type Request = ReturnType<typeof limitOrder>['request'];
const key = 'organizations/fake-org/apiKeys/fake-key';
const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const pem = privateKey.export({ format: 'pem', type: 'sec1' }).toString();
const secret = pem.replaceAll('\n', '\\n');
const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));
const gridArgs = ['grid', '--lower', '90', '--upper', '110', '--levels', '4'];
const placementPath = '/api/v3/brokerage/orders';

async function mock(t: TestContext, onPost?: (count: number) => Promise<'drop' | void>) {
  const orders = new Map([['700', 'pre-existing-client-id']]);
  const posted: Request[] = [];
  const deleted: string[] = [];
  const privateCalls: string[] = [];
  const signedHeaders: string[] = [];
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
    if (path === '/api/v3/brokerage/market/products/' + symbol) return send(200, pair);
    if (path === '/api/v3/brokerage/market/product_book' && url.searchParams.get('product_id') === symbol) {
      return send(200, { pricebook: { bids: [{ price: '99', size: '1' }], asks: [{ price: '101', size: '1' }] } });
    }
    const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    if (!token) return send(401, {});
    const [header, payload, signature] = token.split('.');
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString());
    const valid = verify('sha256', Buffer.from(header + '.' + payload),
      { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url'));
    // SDK 1.5.0 strips eight characters from the origin, even on loopback HTTP.
    // Check the method and path, and verify the actual JWT signature and expiry.
    const host = req.headers.host!;
    const expectedUri = req.method + ' ' + host + path;
    const sdkHttpUri = req.method + ' ' + host.slice(1) + path;
    if (!valid || claims.sub !== key || claims.exp <= Date.now() / 1000 ||
        (claims.uri !== expectedUri && claims.uri !== sdkHttpUri)) return send(401, {});
    signedHeaders.push(token);
    privateCalls.push(req.method!);
    if (req.method === 'POST' && path === placementPath) {
      const request: Request = JSON.parse(body);
      posted.push(request);
      const id = String(700 + posted.length);
      orders.set(id, request.client_order_id);
      if (await onPost?.(posted.length) === 'drop') return req.socket.destroy();
      return send(200, { success: true, success_response: { order_id: id, client_order_id: request.client_order_id, product_id: symbol } });
    }
    if (req.method === 'GET' && path === placementPath + '/historical/batch' &&
        url.searchParams.get('product_ids') === symbol && url.searchParams.get('order_status') === 'OPEN') {
      const page = [...orders].map(([order_id, client_order_id]) => ({ order_id, client_order_id, product_id: symbol }));
      if (onPost && !url.searchParams.has('cursor')) return send(200, { orders: page.slice(0, 1), has_next: true, cursor: 'next' });
      return send(200, { orders: page, has_next: false });
    }
    if (req.method === 'POST' && path === placementPath + '/batch_cancel') {
      const { order_ids: ids } = JSON.parse(body);
      if (ids[0] === 'rejected') return send(200, { results: [{ success: false, order_id: ids[0] }] });
      if (ids.length === 1 && orders.delete(ids[0])) {
        deleted.push(ids[0]);
        return send(200, { results: [{ success: true, order_id: ids[0] }] });
      }
    }
    // Exercise errors from an endpoint that echoes credentials.
    send(404, { message: key + secret });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, posted, deleted, signedHeaders, privateCalls, orders };
}

function launch(t: TestContext, args: string[], api: Awaited<ReturnType<typeof mock>>, keys = true, onOutput?: (output: string) => void) {
  const child = spawn(process.execPath, [cli, ...args, '--base-url', api.url], {
    env: { ...process.env, COINBASE_API_KEY: keys ? key : '', COINBASE_API_SECRET: keys ? secret : '', CBTRACE: '1' },
    stdio: ['ignore', 'pipe', 'pipe'], timeout: 10_000, killSignal: 'SIGKILL',
  });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', chunk => { stdout += chunk; onOutput?.(stdout); });
  child.stderr.on('data', chunk => { stderr += chunk; });
  t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); });
  const result = once(child, 'close').then(([code]) => {
    assert.ok(![key, secret, pem, ...pem.trim().split('\n').slice(1, -1)].some(s => stdout.includes(s) || stderr.includes(s)), 'CLI disclosed a credential');
    assert.ok(!api.signedHeaders.some(s => stdout.includes(s) || stderr.includes(s)), 'CLI disclosed a signed header');
    return { code, stdout, stderr };
  });
  return { child, result };
}

test('signed place, list and cancel match the preview and isolate the requested order', async t => {
  const api = await mock(t);
  const place = ['order', 'place', '--price', '10.999', '--size', '1.0019', '--side', 'buy', '--client-id', 'cbnode-test-mock'];
  const preview = await launch(t, place, api).result;
  assert.equal(preview.code, 0);
  assert.equal(api.privateCalls.length, 0);
  const placed = await launch(t, [...place, '--live'], api).result;
  assert.equal(placed.code, 0, placed.stderr);
  assert.equal(api.posted[0].order_configuration.limit_limit_gtc.limit_price, '10.99');
  assert.equal(api.posted[0].order_configuration.limit_limit_gtc.base_size, '1.001');
  assert.ok(preview.stdout.includes('POST ' + placementPath + ' ' + JSON.stringify(api.posted[0])));
  const listed = await launch(t, ['order', 'list', '--live'], api).result;
  assert.equal(listed.code, 0);
  assert.match(listed.stdout, /"order_id": "701"/);
  const cancel = ['order', 'cancel', '--order-id', '701'];
  for (const args of [['order', 'list'], cancel]) assert.equal((await launch(t, args, api).result).code, 0);
  assert.equal((await launch(t, [...cancel, '--live'], api).result).code, 0);
  assert.deepEqual(api.privateCalls, ['POST', 'GET', 'POST']);
  assert.deepEqual([...api.orders.keys()], ['700']);
});

test('missing keys and exchange errors exit non-zero without leaking credentials', async t => {
  const api = await mock(t);
  for (const args of [['order', 'list'], gridArgs]) {
    const run = await launch(t, [...args, '--live'], api, false).result;
    assert.equal(run.code, 1);
    assert.match(run.stderr, /COINBASE_API_KEY and COINBASE_API_SECRET/);
  }
  assert.deepEqual(api.privateCalls, []);
  const error = await launch(t, ['order', 'cancel', '--order-id', '999', '--live'], api).result;
  assert.equal(error.code, 1);
  assert.match(error.stderr, /HTTP 404/);
});

test('grid previews use only public data and live grids validate before submission', async t => {
  const api = await mock(t);
  const preview = await launch(t, gridArgs, api).result;
  assert.equal(preview.code, 0);
  assert.match(preview.stdout, /DRY RUN/);
  assert.equal(preview.stdout.split('POST ' + placementPath).length - 1, 4);
  const missingBand = await launch(t, ['grid', '--live'], api).result;
  assert.equal(missingBand.code, 1);
  for (const args of [['--max-notional', '30'], ['--max-orders', '3']]) {
    assert.equal((await launch(t, [...gridArgs, ...args, '--live'], api).result).code, 1);
  }
  assert.deepEqual(api.privateCalls, []);
});

test('SIGINT cancels every order of this grid and preserves the pre-existing order', async t => {
  const api = await mock(t);
  let interrupted = false;
  const run = launch(t, [...gridArgs, '--live'], api, true, stdout => {
    if (!interrupted && stdout.includes('Grid active.')) {
      interrupted = true;
      run.child.kill('SIGINT');
    }
  });
  const result = await run.result;
  assert.equal(result.code, 0, result.stderr);
  assert.equal(interrupted, true);
  assert.equal(new Set(api.posted.map(o => o.client_order_id)).size, 4);
  for (const order of api.posted) assert.ok(result.stdout.includes('POST ' + placementPath + ' ' + JSON.stringify(order)));
  assert.deepEqual(api.deleted, ['701', '702', '703', '704']);
  assert.deepEqual([...api.orders.keys()], ['700']);
});

test('SIGTERM during POST waits for its ID and stops further placements', async t => {
  const api = await mock(t, async () => {
    run.child.kill('SIGTERM');
    await sleep(60);
  });
  const run = launch(t, [...gridArgs, '--live'], api);
  assert.equal((await run.result).code, 0);
  assert.deepEqual(api.deleted, ['701']);
  assert.deepEqual([...api.orders.keys()], ['700']);
});

test('lost placement acknowledgement triggers cleanup by the attempted client ID', async t => {
  const api = await mock(t, async count => count === 2 ? 'drop' : undefined);
  const run = await launch(t, [...gridArgs, '--live'], api).result;
  assert.equal(run.code, 1);
  assert.deepEqual(api.deleted, ['701', '702']);
  assert.deepEqual([...api.orders.keys()], ['700']);
});

test('an HTTP 200 cancellation rejection exits non-zero', async t => {
  const api = await mock(t);
  const run = await launch(t, ['order', 'cancel', '--live', '--order-id', 'rejected'], api).result;
  assert.equal(run.code, 1);
  assert.match(run.stderr, /rejected the cancellation/);
});
