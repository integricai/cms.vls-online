import { Router, Request, Response, NextFunction } from 'express';
import { readFileSync } from 'fs';
import { join } from 'path';
import { getContent } from '../models/content';
import { listPublicBooks } from '../models/book';
import { getBppBookDiscountPercent } from '../services/bppBookDiscount';
import type { BlogPost } from '../models/blog';
import { unsubscribeCheckoutFollowups } from '../models/checkoutFollowup';
import { rateLimit } from '../middleware/rateLimit';
import { loadSchoolDashboard } from '../services/schoolDashboard';

const router = Router();

const COURSE_FINDER_BANNER_RUNTIME = readFileSync(
  join(__dirname, '../assets/course-finder-banner.runtime.js'),
  'utf8',
);

const FOOTER_V2_UPDATER_SCRIPT = readFileSync(
  join(__dirname, '../assets/footer-v2-updater.js'),
  'utf8',
);

const PUBLIC_CONTENT_TTL_MS = 60_000;
const PUBLIC_CONTENT_STALE_MS = 30 * 60_000;

interface PublicContentCacheEntry {
  data?: unknown | null;
  expiresAt: number;
  staleUntil: number;
  inFlight?: Promise<unknown | null>;
}

const publicContentCache = new Map<string, PublicContentCacheEntry>();

// Allow cross-origin fetches from any domain (Zenler, course pages, etc.)
function allowPublicCors(res: Response) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.removeHeader('Access-Control-Allow-Credentials');
}

function setPublicJsonCache(res: Response) {
  res.setHeader('Cache-Control', 'public, max-age=30, s-maxage=60, stale-while-revalidate=300');
}

function isRetryableDbError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return message.includes('"neon:retryable":true')
    || message.includes('Failed to acquire permit to connect to the database');
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function fetchContentData(key: string): Promise<unknown | null> {
  try {
    const row = await getContent(key);
    return row?.data && typeof row.data === 'object' ? row.data : null;
  } catch (err) {
    if (!isRetryableDbError(err)) throw err;
    await sleep(250);
    const row = await getContent(key);
    return row?.data && typeof row.data === 'object' ? row.data : null;
  }
}

async function getPublicContentData(key: string): Promise<unknown | null> {
  const now = Date.now();
  const existing = publicContentCache.get(key);

  if (existing && existing.data !== undefined && existing.expiresAt > now) {
    return existing.data;
  }

  if (existing?.inFlight) {
    try {
      return await existing.inFlight;
    } catch (err) {
      if (existing.data !== undefined && existing.staleUntil > now) return existing.data;
      throw err;
    }
  }

  const entry = existing ?? { expiresAt: 0, staleUntil: 0 };
  const inFlight = fetchContentData(key)
    .then(data => {
      publicContentCache.set(key, {
        data,
        expiresAt: Date.now() + PUBLIC_CONTENT_TTL_MS,
        staleUntil: Date.now() + PUBLIC_CONTENT_STALE_MS,
      });
      return data;
    })
    .catch(err => {
      if (entry.data !== undefined && entry.staleUntil > Date.now()) {
        publicContentCache.set(key, {
          data: entry.data,
          expiresAt: Date.now() + 5_000,
          staleUntil: entry.staleUntil,
        });
        return entry.data;
      }
      publicContentCache.set(key, {
        data: entry.data,
        expiresAt: 0,
        staleUntil: entry.staleUntil,
      });
      throw err;
    });

  publicContentCache.set(key, {
    data: entry.data,
    expiresAt: entry.expiresAt,
    staleUntil: entry.staleUntil,
    inFlight,
  });

  return inFlight;
}

