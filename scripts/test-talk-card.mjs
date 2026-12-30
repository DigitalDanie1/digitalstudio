// 💬 수다 리액션(yt-talk) 카드 틀 실렌더 시험: 실행기의 renderCut·render 를 그대로 써서 견본 한 편을 만들어요.
//   node scripts/test-talk-card.mjs [원본.mp4] [결과.mp4]     원본이 없으면 자막 파서·검사만 돌려요
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AI_STYLES, styleOf, readRefAnalysis, renderCut, render, buildAss, talkParse, talkBeats, talkCheck, talkLow, TALK_TAIL, DARK_SEC, talkDark, talkGeo, tikiGeo, tikiRows, applyCaps, aibrand, cutFrames, wordsFrom, wordsOnCuts, capsByWord } from '../runner/ai.mjs';
import { probe } from '../runner/util.mjs';

const SRC = process.argv[2] || '/private/tmp/claude-501/s/456638471285/scratchpad/talk/src/wj_full.mp4';
const OUT = process.argv[3] || path.join(os.homedir(), 'Desktop/유투브/레퍼런스/32BtVOUel_U/수다리액션_실행기견본.mp4');

// 컷: a = 원본 초, d = 길이, x0 = 원본에서 화면 왼쪽 끝(px). 7번 컷은 견본이 영상 605.0 + 소리 767.45 였는데 실행기는 둘을 못 나눠서 767.45 하나로 써요
const SEGS = [[678.40, 4.85, 980], [683.25, 3.65, 110], [687.20, 5.80, 110], [718.30, 2.60, 912], [720.90, 2.70, 110], [765.18, 2.27, 568], [767.45, 2.10, 568], [769.55, 3.25, 568]];
// 박자: [컷, 소리 시각, 자리, 괄호 한마디, 쌓이는 줄]
const BEATS = [[0, 678.60, 'L', '수지쌤 평가 들어감', ['기초 체력']], [0, 682.00, 'L', '수지쌤 평가 들어감', ['기초 체력', '[[~서보라 했더니]]']],
  [1, 683.32, 'R', '첫날부터 곡예ㅋ', ['물구나무로']], [1, 684.28, 'R', '첫날부터 곡예ㅋ', ['물구나무로', '[[걸어다님]]']], [1, 686.00, 'R', '첫날부터 곡예ㅋ', ['물구나무로', '[[걸어다님]]', '[[~돌아오라면 돌아옴]]']],
  [2, 688.48, 'R', '코치 공식 인증', ['피지컬']], [2, 689.28, 'R', '코치 공식 인증', ['피지컬', '[[~엄청 뛰어남]]']], [2, 691.80, 'R', '코치 공식 인증', ['피지컬', '[[~엄청 뛰어남]]', '[[기본 탑재!]]']],
  [3, 718.48, 'L', '최고 등급 칭찬', ['크로스핏']], [3, 719.60, 'L', '최고 등급 칭찬', ['크로스핏', '[[선수만큼!]]']],
  [4, 720.96, 'R', '광대 승천ㅋ', ['진짜요?']], [4, 723.00, 'R', '광대 승천ㅋ', ['진짜요?', '[[최고의 칭찬!]]']],
  [5, 765.24, 'C', '그날 WOD 후기', ['발목 괜찮아서']], [5, 766.80, 'C', '그날 WOD 후기', ['발목 괜찮아서', '[[~해봤는데]]']],
  [6, 767.52, 'C', '국대 무릎 꿇음ㅋ', ['와']], [6, 767.88, 'C', '국대 무릎 꿇음ㅋ', ['와', '[[!죽는 줄 알았네]]']],
  [7, 769.64, '■', '국대 피셜ㅋㅋ', ['아 크로스핏은 못 하겠다…']], [7, 771.32, '■', '국대 피셜ㅋㅋ', ['아 크로스핏은 못 하겠다…', '[[!그냥 레슬링 하겠습니다!!]]']]];
const capText = ([g, , side, aside, lines]) => `${side === '■' ? '■' : `[${side}${g % 2 ? 'B' : 'T'}]`} (${aside}) ${lines.join('\n')}`;

