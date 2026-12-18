const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const source = fs.readFileSync(require.resolve('../js/ui/super-snapshot.js'), 'utf8');

function fixture() {
  let now = 1000;
  const context = {
    Date: {now: () => now},
    localStorage: {
      getItem(key) {return this[key];},
      setItem(key, value) {this[key] = value;}
    }
  };
  vm.runInNewContext(source, context);
  return {api:context.SuperSnapshot, context, clock(t){now=t;}};
}

const row = {symbol:'EDENUSDT',tf:'1m',readyToEnter:true,ensembleScore:92,
  scores:{E1:82,E2:0,E3:92},plan:{entry:3},privateKey:'private'};
test('Super Painel mantém a ordem e limita a cópia a cinco análises locais', () => {
  const {api,context} = fixture();
  api.publish(Array.from({length:7},(_,i)=>({...row,symbol:'TOKEN'+i+'USDT'})));
  const rows = api.read();
  assert.equal(rows.length,5);
  assert.equal(rows[4].symbol,'TOKEN4USDT');
  assert.equal(rows[0].scores[1],0);
  assert.equal(rows[0].status,'Gatilho local');
  assert.doesNotMatch(context.localStorage[api.key],/private|plan|readyToEnter/);
  api.publish([]);
  assert.equal(api.read().length,0);
});
test('Descarta dados vencidos, futuros, inválidos ou indisponíveis', () => {
  const {api,clock,context} = fixture();
  api.publish([row,{...row,tf:'x'},{...row,symbol:'<tag>'}]);
  assert.equal(api.read().length,1);
  clock(999);
  assert.equal(api.read().length,0);
  clock(121000);
  assert.equal(api.read().length,0);
  context.localStorage[api.key] = '{';
  assert.equal(api.read().length,0);
  delete context.localStorage;
  api.publish([row]);
  assert.equal(api.read().length,0);
});
