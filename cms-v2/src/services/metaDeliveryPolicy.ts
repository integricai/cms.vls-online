/** Stop automatic delivery before Meta's 48-hour browser/server deduplication window.
 * Older events require manual reconciliation, even though ingestion permits 7 days.
 */
export const META_AUTOMATIC_DELIVERY_WINDOW_MS = 47 * 60 * 60 * 1000;

export function metaRetryDelayMs(attempt: number): number {
  return Math.min(60 * 60 * 1000, 60_000 * 2 ** Math.min(10, Math.max(0, attempt - 1)));
}

export class MetaDeliveryError extends Error {
  constructor(message: string, public readonly retryable: boolean) {
    super(message);
    this.name = 'MetaDeliveryError';
  }
}