// ---------- 파서·박자·검사 ----------
assert.deepEqual(talkParse('■ (국대 피셜ㅋㅋ) 아\\n[[!그냥]]'), { dark: true, side: '', top: false, aside: '국대 피셜ㅋㅋ', lines: ['아', '[[!그냥]]'] });
assert.deepEqual(talkParse('[R] 피지컬\n[[~뛰어남]]'), { dark: false, side: 'R', top: false, aside: '', lines: ['피지컬', '[[~뛰어남]]'] });
assert.equal(talkParse('[LT] (가) 하나').top, true, '위 자리');
assert.equal(talkBeats([[0, 1, '[LT] (가) 하나'], [1, 2, '[LB] (가) 하나\n둘']], 2)[1].top, true, '한 박자는 자리 고정');
const caps0 = [[0, 1, '(가) 하나'], [1, 2, '(가) 하나\n둘'], [2, 3, '(나) 셋'], [3, 4, '(다) 넷']];
assert.deepEqual(talkBeats(caps0, 4).map(r => r.side), ['L', 'L', 'R', 'L'], '태그 없음: 박자마다 번갈아');
assert.deepEqual(talkBeats(caps0, 4, 1).map(r => r.side), ['C', 'C', 'C', 'C'], '한 사람: 가운데');
assert.deepEqual(talkBeats(caps0, 4).map(r => r.keep), [0, 1, 0, 0], '쌓일 때 앞 줄은 그대로');
assert.match(talkCheck([[0, 1, '[LT] (가) 하나'], [1, 2, '[LT] (가) 둘'], [2, 3, '[RB] (나) 셋'], [3, 4, '[LB] (다) 넷']], 4), /■/);
assert.match(talkCheck(caps0, 4), /자리 태그/);
assert.match(talkCheck([1, 2, 3, 4].map(i => [i - 1, i, `[LB] (가${i}) 말${i}`]), 4), /같은 자리/);
assert.equal(AI_STYLES['yt-talk'].lay, 'card');
assert.match(talkCheck([[0, 1, '[LT] (가) 하나\n둘\n셋'], [1, 2, '[RB] (나) 둘'], [2, 3, '[LB] (다) 셋'], [3, 4, '■ 넷']], 4), /2줄까지만/);
{ // 영어 자막은 영어 기준으로, 긴 줄은 한꺼번에, 마지막 답은 모양 규칙만 어기면 받아요
  const en = [[0, 1, '[LT] (Bold claim lol) Reason why'], [1, 2, '[RB] (Olympic gold guy) Burroughs\n[[~Makhachev]]'], [2, 3, '[LB] (His take) UFC champions'], [3, 4, '■ (Said it) They are not on the level']];
  assert.equal(talkCheck(en, 4, false, 'en'), '');
  assert.match(talkCheck(en, 4), /2번 괄호.*3번 줄|긴 자막/);
  const ko = [[0, 1, '[LT] (가) 열두 글자를 훌쩍 넘는 긴 줄'], [1, 2, '[RB] (괄호 한마디가 열여섯 글자를 넘어요) 둘'], [2, 3, '[LB] (다) 셋'], [3, 4, '■ 넷']];
  assert.match(talkCheck(ko, 4), /1번 줄.*2번 괄호/, '긴 줄을 한꺼번에'); assert.equal(talkCheck(ko, 4, false, 'ko', true), '', '마지막 답은 받아요');
  assert.match(talkCheck(ko.slice(0, 3).concat([[3, 4, '[RB] (라) 넷']]), 4, false, 'ko', true), /■/, '암전 펀치는 마지막 답에도 꼭');
}
console.log('파서·박자·검사 통과');

