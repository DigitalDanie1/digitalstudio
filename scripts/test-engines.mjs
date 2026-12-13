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
else if(p.includes('NUMBERS_TEST')){console.log(JSON.stringify({type:'rate_limit_event',rate_limit_info:{status:'allowed',resetsAt:1797140100,overageResetsAt:1797429000}}));console.error('boom');process.exit(1);}
else if(p.includes('AUTH_TEST')){console.error('Failed to authenticate');process.exit(1);}
else if(a[0]==='exec'){console.log(JSON.stringify({type:'item.completed',item:{type:'command_execution',text:'not the answer'}}));console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:'{"answer":"codex"}'}}));}
else if(a.includes('--verbose')){console.log(JSON.stringify({type:'result',result:'{"answer":"claude"}'}));}
else console.log(JSON.stringify({response:'{"answer":"gemini"}',stats:{models:{}}}));
`, { mode: 0o755 });
for (const k of ['FIELDNOTE_CLAUDE', 'FIELDNOTE_CODEX_BIN', 'FIELDNOTE_GEMINI_BIN']) process.env[k] = fake;
const { askEngine, selectEngine, engineOf, engineStatus, quotaWindow, codexWindows, geminiWindows, claudeWindows, readCodexQuota, engineAnswer, claudeLoggedIn, claudeQuotaPatch, errorText } = await import('../runner/engines.mjs');
try {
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

const { memoCaptionPrompt, checkMemoCaptions, fitTarget, brandAtOf } = await import('../runner/ai.mjs');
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
