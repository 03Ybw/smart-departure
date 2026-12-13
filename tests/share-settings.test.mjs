import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { shareSettings, tunnelArguments, registeredOrigin } from '../src/utils/share-settings.mjs';

test('공유 실행은 암호 없이 포트 결정, 이전 PUBLIC_ORIGIN에 종속되지 않음', () => {
  const env = { PUBLIC_ACCESS_PASSWORD:'synthetic-shared-password', PUBLIC_ORIGIN:'https://old.app.lhr.life' };
  assert.deepEqual(shareSettings(env), {port:3001});
  assert.deepEqual(shareSettings({...env,PORT:'3105'}),{port:3105});
  for(const PORT of ['0','-1','65536','bad'])assert.throws(()=>shareSettings({...env,PORT}));
  assert.deepEqual(shareSettings({}),{port:3001});
});

test('필수 SSH 원격 옵션을 셸 해석 없이 전달하여 헤더 누락 회귀 방지', () => {
  const args = tunnelArguments(3001);
  assert.deepEqual(args.slice(-5),['nokey@localhost.run','--','--inject-http-proxy-headers','--output','json']);
  assert.ok(args.includes('80:127.0.0.1:3001'));assert.ok(args.includes('IdentityFile=none'));
  const child=spawnSync(process.execPath,['-e','process.stdout.write(JSON.stringify(process.argv.slice(1)))','--',...args],{encoding:'utf8',windowsHide:true});
  assert.equal(child.status,0);assert.deepEqual(JSON.parse(child.stdout),args);
});

test('SSH 등록 이벤트의 제한된 주소만 채택, 배너·임의 URL·악성 주소 제외', () => {
  const event=address=>JSON.stringify({type:'run.localhost.tunnel.registered',data:{address}});
  assert.equal(registeredOrigin('banner'),null);assert.equal(registeredOrigin('{"type":"notice"}'),null);
  assert.equal(registeredOrigin(event('abc123.app.lhr.life')),'https://abc123.app.lhr.life');
  for(const host of ['evil.example','abc.app.lhr.life.evil.example','user@abc.app.lhr.life','abc.app.lhr.life/path','localhost.run'])assert.throws(()=>registeredOrigin(event(host)));
});

test('기존 서버의 포트가 사용 중이면 SSH 연결 전에 중단하고 기존 서버 보존', async () => {
  const server=createServer();server.listen(0,'127.0.0.1');await once(server,'listening');
  try {
    const child=spawnSync(process.execPath,['scripts/share-localhost.mjs'],{env:{...process.env,PORT:String(server.address().port),PUBLIC_ACCESS_PASSWORD:'synthetic-share-password'},encoding:'utf8',windowsHide:true,timeout:5000});
    assert.equal(child.status,1);assert.match(child.stderr,/포트가 사용 중/);assert.equal(child.stdout.includes('연결 중'),false);assert.equal(server.listening,true);
    assert.equal(child.stderr.includes('synthetic-share-password'),false);
  }finally{await new Promise(resolve=>server.close(resolve));}
});
