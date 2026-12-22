import { InputError } from './output.js';

const power = (places: number) => 10n ** BigInt(places);

// Prices, sizes and caps stay in decimal units until they are formatted for HTX.
export class Decimal {
  private constructor(private readonly units: bigint, private readonly places: number) {}

  static parse(value: string | undefined, field: string): Decimal {
    if (typeof value !== 'string' || value.length > 100 || !/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)) {
      throw new InputError(`${field} requires a non-negative decimal number.`);
    }
    const [whole, fraction = ''] = value.split('.');
    return new Decimal(BigInt(whole + fraction), fraction.length);
  }

  static integer(value: number) {
    return new Decimal(BigInt(value), 0);
  }

  private at(places: number) {
    return this.units * power(places - this.places);
  }

  plus(other: Decimal) {
    const places = Math.max(this.places, other.places);
    return new Decimal(this.at(places) + other.at(places), places);
  }

  minus(other: Decimal) {
    const places = Math.max(this.places, other.places);
    return new Decimal(this.at(places) - other.at(places), places);
  }

  compare(other: Decimal) {
    const difference = this.minus(other).units;
    return difference < 0n ? -1 : difference > 0n ? 1 : 0;
  }

  times(other: Decimal) {
    return new Decimal(this.units * other.units, this.places + other.places);
  }

  // Trading inputs are non-negative, so integer division rounds down to the tick or lot.
  wholeUnits(other: Decimal) {
    if (other.units <= 0n) throw new InputError('Divisor must be positive.');
    return new Decimal(this.units * power(other.places) / (other.units * power(this.places)), 0);
  }

  toString() {
    if (!this.places) return this.units.toString();
    const sign = this.units < 0n ? '-' : '';
    const magnitude = this.units < 0n ? -this.units : this.units;
    const digits = magnitude.toString().padStart(this.places + 1, '0');
    const fraction = digits.slice(-this.places).replace(/0+$/, '');
    return sign + digits.slice(0, -this.places) + (fraction ? '.' + fraction : '');
  }
}

export const zero = Decimal.integer(0);
export const half = Decimal.parse('0.5', 'half');

export function increment(places: number) {
  return Decimal.parse(places ? '0.' + '0'.repeat(places - 1) + '1' : '1', 'Increment');
}

// JSON numbers below 1e-6 can arrive in exponent notation.
export function exchangeDecimal(raw: number | string | undefined, field: string) {
  const value = String(raw);
  const scientific = /^(\d+)(?:\.(\d+))?e-(\d+)$/i.exec(value);
  if (!scientific) return Decimal.parse(value, field);
  const [, whole, fraction = '', exponent] = scientific;
  const places = Number(exponent) - whole.length;
  if (places > 95) throw new InputError(`Invalid ${field} precision.`);
  const digits = whole + fraction;
  return Decimal.parse(places >= 0 ? '0.' + '0'.repeat(places) + digits
    : digits.slice(0, -places) + '.' + digits.slice(-places), field);
}
