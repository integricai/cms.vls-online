import { claimMetaDelivery, finishMetaDelivery, metaDeliveryCounts } from '../models/metaPurchaseDelivery';
import { getPaymentOrder } from '../models/paymentOrder';
import { sendMetaPurchaseConversion } from './metaConversions';
import { META_AUTOMATIC_DELIVERY_WINDOW_MS, MetaDeliveryError, metaRetryDelayMs } from './metaDeliveryPolicy';
import { metaMarketingAllowed } from './metaConsent';

/** Dependencies are injectable so failure/recovery tests never contact Meta or production DB. */
export const metaDeliveryDependencies = {
  claim: claimMetaDelivery, finish: finishMetaDelivery, getOrder: getPaymentOrder,
  send: sendMetaPurchaseConversion, now: () => Date.now(),
};

export async function deliverMetaPurchase(orderId?: number, deps = metaDeliveryDependencies): Promise<'idle' | 'sent' | 'failed' | 'skipped'> {
  const claim = await deps.claim(orderId);
  if (!claim) return 'idle';
  try {
    if (deps.now() - claim.eventTime.getTime() >= META_AUTOMATIC_DELIVERY_WINDOW_MS) {
      await deps.finish(claim, { status: 'expired', error: 'Automatic delivery window elapsed; reconcile before replay' });
      return 'skipped';
    }
    const order = await deps.getOrder(claim.orderId);
    if (!order || order.status !== 'Paid' || !metaMarketingAllowed(order)
      || order.checkoutEnvironment !== 'production' || !Number.isFinite(order.amount) || order.amount <= 0) {
      await deps.finish(claim, { status: 'skipped', error: 'Order is no longer an eligible consented purchase' });
      return 'skipped';
    }
    const result = await deps.send({ ...order, paidAt: claim.eventTime });
    if (!result.sent) throw new MetaDeliveryError(result.reason ?? 'Meta delivery skipped', true);
    await deps.finish(claim, { status: 'sent' });
    return 'sent';
  } catch (error) {
    const retryable = !(error instanceof MetaDeliveryError) || error.retryable;
    // Never persist raw response bodies, tokens, customer details or network URLs.
    const reason = error instanceof MetaDeliveryError ? error.message : 'Meta delivery or acknowledgement failed';
    await deps.finish(claim, {
      status: retryable ? 'retry' : 'blocked', error: reason,
      delayMs: metaRetryDelayMs(claim.attempts),
    });
    console.error('[meta] purchase delivery failed', claim.orderId, reason);
    return 'failed';
  }
}

export async function deliverDueMetaPurchases() {
  const result = { sent: 0, failed: 0, skipped: 0 };
  // Sequential requests are each bounded by 10 seconds; stay below the 60s function limit.
  for (let i = 0; i < 3; i++) {
    const status = await deliverMetaPurchase();
    if (status === 'idle') break;
    result[status]++;
  }
  return { ...result, counts: await metaDeliveryCounts() };
}
