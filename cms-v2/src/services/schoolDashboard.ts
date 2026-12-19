/**
 * Signed-in school dashboard: the student's first name and every enrolled
 * course with Zenler's completion percentage. The API key stays on the server.
 */

import { listActiveEnrollments } from '../models/activeEnrollment';
import { getCourseByZenlerCourseId } from '../models/course';
import { listActiveRosterCoursesForEmail } from '../models/zenlerRoster';
import { normalizeStudentEmail } from './studentPasswordCrypto';
import {
  fetchZenlerCourseProgressPage,
  findZenlerUserByEmail,
  zenlerCredentialsConfigured,
} from './zenlerApi';
import {
  firstNameFrom,
  orderDashboardCourses,
  parseCourseProgressItems,
  type CourseProgressRow,
  type DashboardCourse,
} from './schoolDashboardProgress';

export interface SchoolDashboardView {
  found: boolean;
  firstName: string;
  courses: DashboardCourse[];
}

const EMPTY: SchoolDashboardView = { found: false, firstName: '', courses: [] };
const MAX_PAGES = 5;

async function progressForEmail(email: string, courseIds: string[]): Promise<CourseProgressRow[]> {
  const rows: CourseProgressRow[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const data = await fetchZenlerCourseProgressPage({
      email,
      page,
      courseIds: courseIds.length > 0 ? courseIds : undefined,
    });
    const batch = parseCourseProgressItems(data).filter(row => row.email === email);
    rows.push(...batch);
    if (batch.length < 100) break;
  }
  return rows;
}

/**
 * Courses this email still has from paid CMS orders. The roster table is a
 * one-off import, and Zenler's progress report leaves out courses with no
 * progress yet, so a new student would otherwise see no courses at all.
 */
async function activeOrderCourses(email: string): Promise<Array<{
  zenlerCourseId: string;
  courseName: string;
  paidAt: Date | null;
}>> {
  try {
    const page = await listActiveEnrollments({ search: email, pageSize: 100 });
    return page.items
      .filter(item => item.email.trim().toLowerCase() === email)
      .map(item => ({
        zenlerCourseId: item.zenlerCourseId,
        courseName: item.courseName,
        paidAt: item.paidAt ?? null,
      }));
  } catch (err) {
    console.error('[school-dashboard] order lookup failed', err instanceof Error ? err.message : err);
    return [];
  }
}

async function courseName(courseId: string, reported: string, rosterName: string | null): Promise<string> {
  if (reported) return reported;
  const course = await getCourseByZenlerCourseId(courseId).catch(() => null);
  const stored = course?.name?.trim();
  if (stored) return stored;
  const roster = rosterName?.trim();
  if (roster) return roster;
  return `Course ${courseId}`;
}

function newestIso(dates: Array<Date | null | undefined>): string | null {
  let newest = 0;
  for (const date of dates) {
    const time = date ? new Date(date).getTime() : NaN;
    if (Number.isFinite(time) && time > newest) newest = time;
  }
  return newest ? new Date(newest).toISOString() : null;
}

export async function loadSchoolDashboard(rawEmail: unknown): Promise<SchoolDashboardView> {
  const email = normalizeStudentEmail(rawEmail);
  if (!email || !zenlerCredentialsConfigured()) return EMPTY;

  const user = await findZenlerUserByEmail(email);
  const [roster, ordered] = await Promise.all([
    listActiveRosterCoursesForEmail(email).catch(() => []),
    activeOrderCourses(email),
  ]);
  if (!user && roster.length === 0 && ordered.length === 0) return EMPTY;
  const orderedNames = new Map(ordered.map(row => [row.zenlerCourseId, row.courseName]));
  const knownCourseIds = [...new Set([
    ...roster.map(row => row.zenlerCourseId),
    ...ordered.map(row => row.zenlerCourseId),
  ])];

  let progress: CourseProgressRow[] = [];
  try {
    progress = await progressForEmail(email, knownCourseIds);
  } catch (err) {
    console.error('[school-dashboard] progress lookup failed', err instanceof Error ? err.message : err);
  }

  const rosterByCourse = new Map(roster.map(row => [row.zenlerCourseId, row]));
  const courseIds = new Set<string>([
    ...knownCourseIds,
    ...progress.map(row => row.courseId),
  ]);

  const courses: DashboardCourse[] = [];
  for (const courseId of courseIds) {
    if (!/^\d+$/.test(courseId)) continue;
    const reported = progress.find(row => row.courseId === courseId);
    const enrolled = rosterByCourse.get(courseId);
    courses.push({
      id: courseId,
      name: await courseName(
        courseId,
        reported?.courseName ?? '',
        enrolled?.courseName ?? orderedNames.get(courseId) ?? null,
      ),
      percent: reported ? reported.percent : null,
      lastAttended: reported?.lastAttended ?? null,
      enrolledAt: newestIso([
        enrolled?.enrollmentDate,
        ...ordered.filter(row => row.zenlerCourseId === courseId).map(row => row.paidAt),
      ]),
    });
  }

  const explicitFirst = user?.first_name?.trim()
    || roster.find(row => row.firstName?.trim())?.firstName?.trim()
    || '';
  const reportedName = progress.find(row => row.studentName)?.studentName ?? '';

  return {
    found: true,
    firstName: firstNameFrom(reportedName, explicitFirst),
    courses: orderDashboardCourses(courses),
  };
}
