// 전체 검사를 동시에: npm test   (하나만: node scripts/test-all.mjs mots runner)
// scripts/test-*.mjs 는 새로 만들면 저절로 들어와요. 여기에 이름을 적을 필요 없어요.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// 원래 npm test 에 없던, 오래 걸리거나 따로 돌리는 것
const MANUAL = { 'brand-styles': '영상 스타일 전부 그리기, 1분 넘음', longform: '롱폼 그리기, 1분 넘음', 'asia-palette': '초록 상자 검사가 지금 안 맞음, 따로 고쳐야 함' };
const ARGS = { 'talk-card': ['--no-render'] }, only = process.argv.slice(2);
const names = fs.readdirSync(path.join(ROOT, 'scripts')).map(f => /^test-(.+)\.mjs$/.exec(f)?.[1]).filter(n => n && n !== 'all');
const jobs = [['runner', 'runner', ['test.mjs']], ['check', '.', ['scripts/check.mjs']], ...names.map(n => [n, '.', [`scripts/test-${n}.mjs`, ...(ARGS[n] || [])]])].filter(j => only.length ? only.includes(j[0]) : !MANUAL[j[0]]);
for (const n of only) if (!jobs.some(j => j[0] === n)) { console.error('그런 검사가 없어요: ' + n); process.exit(1); }
const t0 = Date.now(), secs = t => ((Date.now() - t) / 1000).toFixed(0) + '초', kids = new Set(), bad = [], left = [...jobs];
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { for (const k of kids) k.kill(s); process.exit(1); });
const one = ([name, cwd, args]) => new Promise(done => {
  const t = Date.now(), k = spawn(process.execPath, args, { cwd: path.join(ROOT, cwd), stdio: ['ignore', 'pipe', 'pipe'] }); let out = ''; kids.add(k);
  for (const s of [k.stdout, k.stderr]) s.on('data', d => { out += d; });
  k.on('error', e => { out += e.message; });
  k.on('close', c => { kids.delete(k); console.log(`  ${c === 0 ? 'ok' : 'XX'}  ${name} ${secs(t)}`); if (c !== 0) bad.push([name, out]); done(); });
});
// 영상 그리기가 겹치면 맥이 버벅여서 한꺼번에 3개까지
const n = Math.max(1, Math.min(3, Math.floor(os.cpus().length / 3)));
await Promise.all(Array.from({ length: n }, async () => { while (left.length) await one(left.shift()); }));
for (const [name, out] of bad) console.log(`\n───── ${name} 실패 ─────\n${out.trim().split('\n').slice(-25).join('\n')}`);
console.log(bad.length ? `\n검사 실패 ${bad.length}개: ${bad.map(b => b[0]).join(', ')}` : `\n모든 검사 통과 (${jobs.length}개, ${secs(t0)})`);
process.exit(bad.length ? 1 : 0);
