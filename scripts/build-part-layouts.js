// Lays out the example circuit of every /parts/ page with the app's solver and writes the finished boards
// to docs/parts/layouts.json (committed; build-site.js draws them). Re-run after changing NOTES or a part:
//   node scripts/build-part-layouts.js [seconds per circuit, default 12] [slug ...]
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'fs';
import { execFile } from 'child_process';
import { tmpdir } from 'os';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { modules, exampleOf } from './parts-lib.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'docs', 'parts', 'layouts.json');
const seconds = Number(process.argv[2] || 12);
const only = process.argv.slice(3);
const tmp = join(tmpdir(), `part-layouts-${process.pid}`);
mkdirSync(tmp, { recursive: true });
const layouts = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf-8')) : {};

const queue = modules.filter(m => !only.length || only.includes(m.slug));
const failed = [];
const worker = async () => {
  for (let m; (m = queue.shift());) {
    const circuit = join(tmp, `${m.slug}.json`), layout = join(tmp, `${m.slug}.out.json`);
    writeFileSync(circuit, JSON.stringify({ components: exampleOf(m).resolved }));
    const res = await new Promise((ok, no) => execFile('node', [join(ROOT, 'bench', 'worker.js'), 'app', circuit, '1', String(seconds * 1000), '--save', layout],
      (e, out) => (e ? no(e) : ok(JSON.parse(out)))));
    if (!res.routed) { failed.push(m.slug); console.log(`${m.slug}: no layout found`); continue; }
    layouts[m.slug] = { ...JSON.parse(readFileSync(layout, 'utf-8')), width: res.width, height: res.height, jumpers: res.jumpers };
    console.log(`${m.slug}: ${res.width} x ${res.height}, ${res.jumpers} jumpers`);
  }
};
await Promise.all(Array.from({ length: 4 }, worker));
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(Object.fromEntries(modules.filter(m => layouts[m.slug]).map(m => [m.slug, layouts[m.slug]]))) + '\n');
rmSync(tmp, { recursive: true });
if (failed.length) process.exit(1);
