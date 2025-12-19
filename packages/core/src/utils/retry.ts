import { createChildLogger } from './logger.js';

const logger = createChildLogger('retry');

export interface RetryOptions {
  maxAttempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
  backoffMultiplier: number;
  retryableErrors?: (error: Error) => boolean;
}

const defaultOptions: RetryOptions = {
  maxAttempts: 3,
  baseDelayMs: 1000,
  maxDelayMs: 30000,
  backoffMultiplier: 2,
};

/**
 * Sleep for a given number of milliseconds
 */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Calculate delay with exponential backoff and jitter
 */
export function calculateBackoffDelay(
  attempt: number,
  baseDelayMs: number,
  maxDelayMs: number,
  multiplier: number
): number {
  const exponentialDelay = baseDelayMs * Math.pow(multiplier, attempt - 1);
  const cappedDelay = Math.min(exponentialDelay, maxDelayMs);
  // Add jitter (±10%)
  const jitter = cappedDelay * 0.1 * (Math.random() * 2 - 1);
  return Math.round(cappedDelay + jitter);
}

/**
 * Retry a function with exponential backoff
 */
export async function retry<T>(
  fn: () => Promise<T>,
  options: Partial<RetryOptions> = {}
): Promise<T> {
  const opts = { ...defaultOptions, ...options };
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= opts.maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));

      // Check if error is retryable
      if (opts.retryableErrors && !opts.retryableErrors(lastError)) {
        throw lastError;
      }

      if (attempt < opts.maxAttempts) {
        const delay = calculateBackoffDelay(
          attempt,
          opts.baseDelayMs,
          opts.maxDelayMs,
          opts.backoffMultiplier
        );

        logger.warn(
          { attempt, maxAttempts: opts.maxAttempts, delayMs: delay, error: lastError.message },
          'Retrying after failure'
        );

        await sleep(delay);
      }
    }
  }

  throw lastError;
}

/**
 * Common retryable error patterns
 */
export function isNetworkError(error: Error): boolean {
  const networkErrors = [
    'ECONNREFUSED',
    'ECONNRESET',
    'ETIMEDOUT',
    'ENOTFOUND',
    'EAI_AGAIN',
    'socket hang up',
    'network',
  ];
  return networkErrors.some(
    (e) => error.message.toLowerCase().includes(e.toLowerCase()) || error.name.includes(e)
  );
}

/**
 * Check if it's a rate limit error (HTTP 429)
 */
export function isRateLimitError(error: Error): boolean {
  return (
    error.message.includes('429') ||
    error.message.toLowerCase().includes('rate limit') ||
    error.message.toLowerCase().includes('too many requests')
  );
}
