import type { PaymentOrder } from '../models/paymentOrder';
import { getGeoPriceById, listActiveGeoPricesByZenlerCourseId } from '../models/courseGeoPrice';
import {
  deferSessionAccessRemoval,
  getPaymentOrder,
  latestCoveringAccessByCourse,
  recordSessionUnenrollFailure,
  updateZenlerEnrollment,
} from '../models/paymentOrder';
import { updateCustomerZenlerUserId } from '../models/customer';
import { getQualificationOfferRuleByQualification } from '../models/qualificationOfferRule';
import { displayedExamSessionForPrice } from './courseDisplayPricing';
import { parseZenlerPlanId } from './zenlerApi';
import { courseAccessUrlForEnrollment, enrollmentStatusBlocksAccessEmail } from './schoolAccess';
import {
  enrollStudentInZenlerCourse,
  unenrollStudentFromZenlerCourse,
  zenlerEnrollmentStatusForCourses,
  zenlerPlanIdForAccessCourse,
} from './zenlerEnrollment';
import {
  clearStudentPassword,
  didStudentChoosePassword,
  markStudentChosePassword,
  readStudentPassword,
} from './studentPassword';
import { cataloguePlanReachesSessionEnd, normalizeExamSession, sessionAccessEndsAt } from '../../shared/sessionAccess';
import { sendErrorAlert } from '../utils/errorAlert';

const RETRYABLE_STATUSES = new Set<string | null>(['pending', 'failed', 'skipped', null, '']);

function zenlerCourseIdsForAccess(order: PaymentOrder): string[] {
  const access = (order.accessZenlerCourseIds ?? [])
    .map((id) => String(id).trim())
    .filter((id) => /^\d+$/.test(id));
  const primary = String(order.zenlerCourseId ?? '').trim();
  const base = access.length ? access : (/^\d+$/.test(primary) ? [primary] : []);
  const upsells = (order.upsellZenlerCourseIds ?? [])
    .map((id) => String(id).trim())
    .filter((id) => /^\d+$/.test(id));
  return Array.from(new Set([...base, ...upsells]));
}

export function orderUsesZenlerAccess(order: PaymentOrder): boolean {
  return zenlerCourseIdsForAccess(order).length > 0;
}

/** Hold the access email only until the first enrolment attempt finishes. */
export function zenlerAccessStillBlockingStudentEmail(order: PaymentOrder): boolean {
  if (!orderUsesZenlerAccess(order)) return false;
  const email = (order.studentEmail ?? order.stripeCustomerEmail)?.trim();
  if (!email) return false;
  return enrollmentStatusBlocksAccessEmail(order.zenlerEnrollmentStatus);
}

