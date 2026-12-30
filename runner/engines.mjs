// Interchangeable local subscription engines. Never switches providers without a user's choice.
import { limitUntil } from './keep.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readGeminiQuota } from './engine-quota.mjs';
import { HOME, exists, run, StepError, StopError } from './util.mjs';

export const ENGINE_NAMES = { claude: 'Claude', codex: 'Codex', gemini: 'Gemini' };
const stateFile = () => process.env.FIELDNOTE_ENGINE_STATE || path.join(HOME, '.fieldnote', 'engines.json');
const read = () => { try { return JSON.parse(fs.readFileSync(stateFile(), 'utf8')); } catch { return {}; } };
function update(fn) { const s = read(); fn(s); fs.mkdirSync(path.dirname(stateFile()), { recursive: true }); fs.writeFileSync(stateFile() + '.tmp', JSON.stringify(s, null, 2), { mode: 0o600 }); fs.renameSync(stateFile() + '.tmp', stateFile()); return s; }
export const engineOf = ctx => ctx?.aiEngine || read().selected || 'claude';
export const engineName = ctx => ENGINE_NAMES[engineOf(ctx)] || 'AI';
export function selectEngine(id) {
  if (!Object.hasOwn(ENGINE_NAMES, id)) throw new StepError('Claude, Codex, Gemini 중에서 골라 주세요.');
  update(s => { s.selected = id; }); return id;
}
// Claude 데스크톱 앱이 받아 둔 Claude Code (버전 폴더가 업데이트마다 바뀌어서 최신 버전부터 찾아요)
export function desktopClaudeBins(root = path.join(HOME, 'Library/Application Support/Claude/claude-code')) {
  const ver = v => v.split('.').map(n => parseInt(n, 10) || 0);
  const newer = (a, b) => { const x = ver(a), y = ver(b); for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (y[i] || 0) - (x[i] || 0); return 0; };
  let vers = []; try { vers = fs.readdirSync(root).filter(v => /^\d+(\.\d+)*$/.test(v)).sort(newer); } catch { return []; }
  return vers.flatMap(v => { let subs = []; try { subs = fs.readdirSync(path.join(root, v)); } catch {} return subs.map(h => path.join(root, v, h, 'claude.app/Contents/MacOS/claude')); });
}
export function engineBin(id) {
  const candidates = id === 'claude' ? [process.env.FIELDNOTE_CLAUDE, path.join(HOME, '.local/bin/claude'), path.join(HOME, '.claude/local/claude'), ...desktopClaudeBins()]
    : id === 'codex' ? [process.env.FIELDNOTE_CODEX_BIN, '/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex', '/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex']
    : [process.env.FIELDNOTE_GEMINI_BIN];
  candidates.push(...[path.join(HOME, '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin', ...(process.env.PATH || '').split(':')].map(p => path.join(p, id === 'gemini' ? 'agy' : id)));
  return candidates.find(p => p && exists(p)) || null;
}
const clamp = n => Math.max(0, Math.min(100, n));
export function quotaWindow(label, used, reset, extra = {}) {
  if (typeof used !== 'number' || !Number.isFinite(used)) return null;
  const at = typeof reset === 'number' ? reset * (reset < 1e12 ? 1000 : 1) : Date.parse(reset);
  return { label, usedPercent: clamp(used), remainingPercent: 100 - clamp(used), resetsAt: Number.isFinite(at) ? at : null, ...extra };
}
export function codexWindows(result) {
  const buckets = result?.rateLimitsByLimitId || (result?.rateLimits ? { codex: result.rateLimits } : {});
  return Object.entries(buckets).flatMap(([id, b]) => ['primary', 'secondary'].map(k => {
    const w = b?.[k]; if (!w) return null;
    const minutes = w.windowDurationMins;
    return quotaWindow(`${b.limitName || id} · ${minutes ? minutes >= 1440 ? minutes / 1440 + '일' : minutes / 60 + '시간' : k === 'primary' ? '기본 한도' : '추가 한도'}`, w.usedPercent, w.resetsAt);
  }).filter(Boolean));
}
export function geminiWindows(result) {
  const groups = result?.command?.data?.groups || [];
  const windows = groups.filter(g => /gemini/i.test(g.name)).flatMap(g =>
    (g.buckets || []).map(b => typeof b.remaining_fraction === 'number'
      ? quotaWindow('Antigravity · ' + ({ weekly: '주간', '5h': '5시간' }[b.window] || b.name),
        (1 - b.remaining_fraction) * 100, b.reset_time) : null).filter(Boolean));
  if (!windows.length) throw new Error('Gemini 한도를 확인할 수 없어요. agy usage를 확인해 주세요.');
  return windows;
}
export function claudeWindows(data) {
  const r = data?.rate_limits || data || {};
  if (Array.isArray(r.limits) && r.limits.length) return r.limits.map(w => quotaWindow(w.scope?.model?.display_name ? '7일 · ' + w.scope.model.display_name : w.kind === 'session' ? '5시간' : w.kind === 'weekly_all' ? '7일 · 전체' : w.kind, w.percent, w.resets_at)).filter(Boolean);
  return Object.entries(r).filter(([k]) => /five_hour|seven_day/.test(k)).map(([k, w]) => quotaWindow(k === 'five_hour' ? '5시간' : k === 'seven_day' ? '7일' : k, w?.used_percentage ?? w?.utilization, w?.resets_at)).filter(Boolean);
}
// The same read-only usage endpoint as Claude Code /usage. Not a stable public API.
// Use only the standard Claude login store, never persist or send credentials to the browser.
async function readClaudeQuota() {
  let auth;
  if (process.platform === 'darwin') {
    try { const { stdout } = await promisify(execFile)('/usr/bin/security', ['find-generic-password', '-s', 'Claude Code-credentials', '-w'], { timeout: 5000, maxBuffer: 100000 }); auth = JSON.parse(stdout); } catch {}
  }
  if (!auth) { try { auth = JSON.parse(fs.readFileSync(path.join(HOME, '.claude', '.credentials.json'), 'utf8')); } catch {} }
  const token = auth?.claudeAiOauth?.accessToken;
  if (!token) throw new Error('Claude Code 구독 로그인 후 사용량을 조회해 주세요.');
  const r = await fetch('https://api.anthropic.com/api/oauth/usage', { headers: { Authorization: 'Bearer ' + token, 'anthropic-beta': 'oauth-2025-04-20' }, signal: AbortSignal.timeout(8000), redirect: 'error' });
  if (!r.ok) { const e = new Error(r.status === 401 ? '사용량 조회 토큰이 만료돼 %를 새로 못 가져왔어요. Claude 를 한 번 쓰면 다시 받아와요.' : r.status === 429 ? '사용량 조회가 잠깐 막혔어요 (HTTP 429, 너무 자주 물어봄). 10분 뒤 다시 물어봐요.' : `Claude 한도 조회 실패 (HTTP ${r.status}). 사용량 페이지에서 확인하세요.`); e.http = r.status; throw e; }
  return r.json();
}
// 로그인 여부는 Claude Code 자체에 물어봐요 (claude auth status: 토큰·사용량 안 씀). true / false / null(모름: 예전 CLI 등)
export async function claudeLoggedIn(bin = engineBin('claude')) {
  if (!bin) return null;
  try {
    const { stdout } = await promisify(execFile)(bin, ['auth', 'status'], { timeout: 8000, maxBuffer: 100000, env: Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(ANTHROPIC_API_KEY|ANTHROPIC_AUTH_TOKEN|OPENAI_API_KEY|GEMINI_API_KEY|GOOGLE_API_KEY)$/.test(k))) });
    const m = /"loggedIn"\s*:\s*(true|false)/.exec(stdout); return m ? m[1] === 'true' : null;
  } catch (e) { const m = /"loggedIn"\s*:\s*(true|false)/.exec(String(e.stdout || '')); return m ? m[1] === 'true' : null; }
}
// 사용량 조회 결과로 Claude 상태 정하기. 조회 실패(401·429…)는 '%를 못 가져옴'일 뿐 로그인 문제가 아니에요 — 로그인은 loggedIn 으로만
export function claudeQuotaPatch(loggedIn, quota, prev = {}, now = Date.now()) {
  if (loggedIn === false) return { status: 'login', quotaError: 'Claude 에 로그인돼 있지 않아요. 맥 터미널에서 claude 를 실행해 로그인해 주세요.', queryAt: now };
  const lim = ws => (ws || []).some(w => w.remainingPercent === 0 && (!w.resetsAt || w.resetsAt > now));
  if (quota?.windows?.length) return { windows: quota.windows, checkedAt: now, source: 'Claude 구독 사용량', status: lim(quota.windows) ? 'limited' : 'ready', quotaError: '', quotaBackoffUntil: 0 };
  const err = quota?.error || (quota && new Error('Claude 계정에서 사용량 수치를 받지 못했어요.')), keep = prev.status === 'limited' ? 'limited' : loggedIn ? 'ready' : prev.status === 'login' || !prev.status ? 'unverified' : prev.status;
  return { quotaError: err ? String(err.message).slice(0, 160) : prev.quotaBackoffUntil > now ? prev.quotaError || '' : '', queryAt: now, status: keep, ...(err && err.http === 429 ? { quotaBackoffUntil: now + 10 * 60e3 } : {}) };
}
function remember(id, patch) { update(s => { s.engines ||= {}; s.engines[id] = { ...s.engines[id], ...patch }; }); }
// 숫자 401·429 는 'HTTP 429' 처럼 오류 문맥에 있을 때만 (resetsAt:1797140100 같은 시각 숫자에 걸리지 않게)
// 'hit your 5-hour limit'·'weekly limit' 처럼 가운데 말이 낄 수 있어요. 아는 말만 받아요 (답변 속 'hit your physical limit' 같은 글에 안 걸리게)
const LIMIT_RE = /hit your (?:(?:\d+-hour|session|weekly|daily|monthly|usage|opus|sonnet|haiku|fable) ){0,2}limit|usage[_ ]limit|rate[_ -]?limit[_ ](?:exceeded|reached)|quota[_ ](?:exceeded|exhausted)|exhausted.*quota|RESOURCE_EXHAUSTED|TerminalQuotaError|exhausted your capacity|(?:HTTP|status|code|error)\W{0,3}429\b|\b429 Too Many|you.ve exceeded your|exceeded.*(?:quota|usage limit)/i;
const AUTH_RE = /authentication_error|Failed to authenticate|Re-authenticate|not logged in|login required|unauthorized|invalid_grant|(?:HTTP|status|code|error)\W{0,3}401\b|\b401 Unauthorized|please.*(?:log|sign) ?in/i;
// 오류 판정용 글: 스트림 JSON 줄은 결과·오류 문장만 남기고 나머지(rate_limit_event 의 시각 숫자 등)는 버려요
export function errorText(...parts) {
  return parts.filter(Boolean).flatMap(t => String(t).split('\n')).flatMap(l => {
    const t = l.trim(); if (!t.startsWith('{')) return [l];
    try { const j = JSON.parse(t); if (j.type === 'result') return j.is_error ? [String(j.result || ''), ...(j.errors || []).map(String)] : [];
      if (j.type === 'error' || j.type === 'turn.failed' || j.error) return [String(j.error?.message || j.error || j.message || '')]; return []; } catch { return [l]; }
  }).join('\n');
}
function failure(id, text, opts = {}) {
  const name = ENGINE_NAMES[id];
  if (LIMIT_RE.test(text)) {
    const detail = (/hit your (?:[\w-]+ ){0,2}limit[^\n"]*|resets\s+[^\n"]*|retry after[^\n"]*/i.exec(text)?.[0] || '').slice(0, 250);
    remember(id, { status: 'limited', limitedAt: Date.now(), limitDetail: detail });
    const e = new StepError(`${name} 사용 한도에 걸렸어요.${detail ? ' ' + detail : ''} AI 엔진에서 다른 AI를 고른 뒤 이 단계를 다시 실행하세요. 완료된 단계는 유지돼요.`);
    e.limit = { engine: id, until: limitUntil(detail, read().engines?.[id]?.windows) };   // 지속모드가 이 시각에 이어서 해요 (api 184)
    return e;
  }
  if (AUTH_RE.test(text)) { if (opts.loggedIn === true) return new StepError(`${name} 인증 오류가 났어요 (로그인은 돼 있어요). 이 단계를 다시 실행해 보세요.`); remember(id, { status: 'login' }); return new StepError(`${name} 로그인이 필요해요. 맥 터미널에서 ${id === 'gemini' ? 'agy login' : id}${id === 'codex' ? ' login' : ''} 을 실행해 로그인해 주세요.`); }
  return null;
}
export function observeEngineEvent(id, ev) {
  if (id === 'claude') {
    const windows = claudeWindows(ev);
    if (windows.length) remember(id, { windows, checkedAt: Date.now(), source: 'Claude Code', status: 'ready' });
    if (ev.type === 'rate_limit_event' && ev.rate_limit_info) {
      const r = ev.rate_limit_info;
      const w = quotaWindow(r.rateLimitType || '현재 한도', typeof r.utilization === 'number' ? r.utilization * 100 : r.status === 'rejected' ? 100 : undefined, r.resetsAt);
      if (w) remember(id, { windows: [w], checkedAt: Date.now(), source: 'Claude Code', status: r.status === 'rejected' ? 'limited' : 'ready' });
    }
  }
}
// Collect only final assistant answers. Tool transcripts must never be parsed as the answer.
export function engineAnswer(id, out) {
  if (id === 'gemini') { try { const j = JSON.parse(out); if (j.error || (j.status && j.status !== 'SUCCESS')) throw new StepError(j.error?.message || j.error || j.response || 'Gemini 실행 오류'); return String(j.response ?? ''); } catch (e) { if (e instanceof StepError) throw e; return out; } }
  const events = String(out).trim().split('\n').flatMap(l => { try { return [JSON.parse(l)]; } catch { return []; } });
  if (id === 'codex') { const error = events.findLast(e => e.type === 'turn.failed' || e.type === 'error'); if (error) throw new StepError(error.error?.message || error.message || 'Codex 실행 오류'); }
  if (id === 'codex') return events.filter(e => e.type === 'item.completed' && e.item?.type === 'agent_message').map(e => e.item.text).join('\n');
  const result = events.findLast(e => e.type === 'result');
  if (result?.is_error) throw new StepError(result.result || result.errors?.join(' / ') || 'Claude 실행 오류');
  return String(result?.result ?? out);
}
// AI 는 엔진마다 한 줄씩: 같은 엔진(Claude·Codex·Gemini)은 줄을 서서 하나씩, 다른 엔진끼리는 동시에 돌아요.
// 구독 한도는 엔진마다 따로라서, 영상 A 를 Claude 로·영상 B 를 Codex 로 시작하면 둘이 같이 돌고 한쪽 한도가 차도 다른 쪽은 계속 돌아요.
// 같은 엔진으로 여러 개를 한꺼번에 부르면 한도가 금방 차서 전부 중간에 멈춰요. 영상 자르기(ffmpeg) 같은 다른 일은 늘 같이 돌아요.
const AI_LANES = {};   // 엔진 id → { busy, queue: [{ resolve, ctx, timer }] }
const laneOf = id => (AI_LANES[id] ||= { busy: false, queue: [] });
export const aiQueueState = () => Object.fromEntries(Object.keys(ENGINE_NAMES).map(id => [id, { busy: !!AI_LANES[id]?.busy, waiting: AI_LANES[id]?.queue.length || 0 }]));
function aiAcquire(id, ctx) {
  const L = laneOf(id);
  if (!L.busy) { L.busy = true; return Promise.resolve(); }
  return new Promise((resolve, reject) => {
    const w = { resolve, ctx, timer: null };
    L.queue.push(w);
    const other = Object.keys(ENGINE_NAMES).filter(x => x !== id).map(x => ENGINE_NAMES[x]).join('·');
    ctx.log?.(`  다른 영상이 ${ENGINE_NAMES[id]} 를 쓰는 중이라 차례를 기다려요 (대기 ${L.queue.length}번째). 같은 엔진은 한도를 아끼려고 하나씩 돌아요. 바로 돌리려면 AI 엔진을 ${other} 로 바꿔 새로 시작하세요.`);
    w.timer = setInterval(() => {
      if (!ctx.aborted?.()) return;
      clearInterval(w.timer);
      const i = L.queue.indexOf(w); if (i >= 0) L.queue.splice(i, 1);
      reject(new StopError('사용자가 멈췄어요.'));
    }, 500);
  });
}
function aiRelease(id) {
  const L = laneOf(id), k = L.queue.findIndex(x => !x.ctx.auto?.()), w = L.queue.splice(Math.max(0, k), 1)[0];   // 사람이 직접 누른 일이 지속 모드보다 먼저
  if (!w) { L.busy = false; return; }
  clearInterval(w.timer);
  w.ctx.log?.(`  ${ENGINE_NAMES[id]} 차례가 왔어요.`);
  w.resolve();
}
export async function askEngine(prompt, ctx = {}, opts = {}) {
  const id = engineOf(ctx);
  await aiAcquire(id, ctx);
  try { return await askEngineNow(prompt, ctx, opts); } finally { aiRelease(id); }
}
async function askEngineNow(prompt, ctx = {}, opts = {}) {
  const id = engineOf(ctx), bin = engineBin(id), name = ENGINE_NAMES[id];
  if (!bin) throw new StepError(`${name} 실행 프로그램이 없어요. ${id === "gemini" ? "Antigravity" : id} CLI를 설치하고 로그인해 주세요.`);
  const cwd = opts.cwd || path.join(HOME, '.fieldnote', 'plan'); fs.mkdirSync(cwd, { recursive: true });
  const dirs = (opts.dirs || []).filter(exists);
  let args;
  if (id === 'claude') args = ['-p', prompt, '--output-format', 'stream-json', '--verbose', ...(opts.noTools ? ['--tools', ''] : ['--allowedTools', 'Read,Write,WebSearch,WebFetch', ...dirs.flatMap(d => ['--add-dir', d])])];
  if (id === 'codex') args = ['exec', '--json', '--ephemeral', '--skip-git-repo-check', '--sandbox', opts.noTools ? 'read-only' : 'workspace-write', '--cd', cwd, prompt];
  if (id === 'gemini') args = ['-p', prompt, '--output-format', 'json', '--disable-slash-commands',
    '--model', 'gemini-4-neon-medium', '--sandbox', '--mode', opts.noTools ? 'plan' : 'accept-edits',
    ...(opts.noTools ? [] : dirs.flatMap(d => ['--add-dir', d]))];
  ctx.log?.(`${name} 엔진으로 실행해요…`);
  let buffer = '';
  const onOut = d => {
    opts.onOut?.(d); buffer += d;
    let at; while ((at = buffer.indexOf('\n')) >= 0) { const l = buffer.slice(0, at); buffer = buffer.slice(at + 1); try { observeEngineEvent(id, JSON.parse(l)); } catch {} }
  };
  try {
    const { out } = await run(bin, args, ctx, { cwd, onOut, path: `${path.dirname(process.execPath)}:/opt/homebrew/bin:/usr/local/bin`,
      // These cards describe subscription logins, so never fall back to a paid API key.
      env: { ANTHROPIC_API_KEY: undefined, ANTHROPIC_AUTH_TOKEN: undefined, OPENAI_API_KEY: undefined, GEMINI_API_KEY: undefined, GOOGLE_API_KEY: undefined, GOOGLE_GENAI_USE_VERTEXAI: undefined },
    });
    const answer = engineAnswer(id, out);
    // Some CLIs emit a structured error with exit code zero.
    const err = failure(id, answer); if (err) throw err;
    remember(id, { status: 'ready', lastRunAt: Date.now(), limitDetail: '' });
    return { out: answer, engine: id };
  } catch (e) {
    if (e instanceof StopError) throw e;
    const text = errorText(e.message, e.out, e.err);
    const err = failure(id, text, id === 'claude' && AUTH_RE.test(text) ? { loggedIn: await claudeLoggedIn(bin) } : {});
    if (err) throw err;
    throw e instanceof StepError ? e : new StepError(`${name} 실행 실패: ${String(e.err || e.message).trim().slice(-350)}`);
  }
}
// Official app-server RPC: no model turn, no credential extraction, no token usage.
export function readCodexQuota(bin, timeout = 12000) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, ['app-server'], { stdio: ['pipe', 'pipe', 'pipe'] }); let buf = '', done = false;
    const finish = (err, result) => { if (done) return; done = true; clearTimeout(timer); child.stdin.destroy(); child.kill(); err ? reject(err) : resolve(result); };
    const timer = setTimeout(() => finish(new Error('한도 조회 시간 초과')), timeout);
    const send = x => child.stdin.write(JSON.stringify(x) + '\n');
    child.stdin.on('error', () => {}); child.stderr.resume();
    child.on('error', e => finish(e)); child.on('close', () => finish(new Error('Codex 한도 조회가 종료됐어요.')));
    child.stdout.on('data', d => { buf += d; let at; while ((at = buf.indexOf('\n')) >= 0) {
      const l = buf.slice(0, at); buf = buf.slice(at + 1); let j; try { j = JSON.parse(l); } catch { continue; }
      if (j.id === 1) { if (j.error) return finish(new Error('Codex 초기화 실패')); send({ method: 'initialized', params: {} }); send({ id: 2, method: 'account/rateLimits/read', params: {} }); }
      if (j.id === 2) return j.error ? finish(new Error('로그인 또는 계정 한도 조회가 필요해요.')) : finish(null, j.result);
    } });
    send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'fieldnote', title: 'FIELDNOTE', version: '1.0.0' }, capabilities: { experimentalApi: true } } });
  });
}
let inFlight = null, lastRefresh = 0;
export async function engineStatus(refresh = false) {
  if (refresh && Date.now() - lastRefresh > 30000) {
    if (!inFlight) inFlight = Promise.allSettled(['claude', 'codex', 'gemini'].map(async id => {
      const bin = engineBin(id); if (!bin) return;
      if (id === 'claude') {   // 로그인은 claude auth status, %는 사용량 조회 (429 면 10분 쉬기)
        const prev = read().engines?.claude || {}, li = await claudeLoggedIn(bin);
        let q = null; if (li !== false && !(prev.quotaBackoffUntil > Date.now())) { try { q = { windows: claudeWindows(await readClaudeQuota()) }; } catch (e) { q = { error: e }; } }
        remember(id, claudeQuotaPatch(li, q, prev)); return;
      }
      try {
        const result = await (id === 'codex' ? readCodexQuota(bin) : readGeminiQuota(bin));
        const windows = id === 'codex' ? codexWindows(result) : geminiWindows(result);
        if (!windows.length) throw new Error('Codex 계정에서 사용량 수치를 받지 못했어요.');
        remember(id, { windows, checkedAt: Date.now(), source: id === 'codex' ? 'Codex app-server' : 'Antigravity Gemini', status: windows.some(w => w.remainingPercent === 0 && (!w.resetsAt || w.resetsAt > Date.now())) ? 'limited' : 'ready', quotaError: '' });
      } catch (e) { remember(id, { quotaError: String(e.message).slice(0, 160), queryAt: Date.now(), ...(/로그인/.test(e.message) ? { status: 'login' } : {}) }); }
    })).finally(() => { lastRefresh = Date.now(); inFlight = null; });
    await inFlight;
  }
  const s = read();
  return { selected: engineOf(), mode: 'manual', engines: Object.entries(ENGINE_NAMES).map(([id, name]) => {
    const e = s.engines?.[id] || {}, installed = !!engineBin(id);
    return { id, name, installed, status: installed ? e.status || 'unverified' : 'missing', windows: e.windows || [], checkedAt: e.checkedAt || null, lastRunAt: e.lastRunAt || null, limitDetail: e.limitDetail || '', quotaError: e.quotaError || '', source: e.source || '',
      usageUrl: id === 'claude' ? 'https://claude.ai/settings/usage' : id === 'codex' ? 'https://chatgpt.com/codex/settings/usage' : null,
      hint: id === 'claude' ? 'Claude 구독의 5시간·주간 한도예요. 조회가 실패하면 이전 수치와 확인 시각을 표시해요.' : id === 'gemini' ? 'Antigravity 구독의 Gemini 모델 공용 한도예요. Gemini 앱 채팅 한도는 별도예요.' : 'Codex 구독 한도예요. ChatGPT 채팅 한도와 다를 수 있어요.' };
  }) };
}
