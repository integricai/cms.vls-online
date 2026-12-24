/**
 * Emails for the website's enquiry forms (/contact-us, /business and the
 * other forms that post to /api/submit-form): the confirmation the visitor
 * gets, and the notification the office gets.
 */
import { renderBrandedEmail } from './paymentEmails';

const SITE_URL = 'https://vls-online.com';
export const CONTACT_REPLY_TO = 'office@vls-online.com';
/** The `enquiry` value the /business quote form sends. */
export const BUSINESS_ENQUIRY = 'VLS for Business quote';

const C = {
  navy: '#0f1e3c',
  navySoft: '#204280',
  logoBlue: '#1E50C8',
  text: '#334155',
  muted: '#64748b',
  border: '#e2e8f0',
  panel: '#f4f7fb',
  white: '#ffffff',
  font: 'Poppins, Arial, Helvetica, sans-serif',
};

export type ContactSubmission = {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  enquiry: string;
  qualification: string;
  comments: string;
  howHeard: string;
};

type Row = { label: string; value: string };

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function p(html: string): string {
  return `<p style="margin:0 0 16px;font-family:${C.font};font-size:15px;line-height:1.65;color:${C.text};">${html}</p>`;
}

function h2(text: string): string {
  return `<h2 style="margin:8px 0 12px;font-family:${C.font};font-size:16px;font-weight:700;color:${C.navy};">${esc(text)}</h2>`;
}

function link(url: string, label: string): string {
  return `<a href="${esc(url)}" style="color:${C.navySoft};text-decoration:underline;">${esc(label)}</a>`;
}

function rowsTable(rows: Row[], multilineLast = false): string {
  const body = rows.map((row, index) => {
    const last = index === rows.length - 1;
    const border = last ? '' : `border-bottom:1px solid ${C.border};`;
    const wrap = multilineLast && last ? 'white-space:pre-wrap;font-weight:400;' : 'font-weight:600;';
    return `<tr>
      <td style="padding:12px 16px;${border}font-family:${C.font};font-size:13px;color:${C.muted};width:150px;vertical-align:top;">${esc(row.label)}</td>
      <td style="padding:12px 16px;${border}font-family:${C.font};font-size:14px;color:${C.navy};${wrap}vertical-align:top;">${esc(row.value)}</td>
    </tr>`;
  }).join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px;border:1px solid ${C.border};background-color:${C.panel};border-radius:8px;">${body}</table>`;
}

function steps(items: string[]): string {
  const body = items.map((item, index) => `<tr>
      <td style="width:28px;padding:0 12px 14px 0;vertical-align:top;">
        <div style="width:26px;height:26px;line-height:26px;border-radius:13px;background-color:${C.logoBlue};color:${C.white};font-family:${C.font};font-size:13px;font-weight:700;text-align:center;">${index + 1}</div>
      </td>
      <td style="padding:2px 0 14px;font-family:${C.font};font-size:15px;line-height:1.6;color:${C.text};vertical-align:top;">${item}</td>
    </tr>`).join('');
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 20px;">${body}</table>`;
}

