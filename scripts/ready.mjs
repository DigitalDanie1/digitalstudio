// 올리기 준비: npm run ready  (커밋한 뒤에)
// 1) 최신 main 위로 옮기고  2) 여러 세션이 늘 부딪히는 줄(실행기 번호·?v=·파일 목록)은 알아서 합치고
// 3) 실행기 번호와 ?v= 를 다시 매기고  4) 검사까지. 올리는 건 직접: git push origin HEAD:main
// 진짜 코드가 부딪히면 건드리지 않고 원래대로 되돌린 뒤 어느 파일인지 알려 줘요.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const LV = /^const API_LEVEL = (\d+);\s*\/\/ ?(.*)$/, TAG = /^\s*<(?:script|link)\b[^>]*(?:src|href)="\.\/([^"?#]+)(?:\?v=[^"]*)?"/, LIST = /^(\s*const FILES = \[|FILES=\()(.*?)(\]|\))(.*)$/;
const tok = s => s.match(/'[^']*'|"[^"]*"|[^\s,]+/g) || [];
const uniq = a => [...new Set(a)];
// 한쪽만 더하거나 뺀 것은 그대로 따르기
const merge3 = (b, u, m) => {
  const out = uniq(u.filter(x => m.includes(x) || !b.includes(x)));
  m.forEach((x, i) => { if (b.includes(x) || out.includes(x)) return;   // 내가 더한 것은 내가 넣은 자리에 (앞 이웃 뒤, 없으면 뒷 이웃 앞)
    const p = m.slice(0, i).reverse().find(y => out.includes(y)), n = m.slice(i + 1).find(y => out.includes(y)); out.splice(p != null ? out.indexOf(p) + 1 : n != null ? out.indexOf(n) : out.length, 0, x); });
  return out;
};

/** 부딪힌 한 덩어리 합치기 (b 갈라지기 전, u main, m 내 것: 줄 배열). 모르는 줄이 하나라도 있으면 null */
export function mergeHunk(b, u, m, map) {
  const key = l => LV.test(l) ? 'api' : TAG.test(l) ? 'src:' + TAG.exec(l)[1] : LIST.test(l) ? 'files' : null;
  const [B, U, M] = [b, u, m].map(ls => new Map(ls.map(l => [key(l), l])));
  if ([B, U, M].some(x => x.has(null)) || [[B, b], [U, u], [M, m]].some(([x, ls]) => x.size !== ls.length)) return null;
  const out = [];
  for (const k of merge3([...B.keys()], [...U.keys()], [...M.keys()])) {
    const [x, y, z] = [B.get(k), U.get(k), M.get(k)];
    if (z == null || y === z || z === x) { out.push(y); continue; } if (y == null || y === x) { out.push(z); continue; }
    if (k === 'api') {
      const [, un, ut] = LV.exec(y), [, mn, mt] = LV.exec(z), bt = x ? LV.exec(x)[2] : ''; let i = 0;
      while (i < bt.length && i < mt.length && bt.at(-1 - i) === mt.at(-1 - i)) i++;
      if (!bt || i < bt.length) return null;   // 예전 설명까지 고쳤으면 사람이 봐야 해요
      const n = Math.max(+un, ...map.values()) + 1, mine = mt.slice(0, mt.length - i).replace(/[\s·.]+$/, '').replace(new RegExp(`^${mn}(?= =)`), n);
      map.set(+mn, n); out.push(`const API_LEVEL = ${n};   // ${mine} · ${ut}`);
    } else if (k === 'files') {
      const f = [x, y, z].map(l => l && LIST.exec(l)); if (!f[0] || f[1][4] !== f[2][4]) return null;
      out.push(f[1][1] + merge3(...f.map(q => tok(q[2]))).join(f[1][1].includes('[') ? ', ' : ' ') + f[1][3] + f[1][4]);
    } else out.push(y);   // ?v= 는 아래에서 파일 내용으로 다시 매겨요
  }
  return out;
}
export function mergeText(t, map) {
  let bad = false;
  const s = t.replace(/^<<<<<<< .*\n([\s\S]*?)^\|\|\|\|\|\|\| .*\n([\s\S]*?)^=======\n([\s\S]*?)^>>>>>>> .*\n/gm, (_, u, b, m) => {
    const L = x => x ? x.replace(/\n$/, '').split('\n') : [], r = mergeHunk(L(b), L(u), L(m), map); if (!r) { bad = true; return _; } return r.map(l => l + '\n').join(''); });
  return bad ? null : s;
}
/** vercel.json: 주소 목록은 주소별로 합치기 */
export function mergeVercel(bt, ut, mt) {
  const [b, u, m] = [bt, ut, mt].map(t => JSON.parse(t)), S = JSON.stringify, k = o => new Map((o.rewrites || []).map(r => [r.source, r])), [B, U, M] = [k(b), k(u), k(m)], out = { ...u };
  for (const n of uniq([...Object.keys(u), ...Object.keys(m), ...Object.keys(b)])) { if (n === 'rewrites') continue; if (S(m[n]) === S(b[n]) || S(m[n]) === S(u[n])) continue; if (S(u[n]) !== S(b[n])) return null; if (m[n] === undefined) delete out[n]; else out[n] = m[n]; }
  const rw = []; for (const s of merge3([...B.keys()], [...U.keys()], [...M.keys()])) { const [x, y, z] = [B, U, M].map(q => q.get(s)); if (y && z && S(y) !== S(z) && S(y) !== S(x) && S(z) !== S(x)) return null; rw.push(!y ? z : z && S(y) === S(x) ? z : y); }
  out.rewrites = rw; return S(out, null, 2) + '\n';
}
/** 내가 더한 줄에 적힌 내 번호(api 181 · runnerApi >= 181 · NEED = 181)를 새 번호로 */
export const renumber = (l, map) => LV.test(l) ? l : l.replace(/(\bapi\s+|runnerApi\s*[<>]=?\s*|\bNEED\s*=\s*|\bneed:\s*)(\d+)\b/g, (a, p, n) => map.has(+n) ? p + map.get(+n) : a);

