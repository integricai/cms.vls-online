import type { WebinarAdmin } from '../../shared/types';
import { defaultCheckoutSiteUrl } from './checkoutSiteUrl';
import { renderBrandedEmail, sendEmail } from './paymentEmails';
import { webinarAudienceTimes, webinarWhen } from '../../shared/webinarTimes';

const COLOURS = {
  navy: '#0f1e3c',
  blue: '#1E50C8',
  text: '#334155',
  muted: '#64748b',
  border: '#e2e8f0',
  panel: '#f4f7fb',
  font: 'Poppins, Arial, Helvetica, sans-serif',
};

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function p(html: string): string {
  return `<p style="margin:0 0 16px;font-family:${COLOURS.font};font-size:15px;line-height:1.65;color:${COLOURS.text};">${html}</p>`;
}

function button(url: string, label: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 12px 16px 0;display:inline-table;">
    <tr><td style="background-color:${COLOURS.blue};border-radius:8px;">
      <a href="${esc(url)}" style="display:inline-block;padding:14px 22px;font-family:${COLOURS.font};font-size:14px;font-weight:700;color:#ffffff;text-decoration:none;">${esc(label)}</a>
    </td></tr>
  </table>`;
}

function detailBox(rows: Array<[string, string]>): string {
  const body = rows.map(([label, value], i) => {
    const border = i < rows.length - 1 ? `border-bottom:1px solid ${COLOURS.border};` : '';
    return `<tr>
      <td style="padding:12px 16px;${border}font-family:${COLOURS.font};font-size:13px;color:${COLOURS.muted};width:110px;vertical-align:top;">${esc(label)}</td>
      <td style="padding:12px 16px;${border}font-family:${COLOURS.font};font-size:14px;font-weight:600;color:${COLOURS.navy};vertical-align:top;">${esc(value)}</td>
    </tr>`;
  }).join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;border:1px solid ${COLOURS.border};background-color:${COLOURS.panel};border-radius:8px;">${body}</table>`;
}

/**
 * "Friday, 18 December 2026, 8:00 pm UAE time" in the registrant's own time
 * zone (read from their browser when they signed up), or UK time if unknown.
 */
export function webinarWhenText(webinar: Pick<WebinarAdmin, 'startsAt'>, timeZone?: string | null): string {
  return webinarWhen(webinar.startsAt, timeZone);
}

/** "UK 4:00 pm · UAE 8:00 pm · Pakistan 9:00 pm · India 9:30 pm" */
export function webinarOtherTimesText(webinar: Pick<WebinarAdmin, 'startsAt'>, timeZone?: string | null): string {
  return webinarAudienceTimes(webinar.startsAt, timeZone);
}

/** The When and Other times rows of the details box. */
function whenRows(webinar: WebinarAdmin, timeZone?: string | null): Array<[string, string]> {
  return [
    ['When', webinarWhenText(webinar, timeZone)],
    ['Other times', webinarOtherTimesText(webinar, timeZone)],
  ];
}

export function webinarLinks(webinar: Pick<WebinarAdmin, 'slug'>) {
  const site = defaultCheckoutSiteUrl();
  return {
    page: `${site}/webinars/${webinar.slug}`,
    calendar: `${site}/api/v1/webinars/${webinar.slug}/calendar`,
    hub: `${site}/webinars`,
  };
}

function greeting(firstName: string | null | undefined): string {
  const name = String(firstName ?? '').trim();
  return name ? `Hi ${name},` : 'Hi,';
}

function hostText(webinar: WebinarAdmin): string {
  return webinar.hostName ? webinar.hostName : 'a VLS tutor';
}

/** True for a platform sign-up page, e.g. https://us02web.zoom.us/meeting/register/… */
export function isRegistrationLink(url: string | null | undefined): boolean {
  return /\/register\//i.test(String(url ?? ''));
}