async function enrollOrderCourses(order: PaymentOrder) {
  const email = (order.studentEmail ?? order.stripeCustomerEmail)?.trim();
  const courseIds = zenlerCourseIdsForAccess(order);
  if (!email || courseIds.length === 0) {
    return {
      zenlerUserId: null as string | null,
      status: 'failed' as const,
      isNewZenlerUser: false,
      temporaryPassword: null as string | null,
      studentChosePassword: false,
    };
  }

  const session = normalizeExamSession(order.sessionMonth, order.sessionYear);
  const bundlePlanId = !session || cataloguePlanReachesSessionEnd(
    order.durationDays,
    new Date(),
    session.month,
    session.year,
  )
    ? await resolvePlanId(order)
    : undefined;
  const primaryZenlerCourseId = String(order.zenlerCourseId ?? '').trim();
  const upsellIds = new Set(
    (order.upsellZenlerCourseIds ?? [])
      .map((id) => String(id).trim())
      .filter((id) => /^\d+$/.test(id) && id !== primaryZenlerCourseId),
  );
  const chosenPassword = await readStudentPassword(order.id).catch((err: unknown) => {
    console.error('[zenler-enrollment] could not read the chosen password', order.id, err);
    return null;
  });
  let zenlerUserId: string | null = order.zenlerUserId;
  let isNewZenlerUser = false;
  let temporaryPassword: string | null = null;
  let studentChosePassword = false;
  let accountReady = false;
  const statuses: string[] = [];

  for (const zenlerCourseId of courseIds) {
    const ownPlanId = (
      upsellIds.has(zenlerCourseId) || !session
    ) && zenlerCourseId !== primaryZenlerCourseId
      ? await resolvePlanIdForZenlerCourse(order.id, zenlerCourseId)
      : undefined;
    const paperPlanId = !upsellIds.has(zenlerCourseId) && zenlerCourseId !== primaryZenlerCourseId
      ? await resolveComboPaperPlanId(order, zenlerCourseId, session)
      : undefined;
    const planId = zenlerPlanIdForAccessCourse({
      zenlerCourseId,
      primaryZenlerCourseId,
      hasExamSession: session != null,
      bundlePlanId,
      ownPlanId,
      paperPlanId,
      upsell: upsellIds.has(zenlerCourseId),
    });
    const enrollment = await enrollStudentInZenlerCourse({
      email,
      name: order.studentName,
      zenlerCourseId,
      zenlerPlanId: planId,
      password: chosenPassword,
    });
    statuses.push(enrollment.status);
    if (enrollment.zenlerUserId) zenlerUserId = enrollment.zenlerUserId;
    if (enrollment.isNewZenlerUser) {
      isNewZenlerUser = true;
      temporaryPassword = enrollment.temporaryPassword;
    }
    if (enrollment.studentChosePassword) studentChosePassword = true;
    if (enrollment.status.startsWith('enrolled') || enrollment.isNewZenlerUser) accountReady = true;
    if (!enrollment.status.startsWith('enrolled')) {
      console.error('[zenler-enrollment] course enrol failed, continuing with the other courses', {
        orderId: order.id,
        zenlerCourseId,
        status: enrollment.status,
        message: enrollment.message,
      });
    }
  }

  const result = {
    zenlerUserId,
    status: zenlerEnrollmentStatusForCourses(statuses),
    isNewZenlerUser,
    temporaryPassword,
    studentChosePassword,
  };
  await settleChosenPassword(order.id, { accountReady, studentChosePassword });
  return result;
}

async function settleChosenPassword(orderId: number, enrollment: {
  accountReady: boolean;
  studentChosePassword: boolean;
}): Promise<void> {
  try {
    if (enrollment.studentChosePassword) {
      await markStudentChosePassword(orderId);
      return;
    }
    if (enrollment.accountReady) await clearStudentPassword(orderId);
  } catch (err) {
    console.error('[zenler-enrollment] could not clear the stored password', orderId, err);
  }
}

async function resolvePlanId(order: PaymentOrder): Promise<number | undefined> {
  if (!order.coursePriceId) return undefined;
  const price = await getGeoPriceById(order.coursePriceId);
  return parseZenlerPlanId(price?.zenlerPricingCode);
}

/**
 * The published Zenler plan on an added course.
 * Prefer the default price when it has a plan id, otherwise any price that does.
 * A missing id must not be replaced with another course's plan.
 */
async function resolvePlanIdForZenlerCourse(
  orderId: number,
  zenlerCourseId: string,
): Promise<number | undefined> {
  try {
    const course = await listActiveGeoPricesByZenlerCourseId(zenlerCourseId);
    const prices = course?.prices ?? [];
    const withPlan = prices.flatMap((item) => {
      const planId = parseZenlerPlanId(item.zenlerPricingCode);
      return planId == null ? [] : [{ isDefault: item.isDefault, planId }];
    });
    const chosen = withPlan.find((item) => item.isDefault) ?? withPlan[0];
    return chosen?.planId;
  } catch (err) {
    console.error('[zenler-enrollment] could not read the added course plan', orderId, zenlerCourseId, err);
    return undefined;
  }
}

/**
 * The Zenler plan a combo paper was sold on.
 * Newer orders keep the price picked for each paper. Older sitting orders fall back to the
 * paper's price that the course page shows for the order's sitting.
 */