const FOOTER_UPDATER_SCRIPT = String.raw`(function(){
var script=document.currentScript;
var ENDPOINT=(script&&script.getAttribute('data-vls-footer-endpoint'))||'';
var ROOT_ID=(script&&script.getAttribute('data-vls-footer-id'))||'';
var refreshed=false;
function getRoot(){var el=ROOT_ID?document.getElementById(ROOT_ID):null;if(el)return el;if(script)el=script.previousElementSibling;if(!el||!el.matches||!el.matches('[data-vls-footer="1"]'))el=document.querySelector('[data-vls-footer="1"][data-vls-footer-version="hybrid-2"]')||document.querySelector('[data-vls-footer="1"]');return el;}
if(!ENDPOINT)return;
function esc(v){return String(v==null?'':v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
var D={footerTitle:{size:13,color:'#ffffff',weight:'700',letterSpacing:.07},footerLink:{size:13,color:'#d6dbea',weight:'400',letterSpacing:0},footerContactTitle:{size:13,color:'#ffffff',weight:'700',letterSpacing:.07},footerCopyright:{size:12,color:'#b5bfd6',weight:'400',letterSpacing:0},footerCopyrightLink:{size:12,color:'#cbd5e1',weight:'400',letterSpacing:0}};
function norm(v,k){var d=D[k];if(!v)return Object.assign({text:''},d);if(typeof v==='string')return Object.assign({text:v},d);return {text:v.text||'',size:v.size||d.size,color:v.color||d.color,weight:v.weight||d.weight,letterSpacing:v.letterSpacing==null?d.letterSpacing:v.letterSpacing};}
function sty(t){return 'font-size:'+t.size+'px;font-weight:'+t.weight+';color:'+t.color+';letter-spacing:'+t.letterSpacing+'em;';}
var ICONS={facebook:'<svg width="22" height="22" viewBox="0 0 24 24" fill="#fff"><path d="M18 2h-3a5 5 0 00-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 011-1h3z"/></svg>',twitter:'<svg width="22" height="22" viewBox="0 0 24 24" fill="#fff"><path d="M23 3a10.9 10.9 0 01-3.14 1.53 4.48 4.48 0 00-7.86 3v1A10.66 10.66 0 013 4s-4 9 5 13a11.64 11.64 0 01-7 2c9 5 20 0 20-11.5a4.5 4.5 0 00-.08-.83A7.72 7.72 0 0023 3z"/></svg>',instagram:'<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="2" width="20" height="20" rx="5" ry="5"/><path d="M16 11.37A4 4 0 1112.63 8 4 4 0 0116 11.37z"/><line x1="17.5" y1="6.5" x2="17.51" y2="6.5"/></svg>',linkedin:'<svg width="22" height="22" viewBox="0 0 24 24" fill="#fff"><path d="M16 8a6 6 0 016 6v7h-4v-7a2 2 0 00-2-2 2 2 0 00-2 2v7h-4v-7a6 6 0 016-6zM2 9h4v12H2z"/><circle cx="4" cy="4" r="2"/></svg>',youtube:'<svg width="22" height="22" viewBox="0 0 24 24" fill="#fff"><path d="M22.54 6.42a2.78 2.78 0 00-1.95-1.96C18.88 4 12 4 12 4s-6.88 0-8.59.46a2.78 2.78 0 00-1.95 1.96A29 29 0 001 12a29 29 0 00.46 5.58A2.78 2.78 0 003.41 19.6C5.12 20 12 20 12 20s6.88 0 8.59-.46a2.78 2.78 0 001.95-1.95A29 29 0 0023 12a29 29 0 00-.46-5.58z"/><polygon points="9.75 15.02 15.5 12 9.75 8.98 9.75 15.02" fill="#0f2155"/></svg>',tiktok:'<svg width="22" height="22" viewBox="0 0 24 24" fill="#fff"><path d="M19.59 6.69a4.83 4.83 0 01-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 01-2.88 2.5 2.89 2.89 0 01-2.89-2.89 2.89 2.89 0 012.89-2.89c.28 0 .54.04.79.1V9.01a6.34 6.34 0 00-.79-.05 6.34 6.34 0 00-6.34 6.34 6.34 6.34 0 006.34 6.34 6.34 6.34 0 006.33-6.34V8.69a8.18 8.18 0 004.77 1.52V6.76a4.85 4.85 0 01-1-.07z"/></svg>',whatsapp:'<svg width="22" height="22" viewBox="0 0 24 24" fill="#fff"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z"/><path d="M11.922 2C6.477 2 2 6.477 2 11.922c0 1.832.498 3.546 1.368 5.025L2 22l5.207-1.336A9.88 9.88 0 0011.922 22C17.367 22 22 17.367 22 11.922S17.367 2 11.922 2zm0 18.153a8.23 8.23 0 01-4.195-1.148l-.3-.178-3.09.793.82-3.009-.196-.308a8.23 8.23 0 01-1.273-4.38c0-4.554 3.706-8.26 8.234-8.26 4.528 0 8.234 3.706 8.234 8.26 0 4.554-3.706 8.23-8.234 8.23z"/></svg>'};
function col(titleVal,bodyHtml,key){var title=norm(titleVal,key||'footerTitle');return '<div class="vlsft-col"><div class="vlsft-hdr" onclick="vlsFtTog(this)"><span style="font-family:Poppins,sans-serif;font-size:13px;font-weight:700;color:#fff;margin:0;text-transform:uppercase;letter-spacing:.07em;text-align:left;'+sty(title)+'">'+esc(title.text)+'</span><span class="vlsft-arrow">&#9660;</span></div><div class="vlsft-body">'+bodyHtml+'</div></div>';}
function render(data){data=data||{};var sections=Array.isArray(data.sections)?data.sections:[];var contact=data.contact||{};var copyright=data.copyright||{links:[]};var css='.vlsft-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:40px;padding-bottom:32px;}.vlsft-hdr{margin-bottom:16px;display:flex;justify-content:space-between;align-items:center;cursor:default;}.vlsft-arrow{display:none;font-size:18px;color:rgba(255,255,255,.7);line-height:1;}.vlsft-body{display:block;}@media(max-width:768px){.vlsft-grid{display:block;}.vlsft-col{border-bottom:1px solid rgba(255,255,255,.12);}.vlsft-col:first-child{border-top:1px solid rgba(255,255,255,.12);margin-top:8px;}.vlsft-hdr{cursor:pointer;padding:14px 0;margin-bottom:0;}.vlsft-arrow{display:inline-block;transition:transform .25s;}.vlsft-body{display:none;padding-bottom:14px;}.vlsft-col.open .vlsft-body{display:block;}.vlsft-col.open .vlsft-arrow{transform:rotate(180deg);}}';var ls='color:rgba(255,255,255,.8);text-decoration:none;font-size:13px;font-family:Poppins,sans-serif;display:block;margin-bottom:9px;line-height:1.4;text-align:left;';var h='<footer id="'+esc(ROOT_ID)+'" class="vlsft-generated" data-vls-footer="1" data-vls-footer-endpoint="'+esc(ENDPOINT)+'" data-vls-footer-version="hybrid-3" style="background:#0f2155;color:#fff;font-family:Poppins,sans-serif;"><style>'+css+'</style><div style="padding:52px 40px 0;"><div class="vlsft-grid">';sections.forEach(function(sec){var body=(sec.links||[]).filter(function(l){return l.label;}).map(function(l){var label=norm(l.label,'footerLink');return '<a href="'+esc(l.url||'#')+'" style="'+ls+sty(label)+'">'+esc(label.text)+'</a>';}).join('');h+=col(sec.title,body,'footerTitle');});var addr=norm(contact.address,'footerLink'),email=norm(contact.email,'footerLink'),wa=norm(contact.whatsapp,'footerLink'),body='';if(addr.text)body+='<div style="line-height:1.75;margin-bottom:12px;font-family:Poppins,sans-serif;text-align:left;'+sty(addr)+'">'+esc(addr.text).replace(/\n/g,'<br>')+'</div>';if(email.text)body+='<a href="mailto:'+esc(email.text)+'" style="'+ls+sty(email)+'">'+esc(email.text)+'</a>';if(wa.text){var waNum=wa.text.replace(/[\s\-()]/g,'').replace(/^\+/,'');body+='<a href="https://wa.me/'+waNum+'" style="'+ls+sty(wa)+'">'+esc(wa.text)+'</a>';}h+=col(contact.title,body,'footerContactTitle')+'</div>';var socials=(data.socials||[]).filter(function(s){return s.url;});h+='<div style="display:flex;justify-content:flex-end;align-items:center;padding:12px 0;border-bottom:1px solid rgba(255,255,255,.12);">';if(socials.length){h+='<div style="display:flex;gap:18px;align-items:center;">';socials.forEach(function(s){h+='<a href="'+esc(s.url)+'" target="_blank" rel="noopener" style="display:inline-flex;opacity:.85;line-height:0;">'+(ICONS[s.platform]||'')+'</a>';});h+='</div>';}h+='</div><div style="padding:18px 0;text-align:left;">';var cpLinks=(copyright.links||[]).filter(function(l){return l.label;});if(cpLinks.length){h+='<div style="display:flex;flex-wrap:wrap;gap:24px;margin-bottom:8px;text-align:left;">';cpLinks.forEach(function(l){var label=norm(l.label,'footerCopyrightLink');h+='<a href="'+esc(l.url||'#')+'" style="font-family:Poppins,sans-serif;text-decoration:none;white-space:nowrap;text-align:left;'+sty(label)+'">'+esc(label.text)+'</a>';});h+='</div>';}var cp=norm(copyright.text,'footerCopyright');if(cp.text)h+='<div style="font-family:Poppins,sans-serif;text-align:left;'+sty(cp)+'">'+esc(cp.text)+'</div>';return h+'</div></div></footer>';}
window.vlsFtTog=window.vlsFtTog||function(h){if(window.innerWidth>768)return;var c=h.parentElement,o=c.classList.contains('open');document.querySelectorAll('.vlsft-col').forEach(function(x){x.classList.remove('open');});if(!o)c.classList.add('open');};
function refresh(){if(refreshed)return;refreshed=true;var root=getRoot();if(!root)return;fetch(ENDPOINT,{cache:'default',mode:'cors'}).then(function(r){if(!r.ok)throw new Error('HTTP '+r.status);return r.json();}).then(function(payload){var data=payload&&(payload.footer||payload);if(data&&data.sections){root.outerHTML=render(data);}}).catch(function(error){if(window.console&&console.warn)console.warn('VLS footer update failed:',error);});}
if(document.readyState==='loading'){document.addEventListener('DOMContentLoaded',refresh,{once:true});}else{refresh();}
})();`;

