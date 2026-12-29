// 지속 모드 순서 시험 (AI·네트워크 없이): node scripts/test-auto.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeAuto } from '../runner/auto.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auto-')), file = path.join(dir, 'q.json');
const eps = new Map(), log = [];
const mk = (ep, done = [], ideaId = ep) => { const E = { s: { ep, ideaId, steps: Object.fromEntries(['research', 'download', 'aidraft', 'aicut'].map(id => [id, { status: done.includes(id) ? 'done' : 'todo' }])) }, ctrl: { aborted: false }, running: null }; eps.set(ep, E); return E; };
const deps = { file, closing: () => false, running: () => [...eps.values()].filter(E => E.running).length,
  find: it => (it.ep && eps.get(it.ep)) || [...eps.values()].find(E => E.s.ideaId === it.id) || null,
  create: s => mk('new-' + s.ideaId, [], s.ideaId), start: (E, ids) => { E.ctrl.aborted = false; E.running = ids[0]; E.ids = ids; log.push(E.s.ep + ':' + ids.join('+')); } };
const end = (E, err) => { for (const id of E.ids) { E.s.steps[id] = err && id === E.ids.at(-1) ? { status: 'failed', error: err } : { status: 'done' }; } E.running = null; };
const st = (A, id) => A.view().items.find(x => x.id === id)?.state;
let A = makeAuto(deps);
const D = ['research', 'download', 'aidraft'], a = mk('a', D), b = mk('b', D), c = mk('c');

assert.equal(A.add([{ id: 'a', title: 'a' }, { id: 'b', title: 'b' }, { id: 'c', title: 'c' }, { id: 'n', title: 'n', spec: { ideaId: 'n' } }]), 4);
assert.deepEqual(log, ['a:aicut', 'b:aicut'], '가안이 끝난 건 1차 컷부터, 동시에 2개까지');
assert.equal(A.add([{ id: 'a', title: 'a' }]), 0, '이미 도는 건 두 번 안 넣어요');
end(a); A.tick(); assert.equal(st(A, 'a'), 'done'); assert.equal(log.at(-1), 'c:research+download+aidraft');
end(b, '뭔가 깨짐'); A.tick(); assert.equal(log.at(-1), 'b:aicut', '한 번은 다시'); end(b, '뭔가 깨짐'); A.tick(); assert.equal(st(A, 'b'), 'fail');
assert.equal(log.at(-1), 'new-n:research+download+aidraft', '시작 안 한 영상은 차례가 오면 만들어요');
end(c); A.tick(); assert.equal(log.at(-1), 'c:aicut', '가안 다음은 바로 1차 컷');
// 한도: 전체 멈춤, 실패로 안 셈, 다시 켜면 이어서
const n = eps.get('new-n'), e = mk('e', D); A.add([{ id: 'e', title: 'e' }]);
end(c, 'Claude 사용 한도에 걸렸어요.'); A.tick(); let v = A.view(); assert.equal(v.on, false); assert.match(v.why, /한도/); assert.equal(st(A, 'c'), 'wait'); assert.equal(st(A, 'e'), 'wait');
end(n); A.tick(); assert.equal(st(A, 'n'), 'wait', '꺼져 있으면 하던 단계까지만');
A.power(true); assert.equal(st(A, 'c'), 'run'); assert.equal(st(A, 'n'), 'run'); assert.equal(st(A, 'e'), 'wait');
// 실행기가 꺼졌다 켜짐
for (const E of [c, n]) { E.running = null; E.s.steps.aicut = { status: 'failed', error: '실행기가 꺼지면서' }; }
A = makeAuto(deps); assert.equal(A.view().on, true); A.tick(); assert.equal(st(A, 'c'), 'run', '꺼진 건 실패로 안 세요');
// 직접 멈춤 → 손 떼고 다음, 기다리던 걸 직접 돌림 → 뺌
c.ctrl.aborted = true; end(c, '사용자가 멈췄어요.'); A.tick(); assert.equal(st(A, 'c'), 'hold'); assert.equal(st(A, 'e'), 'run');
const f = mk('f', D), g = mk('g', D); A.add([{ id: 'f', title: 'f' }, { id: 'g', title: 'g' }]); A.touch('f'); assert.equal(st(A, 'f'), 'hold');
// 직접 도는 영상도 자리를 차지해요
f.running = 'aistyle'; end(e); A.tick(); assert.equal(st(A, 'g'), 'wait'); f.running = null; A.tick(); assert.equal(st(A, 'g'), 'run');
// 지운 영상은 빠지고, 다 끝나면 저절로 꺼져요
eps.delete('g'); end(n); A.tick(); assert.equal(st(A, 'g'), undefined); v = A.view(); assert.equal(v.on, false); assert.equal(v.why, ''); assert.ok(v.endedAt);
const h = mk('h', [...D, 'aicut']); assert.equal(A.add([{ id: 'h', title: 'h' }]), 0, '1차 컷이 있는 건 안 건드려요'); assert.equal(A.view().on, false);
fs.rmSync(dir, { recursive: true, force: true });
console.log('지속 모드 순서 시험 통과');
