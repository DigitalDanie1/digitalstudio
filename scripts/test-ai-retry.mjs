// AI 답이 멀쩡한데 우리 검사가 퇴짜 놓아 "답을 쓸 수 없었어요"가 뜨던 것들 (2026-12-30)
import assert from 'node:assert/strict';
import { sceneFit, briefSpans, talkTag, talkCheck, capsByWord, burnAt, burnedCheck } from '../runner/ai.mjs';
const scn = [174.9, 176.2, 177.3, 300];
assert.deepEqual(sceneFit(176.3, 177.1, scn), { a: 176.3, b: 177.1 }, '장면 바뀜에 안 걸친 짧은 컷(슬로우)은 그대로');
assert.match(sceneFit(174, 176, scn).err, /174\.9/, '걸친 짧은 컷은 되묻고, 어느 시각인지 알려 줘요');
assert.deepEqual(sceneFit(296, 301, scn), { a: 296, b: 299.9 }, '걸친 긴 컷은 한 장면만');
const brief = '세로 쇼츠 30~45초. 1) 수상한 파트너 173.9~178.3 2) 존 윅 3:28~3:31.5';
assert.deepEqual(briefSpans(brief, [[173.9, 178.3], [208, 211.5], [28, 44], [500, 505]]), [[173.9, 178.3], [208, 211.5]], '기획에 시각을 적은 구간만 (30~45초 같은 길이는 아님)');
assert.deepEqual(briefSpans('', [[1, 2]]), []);
assert.deepEqual(talkTag([[1, '[B] (가) 하나'], [2, '[T] 둘'], [3, '[L] 셋'], [4, '넷'], [5, '■ 다섯'], [6, '[RT] 여섯'], [7, '[BL] 일곱']]).map(q => q[1]),
  ['[CB] (가) 하나', '[CT] 둘', '[LB] 셋', '[LB] 넷', '■ 다섯', '[RT] 여섯', '[LB] 일곱'], '자리 태그를 덜 적으면 채워요');
assert.equal(talkCheck(talkTag([[0, 1, '[B] (가) 하나'], [1, 2, '[CT] (나) 둘'], [2, 3, '[B] (다) 셋'], [3, 4, '■ 넷']]), 4), '');
const w = [{ id: 1, t: 0 }, { id: 2, t: 0.24 }, { id: 3, t: 0.24 }];
assert.match(capsByWord([[1, '(가) 하나'], [2, '(나) 둘']], w, 2).err, /0\.4초/);
assert.equal(capsByWord([[1, '(가) 하나'], [2, '(나) 둘']], w, 2, true).err, undefined, '마지막 답에서는 조금 빠른 자막도 받아요');
assert.match(capsByWord([[2, '(가) 하나'], [3, '(나) 둘']], w, 2, true).err, /0\.4초/, '같은 순간이면 마지막에도 안 돼요');
// 박힌 글자 지우기: 그 장면에만, 너무 크면 안 지움
const P = { burned: [[0.8, 0.92, 208, 211], [0.02, 0.1]] };
assert.deepEqual(burnAt(P, 209, 210).burned, [[0.02, 0.1], [0.8, 0.92]]);
assert.deepEqual(burnAt(P, 868, 871).burned, [[0.02, 0.1]], '다른 장면은 안 건드려요');
assert.deepEqual(burnAt({ burned: [[0.53, 0.73], [0.73, 0.93]] }, 1, 2).burned, [], '붙은 띠 둘 = 40% → 안 지워요');
assert.deepEqual(burnAt({}, 1), {});
assert.equal(burnedCheck({ burned: [[0.8, 0.9]] }), ''); assert.match(burnedCheck({ burned: [[0.8, 0.9]] }, true), /시작초/);
assert.equal(burnedCheck({ burned: [[0.5, 0.95, 1, 2]] }, true), '', '높은 띠 때문에 다시 묻지 않아요');
// TOP 5 양식: 순위 개수 = 컷 개수. 컷이 6개여도 답이 통과해야 해요 (2~5개 규칙과 부딪혀 늘 실패했음, api 187)
{ const { checkFinal } = await import('../runner/ai.mjs'), plan = { duration: 18, cuts: Array(6).fill({}) }, st = { lay: 'rank', skin: 'toplist' }, mk = n => ({ frame: { l1: '업어치기', l2: 'TOP 6' }, fx: [], ranks: Array.from({ length: n }, (_, i) => [i * 3, i * 3 + 3, '', '업어치기', '', 'Throw', '원본 화면에 보이는 동작']) });
  assert.doesNotMatch(String(checkFinal(plan, false, st)(mk(6)) || ''), /ranks/); assert.match(checkFinal(plan, false, st)(mk(5)), /컷 개수\(6개\)/); assert.match(checkFinal(plan, false, { lay: 'rank' })(mk(6)), /2~5개/); }
console.log('ok test-ai-retry');
