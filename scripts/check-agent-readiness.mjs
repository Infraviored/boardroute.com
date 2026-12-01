#!/usr/bin/env node
// Guard, last step of `npm run build`: fails the build when the agent-readable side of dist/ is broken.
//   - every sitemap URL whose page is not noindex has a non-empty .md twin with a "# " heading,
//     and its HTML links the twin with <link rel="alternate" type="text/markdown"> (target exists)
//   - noindex pages have neither twin nor link
//   - robots.txt: the AI group has exactly the Allow/Disallow set of `*`, plus Content-Signal and Sitemap
//   - llms.txt mentions .md; the IndexNow key file exists in dist/ and matches the key in indexnow-submit.mjs
//
//   node scripts/check-agent-readiness.mjs [outDir]     (default: dist)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(ROOT, process.argv[2] || 'dist');
const errors = [];
const bad = (m) => errors.push(m);
const read = (f) => fs.readFileSync(path.join(OUT, f), 'utf8');

// ---- pages and twins
const locs = [...read('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname);
let twins = 0;
for (const route of locs) {
  const htmlFile = path.join(route.replace(/^\//, ''), 'index.html');
  if (!fs.existsSync(path.join(OUT, htmlFile))) { bad(`${route}: ${htmlFile} missing`); continue; }
  const html = read(htmlFile);
  const noindex = /<meta[^>]+name="robots"[^>]+noindex/i.test(html);
  const twin = route === '/' ? 'index.md' : route.replace(/^\//, '').replace(/\/$/, '') + '.md';
  const link = html.match(/<link[^>]+rel="alternate"[^>]+type="text\/markdown"[^>]*>/i)?.[0];
  if (noindex) {
    if (fs.existsSync(path.join(OUT, twin))) bad(`${route}: noindex page has a twin`);
    if (link) bad(`${route}: noindex page links a Markdown twin`);
    continue;
  }
  twins++;
  if (!fs.existsSync(path.join(OUT, twin))) { bad(`${route}: twin ${twin} missing`); continue; }
  const md = read(twin);
  if (!md.trim()) bad(`${route}: twin ${twin} is empty`);
  else if (!/^# \S/m.test(md)) bad(`${route}: twin ${twin} has no "# " heading`);
  const href = link?.match(/href="([^"]+)"/)?.[1];
  if (!href) bad(`${route}: no <link rel="alternate" type="text/markdown">`);
  else if (href !== '/' + twin) bad(`${route}: alternate link points to ${href}, twin is /${twin}`);
}

// ---- robots.txt: groups = blocks of User-agent lines followed by rules
const groups = [];
for (const line of read('robots.txt').split('\n').map((l) => l.replace(/#.*/, '').trim()).filter(Boolean)) {
  const m = /^([A-Za-z-]+):\s*(.*)$/.exec(line);
  if (!m) continue;
  const [, key, value] = m;
  const last = groups[groups.length - 1];
  if (key.toLowerCase() === 'user-agent') {
    if (last && !last.rules.length) last.agents.push(value);
    else groups.push({ agents: [value], rules: [] });
  } else if (last && ['allow', 'disallow', 'content-signal'].includes(key.toLowerCase())) {
    last.rules.push(`${key}: ${value}`);
  }
}
const robots = read('robots.txt');
const star = groups.find((g) => g.agents.includes('*'));
const ai = groups.find((g) => g.agents.includes('GPTBot'));
if (!star) bad('robots.txt: no "User-agent: *" group');
if (!ai) bad('robots.txt: no named AI group (GPTBot)');
if (star && ai) {
  const paths = (g) => g.rules.filter((r) => /^(Allow|Disallow):/i.test(r)).sort().join('|');
  if (paths(star) !== paths(ai)) bad(`robots.txt: AI group rules differ from *: [${paths(ai)}] vs [${paths(star)}]`);
  for (const [name, g] of [['*', star], ['AI', ai]]) {
    if (!g.rules.some((r) => /^Content-Signal:/i.test(r))) bad(`robots.txt: ${name} group has no Content-Signal`);
  }
  for (const a of ['GPTBot', 'ClaudeBot', 'PerplexityBot', 'Google-Extended', 'Bingbot']) {
    if (!ai.agents.includes(a)) bad(`robots.txt: ${a} not in the AI group`);
  }
}
if (!/^Sitemap:\s*https:\/\/boardroute\.com\/sitemap\.xml/m.test(robots)) bad('robots.txt: no Sitemap line');

// ---- llms.txt
if (!/\.md\b/.test(read('llms.txt'))) bad('llms.txt does not mention Markdown (.md)');

// ---- IndexNow key
const key = /const KEY = '([0-9a-f]{32})'/.exec(fs.readFileSync(path.join(ROOT, 'scripts', 'indexnow-submit.mjs'), 'utf8'))?.[1];
if (!key) bad('indexnow-submit.mjs: KEY not found');
else if (!fs.existsSync(path.join(OUT, `${key}.txt`))) bad(`IndexNow key file ${key}.txt missing in ${OUT}`);
else if (read(`${key}.txt`).trim() !== key) bad(`IndexNow key file ${key}.txt does not contain the key`);

if (errors.length) {
  console.error(`agent readiness: ${errors.length} problem(s)\n  ${errors.join('\n  ')}`);
  process.exit(1);
}
console.log(`agent readiness: ok (${twins} Markdown twins, robots groups agree, llms.txt, IndexNow key)`);
