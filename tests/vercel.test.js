const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const app=require('../index');
let server,base;
before(async()=>{delete process.env.MONGO_URI;delete process.env.JWT_SECRET;await new Promise(resolve=>{server=app.listen(0,'127.0.0.1',resolve)});base='http://127.0.0.1:'+server.address().port});
after(()=>new Promise(resolve=>server.close(resolve)));
test('Vercel entry point provides a liveness check',async()=>{const r=await fetch(base+'/healthz');assert.equal(r.status,200);assert.equal((await r.json()).status,'ok')});
test('API fails safely without configured cloud credentials',async()=>{const r=await fetch(base+'/api/products');assert.equal(r.status,503);assert.match((await r.json()).message,/Database unavailable/)});
test('cloud entry point rejects cross-site write before DB connection',async()=>{const r=await fetch(base+'/api/auth/logout',{method:'POST',headers:{'Sec-Fetch-Site':'cross-site'}});assert.equal(r.status,403)});
