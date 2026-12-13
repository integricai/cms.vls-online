/**
 * Zenler user create/find + course enrollment after successful payment,
 * and course unenrollment after refund.
 */

import { randomBytes } from 'crypto';
import { splitStudentName } from '../models/customer';
import {
  createZenlerStudent,
  enrollZenlerUserInCourse,
  findZenlerUserByEmail,
  isStudentEnrolledInCourse,
  unenrollZenlerUserFromCourse,
  zenlerCredentialsConfigured,
} from './zenlerApi';

export interface ZenlerEnrollmentInput {
  email: string;
  name: string | null;
  zenlerCourseId: string;
  zenlerPlanId?: number | null;
  /** Set only for a buyer who does not already have a school account. */
  password?: string | null;
  /** Staging checkout repeats a one-word name. Live leaves the last name empty. */
}

export interface ZenlerEnrollmentResult {
  zenlerUserId: string | null;
  status: 'enrolled' | 'enrolled_new' | 'pending' | 'failed' | 'skipped';
  isNewZenlerUser: boolean;
  temporaryPassword: string | null;
  studentChosePassword: boolean;
  message: string;
}

export interface ZenlerUnenrollmentInput {
  email?: string | null;
  zenlerUserId?: string | null;
  zenlerCourseId: string;
}

export interface ZenlerUnenrollmentResult {
  zenlerUserId: string | null;
  status: 'unenrolled' | 'unenroll_failed' | 'skipped';
  message: string;
}

function generateTemporaryPassword(): string {
  return randomBytes(12).toString('base64url');
}

/** A chosen password is used as-is. Otherwise Zenler still requires one, so we generate it. */
export function passwordForNewZenlerAccount(chosen: string | null | undefined): {
  password: string;
  studentChosePassword: boolean;
  temporaryPassword: string | null;
} {
  if (chosen) {
    return { password: chosen, studentChosePassword: true, temporaryPassword: null };
  }
  const password = generateTemporaryPassword();
  return { password, studentChosePassword: false, temporaryPassword: password };
}

function enrollmentStatusFromExisting(isNewUser: boolean): 'enrolled' | 'enrolled_new' {
  return isNewUser ? 'enrolled_new' : 'enrolled';
}

/** Zenler says the student is already on the course. That is a successful enrol. */
export function zenlerAlreadyEnrolledMessage(message: string): boolean {
  return /already enrolled/i.test(message);
}

/**
 * Notes papers have no exam sitting, so each one is enrolled on its own Zenler plan.
 * A sitting combo paper is enrolled on the plan of the price it was charged on (paperPlanId).
 * The combo shell's plan belongs to another Zenler course and sitting, so a sitting paper never gets it.
 * An upsell is a different course: it must never be enrolled on the purchased course's plan.
 */
export function zenlerPlanIdForAccessCourse(input: {
  zenlerCourseId: string;
  primaryZenlerCourseId: string;
  hasExamSession: boolean;
  bundlePlanId: number | undefined;
  ownPlanId: number | undefined;
  /** Plan of the price picked for this paper, or of the paper's price for the order's sitting. */
  paperPlanId?: number | undefined;
  upsell?: boolean;
}): number | undefined {
  const positive = (id: number | undefined) => (id != null && id > 0 ? id : undefined);
  if (input.upsell) return positive(input.ownPlanId);
  const courseId = input.zenlerCourseId.trim();
  const primary = input.primaryZenlerCourseId.trim();
  if (courseId === primary) return input.bundlePlanId;
  const paperPlanId = positive(input.paperPlanId);
  if (paperPlanId) return paperPlanId;
  if (!input.hasExamSession) return positive(input.ownPlanId) ?? input.bundlePlanId;
  return undefined;
}

/** A failed paper stays retryable. Papers that enrolled are skipped on the next attempt. */
export function zenlerEnrollmentStatusForCourses(statuses: string[]): string {
  if (statuses.length === 0) return 'failed';
  const failures = statuses.filter((status) => !status.startsWith('enrolled'));
  if (failures.length === 0) {
    const last = statuses[statuses.length - 1] ?? 'enrolled';
    return last.startsWith('enrolled') ? last : 'enrolled';
  }
  return failures[failures.length - 1] ?? 'failed';
}

/** Zenler rejects a new account when the last name is blank. */
export function zenlerStudentNames(
  name: string | null | undefined,
  email: string,
): { firstName: string; lastName: string } {
  const split = splitStudentName(name);
  const localPart = email.split('@')[0]?.trim() || 'Student';
  return {
    firstName: split.firstName?.trim() || localPart || 'Student',
    lastName: split.lastName?.trim() || 'Student',
  };
}