async function resolveComboPaperPlanId(
  order: PaymentOrder,
  zenlerCourseId: string,
  session: { month: number; year: number } | null,
): Promise<number | undefined> {
  try {
    const pickedPriceId = order.comboPaperPriceIds?.[zenlerCourseId];
    if (pickedPriceId) {
      const price = await getGeoPriceById(pickedPriceId);
      if (price && String(price.zenlerCourseId ?? '').trim() === zenlerCourseId) {
        const planId = parseZenlerPlanId(price.zenlerPricingCode);
        if (planId != null) return planId;
      }
    }
    if (!session) return undefined;
    const course = await listActiveGeoPricesByZenlerCourseId(zenlerCourseId);
    if (!course?.prices.length) return undefined;
    const rule = await getQualificationOfferRuleByQualification(course.qualification);
    const match = course.prices.find((price) => {
      const sitting = displayedExamSessionForPrice(course.prices, rule, course.courseId, price.id);
      return sitting?.month === session.month && sitting?.year === session.year;
    });
    return match ? parseZenlerPlanId(match.zenlerPricingCode) ?? undefined : undefined;
  } catch (err) {
    console.error('[zenler-enrollment] could not read the combo paper plan', order.id, zenlerCourseId, err);
    return undefined;
  }
}

export type ZenlerEnrollmentEmailContext = {
  isNewZenlerUser: boolean;
  temporaryPassword: string | null;
  studentChosePassword?: boolean;
  courseAccessUrl: string;
  zenlerEnrollmentStatus: string;
};

export async function enrollmentEmailContextForOrder(
  order: PaymentOrder,
): Promise<ZenlerEnrollmentEmailContext | null> {
  const status = String(order.zenlerEnrollmentStatus ?? '').toLowerCase();
  if (!status.startsWith('enrolled') && !order.zenlerUserCreated) return null;
  return await emailContextFromOrder(order);
}

async function emailContextFromOrder(order: PaymentOrder): Promise<ZenlerEnrollmentEmailContext> {
  const studentChosePassword = order.zenlerUserCreated
    ? await didStudentChoosePassword(order.id).catch(() => false)
    : false;
  return {
    isNewZenlerUser: order.zenlerUserCreated,
    // Retries do not have the original temporary password. A buyer who chose
    // one at checkout is told to sign in with it. Anyone else gets a reset link.
    temporaryPassword: null,
    studentChosePassword,
    courseAccessUrl: courseAccessUrlForEnrollment({
      zenlerEnrollmentStatus: order.zenlerEnrollmentStatus,
      isNewZenlerUser: order.zenlerUserCreated,
    }),
    zenlerEnrollmentStatus: order.zenlerEnrollmentStatus ?? 'enrolled',
  };
}

function emailContextFromEnrollment(enrollment: {
  status: string;
  isNewZenlerUser: boolean;
  temporaryPassword: string | null;
  studentChosePassword?: boolean;
}): ZenlerEnrollmentEmailContext | null {
  const enrolled = String(enrollment.status).startsWith('enrolled');
  if (!enrolled && !enrollment.isNewZenlerUser) return null;
  return {
    isNewZenlerUser: enrollment.isNewZenlerUser,
    temporaryPassword: enrollment.temporaryPassword,
    studentChosePassword: enrollment.studentChosePassword === true,
    courseAccessUrl: courseAccessUrlForEnrollment({
      zenlerEnrollmentStatus: enrollment.status,
      isNewZenlerUser: enrollment.isNewZenlerUser,
    }),
    zenlerEnrollmentStatus: enrollment.status,
  };
}

export type ZenlerEnrollmentEnsureResult = {
  order: PaymentOrder;
  emailContext: ZenlerEnrollmentEmailContext | null;
};

/** A retry after the 15th must not enrol again. Courses already open are unenrolled. */
async function closeEnrollmentIfSessionEnded(order: PaymentOrder): Promise<PaymentOrder | null> {
  const session = normalizeExamSession(order.sessionMonth, order.sessionYear);
  if (!session || sessionAccessEndsAt(session.month, session.year).getTime() > Date.now()) return null;
  await expireZenlerAccessForSessionOrder(order);
  return (await getPaymentOrder(order.id)) ?? order;
}

