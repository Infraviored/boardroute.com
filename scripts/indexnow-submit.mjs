#!/usr/bin/env node
// Tell Bing, Copilot, Yandex, Naver and Seznam which pages changed (IndexNow).
// Run it AFTER a deploy, never as part of the build: submitting a URL whose new content is not live yet
// asks a crawler to come and confirm the old page.
//
//   npm run indexnow                 only URLs whose built HTML or Markdown twin changed since last time
//   node scripts/indexnow-submit.mjs --all       every URL in dist/sitemap.xml
//   node scripts/indexnow-submit.mjs --dry-run   print what would be sent; no network, no state written
//
// Changed = the SHA-256 of dist/<page>/index.html plus its .md twin differs from the state file
// .indexnow-state.json in the repo root (gitignored: it records what THIS checkout told the engines).
// A missing state file means the first run submits everything. The state is only written after the
// endpoint answered 200/202, and only for the URLs that were in that submission.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const HOST = 'boardroute.com';
const KEY = '7bdec6482d03c8f25479137203488daf';
const ENDPOINT = 'https://api.indexnow.org/indexnow';
const STATE_FILE = path.join(ROOT, '.indexnow-state.json');

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const all = args.includes('--all');

function fail(message) {
  console.error(`indexnow: ${message}`);
  process.exit(1);
}

const keyFile = path.join(ROOT, 'public', `${KEY}.txt`);
if (!fs.existsSync(keyFile)) fail(`key file missing: ${keyFile}`);
if (fs.readFileSync(keyFile, 'utf8').trim() !== KEY) fail('key file contents do not match the key');
if (!fs.existsSync(path.join(DIST, 'sitemap.xml'))) fail('dist/sitemap.xml missing, run npm run build first');

const locs = [...fs.readFileSync(path.join(DIST, 'sitemap.xml'), 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);

// noindex pages are in the sitemap only if someone put them there; they are not submitted.
function hashOf(loc) {
  const route = new URL(loc).pathname;
  const html = path.join(DIST, route.replace(/^\//, ''), 'index.html');
  if (!fs.existsSync(html)) fail(`${loc}: ${html} does not exist`);
  const h = crypto.createHash('sha256').update(fs.readFileSync(html));
  const twin = path.join(DIST, route === '/' ? 'index.md' : route.replace(/^\//, '').replace(/\/$/, '') + '.md');
  if (fs.existsSync(twin)) h.update(fs.readFileSync(twin));
  return h.digest('hex');
}

const current = Object.fromEntries(locs.map((l) => [l, hashOf(l)]));
let state = {};
try {
  state = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
} catch {
  if (!all) console.log('indexnow: no previous state, submitting all');
}

const urls = all ? locs : locs.filter((l) => state[l] !== current[l]);
console.log(`indexnow: ${urls.length} to submit, ${locs.length - urls.length} unchanged`);
if (urls.length === 0) process.exit(0);

if (dryRun) {
  console.log(`indexnow: would submit ${urls.length} URLs (dry run, no request, state untouched)`);
  for (const u of urls) console.log(`  ${u}`);
  process.exit(0);
}

const res = await fetch(ENDPOINT, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify({ host: HOST, key: KEY, keyLocation: `https://${HOST}/${KEY}.txt`, urlList: urls }),
});

// 200 accepted, 202 accepted while the key is still being verified; 403 = key file not reachable, 422 = URL not on the host
if (res.status === 200 || res.status === 202) {
  console.log(`indexnow: submitted ${urls.length} URLs (HTTP ${res.status})`);
  const sent = new Set(urls);
  const next = {};
  for (const l of locs) {
    const value = sent.has(l) ? current[l] : state[l];
    if (value !== undefined) next[l] = value;
  }
  fs.writeFileSync(STATE_FILE, JSON.stringify(next, null, 1));
} else {
  fail(`HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
}
