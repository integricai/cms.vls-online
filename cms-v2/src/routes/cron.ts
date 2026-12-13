import { Router, Request, Response } from 'express';
import { uploadDuePurchaseConversions } from '../services/googleAdsConversions';
import { secretEquals } from '../utils/secretEquals';
import { reconcileIncompletePaidOrders } from '../services/payments/fulfillment';
import { expireDueSessionEnrollments } from '../services/sessionAccessExpiry';
import { runCheckoutFollowups } from '../services/checkoutFollowups';
import { runUrlHealthCheck } from '../services/urlHealthCheck';
import { runWebinarEmails } from '../services/webinarService';
import { deliverDueMetaPurchases } from '../services/metaPurchaseDelivery';

const router = Router();

router.get('/meta-purchases', handleMetaPurchases);
router.post('/meta-purchases', handleMetaPurchases);

async function handleMetaPurchases(req: Request, res: Response): Promise<void> {
  if (!cronAuthorized(req)) {
    res.status(401).json({ ok: false, error: 'Unauthorized' });
    return;
  }
  try {
    const result = await deliverDueMetaPurchases();
    res.status(result.failed ? 502 : 200).json({ ok: result.failed === 0, data: result });
  } catch {
    console.error('[meta] purchase worker unavailable');
    res.status(500).json({ ok: false, error: 'Meta purchase worker unavailable' });
  }
}

function cronAuthorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const header = req.get('authorization') ?? '';
  return secretEquals(header, `Bearer ${secret}`);
}

router.get('/google-ads-conversions', handlePurchaseUpload);
router.post('/google-ads-conversions', handlePurchaseUpload);
router.get('/payment-reconciliation', handlePaymentReconciliation);
router.post('/payment-reconciliation', handlePaymentReconciliation);
router.get('/session-expiry', handleSessionExpiry);
router.post('/session-expiry', handleSessionExpiry);
router.get('/checkout-followups', handleCheckoutFollowups);
router.post('/checkout-followups', handleCheckoutFollowups);
router.get('/health-check', handleHealthCheck);
router.post('/health-check', handleHealthCheck);
router.get('/webinar-emails', handleWebinarEmails);
router.post('/webinar-emails', handleWebinarEmails);

async function handleWebinarEmails(req: Request, res: Response): Promise<void> {
  if (!cronAuthorized(req)) {
    res.status(401).json({ ok: false, error: 'Unauthorized' });
    return;
  }

  try {
    const result = await runWebinarEmails();
    const ok = result.failed === 0;
    res.status(ok ? 200 : 502).json({ ok, data: result });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Webinar emails failed';
    console.error('[cron/webinar-emails]', err);
    res.status(500).json({ ok: false, error: message });
  }
}

async function handleHealthCheck(req: Request, res: Response): Promise<void> {
  if (!cronAuthorized(req)) {
    res.status(401).json({ ok: false, error: 'Unauthorized' });
    return;
  }

  try {
    const result = await runUrlHealthCheck();
    res.status(result.errors.length ? 502 : 200).json({ ok: result.errors.length === 0, data: result });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Health check failed';
    console.error('[cron/health-check]', err);
    res.status(500).json({ ok: false, error: message });
  }
}

async function handlePurchaseUpload(req: Request, res: Response): Promise<void> {
  if (!cronAuthorized(req)) {
    res.status(401).json({ ok: false, error: 'Unauthorized' });
    return;
  }

  try {
    const result = await uploadDuePurchaseConversions();
    const ok = result.failed === 0;
    res.status(ok ? 200 : 502).json({ ok, data: result });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Conversion upload failed';
    console.error('[cron/google-ads-conversions]', err);
    res.status(500).json({ ok: false, error: message });
  }
}

async function handleSessionExpiry(req: Request, res: Response): Promise<void> {
  if (!cronAuthorized(req)) {
    res.status(401).json({ ok: false, error: 'Unauthorized' });
    return;
  }

  try {
    const result = await expireDueSessionEnrollments();
    const ok = result.failed === 0;
    res.status(ok ? 200 : 502).json({ ok, data: result });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Session expiry failed';
    console.error('[cron/session-expiry]', err);
    res.status(500).json({ ok: false, error: message });
  }
}

async function handleCheckoutFollowups(req: Request, res: Response): Promise<void> {
  if (!cronAuthorized(req)) {
    res.status(401).json({ ok: false, error: 'Unauthorized' });
    return;
  }

  try {
    const result = await runCheckoutFollowups();
    const ok = result.failed === 0;
    res.status(ok ? 200 : 502).json({ ok, data: result });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Checkout follow-ups failed';
    console.error('[cron/checkout-followups]', err);
    res.status(500).json({ ok: false, error: message });
  }
}

async function handlePaymentReconciliation(req: Request, res: Response): Promise<void> {
  if (!cronAuthorized(req)) {
    res.status(401).json({ ok: false, error: 'Unauthorized' });
    return;
  }

  try {
    const result = await reconcileIncompletePaidOrders();
    const ok = result.failed === 0;
    res.status(ok ? 200 : 502).json({ ok, data: result });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Payment reconciliation failed';
    console.error('[cron/payment-reconciliation]', err);
    res.status(500).json({ ok: false, error: message });
  }
}

export default router;