/** Enroll a paid order in Zenler when webhook or status backfill runs. */
export async function ensureZenlerEnrollmentForPaidOrder(
  order: PaymentOrder,
): Promise<ZenlerEnrollmentEnsureResult> {
  if (order.status !== 'Paid') return { order, emailContext: null };

  const currentStatus = String(order.zenlerEnrollmentStatus ?? '').toLowerCase();
  if (currentStatus.startsWith('enrolled')) {
    return { order, emailContext: await emailContextFromOrder(order) };
  }
  if (!RETRYABLE_STATUSES.has(order.zenlerEnrollmentStatus)) {
    return { order, emailContext: null };
  }

  const email = (order.studentEmail ?? order.stripeCustomerEmail)?.trim();
  if (!email || zenlerCourseIdsForAccess(order).length === 0) {
    return { order, emailContext: null };
  }

  const ended = await closeEnrollmentIfSessionEnded(order);
  if (ended) return { order: ended, emailContext: null };

  const enrollment = await enrollOrderCourses(order);

  await updateZenlerEnrollment(order.id, {
    zenlerUserId: enrollment.zenlerUserId,
    zenlerEnrollmentStatus: enrollment.status,
    zenlerUserCreated: enrollment.isNewZenlerUser,
  });

  if (order.customerId && enrollment.zenlerUserId) {
    await updateCustomerZenlerUserId(order.customerId, enrollment.zenlerUserId);
  }

  const refreshed = (await getPaymentOrder(order.id)) ?? order;
  return { order: refreshed, emailContext: emailContextFromEnrollment(enrollment) };
}

/**
 * After a refund, revoke Zenler access for this order's course only.
 * Best-effort: never throws; records unenrolled / unenroll_failed on the order.
 */
export async function revokeZenlerAccessForRefundedOrder(
  order: PaymentOrder,
): Promise<PaymentOrder> {
  const currentStatus = String(order.zenlerEnrollmentStatus ?? '').toLowerCase();
  if (currentStatus === 'unenrolled') return order;

  const email = (order.studentEmail ?? order.stripeCustomerEmail)?.trim() ?? null;
  const courseIds = zenlerCourseIdsForAccess(order);
  if (courseIds.length === 0) {
    await updateZenlerEnrollment(order.id, {
      zenlerUserId: order.zenlerUserId,
      zenlerEnrollmentStatus: 'unenrolled',
    });
    return (await getPaymentOrder(order.id)) ?? order;
  }

  let zenlerUserId = order.zenlerUserId;
  let aggregateStatus = 'unenrolled';
  for (const zenlerCourseId of courseIds) {
    const result = await unenrollStudentFromZenlerCourse({
      email,
      zenlerUserId,
      zenlerCourseId,
    });
    if (result.zenlerUserId) zenlerUserId = result.zenlerUserId;
    if (result.status === 'unenroll_failed' || result.status === 'skipped') {
      aggregateStatus = 'unenroll_failed';
      console.error('[zenler-unenrollment] refund revoke incomplete', {
        orderId: order.id,
        zenlerCourseId,
        status: result.status,
        message: result.message,
      });
    }
  }

  await updateZenlerEnrollment(order.id, {
    zenlerUserId,
    zenlerEnrollmentStatus: aggregateStatus,
  });

  return (await getPaymentOrder(order.id)) ?? order;
}

export type SessionAccessClose = 'closed' | 'deferred' | 'first_failure' | 'retry_failure' | 'stopped';

/**
 * After the 15th of a purchased sitting, remove school access.
 * A course another paid order still covers is left until that cover ends.
 * Best-effort: a missing Zenler account is treated as already closed.
 */
