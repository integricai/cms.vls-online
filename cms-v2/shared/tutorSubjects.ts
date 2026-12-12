// Qualifications a tutor can teach, and the exam papers (subjects) for each one.
export const TUTOR_QUALIFICATIONS = ['ACCA', 'CIMA', 'CMA'] as const;
export type TutorQualification = (typeof TUTOR_QUALIFICATIONS)[number];

export const TUTOR_SUBJECTS: Record<TutorQualification, ReadonlyArray<{ code: string; name: string }>> = {
  ACCA: [
    { code: 'BT', name: 'Business and Technology' },
    { code: 'MA', name: 'Management Accounting' },
    { code: 'FA', name: 'Financial Accounting' },
    { code: 'LW', name: 'Corporate and Business Law' },
    { code: 'PM', name: 'Performance Management' },
    { code: 'TX', name: 'Taxation' },
    { code: 'FR', name: 'Financial Reporting' },
    { code: 'AA', name: 'Audit and Assurance' },
    { code: 'FM', name: 'Financial Management' },
    { code: 'SBL', name: 'Strategic Business Leader' },
    { code: 'SBR', name: 'Strategic Business Reporting' },
    { code: 'AFM', name: 'Advanced Financial Management' },
    { code: 'APM', name: 'Advanced Performance Management' },
    { code: 'ATX', name: 'Advanced Taxation' },
    { code: 'AAA', name: 'Advanced Audit and Assurance' },
  ],
  CIMA: [
    { code: 'BA1', name: 'Fundamentals of Business Economics' },
    { code: 'BA2', name: 'Fundamentals of Management Accounting' },
    { code: 'BA3', name: 'Fundamentals of Financial Accounting' },
    { code: 'BA4', name: 'Fundamentals of Ethics, Corporate Governance and Business Law' },
    { code: 'E1', name: 'Managing Finance in a Digital World' },
    { code: 'P1', name: 'Management Accounting' },
    { code: 'F1', name: 'Financial Reporting' },
    { code: 'E2', name: 'Managing Performance' },
    { code: 'P2', name: 'Advanced Management Accounting' },
    { code: 'F2', name: 'Advanced Financial Reporting' },
    { code: 'E3', name: 'Strategic Management' },
    { code: 'P3', name: 'Risk Management' },
    { code: 'F3', name: 'Financial Strategy' },
    { code: 'OCS', name: 'Operational Case Study' },
    { code: 'MCS', name: 'Management Case Study' },
    { code: 'SCS', name: 'Strategic Case Study' },
  ],
  CMA: [
    { code: 'Part 1', name: 'Financial Planning, Performance and Analytics' },
    { code: 'Part 2', name: 'Strategic Financial Management' },
  ],
};

export function isTutorQualification(value: unknown): value is TutorQualification {
  return typeof value === 'string' && (TUTOR_QUALIFICATIONS as readonly string[]).includes(value);
}

/** Keeps only subjects that belong to the qualification, in list order. */
export function cleanTutorSubjects(qualification: TutorQualification | null, subjects: unknown): string[] {
  if (!qualification || !Array.isArray(subjects)) return [];
  const chosen = new Set(subjects.map(s => String(s)));
  return TUTOR_SUBJECTS[qualification].map(s => s.code).filter(code => chosen.has(code));
}
