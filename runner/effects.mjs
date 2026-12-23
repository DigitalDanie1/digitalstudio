// 🎯 효과 입히기 (api 163): 작업판 단계와 상관없이 아무 영상이나 골라, 원하는 프레임에 예상 동작 멈춤(moves.mjs)을 넣어요.
// 작업 하나 = <유투브>/효과/<id>/ : 효과.json · 작업용.mp4 (30fps, 짧은 변 1080·긴 변 1920 까지) · 장면/ · 미리보기.mp4 · <이름>_효과.mp4. 원본은 읽기만 해요.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { FFMPEG, StepError, StopError, ff, probe, exists, run, lastLines, sanitize } from './util.mjs';
import { movesClean, withMoves, findMoments, lookMoment, drawMove, MOVE_HOLD } from './moves.mjs';
import { applyHolds } from './ai.mjs';

export const FXV_FPS = 30, FXV_MAX = 20, FXV_EXT = /\.(mp4|mov|m4v|mkv|webm|avi)$/i;
const BASE = '작업용.mp4', STATE = '효과.json';
// 프레임 f 가 멈춰 보이게 자를 시각: f 까지 보여 준 바로 다음 (내림해야 다음 프레임이 섞이지 않아요)
export const cutOf = f => Math.floor((f + 1) / FXV_FPS * 1000) / 1000;
// 저장할 목록 다듬기: 프레임 번호가 기준. 0.5초 안에 두 번은 못 멈춰요
export function fxvClean(list, { frames, w, h }) {
  const last = Math.max(0, frames - 12), out = [];
  for (const m of Array.isArray(list) ? list : []) {
    const f = m && m.f != null && m.f !== '' ? Math.round(+m.f) : NaN; if (!Number.isFinite(f)) continue;
    const c = movesClean([{ ...m, t: 1 }], 1e6, 0, { W: w, H: h })[0]; if (!c) continue;
    const n = Math.min(last, Math.max(0, f)); if (out.some(o => Math.abs(o.f - n) < FXV_FPS / 2)) continue;
    const { t, ...rest } = c; out.push({ f: n, ...rest });
  }
  return out.sort((a, b) => a.f - b.f).slice(0, FXV_MAX);
}
const bad = (m, code = 400) => Object.assign(new Error(m), { code });

