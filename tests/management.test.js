const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {Types}=require('mongoose');
const {User,Session,Otp,Message}=require('../backend/models');
const {accessToken}=require('../backend/utils');
const {hash}=require('../backend/utils');
const app=require('../backend/server');
const bcrypt=require('bcryptjs');
process.env.JWT_SECRET='test-only-management-secret-123456789';
const adminId=new Types.ObjectId(),customerId=new Types.ObjectId(),sessionId=new Types.ObjectId();
let server,base,suspended=false,revoked=false,invalidated=false,sessionDeleted=false,pass;
const originals=[ [User,{findById:User.findById,findOne:User.findOne,findOneAndUpdate:User.findOneAndUpdate}], [Session,{findOne:Session.findOne,findOneAndUpdate:Session.findOneAndUpdate,deleteMany:Session.deleteMany,deleteOne:Session.deleteOne}], [Otp,{updateMany:Otp.updateMany}], [Message,{create:Message.create}] ];
const user=which=>({_id:which,id:String(which),name:'Test',email:'test@example.com',role:String(which)===String(adminId)?'admin':'customer',suspended:String(which)===String(customerId)&&suspended,password:pass});
const token=which=>accessToken(user(which),{_id:sessionId});
before(async()=>{
  pass=await bcrypt.hash('correct-password',4);
  User.findById=async id=>user(id);
  User.findOne=()=>({select:async()=>user(customerId)});
  User.findOneAndUpdate=async(filter,update)=>{assert.equal(filter.role,'customer');if(String(filter._id)!==String(customerId))return null;suspended=update.$set.suspended;return user(customerId)};
  Session.findOne=async()=>({_id:sessionId});
  Session.findOneAndUpdate=async()=>({_id:sessionId,user:customerId});
  Session.deleteMany=async filter=>{assert.equal(String(filter.user),String(customerId));revoked=true};
  Session.deleteOne=async()=>{sessionDeleted=true};
  Otp.updateMany=async()=>{invalidated=true};
  Message.create=async m=>({_id:new Types.ObjectId(),createdAt:new Date(),...m});
  await new Promise(resolve=>server=app.listen(0,'127.0.0.1',resolve));base='http://127.0.0.1:'+server.address().port;
});
after(async()=>{for(const [model,methods] of originals)Object.assign(model,methods);await new Promise(resolve=>server.close(resolve))});
const request=(path,method='GET',body,who,headers={})=>fetch(base+'/api'+path,{method,headers:{'Content-Type':'application/json',...(who?{Authorization:'Bearer '+token(who)}:{}),...headers},...(body?{body:JSON.stringify(body)}:{})});
test('admin endpoints require a signed-in administrator',async()=>{
  for(const path of ['/admin/users','/admin/products','/admin/reviews','/admin/messages/'+customerId]){
    assert.equal((await request(path)).status,401);
    assert.equal((await request(path,'GET',null,customerId)).status,403);
  }
});
test('admin suspension revokes sessions and OTP, blocks login and refresh, and can restore',async()=>{
  const path='/admin/users/'+customerId+'/suspension';
  assert.equal((await request(path,'PATCH',{suspended:true,reason:'test reason'},customerId)).status,403);
  assert.equal((await request(path,'PATCH',{suspended:true,reason:'test reason'},adminId)).status,200);
  assert.ok(revoked&&invalidated);
  assert.equal((await request('/auth/me','GET',null,customerId)).status,403);
  assert.equal((await request('/auth/login','POST',{email:'test@example.com',password:'correct-password'})).status,403);
  assert.equal((await request('/auth/refresh','POST',null,null,{Cookie:'refresh=old-test-value'})).status,403);assert.ok(sessionDeleted);
  assert.equal((await request(path,'PATCH',{suspended:false},adminId)).status,200);
  assert.equal((await request('/auth/me','GET',null,customerId)).status,200);
});
test('message sender and owner are assigned by the authenticated backend',async()=>{
  let r=await request('/messages','POST',{body:'Hello support',sender:'admin',user:adminId},customerId);assert.equal(r.status,201);
  const m=await r.json();assert.equal(m.sender,'customer');assert.equal(m.body,'Hello support');
  r=await request('/admin/messages/'+customerId,'POST',{body:'Hello customer',sender:'customer'},adminId);assert.equal(r.status,201);assert.equal((await r.json()).sender,'admin');
});
test('order transitions reject malformed, prototype and unknown status values before database access',async()=>{
  for(const status of ['constructor','__proto__','placed',{},['shipped'],null]){
    const r=await request('/admin/orders/'+customerId,'PATCH',{status},adminId);
    assert.equal(r.status,400);assert.equal((await r.json()).message,'Invalid status');
  }
});
