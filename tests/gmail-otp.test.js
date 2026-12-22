const {test,beforeEach,afterEach}=require('node:test');
const assert=require('node:assert/strict');
const nodemailer=require('nodemailer');
const {Otp}=require('../backend/models');
const otp=require('../backend/otp');
const keys=['OTP_PROVIDER','OTP_REQUIRED','GMAIL_USER','GMAIL_APP_PASSWORD','RESEND_API_KEY','OTP_FROM_EMAIL','JWT_SECRET'];
let savedEnv;
beforeEach(()=>{savedEnv=Object.fromEntries(keys.map(k=>[k,process.env[k]]));for(const key of keys)delete process.env[key];process.env.JWT_SECRET='local-only-test-secret-for-gmail-otp-0123456789'});
afterEach(()=>{for(const key of keys){if(savedEnv[key]===undefined)delete process.env[key];else process.env[key]=savedEnv[key]}});
test('Gmail selection is automatic, explicit selection wins, invalid settings fail closed',()=>{
  assert.equal(otp.required(),false);assert.equal(otp.configured(),false);
  process.env.RESEND_API_KEY='test-resend';process.env.OTP_FROM_EMAIL='ShopSphere <onboarding@resend.dev>';
  assert.equal(otp.deliveryMode(),'resend-test');
  process.env.GMAIL_USER='sender@gmail.com';
  assert.equal(otp.required(),true);assert.equal(otp.configured(),false);
  process.env.GMAIL_APP_PASSWORD='abcd efgh ijkl mnop';
  assert.equal(otp.configured(),true);assert.equal(otp.deliveryMode(),'gmail');
  process.env.OTP_PROVIDER='resend';assert.equal(otp.deliveryMode(),'resend-test');
  process.env.OTP_PROVIDER='unexpected';assert.equal(otp.required(),true);assert.equal(otp.configured(),false);
});
test('Gmail delivery awaits SMTP, hashes OTP, and invalidates failed sends',async()=>{
  process.env.OTP_PROVIDER='gmail';process.env.GMAIL_USER='sender@gmail.com';process.env.GMAIL_APP_PASSWORD='abcd efgh ijkl mnop';
  let stored,mail,accepted=false,fail=false,options,transportCount=0;
  const orig={createTransport:nodemailer.createTransport,findOneAndUpdate:Otp.findOneAndUpdate,updateOne:Otp.updateOne};
  nodemailer.createTransport=config=>{options=config;transportCount++;return{async sendMail(message){mail=message;if(fail)throw Object.assign(new Error('secret SMTP diagnostic'),{code:'EAUTH'});await new Promise(r=>setTimeout(r,10));accepted=true;return{accepted:[message.to]}}}};
  Otp.findOneAndUpdate=async(filter,update)=>{stored={_id:filter._id,...update.$set};return stored};
  Otp.updateOne=async(filter,update)=>{assert.equal(filter.challenge,stored.challenge);Object.assign(stored,update.$set)};
  try{
    const result=await otp.issue({email:'recipient@example.com',purpose:'login',user:'example'});
    assert.equal(accepted,true);assert.equal(result.otpRequired,true);
    assert.equal(options.host,'smtp.gmail.com');assert.equal(options.port,465);assert.equal(options.secure,true);assert.equal(options.auth.pass,'abcdefghijklmnop');
    assert.equal(mail.from.address,'sender@gmail.com');assert.equal(mail.to,'recipient@example.com');
    const code=mail.text.match(/\b\d{6}\b/)[0];assert.equal(stored.digest,otp.digest(result.challenge,code));assert.equal(result.code,undefined);assert.equal(stored.code,undefined);
    fail=true;await assert.rejects(()=>otp.issue({email:'another@example.com',purpose:'login',user:'example'}),{status:503});
    assert.equal(stored.consumed,true);assert.equal(transportCount,1);
  }finally{nodemailer.createTransport=orig.createTransport;Otp.findOneAndUpdate=orig.findOneAndUpdate;Otp.updateOne=orig.updateOne}
});
test('missing SMTP credentials do not silently allow an unverified authentication flow',async()=>{
  process.env.OTP_PROVIDER='gmail';process.env.OTP_REQUIRED='true';
  assert.equal(otp.required(),true);assert.equal(otp.deliveryMode(),'unconfigured');
  await assert.rejects(()=>otp.issue({email:'recipient@example.com',purpose:'login'}),{status:503});
});
