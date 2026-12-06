export const INTERACTIVE_WORKBOOK_KIND = 'interactive_workbook' as const;

export type WorkbookPurchase = {
  kind: typeof INTERACTIVE_WORKBOOK_KIND;
  title: string;
  path: string;
};

function clean(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

export function isWorkbookProductTitle(title: string): boolean {
  if (title.length < 18 || title.length > 180) return false;
  if (!title.includes('Interactive Workbook')) return false;
  if (/notes|pdf|download/i.test(title)) return false;
  return /^[A-Za-z0-9][A-Za-z0-9 .,&'+/-]*$/.test(title);
}

export function isWorkbookProductPath(path: string): boolean {
  return /^\/workbooks\/[a-z0-9-]+$/i.test(path) && !path.includes('..');
}

/**
 * A workbook checkout names the product itself. The Zenler course behind it is
 * still the paper's notes course, so the vault name must not be used in the email.
 * Anything that is not this shape is ignored and the notes email stays as it is.
 */
export function readWorkbookPurchase(body: unknown): WorkbookPurchase | null {
  if (!body || typeof body !== 'object') return null;
  const record = body as Record<string, unknown>;
  if (record.productKind !== INTERACTIVE_WORKBOOK_KIND) return null;
  const title = clean(record.productTitle);
  const path = typeof record.productPath === 'string' ? record.productPath.trim() : '';
  if (!isWorkbookProductTitle(title) || !isWorkbookProductPath(path)) return null;
  return { kind: INTERACTIVE_WORKBOOK_KIND, title, path };
}
