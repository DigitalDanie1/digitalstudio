import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fieldnote-engines-'));
process.env.FIELDNOTE_ENGINE_STATE = path.join(tmp, 'state.json');
const fake = path.join(tmp, 'fake.mjs');
fs.writeFileSync(fake, `#!/usr/bin/env node
import fs from 'node:fs';
const a=process.argv.slice(2), p=a.join(' ');
if (process.env.ANTHROPIC_API_KEY || process.env.OPENAI_API_KEY || process.env.GEMINI_API_KEY) { console.error('paid key leaked'); process.exit(1); }
if(a[0]==='auth'&&a[1]==='status'){console.log(JSON.stringify({loggedIn:process.env.FAKE_CLAUDE_LOGGED_IN!=='0',authMethod:'claude.ai'}));}
else if(a[0]==='app-server'){
 let b='';process.stdin.on('data',d=>{b+=d;let i;while((i=b.indexOf('\\n'))>=0){const j=JSON.parse(b.slice(0,i));b=b.slice(i+1);if(j.id===1)console.log(JSON.stringify({id:1,result:{}}));if(j.id===2)console.log(JSON.stringify({id:2,result:{rateLimits:{primary:{usedPercent:29,windowDurationMins:300,resetsAt:1900000000}}}}));}});
}else if(p.includes('LIMIT_TEST')){console.log(JSON.stringify({type:'result',is_error:true,result:'hit your limit · resets 11:20pm (Asia/Singapore)'}));}
else if(p.includes('LIMIT_REAL:')){console.log(JSON.stringify({type:'result',is_error:true,result:"You've hit your "+p.split('LIMIT_REAL:')[1].split(':')[0]+" limit · resets 8:10pm (Asia/Singapore)"}));process.exit(1);}
else if(p.includes('NUMBERS_TEST')){console.log(JSON.stringify({type:'rate_limit_event',rate_limit_info:{status:'allowed',resetsAt:1797140100,overageResetsAt:1797429000}}));console.error('boom');process.exit(1);}
else if(p.includes('AUTH_TEST')){console.error('Failed to authenticate');process.exit(1);}
else if(a[0]==='exec'){console.log(JSON.stringify({type:'item.completed',item:{type:'command_execution',text:'not the answer'}}));console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:'{"answer":"codex"}'}}));}
else if(a.includes('--verbose')){console.log(JSON.stringify({type:'result',result:'{"answer":"claude"}'}));}
else console.log(JSON.stringify({response:'{"answer":"gemini"}',stats:{models:{}}}));
`, { mode: 0o755 });
for (const k of ['FIELDNOTE_CLAUDE', 'FIELDNOTE_CODEX_BIN', 'FIELDNOTE_GEMINI_BIN']) process.env[k] = fake;
const { askEngine, selectEngine, engineOf, engineStatus, quotaWindow, codexWindows, geminiWindows, claudeWindows, readCodexQuota, engineAnswer, claudeLoggedIn, claudeQuotaPatch, errorText, setFallback, fallbackOn, limitedNow } = await import('../runner/engines.mjs');
try {
  assert.equal(fallbackOn(), true, '처음에는 켜져 있어요'); setFallback(false);   // 아래는 끈 상태 (예전처럼 고른 AI 만)
  assert.throws(() => selectEngine('unknown'));
  process.env.ANTHROPIC_API_KEY = process.env.OPENAI_API_KEY = process.env.GEMINI_API_KEY = 'TEST_KEY_MUST_NOT_REACH_CLI';
  for (const id of ['claude', 'codex', 'gemini']) {
    selectEngine(id); assert.equal(engineOf(), id);
    assert.equal(JSON.parse((await askEngine('answer with JSON', {}, { cwd: tmp })).out).answer, id);
  }
  // 작업마다 시작할 때 엔진을 붙여 둬요: 도중에 다른 엔진을 골라도 돌던 작업(ctx.aiEngine)은 그 엔진으로
  selectEngine('codex'); const pinned = { aiEngine: engineOf() }; selectEngine('gemini');
  assert.equal(JSON.parse((await askEngine('answer with JSON', pinned, { cwd: tmp })).out).answer, 'codex');
  assert.equal(JSON.parse((await askEngine('answer with JSON', {}, { cwd: tmp })).out).answer, 'gemini', '새 작업은 새 엔진');
  selectEngine('claude');
  // Claude Code 실제 문구: "hit your 5-hour limit" 처럼 가운데 말이 끼고 종료 코드 1 (12/22: 11개가 '종료 코드 1' 로만 보였어요)
  for (const w of ['5-hour', 'session', 'weekly', 'Opus weekly'])
    await assert.rejects(askEngine(`LIMIT_REAL:${w}:`, {}, { cwd: tmp }), e => /Claude 사용 한도/.test(e.message) && /resets 8:10pm/.test(e.message), w);
  await assert.rejects(askEngine('LIMIT_TEST', {}, { cwd: tmp }), /Claude 使用|Claude 사용 한도/);
  assert.equal((await engineStatus()).engines.find(e => e.id === 'claude').status, 'limited');
  assert.equal(engineOf(), 'claude', 'a limit never switches accounts automatically');
  selectEngine('codex');
  assert.equal(JSON.parse((await askEngine('resume same request', {}, { cwd: tmp })).out).answer, 'codex');
  await assert.rejects(askEngine('AUTH_TEST', {}, { cwd: tmp }), /로그인/);
  // Claude 로그인 판정: claude auth status 가 진짜 기준. 사용량 조회 실패(401·429)는 '로그인 필요'가 아니에요
  assert.equal(await claudeLoggedIn(fake), true);
  process.env.FAKE_CLAUDE_LOGGED_IN = '0'; assert.equal(await claudeLoggedIn(fake), false); delete process.env.FAKE_CLAUDE_LOGGED_IN;
  assert.equal(await claudeLoggedIn(path.join(tmp, 'nope')), null);
  const e429 = Object.assign(new Error('사용량 조회가 잠깐 막혔어요 (HTTP 429)'), { http: 429 }), now = 1e12;
  const p429 = claudeQuotaPatch(true, { error: e429 }, { status: 'login', windows: [] }, now);
  assert.equal(p429.status, 'ready', '로그인돼 있으면 예전 login 표시를 풀어요'); assert.match(p429.quotaError, /429/); assert.equal(p429.quotaBackoffUntil, now + 600000);
  const cached = { ...p429, windows: [quotaWindow('5시간', 48, null)], checkedAt: now - 60000 };
  const duringBackoff = claudeQuotaPatch(true, null, cached, now + 1000);
  assert.equal(duringBackoff.quotaError, p429.quotaError);
  assert.equal(Object.hasOwn(duringBackoff, 'checkedAt'), false);
  const empty = claudeQuotaPatch(true, { windows: [] }, cached, now);
  assert.match(empty.quotaError, /수치를 받지 못했어요/);
  assert.equal(Object.hasOwn(empty, 'windows'), false);
  assert.equal(claudeQuotaPatch(true, { error: Object.assign(new Error('x'), { http: 401 }) }, { status: 'ready' }, now).status, 'ready');
  assert.equal(claudeQuotaPatch(false, { error: e429 }, { status: 'ready' }, now).status, 'login');
  assert.equal(claudeQuotaPatch(null, null, { status: 'login' }, now).status, 'unverified');
  assert.equal(claudeQuotaPatch(true, { windows: [quotaWindow('5시간', 100, now / 1000 + 3600)] }, {}, now).status, 'limited');
  assert.equal(claudeQuotaPatch(true, { windows: [quotaWindow('5시간', 40, null)] }, { status: 'limited' }, now).status, 'ready');
  // 시각 숫자(resetsAt:1797140100 = '401' 이 들어감)를 로그인·한도 오류로 오해하지 않아요
  assert.equal(errorText('{"type":"rate_limit_event","rate_limit_info":{"resetsAt":1797140100}}\n{"type":"result","is_error":true,"result":"HTTP 429 Too Many Requests"}', 'plain'), 'HTTP 429 Too Many Requests\nplain');
  selectEngine('claude'); fs.rmSync(process.env.FIELDNOTE_ENGINE_STATE, { force: true }); selectEngine('claude');
  await assert.rejects(askEngine('NUMBERS_TEST', {}, { cwd: tmp }), e => /Claude 실행 실패/.test(e.message) && !/로그인|한도/.test(e.message));
  assert.notEqual((await engineStatus()).engines.find(e => e.id === 'claude').status, 'login');
  await assert.rejects(askEngine('AUTH_TEST', {}, { cwd: tmp }), /인증 오류가 났어요 \(로그인은 돼 있어요\)/);
  assert.notEqual((await engineStatus()).engines.find(e => e.id === 'claude').status, 'login', 'auth status 가 로그인이라고 하면 login 으로 막지 않아요');
  process.env.FAKE_CLAUDE_LOGGED_IN = '0'; await assert.rejects(askEngine('AUTH_TEST', {}, { cwd: tmp }), /로그인이 필요해요/); delete process.env.FAKE_CLAUDE_LOGGED_IN;
  assert.equal((await engineStatus()).engines.find(e => e.id === 'claude').status, 'login');
  selectEngine('codex');
  assert.equal(quotaWindow('null', null, null), null, 'unknown is not zero');
  assert.equal(quotaWindow('1%', 1, null).remainingPercent, 99, 'low percentages are percentages');
  assert.equal(quotaWindow('bad', NaN, null), null);
  delete process.env.ANTHROPIC_API_KEY; delete process.env.OPENAI_API_KEY; delete process.env.GEMINI_API_KEY;
  assert.equal(codexWindows(await readCodexQuota(fake))[0].remainingPercent, 71);
  assert.equal(codexWindows({ rateLimitsByLimitId: { codex: { primary: { usedPercent: 8, resetsAt: 1900000000 } } } })[0].resetsAt, 1900000000000);
  const [ag] = geminiWindows({command:{data:{groups:[
    {name:'Claude and GPT models', buckets:[{remaining_fraction:0}]},
    {name:'Gemini Models', buckets:[{window:'5h',remaining_fraction:0.7,reset_time:'2030-01-01T00:00:00Z'}]}
  ]}}});
  assert.equal(ag.remainingPercent,70);
  assert.equal(ag.resetsAt, Date.UTC(2030,0,1));
  assert.throws(() => geminiWindows({}), /Gemini/);
  assert.throws(() => engineAnswer('gemini','{"status":"ERROR","response":"quota exceeded"}'), /quota/);

  assert.equal(claudeWindows({ five_hour: { utilization: 1, resets_at: '2030-01-01T00:00:00Z' }, seven_day: null })[0].remainingPercent, 99);
  assert.equal(claudeWindows({ limits: [{ kind: 'weekly_scoped', percent: 80, scope: { model: { display_name: 'Sonnet' } }, resets_at: null }] })[0].remainingPercent, 20);
  assert.throws(() => engineAnswer('gemini', '{"error":{"message":"quota exceeded"}}'), /quota/);
  assert.throws(() => engineAnswer('claude', '{"type":"result","is_error":true,"result":"hit your limit"}'), /limit/);
  assert.equal(engineAnswer('codex', '{"type":"item.completed","item":{"type":"command_execution","text":"secret"}}'), '');
  console.log('AI engines: three transports, zero-exit quota errors, manual switching, auth failures, quota normalization, Codex RPC passed.');
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }

