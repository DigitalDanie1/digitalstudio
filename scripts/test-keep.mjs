// 지속모드 검사: node scripts/test-keep.mjs  (가짜 Claude, 네트워크 없음)
import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawn, spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import * as KP from '../runner/keep.mjs'; import { FFMPEG } from '../runner/util.mjs';
const now = Date.parse('2026-12-30T10:00:00Z'), iso = t => new Date(t).toISOString();
assert.equal(iso(KP.resetAt("hit your 5-hour limit · resets 1:40am (Asia/Singapore)", now)), '2026-12-30T17:40:00.000Z');
assert.equal(iso(KP.resetAt('resets Jan 3 at 5pm (Asia/Seoul)', now)), '2027-01-03T08:00:00.000Z');
assert.equal(iso(KP.resetAt('resets 12am (UTC)', now)), '2026-12-31T00:00:00.000Z');
assert.equal(iso(KP.resetAt('resets 9:15pm (Asia/Kathmandu)', now)), '2026-12-30T15:30:00.000Z');
assert.equal(KP.resetAt('no time', now), null);
assert.equal(KP.limitUntil('', [], now), now + 31 * 60e3); assert.equal(KP.limitUntil('', [{ usedPercent: 100, resetsAt: now + 36e5 }], now), now + 36e5 + 60e3);
let q = KP.pendAdd([], { steps: ['aistyle'], queue: true, marks: { edits: [{ k: 1 }], pics: [] } }, 'a');
q = KP.pendAdd(q, { steps: ['aistyle'], marks: { edits: [], sfx: [1] } }, 'b'); assert.equal(q.length, 1); assert.deepEqual(q[0].body.marks, { edits: [{ k: 1 }], pics: [], sfx: [1] }); assert.ok(!('queue' in q[0].body)); assert.equal(q[0].name, '동그라미·효과음·사진');
q = KP.pendAdd(q, { steps: ['aistyle'], title: { l1: 'A' } }, 'c'); q = KP.pendAdd(q, { steps: ['aistyle'], title: { l1: 'B' } }, 'd'); assert.equal(q.length, 2); assert.equal(q[1].body.title.l1, 'B');
assert.equal(KP.pendRefuse({ steps: ['aisubs'] }, ['aistyle']), ''); assert.match(KP.pendRefuse({ steps: ['aisubs'] }, ['aicut']), /1차 컷/); assert.match(KP.pendRefuse({ steps: ['aicut'] }, ['aisubs']), /다른 단계/); assert.match(KP.pendRefuse({ steps: ['aistyle'], marks: { edits: [{}] } }, ['aistyle']), /동그라미/);

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url))), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'keep-test-')), PORT = +(process.env.FIELDNOTE_TEST_PORT || 4797), B = `http://127.0.0.1:${PORT}`, data = path.join(tmp, 'data'), calls = path.join(tmp, 'calls'), mode = path.join(tmp, 'mode');
const bin = path.join(tmp, 'claude'), clip = path.join(tmp, 'src.mp4');
fs.writeFileSync(bin, `#!${process.execPath}
const fs = require('fs'), p = process.argv[3] || ''; if (process.argv[2] !== '-p') { console.log('{"loggedIn":true}'); process.exit(0); }
const kind = p.includes('1차 컷으로 만들 하나를 고른다') ? 'pick' : p.includes('가안을 서로 다른 방향으로') ? 'draft' : 'cut'; fs.appendFileSync(${JSON.stringify(calls)}, kind + '\\n');
let m = ''; try { m = fs.readFileSync(${JSON.stringify(mode)}, 'utf8'); } catch {}
const out = (r, e) => { console.log(JSON.stringify({ type: 'result', is_error: !!e, result: r })); process.exit(e ? 1 : 0); };
setTimeout(() => { if (m === 'limit') return out("You've hit your 5-hour limit · resets 1:40am (Asia/Singapore)", true);
if (kind === 'draft') return out(JSON.stringify({ drafts: [1, 2].map(n => ({ concept: 'c' + n, engine: 'x', question: 'q', punch: 'p', scenes: [{ a: n, b: n + 5, role: 'hook', why: 'w' }] })) }));
if (kind === 'pick') return out('{"n":2,"why":"시작이 세요"}'); out('not json'); }, 300);
`, { mode: 0o755 });
// 막히면 다른 AI 로 넘어가니까(api 186) 다른 두 AI 도 가짜로: 늘 한도. 진짜 Codex·Gemini 를 부르면 안 돼요
const other = path.join(tmp, 'other'); fs.writeFileSync(other, `#!${process.execPath}
require('fs').appendFileSync(${JSON.stringify(calls)}, 'other\\n'); console.error("You've hit your weekly limit · resets Jan 3 at 5pm (Asia/Seoul)"); process.exit(1);
`, { mode: 0o755 });
assert.equal(spawnSync(FFMPEG, ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=s=640x360:d=20', '-f', 'lavfi', '-i', 'sine=d=20', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', clip]).status, 0);
const env = { ...process.env, FIELDNOTE_RUNNER_PORT: PORT, FIELDNOTE_RUNNER_DATA: data, FIELDNOTE_RUNNER_HOME: path.join(tmp, 'home'), FIELDNOTE_TRASH_DIR: path.join(tmp, 'trash'), FIELDNOTE_ENGINE_STATE: path.join(tmp, 'engines.json'), FIELDNOTE_NO_DOWNLOADS: '1', FIELDNOTE_CLAUDE: bin, FIELDNOTE_CODEX_BIN: other, FIELDNOTE_GEMINI_BIN: other }; delete env.XPC_SERVICE_NAME;
let srv; const start = () => new Promise((res, rej) => { srv = spawn(process.execPath, ['server.mjs'], { cwd: path.join(ROOT, 'runner'), env, stdio: ['ignore', 'pipe', 'inherit'] }); srv.stdout.on('data', d => /실행기 주소/.test(d) && res()); srv.once('exit', c => rej(new Error('꺼짐 ' + c))); }), stop = () => new Promise(r => { srv.once('exit', r); srv.kill('SIGTERM'); });
const J = async (p, b) => { const r = await fetch(B + p, b ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) } : {}); return { s: r.status, d: await r.json() }; };
const get = async n => (await J('/status')).d.episodes.find(e => e.ep === n), wait = async (f, what, ms = 60000) => { for (const t = Date.now(); Date.now() - t < ms;) { const v = await f(); if (v) return v; await new Promise(r => setTimeout(r, 150)); } throw new Error('시간 초과: ' + what); };
const st = n => path.join(data, n, 'state.json'), edit = (n, f) => { const s = JSON.parse(fs.readFileSync(st(n), 'utf8')); f(s); fs.writeFileSync(st(n), JSON.stringify(s)); }, nCalls = k => { try { return fs.readFileSync(calls, 'utf8').split('\n').filter(x => x === k).length; } catch { return 0; } };
try {
  await start();
  const mk = async t => { const r = await J('/episodes', { title: t, url: clip, deferRanges: true, channel: 'yt-wrestling', format: 'shorts' }); assert.equal(r.s, 200, JSON.stringify(r.d)); return r.d.ep; };
  const a = await mk('첫째'), b = await mk('둘째');
  const au = async () => (await J('/status')).d.auto, it = async n => (await au()).items.find(x => x.ep === n), add = (...l) => J('/auto/add', { items: l.map(n => ({ id: 'i-' + n, ep: n, title: n })) }), sleep = ms => new Promise(r => setTimeout(r, ms));
  // 지속 모드가 한도에 걸리면: 켜진 채로 풀리는 시각까지 기다려요. 껐다 켜도 기억
  fs.writeFileSync(mode, 'limit'); assert.equal((await add(a)).d.added, 1);
  const h = await wait(async () => { const q = await au(); return q.until && q; }, '한도'); assert.equal(h.on, true); assert.ok(h.until > Date.now()); assert.equal((await it(a)).state, 'wait');
  await sleep(2500); assert.equal(nCalls('draft'), 1, '기다리는 동안 다시 부르지 않아요'); assert.equal(nCalls('other'), 2, '다른 AI 도 한 번씩은 써 봐요'); assert.equal(h.engine, 'claude');
  await stop(); fs.writeFileSync(mode, ''); const Q = path.join(data, '.지속모드.json'), q = JSON.parse(fs.readFileSync(Q, 'utf8')); for (const x of q.items) x.until = 1; fs.writeFileSync(Q, JSON.stringify(q)); await start();
  // 풀리면 가안 → AI 가 2번 고름 → 1차 컷 (가짜라 실패)
  await wait(async () => (await get(a)).keep.pick, 'AI 가 고름'); assert.equal((await get(a)).keep.pick.i, 1); assert.equal(nCalls('pick'), 1);
  const no = await J('/run', { ep: a, steps: ['aisubs'], queue: true }); if ((await get(a)).running) { assert.equal(no.s, 409); assert.match(no.d.error, /1차 컷/); }
  await wait(async () => (await it(a)).state === 'fail', '두 번 실패'); assert.equal(nCalls('pick'), 1, '다시 할 때 또 고르지 않아요'); assert.ok((await get(a)).keep.pick);
  // 직접 돌리다 한도: 기억했다가 엔진 한도가 풀리면 이어서, 취소도 돼요
  fs.writeFileSync(mode, 'limit'); await J('/run', { ep: b, steps: ['research', 'download', 'aidraft'], queue: true });
  const m = await wait(async () => { const e = await get(b); return e.keep.hold && !e.running && e; }, '직접 한도'); assert.equal(m.keep.hold.step, 'aidraft');
  await stop(); fs.writeFileSync(mode, ''); edit(b, s => { s.hold.until = 1; }); await start();
  await wait(async () => (await get(b)).steps.find(x => x.id === 'aidraft').status === 'done', '이어서'); assert.equal((await get(b)).keep.hold, null);
  fs.writeFileSync(mode, 'limit'); await wait(async () => !(await get(b)).running, '쉼'); await J('/run', { ep: b, steps: ['aidraft'], queue: true }); await wait(async () => (await get(b)).keep.hold, '다시 한도'); await J('/keep', { unhold: b }); assert.equal((await get(b)).keep.hold, null);
  // 수정 예약: 멈추면 지우지 않고 쉬어요 → 빼기
  await stop(); fs.writeFileSync(mode, ''); edit(b, s => { s.steps.aicut = { status: 'done' }; s.pend = [{ id: 'p1', kind: 'x', name: '자막', body: { steps: ['aisubs'] } }]; s.pendPause = true; }); await start(); await sleep(1800);
  let e = await get(b); assert.equal(e.running, null); assert.deepEqual(e.keep.pend, [{ id: 'p1', name: '자막' }]);
  await J('/run', { ep: b, steps: ['aicut'] }); assert.equal((await get(b)).keep.pend.length, 0, '1차 컷을 다시 만들면 예약은 버려요'); await J('/stop', { ep: b });
  console.log('지속모드 검사 통과');
} finally { try { srv.removeAllListeners('exit'); await stop(); } catch {} fs.rmSync(tmp, { recursive: true, force: true }); }
