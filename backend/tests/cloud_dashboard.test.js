const test=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path'), vm=require('node:vm');
test('public page clears coordinates on expiry or stop and works without AI',()=>{
  const nodes={}, el=id=>nodes[id]??={dataset:{}};
  let people;
  const ctx=vm.createContext({el,map:{setPeople:p=>people=p,node:{classList:{toggle(){}}}},
    fill(){},h(){},clearTimeout(){},setTimeout(){}});
  const src=fs.readFileSync(path.join(__dirname,'../../public/dashboard.js'),'utf8');
  vm.runInContext(src.slice(src.indexOf('const format'),src.indexOf('async function refresh')),ctx);
  const live={sharing:true,targets:[{x:1,y:2,speed:0}],state:'alert',status:'unavailable',tsMs:100};
  ctx.render({live,ageMs:100},0);
  assert.equal(people.length,1);
  assert.match(el('assessment').textContent,/nghi té/);
  ctx.render({live,ageMs:2900},200);
  assert.equal(people.length,0);
  ctx.render({live,ageMs:100},0);
  ctx.render({live:null},0);
  assert.equal(people.length,0);
  assert.equal(el('count').textContent,'—');
});
