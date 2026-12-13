import test from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { once } from 'node:events';
import { createAppServer } from '../src/server.mjs';
import { publicAccessConfig } from '../src/utils/public-access.mjs';
import { stage3Config } from '../src/utils/stage3-config.mjs';
import { syntheticPois, enabledTestEnv } from './fixtures/stage3.mjs';
import { syntheticMultipleRoutes } from './fixtures/multiple-routes.mjs';
const origin = 'https://sample.app.lhr.life';
const password = 'synthetic-access-password';
const config = () => publicAccessConfig({ PUBLIC_ORIGIN: origin }, true);
const headers = { Host: 'sample.app.lhr.life', Origin: origin, 'X-Forwarded-Proto': 'https' };

async function usingServer(callback, publicMode = true) {
  const calls = [];
  const server = createAppServer({ access: publicMode ? config() : publicAccessConfig(), config: stage3Config(enabledTestEnv), cooldownMs: 0,
    fetchImpl: async (url, options) => { calls.push({ url, options }); return new Response(JSON.stringify(url.includes('/tmap/pois') ? syntheticPois : syntheticMultipleRoutes)); } });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const send = (path, overrides = {}, body) => new Promise((resolve, reject) => {
    const req = request({ hostname: '127.0.0.1', port: server.address().port, path, method: body === undefined ? 'GET' : 'POST',
      headers: Object.fromEntries(Object.entries({ ...headers, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...overrides }).filter(([,value])=>value!==undefined)) }, response => {
      const chunks=[]; response.on('data', c => chunks.push(c)); response.on('end', () => resolve({ status:response.statusCode, headers:response.headers, text:Buffer.concat(chunks).toString('utf8') }));
    }); req.on('error', reject); req.end(body === undefined ? undefined : JSON.stringify(body));
  });
  try { await callback({ send, calls, server }); }
  finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
}

test('공개 모드는 명시 활성화·HTTPS 출처가 필요하며 이전 암호 설정은 사용하지 않음', () => {
  assert.deepEqual(publicAccessConfig({ PUBLIC_ORIGIN:'bad' }), { enabled:false });
  assert.equal(config().origin, origin); assert.equal(JSON.stringify(config()).includes(password), false);
  for (const value of ['', 'http://example.com', 'https://example.com/path', 'https://user:pass@example.com', 'https://*.example.com', 'https://example.com?x=1', 'https://example.com#x', 'https://example.com:8080']) {
    assert.throws(() => publicAccessConfig({ PUBLIC_ORIGIN:value, PUBLIC_ACCESS_PASSWORD:password }, true));
  }
  for(const value of [undefined,'short','contains spaces password','synthetic:password'])assert.deepEqual(publicAccessConfig({ PUBLIC_ORIGIN:origin, PUBLIC_ACCESS_PASSWORD:value },true),{enabled:true,origin,host:'sample.app.lhr.life'});
});

test('공개 루트·정적 파일·POI는 인증 없이 사용하며 인증 창을 요구하지 않음', () => usingServer(async ({send,calls}) => {
  for(const path of ['/','/app.mjs','/api/places?q=test']){
    const response=await send(path,{ Authorization:undefined }); assert.equal(response.status,200);assert.equal(response.headers['www-authenticate'],undefined);assert.equal(response.headers['cache-control'],'no-store');
  }
  for(const value of ['Bearer anything','Basic !!!'])assert.equal((await send('/',{Authorization:value})).status,200);
  assert.equal(calls.length,1);
}));

test('정확한 공개 Host·Origin만 허용하고 전달 헤더로 우회 불가', () => usingServer(async ({send,calls}) => {
  for(const overrides of [{Host:'evil.example'},{Host:'sample.app.lhr.life.evil.example'},{Origin:'https://evil.example'},{Origin:'http://sample.app.lhr.life'},{Host:'evil.example','X-Forwarded-Host':'sample.app.lhr.life','X-Forwarded-Proto':'https'}, {'Sec-Fetch-Site':'cross-site'}]) {
    assert.equal((await send('/api/places?q=test',overrides)).status,403);
  }
  assert.equal(calls.length,0);
}));

test('공개 주소의 화면·공개 모듈과 루프백 바인딩 유지', () => usingServer(async ({send,server}) => {
  assert.equal(server.address().address,'127.0.0.1');
  for(const path of ['/','/app.mjs','/src/app/route-recommendations.mjs']) {
    const response=await send(path);assert.equal(response.status,200);assert.equal(response.text.includes(password),false);assert.match(response.headers['content-security-policy'],/connect-src 'self'/);assert.equal(response.headers['access-control-allow-origin'],undefined);
  }
}));