export function createEffects({ root, allow, videos }) {
  const jobs = new Map(); let busy = false;   // jobs: id → {ctrl}
  const dirOf = id => { if (!/^[\w-]{6,40}$/.test(String(id))) throw bad('작업 이름이 이상해요.', 404); const d = path.join(root, id); if (!exists(path.join(d, STATE))) throw bad('그 작업이 없어요.', 404); return d; };
  const read = id => JSON.parse(fs.readFileSync(path.join(dirOf(id), STATE), 'utf8'));
  const write = s => { const f = path.join(root, s.id, STATE), t = f + '.tmp'; fs.writeFileSync(t, JSON.stringify(s, null, 1)); fs.renameSync(t, f); return s; };
  const patch = (id, o) => write({ ...read(id), ...o });
  const view = s => { const j = jobs.get(s.id), r = j ? j.run : s.run && s.run.status === 'running' ? { ...s.run, status: 'error', msg: '실행기가 꺼져서 멈췄어요. 다시 눌러 주세요.' } : s.run; return { ...s, run: r || null }; };
  const envOf = s => ({ base: path.join(root, s.id, BASE), L: { vx: 0, vy: 0, vw: s.w, vh: s.h, W: s.w, H: s.h }, d: s.frames / FXV_FPS });
  const ready = s => { if (jobs.has(s.id)) throw bad('이 영상은 지금 작업 중이에요.', 409); if (!s.frames || !exists(path.join(root, s.id, BASE))) throw bad('영상 준비가 아직 안 끝났어요.', 409); return envOf(s); };
  const quiet = { log() {}, aborted: () => false, setChild() {} };
  async function one(fn) { if (busy) throw bad('다른 순간을 재는 중이에요. 잠깐 뒤에 다시 눌러 주세요.', 409); busy = true; try { return await fn(); } catch (e) { throw e.code && e.code >= 400 && e.code < 500 ? e : bad(e.message || String(e), 409); } finally { busy = false; } }

  function start(id, step, fn) {
    if (jobs.has(id)) throw bad('이 영상은 지금 작업 중이에요.', 409);
    const ctrl = { aborted: false, child: null }, R = { step, status: 'running', pct: 0, msg: '' }; jobs.set(id, { ctrl, run: R });
    const ctx = { log: m => { R.msg = String(m).slice(0, 200); }, aborted: () => ctrl.aborted, setChild: c => { ctrl.child = c; } };
    patch(id, { run: { step, status: 'running' } });
    void (async () => { let end; try { const o = await fn(ctx, R); end = { ...o, run: { step, status: 'done', pct: 100, msg: o.msg || '' } }; delete end.msg; }
      catch (e) { end = { run: { step, status: e instanceof StopError ? 'stopped' : 'error', msg: e instanceof StopError ? '멈췄어요.' : (e.err ? lastLines(e.err) : '') || e.message || String(e) } }; }
      jobs.delete(id); try { patch(id, end); } catch {} })();
  }
  // 어떤 영상이든 같은 규격으로: 짧은 변 1080 (긴 변은 1920 까지), 30fps, 소리 없으면 조용한 소리 길
  function prepare(s) {
    start(s.id, 'prepare', async (ctx, R) => {
      const dir = path.join(root, s.id), out = path.join(dir, BASE), tmp = path.join(dir, '작업용_만드는중.mp4'), sdr = path.join(dir, '색맞춤.mov');
      let src = s.src, pr = await probe(src, ctx); if (!pr.hasVideo || !pr.duration) throw new StepError('영상 파일을 읽지 못했어요.');
      const dur = pr.duration, prog = { ...ctx, onTime: t => { R.pct = Math.min(99, Math.round(t / dur * 100)); } };
      try {
        if (/arib-std-b67|smpte2084/.test(pr.raw)) {   // 아이폰 HDR: 맥 기본 변환기로 보통 색으로
          ctx.log('HDR 영상이라 보통 색으로 맞추는 중…');
          try { await run('/usr/bin/avconvert', ['--preset', 'PresetHighestQuality', '--source', src, '--output', sdr, '--replace'], ctx); const p2 = await probe(sdr, ctx); if (p2.hasVideo && !/arib-std-b67|smpte2084/.test(p2.raw)) src = sdr; else throw new Error('still HDR'); }
          catch (e) { if (e instanceof StopError) throw e; try { await run('/usr/bin/avconvert', ['--preset', 'Preset1920x1080', '--source', s.src, '--output', sdr, '--replace'], ctx); src = sdr; } catch (e2) { if (e2 instanceof StopError) throw e2; } }
        }
        ctx.log('영상을 준비하는 중…');
        const K = 'min(1080/min(iw\\,ih)\\,1920/max(iw\\,ih))';
        await ff(['-i', src, ...(pr.hasAudio ? [] : ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo']), '-map', '0:v:0', '-map', pr.hasAudio ? '0:a:0' : '1:a',
          '-vf', `scale=w='trunc(iw*sar/2)*2':h=ih,setsar=1,scale=w='2*round(iw*${K}/2)':h='2*round(ih*${K}/2)':flags=lanczos,setsar=1,fps=${FXV_FPS},format=yuv420p`, ...(pr.hasAudio ? ['-af', 'apad'] : []), '-shortest',
          '-c:v', 'libx264', '-crf', '16', '-preset', 'veryfast', '-g', '15', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', '-movflags', '+faststart', tmp], prog);
        const b = await probe(tmp, ctx), n = await run(FFMPEG, ['-hide_banner', '-nostdin', '-i', tmp, '-map', '0:v:0', '-c', 'copy', '-f', 'null', '-'], ctx);
        const frames = +([...String(n.err).matchAll(/frame=\s*(\d+)/g)].pop() || [])[1] || Math.floor(b.duration * FXV_FPS);
        if (frames < 20) throw new StepError('영상이 너무 짧아요 (1초는 넘어야 해요).');
        fs.renameSync(tmp, out); return { w: b.width, h: b.height, frames, msg: '' };
      } finally { fs.rmSync(tmp, { force: true }); fs.rmSync(sdr, { force: true }); }
    });
  }
  function open({ path: p, name }) {
    let real; try { real = fs.realpathSync(String(p || '')); } catch { throw bad('그 영상 파일이 없어요.', 404); }
    if (!FXV_EXT.test(real) || !fs.statSync(real).isFile()) throw bad('영상 파일(mp4, mov, m4v, mkv, webm, avi)만 쓸 수 있어요.');
    if (!allow().some(d => { try { return real.startsWith(fs.realpathSync(d) + path.sep); } catch { return false; } })) throw bad('작업판이 쓰는 폴더 밖의 영상이에요. 파일을 올려 주세요.', 403);
    const st = fs.statSync(real), sig = `${real}|${st.size}|${Math.round(st.mtimeMs)}`, had = list().find(x => x.sig === sig);
    if (had) { if (!jobs.has(had.id) && !exists(path.join(root, had.id, BASE))) prepare(had); return view(read(had.id)); }
    const id = Date.now().toString(36) + '-' + crypto.randomBytes(3).toString('hex');
    fs.mkdirSync(path.join(root, id, '장면'), { recursive: true });
    const s = write({ id, sig, src: real, name: (sanitize(String(name || path.basename(real).replace(/\.[^.]+$/, '')), 60) || '영상'), created: Date.now(), w: 0, h: 0, frames: 0, list: [], out: '', outAt: 0, outList: '' });
    prepare(s); return view(read(id));
  }
  const list = () => exists(root) ? fs.readdirSync(root).filter(d => exists(path.join(root, d, STATE))).flatMap(d => { try { return [read(d)]; } catch { return []; } }).sort((a, b) => b.created - a.created) : [];
  function render(s) {
    const v = ready(s), items = fxvClean(s.list, s); if (!items.length) throw bad('넣은 효과가 없어요.');
    start(s.id, 'render', async (ctx, R) => {
      const out = `${s.name}_효과.mp4`, tmp = path.join(root, s.id, '완성_만드는중.mp4'), fails = [];
      let n = 0; const c2 = { ...ctx, log: m => { if (/못 그려서/.test(m)) fails.push(m); else if (/그리는 중/.test(m)) { n++; R.pct = Math.round((n - 1) / items.length * 90); m = `${n}/${items.length}번째 효과를 그리는 중…`; } ctx.log(m); } };
      try { await applyHolds(v.base, withMoves([], items.map(m => ({ ...m, t: cutOf(m.f) }))), v.d, tmp, c2, null, { base: v.base, L: v.L, subs: '', keep: null, exact: true }); fs.renameSync(tmp, path.join(root, s.id, out)); }
      finally { fs.rmSync(tmp, { force: true }); }
      return { out, outAt: Date.now(), outList: JSON.stringify(items), msg: fails.length ? `효과 ${fails.length}개는 선수를 못 찾아서 그냥 멈춘 화면으로 뒀어요.` : '' };
    });
  }
  const pts = b => Array.isArray(b.pts) ? b.pts.slice(0, 2).filter(p => Array.isArray(p) && p.length === 2 && p.every(n => Number.isFinite(+n))).map(p => p.map(Number)) : null;

  async function route(method, pathname, body = {}) {
    if (method === 'GET' && pathname === '/fxv/list') return { json: { items: list().map(view), videos: videos() } };
    if (method === 'POST' && pathname === '/fxv/open') return { json: open(body) };
    const m = /^\/fxv\/([^/]+)(?:\/(\w+))?$/.exec(pathname); if (!m) return null;
    const id = decodeURIComponent(m[1]), act = m[2] || '', s = read(id);
    if (method === 'GET' && !act) return { json: view(s) };
    if (method !== 'POST') return null;
    if (act === 'stop') { const j = jobs.get(id); if (j) { j.ctrl.aborted = true; try { j.ctrl.child?.kill('SIGTERM'); } catch {} } return { json: { ok: true } }; }
    if (act === 'prepare') { if (!exists(s.src)) throw bad('원본 영상 파일이 없어졌어요.', 404); prepare(s); return { json: view(read(id)) }; }
    if (act === 'save') { ready(s); return { json: view(patch(id, { list: fxvClean(body.list, s) })) }; }
    if (act === 'render') { ready(s); render(body.list ? patch(id, { list: fxvClean(body.list, s) }) : s); return { json: view(read(id)) }; }
    if (act === 'find') { const v = ready(s); return { json: await one(async () => ({ moves: (await findMoments(v.base, v.L, v.d, null, path.join(root, id, '장면'), quiet, { t0: 0.3 })).map(({ t, ...x }) => ({ f: Math.round(t * FXV_FPS), ...x })) })) }; }
    if (act === 'look') { const v = ready(s), f = Math.min(s.frames - 12, Math.max(0, Math.round(+body.f || 0))), rel = `장면/f_${f}.jpg`;
      return { json: await one(async () => ({ f, pic: rel, hold: MOVE_HOLD, ...(await lookMoment(v.base, v.L, f / FXV_FPS, path.join(root, id, rel), quiet, { pts: pts(body), until: v.d })) })) }; }
    if (act === 'preview') { const v = ready(s), x = fxvClean([body.move], s)[0]; if (!x) throw bad('칠할 선수가 없어요.');
      return { json: await one(async () => { await drawMove({ ...x, t: cutOf(x.f) }, { base: v.base, L: v.L, subs: '', out: path.join(root, id, '미리보기.mp4') }, quiet); return { path: '미리보기.mp4', at: Date.now() }; }) }; }
    return null;
  }
  return { route, dirOf, anyRunning: () => jobs.size > 0 || busy, shutdown() { for (const j of jobs.values()) { j.ctrl.aborted = true; try { j.ctrl.child?.kill('SIGTERM'); } catch {} } } };
}
