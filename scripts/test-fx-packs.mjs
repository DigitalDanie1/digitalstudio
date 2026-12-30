// 이펙트 팩 × 룩 틀 조합이 모두 오류 없이 돌고 길이·크기가 그대로인지 (runner/test.mjs 에서 떼어 동시에 돌려요)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { FFMPEG, probe, run } from '../runner/util.mjs';
import { FX_PACKS, fxVideoFilter, buildFxEvents } from '../runner/steps.mjs';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fx-packs-'));
const fxPlan = { total: 6, width: 1080, height: 1920, title: 'T', clips: [{ start: 0, duration: 2 }, { start: 2, duration: 2, speed: 0.5 }, { start: 4, duration: 2 }],
  lines: [{ i: 0, start: 1, end: 3, text: '이 정책', ko: '이 *정책*', punch: false }, { i: 1, start: 3, end: 4, text: '그 순간', ko: '!그 순간!', punch: true, stamp: { main: '4 : 0' } }, { i: 2, start: 4.5, end: 6, text: '끝', ko: '끝' }] };
try {
  const src6 = path.join(tmp, 'fx-src.mp4');
  await run(FFMPEG, ['-hide_banner', '-nostdin', '-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=1080x1920:rate=30:duration=6', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', src6]);
  // 조합마다 서로 상관없어서 3개씩 동시에 (필터 검사라 압축은 빠르게)
  const combos = FX_PACKS.flatMap(p => [['기본', 1080, 1920], ['배너', 1080, 1480], ['매트', 1080, 970], ['펀치', 1080, 1920], ['가로', 1920, 1080]].map(l => [p, ...l]));
  await Promise.all([0, 1, 2].map(async () => { for (let c; (c = combos.shift());) { const [p, look, W, H] = c;
    const out = path.join(tmp, `fx-${p.id}-${look}.mp4`), f = fxVideoFilter(p, fxPlan, buildFxEvents({ s: { fxTimes: '0:05' } }, fxPlan, p), W, H);
    await run(FFMPEG, ['-hide_banner', '-nostdin', '-y', '-loglevel', 'error', '-i', src6, '-vf', `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1${f ? ',' + f : ''}`, '-an', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', out]);
    const pr = await probe(out); assert.ok(Math.abs(pr.duration - 6) < 0.2 && pr.width === W && pr.height === H, `${p.id} ${look} ${pr.duration} ${pr.width}x${pr.height}`);
  } }));
  console.log(`이펙트 팩 ${FX_PACKS.length}개 × 룩 틀 5개 통과`);
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
