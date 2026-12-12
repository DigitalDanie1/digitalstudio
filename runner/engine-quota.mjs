// Antigravity CLI 1.5.22+ reads subscription quota without a model turn.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

export async function readGeminiQuota(bin) {
  try {
    const { stdout } = await promisify(execFile)(bin, ['usage', '--json'], {
      timeout: 15000, env: { ...process.env, GEMINI_API_KEY: undefined, GOOGLE_API_KEY: undefined }
    });
    return JSON.parse(stdout);
  } catch (err) {
    if (err.killed) throw new Error('Antigravity 한도 조회 시간 초과');
    if (/login|sign in|authenticate/i.test(err.stderr || '')) throw new Error('터미널에서 agy login으로 로그인해 주세요.');
    throw new Error('Antigravity 한도 조회 실패 · 터미널에서 agy usage를 확인해 주세요.');
  }
}
