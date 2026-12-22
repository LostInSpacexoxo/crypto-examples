import { option, type Flags } from './args.js';
import { InputError } from './output.js';

function endpoint(values: Flags) {
  if (values.testnet || values.sandbox) throw new InputError('KuCoin has no SDK testnet. Use --base-url with a loopback mock.');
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
  delete process.env.KUCOINTRACE;
  return import('kucoin-api');
}

export async function connect(values: Flags) {
  const symbol = option(values, 'symbol', 'BTC-USDT').toUpperCase();
  if (!/^[A-Z0-9]+-[A-Z0-9]+$/.test(symbol)) throw new InputError('Use a spot symbol such as BTC-USDT.');
  const apiKey = values.live ? process.env.KUCOIN_API_KEY : undefined;
  const apiSecret = values.live ? process.env.KUCOIN_API_SECRET : undefined;
  const apiPassphrase = values.live ? process.env.KUCOIN_API_PASSPHRASE : undefined;
  if (values.live && (!apiKey?.trim() || !apiSecret?.trim() || !apiPassphrase?.trim())) {
    throw new InputError('--live requires KUCOIN_API_KEY and KUCOIN_API_SECRET and KUCOIN_API_PASSPHRASE.');
  }
  const baseUrl = endpoint(values);
  const { SpotClient } = await sdk();
  const client = new SpotClient({ apiKey, apiSecret, apiPassphrase, baseUrl }, network);
  return { client, symbol };
}

export async function connectFunding(values: Flags) {
  const symbol = option(values, 'symbol', 'XBTUSDTM').toUpperCase();
  if (!/^[A-Z0-9]+M$/.test(symbol)) throw new InputError('Use a perpetual symbol such as XBTUSDTM.');
  const baseUrl = endpoint(values);
  const { FuturesClient } = await sdk();
  const client = new FuturesClient({ baseUrl }, network);
  return { client, symbol };
}

export type Context = Awaited<ReturnType<typeof connect>>;