function main() {
  const git = (a, o = {}) => { const r = spawnSync('git', ['-c', 'core.quotepath=off', '-c', 'merge.conflictStyle=merge', ...a], { encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, GIT_EDITOR: 'true' }, ...o }); if (r.status && !o.ok) throw new Error(`git ${a[0]}: ${(r.stderr || r.stdout).trim()}`); return o.ok ? r : r.stdout; };
  const die = m => { console.error('\n' + m); process.exit(1); };
  const ROOT = git(['rev-parse', '--show-toplevel']).trim(); process.chdir(ROOT);
  const UP = 'origin/main', names = (...a) => git(['diff', '--name-only', '-z', ...a]).split('\0').filter(Boolean);
  if (git(['status', '--porcelain']).trim()) die('아직 커밋하지 않은 변경이 있어요. 먼저 커밋한 뒤 다시 돌려 주세요.');
  for (let round = 1; ; round++) {
    git(['fetch', '-q', 'origin', 'main']);
    if (!+git(['rev-list', '--count', `${UP}..HEAD`])) die('main 에 올릴 새 커밋이 없어요.');
    const map = new Map(); let r = git(['rebase', UP], { ok: true });
    while (r.status) {
      const files = names('--diff-filter=U'), left = [];
      for (const f of files) {
        const st = [1, 2, 3].map(n => git(['show', `:${n}:${f}`], { ok: true })); let t = null;
        if (st.every(x => x.status === 0)) {
          if (f === 'vercel.json') t = mergeVercel(...st.map(x => x.stdout));
          else { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ready-')), p = st.map((x, i) => { const q = path.join(d, String(i)); fs.writeFileSync(q, x.stdout); return q; });
            t = mergeText(git(['merge-file', '-p', '--diff3', p[1], p[0], p[2]], { ok: true }).stdout, map); fs.rmSync(d, { recursive: true, force: true }); }
        }
        if (t == null) left.push(f); else { fs.writeFileSync(f, t); git(['add', '--', f]); console.log('  합침  ' + f); }
      }
      if (left.length || !files.length) { git(['rebase', '--abort'], { ok: true }); die(left.length ? `같은 곳을 서로 다르게 고쳐서 직접 봐야 해요 (내 커밋은 원래대로 되돌려 놨어요):\n  ${left.join('\n  ')}\n→ git pull --rebase 로 합친 뒤 npm run ready` : r.stderr); }
      r = git(['rebase', '--continue'], { ok: true });
    }
    if (map.size) { console.log('  번호  ' + [...map].map(x => x.join(' → ')).join(', '));
      for (const f of names('--diff-filter=AM', `${UP}..HEAD`)) { if (!/\.(m?js|md|command|html|json)$/.test(f)) continue;
        const t = fs.readFileSync(f, 'utf8').split('\n'); let ch = false;
        for (const h of git(['diff', '-U0', `${UP}..HEAD`, '--', f]).matchAll(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/gm)) for (let i = +h[1] - 1, e = i + (h[2] == null ? 1 : +h[2]); i < e; i++) { const n = renumber(t[i], map); if (n !== t[i]) { t[i] = n; ch = true; } }
        if (ch) fs.writeFileSync(f, t.join('\n')); } }
    const page = 'outputs/fieldnote-studio.html', mine = new Set(names(`${UP}..HEAD`));
    if (fs.existsSync(page)) { const h = fs.readFileSync(page, 'utf8'), n = h.replace(/((?:src|href)="\.\/([^"?#]+))\?v=[^"]*"/g, (a, p, f) => mine.has('outputs/' + f) && fs.existsSync('outputs/' + f) ? `${p}?v=${crypto.createHash('sha1').update(fs.readFileSync('outputs/' + f)).digest('hex').slice(0, 8)}"` : a); if (n !== h) fs.writeFileSync(page, n); }
    const msg = git(['log', '-1', '--format=%B']), nm = msg.split('\n').map(l => renumber(l, map)).join('\n');
    if (git(['status', '--porcelain']).trim() || nm !== msg) { git(['add', '-u']); git(['commit', '-q', '--amend', '--cleanup=verbatim', '-F', '-'], { input: nm }); }
    if (process.argv.includes('--no-check')) break;
    const all = [...mine].some(f => /^(runner|scripts)\//.test(f) || f === 'package.json');
    if (spawnSync(process.execPath, all ? ['scripts/test-all.mjs'] : ['scripts/check.mjs'], { stdio: 'inherit' }).status) die('검사에서 걸렸어요. 고쳐서 커밋한 뒤 다시 돌려 주세요.');
    git(['fetch', '-q', 'origin', 'main']);
    if (!+git(['rev-list', '--count', `HEAD..${UP}`])) break;
    if (round === 3) die('검사하는 동안 main 이 계속 바뀌어요. 잠시 뒤 다시 돌려 주세요.');
    console.log('\n검사하는 동안 다른 세션이 올렸어요. 그 위에서 한 번 더 할게요.\n');
  }
  console.log('\n준비 끝. 올리기: git push origin HEAD:main');
}
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) main();