// ---------- 말과 자막 시각 ----------
{ // 컷이 많아도 계획한 시각과 1프레임 넘게 안 벌어져요 (전에는 컷마다 0.05~0.1초씩 밀렸어요)
  const cuts = Array.from({ length: 40 }, (_, i) => ({ a: 0, b: 1.37 + (i % 3) * 0.11 })); let t = 0, n = 0;
  cutFrames(cuts).forEach((k, i) => { t += cuts[i].b; n += k; assert.ok(Math.abs(n / 30 - t) <= 1 / 60 + 1e-6, `${i + 1}번 컷 밀림`); });
  assert.deepEqual(cutFrames([{ a: 1, b: 2, speed: 0.5 }]), [60]);
  // 토큰 → 단어: 바로 앞에 말 시작이 있으면 거기, 없으면 0.1초 당김
  const ws = wordsFrom([{ t: 1, x: ' 안' }, { t: 1.2, x: '녕' }, { t: 2, x: ' 레슬링' }, { t: 2.2, x: '.' }, { t: 3, x: '[_TT_1]' }], [0.85]);
  assert.deepEqual(ws, [{ t: 0.85, w: '안녕' }, { t: 1.9, w: '레슬링.' }]);
  const lat = t => Buffer.from(t).toString('latin1');
  assert.equal(Buffer.from(wordsFrom([{ t: 1, x: ' ' + lat('선') }, { t: 1.1, x: lat('수들') }])[0].w, 'latin1').toString('utf8'), '선수들', '글자 조각이 안 지워져요');
  // 컷 순서로 옮기기 + 컷 시작에 걸친 단어
  const on = wordsOnCuts([{ t: 0.9, w: '걸침' }, { t: 1.5, w: '안' }, { t: 9, w: '밖' }], [{ a: 5, b: 6, out: [0, 1] }, { a: 1, b: 2, out: [1, 2] }]);
  assert.deepEqual(on, [{ id: 1, t: 1, w: '걸침' }, { id: 2, t: 1.5, w: '안' }]);
  assert.deepEqual(capsByWord([[1, '가'], [2, '나']], on, 2).captions, [[1, 1.5, '가'], [1.5, 2, '나']]);
  assert.match(capsByWord([[9, '가']], on, 2).err, /번호/); assert.match(capsByWord([[2, '가'], [1, '나']], on, 2).err, /0\.4초/);
  const near = [{ id: 1, t: 1 }, { id: 2, t: 1.2 }, { id: 3, t: 3 }];
  assert.deepEqual(capsByWord([[1, '(가) 하나'], [2, '(가) 하나\\n둘'], [3, '(나) 셋']], near, 4).captions, [[1, 3, '(가) 하나\\n둘'], [3, 4, '(나) 셋']], '바로 쌓이는 줄은 합쳐요');
  assert.match(capsByWord([[1, '(가) 하나'], [2, '(나) 둘']], near, 4).err, /0\.4초/, '다른 말이면 합치지 않아요');
  assert.deepEqual(talkLow([[0, 1, '[LT] (가) 1'], [1, 2, '[LT] (가) 1\n2\n3'], [2, 3, '[RT] (나) 1']]).map(q => q[2].slice(0, 4)), ['[LB]', '[LB]', '[RT]'], '3줄 박자는 통째로 아래로');
  console.log('말·자막 시각 통과');
}