const { memoCaptionPrompt, checkMemoCaptions, fitTarget, brandAtOf, subCleanClean, subCleanActive, subCleanFilter, detectBurnedOnFrames, analyzeBoxesOnFrames } = await import('../runner/ai.mjs');
// 원본 박힌 자막 없애기: 정규화·영역 클램프·검은 여백 자막 자동 감지·필터 생성
assert.equal(subCleanClean(null), null);
assert.equal(subCleanClean({ mode: 'auto', boxes: [] }), null);
assert.deepEqual(subCleanClean({ mode: 'auto', off: true, boxes: [] }), { mode: 'auto', off: true, boxes: [] });
const sc1 = subCleanClean({ mode: 'crop', boxes: [{ x: 1, y: 1301, w: 1080, h: 141 }] });
assert.equal(sc1.mode, 'crop'); assert.equal(sc1.boxes[0].x, 0); assert.equal(sc1.boxes[0].w, 1080);
assert.equal(subCleanActive({ mode: 'auto', boxes: [{ x: 0, y: 1500, w: 1080, h: 100 }] }, { vy: 470, vh: 970 }), null, '영상 칸 밖 박스는 무시');
const scAct = subCleanActive({ mode: 'auto', boxes: [{ x: 0, y: 1320, w: 1080, h: 180 }] }, { vy: 470, vh: 970 });
assert.equal(scAct.boxes[0].y, 1320); assert.equal(scAct.boxes[0].h, 120, '영상 칸 아래 끝(1440)에 맞춰 클램프');
// 합성 프레임(270x242): 위 82% 밝은 컬러 영상 + 아래 18% 검은 레터박스 바 + 흰 영어 자막 획
{
  const SW = 270, SH = 242, lay = { vy: 470, vh: 970 }, mkFrame = (bar, textShift) => {
    const b = Buffer.alloc(SW * SH * 3);
    const cut = bar ? Math.floor(SH * 0.82) : SH;
    for (let r = 0; r < SH; r++) for (let c = 0; c < SW; c++) {
      const i = (r * SW + c) * 3;
      if (r < cut) { b[i] = 50; b[i + 1] = 110; b[i + 2] = 170; }
    }
    if (textShift >= 0) {
      const r0 = bar ? cut + 6 : Math.floor(SH * 0.78);
      for (let r = r0; r < r0 + 18; r += 2) for (let c = 25 + textShift; c < SW - 25; c += 6) {
        const i = (r * SW + c) * 3; b[i] = 245; b[i + 1] = 245; b[i + 2] = 245;
        b[i + 3] = 245; b[i + 4] = 245; b[i + 5] = 245;
      }
    }
    return b;
  };
  assert.equal(detectBurnedOnFrames([mkFrame(false, -1), mkFrame(false, -1)], SW, SH, lay).boxes.length, 0, '깨끗한 영상은 오탐 없음');
  assert.equal(detectBurnedOnFrames([mkFrame(true, -1), mkFrame(true, -1)], SW, SH, lay).boxes.length, 0, '글자 없는 검은 띠도 오탐 없음');
  const detBar = detectBurnedOnFrames([mkFrame(true, 0), mkFrame(true, 3), mkFrame(true, 1)], SW, SH, lay, { strict: true });
  assert.equal(detBar.boxes.length, 1); assert.equal(detBar.boxes[0].kind, 'bar'); assert.equal(detBar.boxes[0].color, '0x000000');
  assert.ok(detBar.boxes[0].y >= 470 + Math.floor(970 * 0.81), '밝은 영상 경계 아래로 스냅: ' + detBar.boxes[0].y);
  // 사용자가 밝은 영상 가장자리까지 살짝 높게 잡았을 때도 검은 띠 안쪽으로 스냅
  const snapped = analyzeBoxesOnFrames([mkFrame(true, 0), mkFrame(true, 3)], SW, SH, [{ x: 0, y: 1220, w: 1080, h: 220, kind: 'auto' }], lay);
  assert.equal(snapped[0].kind, 'bar'); assert.ok(snapped[0].y >= 470 + Math.floor(970 * 0.81), '스냅된 y: ' + snapped[0].y);
  // 영상 장면 위 자막: strict 는 보수적으로 0, 일반 자동 찾기는 scene 감지
  const sceneFs = [mkFrame(false, 0), mkFrame(false, 4), mkFrame(false, 8), mkFrame(false, 2)];
  assert.equal(detectBurnedOnFrames(sceneFs, SW, SH, lay, { strict: true }).boxes.length, 0);
  const detScene = detectBurnedOnFrames(sceneFs, SW, SH, lay, { strict: false });
  assert.equal(detScene.boxes.length, 1); assert.equal(detScene.boxes[0].kind, 'scene');
  // 필터 생성 확인 (bar → drawbox, scene 안쪽 → delogo, scene 풀폭 → maskedmerge, crop → crop+scale)
  assert.match(subCleanFilter('[0:v]', 'sc', 1080, 1920, detBar.boxes, 'auto', lay).chains.join(';'), /drawbox=/);
  assert.match(subCleanFilter('[0:v]', 'sc', 1080, 1920, [{ x: 200, y: 1150, w: 600, h: 120, kind: 'scene' }], 'blend', lay).chains.join(';'), /delogo=/);
  assert.match(subCleanFilter('[0:v]', 'sc', 1080, 1920, [{ x: 0, y: 1200, w: 1080, h: 140, kind: 'scene' }], 'blend', lay).chains.join(';'), /maskedmerge/);
  assert.match(subCleanFilter('[0:v]', 'sc', 1080, 1920, detBar.boxes, 'crop', lay).chains.join(';'), /crop=1080:.*scale=1080:970/);
}
console.log('SubClean detection, dark-bar snapping, and filter builders passed.');
// 인트로·아웃트로 장면 고르기: 안 고르면 기본(인트로 0 · 아웃트로 null=맨 끝), 고르면 영상 안에 들어가게
assert.equal(brandAtOf(null, 34.2, 2.2, 0), 0);
assert.equal(brandAtOf(undefined, 34.2, 0.2), null);
assert.equal(brandAtOf(8, 34.2, 2.2, 0), 8);
assert.equal(brandAtOf(40, 34.2, 2.2, 0), 32, '끝을 넘으면 2.2초가 들어가는 자리까지');
assert.equal(brandAtOf(-3, 34.2, 0.2), 0);
// 1차 컷 목표 길이: 슬로우를 끄면 쓸 수 있는 장면보다 길게 요구하지 않아요 (원본 35.4초 · 목표 45초 → 31~39초)
assert.deepEqual(fitTarget(45, 5, 35.39, 'off'), { T: 35, tol: 4 });
assert.deepEqual(fitTarget(45, 5, 35.39, 'auto'), { T: 45, tol: 5 }, '슬로우를 쓰면 늘릴 수 있어서 그대로');
assert.deepEqual(fitTarget(30, 5, 60, 'off'), { T: 30, tol: 5 }, '장면이 넉넉하면 그대로');
assert.deepEqual(fitTarget(0, 0, 20, 'off'), { T: 0, tol: 0 });
console.log('First-cut target fits the available footage when slow is off.');
const memo = '알비나 드라지의 국가대표 경력과 코치 활동을 소개해 줘.';
const prompt = memoCaptionPrompt(memo, {duration:5,cuts:[{out:[0,5]}]}, 'both', '구어체', [{s:1,e:3}]);
assert.ok(prompt.includes(memo) && prompt.includes('같은 뜻의 영어') && prompt.includes('[1,3]'));
assert.ok(!prompt.includes('중간 떡밥'));
const rows = [[0,2,'국가대표 [[알비나]]','Albina'],[2,5,'코치로도 활동해','Also a coach']];
const citations = [[1,'알비나 드라지','알비나'],[2,'코치 활동','코치']];
assert.equal(checkMemoCaptions(memo,rows,citations,5),'');
assert.ok(checkMemoCaptions(memo,rows,[],5));
assert.ok(checkMemoCaptions(memo,rows,[[1,'넘기기','알비나']],5));
assert.ok(checkMemoCaptions(memo,rows,[[1,'국가대표','기술']],5));
assert.ok(checkMemoCaptions(memo,[[0,3,'알비나'],rows[1]],citations,5));
console.log('Memo caption prompt, source excerpts and timing passed.');

