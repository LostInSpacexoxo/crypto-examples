// Some exchange responses and CLI parsing errors can echo user-provided text.
function redact(message: string): string {
  const secrets = [process.env.COINBASE_API_KEY, process.env.COINBASE_API_SECRET,
    process.env.COINBASE_API_SECRET?.replaceAll('\\n', '\n')]
    .filter((value): value is string => Boolean(value))
    .sort((a, b) => b.length - a.length);
  for (const secret of secrets) message = message.replaceAll(secret, '[redacted]');
  return message;
}

export function print(message: string) {
  console.log(redact(message));
}

export function warn(message: string) {
  console.error(redact(message));
}

export class InputError extends Error {}

export function errorMessage(error: unknown): string {
  if (error instanceof InputError) return error.message;
  if (typeof error === 'object' && error && 'code' in error) {
    if (typeof error.code === 'number') return `Coinbase request failed (HTTP ${error.code}).`;
    if (typeof error.code === 'string' && /^[A-Z_0-9]+$/.test(error.code)) {
      return `Request or argument error (${error.code}). See --help.`;
    }
  }
  return 'Request failed. Check the arguments, API endpoint and connection.';
}
