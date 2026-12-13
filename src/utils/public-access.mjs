export function publicAccessConfig(env = {}, enabled = false) {
  if (!enabled) return { enabled: false };
  let url;
  try { url = new URL(env.PUBLIC_ORIGIN); } catch { throw new Error('PUBLIC_ORIGIN에 공개 HTTPS 주소를 설정하세요.'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash
    || url.port || !url.hostname.includes('.') || /[\s*]/.test(env.PUBLIC_ORIGIN)) throw new Error('PUBLIC_ORIGIN은 경로 없는 정확한 HTTPS 출처여야 합니다.');
  return { enabled: true, origin: url.origin, host: url.host };
}

export function allowedRequestOrigin(request, access = { enabled: false }) {
  const host = request.headers.host ?? '';
  const local = /^(?:127\.0\.0\.1|localhost)(?::\d{1,5})?$/.test(host);
  if (!local && !(access.enabled && host === access.host)) return null;
  // Forwarded Host is never trusted. A loopback tunnel may retain or rewrite Host.
  const origin = request.headers.origin;
  if (origin && origin !== (local ? `http://${host}` : access.origin)
    && !(local && access.enabled && origin === access.origin)) return null;
  return local ? `http://${host}` : access.origin;
}

export function authorizePublicRequest(request, response, access) {
  if (!access.enabled) return true;
  if (!allowedRequestOrigin(request, access)) {
    response.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' }); response.end('허용되지 않은 요청 출처입니다.'); return false;
  }
  // Only the explicitly configured loopback SSH tunnel may report the transport.
  // localhost.run overwrites X-Forwarded-Proto; never use it to grant a Host/Origin.
  const peer = request.socket.remoteAddress;
  const localPeer = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(peer);
  const proto = request.headers['x-forwarded-proto'];
  if ((!localPeer) || (proto !== undefined && !['http', 'https'].includes(proto))
    || (request.headers.host === access.host && proto === undefined)) {
    const missing = localPeer && request.headers.host === access.host && proto === undefined;
    response.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8',
      'X-Smart-Departure-Error': missing ? 'TUNNEL_PROTOCOL_REQUIRED' : 'TUNNEL_PROTOCOL_REJECTED' });
    response.end(missing ? '터널의 HTTPS 구분 헤더가 없습니다. SSH 명령에 -- --inject-http-proxy-headers를 포함해 터널을 다시 연결하세요.' : '허용되지 않은 터널 요청입니다.'); return false;
  }
  if (proto === 'http') {
    const path = request.url.startsWith('/') ? request.url : '/';
    response.writeHead(308, { Location: access.origin + path }); response.end(); return false;
  }
  return true;
}
