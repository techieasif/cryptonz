import { Decimal } from 'decimal.js';

// Re-export the Decimal class
export { Decimal };

// Configure Decimal.js for financial calculations
Decimal.set({
  precision: 20, // High precision for crypto
  rounding: Decimal.ROUND_DOWN, // Conservative rounding for trading
  toExpNeg: -9, // Don't use exponential notation above this
  toExpPos: 20,
});

/**
 * Parse a string or number to Decimal safely
 */
export function toDecimal(value: string | number | Decimal): Decimal {
  if (value instanceof Decimal) return value;
  return new Decimal(value);
}

/**
 * Format a Decimal to a fixed number of decimal places
 */
export function formatPrice(price: Decimal | string, decimals = 8): string {
  const d = toDecimal(price);
  return d.toFixed(decimals);
}

/**
 * Format a quantity (usually less precision needed)
 */
export function formatQuantity(quantity: Decimal | string, decimals = 6): string {
  const d = toDecimal(quantity);
  return d.toFixed(decimals);
}

/**
 * Convert basis points to decimal multiplier
 * e.g., 15 bps -> 0.0015
 */
export function bpsToDecimal(bps: number): Decimal {
  return new Decimal(bps).div(10000);
}

/**
 * Convert decimal to basis points
 * e.g., 0.0015 -> 15 bps
 */
export function decimalToBps(value: Decimal | number): number {
  const d = toDecimal(value);
  return d.mul(10000).toNumber();
}

/**
 * Calculate percentage difference between two values
 */
export function percentDiff(a: Decimal | string, b: Decimal | string): Decimal {
  const aD = toDecimal(a);
  const bD = toDecimal(b);
  if (aD.isZero()) return new Decimal(0);
  return bD.minus(aD).div(aD).mul(100);
}

/**
 * Check if value is positive
 */
export function isPositive(value: Decimal | string): boolean {
  return toDecimal(value).gt(0);
}

/**
 * Get the minimum of two decimals
 */
export function minDecimal(a: Decimal | string, b: Decimal | string): Decimal {
  const aD = toDecimal(a);
  const bD = toDecimal(b);
  return aD.lt(bD) ? aD : bD;
}

/**
 * Get the maximum of two decimals
 */
export function maxDecimal(a: Decimal | string, b: Decimal | string): Decimal {
  const aD = toDecimal(a);
  const bD = toDecimal(b);
  return aD.gt(bD) ? aD : bD;
}