// ---------- 확정 모양 잠금 (2026-12-24 Daniel: "지금 그대로 두고 무조건 반영") ----------
// 견본 = 품바 김민석 에피소드 AI최종.mp4 (레퍼런스/32BtVOUel_U/수다리액션_확정견본.mp4).
// 이 검사가 깨지면 Daniel 이 확정한 수다 리액션 모양이 바뀐 거예요. 바꾸려면 먼저 Daniel 에게 물어보세요.
{
  const E0 = { p: r => r, homeRoot: os.tmpdir(), s: { channel: 'yt-wrestling', look: 'ref-32BtVOUel_U', refStyle: { look: 'ref-32BtVOUel_U', ...readRefAnalysis('32BtVOUel_U', 'sport').style } } };
  const st0 = styleOf(E0), plan0 = { duration: 10, speakers: 1, cuts: [{ a: 0, b: 10, out: [0, 10] }] };
  const ass = buildAss({ frame: { l1: '첫 줄', l2: '둘째 줄ㅋㅋ' }, laugh: '각자 홈그라운드ㅋ', fx: [], captions: [[0, 5, '[C] (가) 하나'], [5, 10, '■ (나) 펀치\n[[!끝]]']] }, plan0, st0);
  const L = ass.split('\n'), tl = L.filter(l => /^Dialogue/.test(l) && +l.split(',')[1].split(':')[2] >= 10 && l.split(',')[1].startsWith('0:00:1'));
  assert.equal(TALK_TAIL, 1.6, '웃음 꼬리 1.6초');
  // 마지막 검은 배경은 적어도 DARK_SEC 초 (api 186). 이미 길면 그대로
  { const P = { duration: 30.9, speakers: 2 }, C = [[29.6, 30.45, '[CB] 레슬링으로 오면?', ''], [30.45, 31.7, '[CB] ■ [[!저도 귀여워요ㅋ]]', '']];
    const D = talkDark({ captions: C }, P); assert.equal(D.hold, Math.round((30.45 + DARK_SEC - 30.9) * 100) / 100); assert.ok(D.rows.at(-1).dark);
    assert.equal(talkDark({ captions: C, darkSec: 4 }, P).hold, 3.55); assert.equal(talkDark({ captions: [[0, 26, '[C] 하나'], [26, 30.9, '■ 둘']] }, P).hold, 0); assert.equal(talkDark({ captions: C.slice(0, 1) }, P).hold, 0);
    // 작업판 실시간 미리보기(talkGeo) = 실제로 그리는 자막(buildAss)과 같은 자리·크기 (api 187)
    { const st = st0, F = { captions: [[0, 2, '[CB] (가) [[!하나]]', ''], [2, 4, '[LT] 둘\n[[셋]]', ''], ...C], credits: [] }, ass = buildAss({ ...F, frame: { l1: 'a', l2: 'b' }, fx: [] }, { ...P, cuts: [] }, st, {}), B = v => '&H00' + v.match(/../g).reverse().join('') + '&';
      for (const r of talkDark(F, P).rows) for (const o of [talkGeo(r, B(st.yellow), B(st.red))].flatMap(g => g.T)) assert.ok(ass.includes(`\\pos(${o.x},${o.y})\\fnAppleSDGothicNeo-Heavy\\fs${o.fs}\\`), `미리보기 자리 ${o.x},${o.y} 크기 ${o.fs}`); }
    // 💬 토크 티키타카: 같은 카드 틀, 계단 자막·기울인 노란 제목·중간 암전. 수다 리액션(위)은 그대로
    { const lk = 'ref-40bZ2B6srcs', t = styleOf({ ...E0, s: { ...E0.s, look: lk, refStyle: { look: lk, ...readRefAnalysis('40bZ2B6srcs', 'sport').style } } }), F = { captions: [[0, 1, '[CB] 몇 킬로 빼요?'], [1, 3, '[CB] 몇 킬로 빼요?\n[[~하루에 7킬로]]'], [3, 5, '■ [[!뺀다고요?]]'], [5, 10, '[CT] 네']], frame: { l1: '가', l2: '근데 나ㅋㅋ' }, laugh: 'ㅋ', fx: [] };
      assert.ok(t.tiki && t.skin === 'talk' && t.lay === 'card' && !st0.tiki); assert.equal(talkCheck(F.captions, 10, false, 'ko', false, true), ''); assert.match(talkCheck(F.captions.filter((_, i) => i !== 2), 10, false, 'ko', false, true) || '적어요', /암전|적어요/);
      const out = buildAss(F, plan0, t), g = tikiRows(talkDark(F, plan0).rows).map(tikiGeo); assert.deepEqual([g[0].T[0].x, g[0].T[0].y], [g[1].T[0].x, g[1].T[0].y], '둘째 줄이 쌓여도 첫 줄은 그대로'); assert.ok(g[1].T[1].x > g[1].T[0].x && g[1].T[1].y > g[1].T[0].y, '계단'); assert.ok(g[2].dark && !g[3].dark);
      for (const o of g.flatMap(q => q.T)) assert.ok(out.includes(`\\pos(${o.x},${o.y})`) && o.x - 0 > 60 && o.x < 1020); assert.match(out, /\\i1\\c&H0*00E6FF&\}근데 나/); assert.ok(!/\\i1/.test(ass), '수다 리액션 글자는 안 기울어요'); }
    // 대사 고치기: 자리·암전·색은 그대로, 쌓이는 줄은 뒤 자막까지, 비우면 빼기, 그새 바뀐 자막은 안 건드림
    const K = [[0, 1, '[CT] (가) 하나', ''], [1, 2, '[CT] (가) 하나\n[[!둘]]', ''], ...C];
    let R = applyCaps(K, [{ i: 0, was: K[0][2], aside: '나(ㅋ)', text: '한나{}' }, { i: 3, was: K[3][2], aside: '진심', text: '제가 더 귀여워요' }]);
    assert.deepEqual(R.caps.map(c => c[2]), ['[CT] (나ㅋ) 한나', '[CT] (나ㅋ) 한나\n[[!둘]]', '[CB] 레슬링으로 오면?', '[CB] ■ (진심) [[!제가 더 귀여워요]]']); assert.equal(R.n, 3);
    assert.ok(talkParse(R.caps[3][2]).dark); assert.equal(K[0][2], '[CT] (가) 하나', '원본은 안 바꿔요');
    R = applyCaps(K, [{ i: 2, was: K[2][2], aside: '', text: '' }, { i: 0, was: '옛 글', aside: '', text: '엉뚱' }]); assert.deepEqual(R.caps.map(c => c[2]), [K[0][2], K[1][2], K[3][2]]); }
  assert.ok(L.some(l => l.includes('MAT STORY') && l.includes('퇴근 후 수다')), '아래 MAT STORY · 퇴근 후 수다 줄');
  assert.ok(L.some(l => l.includes('\\pos(540,180)') && l.includes('첫 줄')) && L.some(l => l.includes('\\pos(540,268)') && l.includes('둘째 줄ㅋㅋ')), '위 제목 2줄 (흰 + 초록)');
  const big = tl.filter(l => /\}\{\\c&H0000E6FF&\}(ㅋ+)\{/.test(l)).map(l => l.match(/\}\{\\c&H0000E6FF&\}(ㅋ+)\{/)[1]);
  assert.deepEqual(big, ['ㅋ', 'ㅋㅋ', 'ㅋㅋㅋ'], '끝은 노란 ㅋ 가 하나씩 셋 (ㅋ 홍수 아님)');
  assert.equal(tl.filter(l => l.includes('(각자 홈그라운드ㅋ)')).length, 3, '웃음 꼬리 괄호 한마디');
  assert.ok(!L.some(l => /ㅋ{4,}/.test(l)), 'ㅋ 4개 이상 줄 없음');
  console.log('확정 모양 잠금 통과');
}