/** A highlighted panel, so the Zoom step stands out from the rest of the email. */
function callout(heading: string, bodyHtml: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;border:2px solid #f59e0b;background-color:#fffbeb;border-radius:8px;">
    <tr><td style="padding:18px 20px 4px;">
      <p style="margin:0 0 10px;font-family:${COLOURS.font};font-size:16px;font-weight:700;color:#92400e;">${esc(heading)}</p>
      ${bodyHtml}
    </td></tr>
  </table>`;
}

/**
 * The joining step. A person registered on Zoom by the Vault gets their own
 * link (`personalUrl`). Otherwise the link comes from the webinar record, so
 * nobody has to paste it by hand. A Zoom registration link gets "register on
 * Zoom" wording, because students must sign up there as well.
 */
export function joinBlock(
  webinar: Pick<WebinarAdmin, 'joiningUrl' | 'platform'>,
  personalUrl?: string | null,
): { html: string; text: string } {
  const platform = webinar.platform || 'Zoom';
  if (personalUrl) {
    const note = 'This link is just for you, so please don\'t share it. On the day, click it to go straight in. No passcode needed.';
    return {
      html: callout(
        `Your personal ${platform} joining link`,
        button(personalUrl, `Join on ${platform}`)
          + p(esc(note))
          + p(`Or copy this link: <a href="${esc(personalUrl)}" style="color:${COLOURS.blue};word-break:break-all;">${esc(personalUrl)}</a>`),
      ),
      text: [`Your personal ${platform} joining link: ${personalUrl}`, note].join('\n'),
    };
  }
  const url = webinar.joiningUrl;
  if (url && isRegistrationLink(url)) {
    const intro = `You must also register on ${platform}. It only takes a minute, and ${platform} then emails you your own joining link. Without it you may not be able to get into the session.`;
    return {
      html: callout(
        `Important: register on ${platform} too`,
        p(esc(intro))
          + button(url, `Register on ${platform}`)
          + p(`Or copy this link: <a href="${esc(url)}" style="color:${COLOURS.blue};word-break:break-all;">${esc(url)}</a>`),
      ),
      text: [`IMPORTANT: REGISTER ON ${platform.toUpperCase()} TOO`, intro, `Register on ${platform}: ${url}`].join('\n'),
    };
  }
  if (url) {
    return {
      html: callout(
        `Your ${platform} joining link`,
        button(url, `Join on ${platform}`)
          + p(`Or copy this link: <a href="${esc(url)}" style="color:${COLOURS.blue};word-break:break-all;">${esc(url)}</a>`),
      ),
      text: `Join on ${platform}: ${url}`,
    };
  }
  return {
    html: p('We will email your joining link before the session starts.'),
    text: 'We will email your joining link before the session starts.',
  };
}

type Message = { subject: string; text: string; html: string };

export function confirmationMessage(
  webinar: WebinarAdmin,
  firstName: string | null,
  timeZone?: string | null,
  personalJoinUrl?: string | null,
): Message {
  const when = webinarWhenText(webinar, timeZone);
  const links = webinarLinks(webinar);
  const join = joinBlock(webinar, personalJoinUrl);
  const subject = 'Confirm your registration!';
  const html = renderBrandedEmail({
    title: "You're registered",
    preheader: `${webinar.title}, ${when}`,
    bodyHtml: [
      p(esc(greeting(firstName))),
      p(`Your seat is saved for our free live webinar with ${esc(hostText(webinar))}.`),
      detailBox([
        ['Webinar', webinar.title],
        ...whenRows(webinar, timeZone),
        ['Length', `${webinar.durationMinutes} minutes`],
        ['Where', `Online (${webinar.platform})`],
      ]),
      join.html,
      p(`<a href="${esc(links.calendar)}" style="color:${COLOURS.blue};font-weight:600;">Add it to your calendar</a> so you don't miss it.`),
      p('Bring your questions. There is a live Q&amp;A at the end.'),
    ].join(''),
  });
  const text = [
    greeting(firstName),
    '',
    `Your seat is saved for our free live webinar with ${hostText(webinar)}.`,
    '',
    `Webinar: ${webinar.title}`,
    `When: ${when}`,
    `Other times: ${webinarOtherTimesText(webinar, timeZone)}`,
    `Length: ${webinar.durationMinutes} minutes`,
    '',
    join.text,
    `Add to your calendar: ${links.calendar}`,
    '',
    'VLS Online',
  ].join('\n');
  return { subject, text, html };
}

