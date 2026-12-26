import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { once } from 'node:events';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';

test('local configuration accepts loopback and rejects a public listener', () => {
  for (const host of ['127.0.0.1', '::1', 'localhost']) {
    assert.equal(loadConfig({host}).host, host);
  }
  for (const host of ['0.0.0.0', '::', '192.168.1.10', 'example.org']) {
    assert.throws(() => loadConfig({host}), /HOST/);
  }
});

test('local HTTP boundary and compatibility headers use an isolated account stub', async (t) => {
  const config = loadConfig({host:'127.0.0.1', port:0});
  let creations = 0;
  const store = { createAccount: input => ({...input, id:String(++creations)}) };
  const manager = {getActivity: () => null};
  const server = createServer(createApp({store, manager, config}));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const port = server.address().port;
  const call = (headers, write=false) => new Promise((resolve,reject) => {
    const req = request({
      hostname:'127.0.0.1', port, method:write?'POST':'GET',
      path:write?'/api/accounts':'/api/health',
      headers:{'Content-Type':'application/json', ...headers}
    }, res => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { text += chunk; });
      res.on('end', () => resolve({status:res.statusCode, body:JSON.parse(text)}));
    });
    req.on('error', reject);
    req.end(write ? JSON.stringify({name:'演示账号',platform:'douyin'}) : undefined);
  });
  assert.equal((await call({})).body.name,'矩阵工坊');
  assert.equal((await call({Host:'example.org'})).status,403);
  assert.equal((await call({Origin:'https://example.org'})).status,403);
  assert.equal((await call({},true)).body.error.code,'CSRF_HEADER_REQUIRED');
  assert.equal((await call({Origin:'null','X-FlowDeck-Request':'1'},true)).status,403);
  assert.equal(creations,0);
  for (const header of ['X-FlowDeck-Request','X-DouFlow-Request']) {
    const res = await call({Origin:'http://127.0.0.1:'+port,[header]:'1'},true);
    assert.equal(res.status,201);
  }
  assert.equal(creations,2);
});