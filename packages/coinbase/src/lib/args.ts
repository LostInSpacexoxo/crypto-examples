import { parseArgs, type ParseArgsConfig } from 'node:util';
import { Decimal } from './decimal.js';
import { InputError } from './output.js';

export function flags(args: string[], strings: string[] = [], booleans: string[] = []) {
  const options: NonNullable<ParseArgsConfig['options']> = {};
  for (const name of ['symbol', 'base-url', ...strings]) options[name] = { type: 'string' };
  for (const name of ['sandbox', 'testnet', ...booleans]) options[name] = { type: 'boolean' };
  try {
    return parseArgs({ args, options, strict: true }).values;
  } catch (error) {
    throw new InputError(error instanceof Error ? error.message : 'Invalid command options.');
  }
}

export type Flags = ReturnType<typeof flags>;

export function option(values: Flags, name: string, fallback?: string) {
  const value = values[name];
  if (typeof value === 'string') return value;
  if (fallback !== undefined) return fallback;
  throw new InputError(`Missing --${name}. See --help.`);
}

export function integer(values: Flags, name: string, fallback: number) {
  const raw = option(values, name, String(fallback));
  const value = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(value) || value <= 0) {
    throw new InputError(`--${name} requires a positive integer.`);
  }
  return value;
}

export function decimalOption(values: Flags, name: string) {
  return values[name] === undefined ? undefined : Decimal.parse(option(values, name), '--' + name);
}
