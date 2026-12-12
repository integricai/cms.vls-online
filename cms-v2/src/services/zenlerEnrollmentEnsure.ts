import type { PaymentOrder } from '../models/paymentOrder';
import { getGeoPriceById, listActiveGeoPricesByZenlerCourseId } from '../models/courseGeoPrice';
import {
  getPaymentOrder,
  updateZenlerEnrollment,
} from '../models/paymentOrder';
import { updateCustomerZenlerUserId } from '../models/customer';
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

  const bundlePlanId = await resolvePlanId(order);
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
    const ownPlanId = zenlerCourseId !== primaryZenlerCourseId
      ? await resolvePlanIdForZenlerCourse(order.id, zenlerCourseId)
      : undefined;
    const planId = zenlerPlanIdForAccessCourse({
      zenlerCourseId,
      primaryZenlerCourseId,
      hasExamSession: false,
      bundlePlanId,
      ownPlanId,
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