router.options('/footer-updater.js', (_req, res) => {
  allowPublicCors(res);
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.status(204).end();
});

router.get('/footer-updater.js', (_req: Request, res: Response) => {
  allowPublicCors(res);
  res.setHeader('Cache-Control', 'no-store');
  res.type('application/javascript');
  res.send(FOOTER_UPDATER_SCRIPT);
});

router.options('/course-finder-banner.js', (_req, res) => {
  allowPublicCors(res);
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.status(204).end();
});

router.get('/course-finder-banner.js', (_req: Request, res: Response) => {
  allowPublicCors(res);
  res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=600');
  res.type('application/javascript');
  res.send(COURSE_FINDER_BANNER_RUNTIME);
});

router.options('/events', (_req, res) => {
  allowPublicCors(res);
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.status(204).end();
});

router.get('/events', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const data = ((await getPublicContentData('vls-events')) as { events?: unknown[] } | null) ?? {};
    allowPublicCors(res);
    setPublicJsonCache(res);
    return res.json({ events: Array.isArray(data.events) ? data.events : [] });
  } catch (err) {
    next(err);
  }
});

router.options('/footer', (_req, res) => {
  allowPublicCors(res);
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.status(204).end();
});

router.get('/footer', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const data = await getPublicContentData('vls-footer');
    allowPublicCors(res);
    setPublicJsonCache(res);
    return res.json({ footer: data });
  } catch (err) {
    next(err);
  }
});

