// Markdown twin of every public, indexable page in dist/, after build-site.js and build-parts.js:
//   /                      -> dist/index.md
//   /how-it-works/x/       -> dist/how-it-works/x.md
//   /how-it-works/, /parts/ -> dist/how-it-works.md, dist/parts.md
// The pages come from dist/sitemap.xml; a page with a noindex robots meta gets no twin (and no
// <link rel="alternate" type="text/markdown">, see page() in build-site.js). Only the main content is
// converted: no header, nav, footer, aside, scripts, styles or svg. Links stay root-relative.
// The guard scripts/check-agent-readiness.mjs fails the build if a twin or its link is missing.
// nginx serves /x.md as text/markdown and the page's own URL for `Accept: text/markdown`.
//
//   node scripts/build-markdown.js [outDir]     (default: dist)
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';
import { join, dirname, resolve } from 'path';
import { fileURLToPath } from 'url';
import TurndownService from 'turndown';
import { gfm } from 'turndown-plugin-gfm';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = resolve(ROOT, process.argv[2] || 'dist');
const SITE = 'https://boardroute.com';

const DROP = ['script', 'style', 'svg', 'noscript', 'template', 'nav', 'header', 'footer', 'aside', 'select', 'input', 'textarea', 'iframe', 'video', 'audio', 'canvas', 'button'];

function service() {
    const td = new TurndownService({ headingStyle: 'atx', bulletListMarker: '-', codeBlockStyle: 'fenced', emDelimiter: '_', linkStyle: 'inlined' });
    td.use(gfm);
    td.remove(DROP);
    // images with alt text are content, the rest decoration; the logo is chrome
    td.addRule('image', {
        filter: 'img',
        replacement: (_c, node) => {
            const alt = (node.getAttribute('alt') || '').trim();
            return alt && !/logo/.test(node.getAttribute('class') || '') ? `_(Image: ${alt})_` : '';
        },
    });
    // the "#" permalink next to a heading and the logo block are not text
    td.addRule('chrome', {
        filter: (node) => node.nodeType === 1 && node.nodeName !== 'BODY' && /(^|\s)(hash|brand|crumbs)(\s|$)/.test(node.getAttribute('class') || ''),
        replacement: () => '',
    });
    // a heading that wraps a span or a <br> is still one line
    td.addRule('headingOneLine', {
        filter: ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'],
        replacement: (content, node) => {
            const text = content.replace(/\s*\n+\s*/g, ' ').trim();
            return text ? `\n\n${'#'.repeat(Number(node.nodeName.charAt(1)))} ${text}\n\n` : '';
        },
    });
    // a card is one <a> around a heading and a paragraph: content first, then the link
    td.addRule('blockLink', {
        filter: (node) => node.nodeName === 'A' && !!node.querySelector('h1,h2,h3,h4,h5,h6,p,div,ul,ol'),
        replacement: (content, node) => {
            const href = node.getAttribute('href') || '';
            return `\n\n${content.trim()}\n\n${href ? `[Open](${href})` : ''}\n\n`;
        },
    });
    // <pre> with or without <code>: raw text in a fence, no escaping
    td.addRule('preformatted', {
        filter: 'pre',
        replacement: (_c, node) => {
            const text = node.textContent.replace(/\n+$/, '');
            let fence = '```';
            while (text.includes(fence)) fence += '`';
            return `\n\n${fence}\n${text}\n${fence}\n\n`;
        },
    });
    return td;
}

const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

// The markup that carries the content: #root's static intro for the app page, else <main>.
function contentOf(html, path) {
    if (path === '/') {
        const m = html.match(/<div id="root">\s*(<main[\s\S]*?<\/main>)/);
        if (!m) throw new Error('index.html: static intro inside #root not found');
        return m[1];
    }
    const m = html.match(/<main[^>]*>([\s\S]*)<\/main>/);
    if (!m) throw new Error(`${path}: no <main>`);
    return m[1];
}

function tidy(md) {
    const fences = [];
    const masked = md.replace(/^(`{3,})[^\n]*\n[\s\S]*?\n\1$/gm, (block) => { fences.push(block); return `${fences.length - 1}`; });
    return masked.replace(/[ \t]+$/gm, '').replace(/\[\s*\]\([^)]*\)/g, '').replace(/\n{3,}/g, '\n\n').trim()
        .replace(/(\d+)/g, (_m, i) => fences[Number(i)]) + '\n';
}

export const twinFile = (path) => (path === '/' ? 'index.md' : path.replace(/^\//, '').replace(/\/$/, '') + '.md');

const sitemap = readFileSync(join(OUT, 'sitemap.xml'), 'utf-8');
const paths = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].replace(SITE, ''));
const td = service();
let count = 0;

for (const path of paths) {
    const file = join(OUT, path.replace(/^\//, ''), 'index.html');
    if (!existsSync(file)) throw new Error(`sitemap lists ${path} but ${file} does not exist`);
    const html = readFileSync(file, 'utf-8');
    if (/<meta[^>]+name="robots"[^>]+noindex/i.test(html)) continue;
    const title = decode(html.match(/<title>([\s\S]*?)<\/title>/)[1]).trim();
    const canonical = html.match(/<link rel="canonical" href="([^"]+)"/)?.[1] || SITE + path;
    let body = tidy(td.turndown(contentOf(html, path)));
    // `# Title`, then the canonical URL
    if (body.startsWith('# ')) body = body.replace(/^(# [^\n]*)\n*/, `$1\n\nSource: ${canonical}\n\n`);
    else body = `# ${title}\n\nSource: ${canonical}\n\n${body}`;
    const target = join(OUT, twinFile(path));
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, body);
    count++;
}
console.log(`markdown: ${count} twins -> ${OUT}`);