test('터널이 Host를 루프백으로 바꿔도 허용된 공개 Origin만 통과', () => usingServer(async ({send}) => {
  assert.equal((await send('/api/places?q=test',{Host:'127.0.0.1:3000'})).status,200);
  assert.equal((await send('/api/places?q=other',{Host:'localhost:3000',Origin:'https://evil.example','X-Forwarded-Host':'sample.app.lhr.life'})).status,403);
}));

test('공개 주소 합성 POI 선택→5개 경로 정렬, Basic 인증정보 외부 전달 없음', () => usingServer(async ({send,calls}) => {
  const search=await send('/api/places?q=synthetic');assert.equal(search.status,200);
  const places=JSON.parse(search.text).places;
  const response=await send('/api/recommendation',{}, {originText:places[0].name,destinationText:places[1].name,originSelectionToken:places[0].selectionToken,destinationSelectionToken:places[1].selectionToken,desiredArrivalDate:'2026-11-16',desiredArrivalTime:'14:00',bufferMinutes:10});
  assert.equal(response.status,200);const result=JSON.parse(response.text);assert.equal(result.targetArrivalDateTime,'2026-11-16T13:50:00+09:00');
  assert.deepEqual(result.recommendations.map(r=>r.providerIndex),[4,3,1,2,0]);assert.equal(result.recommendations[0].displayDepartureDateTime,'2026-11-16T13:25:00+09:00');
  assert.equal(calls.length,2);assert.equal(JSON.parse(calls[1].options.body).count,5);assert.equal('searchDttm' in JSON.parse(calls[1].options.body),false);
  for(const {options} of calls)assert.equal(new Headers(options.headers).has('authorization'),false);
  for(const secret of [password,...Object.values(enabledTestEnv).filter(v=>v.includes('synthetic'))])assert.equal(response.text.includes(secret),false);
}));

test('인증 후에도 비공개 경로·잘못된 본문·선택 토큰 차단 유지', () => usingServer(async ({send,calls}) => {
  for(const path of ['/.env','/AGENTS.md','/docs/test-report.md','/reports/tmap-live-budget.json','/.git/config','/src/server.mjs','/src/utils/public-access.mjs'])assert.equal((await send(path)).status,404);
  assert.equal((await send('/api/recommendation',{}, {padding:'x'.repeat(9000)})).status,413);
  assert.equal((await send('/api/recommendation',{},{})).status,400);assert.equal(calls.length,0);
}));

test('로컬 모드는 공개 설정·암호 없이 유지하고 공개 Host 차단', () => usingServer(async ({send}) => {
  assert.equal((await send('/',{Host:'127.0.0.1:3000',Origin:'http://127.0.0.1:3000',Authorization:''})).status,200);
  assert.equal((await send('/api/places?q=test')).status,403);
},false));

test('localhost.run HTTP는 인증 요구 전에 고정 HTTPS 출처로 이동, 경로·쿼리 유지', () => usingServer(async ({send,calls}) => {
  const response=await send('/?test=1',{'X-Forwarded-Proto':'http',Authorization:''});
  assert.equal(response.status,308);assert.equal(response.headers.location,origin+'/?test=1');
  assert.equal(response.headers['www-authenticate'],undefined);assert.equal(calls.length,0);
}));

test('공개 Host의 누락·복합·잘못된 프로토콜 헤더는 인증 전에 거부', () => usingServer(async ({send,calls}) => {
  for(const value of [undefined, '', 'https,http','ftp'])assert.equal((await send('/',{'X-Forwarded-Proto':value})).status,403);
  assert.equal(calls.length,0);
}));

test('SSH 헤더 주입 옵션 누락의 403을 재현하고 원인 안내, Forwarded로 우회하지 않음', () => usingServer(async ({send,calls}) => {
  for(const extra of [{}, {Forwarded:'proto=https;host=sample.app.lhr.life'}, {'X-Forwarded-Host':'sample.app.lhr.life'}]) {
    const response=await send('/',{...extra,'X-Forwarded-Proto':undefined,Authorization:''});
    assert.equal(response.status,403);
    assert.equal(response.headers['www-authenticate'],undefined);
    assert.equal(response.headers['x-smart-departure-error'],'TUNNEL_PROTOCOL_REQUIRED');
    assert.match(response.text,/--inject-http-proxy-headers/);
    assert.equal(response.text.includes(password),false);
  }
  assert.equal((await send('/',{Authorization:undefined})).status,200);
  assert.equal(calls.length,0);
}));
