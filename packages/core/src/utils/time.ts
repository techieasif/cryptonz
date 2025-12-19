/**
 * Get current Unix timestamp in milliseconds
 */
export function nowMs(): number {
  return Date.now();
}

/**
 * Get current Unix timestamp in seconds
 */
export function nowSec(): number {
  return Math.floor(Date.now() / 1000);
}

/**
 * Check if a timestamp is stale (older than maxAgeMs)
 */
export function isStale(timestampMs: number, maxAgeMs: number): boolean {
  return nowMs() - timestampMs > maxAgeMs;
}

/**
 * Calculate age of a timestamp in milliseconds
 */
export function ageMs(timestampMs: number): number {
  return nowMs() - timestampMs;
}

/**
 * Format duration in milliseconds to human readable string
 */
export function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  if (ms < 3600000) return `${(ms / 60000).toFixed(1)}m`;
  return `${(ms / 3600000).toFixed(1)}h`;
}

/**
 * Create a deadline timestamp
 */
export function deadline(timeoutMs: number): number {
  return nowMs() + timeoutMs;
}

/**
 * Check if deadline has passed
 */
export function isPastDeadline(deadlineMs: number): boolean {
  return nowMs() > deadlineMs;
}

/**
 * Get start of current day (UTC)
 */
export function startOfDayUtc(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/**
 * Get start of current hour (UTC)
 */
export function startOfHourUtc(): Date {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), now.getUTCHours())
  );
}
