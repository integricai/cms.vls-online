import { sql } from '../db/client';
import type { Tutor, TutorInput } from '../../shared/types';
import { cleanTutorSubjects, isTutorQualification, type TutorQualification } from '../../shared/tutorSubjects';

interface DbRow {
  id: number;
  name: string;
  email: string | null;
  role: string | null;
  bio: string | null;
  photo_url: string | null;
  initials: string | null;
  is_active: boolean;
  commission_percent?: string | number | null;
  qualification?: string | null;
  subjects?: string[] | null;
  course_ids?: number[];
  course_names?: string[];
  created_at: Date;
  updated_at: Date;
}

function parseCommissionPercent(value: unknown): number {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) return 0;
  return Math.min(100, Math.max(0, Math.round(n * 100) / 100));
}

function rowToTutor(row: DbRow): Tutor {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    bio: row.bio,
    photoUrl: row.photo_url,
    initials: row.initials,
    isActive: row.is_active,
    commissionPercent: parseCommissionPercent(row.commission_percent),
    qualification: row.qualification ?? null,
    subjects: row.subjects ?? [],
    courseIds: row.course_ids ?? [],
    courseNames: row.course_names,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function cleanQualification(value: unknown): TutorQualification | null {
  return isTutorQualification(value) ? value : null;
}

async function replaceTutorCourses(tutorId: number, courseIds: number[]): Promise<void> {
  await sql`DELETE FROM tutor_courses WHERE tutor_id = ${tutorId}`;
  const uniqueIds = [...new Set(courseIds.filter(id => Number.isInteger(id) && id > 0))];
  for (const courseId of uniqueIds) {
    await sql`
      INSERT INTO tutor_courses (tutor_id, course_id)
      VALUES (${tutorId}, ${courseId})
      ON CONFLICT DO NOTHING
    `;
  }
}

export async function listTutors(): Promise<Tutor[]> {
  const rows = await sql`
    SELECT
      t.*,
      COALESCE(array_remove(array_agg(c.id ORDER BY c.name ASC), NULL), ARRAY[]::integer[]) AS course_ids,
      COALESCE(array_remove(array_agg(c.name ORDER BY c.name ASC), NULL), ARRAY[]::text[]) AS course_names
    FROM tutors t
    LEFT JOIN tutor_courses tc ON tc.tutor_id = t.id
    LEFT JOIN courses c ON c.id = tc.course_id
    GROUP BY t.id
    ORDER BY t.name ASC
  `;
  return (rows as DbRow[]).map(rowToTutor);
}

export async function getTutorById(id: number): Promise<Tutor | null> {
  const rows = await sql`
    SELECT
      t.*,
      COALESCE(array_remove(array_agg(c.id ORDER BY c.name ASC), NULL), ARRAY[]::integer[]) AS course_ids,
      COALESCE(array_remove(array_agg(c.name ORDER BY c.name ASC), NULL), ARRAY[]::text[]) AS course_names
    FROM tutors t
    LEFT JOIN tutor_courses tc ON tc.tutor_id = t.id
    LEFT JOIN courses c ON c.id = tc.course_id
    WHERE t.id = ${id}
    GROUP BY t.id
    LIMIT 1
  `;
  return rows[0] ? rowToTutor(rows[0] as DbRow) : null;
}

export async function listActiveTutorsForCourse(courseId: number): Promise<Tutor[]> {
  const rows = await sql`
    SELECT
      t.*,
      COALESCE(array_remove(array_agg(c.id ORDER BY c.name ASC), NULL), ARRAY[]::integer[]) AS course_ids,
      COALESCE(array_remove(array_agg(c.name ORDER BY c.name ASC), NULL), ARRAY[]::text[]) AS course_names
    FROM tutors t
    INNER JOIN tutor_courses tc ON tc.tutor_id = t.id AND tc.course_id = ${courseId}
    LEFT JOIN tutor_courses tc2 ON tc2.tutor_id = t.id
    LEFT JOIN courses c ON c.id = tc2.course_id
    WHERE t.is_active = TRUE
    GROUP BY t.id
    ORDER BY t.name ASC
  `;
  return (rows as DbRow[]).map(rowToTutor);
}

export async function createTutor(input: TutorInput): Promise<Tutor> {
  const commissionPercent = parseCommissionPercent(input.commissionPercent ?? 0);
  const qualification = cleanQualification(input.qualification);
  const subjects = cleanTutorSubjects(qualification, input.subjects);
  const rows = await sql`
    INSERT INTO tutors (name, email, role, bio, photo_url, initials, is_active, commission_percent, qualification, subjects)
    VALUES (
      ${input.name.trim()},
      ${input.email?.trim() || null},
      ${input.role?.trim() || null},
      ${input.bio?.trim() || null},
      ${input.photoUrl?.trim() || null},
      ${input.initials?.trim() || null},
      ${input.isActive !== false},
      ${commissionPercent},
      ${qualification},
      ${subjects}
    )
    RETURNING *
  `;
  const created = rows[0] as DbRow;
  await replaceTutorCourses(created.id, input.courseIds ?? []);
  const tutor = await getTutorById(created.id);
  if (!tutor) throw new Error('Failed to create tutor');
  return tutor;
}

export async function updateTutor(id: number, input: Partial<TutorInput>): Promise<Tutor | null> {
  const existing = await getTutorById(id);
  if (!existing) return null;

  const commissionPercent = input.commissionPercent !== undefined
    ? parseCommissionPercent(input.commissionPercent)
    : existing.commissionPercent;
  const qualification = input.qualification !== undefined
    ? cleanQualification(input.qualification)
    : cleanQualification(existing.qualification);
  const subjects = cleanTutorSubjects(
    qualification,
    input.subjects !== undefined ? input.subjects : existing.subjects,
  );

  const rows = await sql`
    UPDATE tutors
    SET name = ${input.name !== undefined ? input.name.trim() : existing.name},
        email = ${input.email !== undefined ? (input.email?.trim() || null) : existing.email},
        role = ${input.role !== undefined ? (input.role?.trim() || null) : existing.role},
        bio = ${input.bio !== undefined ? (input.bio?.trim() || null) : existing.bio},
        photo_url = ${input.photoUrl !== undefined ? (input.photoUrl?.trim() || null) : existing.photoUrl},
        initials = ${input.initials !== undefined ? (input.initials?.trim() || null) : existing.initials},
        is_active = ${input.isActive !== undefined ? Boolean(input.isActive) : existing.isActive},
        commission_percent = ${commissionPercent},
        qualification = ${qualification},
        subjects = ${subjects},
        updated_at = NOW()
    WHERE id = ${id}
    RETURNING id
  `;
  if (!rows[0]) return null;

  if (input.courseIds !== undefined) {
    await replaceTutorCourses(id, input.courseIds);
  }

  return getTutorById(id);
}

export async function deactivateTutor(id: number): Promise<Tutor | null> {
  return updateTutor(id, { isActive: false });
}

export async function deleteTutor(id: number): Promise<boolean> {
  const rows = await sql`DELETE FROM tutors WHERE id = ${id} RETURNING id`;
  return Boolean(rows[0]);
}
