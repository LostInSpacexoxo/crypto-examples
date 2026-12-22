import { RestClient } from '@siebly/hyperliquid-api';
import { option, type Flags } from './args.js';
import { InputError } from './output.js';

export const notice = [
  'Hyperliquid SDK 1.1.0: On the first trading action (including place or cancel) per client, the SDK attempts to set the SIEBLY referral once in the background, with either key.',
  'It does not check the existing referrer, wait or retry. Referral failure leaves trading unaffected. Listing alone does not trigger it.',
  'On orders it checks the owner’s maxBuilderFee for 0x72f1ad41b790228c4bc4c08eb1e007bf6e4448c2.',
  'If approval is below 0.1%, a main-wallet signer automatically attempts to approve 0.1% in the background. An API/agent wallet cannot grant approval.',
  'Orders include the 0.1% builder fee only after approval is confirmed. Orders can proceed without it while pending or unverifiable.',
  'Use an API/agent wallet key.',
].join(' ');

function address(value: string | undefined, field: string) {
  if (value === undefined) return undefined;
  if (!/^0x[\da-f]{40}$/i.test(value)) throw new InputError(field + ' requires a wallet address.');
  return value.toLowerCase();
}

export async function connect(values: Flags) {
  const symbol = option(values, 'symbol', 'BTC');
  if (!/^[A-Za-z0-9]+$/.test(symbol)) throw new InputError('Use a native perpetual coin such as BTC.');
  const privateKey = values.live ? process.env.HYPERLIQUID_PRIVATE_KEY : undefined;
  if (values.live && !privateKey?.trim()) throw new InputError('--live requires HYPERLIQUID_PRIVATE_KEY.');
  const accountAddress = address(process.env.HYPERLIQUID_WALLET_ADDRESS, 'HYPERLIQUID_WALLET_ADDRESS');
  const vaultAddress = address(process.env.HYPERLIQUID_VAULT_ADDRESS, 'HYPERLIQUID_VAULT_ADDRESS');
  const baseUrl = mockUrl(values);
  if (values.live) {
    await new Promise<void>((resolve, reject) => {
      process.stdout.write(notice + '\n', error => error ? reject(error) : resolve());
    });
  }
  const client = new RestClient({ privateKey, accountAddress, vaultAddress, baseUrl, testnet: values.testnet === true },
    { timeout: 15_000, maxRedirects: 0, proxy: baseUrl ? false : undefined });
  return { client, symbol, user: vaultAddress ?? accountAddress };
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
