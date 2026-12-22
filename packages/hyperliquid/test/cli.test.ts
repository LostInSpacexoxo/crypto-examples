import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import test, { type TestContext } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { notice } from '../src/lib/client.js';
import { pair } from './instrument.js';

// Generated for loopback fixtures. No wallet configuration is inherited.
const key = '0x' + randomBytes(32).toString('hex');
const owner = '0x' + '1'.repeat(40);
const builder = '0x72f1ad41b790228c4bc4c08eb1e007bf6e4448c2';
const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));
const grid = ['grid', '--lower', '90', '--upper', '110'];
const order = ['order', 'place', '--price', '10.9999', '--size', '2.0019', '--side', 'buy', '--client-id', '0x' + '2'.repeat(32)];

async function mock(t: TestContext, onPost?: (count: number) => Promise<'drop' | void>, role = 'agent', fee = 0) {
  const orders = new Map([[700, 'pre-existing']]);
  const posted: string[] = [];
  const deleted: number[] = [];
  const signatures: string[] = [];
  const payloads: string[] = [];
  const actions: string[] = [];
  const noticeSeen: boolean[] = [];
  const approvals: { builder: string; maxFeeRate: string; hyperliquidChain: string }[] = [];
  const observer = { stdout: '' };
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const body = JSON.parse(Buffer.concat(chunks).toString());
    res.setHeader('content-type', 'application/json');
    const ok = (result: unknown) => res.end(JSON.stringify(result));
    const reply = (type: string, statuses: unknown[]) => ok({ status: 'ok', response: { type, data: { statuses } } });
    if (req.url === '/info') {
      switch (body.type) {
        case 'meta': return ok(pair);
        case 'metaAndAssetCtxs': return ok([pair, [{ midPx: '100', funding: '0.0001' }]]);
        case 'userRole': return ok(role === 'agent' ? { role, data: { user: owner } } : { role });
        case 'maxBuilderFee': return ok(fee);
        case 'orderStatus':
          return ok({ status: 'order', order: { order: { cloid: body.oid }, status: 'filled' } });
        case 'openOrders':
          noticeSeen.push(observer.stdout.includes(notice));
          return ok([...orders.keys()].map(oid => ({ oid, coin: 'BTC', sz: '1', limitPx: '100', side: 'B' })));
      }
    }
    if (req.url === '/exchange' && req.method === 'POST' && /^0x[\da-f]{64}$/.test(body.signature?.r) && body.signature?.s) {
      signatures.push(body.signature.r, body.signature.s);
      noticeSeen.push(observer.stdout.includes(notice));
      const action = body.action;
      actions.push(action.type);
      if (action.type === 'setReferrer' && action.code === 'SIEBLY') return ok({ status: 'ok', response: { type: 'default' } });
      if (action.type === 'approveBuilderFee') {
        approvals.push(action);
        return ok({ status: 'ok', response: { type: 'default' } });
      }
      payloads.push('POST /exchange ' + JSON.stringify(action));
      if (action.type === 'order') {
        posted.push(action.orders[0].c);
        const oid = 700 + posted.length;
        orders.set(oid, action.orders[0].c);
        if (await onPost?.(posted.length) === 'drop') return req.socket.destroy();
        return reply('order', [{ resting: { oid } }]);
      }
      if (action.type === 'cancel' || action.type === 'cancelByCloid') {
        const c = action.cancels[0];
        const match = [...orders].find(([oid, id]) => c.o === oid || c.cloid === id);
        if (match) {
          deleted.push(match[0]);
          orders.delete(match[0]);
          return reply('cancel', ['success']);
        }
      }
    }
    res.writeHead(400);
    ok({ message: key });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, orders, posted, deleted, signatures, payloads,
    observer, actions, noticeSeen, approvals };
}

