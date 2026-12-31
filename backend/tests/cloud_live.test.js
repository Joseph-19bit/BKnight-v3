const test = require('node:test');
const assert = require('node:assert/strict');
const { createLiveHandler } = require('../cloud/live');

test('Vercel KV environment names work with the Redis integration', async () => {
  let authorization, status;
  const handler = createLiveHandler({ KV_REST_API_URL: 'https://example.com', KV_REST_API_TOKEN: 'test-token' },
    async (_url, options) => {
      authorization = options.headers.Authorization;
      return { ok: true, json: async () => ({ result: null }) };
    });
  const res = { setHeader() {}, status(n) { status = n; return this; }, json() {} };
  await handler({ method: 'GET', headers: {} }, res);
  assert.equal(status, 200);
  assert.equal(authorization, 'Bearer test-token');
});

test('public feed rejects unauthorized writes, strips private fields and expires', async () => {
  let now=1700000000000, stored;
  const key='a'.repeat(32);
  const handler=createLiveHandler({EXHIBITION_TOKEN:key, KV_REST_API_URL:'https://example.com',KV_REST_API_TOKEN:'test'},
    async (_,opts)=>{
      const cmd=JSON.parse(opts.body);
      if(cmd[0]==='EVAL'){
        assert.equal(cmd[3],'opc:radar:live:v2:local');
        assert.match(cmd[1],/'EX',10/);
        if(!stored || JSON.parse(stored).tsMs < Number(cmd[4])) stored=cmd[5];
      }
      return {ok:true,json:async()=>({result:stored})};
    },()=>now);
  async function call(body, token=key){
    let status,data;
    await handler({method:body?'POST':'GET',body,headers:{authorization:'Bearer '+token,'content-type':'application/json'}},
      {setHeader(k,v){if(k==='Cache-Control')assert.equal(v,'no-store')},status(n){status=n;return this},json(d){data=d}});
    return {status,...data};
  }
  const point={x:1,y:2,speed:0}, frame={version:2,sharing:true,tsMs:now,state:'monitoring',status:'unavailable',targets:[{...point,name:'private'}],secret:'private'};
  assert.equal((await call(frame,'wrong')).status,401);
  assert.equal((await call({...frame,targets:Array(4).fill(point)})).status,400);
  assert.equal((await call({...frame,targets:[{...point,x:Infinity}]})).status,400);
  assert.equal((await call(frame)).status,200);
  assert.deepEqual((await call()).live.targets,[point]);
  assert.ok(!stored.includes('private'));
  assert.equal((await call({...frame,tsMs:now-5000})).status,400);
  now+=4000;
  assert.equal((await call({...frame,tsMs:now-3200})).status,200);
  now+=1200;
  const fresh=await call();
  assert.equal(fresh.ageMs,1200);
  assert.equal(fresh.stale,false);
  assert.deepEqual(fresh.live.targets,[point]);
  now+=1800;
  assert.equal((await call()).live,null);
  await call({version:2,sharing:false,tsMs:now});
  await call(frame);
  assert.equal((await call()).live,null);
  assert.equal((await call()).stale,false);
  for(let i=0;i<250;i++) await call();
  assert.equal((await call()).status,429);
  now+=1000;
  assert.equal((await call()).status,200);
});
