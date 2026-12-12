// Interchangeable local subscription engines. Never switches providers without a user's choice.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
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
export function engineBin(id) {
  const candidates = id === 'claude' ? [process.env.FIELDNOTE_CLAUDE, path.join(HOME, '.local/bin/claude'), path.join(HOME, '.claude/local/claude')]
    : id === 'codex' ? [process.env.FIELDNOTE_CODEX_BIN, '/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex', '/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex']
    : [process.env.FIELDNOTE_GEMINI_BIN];
  candidates.push(...[path.join(HOME, '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin', ...(process.env.PATH || '').split(':')].map(p => path.join(p, id)));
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
  return (result?.buckets || []).map(b => typeof b.remainingFraction === 'number'
    ? quotaWindow(`${b.modelId || 'Gemini'}${b.tokenType ? ' · ' + b.tokenType : ''}`, (1 - b.remainingFraction) * 100, b.resetTime, { remainingAmount: b.remainingAmount ?? null }) : null).filter(Boolean);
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
  if (!r.ok) throw new Error(r.status === 401 ? 'Claude 로그인이 만료됐어요. claude에서 다시 로그인해 주세요.' : `Claude 한도 조회 실패 (HTTP ${r.status}). 사용량 페이지에서 확인하세요.`);
  return r.json();
}
function remember(id, patch) { update(s => { s.engines ||= {}; s.engines[id] = { ...s.engines[id], ...patch }; }); }
const LIMIT_RE = /hit your limit|usage[_ ]limit|rate[_ -]?limit[_ ](?:exceeded|reached)|quota[_ ](?:exceeded|exhausted)|exhausted.*quota|RESOURCE_EXHAUSTED|TerminalQuotaError|exhausted your capacity|429|you.ve exceeded your|exceeded.*(?:quota|usage limit)/i;
const AUTH_RE = /authentication_error|Failed to authenticate|Re-authenticate|not logged in|login required|unauthorized|invalid_grant|401|please.*(?:log|sign) ?in/i;
function failure(id, text) {
  const name = ENGINE_NAMES[id];
  if (LIMIT_RE.test(text)) {
    const detail = (/hit your limit[^\n"]*|resets\s+[^\n"]*|retry after[^\n"]*/i.exec(text)?.[0] || '').slice(0, 250);
    remember(id, { status: 'limited', limitedAt: Date.now(), limitDetail: detail });
    return new StepError(`${name} 사용 한도에 걸렸어요.${detail ? ' ' + detail : ''} AI 엔진에서 다른 AI를 고른 뒤 이 단계를 다시 실행하세요. 완료된 단계는 유지돼요.`);
  }
  if (AUTH_RE.test(text)) { remember(id, { status: 'login' }); return new StepError(`${name} 로그인이 필요해요. 맥 터미널에서 ${id}${id === 'codex' ? ' login' : ''} 을 실행해 로그인해 주세요.`); }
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
  if (id === 'gemini') { try { const j = JSON.parse(out); if (j.error) throw new StepError(j.error.message || 'Gemini 실행 오류'); return String(j.response ?? ''); } catch (e) { if (e instanceof StepError) throw e; return out; } }
  const events = String(out).trim().split('\n').flatMap(l => { try { return [JSON.parse(l)]; } catch { return []; } });
  if (id === 'codex') { const error = events.findLast(e => e.type === 'turn.failed' || e.type === 'error'); if (error) throw new StepError(error.error?.message || error.message || 'Codex 실행 오류'); }
  if (id === 'codex') return events.filter(e => e.type === 'item.completed' && e.item?.type === 'agent_message').map(e => e.item.text).join('\n');
  const result = events.findLast(e => e.type === 'result');
  if (result?.is_error) throw new StepError(result.result || result.errors?.join(' / ') || 'Claude 실행 오류');
  return String(result?.result ?? out);
}
export async function askEngine(prompt, ctx = {}, opts = {}) {
  const id = engineOf(ctx), bin = engineBin(id), name = ENGINE_NAMES[id];
  if (!bin) throw new StepError(`${name} 실행 프로그램이 없어요. ${id} CLI를 설치하고 로그인해 주세요.`);
  const cwd = opts.cwd || path.join(HOME, '.fieldnote', 'plan'); fs.mkdirSync(cwd, { recursive: true });
  const dirs = (opts.dirs || []).filter(exists);
  let args;
  if (id === 'claude') args = ['-p', prompt, '--output-format', 'stream-json', '--verbose', ...(opts.noTools ? ['--tools', ''] : ['--allowedTools', 'Read,Write,WebSearch,WebFetch', ...dirs.flatMap(d => ['--add-dir', d])])];
  if (id === 'codex') args = ['exec', '--json', '--ephemeral', '--skip-git-repo-check', '--sandbox', opts.noTools ? 'read-only' : 'workspace-write', '--cd', cwd, prompt];
  if (id === 'gemini') args = ['-p', prompt, '--output-format', 'json', '--approval-mode', 'default', '--allowed-tools', 'read_file,list_directory,glob,grep_search,google_web_search,web_fetch' + (opts.noTools ? '' : ',write_file,replace'), ...(dirs.length ? ['--include-directories', dirs.join(',')] : [])];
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
    const err = failure(id, [e.message, e.out, e.err].filter(Boolean).join('\n'));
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
function geminiCore(bin) {
  try {
    let p = fs.realpathSync(bin);
    for (let n = 0; n < 9; n++, p = path.dirname(p)) {
      for (const rel of ['node_modules/@google/gemini-cli-core/dist/src', 'lib/node_modules/@google/gemini-cli/node_modules/@google/gemini-cli-core/dist/src']) {
        const d = path.join(p, rel); if (exists(path.join(d, 'code_assist/server.js'))) return d;
      }
    }
  } catch {} return null;
}
async function readGeminiQuota(bin) {
  const core = geminiCore(bin); if (!core) throw new Error('이 Gemini CLI 버전은 자동 한도 조회를 지원하지 않아요.');
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [fileURLToPath(new URL('./engine-quota.mjs', import.meta.url)), core], { stdio: ['ignore', 'pipe', 'pipe'] }); let out = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('Gemini 한도 조회 시간 초과')); }, 12000);
    child.stdout.on('data', d => { out += d; }); child.stderr.resume();
    child.on('error', e => { clearTimeout(timer); reject(e); });
    child.on('close', code => { clearTimeout(timer); try { const j = JSON.parse(out.trim().split('\n').at(-1)); if (code || j.error) throw new Error(j.error || 'Gemini 한도 조회 실패'); resolve(j); } catch (e) { reject(e); } });
  });
}
let inFlight = null, lastRefresh = 0;
export async function engineStatus(refresh = false) {
  if (refresh && Date.now() - lastRefresh > 30000) {
    if (!inFlight) inFlight = Promise.allSettled(['claude', 'codex', 'gemini'].map(async id => {
      const bin = engineBin(id); if (!bin) return;
      try {
        const result = await (id === 'codex' ? readCodexQuota(bin) : id === 'claude' ? readClaudeQuota() : readGeminiQuota(bin));
        const windows = id === 'codex' ? codexWindows(result) : id === 'claude' ? claudeWindows(result) : geminiWindows(result);
        remember(id, { windows, checkedAt: Date.now(), source: id === 'codex' ? 'Codex app-server' : id === 'claude' ? 'Claude 구독 사용량' : 'Gemini CLI 계정 한도', status: windows.some(w => w.remainingPercent === 0 && (!w.resetsAt || w.resetsAt > Date.now())) ? 'limited' : 'ready', quotaError: '' });
      } catch (e) { remember(id, { quotaError: String(e.message).slice(0, 160), queryAt: Date.now(), ...(/로그인/.test(e.message) ? { status: 'login' } : {}) }); }
    })).finally(() => { lastRefresh = Date.now(); inFlight = null; });
    await inFlight;
  }
  const s = read();
  return { selected: engineOf(), mode: 'manual', engines: Object.entries(ENGINE_NAMES).map(([id, name]) => {
    const e = s.engines?.[id] || {}, installed = !!engineBin(id);
    return { id, name, installed, status: installed ? e.status || 'unverified' : 'missing', windows: e.windows || [], checkedAt: e.checkedAt || null, lastRunAt: e.lastRunAt || null, limitDetail: e.limitDetail || '', quotaError: e.quotaError || '', source: e.source || '',
      usageUrl: id === 'claude' ? 'https://claude.ai/settings/usage' : id === 'codex' ? 'https://chatgpt.com/codex/settings/usage' : null,
      hint: id === 'claude' ? 'Claude 구독의 5시간·주간 한도예요. 조회가 실패하면 이전 수치와 확인 시각을 표시해요.' : id === 'gemini' ? 'Gemini CLI 구독 한도예요. Gemini 앱·Antigravity 한도와 다를 수 있어요. 직접 확인: gemini → /stats' : 'Codex 구독 한도예요. ChatGPT 채팅 한도와 다를 수 있어요.' };
  }) };
}
