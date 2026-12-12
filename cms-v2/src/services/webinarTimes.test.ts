import assert from 'node:assert/strict';
import { cleanTimeZone, webinarAudienceTimes, webinarWhen, zoneLabel } from '../../shared/webinarTimes';
import { confirmationMessage, customMessage, reminderMessage } from './webinarEmails';
import { parseRegistrationRequest } from './webinarService';
import type { WebinarAdmin } from '../../shared/types';

// 18 Dec 2026, 8:00 pm in Dubai = 4:00 pm in London.
const START = '2026-12-18T16:00:00.000Z';

// cleanTimeZone
assert.equal(cleanTimeZone('Asia/Karachi'), 'Asia/Karachi');
assert.equal(cleanTimeZone(' Asia/Dubai '), 'Asia/Dubai');
assert.equal(cleanTimeZone('Not/AZone'), null);
assert.equal(cleanTimeZone('<script>'), null);
assert.equal(cleanTimeZone(''), null);
assert.equal(cleanTimeZone(42), null);
assert.equal(cleanTimeZone(undefined), null);

// zoneLabel
assert.equal(zoneLabel('Asia/Dubai'), 'UAE time');
assert.equal(zoneLabel('Asia/Muscat'), 'UAE time');
assert.equal(zoneLabel('Europe/London'), 'UK time');
assert.equal(zoneLabel('Asia/Karachi'), 'Pakistan time');
assert.equal(zoneLabel('Asia/Calcutta'), 'India time');

// webinarWhen
assert.equal(webinarWhen(START, 'Asia/Dubai'), 'Friday, 18 December 2026, 8:00 pm UAE time');
assert.equal(webinarWhen(START, 'Asia/Karachi'), 'Friday, 18 December 2026, 9:00 pm Pakistan time');
assert.equal(webinarWhen(START, 'Europe/London'), 'Friday, 18 December 2026, 4:00 pm UK time');
assert.equal(webinarWhen(START, null), 'Friday, 18 December 2026, 4:00 pm UK time');
assert.equal(webinarWhen(START, 'bogus'), 'Friday, 18 December 2026, 4:00 pm UK time');
// A zone outside the four places still gets its own clock.
assert.match(webinarWhen(START, 'Asia/Riyadh'), /^Friday, 18 December 2026, 7:00 pm /);

// webinarAudienceTimes
assert.equal(webinarAudienceTimes(START), 'UK 4:00 pm · UAE 8:00 pm · Pakistan 9:00 pm · India 9:30 pm');
// 11 pm in London is the next day in Asia.
assert.equal(
  webinarAudienceTimes('2026-12-18T23:00:00.000Z', 'Europe/London'),
  'UK 11:00 pm · UAE 3:00 am (Sat) · Pakistan 4:00 am (Sat) · India 4:30 am (Sat)',
);
// Summer time in the UK.
assert.equal(webinarAudienceTimes('2027-06-10T15:00:00.000Z'), 'UK 4:00 pm · UAE 7:00 pm · Pakistan 8:00 pm · India 8:30 pm');

// parseRegistrationRequest keeps a valid zone and drops a bad one.
const base = { firstName: 'Ali', email: 'ali@example.com' };
assert.equal(parseRegistrationRequest({ ...base, timeZone: 'Asia/Karachi' }).timeZone, 'Asia/Karachi');
assert.equal(parseRegistrationRequest({ ...base, timeZone: 'nope' }).timeZone, null);
assert.equal(parseRegistrationRequest(base).timeZone, null);

// Emails lead with the registrant's time and list the other places.
const webinar = {
  id: 1, slug: 'test', title: 'Test webinar', startsAt: START, durationMinutes: 60,
  platform: 'Zoom', joiningUrl: null, hostName: 'Tutor', recordingUrl: null,
  courseName: null, courseUrl: null,
} as unknown as WebinarAdmin;

const pk = confirmationMessage(webinar, 'Ali', 'Asia/Karachi');
assert.match(pk.text, /When: Friday, 18 December 2026, 9:00 pm Pakistan time/);
assert.match(pk.text, /Other times: UK 4:00 pm · UAE 8:00 pm · Pakistan 9:00 pm · India 9:30 pm/);
assert.match(pk.html, /9:00 pm Pakistan time/);
assert.match(pk.html, /Other times/);

const uk = confirmationMessage(webinar, 'Sam');
assert.match(uk.text, /When: Friday, 18 December 2026, 4:00 pm UK time/);

assert.match(reminderMessage(webinar, 'Ali', '24h', 'Asia/Dubai').text, /8:00 pm UAE time/);
assert.match(customMessage(webinar, 'Ali', 'Hello', 'Body', 'Asia/Kolkata').text, /9:30 pm India time/);

console.log('webinarTimes tests passed');