// ---------- 인트로·아웃트로 단계: 수다 리액션은 본편 그대로 (ffmpeg 없이 확인) ----------
const talkE = d => ({ p: r => path.join(d, r), homeRoot: path.join(d, 'home'), s: { channel: 'yt-wrestling', look: 'ref-32BtVOUel_U', refStyle: { look: 'ref-32BtVOUel_U', ...readRefAnalysis('32BtVOUel_U', 'sport').style }, brandReuse: true } });
async function talkBrandCheck(E) {
  const logs = [];
  await aibrand(E, { log: s => logs.push(s) });
  assert.ok(fs.readFileSync(E.p('편집/AI최종.mp4')).equals(fs.readFileSync(E.p('편집/AI완성.mp4'))), 'AI최종 = 본편 그대로');
  for (const f of ['편집/AI인트로.mp4', '편집/AI아웃트로.mp4']) assert.ok(!fs.existsSync(E.p(f)), f + ' 는 안 만들어요');
  assert.equal(JSON.parse(fs.readFileSync(E.p('편집/AI인트로아웃트로.json'), 'utf8')).intro, undefined, '전에 만든 인트로 글은 남지 않아요');
  assert.equal(E.s.brandReuse, false);
  assert.ok(logs.includes('💬 수다 리액션은 인트로·아웃트로 없이 그대로 써요'));
}
{
  const d = fs.mkdtempSync(path.join(process.env.TALK_WORK || os.tmpdir(), 'talk-brand-')), E = talkE(d);
  fs.mkdirSync(E.p('편집'), { recursive: true });
  fs.writeFileSync(E.p('편집/AI완성.mp4'), 'main');
  fs.writeFileSync(E.p('편집/AI인트로아웃트로.json'), JSON.stringify({ intro: { l1: '옛 글' } }));
  await talkBrandCheck(E);
  fs.rmSync(d, { recursive: true, force: true });
  console.log('수다 리액션 인트로·아웃트로 없음 통과');
}

if (!fs.existsSync(SRC)) { console.log('원본 영상이 없어 렌더는 건너뜀:', SRC); process.exit(0); }

