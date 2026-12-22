import { option, type Flags } from './args.js';
import { InputError } from './output.js';

function endpoint(values: Flags) {
  if (values.testnet) throw new InputError('The HTX SDK has no testnet option. Use --base-url with a local mock.');
  return mockUrl(values);
}

async function sdk() {
  delete process.env.HTXTRACE;
  return import('@siebly/htx-api');
}

function network(baseUrl?: string) {
  return { timeout: 15_000, maxRedirects: 0, proxy: baseUrl ? false as const : undefined };
}

export async function connect(values: Flags) {
  const symbol = option(values, 'symbol', 'btcusdt').toLowerCase();
  if (!/^[a-z0-9]+$/.test(symbol)) throw new InputError('Use a spot symbol such as btcusdt.');
  const apiKey = values.live ? process.env.HTX_API_KEY : undefined;
  const apiSecret = values.live ? process.env.HTX_API_SECRET : undefined;
  if (values.live && (!apiKey?.trim() || !apiSecret?.trim())) throw new InputError('--live requires HTX_API_KEY and HTX_API_SECRET.');
  const baseUrl = endpoint(values);
  const { SpotClient } = await sdk();
  return { client: new SpotClient({ apiKey, apiSecret, baseUrl }, network(baseUrl)), symbol };
}

export async function connectFunding(values: Flags) {
  const symbol = option(values, 'symbol', 'BTC-USDT').toUpperCase();
  if (!/^[A-Z0-9]+-USDT$/.test(symbol)) throw new InputError('Use a perpetual symbol such as BTC-USDT.');
  const baseUrl = endpoint(values);
  const { FuturesClient } = await sdk();
  return { client: new FuturesClient({ baseUrl }, network(baseUrl)), symbol };
}

function mockUrl(values: Flags) {
  if (values['base-url'] === undefined) return undefined;
  const raw = option(values, 'base-url');
  if (!URL.canParse(raw)) throw new InputError('--base-url requires a loopback mock URL.');
  const url = new URL(raw);
  if (!['http:', 'https:'].includes(url.protocol) || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    || url.username || url.password || url.search || url.hash) throw new InputError('--base-url requires a loopback mock URL.');
  return url.href.replace(/\/+$/, '');
}

export type Context = Awaited<ReturnType<typeof connect>>;