// 1차 컷 장면 편집기 (api 110): 컷 고치기 검사 · 화면 잡기 기본값
{
  const { cutEdits, cutFrameOf } = await import('../runner/ai.mjs');
  assert.deepEqual(cutFrameOf({}), { zoom: 1, panX: 0.5, panY: 0.5 });
  assert.deepEqual(cutFrameOf({ zoom: 9, panX: -1, panY: 2 }), { zoom: 4, panX: 0, panY: 1 });
  const plan = { cuts: [{ a: 1, b: 3, role: 'intro', speed: 1 }, { a: 5, b: 8, role: 'main', speed: 0.5 }] };
  const same = cutEdits(plan, [{ a: 1, b: 3, zoom: 2, panX: 0.2, panY: 0.7 }, { a: 5, b: 8 }]);
  assert.equal(same.timing, false, 'framing only → timing unchanged');
  assert.deepEqual([same.cuts[0].zoom, same.cuts[0].panX, same.cuts[0].panY, same.cuts[0].role], [2, 0.2, 0.7, 'intro']);
  assert.equal(same.cuts[1].speed, 0.5, 'speed and other fields are kept');
  assert.equal(cutEdits(plan, [{ a: 1, b: 2.5 }, { a: 5, b: 8 }]).timing, true);
  const dropped = cutEdits(plan, [{ del: true }, { a: 5, b: 8 }]); assert.equal(dropped.cuts.length, 1); assert.equal(dropped.timing, true);
  assert.throws(() => cutEdits(plan, [{ a: 1, b: 3 }]), /컷 수/);
  assert.throws(() => cutEdits(plan, [{ a: 1, b: 1.1 }, { a: 5, b: 8 }]), /짧아요/);
  assert.throws(() => cutEdits(plan, [{ del: true }, { del: true }]), /하나 이상/);
  console.log('Cut editor edits and framing defaults passed.');
}

