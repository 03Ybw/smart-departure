import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { shareSettings, tunnelArguments, registeredOrigin } from '../src/utils/share-settings.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const envPath = new URL('../.env', import.meta.url);
if (existsSync(envPath)) process.loadEnvFile(fileURLToPath(envPath));
let ssh, app, timer, ending = false, origin;
function stop(code = 0) {
  if (ending) return;
  ending = true; clearTimeout(timer);
  ssh?.kill(); app?.kill(); process.exitCode = code;
}
process.on('SIGINT', () => stop()); process.on('SIGTERM', () => stop());
try {
  const { port } = shareSettings(process.env);
  const probe = createServer();
  await new Promise((resolve, reject) => { probe.once('error', reject); probe.listen(port, '127.0.0.1', resolve); });
  await new Promise(resolve => probe.close(resolve));
  console.log('localhost.run 연결 중입니다. SSH 호스트 키 확인이 나오면 공식 지문과 대조하세요. 종료: Ctrl+C');
  ssh = spawn('ssh', tunnelArguments(port), { cwd: root, stdio: ['inherit', 'pipe', 'inherit'], windowsHide: true });
  ssh.on('error', () => { console.error('SSH를 실행할 수 없습니다. ssh -V로 OpenSSH 사용 가능 여부를 확인하세요.'); stop(1); });
  ssh.on('exit', () => { if (!ending) { console.error('SSH 연결이 종료되었습니다. 공개 서버도 종료합니다.'); stop(1); } });
  timer = setTimeout(() => { console.error('공개 주소 수신 시간이 초과되었습니다. SSH 연결·호스트 키 승인을 확인하세요.'); stop(1); }, 60_000);
  let buffer = '';
  ssh.stdout.setEncoding('utf8');
  ssh.stdout.on('data', chunk => {
    if (ending) return;
    buffer += chunk;
    if (buffer.length > 128 * 1024) { console.error('터널 응답을 처리할 수 없습니다.'); stop(1); return; }
    const lines = buffer.split('\n'); buffer = lines.pop();
    for (const line of lines) {
      try {
        const next = registeredOrigin(line.trim());
        if (!next || ending) continue;
        if (origin) { if (next !== origin) { console.error('무료 도메인이 변경되었습니다. npm run share를 다시 실행하세요.'); stop(1); } continue; }
        origin = next; clearTimeout(timer);
        console.log(`공개 주소: ${origin}`);
        console.log('공개 서버 시작 후 위 HTTPS 주소에서 바로 이용할 수 있습니다.');
        app = spawn(process.execPath, ['src/server.mjs', '--public'], { cwd: root,
          env: { ...process.env, PORT: String(port), PUBLIC_ORIGIN: origin }, stdio: 'inherit', windowsHide: true });
        app.on('error', () => { console.error('공개 서버를 실행할 수 없습니다.'); stop(1); });
        app.on('exit', () => { if (!ending) { console.error('공개 서버가 종료되었습니다. SSH도 종료합니다.'); stop(1); } });
      } catch { console.error('공개 주소를 검증할 수 없습니다. 연결을 종료합니다.'); stop(1); }
    }
  });
} catch (error) {
  console.error(error.code === 'EADDRINUSE' ? '포트가 사용 중입니다. 기존 서버와 SSH 터널을 Ctrl+C로 종료한 뒤 다시 실행하세요.'
    : '공유 시작 실패: PORT 설정을 확인하세요.');
  stop(1);
}
