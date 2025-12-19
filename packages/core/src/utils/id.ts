import { randomBytes } from 'crypto';

/**
 * Generate a unique opportunity ID
 * Format: opp_<timestamp>_<random>
 */
export function generateOpportunityId(): string {
  const timestamp = Date.now().toString(36);
  const random = randomBytes(4).toString('hex');
  return `opp_${timestamp}_${random}`;
}

/**
 * Generate a unique trade ID
 * Format: trd_<timestamp>_<random>
 */
export function generateTradeId(): string {
  const timestamp = Date.now().toString(36);
  const random = randomBytes(4).toString('hex');
  return `trd_${timestamp}_${random}`;
}

/**
 * Generate a client order ID
 * Format: <exchange>_<side>_<random>
 */
export function generateClientOrderId(exchange: string, side: 'buy' | 'sell'): string {
  const random = randomBytes(6).toString('hex');
  return `${exchange}_${side}_${random}`;
}

/**
 * Generate a generic UUID v4
 */
export function generateUuid(): string {
  const bytes = randomBytes(16);
  // Set version (4) and variant (RFC4122)
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;

  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
