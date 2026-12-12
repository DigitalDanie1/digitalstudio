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
if(a[0]==='app-server'){
 let b='';process.stdin.on('data',d=>{b+=d;let i;while((i=b.indexOf('\\n'))>=0){const j=JSON.parse(b.slice(0,i));b=b.slice(i+1);if(j.id===1)console.log(JSON.stringify({id:1,result:{}}));if(j.id===2)console.log(JSON.stringify({id:2,result:{rateLimits:{primary:{usedPercent:29,windowDurationMins:300,resetsAt:1900000000}}}}));}});
}else if(p.includes('LIMIT_TEST')){console.log(JSON.stringify({type:'result',is_error:true,result:'hit your limit · resets 11:20pm (Asia/Singapore)'}));}
else if(p.includes('AUTH_TEST')){console.error('Failed to authenticate');process.exit(1);}
else if(a[0]==='exec'){console.log(JSON.stringify({type:'item.completed',item:{type:'command_execution',text:'not the answer'}}));console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:'{"answer":"codex"}'}}));}
else if(a.includes('--verbose')){console.log(JSON.stringify({type:'result',result:'{"answer":"claude"}'}));}
else console.log(JSON.stringify({response:'{"answer":"gemini"}',stats:{models:{}}}));
`, { mode: 0o755 });
for (const k of ['FIELDNOTE_CLAUDE', 'FIELDNOTE_CODEX_BIN', 'FIELDNOTE_GEMINI_BIN']) process.env[k] = fake;
const { askEngine, selectEngine, engineOf, engineStatus, quotaWindow, codexWindows, geminiWindows, claudeWindows, readCodexQuota, engineAnswer } = await import('../runner/engines.mjs');
try {
  assert.throws(() => selectEngine('unknown'));
  process.env.ANTHROPIC_API_KEY = process.env.OPENAI_API_KEY = process.env.GEMINI_API_KEY = 'TEST_KEY_MUST_NOT_REACH_CLI';
  for (const id of ['claude', 'codex', 'gemini']) {
    selectEngine(id); assert.equal(engineOf(), id);
    assert.equal(JSON.parse((await askEngine('answer with JSON', {}, { cwd: tmp })).out).answer, id);
  }
  selectEngine('claude');
  await assert.rejects(askEngine('LIMIT_TEST', {}, { cwd: tmp }), /Claude 使用|Claude 사용 한도/);
  assert.equal((await engineStatus()).engines.find(e => e.id === 'claude').status, 'limited');
  assert.equal(engineOf(), 'claude', 'a limit never switches accounts automatically');
  selectEngine('codex');
  assert.equal(JSON.parse((await askEngine('resume same request', {}, { cwd: tmp })).out).answer, 'codex');
  await assert.rejects(askEngine('AUTH_TEST', {}, { cwd: tmp }), /로그인/);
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

const { memoCaptionPrompt, checkMemoCaptions } = await import('../runner/ai.mjs');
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
