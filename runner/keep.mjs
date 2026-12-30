// 지속 모드 (api 184): 도는 중에 누른 수정 예약 · 한도가 풀리는 시각. 판단만 여기, 실행은 server.mjs. 영상 순서는 auto.mjs
export const AUTO_STEPS = ['research', 'download', 'aidraft', 'aicut'];   // 1차 컷이 바뀌는 단계
const MARK_KEYS = ['sfx', 'moves', 'pics', 'grays', 'caps'];

// 'resets 1:40am (Asia/Singapore)' · 'resets Jan 3 at 5pm (…)' → 그 시각 (ms). 못 읽으면 null
export function resetAt(text, now = Date.now()) {
  const m = /resets\s+(?:at\s+)?(?:([A-Z][a-z]{2})[a-z]*\s+(\d{1,2})(?:,|\s+at)?\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)(?:\s*\(([^)]+)\))?/i.exec(String(text || ''));
  if (!m) return null;
  const h = (+m[3] % 12) + (/pm/i.test(m[5]) ? 12 : 0), mi = +(m[4] || 0), opt = { month: 'short', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' };
  let f; try { f = new Intl.DateTimeFormat('en-US', { ...opt, ...(m[6] ? { timeZone: m[6].trim() } : {}) }); } catch { f = new Intl.DateTimeFormat('en-US', opt); }
  const start = Math.ceil(now / 60e3) * 60e3, end = now + (m[1] ? 9 : 1.1) * 864e5;
  for (let t = start; t < end; t += 60e3) {
    if (new Date(t).getUTCMinutes() % 15 !== mi % 15) continue;   // 시차는 15분 단위라 나머지는 볼 필요 없어요
    const p = Object.fromEntries(f.formatToParts(t).map(x => [x.type, x.value]));
    if (+p.hour === h && +p.minute === mi && (!m[1] || (p.month.toLowerCase() === m[1].toLowerCase() && +p.day === +m[2]))) return t;
  }
  return null;
}
// 한도에 걸린 엔진을 언제 다시 부를지: 오류 글 → 엔진이 알려 준 창 → 30분 뒤
export function limitUntil(text, windows, now = Date.now()) {
  const w = (windows || []).filter(x => x && x.usedPercent >= 99 && x.resetsAt > now).map(x => x.resetsAt);
  return Math.max(now + 2 * 60e3, (resetAt(text, now) ?? (w.length ? Math.max(...w) : now + 30 * 60e3)) + 60e3);
}

// ---------- 수정 예약 ----------
const isMarks = b => !!(b.marks && Array.isArray(b.marks.edits)) && stepsOf(b).join() === 'aistyle';
export const stepsOf = b => Array.isArray(b.steps) ? b.steps : [String(b.step || '')];
const SKIP = new Set(['ep', 'queue', 'step', 'steps', 'vtype', 'target', 'brief', 'keyMemo', 'shortLang']);
export const kindOf = b => isMarks(b) ? 'marks' : [stepsOf(b).join('+'), ...Object.keys(b).filter(k => !SKIP.has(k)).sort()].join(':');
export function pendName(b) {
  if (isMarks(b)) { const n = { sfx: '효과음', moves: '예상 동작', pics: '사진', grays: '흑백 장면', caps: '대사' }, l = MARK_KEYS.filter(k => Array.isArray(b.marks[k])).map(k => n[k]); return [...(b.marks.edits.length ? ['동그라미'] : []), ...l].join('·') || '동그라미'; }
  const s = stepsOf(b);
  if (s[0] === 'aistyle') return b.title ? '위 제목' : b.top ? 'TOP 5 글자' : b.mots ? '최종 효과' : b.kimLook ? '제목판 디자인' : b.subClean ? '원본 자막 지우기' : '스타일 입히기';
  return { aisubs: '자막', aibrand: '인트로·아웃트로', aien: '영어판', aithumb: '썸네일', aicheck: '마지막 점검', aiupload: '업로드 글' }[s[0]] || '다시 만들기';
}
// 받을 수 없으면 이유, 받아도 되면 ''. plan = 지금 도는 단계와 그 뒤
export function pendRefuse(body, plan) {
  if (stepsOf(body).some(id => AUTO_STEPS.includes(id))) return '지금 다른 단계가 돌고 있어요. 끝나거나 멈춘 뒤에 눌러 주세요.';
  if (plan.some(id => AUTO_STEPS.includes(id))) return '1차 컷이 바뀌는 중이라 수정을 예약할 수 없어요. 1차 컷이 끝난 뒤에 고쳐 주세요.';
  if (isMarks(body) && body.marks.edits.length && plan.includes('aistyle')) return '스타일을 다시 그리는 중이라 동그라미·사진은 끝난 뒤에 고칠 수 있어요.';
  return '';
}
export function pendAdd(list, body, id, now = Date.now()) {
  const { queue, ...b } = body, kind = kindOf(b), i = list.findIndex(x => x.kind === kind);
  if (i < 0) return [...list, { id, kind, name: pendName(b), at: now, body: b }];
  const old = list[i].body, nb = kind === 'marks' ? { ...old, ...b, marks: { ...old.marks, ...b.marks, edits: b.marks.edits.length ? b.marks.edits : old.marks.edits } } : b;
  return list.map((x, k) => k === i ? { ...x, name: pendName(nb), body: nb } : x);
}