export async function expireZenlerAccessForSessionOrder(
  order: PaymentOrder,
  deadline = Date.now() + 40_000,
): Promise<SessionAccessClose> {
  const firstAttempt = String(order.zenlerEnrollmentStatus ?? '').toLowerCase() !== 'unenroll_failed';
  const courseIds = zenlerCourseIdsForAccess(order);
  if (courseIds.length === 0) {
    await updateZenlerEnrollment(order.id, {
      zenlerUserId: order.zenlerUserId,
      zenlerEnrollmentStatus: 'expired',
    });
    return 'closed';
  }

  let zenlerUserId = order.zenlerUserId;
  let failed = false;
  let removed = false;
  let stoppedEarly = false;
  let holdUntil: Date | null = null;
  const email = (order.studentEmail ?? order.stripeCustomerEmail)?.trim().toLowerCase() || null;
  const covered = await latestCoveringAccessByCourse({
    orderId: order.id,
    customerId: order.customerId,
    email,
    zenlerCourseIds: courseIds,
  });
  for (const zenlerCourseId of courseIds) {
    const coveredUntil = covered.get(zenlerCourseId) ?? null;
    if (coveredUntil) {
      if (!holdUntil || coveredUntil.getTime() < holdUntil.getTime()) holdUntil = coveredUntil;
      continue;
    }
    if (Date.now() > deadline) {
      stoppedEarly = true;
      break;
    }

    const result = await unenrollStudentFromZenlerCourse({
      email,
      zenlerUserId,
      zenlerCourseId,
    });
    if (result.zenlerUserId) zenlerUserId = result.zenlerUserId;
    if (result.status === 'unenrolled') {
      removed = true;
      continue;
    }
    const nothingToRemove = /email is required|no zenler account/i.test(result.message);
    if (nothingToRemove) continue;
    failed = true;
  }

  if (stoppedEarly && !failed) return 'stopped';

  if (failed) {
    const status = await recordSessionUnenrollFailure(order.id, zenlerUserId);
    if (status === 'unenroll_gave_up') {
      const studentEmail = (order.studentEmail ?? order.stripeCustomerEmail)?.trim() || null;
      await sendErrorAlert({
        area: 'session-expiry',
        explanation: 'Zenler unenroll was tried 8 times. This student still has school access after the 15th.',
        error: new Error(`Unenroll gave up for order ${order.id}`),
        extra: {
          orderId: order.id,
          studentEmail,
          zenlerCourseIds: courseIds,
        },
      }).catch((alertErr) => {
        console.error('[session-expiry] could not send the give-up alert', order.id, alertErr);
      });
    }
    return firstAttempt ? 'first_failure' : 'retry_failure';
  }

  if (holdUntil) {
    await deferSessionAccessRemoval(order.id, zenlerUserId, holdUntil);
    return 'deferred';
  }

  await updateZenlerEnrollment(order.id, {
    zenlerUserId,
    zenlerEnrollmentStatus: removed || courseIds.length === 0 ? 'expired' : 'expire_skipped',
  });
  return 'closed';
}

/** Run enrollment once and return email context (password only on first successful create). */
export async function runZenlerEnrollmentForPaidOrder(
  order: PaymentOrder,
): Promise<{ order: PaymentOrder; emailContext: ZenlerEnrollmentEmailContext | null }> {
  const email = (order.studentEmail ?? order.stripeCustomerEmail)?.trim();
  if (!email || zenlerCourseIdsForAccess(order).length === 0) {
    return { order, emailContext: null };
  }

  const currentStatus = String(order.zenlerEnrollmentStatus ?? '').toLowerCase();
  if (currentStatus.startsWith('enrolled')) {
    return { order, emailContext: await emailContextFromOrder(order) };
  }

  const ended = await closeEnrollmentIfSessionEnded(order);
  if (ended) return { order: ended, emailContext: null };

  const enrollment = await enrollOrderCourses(order);

  await updateZenlerEnrollment(order.id, {
    zenlerUserId: enrollment.zenlerUserId,
    zenlerEnrollmentStatus: enrollment.status,
    zenlerUserCreated: enrollment.isNewZenlerUser,
  });

  if (order.customerId && enrollment.zenlerUserId) {
    await updateCustomerZenlerUserId(order.customerId, enrollment.zenlerUserId);
  }

  const refreshed = (await getPaymentOrder(order.id)) ?? order;
  return { order: refreshed, emailContext: emailContextFromEnrollment(enrollment) };
}
