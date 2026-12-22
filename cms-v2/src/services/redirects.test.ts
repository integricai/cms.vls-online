import assert from 'node:assert/strict';
import {
  normalizeRedirectInput,
  normalizeSourcePath,
  normalizeTargetUrl,
  parseRedirectCsv,
  redirectListLabel,
  redirectState,
  redirectTemplateCsv,
  resolveTargetUrl,
} from '../../shared/redirects';
import { buildListItem, planSync } from './cloudflareBulkRedirects';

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

// List labels.
assert.equal(redirectListLabel('storyblok_legacy_redirects'), 'Storyblok legacy');
assert.equal(redirectListLabel('vault_redirects_staging'), 'Vault staging');

// Several production lists: rows go to their own list, duplicates elsewhere are cleared,
// and www. copies are kept in step.
{
  const config = { host: 'vls-online.com', listName: 'main_list' };
  const cfItem = (id: string, source: string, target: string) => ({
    id,
    redirect: {
      source_url: source, target_url: target, status_code: 301, preserve_query_string: true,
      include_subdomains: false, subpath_matching: false, preserve_path_suffix: false,
    },
  });
  const lists = [
    { name: 'main_list', id: 'm', items: [cfItem('m1', 'vls-online.com/courses/fullaccess', 'https://vls-online.com/courses/new')] },
    {
      name: 'storyblok_legacy_redirects',
      id: 's',
      items: [
        cfItem('s1', 'vls-online.com/courses/fullaccess', 'https://vls-online.com/old-target'),
        cfItem('s2', 'www.vls-online.com/courses/fullaccess', 'https://www.vls-online.com/old-target'),
        cfItem('s3', 'vls-online.com/aboutacca', 'https://vls-online.com/about-acca'),
        cfItem('s4', 'www.vls-online.com/aboutacca', 'https://www.vls-online.com/about-acca'),
        cfItem('s5', 'https://vls-online.com/terms', 'https://vls-online.com/terms-and-conditions'),
      ],
    },
  ];
  const row = (sourcePath: string, targetUrl: string, productionList: string | null) => ({
    sourcePath, targetUrl, statusCode: 301 as const, preserveQuery: true,
    subpathMatching: false, preservePathSuffix: false, productionList,
  });

  // Unchanged storyblok row with its www copy: nothing to do.
  let plan = planSync(config, lists, { upsert: [row('/aboutacca', '/about-acca', 'storyblok_legacy_redirects')], removePaths: [] });
  assert.equal(plan.deletes.size, 0);
  assert.equal(plan.adds.size, 0);

  // Changed storyblok row: both items replaced in the storyblok list, www copy kept.
  plan = planSync(config, lists, { upsert: [row('/aboutacca', '/about', 'storyblok_legacy_redirects')], removePaths: [] });
  assert.deepEqual([...plan.deletes.get('storyblok_legacy_redirects')!].sort(), ['s3', 's4']);
  assert.deepEqual(plan.adds.get('storyblok_legacy_redirects')!.map(item => item.redirect.source_url),
    ['vls-online.com/aboutacca', 'www.vls-online.com/aboutacca']);
  assert.equal(plan.adds.get('storyblok_legacy_redirects')![1].redirect.target_url, 'https://www.vls-online.com/about');

  // Main-list row that is also in the storyblok list: the duplicates go, one list keeps it.
  plan = planSync(config, lists, { upsert: [row('/courses/fullaccess', '/courses/new', null)], removePaths: [] });
  assert.deepEqual([...plan.deletes.get('storyblok_legacy_redirects')!].sort(), ['s1', 's2']);
  assert.deepEqual([...plan.deletes.get('main_list')!], ['m1']);
  assert.deepEqual(plan.adds.get('main_list')!.map(item => item.redirect.source_url),
    ['vls-online.com/courses/fullaccess', 'www.vls-online.com/courses/fullaccess']);
  assert.equal(plan.adds.has('storyblok_legacy_redirects'), false);

  // Remove: every list, any scheme or www form.
  plan = planSync(config, lists, { upsert: [], removePaths: ['/terms', '/aboutacca'] });
  assert.deepEqual([...plan.deletes.get('storyblok_legacy_redirects')!].sort(), ['s3', 's4', 's5']);

  // A list that no longer exists falls back to the main list.
  plan = planSync(config, lists, { upsert: [row('/new-one', '/x', 'gone_list')], removePaths: [] });
  assert.deepEqual(plan.adds.get('main_list')!.map(item => item.redirect.source_url), ['vls-online.com/new-one']);
}

console.log('redirects tests passed');
