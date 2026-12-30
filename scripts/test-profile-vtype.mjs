// 영상 종류 '인물 소개 + 경기 영상' (vtype profile): 컷 순서 검사, 고른 스타일 규칙이 남는지, 작업판 카드
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { VTYPES, AI_STYLES, styleOf, profileCheck, applySlow, faceSafe } from '../runner/ai.mjs';
const c = (a, b, role, speed = 1) => ({ a, b, role, speed, ...(role === 'who' ? { face: '정면' } : {}) });
const good = [c(90, 92, 'intro'), c(5, 12, 'who'), c(60, 68, 'main'), c(66, 68, 'slow', 0.4), c(95, 98, 'outro')];
assert.equal(profileCheck(good), '');
assert.match(profileCheck(good.filter(x => x.role !== 'who')), /인물 소개 컷/);
assert.match(profileCheck(good.filter(x => !['main', 'slow'].includes(x.role))), /경기 컷/);
assert.match(profileCheck([good[0], good[2], good[1], good[4]]), /앞에/);
assert.match(profileCheck([good[0], c(5, 30, 'who'), good[2], good[4]]), /5~12초/);
assert.match(profileCheck(good.map(x => ({ ...x, face: '' }))), /face/); assert.equal(profileCheck(good.map(x => ({ ...x, face: '' })), '얼굴 장면 없음'), '');
assert.deepEqual(faceSafe({ burned: [[0.06, 0.25], [0.88, 0.98]] }).burned, [[0.88, 0.98]]); assert.deepEqual(faceSafe({}), {});
const E = (look, vtype) => ({ s: { look, vtype, channel: 'yt-wrestling' } });
for (const look of ['yt-mat', 'yt-replay', 'yt-talk']) {
  const base = styleOf(E(look, 'highlight')), p = styleOf(E(look, 'profile'));
  assert.ok(p.caps.startsWith(base.caps || ''), look + ': 스타일 자막 규칙이 그대로 앞에');
  assert.ok(p.caps.includes('role who')); assert.equal(p.fx, base.fx); assert.equal(p.skin, base.skin); assert.equal(p.title, base.title);
  if (look === 'yt-talk') assert.equal(p.cut, base.cut); else assert.equal(p.cut, VTYPES.profile.cut);
}
for (const vt of ['info', 'top5', 'analysis']) { const b = styleOf(E('yt-talk', 'highlight')), p = styleOf(E('yt-talk', vt)); assert.ok(p.caps.endsWith(b.caps) && p.caps.includes('■'), vt + ': 수다 리액션 자막 규칙이 안 사라져요'); assert.equal(p.fx, b.fx); assert.equal(p.title, b.title); }
// 슬로우 넣기는 소개 컷이 아니라 경기 컷에
const pl = { cuts: [good[0], c(5, 14, 'who'), c(60, 66, 'main'), good[4]].map(x => ({ ...x })) };
applySlow({ s: { slow: 'on' } }, pl); const s = pl.cuts.find(x => x.role === 'slow'); assert.ok(s && s.a >= 60 && s.b <= 66);
assert.ok(AI_STYLES['yt-mat']);
const ui = fs.readFileSync(new URL('../outputs/fieldnote-pipeline.js', import.meta.url), 'utf8'); assert.match(ui, /id: 'profile', name: '인물 소개 \+ 경기 영상'/);
console.log('인물 소개 + 경기 영상 통과');
