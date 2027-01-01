// 고른 스타일이 자막·제목을 정해요 (2027-01-01 Daniel "스타일 고를 때 자막이나 글은 그렇게 만들어야지"):
// 영상 종류·핵심 메모가 스타일 규칙을 지우지 않는지, 수다 리액션 모양(쌓기·괄호·자리·색)이 빠진 자막을 돌려보내는지
import assert from 'node:assert/strict';
import { AI_STYLES, VTYPES, styleOf, talkCheck, talkShape, captionAsk, memoScript, capsAround, wrapKo, speechRule, KO_LINE } from '../runner/ai.mjs';

const E = (look, vtype, more = {}) => ({ s: { look, vtype, channel: 'yt-wrestling', ...more } });
const same = (mk, name) => { const b = styleOf(mk('')); for (const vt of Object.keys(VTYPES)) { if (VTYPES[vt].skin && b.skin !== 'talk') continue;   // TOP 5 는 확정된 자기 틀이 있어요
  const p = styleOf(mk(vt)); if (b.caps) assert.ok(String(p.caps).includes(b.caps), `${name} + ${vt}: 스타일 자막 규칙이 사라졌어요`); assert.equal(p.title, b.title, `${name} + ${vt}: 제목 규칙이 바뀌었어요`); } };
for (const look of Object.keys(AI_STYLES)) same(vt => E(look, vt), look);
const ref = { look: 'ref-abcdefghijk', base: 'yt-replay', over: { caps: '- 레퍼런스 자막 규칙', title: '레퍼런스 제목 규칙' } };
same(vt => E(ref.look, vt, { refStyle: ref }), '레퍼런스');

// 2026-12-30 김민석 편에서 실제로 나온 모양: 한 줄씩, 가운데만, 괄호 거의 없음
const flat = ['[CB] 안 하는 이유', '[CB] [[!죽을까봐]]', '[CT] UFC 챔프?', '[CT] [[잘해요]]', '[CB] [[!절대 안 됩니다]]', '[CB] (금메달) 조던 버로우즈가', '[CT] 마카체프한테 콜!', '[CB] 안 받은 이유', '[CT] UFC 최강이자', '■ [[!귀여워요]]'].map((t, i) => [i * 2, i * 2 + 2, t]);
const bad = talkCheck(flat, 20); for (const w of [/쌓/, /괄호/, /왼쪽|오른쪽/]) assert.match(bad, w);
assert.equal(talkCheck(flat, 20, false, 'ko', true), '', '마지막 답은 받아요 (자막이 아예 없는 것보다 나아요)');
assert.ok(talkShape(flat, 20), '그때는 기록에 남겨요');
// 확정 견본과 같은 모양
const good = []; let t = 0; for (const [tag, aside, lines] of [['RT', '레슬러 피셜ㅋ', ['안 한 이유', '[[!죽을까 봐]]']], ['RB', '일단 인정함', ['UFC 선수들', '[[챔피언? 잘해요]]']], ['LB', '근데 급이 다름', ['[[올림픽 챔피언]]', '[[!절대 안 됨]]']], ['RB', '진짜 있던 일', ['조던 버로우즈', '[[마카체프한테]]', '[[~콜 했는데]]']], ['LB', '상대가 무려', ['마카체프는', '[[~UFC 최강]]']], ['CT', '바로 수긍', ['아 그렇지']]])
  lines.forEach((_, k) => { good.push([t, t + 1.5, `[${tag}] (${aside}) ${lines.slice(0, k + 1).join('\n')}`]); t += 1.5; });
good.push([t, t + 3, '■ (근데 반전ㅋ) 레슬링 오면\n[[!저도 귀여워요]]']);
assert.equal(talkCheck(good, t + 3), '');

// 핵심 메모가 있어도 스타일 규칙이 지시문에 있어요. 수다·티키타카는 메모 대본이 아니라 스타일 지시문 그대로
const plan = { duration: 10, cuts: [{ out: [0, 10] }] };
for (const look of ['yt-talk', 'yt-beast', 'yt-replay']) { const st = styleOf(E(look, 'info')), base = styleOf(E(look, '')).caps, q = captionAsk({ st, memo: '국대와 MMA는 다르다', plan, aiLang: 'ko', speech: [], srcRule: '', talkAsk: look === 'yt-talk' ? '스타일 지시문 ' + st.caps : '', brief: '' });
  assert.ok(q.includes(base), look + ': 메모가 있어도 스타일 자막 규칙'); if (look === 'yt-talk') assert.ok(!/최대 두 줄/.test(q)); }
assert.equal(captionAsk({ st: styleOf(E('yt-beast', '')), memo: '', plan, talkAsk: '' }), '', '메모도 수다도 아니면 원래 지시문');
// 한 줄 메모는 방향, 자세한 메모만 대본. 수다는 늘 스타일 지시문
const M = keyMemo => ({ s: { keyMemo } }), long = '알비나 드라지는 세 나라 국가대표를 지냈고 지금은 코치로 일한다. '.repeat(3).trim();
assert.equal(memoScript(M('국대와 MMA는 다르다. 이걸 강조하는'), AI_STYLES['yt-beast']), ''); assert.equal(memoScript(M(long), AI_STYLES['yt-beast']), long); assert.equal(memoScript(M(long), AI_STYLES['yt-talk']), '');
// 말 자막과 겹치면 그만큼만 잘라요
assert.deepEqual(capsAround([[0, 1.5, '가'], [1.2, 2.2, '나'], [2, 3.5, '다'], [5, 6, '라']], [{ s: 1.8, e: 3.8 }]), [[0, 1.5, '가'], [1.2, 1.8, '나'], [5, 6, '라']]);
// 말 자막: 스타일 규칙을 받고, 긴 줄은 화면 안으로 접혀요 (글자는 그대로)
const talkLine = '고수니까. 지금 뭐 솔직히 뭐 조던인가\\n조던 [[버로우즈]]인가 했잖아요.', w = wrapKo(talkLine);
assert.ok(w.split('\n').every(l => l.replace(/\[\[|\]\]/g, '').length <= KO_LINE), w); assert.equal(w.replace(/\s/g, ''), talkLine.replace(/\\n|\s/g, ''));
assert.equal(wrapKo('죽을까봐'), '죽을까봐'); assert.ok(speechRule(AI_STYLES['yt-beast']).includes(AI_STYLES['yt-beast'].caps));
console.log('고른 스타일대로 자막·제목 통과');
