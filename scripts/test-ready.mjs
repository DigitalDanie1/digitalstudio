// npm run ready: 두 세션이 같은 번호를 쓴 상황을 작은 저장소로 만들어 확인. 네트워크 불필요
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const READY = fileURLToPath(new URL('./ready.mjs', import.meta.url)), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ready-test-'));
const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
for (const k of Object.keys(env)) if (/^GIT_(DIR|WORK_TREE|INDEX_FILE|PREFIX)$/.test(k)) delete env[k];
const git = (d, ...a) => { const r = spawnSync('git', ['-C', d, ...a], { encoding: 'utf8', env }); assert.equal(r.status, 0, a.join(' ') + '\n' + r.stderr); return r.stdout; };
const rd = (d, f) => fs.readFileSync(path.join(d, f), 'utf8'), wr = (d, f, t) => { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), t); };
const ed = (d, f, ...p) => { let t = rd(d, f); for (const [a, b] of p) { assert.ok(t.includes(a), a); t = t.replace(a, b); } wr(d, f, t); };
const save = (d, m) => { git(d, 'add', '-A'); git(d, 'commit', '-qm', m); }, ready = d => spawnSync(process.execPath, [READY, '--no-check'], { cwd: d, encoding: 'utf8', env });
const clone = n => { const d = path.join(tmp, n); git(tmp, 'clone', '-q', 'main.git', n); return d; };
const S = 'runner/server.mjs', C = 'runner/설치·업데이트.command', H = 'outputs/fieldnote-studio.html', P = 'outputs/p.js', V = 'vercel.json', vj = a => JSON.stringify({ rewrites: a.map(x => ({ source: '/' + x, destination: '/outputs/' + x })) }, null, 2) + '\n';
try {
  git(tmp, 'init', '-q', '--bare', '-b', 'main', 'main.git'); const a = clone('a');
  wr(a, S, "const API_LEVEL = 10;   // 10 = 처음. 9 = 옛날\nlet x = 1;\n    const FILES = ['a.mjs', 'z.mjs'];\n"); wr(a, C, 'FILES=(a.mjs "실행기 켜기.command")\n');
  wr(a, H, '<script src="./o.js?v=1"></script>\n<script src="./p.js?v=1"></script>\n'); wr(a, P, 'const A = 1;\n\n\n\nconst Z = 1;\n'); wr(a, V, vj(['p.js']));
  git(a, 'checkout', '-qB', 'main'); save(a, '처음'); git(a, 'push', '-q', 'origin', 'main');
  const b = clone('b'), c = clone('c');
  // 다른 세션이 11번을 먼저 올림
  ed(a, S, ['10;   // 10 =', '11;   // 11 = 남의 일. 10 ='], ["'z.mjs'", "'z.mjs', 'n.mjs'"]); ed(a, C, ['a.mjs', 'a.mjs n.mjs']); ed(a, P, ['A = 1', 'A = runnerApi >= 11']); ed(a, H, ['p.js?v=1', 'p.js?v=aa']); wr(a, V, vj(['p.js', 'n.js'])); save(a, '남의 일 (api 11)'); git(a, 'push', '-q', 'origin', 'main');
  // 나도 11번, 이어서 12번
  ed(b, S, ['10;   // 10 =', '11;   // 11 = 내 일 (GET /m) · 10 ='], ["'z.mjs'", "'z.mjs', 'm.mjs'"]); ed(b, C, ['a.mjs', 'a.mjs m.mjs']); ed(b, P, ['Z = 1', 'Z = runnerApi >= 11']); ed(b, H, ['p.js?v=1"></script>\n', 'p.js?v=bb"></script>\n<script src="./m.js?v=1"></script>\n']); wr(b, 'outputs/m.js', 'const NEED = 11, N = 11;   // api 11\n'); wr(b, V, vj(['p.js', 'm.js'])); save(b, '내 일 (api 11)');
  ed(b, S, ['11;   // 11 =', '12;   // 12 = 둘째. 11 =']); wr(b, 'outputs/m2.js', '// api 12\n'); save(b, '둘째 (api 12)');
  let r = ready(b); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(rd(b, S), "const API_LEVEL = 13;   // 13 = 둘째 · 12 = 내 일 (GET /m) · 11 = 남의 일. 10 = 처음. 9 = 옛날\nlet x = 1;\n    const FILES = ['a.mjs', 'z.mjs', 'm.mjs', 'n.mjs'];\n");
  assert.equal(rd(b, C), 'FILES=(a.mjs m.mjs n.mjs "실행기 켜기.command")\n');
  assert.match(rd(b, P), /A = runnerApi >= 11;[\s\S]*Z = runnerApi >= 12;/, '남의 번호는 그대로, 내 번호만 바뀌어요');
  assert.equal(rd(b, 'outputs/m.js'), 'const NEED = 12, N = 11;   // api 12\n'); assert.equal(rd(b, 'outputs/m2.js'), '// api 13\n');
  assert.match(rd(b, H), /^<script src="\.\/o\.js\?v=1"><\/script>\n<script src="\.\/p\.js\?v=[0-9a-f]{8}"><\/script>\n<script src="\.\/m\.js\?v=[0-9a-f]{8}"><\/script>\n$/);
  assert.deepEqual(JSON.parse(rd(b, V)).rewrites.map(x => x.source), ['/p.js', '/m.js', '/n.js']);
  assert.match(git(b, 'log', '-1', '--format=%s'), /둘째 \(api 13\)/); assert.equal(git(b, 'status', '--porcelain'), '');
  const h = git(b, 'rev-parse', 'HEAD'); r = ready(b); assert.equal(r.status, 0); assert.equal(git(b, 'rev-parse', 'HEAD'), h, '다시 돌려도 그대로');
  // 진짜 코드가 부딪히면 손대지 않고 되돌려요
  ed(a, S, ['x = 1', 'x = 2']); save(a, 'x'); git(a, 'push', '-q', 'origin', 'main'); ed(c, S, ['x = 1', 'x = 3'], ['10;   // 10 =', '11;   // 11 = 셋째. 10 =']); save(c, '셋째'); const k = git(c, 'rev-parse', 'HEAD'), kt = rd(c, S);
  r = ready(c); assert.equal(r.status, 1); assert.match(r.stderr, /runner\/server\.mjs/); assert.equal(git(c, 'rev-parse', 'HEAD'), k); assert.equal(rd(c, S), kt); assert.equal(git(c, 'status', '--porcelain'), '');
  wr(c, 'memo.txt', '쓰던 것'); r = ready(c); assert.equal(r.status, 1); assert.match(r.stderr, /커밋하지 않은/); assert.equal(rd(c, 'memo.txt'), '쓰던 것');
  console.log('올리기 준비(번호·?v=·파일 목록 자동 합치기) 통과');
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