// 레퍼런스 반영 (api 112): 자막 줄 모양·자리 + 글꼴 · 제목 띠 틀 · 효과음 검사
{
  const { buildAss, CAP_LOOKS, sfxClean, SFX_BUILTIN, BAND_TY, AI_STYLES } = await import('../runner/ai.mjs');
  const plan = { duration: 10, cuts: [{ a: 0, b: 10, speed: 1, out: [0, 10] }] };
  const fin = { frame: { l1: '표면장력이 뭔지', l2: '몸으로 보여줌' }, capFont: 'dohyeon', captions: [[0, 2, '보통 자막', ''], [2, 4, '???', '', { look: 'react', pos: 'mid' }], [4, 6, '반전 [[등장]]', '', { look: 'twist', pos: '' }]] };
  const st = { ...AI_STYLES['yt-mat-c'], band: true };
  const ass = buildAss(fin, plan, st, { w: 720, h: 1280, cb: 0 });
  for (const k of Object.values(CAP_LOOKS)) assert.match(ass, new RegExp(`^Style: ${k.style},BM Dohyeon,`, 'm'), 'look styles use the chosen font');
  assert.match(ass, /^Style: Cap,BM Dohyeon,/m, 'plain captions use the chosen font');
  assert.match(ass, /LkReact,,0,0,0,,\{\\an5\\pos\(540,\d+\)[^}]*\}\?\?\?/, 'reaction line is centred and keeps its size');
  assert.match(ass, /LkTwist,.*반전 \{\\c&H00FFFFFF&\}등장/, 'twist line keeps the accent');
  assert.equal((ass.match(/보통 자막/g) || []).length, 1, 'plain caption drawn once');
  assert.ok(ass.includes(`\\pos(540,${BAND_TY[0]})`) && ass.includes(`\\pos(540,${BAND_TY[1]})`), 'band titles sit in the band');
  const noBand = buildAss({ ...fin, capFont: '' }, plan, { ...AI_STYLES['yt-mat-c'] }, { w: 720, h: 1280, cb: 0 });
  assert.ok(noBand.includes('\\pos(540,262)'), 'middle-box layout keeps its title spot');
  assert.doesNotMatch(noBand, /^Style: Cap,BM Dohyeon/m);
  const sx = sfxClean([{ n: 'pang', t: 3.04, v: 9 }, { n: 'nope', t: 1 }, { n: '../../etc/passwd', t: 1 }, { n: 'ding', t: 99 }], 10, '/nonexistent');
  assert.deepEqual(sx, [{ n: 'pang', t: 3, v: 2 }, { n: 'ding', t: 9.9, v: 1 }]);
  assert.ok(Object.keys(SFX_BUILTIN).length >= 10);
  console.log('Caption looks, title band and sound effects passed.');
}

