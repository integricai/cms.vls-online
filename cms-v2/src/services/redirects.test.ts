import assert from 'node:assert/strict';
import {
  normalizeRedirectInput,
  normalizeSourcePath,
  normalizeTargetUrl,
  parseRedirectCsv,
  redirectState,
  redirectTemplateCsv,
  resolveTargetUrl,
} from '../../shared/redirects';
import { buildListItem } from './cloudflareBulkRedirects';

const hosts = ['staging.vls-online.com', 'vls-online.com'];

// Old URL: path, full URL, host/path all become a path.
assert.equal(normalizeSourcePath('/old-page'), '/old-page');
assert.equal(normalizeSourcePath('old-page'), '/old-page');
assert.equal(normalizeSourcePath('https://vls-online.com/courses/acca'), '/courses/acca');
assert.equal(normalizeSourcePath('vls-online.com/blog/x'), '/blog/x');
assert.throws(() => normalizeSourcePath('/a?b=1'), /query string/);
assert.throws(() => normalizeSourcePath('/'), /home page/);
assert.throws(() => normalizeSourcePath(''), /old URL/);

// Redirect URL: path or full URL.
assert.equal(normalizeTargetUrl('/new'), '/new');
assert.equal(normalizeTargetUrl('https://school.vls-online.com/x?y=1'), 'https://school.vls-online.com/x?y=1');
assert.equal(normalizeTargetUrl('new-page'), '/new-page');
assert.throws(() => normalizeTargetUrl('//evil.com'), /single/);

// Defaults: 301 and pass query string.
const input = normalizeRedirectInput({ sourcePath: '/a', targetUrl: '/b' }, hosts);
assert.equal(input.statusCode, 301);
assert.equal(input.preserveQuery, true);
assert.throws(() => normalizeRedirectInput({ sourcePath: '/a', targetUrl: 'https://vls-online.com/a/' }, hosts), /same/);
assert.throws(() => normalizeRedirectInput({ sourcePath: '/a', targetUrl: '/b', statusCode: 307 }, hosts), /301 or 302/);

// Path targets stay on each environment's host.
assert.equal(resolveTargetUrl('/b', 'staging.vls-online.com'), 'https://staging.vls-online.com/b');
assert.equal(resolveTargetUrl('https://x.com/b', 'staging.vls-online.com'), 'https://x.com/b');

const item = buildListItem({ host: 'staging.vls-online.com' }, {
  sourcePath: '/a', targetUrl: '/b', statusCode: 302, preserveQuery: false, subpathMatching: false, preservePathSuffix: false,
});
assert.deepEqual(item.redirect, {
  source_url: 'staging.vls-online.com/a',
  target_url: 'https://staging.vls-online.com/b',
  status_code: 302,
  preserve_query_string: false,
  include_subdomains: false,
  subpath_matching: false,
  preserve_path_suffix: false,
});

// Template parses back without errors.
const template = parseRedirectCsv(redirectTemplateCsv(), hosts);
assert.equal(template.length, 3);
assert.ok(template.every(row => row.input && !row.error));
assert.equal(template[2].input?.statusCode, 302);
assert.equal(template[2].input?.preserveQuery, false);

// Cloudflare export (no header, 7 columns) and quoted cells, duplicates, bad rows.
const rows = parseRedirectCsv([
  'vls-online.com/old-a,https://vls-online.com/new-a,301,true,false,false,false',
  '"/old-b","/new,b",302,no',
  '/old-a,/other,301,yes',
  '/bad?x=1,/y,301,yes',
].join('\n'), hosts);
assert.equal(rows[0].input?.sourcePath, '/old-a');
assert.equal(rows[1].input?.targetUrl, '/new,b');
assert.match(rows[2].error ?? '', /line 1/);
assert.match(rows[3].error ?? '', /query string/);

// Status colours.
assert.equal(redirectState({ enabled: true, stagingLive: true, productionLive: true }), 'production');
assert.equal(redirectState({ enabled: true, stagingLive: true, productionLive: false }), 'staging');
assert.equal(redirectState({ enabled: true, stagingLive: false, productionLive: false }), 'off');
assert.equal(redirectState({ enabled: false, stagingLive: true, productionLive: true }), 'off');

console.log('redirects tests passed');
