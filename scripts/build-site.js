// Static, crawlable explainer pages for the website, built from docs/how-it-works/*.md after
// `vite build`. The app stays at "/"; this adds
//   /how-it-works/                 hub page
//   /how-it-works/<slug>/          one page per article (01-foo-bar.md -> foo-bar)
//   /sitemap.xml, /robots.txt
// Board figures: a comment `<!-- board: <name> | <caption> -->` in the Markdown is replaced by an
// SVG of docs/how-it-works/figures/<name>.json, rendered with the app's own renderer. If a code
// block follows the comment (the text version for Markdown readers), the figure replaces it.
//
//   node scripts/build-site.js [outDir]     (default: dist)
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from 'fs';
import { execFileSync } from 'child_process';
import { join, dirname, resolve } from 'path';
import { fileURLToPath } from 'url';
import { Marked } from 'marked';
import { generateBoardSVG } from '../src/engine/render-utils.js';
import { modules, modulePath, exampleOf, footprintSvg, circuitLink } from './parts-lib.js';
import { NOTES } from './part-notes.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'docs', 'how-it-works');
const OUT = resolve(ROOT, process.argv[2] || 'dist');
const SITE = 'https://boardroute.com';
const BASE = '/how-it-works/';
const TODAY = new Date().toISOString().slice(0, 10);
// last commit date of a source file (YYYY-MM-DD), the build date when git has none (new, untracked file)
const gitDate = (file) => {
    try { return execFileSync('git', ['log', '-1', '--format=%cs', '--', file], { cwd: ROOT, encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || TODAY; }
    catch { return TODAY; }
};
// <title>: the first variant that fits 60 characters, with the " | boardroute" suffix if that still fits
const SUFFIX = ' | boardroute';
function fitTitle(...variants) {
    for (const v of variants) { if ((v + SUFFIX).length <= 60) return v + SUFFIX; if (v.length <= 60) return v; }
    return variants[variants.length - 1];
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const stripTags = (s) => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
// GitHub-compatible heading anchors, so links like 03-...md#repair-instead-of-starting-over keep working
const anchor = (text) => text.toLowerCase().trim().replace(/[^\w\s-]/g, '').replace(/\s/g, '-');
const slugOf = (file) => file.replace(/^\d+-/, '').replace(/\.md$/, '');
const urlOf = (file) => BASE + slugOf(file) + '/';

// Article list and one-line summaries come from the README table.
const readme = readFileSync(join(SRC, 'README.md'), 'utf-8');
const summaries = new Map();
for (const m of readme.matchAll(/^\|\s*\d+\s*\|\s*\[([^\]]+)\]\(([^)]+)\)\s*\|\s*(.+?)\s*\|\s*(.+?)\s*\|$/gm)) summaries.set(m[2], { nav: m[1], seoTitle: m[3], summary: m[4] });
const files = readdirSync(SRC).filter(f => /^\d+-.*\.md$/.test(f)).sort();

function rewriteHref(href) {
    const m = href.match(/^(\d+-[\w-]+\.md)(#.*)?$/);
    return m ? urlOf(m[1]) + (m[2] || '') : href;
}

// figure -> example circuit in the app (public/examples.json), for an "open in the app" link
const FIGURE_EXAMPLE = { 'blinker555': 'blinker-555', 'caps-k5-jumper': 'caps-k5', 'caps-k33-jumper': null, 'motor-l293d': 'motor-l293d' };

function layoutSvg(L, caption, info = {}) {
    const comps = L.components.map(c => ({ ...c, name: c.id, ...info[c.id], pins: c.pins.map(p => ({ ...p, col: c.ox + p.dCol, row: c.oy + p.dRow })) }));
    return generateBoardSVG(comps, L.wires)
        .replace(/@import url\([^)]*\);?/, '') // the page already loads the fonts
        .replace('<svg ', `<svg role="img" aria-label="${esc(caption)}" `);
}

function boardFigure(name, caption) {
    const svg = layoutSvg(JSON.parse(readFileSync(join(SRC, 'figures', `${name}.json`), 'utf-8')), caption);
    const ex = FIGURE_EXAMPLE[name];
    const link = ex ? ` <a class="try-link" href="/?example=${ex}">Open in boardroute →</a>` : '';
    return `<figure class="board"><div class="figscroll">${svg}</div><figcaption>${esc(caption)}${link}</figcaption></figure>`;
}

function render(md) {
    const headings = [];
    const marked = new Marked({
        gfm: true,
        walkTokens(t) { if (t.type === 'link') t.href = rewriteHref(t.href); },
        renderer: {
            heading({ tokens, depth, text }) {
                const id = anchor(text);
                const inner = this.parser.parseInline(tokens);
                if (depth === 2 || depth === 3) headings.push({ depth, id, text: stripTags(inner) });
                if (depth === 1) return `<h1>${inner}</h1>\n`;
                return `<h${depth} id="${id}"><a class="hash" href="#${id}" aria-hidden="true">#</a>${inner}</h${depth}>\n`;
            },
        },
    });
    // figure markers (optionally swallowing the text-version code block after them)
    // (placeholders, swapped in after parsing: indented SVG markup would otherwise become a code block)
    const figures = [];
    md = md.replace(/<!--\s*board:\s*([\w-]+)\s*\|\s*([\s\S]*?)-->\s*(```[\s\S]*?```)?/g, (_, name, cap) => {
        figures.push(boardFigure(name, cap.trim()));
        return `\n\nFIGURE${figures.length - 1}\n\n`;
    });
    // tables scroll sideways on phones instead of widening the page
    const html = marked.parse(md).replace(/<table>/g, '<div class="table-wrap"><table>').replace(/<\/table>/g, '</table></div>')
        .replace(/<p>FIGURE(\d+)<\/p>/g, (_, i) => figures[i]);
    return { html, headings };
}

const ANALYTICS = `<script data-goatcounter="${SITE}/stats/count" async src="/stats/count.js"></script>`;

// twin: the page has a Markdown copy at <path without trailing slash>.md (scripts/build-markdown.js); noindex pages have none
function page({ title, description, path, body, jsonld, type = 'article', twin = true, cta = 'Open the autorouter →', image = `${SITE}/og-image.png` }) {
    const url = SITE + path;
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${url}">
${twin ? `<link rel="alternate" type="text/markdown" href="${path.replace(/\/$/, '')}.md" title="This page as Markdown">\n` : ''}<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta property="og:type" content="${type}">
<meta property="og:site_name" content="boardroute">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${image}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${image}">
<meta name="theme-color" content="#0d1117">
<link rel="stylesheet" href="/fonts/fonts.css">
<link rel="stylesheet" href="${BASE}site.css">
${jsonld.map(j => `<script type="application/ld+json">${JSON.stringify(j).replace(/</g, "\\u003c")}</script>`).join("\n")}
${ANALYTICS}
</head>
<body>
<header class="site-head">
  <a class="logo" href="/"><img class="logo-board" src="/logo-board.svg" alt="board"><img class="logo-route" src="/logo-route.svg" alt="route"></a>
  <nav><a href="${BASE}">How it works</a><a href="${BASE}faq/">FAQ</a><a href="/parts/">Parts</a></nav>
  <a class="cta" href="/">${cta}</a>
</header>
${body}
<footer class="site-foot">
  <div class="foot-cols">
    <div><a class="logo" href="/"><img class="logo-board" src="/logo-board.svg" alt="board"><img class="logo-route" src="/logo-route.svg" alt="route"></a><p>Free perfboard autorouter. Everything runs in your browser. Nothing leaves it unless you sign in to save or share a circuit.</p><p class="legal"><a href="/imprint/">Imprint</a> · <a href="/privacy/">Privacy</a></p></div>
    <div><h4>Parts</h4><ul><li><a href="/parts/">Pinouts for perfboard</a></li>${modules.map(m => `<li><a href="${modulePath(m)}">${esc(m.name)}</a></li>`).join('')}<li><a href="/parts.txt">parts.txt (for AI assistants)</a></li></ul></div>
    <div><h4>How it works</h4><ul>${files.map(f => `<li><a href="${urlOf(f)}">${esc(summaries.get(f)?.nav || slugOf(f))}</a></li>`).join('')}</ul></div>
  </div>
</footer>
</body>
</html>
`;
}

function breadcrumb(items) {
    return { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: items.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: SITE + path })) };
}

// Q&A pairs for FAQPage structured data: each "### question" with the paragraphs after it.
function faqEntries(md) {
    return [...md.matchAll(/^### (.+)\n\n([\s\S]*?)(?=\n#{2,3} |\n→ |$(?![\s\S]))/gm)].map(([, q, a]) => ({
        '@type': 'Question', name: q.trim(),
        acceptedAnswer: { '@type': 'Answer', text: stripTags(new Marked().parse(a.replace(/→ \[[^\]]+\]\([^)]+\)/g, ''))).trim().replace(/\s+/g, ' ') },
    }));
}

mkdirSync(join(OUT, 'how-it-works'), { recursive: true });
writeFileSync(join(OUT, 'how-it-works', 'site.css'), readFileSync(join(ROOT, 'scripts', 'site.css')));

const articles = files.map(f => {
    const md = readFileSync(join(SRC, f), 'utf-8');
    const title = md.match(/^# (.+)$/m)[1];
    const meta = summaries.get(f) || { nav: title, seoTitle: title, summary: '' };
    return { f, md, title, ...meta, path: urlOf(f), modified: gitDate(join('docs', 'how-it-works', f)) };
});

articles.forEach((a, i) => {
    const { html: rawHtml, headings } = render(a.md);
    // second call to action after the first section (before the second h2)
    const h2s = [...rawHtml.matchAll(/<h2 /g)];
    const midCta = `<aside class="try try-mid"><p><strong>See it on your own circuit.</strong> Open boardroute, pick an example or paste your circuit, and press Wire. Free, in your browser.</p><a class="cta" href="/">Open boardroute →</a></aside>\n`;
    const html = h2s.length > 1 ? rawHtml.slice(0, h2s[1].index) + midCta + rawHtml.slice(h2s[1].index) : rawHtml;
    const prev = articles[i - 1], next = articles[i + 1];
    const toc = headings.filter(h => h.depth === 2);
    const isFaq = a.f.includes('faq');
    const body = `<main class="article-layout">
  <aside class="toc">
    <p class="toc-title">How it works</p>
    <ol>${articles.map(b => `<li${b === a ? ' class="here"' : ''}><a href="${b.path}">${esc(b.nav)}</a></li>`).join('')}</ol>
    ${toc.length > 1 && !isFaq ? `<p class="toc-title">On this page</p><ul>${toc.map(h => `<li><a href="#${h.id}">${esc(h.text)}</a></li>`).join('')}</ul>` : ''}
  </aside>
  <article class="prose">
    <p class="crumbs"><a href="${BASE}">How it works</a>, part ${i + 1} of ${articles.length}</p>
    ${html}
    <nav class="pager">${prev ? `<a class="prev" href="${prev.path}"><span>Previous</span>${esc(prev.nav)}</a>` : '<span></span>'}${next ? `<a class="next" href="${next.path}"><span>Next</span>${esc(next.nav)}</a>` : ''}</nav>
    <aside class="try"><p><strong>Try it yourself.</strong> Pick one of the example circuits or describe your own, press Wire and then Compact, and watch the board shrink. It runs in your browser and is free.</p><a class="cta" href="/">Open the autorouter →</a></aside>
  </article>
</main>`;
    const jsonld = [
        { '@context': 'https://schema.org', '@type': 'TechArticle', headline: a.seoTitle, description: a.summary, url: SITE + a.path, dateModified: a.modified, inLanguage: 'en', image: `${SITE}/og-image.png`, publisher: { '@type': 'Organization', name: 'boardroute', url: SITE + '/' } },
        breadcrumb([['boardroute', '/'], ['How it works', BASE], [a.nav, a.path]]),
    ];
    if (isFaq) jsonld.push({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faqEntries(a.md) });
    const dir = join(OUT, 'how-it-works', slugOf(a.f));
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'index.html'), page({ title: fitTitle(a.seoTitle), description: a.summary, path: a.path, body, jsonld, cta: 'Try it free →' }));
});

// Hub page
const hubBody = `<main class="hub">
  <section class="hero">
    <h1>Your AI designs the circuit.<br>boardroute lays it out.</h1>
    <p class="lead">Every AI assistant knows thousands of parts and how to connect them. What it can't do is arrange them on a perfboard. boardroute is that missing half: it places the parts, wires every connection without crossings, and keeps shrinking the board. These pages explain how, without assuming you know graph theory or routing algorithms.</p>
    ${boardFigure('blinker555', 'A 555 LED blinker, laid out by boardroute on 8 × 7 = 56 holes.')}
  </section>
  <ol class="cards">${articles.map((a, i) => `<li><a href="${a.path}"><span class="num">${i + 1}</span><h2>${esc(a.nav)}</h2><p>${esc(a.summary)}</p></a></li>`).join('')}</ol>
</main>`;
writeFileSync(join(OUT, 'how-it-works', 'index.html'), page({
    title: 'How the perfboard autorouter works | boardroute',
    description: 'Your AI picks the parts and connections; boardroute places them on a perfboard, routes every wire without crossings, adds jumper wires only when needed, and shrinks the board. How it works, in plain language.',
    path: BASE, body: hubBody, type: 'website',
    jsonld: [breadcrumb([['boardroute', '/'], ['How it works', BASE]]),
        { '@context': 'https://schema.org', '@type': 'ItemList', itemListElement: articles.map((a, i) => ({ '@type': 'ListItem', position: i + 1, url: SITE + a.path, name: a.nav })) }],
}));

// Legal pages (docs/legal/*.md): /imprint/ and /privacy/, noindex (they're not landing pages).
for (const [file, slug, title] of [['imprint.md', 'imprint', 'Imprint'], ['privacy.md', 'privacy', 'Privacy']]) {
    const md = readFileSync(join(ROOT, 'docs', 'legal', file), 'utf-8');
    const { html } = render(md);
    const dir = join(OUT, slug);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'index.html'), page({
        title: `${title} | boardroute`, description: `${title} of boardroute.com`, path: `/${slug}/`, type: 'website', jsonld: [], twin: false,
        body: `<main class="article-layout legal-page"><article class="prose">${html}</article></main>`,
    }).replace('<meta name="viewport"', '<meta name="robots" content="noindex">\n<meta name="viewport"'));
}

// Parts: /parts/ (index by category) and /parts/<slug>/ per curated module
const partPages = [];
let partsDate = TODAY;
{
    const cats = [...new Set(modules.map(m => m.cat))];
    const code = (obj) => esc(JSON.stringify(obj, null, 2));
    const layouts = JSON.parse(readFileSync(join(ROOT, 'docs', 'parts', 'layouts.json'), 'utf-8'));
    const bySlug = new Map(modules.map(m => [m.slug, m]));
    const partsModified = [join('public', 'component_database.json'), join('scripts', 'part-notes.js'), join('docs', 'parts', 'layouts.json')].map(gitDate).sort().pop();
    partsDate = partsModified;
    for (const m of modules) {
        const note = NOTES[m.slug];
        const { circuit, resolved } = exampleOf(m);
        const L = layouts[m.slug];
        // the stored board must be this circuit: same parts, same pins on the same holes
        const shape = (cs, pins) => cs.map(c => `${c.id}:${c.pins.map(pins).sort().join()}`).sort().join(' ');
        const net = (n) => (n ? 1 : 0);
        if (!L || shape(L.components, p => `${p.lbl}${net(p.net)}`) !== shape(resolved, p => `${p.label}${net(p.net)}`)) throw new Error(`docs/parts/layouts.json is out of date for ${m.slug}: run node scripts/build-part-layouts.js 12 ${m.slug}`);
        const path = modulePath(m);
        const cols = m.pins.map(p => p.offset[0]), rows = m.pins.map(p => p.offset[1]);
        const span = [Math.max(...cols) - Math.min(...cols) + 1, Math.max(...rows) - Math.min(...rows) + 1];
        const covers = m.body ? m.body.size : span;
        const info = Object.fromEntries(resolved.map(c => [c.id, { name: c.name, value: c.value }]));
        const caption = `The finished board: ${L.width} × ${L.height} holes, ${L.jumpers ? `${L.jumpers} jumper wire${L.jumpers > 1 ? 's' : ''}` : 'no jumper wires'}. Placed and wired by boardroute.`;
        const hasNotes = m.ls.some(l => note.pins[l]);
        // the notes' picks first, then the rest of the category
        const related = [...new Set([...note.similar.map(s => bySlug.get(s)), ...modules.filter(o => o.cat === m.cat && o !== m)])].slice(0, 6);
        if (related.includes(undefined)) throw new Error(`unknown "similar" part on ${m.slug}`);
        const body = `<main class="article-layout legal-page"><article class="prose">
  <p class="crumbs"><a href="/parts/">Parts</a>, ${esc(m.cat)}</p>
  <h1>${esc(m.name)} pinout and perfboard footprint</h1>
  <p>${esc(note.intro)}</p>
  <figure class="board"><div class="figscroll">${footprintSvg(m)}</div><figcaption>${esc(m.name)} on the 2.54 mm perfboard grid, seen from the component side.</figcaption></figure>
  <h2>Pins</h2>
  <div class="table-wrap"><table><thead><tr><th>#</th><th>Pin name</th>${hasNotes ? '<th>What it is</th>' : ''}</tr></thead><tbody>${m.ls.map((l, i) => `<tr><td>${i + 1}</td><td><code>${esc(l)}</code></td>${hasNotes ? `<td>${esc(note.pins[l] || (/^\d+$/.test(l) ? `GPIO${l}` : ''))}</td>` : ''}</tr>`).join('')}</tbody></table></div>
  <h2>On perfboard</h2>
  <p>The pins span ${span[0]} × ${span[1]} holes${m.body ? `; the part covers about ${covers[0]} × ${covers[1]}` : ''}.</p>
  <ul>${note.tips.map(t => `<li>${esc(t)}</li>`).join('')}</ul>
  <h2>Example circuit</h2>
  <p>${esc(note.exampleText)}</p>
  <figure class="board"><div class="figscroll">${layoutSvg(L, `${m.name} example circuit on perfboard`, info)}</div><figcaption>${esc(caption)} <a class="try-link" href="${esc(circuitLink(circuit))}">Open this circuit in boardroute →</a></figcaption></figure>
  <p>The same circuit as text, the way an AI assistant would write it for boardroute:</p>
  <pre><code>${code(circuit)}</code></pre>${note.article ? `
  <p>More: <a href="${note.article[0]}">${esc(note.article[1])}</a></p>` : ''}
  <h2>Related parts</h2>
  <ul class="related">${related.map(o => `<li><a href="${modulePath(o)}">${esc(o.name)}</a></li>`).join('')}</ul>
</article></main>`;
        const description = (`${m.name} pinout with all ${m.ls.length} pins, the footprint on a 2.54 mm perfboard, soldering tips and an example circuit with a finished layout.`);
        const headline = `${m.name} pinout and perfboard footprint`;
        const dir = join(OUT, 'parts', m.slug);
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, 'index.html'), page({
            title: fitTitle(headline, `${m.name} pinout for perfboard`, `${m.name} pinout`), description, path, body,
            jsonld: [
                { '@context': 'https://schema.org', '@type': 'TechArticle', headline, description, url: SITE + path, dateModified: partsModified, inLanguage: 'en', image: `${SITE}/og-image.png`, publisher: { '@type': 'Organization', name: 'boardroute', url: SITE + '/' } },
                breadcrumb([['boardroute', '/'], ['Parts', '/parts/'], [m.name, path]]),
            ],
        }));
        partPages.push(path);
    }
    const body = `<main class="article-layout legal-page"><article class="prose">
  <h1>Parts and pinouts for perfboard</h1>
  <p>The ready-made boards and parts boardroute knows by name, with their pin names and footprints. AI assistants can read the full list, including about 1,150 KiCad through-hole footprints, as plain text: <a href="/parts.txt">parts.txt</a>. How to write a circuit: <a href="/llms.txt">llms.txt</a>.</p>
  ${cats.map(c => `<h2>${esc(c)}</h2><ul>${modules.filter(m => m.cat === c).map(m => `<li><a href="${modulePath(m)}">${esc(m.name)} pinout</a> <span style="color:var(--txt2)">${esc(m.value)}, ${m.ls.length} pins. ${esc(NOTES[m.slug].exampleText.replace(/:$/, ''))}</span></li>`).join('')}</ul>`).join('\n  ')}
</article></main>`;
    mkdirSync(join(OUT, 'parts'), { recursive: true });
    writeFileSync(join(OUT, 'parts', 'index.html'), page({
        title: 'Parts and pinouts for perfboard | boardroute',
        description: 'Pin names and perfboard footprints of the boards and parts boardroute knows: ESP32, Wemos D1 Mini, Arduino Nano, NE555, relays, displays and more.',
        path: '/parts/', body, type: 'website',
        jsonld: [breadcrumb([['boardroute', '/'], ['Parts', '/parts/']])],
    }));
}

// 404 page: static, noindex, not in the sitemap, no Markdown twin (the server decides to use it with error_page)
writeFileSync(join(OUT, '404.html'), page({
    title: 'Page not found | boardroute', description: 'This page does not exist. Go to the perfboard autorouter, the how-it-works articles or the parts and pinouts.',
    path: '/404.html', type: 'website', jsonld: [], twin: false,
    body: `<main class="article-layout legal-page"><article class="prose">
  <h1>Page not found</h1>
  <p>This page does not exist (any more). Try one of these:</p>
  <ul>
    <li><a href="/">The boardroute autorouter</a>: lay out a circuit on perfboard</li>
    <li><a href="${BASE}">How it works</a>: the articles behind the layout engine</li>
    <li><a href="/parts/">Parts and pinouts</a>: pin names and perfboard footprints</li>
  </ul>
</article></main>`,
}).replace('<meta name="viewport"', '<meta name="robots" content="noindex">\n<meta name="viewport"').replace(/<link rel="canonical"[^>]*>\n/, ''));

// Sitemap + robots
const urls = ['/', BASE, ...articles.map(a => a.path), '/parts/', ...partPages];
const lastmod = (u) => {
    if (u === '/') return gitDate('index.html');
    if (u === BASE) return gitDate(join('docs', 'how-it-works', 'README.md'));
    const a = articles.find(b => b.path === u);
    return a ? a.modified : partsDate;
};
writeFileSync(join(OUT, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(u => `  <url><loc>${SITE}${u}</loc><lastmod>${lastmod(u)}</lastmod></url>`).join('\n')}
</urlset>
`);
// A crawler that matches a named group ignores the `*` group completely (RFC 9309), so the AI crawlers get
// their own group with exactly the same rules, never a bare "Allow: /". scripts/check-agent-readiness.mjs
// fails the build if the two ever differ.
const AI_AGENTS = ['GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-SearchBot', 'Claude-User', 'anthropic-ai', 'Claude-Web',
    'CCBot', 'Google-Extended', 'Google-CloudVertexBot', 'Bytespider', 'meta-externalagent', 'meta-externalfetcher', 'FacebookBot', 'Amazonbot',
    'Applebot', 'Applebot-Extended', 'Bingbot', 'Diffbot', 'omgili', 'Omgilibot', 'ICC-Crawler', 'Cotoyogi', 'cohere-ai', 'cohere-training-data-crawler',
    'PetalBot', 'PerplexityBot', 'Perplexity-User', 'KimiBot', 'DuckAssistBot', 'MistralAI-User', 'YouBot', 'Timpibot', 'AI2Bot'];
const ROBOT_RULES = ['Content-Signal: search=yes, ai-input=yes, ai-train=yes', 'Allow: /', 'Disallow: /stats/', 'Disallow: /api/'];
writeFileSync(join(OUT, 'robots.txt'), `# Content Signals (contentsignals.org): search, ai-input (live answers) and ai-train are all allowed.
User-agent: *
${ROBOT_RULES.join('\n')}

# Same rules for the AI crawlers: a named group replaces the * group, so the Disallow lines are repeated.
${AI_AGENTS.map(a => `User-agent: ${a}`).join('\n')}
${ROBOT_RULES.join('\n')}

Sitemap: ${SITE}/sitemap.xml
`);

if (!existsSync(join(OUT, 'index.html'))) console.warn(`note: ${OUT}/index.html missing -- run vite build first`);
console.log(`site: ${articles.length} articles + hub, ${partPages.length} part pages, sitemap with ${urls.length} URLs -> ${OUT}`);