// 자막 편집기 시각(동그라미 멈춤 들어간 영상) ↔ 그리기 시각(멈춤 전) (api 115)
{
  const { toPreT, toPostT } = await import('../runner/ai.mjs');
  const h = [{ t: 5, h: 1.5 }, { t: 10, h: 1.5 }];
  assert.equal(toPreT(3, h), 3); assert.equal(toPreT(8, h), 6.5); assert.equal(toPreT(14, h), 11);
  assert.equal(toPreT(5.5, h, false), 5); assert.ok(Math.abs(toPreT(5.5, h, true) - 4.95) < 1e-9, 'start inside a freeze shows on the frozen frame');
  for (const t of [1, 6.5, 9, 12]) assert.ok(Math.abs(toPreT(toPostT(t, h), h) - t) < 1e-9, 'round trip ' + t);
  console.log('Caption times across ring freezes passed.');
}

// AI 는 엔진마다 한 줄: 같은 엔진은 하나씩, Claude·Codex 는 동시에, 기다리는 중 멈추기 (api 156)
{
  const { askEngine, aiQueueState } = await import('../runner/engines.mjs');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'fieldnote-lanes-')), slow = path.join(d, 'slow.mjs');
  fs.writeFileSync(slow, `#!/usr/bin/env node
import fs from 'node:fs';
const eng = process.argv[2] === 'exec' ? 'codex' : 'claude', lock = ${JSON.stringify(d)} + '/lock-' + eng;
try { fs.mkdirSync(lock); } catch { fs.appendFileSync(${JSON.stringify(d)} + '/overlap', eng + '\\n'); }
const t0 = Date.now();
setTimeout(() => { fs.appendFileSync(${JSON.stringify(d)} + '/spans', JSON.stringify([eng, t0, Date.now()]) + '\\n'); fs.rmSync(lock, { recursive: true, force: true });
  console.log(JSON.stringify(eng === 'codex' ? { type: 'item.completed', item: { type: 'agent_message', text: '{"ok":1}' } } : { type: 'result', result: '{"ok":1}' })); }, 400);
`, { mode: 0o755 });
  const keep = [process.env.FIELDNOTE_CLAUDE, process.env.FIELDNOTE_CODEX_BIN];
  process.env.FIELDNOTE_CLAUDE = process.env.FIELDNOTE_CODEX_BIN = slow;
  const logs = [], ctx = (eng, stop = () => false) => ({ log: l => logs.push(l), aborted: stop, setChild() {}, aiEngine: eng });
  try {
    await Promise.all(['claude', 'claude', 'codex', 'codex'].map(e => askEngine('x', ctx(e), { cwd: d, noTools: true })));
    // 걸린 시간 대신 실제로 겹쳐 돌았는지 봐요 (맥이 바빠도 안 틀리게)
    const spans = fs.readFileSync(path.join(d, 'spans'), 'utf8').trim().split('\n').map(JSON.parse), of = e => spans.filter(s => s[0] === e);
    assert.ok(!fs.existsSync(path.join(d, 'overlap')), 'same engine never runs twice at once');
    assert.ok(of('claude').some(a => of('codex').some(b => a[1] < b[2] && b[1] < a[2])), 'Claude and Codex lanes run together ' + JSON.stringify(spans));
    assert.ok(logs.some(l => /Claude 를 쓰는 중이라 차례를 기다려요/.test(l)) && logs.some(l => /Codex 차례가 왔어요/.test(l)));
    let stop = false; const first = askEngine('x', ctx('claude'), { cwd: d, noTools: true });
    const waiting = askEngine('x', ctx('claude', () => stop), { cwd: d, noTools: true });
    setTimeout(() => { stop = true; }, 50);
    await assert.rejects(waiting, e => e.constructor.name === 'StopError'); await first;
    assert.deepEqual(aiQueueState().claude, { busy: false, waiting: 0 });
  } finally { [process.env.FIELDNOTE_CLAUDE, process.env.FIELDNOTE_CODEX_BIN] = keep; }
  console.log('AI engine lanes passed.');
}

