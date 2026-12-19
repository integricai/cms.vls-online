import assert from 'node:assert/strict';
import { cleanZoomMeetingId, zoomConfigured } from './zoom';
import { confirmationMessage, customMessage, joinBlock, reminderMessage } from './webinarEmails';
import { ensureZoomLink } from './webinarService';
import { parseWebinarInput } from '../models/webinar';
import type { WebinarAdmin } from '../../shared/types';

// cleanZoomMeetingId
assert.equal(cleanZoomMeetingId('845 7872 7027'), '84578727027');
assert.equal(cleanZoomMeetingId(' 845-7872-7027 '), '84578727027');
assert.equal(cleanZoomMeetingId('84578727027'), '84578727027');
assert.equal(cleanZoomMeetingId('https://us02web.zoom.us/j/84578727027?pwd=abc'), '84578727027');
assert.equal(cleanZoomMeetingId('https://us02web.zoom.us/meeting/register/84578727027'), '84578727027');
assert.equal(cleanZoomMeetingId('https://us02web.zoom.us/w/84578727027?tk=x'), '84578727027');
assert.equal(cleanZoomMeetingId('12345'), null);
assert.equal(cleanZoomMeetingId('845 7872 70a7'), null);
assert.equal(cleanZoomMeetingId(''), null);
assert.equal(cleanZoomMeetingId(null), null);

// parseWebinarInput keeps a clean meeting ID and rejects nonsense
const baseInput = {
  title: 'Pass FA1', slug: 'pass-fa1', date: '2026-12-20', startTime: '18:00', durationMinutes: 60,
  timezone: 'Europe/London', seatLimit: 100,
};
assert.equal(parseWebinarInput({ ...baseInput, zoomMeetingId: '845 7872 7027' }).zoomMeetingId, '84578727027');
assert.equal(parseWebinarInput({ ...baseInput, zoomMeetingId: '' }).zoomMeetingId, null);
assert.equal(parseWebinarInput(baseInput).zoomMeetingId, null);
assert.throws(() => parseWebinarInput({ ...baseInput, zoomMeetingId: 'abc' }), /Zoom meeting ID/);

const webinar = {
  id: 1,
  slug: 'pass-fa1',
  title: 'Pass FA1 first time',
  hostName: 'Sarah',
  platform: 'Zoom',
  joiningUrl: 'https://us02web.zoom.us/meeting/register/shared',
  zoomMeetingId: '84578727027',
  startsAt: '2026-12-20T18:00:00.000Z',
  durationMinutes: 60,
} as unknown as WebinarAdmin;
const PERSONAL = 'https://us02web.zoom.us/w/84578727027?tk=abc&pwd=xyz';

// joinBlock: a personal link wins over the shared registration link
const personal = joinBlock(webinar, PERSONAL);
assert.match(personal.html, /Your personal Zoom joining link/);
assert.match(personal.html, /tk=abc&amp;pwd=xyz/);
assert.doesNotMatch(personal.html, /register on Zoom too/i);
assert.match(personal.text, /don't share it/);

// …and without one we fall back to the old wording
assert.match(joinBlock(webinar).html, /Important: register on Zoom too/);
assert.match(joinBlock(webinar, null).html, /meeting\/register\/shared/);
assert.match(joinBlock({ ...webinar, joiningUrl: null }).text, /We will email your joining link/);

// Emails carry the personal link
assert.match(confirmationMessage(webinar, 'Ali', 'Asia/Dubai', PERSONAL).html, /Your personal Zoom joining link/);
assert.match(confirmationMessage(webinar, 'Ali', 'Asia/Dubai').html, /register on Zoom too/);
assert.match(reminderMessage(webinar, 'Ali', '1h', null, PERSONAL).text, /tk=abc/);
assert.match(customMessage(webinar, 'Ali', 'Update', 'Hello', null, { personalJoinUrl: PERSONAL }).html, /tk=abc/);
// Turning the link off in "Email everyone" leaves the personal one out too
assert.doesNotMatch(customMessage(webinar, 'Ali', 'Update', 'Hello', null, { includeJoinLink: false, personalJoinUrl: PERSONAL }).html, /tk=abc/);

void (async () => {
  // ensureZoomLink: a stored link is reused without calling Zoom
  assert.equal(await ensureZoomLink(webinar, { id: 9, email: 'a@b.com', firstName: 'A', zoomJoinUrl: PERSONAL }), PERSONAL);
  // No meeting ID: nothing to do
  assert.equal(await ensureZoomLink({ zoomMeetingId: null }, { id: 9, email: 'a@b.com', firstName: 'A' }), null);
  // Zoom not connected: falls back quietly (tests run without ZOOM_* set)
  if (!zoomConfigured()) {
    assert.equal(await ensureZoomLink(webinar, { id: 9, email: 'a@b.com', firstName: 'A' }), null);
  }
  console.log('webinarZoom tests passed');
})().catch(err => {
  console.error(err);
  process.exit(1);
});
