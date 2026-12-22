const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const {paginated}=require('../backend/utils');

test('pagination reads the requested page once on normal requests',async()=>{
  const reads=[];const result=await paginated(2,12,async n=>{reads.push(n);return ['item']},async()=>27);
  assert.deepEqual(reads,[2]);assert.deepEqual(result,{rows:['item'],total:27,page:2,pages:3});
});
test('pagination recovers to the last valid page after deletion, or page one when empty',async()=>{
  const reads=[];const read=async n=>{reads.push(n);return n===2?['last']:[]};
  assert.deepEqual(await paginated(4,12,read,async()=>13),{rows:['last'],total:13,page:2,pages:2});
  assert.deepEqual(reads,[4,2]);reads.length=0;
  assert.deepEqual(await paginated(4,12,read,async()=>0),{rows:[],total:0,page:1,pages:1});assert.deepEqual(reads,[4]);
});
const source=fs.readFileSync('public/app.js','utf8');
const apiSource=source.slice(source.indexOf('async function api('),source.indexOf('const publicViews='));
const response=(status,data)=>({status,ok:status>=200&&status<300,json:async()=>data});
function client(overrides={}){
  const state={accountEpoch:1,token:'account-A',user:{id:'A'},signingOut:false,calls:0,cleared:0,wantedView:'catalog',document:{querySelector:()=>({id:'profile'})},clearAccount(){state.cleared++;state.accountEpoch++;state.token='';state.user=null},switchAuth(){},show(){},...overrides};
  const context=vm.createContext(state);vm.runInContext(apiSource,context);return state;
}
test('expired authenticated write cannot replay under a different account after refresh',async()=>{
  const c=client();c.request=async()=>{c.calls++;return response(401,{message:'Expired'})};c.refresh=async()=>{c.token='account-B';c.user={id:'B'};c.accountEpoch++};
  await assert.rejects(c.api('/cart/item/add',{method:'POST',body:{quantity:1}}),/session changed/);assert.equal(c.calls,1);
});
test('same-account refresh retries once with the new access token',async()=>{
  const c=client();const tokens=[];c.request=async(_url,opts)=>{tokens.push(opts.headers.Authorization);return tokens.length===1?response(401,{}):response(200,{ok:true})};c.refresh=async()=>{c.token='refreshed-A'};
  assert.equal((await c.api('/cart')).ok,true);assert.deepEqual(tokens,['Bearer account-A','Bearer refreshed-A']);
});
test('refresh rejection for suspended account clears local private state',async()=>{
  const c=client();c.request=async()=>response(401,{});c.refresh=async()=>{throw Object.assign(new Error('Your account is suspended. Contact support.'),{status:403})};
  await assert.rejects(c.api('/cart'),/suspended/);assert.equal(c.cleared,1);assert.equal(c.user,null);
});
test('late request response after logout is rejected instead of rendering stale account data',async()=>{
  const c=client();c.request=async()=>{c.accountEpoch++;c.user=null;c.token='';return response(200,{private:'old account'})};
  await assert.rejects(c.api('/orders'),/session changed/);
});
test('all literal frontend DOM IDs refer to real unique HTML elements',()=>{
  const html=fs.readFileSync('public/index.html','utf8');const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);const set=new Set(ids);assert.equal(ids.length,set.size);
  for(const m of source.matchAll(/\$\('([^']+)'\)/g))assert.ok(set.has(m[1]),'Missing '+m[1]);
});

test('all local HTML and CSS image, video, style and script references exist',()=>{
  const path=require('node:path');
  for(const file of ['index.html','style.css','premium.css','mobile.css']){
    const src=fs.readFileSync('public/'+file,'utf8');
    const refs=[...src.matchAll(/url\(\s*["']?([^"')]+)|(?:src|href|poster)="([^"]+)"/g)].map(m=>m[1]||m[2]);
    for(const ref of refs){if(/^(?:#|https?:|data:)/.test(ref)||ref==='/')continue;assert.ok(fs.existsSync(path.join('public',ref.split('?')[0])),file+' missing '+ref)}
  }
});

test('request works in browsers without AbortSignal.timeout, including public catalog requests',async()=>{
  const code=source.slice(source.indexOf('let progressTimer;'),source.indexOf('// Every seeded SKU'));
  let signal;
  const c=vm.createContext({requests:0,AbortSignal:{},AbortController,setTimeout,clearTimeout,fetch:async(_url,options)=>{signal=options.signal;return {ok:true}}});
  vm.runInContext(code,c);
  assert.equal((await c.request('/api/products',{credentials:'omit'},true)).ok,true);
  assert.ok(signal instanceof AbortSignal);assert.equal(signal.aborted,false);
  assert.doesNotMatch(source.slice(source.indexOf('async function loadCatalog('),source.indexOf('function renderCatalog(')),/AbortSignal\.timeout/);
});
test('theme selection remains consistent even when storage reads or writes are blocked',async()=>{
  let updates=0;
  const c=vm.createContext({user:null,localStorage:{getItem(){return 'dark'},setItem(){throw Error('storage unavailable')}},updateUI(){updates++}});
  vm.runInContext(source.slice(source.indexOf('let guestTheme;'),source.indexOf('function updateUI()')),c);
  vm.runInContext(source.slice(source.indexOf('async function setTheme('),source.indexOf("$('profile-light').onclick")),c);
  assert.equal(c.getGuestTheme(),'dark');await c.setTheme('light');assert.equal(c.getGuestTheme(),'light');assert.equal(updates,1);
});
test('cart decrement recovers to available stock rather than submitting an invalid quantity',()=>{
  const c=vm.createContext({});
  vm.runInContext(source.slice(source.indexOf('function cartDecreaseQuantity('),source.indexOf('async function cart()')),c);
  assert.equal(c.cartDecreaseQuantity(8,3),3);
  assert.equal(c.cartDecreaseQuantity(3,10),2);
  assert.equal(c.cartDecreaseQuantity(1,5),0);
  assert.equal(c.cartDecreaseQuantity(5,0),0);
});