// 막히면 다른 AI 로 (api 186): 한도·로그인·기다리던 일·다 막힘·한도가 풀림
{
  const { askEngine, selectEngine, setFallback, limitedNow, aiQueuePos, engineName, moveAi } = await import('../runner/engines.mjs');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'fieldnote-fall-')), f = path.join(d, 'f.mjs'), S = path.join(d, 's.json');
  // FALL 폴더의 <엔진>.limit·<엔진>.login 파일이 있으면 그 오류를 내요
  fs.writeFileSync(f, `#!/usr/bin/env node
import fs from 'node:fs';
const a = process.argv.slice(2), D = ${JSON.stringify(d)}, eng = a[0] === 'exec' ? 'codex' : a.includes('--verbose') ? 'claude' : 'gemini', has = k => fs.existsSync(D + '/' + eng + '.' + k);
if (a[0] === 'auth') { console.log('{"loggedIn":false}'); process.exit(0); }
fs.appendFileSync(D + '/calls', eng + '\\n');
setTimeout(() => {
  if (has('limit')) { console.error('You have hit your weekly limit · resets 8pm'); process.exit(1); }
  if (has('login')) { console.error('Failed to authenticate'); process.exit(1); }
  if (has('boom')) { console.error('boom'); process.exit(1); }
  const t = JSON.stringify({ by: eng });
  console.log(JSON.stringify(eng === 'codex' ? { type: 'item.completed', item: { type: 'agent_message', text: t } } : eng === 'claude' ? { type: 'result', result: t } : { response: t }));
}, 150);
`, { mode: 0o755 });
  const K = ['FIELDNOTE_CLAUDE', 'FIELDNOTE_CODEX_BIN', 'FIELDNOTE_GEMINI_BIN', 'FIELDNOTE_ENGINE_STATE'], keep = K.map(k => process.env[k]);
  for (const k of K.slice(0, 3)) process.env[k] = f; process.env.FIELDNOTE_ENGINE_STATE = S;
  const on = (...x) => x.forEach(n => fs.writeFileSync(path.join(d, n), '')), reset = () => { for (const n of fs.readdirSync(d)) if (n !== 'f.mjs') fs.rmSync(path.join(d, n)); selectEngine('claude'); };
  const calls = () => fs.readFileSync(path.join(d, 'calls'), 'utf8').trim().split('\n').join(' ');
  const mk = () => { const seen = [], logs = []; return { seen, logs, child: null, log: l => logs.push(l), aborted() { return !!this.stop; }, setChild(c) { this.child = c; }, aiEngine: 'claude', onAi: x => seen.push(`${x.engine}:${x.state}${x.from ? '<' + x.from + ':' + x.why : ''}`) }; };
  const ask = async c => JSON.parse((await askEngine('x', c, { cwd: d, noTools: true })).out).by;
  try {
    reset(); let c = mk(); assert.equal(await ask(c), 'claude', '안 막히면 고른 AI'); assert.deepEqual(c.seen, ['claude:wait', 'claude:run', 'claude:idle']);
    reset(); on('claude.limit'); c = mk(); assert.equal(await ask(c), 'codex'); assert.equal(calls(), 'claude codex'); assert.ok(c.seen.includes('codex:run<claude:한도')); assert.equal(engineName(c), 'Codex');
    assert.ok(c.logs.some(l => /Claude 가 막혀서\(한도\) Codex 로/.test(l)));
    assert.equal(await ask(mk()), 'codex'); assert.equal(calls(), 'claude codex codex', '막힌 걸 알면 다시 안 불러요');
    // 30분이 지나면 고른 AI 로 돌아와요
    fs.rmSync(path.join(d, 'claude.limit')); const s = JSON.parse(fs.readFileSync(S, 'utf8')); s.engines.claude.limitedAt -= 31 * 60e3; fs.writeFileSync(S, JSON.stringify(s)); assert.equal(await ask(mk()), 'claude');
    // 셋이 같은 AI 에 줄 서 있다가 첫 일이 막히면, 기다리던 둘은 막힌 AI 를 부르지 않고 넘어가요
    reset(); on('claude.limit'); const cs = [mk(), mk(), mk()], ps = cs.map(ask); await new Promise(r => setTimeout(r, 40)); assert.deepEqual(cs.map(aiQueuePos), [0, 1, 2]);
    assert.deepEqual(await Promise.all(ps), ['codex', 'codex', 'codex']); assert.equal(calls().split(' ').filter(x => x === 'claude').length, 1);
    reset(); on('claude.login', 'codex.limit'); assert.equal(await ask(mk()), 'gemini', '로그인·한도 둘 다 건너뛰기');
    reset(); on('claude.limit', 'codex.limit', 'gemini.login'); await assert.rejects(ask(mk()), e => /^Claude 사용 한도에 걸렸어요/.test(e.message) && /Codex 한도, Gemini 로그인/.test(e.message), '다 막히면 고른 AI 오류를 앞에');
    reset(); on('claude.boom'); await assert.rejects(ask(mk()), /Claude 실행 실패/); assert.equal(calls(), 'claude', '한도·로그인이 아닌 오류는 안 넘겨요');
    reset(); setFallback(false); on('claude.limit'); await assert.rejects(ask(mk()), /Claude 사용 한도/); assert.equal(calls(), 'claude', '끄면 예전처럼 멈춰요');
    // 카드에서 AI 를 바꾸기: 하던 일은 멈추고 새 AI 로, 기다리던 일은 줄에서 바로 옮겨요. 옮기려고 멈춘 걸 한도·실패로 적지 않아요
    reset(); { const a = mk(), b = mk(), pa = ask(a), pb = ask(b); await new Promise(r => setTimeout(r, 60)); assert.equal(moveAi(b, 'gemini'), 'wait'); assert.equal(moveAi(a, 'codex'), 'run'); a.child.kill('SIGTERM');
      assert.deepEqual(await Promise.all([pa, pb]), ['codex', 'gemini']); assert.equal(JSON.parse(fs.readFileSync(S, 'utf8')).engines?.claude?.status, undefined); assert.equal(await ask(mk()), 'claude', '옮긴 뒤 Claude 줄이 비어 있어요'); }
    // 옮기는 중에 사용자가 멈추면 다시 시작하지 않아요
    reset(); { const a = mk(), pa = ask(a); await new Promise(r => setTimeout(r, 60)); moveAi(a, 'codex'); a.stop = true; a.child.kill('SIGTERM'); await assert.rejects(pa); assert.ok(!/codex/.test(fs.existsSync(path.join(d, 'calls')) ? calls() : '')); }
    const now = 1e12, w = (label, left, at) => ({ windows: [{ label, remainingPercent: left, resetsAt: at }] });
    assert.equal(limitedNow(w('5시간', 0, now + 1), now), true); assert.equal(limitedNow(w('5시간', 0, now - 1), now), false); assert.equal(limitedNow(w('7일 · Opus', 0, now + 1), now), false); assert.equal(limitedNow(w('7일 · 전체', 0, now + 1), now), true);
  } finally { K.forEach((k, i) => { if (keep[i] === undefined) delete process.env[k]; else process.env[k] = keep[i]; }); fs.rmSync(d, { recursive: true, force: true }); }
  console.log('AI engine fallback passed.');
}
