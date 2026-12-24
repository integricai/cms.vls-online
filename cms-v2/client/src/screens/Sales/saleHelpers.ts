import type { SaleListItem } from '../../../../shared/types';
import {
  formatDisplayDateTime,
  formatLocalPrice,
  formatPlainAmount,
  formatUsdPlainAmount,
  saleAmountExportLabel,
  saleCourseExportLabel,
  saleListSessionLabel,
} from '../../../../shared/salesFormat';

export function formatMoney(amount: number | null | undefined, currency = 'USD', wholeDollars = false): string {
  if (amount == null || Number.isNaN(amount)) return '—';
  try {
    return new Intl.NumberFormat('en-GB', {
      style: 'currency',
      currency: currency || 'USD',
      maximumFractionDigits: wholeDollars ? 0 : 2,
      minimumFractionDigits: wholeDollars ? 0 : 2,
    }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

export function customerName(sale: SaleListItem): string {
  const name = [sale.customerFirstName, sale.customerLastName].filter(Boolean).join(' ').trim();
  return name || '—';
}

const countryNames = typeof Intl.DisplayNames === 'function'
  ? new Intl.DisplayNames(['en'], { type: 'region' })
  : null;

export function countryLabel(code: string | null | undefined): string {
  const normalized = code?.trim().toUpperCase();
  if (!normalized) return '—';
  if (normalized === 'UNKNOWN') return 'Unknown';
  try {
    const name = countryNames?.of(normalized);
    if (!name || name.toUpperCase() === normalized) return normalized;
    return name;
  } catch {
    return normalized;
  }
}

export function shortProcessorId(id: string | null | undefined): string {
  if (!id) return '—';
  if (id.length <= 22) return id;
  return `${id.slice(0, 12)}…${id.slice(-4)}`;
}

export function processorLabel(sale: SaleListItem): string {
  return sale.provider === 'paypal' ? 'PayPal' : 'Stripe';
}

export function courseTitle(sale: SaleListItem): string {
  if (sale.comboCourseNames?.length) return sale.comboCourseNames.join(', ');
  return sale.courseName || (sale.courseId != null ? `Course #${sale.courseId}` : '—');
}

export function processorPaymentId(sale: SaleListItem): string | null {
  return sale.providerPaymentId ?? sale.stripePaymentIntentId ?? null;
}

export function processorPaymentUrl(sale: SaleListItem): string | null {
  const paymentId = processorPaymentId(sale);
  if (!paymentId) return null;
  if (sale.provider === 'paypal') return `https://www.paypal.com/activity/payment/${paymentId}`;
  return `https://dashboard.stripe.com/payments/${paymentId}`;
}

function csvCell(value: string): string {
  if (/[",\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

/** The sales spreadsheet: same columns as before the redesign. */
export function downloadSales(rows: SaleListItem[], from: string, to: string) {
  const header = [
    'SaleId',
    'Sold at',
    'User Name',
    'User Email',
    'Category',
    'Course',
    'Conversion page',
    'Session',
    'Country',
    'Payment Method',
    'Stripe/PayPal',
    'Amount Paid $',
    'Amount paid',
    'Transaction Fee in $',
    'Net Payment $',
    'StripeId',
  ];
  const lines = rows.map(sale => [
    String(sale.id),
    formatDisplayDateTime(sale.soldAt),
    customerName(sale),
    sale.customerEmail ?? '',
    sale.category,
    saleCourseExportLabel(courseTitle(sale), sale),
    sale.conversionPage ?? '',
    saleListSessionLabel(sale.durationDays, sale.expiryDate, sale.paymentReason, sale.sessionMonth, sale.sessionYear),
    countryLabel(sale.countryCode),
    sale.paymentMethod ?? '',
    processorLabel(sale),
    saleAmountExportLabel(formatUsdPlainAmount(sale.amount, sale.currency), sale.checkoutLines),
    formatLocalPrice(sale),
    formatUsdPlainAmount(sale.processorFee, sale.settlementCurrency || sale.currency),
    formatPlainAmount(sale.netAmount),
    processorPaymentId(sale) ?? '',
  ].map(csvCell).join(','));
  const blob = new Blob([`\uFEFF${header.join(',')}\n${lines.join('\n')}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = from && to ? `sales-${from}-to-${to}.csv` : 'sales-all-time.csv';
  link.click();
  URL.revokeObjectURL(url);
}
