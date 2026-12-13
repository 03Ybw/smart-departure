export function shareSettings(env) {
  const portText = env.PORT ?? '3001';
  if (!/^[1-9]\d{0,4}$/.test(portText) || Number(portText) > 65535) throw new Error('PORT는 1~65535여야 합니다.');
  return { port: Number(portText) };
}

export function tunnelArguments(port) {
  return ['-T', '-o', 'ExitOnForwardFailure=yes', '-o', 'ServerAliveInterval=30', '-o', 'IdentitiesOnly=yes', '-o', 'IdentityFile=none',
    '-R', `80:127.0.0.1:${port}`, 'nokey@localhost.run', '--', '--inject-http-proxy-headers', '--output', 'json'];
}

export function registeredOrigin(line) {
  let event;
  try { event = JSON.parse(line); } catch { return null; }
  if (event.type !== 'run.localhost.tunnel.registered') return null;
  const address = event.data?.address;
  if (typeof address !== 'string' || !/^[a-z0-9]+(?:[.-][a-z0-9]+)*\.(?:lhr\.life|localhost\.run)$/.test(address)) throw new Error('터널에서 유효한 공개 주소를 받지 못했습니다.');
  return `https://${address}`;
}
