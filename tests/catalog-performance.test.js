const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {Product}=require('../backend/models');
const app=require('../backend/server');
let server,base;
const orig={find:Product.find,countDocuments:Product.countDocuments};
let filterSeen,orderSeen;
before(async()=>{
  Product.find=filter=>{
    filterSeen=filter;
    const chain={select:()=>chain,sort:order=>{orderSeen=order;return chain},skip:()=>chain,limit:()=>chain,lean:async()=>[{sku:'SS-DEMO-001',name:'Example',pricePaise:100,stock:2,active:true}]};
    return chain;
  };
  Product.countDocuments=async()=>324;
  await new Promise(resolve=>{server=app.listen(0,'127.0.0.1',resolve)});base='http://127.0.0.1:'+server.address().port;
});
after(async()=>{Object.assign(Product,orig);await new Promise(resolve=>server.close(resolve))});
test('public product pages are briefly cacheable and still return pagination',async()=>{
  const response=await fetch(base+'/api/products?page=2&category=Fashion');
  assert.equal(response.status,200);
  assert.match(response.headers.get('vercel-cdn-cache-control'),/s-maxage=30/);
  assert.equal(response.headers.get('cache-control'),'public, max-age=5');
  assert.deepEqual(filterSeen,{active:true,category:'Fashion'});
  assert.deepEqual(orderSeen,{createdAt:-1,_id:-1});
  const data=await response.json();assert.equal(data.page,2);assert.equal(data.pages,27);assert.equal(data.total,324);
});
test('search, authenticated or explicit fresh product reads remain uncached',async()=>{
  for(const [path,headers] of [['/api/products?search=tee',{}],['/api/products?fresh=1',{}],['/api/products',{Authorization:'Bearer test'}]]){
    const r=await fetch(base+path,{headers});assert.equal(r.headers.get('cache-control'),'no-store');assert.equal(r.headers.get('vercel-cdn-cache-control'),null);
  }
});
test('auth endpoint stays private and no-store',async()=>{
  const r=await fetch(base+'/api/auth/config');assert.equal(r.headers.get('cache-control'),'no-store');assert.equal(r.headers.get('vercel-cdn-cache-control'),null);
});
test('out-of-range catalog pagination returns a real page rather than a dead end',async()=>{
  const response=await fetch(base+'/api/products?page=999');
  assert.equal(response.status,200);const data=await response.json();assert.equal(data.page,27);assert.equal(data.pages,27);assert.equal(data.total,324);
});