// ---------- 실렌더 ----------
const dir = fs.mkdtempSync(path.join(process.env.TALK_WORK || os.tmpdir(), 'talk-card-'));
for (const f of ['편집', '조사', 'home']) fs.mkdirSync(path.join(dir, f), { recursive: true });
const ref = readRefAnalysis('32BtVOUel_U', 'sport'), look = 'ref-32BtVOUel_U';
const E = { p: r => path.join(dir, r), homeRoot: path.join(dir, 'home'), s: { channel: 'yt-wrestling', look, refStyle: { look, ...ref.style } } };
const st = styleOf(E);
assert.equal(st.lay, 'card', '내장 레퍼런스 → 카드 틀'); assert.equal(st.skin, 'talk');
const file = path.resolve(SRC);
fs.writeFileSync(E.p('소스.json'), JSON.stringify([{ local: true, url: file, title: '수다 시험', channel: '' }]));
const plan0 = { speakers: 2, burned: [[0.79, 0.99]], tail: { a: 721.60, b: 723.20 },
  cuts: SEGS.map(([a, d, x0], i) => ({ a, b: +(a + d).toFixed(2), speed: 1, role: !i ? 'intro' : i === SEGS.length - 1 ? 'outro' : 'main', panX: +(x0 / (1920 - 1080 * 1012 / 1264)).toFixed(4) })) };
fs.writeFileSync(E.p('편집/AI컷.json'), JSON.stringify(plan0));
const ctx = { log: s => console.log('  ' + s) };
// render 가 틀 컷(AI1차컷_card2.mp4)을 스스로 그리는지 보려고, 컷 시각(out)·길이를 먼저 일반 1차 컷으로 만들어요
await renderCut(E, ctx, { file });
const plan = JSON.parse(fs.readFileSync(E.p('편집/AI컷.json'), 'utf8'));
const at = ([g, t]) => +(plan.cuts[g].out[0] + Math.max(0, t - SEGS[g][0])).toFixed(2);
const captions = BEATS.map((b, i) => [at(b), BEATS[i + 1] ? at(BEATS[i + 1]) : plan.duration, capText(b)]);
captions[0][0] = 0.2;
assert.equal(talkCheck(captions, plan.duration), '');
const fin = { frame: { l1: '코치가 극찬한 레슬링 국대가', l2: '크로스핏 끝나고 한 말ㅋㅋ' }, fx: [], captions };
await render(E, ctx, st, plan, fin, '편집/AI완성.mp4');
assert.ok(fs.existsSync(E.p('편집/AI1차컷_card2.mp4')), '카드 틀 컷');
const got = await probe(E.p('편집/AI완성.mp4'), ctx);
assert.ok(Math.abs(got.duration - (plan.duration + TALK_TAIL)) < 0.15, `길이 ${got.duration} ≠ ${plan.duration} + ${TALK_TAIL}`);
assert.ok(got.hasAudio);
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.copyFileSync(E.p('편집/AI완성.mp4'), OUT);
console.log(`렌더 통과: 본편 ${plan.duration}초 + 꼬리 ${TALK_TAIL}초 → ${OUT}`);
console.log('컷 out:', JSON.stringify(plan.cuts.map(c => c.out)));
await talkBrandCheck(E);
// 다른 스타일은 전처럼 인트로·아웃트로를 붙여요 (글을 다 적어 두면 Claude 없이 그려요)
fs.writeFileSync(E.p('편집/AI완성.json'), JSON.stringify(fin));
E.s = { channel: 'yt-wrestling', brandText: { intro: { l1: '첫 줄', l2: '둘째 줄' }, outro: { l1: '끝 줄', l2: '한 줄 더', cta: '구독' } } };
assert.notEqual(styleOf(E).skin, 'talk');
await aibrand(E, ctx);
for (const f of ['편집/AI인트로.mp4', '편집/AI아웃트로.mp4']) assert.ok(fs.existsSync(E.p(f)), f + ' 를 만들어요');
assert.ok((await probe(E.p('편집/AI최종.mp4'), ctx)).duration > got.duration + 1, '아웃트로만큼 길어져요');
console.log('다른 스타일 인트로·아웃트로 통과');
if (!process.env.TALK_KEEP) fs.rmSync(dir, { recursive: true, force: true });
else console.log('작업 폴더:', dir);