router.options('/footer-v2', (_req, res) => {
  allowPublicCors(res);
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.status(204).end();
});

router.get('/footer-v2', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const data = await getPublicContentData('vls-footer-v2');
    allowPublicCors(res);
    setPublicJsonCache(res);
    return res.json({ footer: data });
  } catch (err) {
    next(err);
  }
});

router.options('/footer-v2-updater.js', (_req, res) => {
  allowPublicCors(res);
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.status(204).end();
});

router.get('/footer-v2-updater.js', (_req: Request, res: Response) => {
  allowPublicCors(res);
  res.setHeader('Cache-Control', 'no-store');
  res.type('application/javascript');
  res.send(FOOTER_V2_UPDATER_SCRIPT);
});

router.options('/blog', (_req, res) => {
  allowPublicCors(res);
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.status(204).end();
});

router.get('/blog', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const data = ((await getPublicContentData('vls-blog-posts')) as { posts?: BlogPost[] } | null) ?? {};
    const posts = Array.isArray(data.posts) ? data.posts.filter(post => post.status === 'published') : [];
    allowPublicCors(res);
    setPublicJsonCache(res);
    return res.json({ posts });
  } catch (err) {
    next(err);
  }
});

router.options('/bpp-books', (_req, res) => {
  allowPublicCors(res);
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.status(204).end();
});