export function reminderMessage(
  webinar: WebinarAdmin,
  firstName: string | null,
  kind: '24h' | '1h',
  timeZone?: string | null,
  personalJoinUrl?: string | null,
): Message {
  const when = webinarWhenText(webinar, timeZone);
  const join = joinBlock(webinar, personalJoinUrl);
  const lead = kind === '24h' ? 'Your free webinar is tomorrow.' : 'Your free webinar starts in one hour.';
  const subject = kind === '24h' ? `Tomorrow: ${webinar.title}` : `Starting in 1 hour: ${webinar.title}`;
  const html = renderBrandedEmail({
    title: kind === '24h' ? 'See you tomorrow' : 'Starting soon',
    preheader: `${webinar.title}, ${when}`,
    bodyHtml: [
      p(esc(greeting(firstName))),
      p(esc(lead)),
      detailBox([
        ['Webinar', webinar.title],
        ...whenRows(webinar, timeZone),
        ['Host', hostText(webinar)],
      ]),
      join.html,
    ].join(''),
  });
  const text = [greeting(firstName), '', lead, '', `Webinar: ${webinar.title}`, `When: ${when}`, `Other times: ${webinarOtherTimesText(webinar, timeZone)}`, '', join.text, '', 'VLS Online'].join('\n');
  return { subject, text, html };
}

export function recordingMessage(webinar: WebinarAdmin, firstName: string | null): Message {
  const links = webinarLinks(webinar);
  const subject = `The recording is ready: ${webinar.title}`;
  const course = webinar.courseName && webinar.courseUrl
    ? {
        url: webinar.courseUrl.startsWith('/') ? `${defaultCheckoutSiteUrl()}${webinar.courseUrl}` : webinar.courseUrl,
        name: webinar.courseName,
      }
    : null;
  const html = renderBrandedEmail({
    title: 'Watch the recording',
    preheader: webinar.title,
    bodyHtml: [
      p(esc(greeting(firstName))),
      p(`Thank you for registering for <strong>${esc(webinar.title)}</strong>. The recording is now ready to watch at any time.`),
      button(webinar.recordingUrl ?? links.page, 'Watch the recording'),
      course ? p(`Ready for the next step? <a href="${esc(course.url)}" style="color:${COLOURS.blue};font-weight:600;">See the ${esc(course.name)} course</a>.`) : '',
      p(`More free sessions are on <a href="${esc(links.hub)}" style="color:${COLOURS.blue};">our webinars page</a>.`),
    ].join(''),
  });
  const text = [
    greeting(firstName),
    '',
    `Thank you for registering for ${webinar.title}. The recording is now ready:`,
    webinar.recordingUrl ?? links.page,
    course ? `\nNext step: ${course.name} ${course.url}` : '',
    '',
    `More free sessions: ${links.hub}`,
    '',
    'VLS Online',
  ].join('\n');
  return { subject, text, html };
}

/** A message the team writes in the Vault. Blank lines start new paragraphs. */
export function customMessage(
  webinar: WebinarAdmin,
  firstName: string | null,
  subject: string,
  body: string,
  timeZone?: string | null,
  options: { includeJoinLink?: boolean; personalJoinUrl?: string | null } = {},
): Message {
  const paragraphs = body.split(/\r?\n\s*\r?\n/).map(s => s.trim()).filter(Boolean);
  // The link comes from the registration or the webinar record, never from the typed message.
  const join = options.includeJoinLink !== false && (options.personalJoinUrl || webinar.joiningUrl)
    ? joinBlock(webinar, options.personalJoinUrl)
    : null;
  const html = renderBrandedEmail({
    title: subject,
    preheader: webinar.title,
    bodyHtml: [
      p(esc(greeting(firstName))),
      ...paragraphs.map(par => p(esc(par).replace(/\r?\n/g, '<br>'))),
      join ? join.html : '',
      detailBox([['Webinar', webinar.title], ...whenRows(webinar, timeZone)]),
    ].join(''),
  });
  const text = [
    greeting(firstName), '',
    ...paragraphs.flatMap(par => [par, '']),
    ...(join ? [join.text, ''] : []),
    `Webinar: ${webinar.title}`, `When: ${webinarWhenText(webinar, timeZone)}`, `Other times: ${webinarOtherTimesText(webinar, timeZone)}`, '', 'VLS Online',
  ].join('\n');
  return { subject, text, html };
}

export async function sendWebinarEmail(to: string, message: Message): Promise<void> {
  await sendEmail({ to, ...message });
}
