// Polish pass before/after on the best known layouts (bench/best/), or on a results file's layouts.
//   node tools/polish-check.js [--ms 1000] [--seed 1] [--filter substr] [--opt T0=0.5,spacing=0] [--json out.json] [--quiet]
// Per circuit: box size before -> after (must not change), validity (bench/validate.js), jumpers,
// wire length and the aesthetic score (src/engine/aesthetics.js) with its terms.
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { processTemplate } from '../src/engine/templates.js';
import { polishLayout } from '../src/engine/solver/polish.js';
import { validateLayout } from '../bench/validate.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
const ms = Number(opt('ms', 1000)), filter = opt('filter', ''), jsonOut = opt('json', null), quiet = args.includes('--quiet');
const variant = {};
for (const kv of (opt('opt', '') || '').split(',').filter(Boolean)) { const [k, v] = kv.split('='); variant[k] = Number(v); }
let s = Number(opt('seed', 1)) >>> 0 || 1;
Math.random = () => { // mulberry32, as in bench/worker.js
    s |= 0; s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const rows = [];
for (const f of readdirSync(join(ROOT, 'bench/circuits')).filter(f => f.endsWith('.json') && f.includes(filter)).sort()) {
    const name = f.replace('.json', '');
    const bestPath = join(ROOT, 'bench/best', f);
    if (!existsSync(bestPath)) continue;
    const defs = processTemplate(JSON.parse(readFileSync(join(ROOT, 'bench/circuits', f), 'utf-8')));
    const lay = JSON.parse(readFileSync(bestPath, 'utf-8'));
    const v0 = validateLayout(lay.components, lay.wires);
    const t = performance.now();
    const r = await polishLayout(defs, lay.components, lay.wires, { budgetMs: ms, variant });
    const dt = Math.round(performance.now() - t);
    const comps = r?.components || lay.components, wires = r?.components ? r.wires : lay.wires;
    const v1 = validateLayout(comps, wires);
    const row = {
        name, size0: `${v0.width}x${v0.height}`, size1: `${v1.width}x${v1.height}`, valid: v1.valid,
        sameBox: v1.width <= v0.width && v1.height <= v0.height, jumpers: `${v0.jumpers}->${v1.jumpers}`, wl: `${v0.wl}->${v1.wl}`,
        before: r?.before ?? null, after: r?.after ?? null, evals: r?.evals ?? 0, ms: dt, layout: { components: comps, wires },
    };
    rows.push(row);
    const sc = (x) => x ? `${x.total} (b${x.bends} c${x.crowd} k${x.kind} l${x.loose} n${x.connector})` : '-';
    if (!quiet) console.log(`${name.padEnd(22)} ${row.size0}->${row.size1} ${row.valid ? 'ok ' : 'BAD'} j ${row.jumpers} wl ${row.wl.padEnd(9)} ${sc(row.before).padEnd(30)} -> ${sc(row.after).padEnd(30)} ${row.evals} evals ${dt} ms${r ? '' : ' (not polished)'}`);
}
const sum = (k) => rows.reduce((t, r) => t + (r[k]?.total ?? 0), 0);
console.log(`total ${sum('before').toFixed(2)} -> ${sum('after').toFixed(2)} (${(100 * (1 - sum('after') / sum('before'))).toFixed(1)} % lower)`);
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(rows, null, 1));
const bad = rows.filter(r => !r.valid || !r.sameBox);
if (bad.length) { console.log(`INVALID or bigger: ${bad.map(r => r.name).join(', ')}`); process.exit(1); }
