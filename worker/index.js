// boardroute.com edge Worker. Replaces what the home nginx did for the static site
// (nginx/sites-available/boardroute.com) and forwards /api/ and /stats/ to the origin.
// Keep the two in step: the origin copy of the site still answers if this Worker is bypassed.

const ORIGIN_HOST = 'boardroute.com';
const FRAME_SITE =
  "frame-ancestors 'self' https://schneider-florian.com https://www.schneider-florian.com https://schneider-florian-preview.video-decoder.workers.dev";
const FRAME_SELF = "frame-ancestors 'self'";
const LINK_SITE =
  '</sitemap.xml>; rel="sitemap"; type="application/xml", </llms.txt>; rel="describedby"; type="text/plain"';

// nginx: map $http_accept $br_wants_md. Browsers never send text/markdown.
const WANTS_MD = /text\/markdown(?!\s*;\s*q=0(?:\.0{0,3})?\s*(?:,|$))/i;

function wantsMarkdown(request) {
  return WANTS_MD.test(request.headers.get('Accept') || '');
}

// An unreachable or broken origin: gateway errors and Cloudflare's 52x. Other 5xx (an app
// error with its own body) pass through unchanged.
function originFailed(res) {
  return res.status === 502 || res.status === 503 || res.status === 504 || (res.status >= 520 && res.status <= 530);
}

async function fetchOrigin(request, env) {
  const ms = Number(env.ORIGIN_TIMEOUT_MS) || 8000;
  // ORIGIN_OVERRIDE is only set by tests (unreachable host) to exercise the fallback.
  const url = new URL(request.url);
  if (env.ORIGIN_OVERRIDE) url.hostname = env.ORIGIN_OVERRIDE;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(new Request(url, request), { signal: ctl.signal, redirect: 'manual' });
    return originFailed(res) ? null : res;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function secure(h, csp) {
  h.set('Content-Security-Policy', csp);
}

async function proxyApi(request, env) {
  const res = await fetchOrigin(request, env);
  if (res) return res;
  return new Response(JSON.stringify({ error: 'The service is temporarily unavailable. Please try again later.' }), {
    status: 503,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Retry-After': '60',
      'Content-Security-Policy': FRAME_SELF,
    },
  });
}

async function proxyStats(request, env, path) {
  const res = await fetchOrigin(request, env);
  if (res) return res;
  const h = { 'Cache-Control': 'no-store', 'Retry-After': '60', 'Content-Security-Policy': FRAME_SELF };
  // The count endpoint and script must never break a page: stay quiet.
  if (path === '/stats/count') return new Response(null, { status: 204, headers: h });
  if (path === '/stats/count.js') {
    return new Response('/* statistics temporarily unavailable */', {
      status: 503,
      headers: { ...h, 'Content-Type': 'application/javascript; charset=utf-8' },
    });
  }
  return new Response(
    '<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="robots" content="noindex">' +
      '<title>Statistik vorübergehend nicht erreichbar</title></head><body style="font-family:sans-serif;margin:3rem">' +
      '<h1>Vorübergehend nicht erreichbar</h1><p>Die Statistik ist gerade nicht erreichbar. Bitte später noch einmal versuchen.</p></body></html>',
    { status: 503, headers: { ...h, 'Content-Type': 'text/html; charset=utf-8' } },
  );
}

function cacheControl(path, md) {
  if (md) return 'private, no-store';
  if (/\.(?:woff2|png|svg|ico|webp|jpg)$/i.test(path)) return 'public, max-age=604800';
  if (/\.css$/i.test(path)) return 'public, max-age=3600';
  return 'no-cache';
}

async function serveStatic(request, env, url) {
  const path = url.pathname;
  const get = (p) => env.ASSETS.fetch(new Request(new URL(p, url), { method: request.method, headers: request.headers }));

  // /<route>.md asked for directly.
  if (path.endsWith('.md')) {
    const res = await get(path);
    if (res.status !== 200) return finish(res, path, 'html');
    const h = new Headers(res.headers);
    h.set('Content-Type', 'text/markdown; charset=utf-8');
    const canon = path === '/index.md' ? '/' : path.replace(/\.md$/, '') + '/';
    h.set('Link', `<https://${ORIGIN_HOST}${canon}>; rel="canonical"`);
    h.set('Cache-Control', 'private, no-store');
    secure(h, FRAME_SITE);
    return new Response(res.body, { status: 200, headers: h });
  }

  const md = wantsMarkdown(request);
  if (md) {
    const twin = path === '/' ? '/index.md' : path.replace(/\/$/, '') + '.md';
    const res = await get(twin);
    if (res.status === 200) {
      const h = new Headers(res.headers);
      h.set('Content-Type', 'text/markdown; charset=utf-8');
      h.set('Vary', 'Accept');
      h.set('Link', LINK_SITE);
      h.set('Cache-Control', 'private, no-store');
      secure(h, FRAME_SITE);
      return new Response(res.body, { status: 200, headers: h });
    }
  }
  return finish(await get(path), path, md ? 'md' : 'html');
}

// Headers nginx adds to the HTML/asset locations.
function finish(res, path, kind) {
  const h = new Headers(res.headers);
  secure(h, FRAME_SITE);
  if (path.startsWith('/assets/')) {
    h.set('Cache-Control', 'public, max-age=31536000, immutable');
  } else {
    h.set('Vary', 'Accept');
    h.set('Link', LINK_SITE);
    h.set('Cache-Control', cacheControl(path, kind === 'md'));
  }
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // www -> apex, http -> https (the ACME challenge stays on http and goes to the origin).
    if (url.hostname === 'www.' + ORIGIN_HOST) {
      return Response.redirect(`https://${ORIGIN_HOST}${url.pathname}${url.search}`, 301);
    }
    const path = url.pathname;
    if (path.startsWith('/.well-known/acme-challenge/')) {
      return (await fetchOrigin(request, env)) || new Response('Not available', { status: 503 });
    }
    if (url.protocol === 'http:' && url.hostname === ORIGIN_HOST) {
      return Response.redirect(`https://${ORIGIN_HOST}${path}${url.search}`, 301);
    }

    if (path.startsWith('/api/')) return proxyApi(request, env);
    if (path.startsWith('/stats/')) return proxyStats(request, env, path);

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
    }
    return serveStatic(request, env, url);
  },
};
