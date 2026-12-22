const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const bcrypt=require('bcryptjs');
const {Types}=require('mongoose');
const {User,Session}=require('../backend/models');
const otp=require('../backend/otp');
const app=require('../backend/server');
process.env.JWT_SECRET='test-only-audit-password-secret-123456789';
const id=new Types.ObjectId(),sid=new Types.ObjectId();
let server,base,account,challenge,created=0;
const originals=[[User,{findOne:User.findOne,findById:User.findById}],[Session,{create:Session.create}],[otp,{required:otp.required,issue:otp.issue,verify:otp.verify}]];
before(async()=>{
  account={_id:id,id:String(id),name:'Test member',email:'test@example.com',role:'customer',password:await bcrypt.hash('old-password-test',4)};
  User.findOne=()=>({select:async()=>account});
  User.findById=()=>({select:async()=>account});
  otp.required=()=>true;
  otp.issue=async data=>{challenge=data;return{otpRequired:true,challenge:'test-challenge'}};
  otp.verify=async()=>challenge;
  Session.create=async()=>{created++;return{_id:sid}};
  await new Promise(resolve=>server=app.listen(0,'127.0.0.1',resolve));base='http://127.0.0.1:'+server.address().port+'/api/auth';
});
after(async()=>{for(const [model,methods] of originals)Object.assign(model,methods);await new Promise(resolve=>server.close(resolve))});
const post=(route,body,headers={})=>fetch(base+route,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
test('login OTP is bound to the password version and cannot create a session after a password change',async()=>{
  let r=await post('/login',{email:account.email,password:'old-password-test'});assert.equal(r.status,202);
  assert.match(challenge.loginProof,/^[a-f0-9]{64}$/);assert.notEqual(challenge.loginProof,account.password);
  assert.equal((await r.json()).loginProof,undefined);
  r=await post('/verify-otp',{challenge:'test-challenge',code:'123456'});assert.equal(r.status,200);assert.equal(created,1);
  account={...account,password:await bcrypt.hash('new-password-test',4)};
  r=await post('/verify-otp',{challenge:'test-challenge',code:'123456'});assert.equal(r.status,401);assert.equal(created,1);
  challenge={...challenge,loginProof:undefined};assert.equal((await post('/verify-otp',{})).status,401);
});
test('malformed JSON refresh cookie returns 401 and logout still succeeds',async()=>{
  const headers={Cookie:'refresh='+encodeURIComponent('j:{"unexpected":true}')};
  assert.equal((await post('/refresh',{},headers)).status,401);
  assert.equal((await post('/logout',{},headers)).status,200);
});
