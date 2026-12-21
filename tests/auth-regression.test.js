const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
process.env.VERCEL='1';
const app=require('../backend/server');
let server,base;
before(async()=>{await new Promise(resolve=>{server=app.listen(0,'127.0.0.1',resolve)});base='http://127.0.0.1:'+server.address().port});
after(()=>new Promise(resolve=>server.close(resolve)));
test('trusts only Vercel immediate proxy, keeps independent client rate limits',async()=>{
  assert.equal(app.get('trust proxy'),1);
  const request=ip=>fetch(base+'/api/auth/config',{headers:{'X-Forwarded-For':ip}});
  const a=await request('192.0.2.1'),b=await request('192.0.2.1'),c=await request('192.0.2.2');
  assert.equal(a.status,200);
  assert.equal(Number(a.headers.get('ratelimit-remaining'))-1,Number(b.headers.get('ratelimit-remaining')));
  assert.equal(a.headers.get('ratelimit-remaining'),c.headers.get('ratelimit-remaining'));
});
test('auth config tells guest browser whether a refresh cookie exists without exposing the cookie',async()=>{
  const a=await fetch(base+'/api/auth/config');
  assert.equal((await a.json()).sessionPresent,false);
  const b=await fetch(base+'/api/auth/config',{headers:{Cookie:'refresh=opaque-test-value'}});
  const body=await b.json();
  assert.equal(body.sessionPresent,true);assert.ok(!JSON.stringify(body).includes('opaque-test-value'));
});
test('malformed authentication requests return controlled JSON errors',async()=>{
  for(const endpoint of ['register','login','verify-otp','resend-otp']){
    const r=await fetch(base+'/api/auth/'+endpoint,{method:'POST'});
    assert.ok([400,401,503].includes(r.status));assert.equal(typeof (await r.json()).message,'string');
  }
});