function button(url: string, label: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:4px 0 28px;">
    <tr>
      <td style="background-color:${C.logoBlue};border-radius:8px;">
        <a href="${esc(url)}" style="display:inline-block;padding:14px 28px;font-family:${C.font};font-size:14px;font-weight:700;color:${C.white};text-decoration:none;">${esc(label)}</a>
      </td>
    </tr>
  </table>`;
}

function footerLinks(year: number): string {
  const sep = `<span style="color:${C.border};">&nbsp;|&nbsp;</span>`;
  const a = (path: string, label: string) =>
    `<a href="${SITE_URL}${path}" style="color:${C.navySoft};text-decoration:none;">${label}</a>`;
  return `<p style="margin:12px 0 0;font-family:${C.font};font-size:12px;line-height:1.8;color:${C.muted};text-align:center;">
      ${a('/', 'Website')}${sep}${a('/courses', 'Courses')}${sep}${a('/blog', 'Blog')}${sep}${a('/about-us', 'About us')}${sep}${a('/contact-us', 'Contact us')}${sep}${a('/privacy-policy', 'Privacy policy')}
    </p>
    <p style="margin:6px 0 0;font-family:${C.font};font-size:11px;line-height:1.6;color:${C.muted};text-align:center;">
      &copy; ${year} Vertex Learning Solutions (VLS Online). All rights reserved.<br>
      You received this email because you sent us an enquiry at vls-online.com.
    </p>`;
}

/**
 * The business form sends one text block: a heading line, "Label: value"
 * lines, a blank line, then the visitor's own message. Split it back up so
 * both emails can show a tidy table.
 */
export function parseBusinessComments(comments: string): { rows: Row[]; message: string } {
  const lines = comments.replace(/\r\n/g, '\n').split('\n');
  if (lines[0]?.trim().toLowerCase().startsWith('vls for business')) lines.shift();
  while (lines.length && !lines[0].trim()) lines.shift();
  const rows: Row[] = [];
  while (lines.length && lines[0].trim()) {
    const line = lines.shift() as string;
    const at = line.indexOf(':');
    if (at <= 0) {
      lines.unshift(line);
      break;
    }
    rows.push({ label: line.slice(0, at).trim(), value: line.slice(at + 1).trim() });
  }
  return { rows, message: lines.join('\n').trim() };
}

export function isBusinessEnquiry(input: Pick<ContactSubmission, 'enquiry'>): boolean {
  return input.enquiry.trim().toLowerCase() === BUSINESS_ENQUIRY.toLowerCase();
}

/** The confirmation the visitor receives. */
export function contactConfirmationEmail(input: ContactSubmission, now = new Date()): {
  subject: string;
  html: string;
  text: string;
} {
  const name = input.firstName.trim();
  const year = now.getFullYear();
  const replyLine = `If you'd like to add anything, simply reply to this email and it will reach our team at ${CONTACT_REPLY_TO}.`;

  if (isBusinessEnquiry(input)) {
    const { rows, message } = parseBusinessComments(input.comments);
    const summary = message ? [...rows, { label: 'Your message', value: message }] : rows;
    const bodyHtml = [
      p(`Dear ${esc(name)},`),
      p('Thank you for your interest in <strong>VLS for Business</strong>. We have received your quote request, and a member of our team is reviewing it now.'),
      h2('What happens next'),
      steps([
        'We look at your requirements: the qualifications, the number of learners and how they would like to study.',
        'A member of our team will contact you to talk through the options and answer any questions.',
        'We send you a tailored proposal and quote for your organisation.',
      ]),
      summary.length ? h2('Your request') + rowsTable(summary, Boolean(message)) : '',
      p(esc(replyLine)),
      p(`In the meantime, you can browse our ${link(`${SITE_URL}/courses`, 'ACCA, CIMA and CMA courses')} to see how our students learn.`),
      button(`${SITE_URL}/courses`, 'Explore our courses'),
    ].join('');

    const text = [
      `Dear ${name},`,
      '',
      'Thank you for your interest in VLS for Business. We have received your quote request, and a member of our team is reviewing it now.',
      '',
      'What happens next',
      '1. We look at your requirements: the qualifications, the number of learners and how they would like to study.',
      '2. A member of our team will contact you to talk through the options and answer any questions.',
      '3. We send you a tailored proposal and quote for your organisation.',
      '',
      ...(summary.length ? ['Your request', ...summary.map(row => `${row.label}: ${row.value}`), ''] : []),
      replyLine,
      '',
      `Explore our courses: ${SITE_URL}/courses`,
      '',
      'Kind regards,',
      'VLS Online',
      SITE_URL,
      '',
      `© ${year} Vertex Learning Solutions (VLS Online). All rights reserved.`,
    ].join('\n');

    return {
      subject: 'We have received your VLS for Business quote request',
      html: renderBrandedEmail({
        title: `Thank you, ${name}`,
        preheader: 'Thanks for your quote request. Here is what happens next.',
        bodyHtml,
        footerHtml: footerLinks(year),
      }),
      text,
    };
  }

  const summary: Row[] = [
    ...(input.enquiry ? [{ label: 'Enquiry', value: input.enquiry }] : []),
    ...(input.qualification && input.qualification !== input.enquiry
      ? [{ label: 'Qualification', value: input.qualification }]
      : []),
    ...(input.comments ? [{ label: 'Your message', value: input.comments }] : []),
  ];
  const bodyHtml = [
    p(`Dear ${esc(name)},`),
    p('Thank you for getting in touch with VLS Online. We have received your enquiry, and one of our team will reply to you as soon as possible.'),
    summary.length ? h2('Your enquiry') + rowsTable(summary, Boolean(input.comments)) : '',
    p(esc(replyLine)),
    p(`While you wait, you may find answers on our ${link(`${SITE_URL}/courses`, 'courses page')} or in our ${link(`${SITE_URL}/blog`, 'blog')}, with study tips and exam guidance.`),
    button(`${SITE_URL}/courses`, 'Explore our courses'),
  ].join('');

  const text = [
    `Dear ${name},`,
    '',
    'Thank you for getting in touch with VLS Online. We have received your enquiry, and one of our team will reply to you as soon as possible.',
    '',
    ...(summary.length ? ['Your enquiry', ...summary.map(row => `${row.label}: ${row.value}`), ''] : []),
    replyLine,
    '',
    `Explore our courses: ${SITE_URL}/courses`,
    '',
    'Kind regards,',
    'VLS Online',
    SITE_URL,
    '',
    `© ${year} Vertex Learning Solutions (VLS Online). All rights reserved.`,
  ].join('\n');

  return {
    subject: 'Thank you for your enquiry | VLS Online',
    html: renderBrandedEmail({
      title: `Thank you, ${name}`,
      preheader: 'We have received your enquiry and will be in touch soon.',
      bodyHtml,
      footerHtml: footerLinks(year),
    }),
    text,
  };
}

/** The notification the office receives. */
export function contactAdminEmail(input: ContactSubmission): { subject: string; html: string } {
  const fullName = [input.firstName, input.lastName].filter(Boolean).join(' ');
  const business = isBusinessEnquiry(input);
  const parsed = business ? parseBusinessComments(input.comments) : null;
  const organisation = parsed?.rows.find(row => row.label.toLowerCase() === 'organisation')?.value || '';

  const rows: Row[] = [
    { label: 'Name', value: fullName },
    { label: 'Email', value: input.email },
    { label: 'Phone', value: input.phone || '—' },
    ...(business && parsed
      ? parsed.rows
      : [
        { label: 'Enquiry', value: input.enquiry || '—' },
        ...(input.qualification ? [{ label: 'Qualification', value: input.qualification }] : []),
        ...(input.howHeard ? [{ label: 'How they found us', value: input.howHeard }] : []),
      ]),
    { label: 'Message', value: (business ? parsed?.message : input.comments) || '—' },
  ];

  const heading = business ? 'New VLS for Business quote request' : 'New enquiry form submission';
  const html = renderBrandedEmail({
    title: heading,
    bodyHtml: [
      p(`Reply to this email to answer ${esc(fullName)} directly.`),
      rowsTable(rows, true),
    ].join(''),
  });

  const subject = business
    ? `VLS for Business quote request${organisation ? ` from ${organisation}` : ''} (${fullName})`
    : 'Enquiry Form Submission';
  return { subject, html };
}