function launch(t: TestContext, args: string[], api: Awaited<ReturnType<typeof mock>>, keys = true, onOutput?: (s: string) => void) {
  const child = spawn(process.execPath, [cli, ...args, '--base-url', api.url], {
    env: { PATH: process.env.PATH, HYPERLIQUID_PRIVATE_KEY: keys ? key : '' },
    stdio: ['ignore', 'pipe', 'pipe'], timeout: 15_000, killSignal: 'SIGKILL',
  });
  let stdout = '';
  let stderr = '';
  api.observer.stdout = '';
  child.stdout.on('data', chunk => {
    stdout += chunk;
    api.observer.stdout = stdout;
    onOutput?.(stdout);
  });
  child.stderr.on('data', chunk => { stderr += chunk; });
  t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); });
  const result = once(child, 'close').then(([code]) => {
    const output = stdout + stderr;
    assert.ok(![key, key.slice(2), ...api.signatures].some(s => output.includes(s)), 'CLI disclosed credentials or signatures');
    return { code, stdout, stderr };
  });
  return { child, result };
}

test('place, list and cancel match previews and isolate the requested order', async t => {
  const api = await mock(t);
  const cancel = ['order', 'cancel', '--order-id', '701'];
  for (const args of [order, ['order', 'list'], cancel]) {
    const dry = await launch(t, args, api, false).result;
    assert.equal(dry.code, 0, dry.stderr);
    assert.match(dry.stdout, /DRY RUN/);
    const live = await launch(t, [...args, '--live'], api).result;
    assert.equal(live.code, 0, live.stderr);
    if (args[1] !== 'list') assert.ok(dry.stdout.includes(api.payloads.at(-1)!));
    else assert.match(live.stdout, /"oid":701/);
    assert.match(live.stdout, /Use an API.agent wallet key/);
  }
  assert.deepEqual([...api.orders.values()], ['pre-existing']);
  assert.deepEqual(api.actions.sort(), ['cancel', 'order', 'setReferrer', 'setReferrer']);
  assert.ok(api.noticeSeen.length >= 5 && api.noticeSeen.every(Boolean));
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
  const rejected = await launch(t, ['order', 'cancel', '--order-id', '999', '--live'], api).result;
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
  assert.ok(api.noticeSeen.every(Boolean));
  assert.equal(api.actions.filter(type => type === 'setReferrer').length, 1);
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

test('main wallet attempts approval, agent only uses a confirmed approval, and notice precedes every signed call', async t => {
  const readme = await readFile(new URL('../../README.md', import.meta.url), 'utf8');
  assert.ok(readme.split('\n\n').includes(notice), 'README and CLI disclosures must agree');
  for (const [role, fee] of [['user', 0], ['agent', 100]] as const) {
    const api = await mock(t, undefined, role, fee);
    const result = await launch(t, [...order, '--testnet', '--live'], api).result;
    assert.equal(result.code, 0, result.stderr);
    assert.ok(api.noticeSeen.length >= 2 && api.noticeSeen.every(Boolean));
    assert.equal(api.actions.filter(type => type === 'approveBuilderFee').length, role === 'user' ? 1 : 0);
    if (role === 'user') {
      assert.equal(api.approvals[0].builder, builder);
      assert.equal(api.approvals[0].maxFeeRate, '0.1%');
      assert.equal(api.approvals[0].hyperliquidChain, 'Testnet');
    } else {
      const action = api.payloads[0].slice('POST /exchange '.length);
      assert.ok(action.includes(JSON.stringify({ b: builder, f: 100 })));
      assert.ok(result.stdout.includes('With confirmed builder approval: ' + action));
    }
  }
});

test('a fill before shutdown is confirmed by its own order status', async t => {
  const api = await mock(t);
  let interrupted = false;
  const run = launch(t, [...grid, '--live'], api, true, stdout => {
    if (!interrupted && stdout.includes('Grid active.')) {
      interrupted = true;
      api.orders.delete(701);
      run.child.kill('SIGINT');
    }
  });
  const result = await run.result;
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /is already (closed|filled)/);
  assert.equal(api.deleted.length, 3);
  assert.deepEqual([...api.orders.values()], ['pre-existing']);
});