export async function enrollStudentInZenlerCourse(
  input: ZenlerEnrollmentInput,
): Promise<ZenlerEnrollmentResult> {
  if (!zenlerCredentialsConfigured()) {
    return {
      zenlerUserId: null,
      status: 'skipped',
      isNewZenlerUser: false,
      temporaryPassword: null,
      studentChosePassword: false,
      message: 'Zenler API credentials are not configured',
    };
  }

  const email = input.email.trim().toLowerCase();
  if (!email) {
    return {
      zenlerUserId: null,
      status: 'failed',
      isNewZenlerUser: false,
      temporaryPassword: null,
      studentChosePassword: false,
      message: 'Student email is required for Zenler enrollment',
    };
  }

  const planId = input.zenlerPlanId != null && input.zenlerPlanId > 0
    ? input.zenlerPlanId
    : undefined;

  let zenlerUserId: string | null = null;
  let isNewZenlerUser = false;
  let temporaryPassword: string | null = null;
  let studentChosePassword = false;

  try {
    let existingUser = await findZenlerUserByEmail(email);

    if (!existingUser) {
      const names = zenlerStudentNames(input.name, email);
      const chosen = passwordForNewZenlerAccount(input.password);
      temporaryPassword = chosen.temporaryPassword;
      studentChosePassword = chosen.studentChosePassword;
      try {
        existingUser = await createZenlerStudent({
          email,
          firstName: names.firstName,
          lastName: names.lastName,
          password: chosen.password,
        });
        isNewZenlerUser = true;
      } catch (createError) {
        const recovered = await findZenlerUserByEmail(email).catch(() => null);
        if (!recovered?.id) throw createError;
        existingUser = recovered;
        temporaryPassword = null;
        studentChosePassword = false;
      }
    }

    zenlerUserId = existingUser.id;
    // The roster report for some workbook courses returns an HTML error page.
    // That is not an enrolment result, so the enrol request still goes out.
    let alreadyEnrolled = false;
    try {
      alreadyEnrolled = await isStudentEnrolledInCourse({
        zenlerUserId,
        email,
        zenlerCourseId: input.zenlerCourseId,
      });
    } catch (reportError) {
      const reportMessage = reportError instanceof Error ? reportError.message : String(reportError);
      console.error('[zenler-enrollment] enrolment report unavailable, enrolling anyway', {
        email,
        zenlerCourseId: input.zenlerCourseId,
        message: reportMessage,
      });
    }

    if (!alreadyEnrolled) {
      try {
        await enrollZenlerUserInCourse({
          zenlerUserId,
          zenlerCourseId: input.zenlerCourseId,
          planId,
        });
      } catch (enrollError) {
        const enrollMessage = enrollError instanceof Error ? enrollError.message : String(enrollError);
        if (!zenlerAlreadyEnrolledMessage(enrollMessage)) throw enrollError;
        alreadyEnrolled = true;
      }
    }

    return {
      zenlerUserId,
      status: enrollmentStatusFromExisting(isNewZenlerUser),
      isNewZenlerUser,
      temporaryPassword,
      studentChosePassword,
      message: alreadyEnrolled
        ? 'Student was already enrolled in this Zenler course'
        : 'Student enrolled in Zenler course',
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[zenler-enrollment] failed', {
      email,
      zenlerCourseId: input.zenlerCourseId,
      message,
    });
    return {
      zenlerUserId,
      status: 'failed',
      isNewZenlerUser,
      temporaryPassword: isNewZenlerUser ? temporaryPassword : null,
      studentChosePassword: isNewZenlerUser ? studentChosePassword : false,
      message,
    };
  }
}

export async function unenrollStudentFromZenlerCourse(
  input: ZenlerUnenrollmentInput,
): Promise<ZenlerUnenrollmentResult> {
  if (!zenlerCredentialsConfigured()) {
    return {
      zenlerUserId: input.zenlerUserId ?? null,
      status: 'skipped',
      message: 'Zenler API credentials are not configured',
    };
  }

  const zenlerCourseId = String(input.zenlerCourseId ?? '').trim();
  if (!zenlerCourseId) {
    return {
      zenlerUserId: input.zenlerUserId ?? null,
      status: 'skipped',
      message: 'Zenler course id is required for unenrollment',
    };
  }

  try {
    let zenlerUserId = String(input.zenlerUserId ?? '').trim() || null;
    if (!zenlerUserId) {
      const email = String(input.email ?? '').trim().toLowerCase();
      if (!email) {
        return {
          zenlerUserId: null,
          status: 'unenroll_failed',
          message: 'Zenler user id or student email is required for unenrollment',
        };
      }
      const existingUser = await findZenlerUserByEmail(email);
      zenlerUserId = existingUser?.id ?? null;
      if (!zenlerUserId) {
        return {
          zenlerUserId: null,
          status: 'unenrolled',
          message: 'Student has no Zenler account — nothing to unenroll',
        };
      }
    }

    const outcome = await unenrollZenlerUserFromCourse({
      zenlerUserId,
      zenlerCourseId,
    });

    return {
      zenlerUserId,
      status: 'unenrolled',
      message: outcome === 'already_unenrolled'
        ? 'Student was already unenrolled from this Zenler course'
        : 'Student unenrolled from Zenler course',
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[zenler-unenrollment] failed', {
      email: input.email,
      zenlerUserId: input.zenlerUserId,
      zenlerCourseId,
      message,
    });
    return {
      zenlerUserId: input.zenlerUserId ?? null,
      status: 'unenroll_failed',
      message,
    };
  }
}
