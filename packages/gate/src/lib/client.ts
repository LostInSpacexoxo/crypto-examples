import type { RestClient } from 'gateio-api';
import { option, type Flags } from './args.js';
import { InputError } from './output.js';

export interface Context {
  client: RestClient;
  symbol: string;
}

export async function connect(values: Flags): Promise<Context> {
  const symbol = option(values, 'symbol', 'BTC_USDT').toUpperCase();
  if (!/^[A-Z0-9]+_[A-Z0-9]+$/.test(symbol)) throw new InputError('Use a symbol such as BTC_USDT.');
  const apiKey = values.live ? process.env.GATE_API_KEY : undefined;
  const apiSecret = values.live ? process.env.GATE_API_SECRET : undefined;
  if (values.live && (!apiKey?.trim() || !apiSecret?.trim())) {
    throw new InputError('--live requires both GATE_API_KEY and GATE_API_SECRET.');
  }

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
    baseUrl = url.origin + (url.pathname === '/' ? '/api/v4' : url.pathname.replace(/\/+$/, ''));
  }

  // The SDK reads this switch at import time and tracing can print signed headers.
  delete process.env.GATETRACE;
  const { RestClient } = await import('gateio-api');
  const client = new RestClient({ apiKey, apiSecret, baseUrl, useTestnet: values.testnet === true },
    { timeout: 15_000, maxRedirects: 0 });
  return { client, symbol };
}
