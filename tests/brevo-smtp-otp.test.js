const {test,beforeEach,afterEach}=require('node:test');
const assert=require('node:assert/strict');
const nodemailer=require('nodemailer');
const {Otp}=require('../backend/models');
const otp=require('../backend/otp');
const keys=['OTP_PROVIDER','OTP_REQUIRED','BREVO_SMTP_USER','BREVO_SMTP_KEY','BREVO_API_KEY','BREVO_SENDER_EMAIL','GMAIL_USER','GMAIL_APP_PASSWORD','RESEND_API_KEY','OTP_FROM_EMAIL','JWT_SECRET'];
let saved;
beforeEach(()=>{saved=Object.fromEntries(keys.map(k=>[k,process.env[k]]));for(const k of keys)delete process.env[k];process.env.JWT_SECRET='test-secret-for-brevo-smtp-1234567890'});
afterEach(()=>{for(const k of keys){if(saved[k]===undefined)delete process.env[k];else process.env[k]=saved[k]}});
const configure=()=>Object.assign(process.env,{OTP_PROVIDER:'brevo-smtp',BREVO_SMTP_USER:'example@smtp-brevo.com',BREVO_SMTP_KEY:'mock-smtp-key',BREVO_API_KEY:'mock-api-key',BREVO_SENDER_EMAIL:'verified@example.com'});
test('SMTP provider is separate from existing Brevo API configuration and fails closed',async()=>{
  configure();assert.equal(otp.deliveryMode(),'brevo-smtp');assert.equal(otp.required(),true);
  delete process.env.BREVO_SMTP_KEY;assert.equal(otp.configured(),false);
  await assert.rejects(()=>otp.issue({email:'test@example.com',purpose:'login'}),{status:503});
  process.env.BREVO_SMTP_KEY='mock-smtp-key';process.env.OTP_PROVIDER='brevo';assert.equal(otp.deliveryMode(),'brevo');
  delete process.env.OTP_PROVIDER;assert.equal(otp.deliveryMode(),'brevo-smtp');
});
test('SMTP OTP uses verified sender, dedicated SMTP key, TLS, awaited delivery and hashed code',async()=>{
  configure();let options,mail,stored,mode='ok',transports=0,accepted=false;
  const original={createTransport:nodemailer.createTransport,findOneAndUpdate:Otp.findOneAndUpdate,updateOne:Otp.updateOne,fetch:global.fetch};
  nodemailer.createTransport=o=>{options=o;transports++;return{async sendMail(m){mail=m;if(mode==='error')throw Object.assign(Error('must not log private credentials'),{code:'EAUTH'});if(mode==='rejected')return {accepted:[]};await new Promise(r=>setTimeout(r,8));accepted=true;return{accepted:[m.to]}}}};
  global.fetch=()=>{throw Error('SMTP must never call the API')};
  Otp.findOneAndUpdate=async(f,u)=>{stored={_id:f._id,...u.$set};return stored};
  Otp.updateOne=async(f,u)=>{assert.equal(f.challenge,stored.challenge);Object.assign(stored,u.$set)};
  try{
    const issue=()=>otp.issue({email:'recipient@example.com',purpose:'login'});
    const result=await issue();assert.ok(accepted);assert.equal(result.otpRequired,true);
    assert.equal(options.host,'smtp-relay.brevo.com');assert.equal(options.port,465);assert.equal(options.secure,true);assert.equal(options.tls.rejectUnauthorized,true);assert.equal(options.auth.user,'example@smtp-brevo.com');assert.equal(options.auth.pass,'mock-smtp-key');
    assert.equal(mail.from.address,'verified@example.com');assert.equal(mail.to,'recipient@example.com');assert.equal(stored.digest,otp.digest(result.challenge,mail.text.match(/\b\d{6}\b/)[0]));assert.equal(result.code,undefined);assert.equal(stored.code,undefined);
    mode='rejected';await assert.rejects(issue(),{status:503});assert.equal(stored.consumed,true);
    mode='error';await assert.rejects(issue(),{status:503});assert.equal(stored.consumed,true);assert.equal(transports,1);
  }finally{nodemailer.createTransport=original.createTransport;Otp.findOneAndUpdate=original.findOneAndUpdate;Otp.updateOne=original.updateOne;global.fetch=original.fetch}
});
