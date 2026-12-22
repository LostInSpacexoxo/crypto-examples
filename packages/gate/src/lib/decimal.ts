import { InputError } from './output.js';

const power = (places: number) => 10n ** BigInt(places);

// Prices, sizes and caps stay in decimal units until they are formatted for Gate.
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
  dividedBy(other: Decimal, places: number) {
    if (other.units <= 0n) throw new InputError('Divisor must be positive.');
    return new Decimal(this.units * power(other.places + places) / (other.units * power(this.places)), places);
  }

  floor(places: number) {
    if (places >= this.places) return this;
    return new Decimal(this.units / power(this.places - places), places);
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