router.get('/bpp-books', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    allowPublicCors(res);
    setPublicJsonCache(res);
    return res.json({
      books: await listPublicBooks(),
      discountPercent: await getBppBookDiscountPercent(),
    });
  } catch (err) {
    next(err);
  }
});

router.options('/newsletter/subscribe', (_req, res) => {
  allowPublicCors(res);
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept');
  res.status(204).end();
});

function unsubscribePage(title: string, message: string): string {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title></head>
<body style="margin:0;background:#eef2f7;font-family:Arial,Helvetica,sans-serif;color:#334155;">
<div style="max-width:480px;margin:48px auto;padding:32px 24px;background:#fff;border:1px solid #e2e8f0;border-radius:12px;">
<h1 style="margin:0 0 12px;font-size:20px;color:#0f1e3c;">${title}</h1>
<p style="margin:0 0 20px;line-height:1.6;">${message}</p>
<a href="https://vls-online.com/" style="color:#204280;">Go to vls-online.com</a>
</div></body></html>`;
}

// One link stops every checkout reminder to that address. POST is for one-click unsubscribe in mail apps.
async function handleCheckoutFollowupUnsubscribe(req: Request, res: Response): Promise<void> {
  const token = String(req.query.token ?? '').trim();
  res.setHeader('Cache-Control', 'no-store');
  if (!token || token.length > 100) {
    res.status(400).type('html').send(unsubscribePage('Link not recognised', 'This unsubscribe link is incomplete. Please use the full link from the email.'));
    return;
  }
  try {
    const found = await unsubscribeCheckoutFollowups(token);
    if (!found) {
      res.status(404).type('html').send(unsubscribePage('Link not recognised', 'We could not find this reminder. You will not receive further reminders from this link.'));
      return;
    }
    res.status(200).type('html').send(unsubscribePage('You are unsubscribed', 'You will not receive any more checkout reminders from VLS Online.'));
  } catch (err) {
    console.error('[public/checkout-followups/unsubscribe]', err);
    res.status(500).type('html').send(unsubscribePage('Something went wrong', 'Please try the link again in a few minutes, or reply to the email and we will remove you.'));
  }
}

router.get('/checkout-followups/unsubscribe', handleCheckoutFollowupUnsubscribe);
router.post('/checkout-followups/unsubscribe', handleCheckoutFollowupUnsubscribe);

const schoolDashboardRateLimit = rateLimit({
  name: 'school-dashboard',
  limit: 20,
  windowMs: 15 * 60 * 1000,
});

router.options('/school-dashboard', (_req, res) => {
  allowPublicCors(res);
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.status(204).end();
});

router.post('/school-dashboard', schoolDashboardRateLimit, async (req: Request, res: Response, next: NextFunction) => {
  allowPublicCors(res);
  res.setHeader('Cache-Control', 'no-store');
  try {
    const dashboard = await loadSchoolDashboard(req.body?.email);
    return res.json({ ok: true, ...dashboard });
  } catch (err) {
    next(err);
  }
});

router.post('/newsletter/subscribe', async (req: Request, res: Response) => {
  try {
    allowPublicCors(res);
    const { subscribeToNewsletter, subscribeToWebinarAlerts } = await import('../services/newsletterService');
    const email = String(req.body?.email ?? '').trim();
    const firstName = String(req.body?.firstName ?? '').trim() || null;
    const lastName = String(req.body?.lastName ?? '').trim() || null;
    // list "webinars" is the webinars hub form; anything else is the general newsletter.
    const list = String(req.body?.list ?? '').trim().toLowerCase();
    const subscribe = list === 'webinars' ? subscribeToWebinarAlerts : subscribeToNewsletter;
    const result = await subscribe({ email, firstName, lastName });
    return res.json({
      ok: true,
      data: {
        email: result.email,
        subscribed: result.subscribed,
        alreadySubscribed: result.alreadySubscribed,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to subscribe';
    allowPublicCors(res);
    return res.status(400).json({ ok: false, error: message });
  }
});

// ── Webinars (read by vls-online.com) ───────────────────────────────────────

const webinarRegisterRateLimit = rateLimit({
  name: 'webinar-register',
  limit: 6,
  windowMs: 15 * 60 * 1000,
  // The website calls this from its server, so every visitor shares one IP. Limit per email instead.
  keyFrom: (req) => {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    return email ? `email:${email}` : null;
  },
});

router.get('/webinars', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    allowPublicCors(res);
    setPublicJsonCache(res);
    const { listPublicWebinars } = await import('../models/webinar');
    return res.json({ ok: true, data: await listPublicWebinars() });
  } catch (err) {
    next(err);
  }
});

router.get('/webinars/:slug', async (req: Request, res: Response, next: NextFunction) => {
  try {
    allowPublicCors(res);
    const { getPublicWebinarRow, toPublicWebinar, WEBINAR_SLUG_PATTERN } = await import('../models/webinar');
    const slug = String(req.params.slug ?? '').toLowerCase();
    const row = WEBINAR_SLUG_PATTERN.test(slug) ? await getPublicWebinarRow(slug) : null;
    if (!row) return res.status(404).json({ ok: false, error: 'Webinar not found' });
    setPublicJsonCache(res);
    return res.json({ ok: true, data: toPublicWebinar(row) });
  } catch (err) {
    next(err);
  }
});

router.post('/webinars/:slug/register', webinarRegisterRateLimit, async (req: Request, res: Response) => {
  allowPublicCors(res);
  res.setHeader('Cache-Control', 'no-store');
  try {
    const { getWebinarBySlug, WEBINAR_SLUG_PATTERN } = await import('../models/webinar');
    const { parseRegistrationRequest, registerForWebinar } = await import('../services/webinarService');
    const slug = String(req.params.slug ?? '').toLowerCase();
    const webinar = WEBINAR_SLUG_PATTERN.test(slug) ? await getWebinarBySlug(slug) : null;
    if (!webinar || webinar.status === 'draft') return res.status(404).json({ ok: false, error: 'Webinar not found' });
    const input = parseRegistrationRequest(req.body);
    const result = await registerForWebinar(webinar, input, { source: 'website' });
    return res.json({ ok: true, data: { alreadyRegistered: result.alreadyRegistered } });
  } catch (err) {
    const status = typeof (err as { status?: unknown })?.status === 'number' ? (err as { status: number }).status : 500;
    if (status === 500) console.error('[public/webinars/register]', err);
    const message = status === 500 ? "We couldn't save your seat right now. Please try again." : (err as Error).message;
    return res.status(status).json({ ok: false, error: message });
  }
});

export default router;
