import assert from 'assert';
import { zenlerCreateStudentBody } from './zenlerApi';
import {
  zenlerAlreadyEnrolledMessage,
  zenlerEnrollmentStatusForCourses,
  zenlerPlanIdForAccessCourse,
  zenlerStudentNames,
} from './zenlerEnrollment';

function run(name: string, fn: () => void): void {
  try {
    fn();
    console.log(`  ✓ ${name}`);
  } catch (err) {
    console.error(`  ✗ ${name}`);
    throw err;
  }
}

console.log('zenler student name');

run('splits a full name into first and last', () => {
  assert.deepStrictEqual(zenlerStudentNames('Ada Lovelace', 'ada@example.com'), {
    firstName: 'Ada',
    lastName: 'Lovelace',
  });
});

run('repeats a one-word name', () => {
  assert.deepStrictEqual(zenlerStudentNames('Madonna', 'madonna@example.com'), {
    firstName: 'Madonna',
    lastName: 'Madonna',
  });
});

run('uses the email and a last name when the checkout has no name', () => {
  assert.deepStrictEqual(zenlerStudentNames(null, 'travlr152@gmail.com'), {
    firstName: 'travlr152',
    lastName: 'Student',
  });
});

run('enrols a notes paper on its own plan', () => {
  assert.strictEqual(zenlerPlanIdForAccessCourse({
    zenlerCourseId: '125830',
    primaryZenlerCourseId: '234776',
    hasExamSession: false,
    bundlePlanId: 99,
    ownPlanId: 501,
  }), 501);
});

run('keeps the order plan for a sitting combo', () => {
  assert.strictEqual(zenlerPlanIdForAccessCourse({
    zenlerCourseId: '12935',
    primaryZenlerCourseId: '234776',
    hasExamSession: true,
    bundlePlanId: undefined,
    ownPlanId: 501,
  }), undefined);
});

run('never enrols a sitting combo paper on the combo shell plan', () => {
  assert.strictEqual(zenlerPlanIdForAccessCourse({
    zenlerCourseId: '12926',
    primaryZenlerCourseId: '165390',
    hasExamSession: true,
    bundlePlanId: 219365,
    ownPlanId: 501,
  }), undefined);
});

run('enrols a sitting combo paper on the plan of the price the student picked', () => {
  assert.strictEqual(zenlerPlanIdForAccessCourse({
    zenlerCourseId: '12926',
    primaryZenlerCourseId: '165390',
    hasExamSession: true,
    bundlePlanId: 219365,
    ownPlanId: 501,
    paperPlanId: 218719,
  }), 218719);
});

run('keeps the combo shell plan for the shell course itself', () => {
  assert.strictEqual(zenlerPlanIdForAccessCourse({
    zenlerCourseId: '165390',
    primaryZenlerCourseId: '165390',
    hasExamSession: true,
    bundlePlanId: 219365,
    ownPlanId: 501,
    paperPlanId: 218719,
  }), 219365);
});

run('enrols an upsell on its own plan', () => {
  assert.strictEqual(zenlerPlanIdForAccessCourse({
    zenlerCourseId: '555',
    primaryZenlerCourseId: '100',
    hasExamSession: false,
    bundlePlanId: 77,
    ownPlanId: 900,
    upsell: true,
  }), 900);
});

run('does not enrol an upsell on the purchased course plan', () => {
  assert.strictEqual(zenlerPlanIdForAccessCourse({
    zenlerCourseId: '555',
    primaryZenlerCourseId: '100',
    hasExamSession: false,
    bundlePlanId: 77,
    ownPlanId: undefined,
    upsell: true,
  }), undefined);
});

run('a failed notes paper does not hide the courses that enrolled', () => {
  assert.strictEqual(zenlerEnrollmentStatusForCourses(['enrolled_new', 'failed', 'enrolled']), 'failed');
  assert.strictEqual(zenlerEnrollmentStatusForCourses(['enrolled_new', 'enrolled']), 'enrolled');
});

run('treats an already-enrolled Zenler reply as success', () => {
  assert.strictEqual(zenlerAlreadyEnrolledMessage('Student is already enrolled in this course'), true);
  assert.strictEqual(zenlerAlreadyEnrolledMessage('Zenler API 400: User already enrolled'), true);
  assert.strictEqual(zenlerAlreadyEnrolledMessage('Zenler API returned an HTML error page'), false);
});

run('sends Zenler the required name and a zero commission', () => {
  assert.deepStrictEqual(zenlerCreateStudentBody({
    email: ' Ada@Example.com ',
    firstName: 'Ada',
    lastName: '',
    password: 'temp-secret',
  }), {
    first_name: 'Ada',
    last_name: 'Student',
    email: 'ada@example.com',
    password: 'temp-secret',
    commission: 0,
    roles: [4],
  });
});
