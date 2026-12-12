// Runs inside the installed Gemini CLI's own SDK; credentials never leave its auth client.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const core = process.argv[2];
try {
  const load = p => import(pathToFileURL(path.join(core, p)).href);
  const [{ getOauthClient }, { CodeAssistServer }, { AuthType }] = await Promise.all([load('code_assist/oauth2.js'), load('code_assist/server.js'), load('core/contentGenerator.js')]);
  const client = await getOauthClient(AuthType.LOGIN_WITH_GOOGLE, {
    getProxy: () => undefined,
    // Refuse interactive login. Never opens a browser or starts a new authentication flow.
    isBrowserLaunchSuppressed: () => { throw new Error('Gemini CLI에 먼저 로그인해 주세요.'); },
  });
  const server = new CodeAssistServer(client, undefined);
  const user = await server.loadCodeAssist({ metadata: { ideType: 'IDE_UNSPECIFIED', platform: 'PLATFORM_UNSPECIFIED', pluginType: 'GEMINI' } });
  const project = user.cloudaicompanionProject;
  if (!project || typeof project !== 'string') throw new Error('Gemini CLI 계정 프로젝트를 조회하지 못했어요.');
  console.log(JSON.stringify(await server.retrieveUserQuota({ project })));
  process.exit(0);
} catch (e) { console.log(JSON.stringify({ error: String(e.message).slice(0, 180) })); process.exit(1); }
