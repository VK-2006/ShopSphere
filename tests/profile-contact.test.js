const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const bcrypt=require('bcryptjs');
const {User,Session,Contact,Otp}=require('../backend/models');
const {accessToken,publicUser}=require('../backend/utils');
const app=require('../backend/server');
process.env.JWT_SECRET='local-test-not-a-production-secret-123456789';
let server,base,currentRole='customer',profileChange,contactEntry,revoked,passwordFilter,otpRevoked;
const account={_id:'507f1f77bcf86cd799439011',id:'507f1f77bcf86cd799439011',name:'Test User',email:'test@example.com',theme:'light',createdAt:new Date(),phone:'',address:''};
const originals={Otp:{updateMany:Otp.updateMany},User:{findById:User.findById,findByIdAndUpdate:User.findByIdAndUpdate,updateOne:User.updateOne},Session:{findOne:Session.findOne,deleteMany:Session.deleteMany},Contact:{create:Contact.create,find:Contact.find,countDocuments:Contact.countDocuments,findByIdAndUpdate:Contact.findByIdAndUpdate}};
const session={_id:'507f1f77bcf86cd799439012'};
let token;
before(async()=>{
  account.password=await bcrypt.hash('old-password-test',4);
  token=accessToken(account,session);
  Session.findOne=async()=>session;
  Session.deleteMany=async(filter)=>{revoked=filter;return{deletedCount:2}};
  Otp.updateMany=async(filter,update)=>{otpRevoked={filter,update};return{modifiedCount:1}};
  User.findById=()=>{const user={...account,role:currentRole};const q=Promise.resolve(user);q.select=()=>q;return q};
  User.findByIdAndUpdate=async(id,change)=>{assert.equal(id,account.id);profileChange=change.$set;return {...account,...profileChange,role:currentRole}};
  User.updateOne=async(filter,update)=>{passwordFilter=filter;assert.ok(await bcrypt.compare('new-password-test',update.$set.password));return{modifiedCount:1}};
  Contact.create=async(data)=>{contactEntry=data;return{_id:'507f1f77bcf86cd799439013',...data}};
  Contact.find=()=>{const q={sort:()=>q,skip:()=>q,limit:()=>q,lean:async()=>[{...contactEntry,_id:'507f1f77bcf86cd799439013',status:'new'}]};return q};
  Contact.countDocuments=async()=>1;
  Contact.findByIdAndUpdate=async(_id,change)=>change.$set;
  await new Promise(resolve=>{server=app.listen(0,'127.0.0.1',resolve)});base='http://127.0.0.1:'+server.address().port;
});
after(async()=>{for(const [model,methods] of [[Otp,originals.Otp],[User,originals.User],[Session,originals.Session],[Contact,originals.Contact]])Object.assign(model,methods);await new Promise(resolve=>server.close(resolve))});
async function request(path,method='GET',body,authenticated=false){return fetch(base+'/api'+path,{method,headers:{'Content-Type':'application/json',...(authenticated?{Authorization:'Bearer '+token}:{})},...(body?{body:JSON.stringify(body)}:{})})}
test('profile and contact sections are present on the storefront',async()=>{const r=await fetch(base);const html=await r.text();for(const id of ['profile','about','contact','profile-form','password-form','contact-form','support-list'])assert.match(html,new RegExp('id="'+id+'"'));});
test('profile and password updates require authentication',async()=>{for(const p of ['/auth/profile','/auth/password'])assert.equal((await request(p,'PATCH',{})).status,401)});
test('profile updates allow only personal details, not email, role or password',async()=>{
  const r=await request('/auth/profile','PATCH',{name:' Updated ',phone:'+91 1234567890',address:'A sample address',email:'fake@example.com',role:'admin',password:'bad'},true);
  assert.equal(r.status,200);assert.deepEqual(profileChange,{name:'Updated',phone:'+91 1234567890',address:'A sample address'});const data=await r.json();assert.equal(data.email,account.email);assert.equal(data.role,'customer');assert.equal(data.password,undefined);assert.equal(r.headers.get('cache-control'),'no-store');
  assert.equal((await request('/auth/profile','PATCH',{name:'A',phone:'not a number'},true)).status,400);
  assert.equal(publicUser(account).password,undefined);
});
test('password change verifies current password, hashes replacement and revokes sessions',async()=>{
  let r=await request('/auth/password','PATCH',{currentPassword:'wrong-password',newPassword:'new-password-test'},true);assert.equal(r.status,400);
  r=await request('/auth/password','PATCH',{currentPassword:'old-password-test',newPassword:'new-password-test'},true);
  assert.equal(r.status,200);assert.equal(passwordFilter.password,account.password);assert.deepEqual(revoked,{user:account.id});assert.deepEqual(otpRevoked,{filter:{user:account.id,purpose:'login'},update:{$set:{consumed:true}}});assert.match(r.headers.get('set-cookie'),/refresh=/);
});
test('guest can submit a valid contact message and receives a reference only',async()=>{
  const r=await request('/contact','POST',{name:' Test Sender ',email:'SENDER@example.com',topic:'Feedback',message:' Test support message. ',status:'resolved'});
  assert.equal(r.status,201);assert.deepEqual(contactEntry,{name:'Test Sender',email:'sender@example.com',topic:'Feedback',message:'Test support message.'});assert.deepEqual(Object.keys(await r.json()).sort(),['message','reference']);
  assert.equal((await request('/contact','POST',{name:'A',email:'bad',topic:'Other',message:'short'})).status,400);
});
test('support inbox and status updates are admin only',async()=>{
  assert.equal((await request('/admin/contact')).status,401);
  assert.equal((await request('/admin/contact','GET',undefined,true)).status,403);
  currentRole='admin';
  try{const r=await request('/admin/contact','GET',undefined,true);assert.equal(r.status,200);assert.equal((await r.json()).total,1);assert.equal((await request('/admin/contact/507f1f77bcf86cd799439013','PATCH',{status:'resolved'},true)).status,200);assert.equal((await request('/admin/contact/507f1f77bcf86cd799439013','PATCH',{status:'bad'},true)).status,400)}finally{currentRole='customer'}
});
