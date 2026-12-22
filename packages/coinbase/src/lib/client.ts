import { option, type Flags } from './args.js';
import { InputError } from './output.js';

function endpoint(values: Flags) {
  let baseUrl: string | undefined;
  if (values['base-url'] !== undefined) {
    let url: URL;
    try {
      url = new URL(option(values, 'base-url'));
    } catch {
      throw new InputError('--base-url requires an absolute URL.');
    }
    const localHttp = url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if ((!localHttp && url.protocol !== 'https:') || url.username || url.password || url.search || url.hash) {
      throw new InputError('Use an HTTPS API base URL or a loopback HTTP mock URL without credentials, query or fragment.');
    }
    baseUrl = url.origin + url.pathname.replace(/\/+$/, '');
  }

  return baseUrl;
}

const network = { timeout: 15_000, maxRedirects: 0 };

async function sdk() {
  // The SDK reads this switch at import time and tracing can print signed headers.
  delete process.env.CBTRACE;
  return import('coinbase-api');
}

export async function connect(values: Flags) {
  const symbol = option(values, 'symbol', 'BTC-USD').toUpperCase();
  if (!/^[A-Z0-9]+-[A-Z0-9]+$/.test(symbol)) throw new InputError('Use a spot symbol such as BTC-USD.');
  const apiKey = values.live ? process.env.COINBASE_API_KEY : undefined;
  const apiSecret = values.live ? process.env.COINBASE_API_SECRET?.replaceAll('\\n', '\n') : undefined;
  if (values.live && (!apiKey?.trim() || !apiSecret?.trim())) {
    throw new InputError('--live requires COINBASE_API_KEY and COINBASE_API_SECRET.');
  }
  const baseUrl = endpoint(values);
  const { CBAdvancedTradeClient } = await sdk();
  const useSandbox = Boolean(values.sandbox || values.testnet);
  const client = new CBAdvancedTradeClient({ apiKey, apiSecret, baseUrl, useSandbox }, network);
  return { client, symbol };
}

export async function connectFunding(values: Flags) {
  const symbol = option(values, 'symbol', 'BTC_USDC-PERPETUAL').toUpperCase();
  if (!/^[A-Z0-9]+(?:_[A-Z0-9]+)?-PERPETUAL$/.test(symbol)) throw new InputError('Use a perpetual symbol such as BTC_USDC-PERPETUAL.');
  const baseUrl = endpoint(values);
  if (values.sandbox || values.testnet) throw new InputError('Global Derivatives funding has no SDK sandbox.');
  const { CBAdvancedTradeGlobalClient } = await sdk();
  const client = new CBAdvancedTradeGlobalClient({ baseUrl }, network);
  return { client, symbol };
}

export type Context = Awaited<ReturnType<typeof connect>>;
