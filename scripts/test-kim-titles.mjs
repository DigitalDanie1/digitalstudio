// 김대리 제목판: 제목이 길어도 첫 화면(커지며 시작할 때)부터 끝까지 화면 밖으로 나가지 않아야 해요. node scripts/test-kim-titles.mjs [그림 저장 폴더]
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { kimTitles, KIM_LOOKS } from '../runner/ai.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url)), OUT = process.argv[2] || '';
const CASES = [['1패', '김동현'], ['김동현은 김종국을 어떻게', '쉽게 넘길 수 있었을까?'], ['국가대표가 알려주는 유도 기술의 진짜 비밀 하나', '힘이 아니라 중심을 무너뜨려야 넘어가는 진짜 이유']];
// 글자 너비 어림 (ai.mjs kimWidth 와 따로 계산해서 서로 확인)
const wide = (t, fs, font) => [...t].reduce((w, c) => w + (/[ㄱ-힝]/.test(c) ? 0.84 : c === ' ' ? 0.25 : 0.65), 0) * fs * ({ 'BM Dohyeon': 0.95, NanumMyeongjoExtraBold: 0.97 }[font] || 1);
let n = 0;
for (const look of Object.keys(KIM_LOOKS)) for (const [k, [l1, l2]] of CASES.entries()) {
  const h = kimTitles(470, look, 1.5); h.card(0, 1.5, l1, l2);
  const rows = h.sheet().split('\n').map(x => x.match(/\\an(\d)\\pos\((\d+),(\d+)\)\\fn([^\\]+)\\fs([\d.]+)(.*?)\}([^{]+)$/)).filter(m => m && (l1 + ' ' + l2).includes(m[7]));
  assert.ok(rows.length >= 2, `${look}: 제목 줄이 없어요`);
  for (const m of rows) {
    const x = +m[2], y = +m[3], size = +m[5], s = Math.max(100, ...[...m[6].matchAll(/\\fscx(\d+)/g)].map(q => +q[1])) / 100, w = (wide(m[7], size, m[4]) + m[7].length * +(/\\fsp(\d+)/.exec(m[6])?.[1] || 0)) * s;
    const [l, r] = m[1] === '5' ? [x - w / 2, x + w / 2] : [x, x + w];
    assert.ok(l >= 0 && r <= 1080, `${look} "${m[7]}" 가 화면 밖으로 나가요 (${Math.round(l)}~${Math.round(r)})`);
    assert.ok(y - size * 0.45 >= 0 && y + size * 0.45 <= 470, `${look} "${m[7]}" 가 위아래로 잘려요`); n++;
  }
  if (OUT) {
    const f = path.join(OUT, `${look}-${k}`), pose = f + '.txt', q = p => p.replace(/:/g, '\\:');
    fs.writeFileSync(pose, `0.0000 crop@pose y ${(h.pose ? h.pose(0, 0) : 0) * 336};\n`); fs.writeFileSync(f + '.ass', h.sheet()); fs.writeFileSync(f + '.b.ass', h.backSheet());
    const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', path.join(HERE, '../outputs/assets', h.cut ? 'kim-cut.png' : 'kim-poses.png'), '-filter_complex', `[0:v]${h.filter({ pose: q(pose), frontF: q(f + '.ass'), backF: q(f + '.b.ass') })},select='eq(n,0)+gte(t,1)',scale=540:-1,tile=2x1[v]`, '-map', '[v]', '-frames:v', '1', f + '.png'], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
  }
}
console.log(`김대리 제목판 확인: 디자인 ${Object.keys(KIM_LOOKS).length}개, 글줄 ${n}개 모두 화면 안`);
