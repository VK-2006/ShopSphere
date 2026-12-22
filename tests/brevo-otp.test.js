const {test}=require('node:test');
const assert=require('node:assert/strict');
const {Otp}=require('../backend/models');
const otp=require('../backend/otp');
test('Brevo uses verified sender and API key; accepted sends hash OTP, rejected sends invalidate challenges',async()=>{
  process.env.OTP_PROVIDER='brevo';process.env.JWT_SECRET='local-brevo-test-secret-123456789';
  delete process.env.BREVO_API_KEY;delete process.env.BREVO_SENDER_EMAIL;
  assert.equal(otp.required(),true);assert.equal(otp.configured(),false);
  process.env.BREVO_API_KEY='mock-key';process.env.BREVO_SENDER_EMAIL='sender@example.com';assert.equal(otp.deliveryMode(),'brevo');
  let stored,payload,ok=true;
  const orig={fetch:global.fetch,findOneAndUpdate:Otp.findOneAndUpdate,updateOne:Otp.updateOne};
  Otp.findOneAndUpdate=async(filter,update)=>{stored={_id:filter._id,...update.$set};return stored};
  Otp.updateOne=async(_filter,update)=>Object.assign(stored,update.$set);
  global.fetch=async(url,options)=>{assert.equal(url,'https://api.brevo.com/v3/smtp/email');assert.equal(options.headers['api-key'],'mock-key');payload=JSON.parse(options.body);return {ok,status:ok?201:403}};
  try{const issue=()=>otp.issue({email:'customer@example.com',purpose:'register'});const result=await issue();assert.equal(payload.sender.email,'sender@example.com');assert.equal(payload.to[0].email,'customer@example.com');const code=payload.textContent.match(/\b\d{6}\b/)[0];assert.equal(stored.digest,otp.digest(result.challenge,code));assert.equal(result.code,undefined);ok=false;await assert.rejects(issue(),{status:503});assert.equal(stored.consumed,true)}
  finally{global.fetch=orig.fetch;Otp.findOneAndUpdate=orig.findOneAndUpdate;Otp.updateOne=orig.updateOne;delete process.env.BREVO_API_KEY;delete process.env.BREVO_SENDER_EMAIL;delete process.env.OTP_PROVIDER}
});
test('Brevo diagnostic redacts response and classifies IP, sender, permission and credits failures',async()=>{
  const response=(status,code,message)=>({status,json:async()=>({code,message})});
  assert.deepEqual(await otp.brevoFailure(response(403,'unauthorized','We have detected you are using an unrecognised IP address 192.0.2.1')), {reason:'ip_restricted',code:'unauthorized'});
  assert.deepEqual(await otp.brevoFailure(response(403,'permission_denied','Sender email is not verified: sender@example.com')), {reason:'sender_restricted',code:'permission_denied'});
  assert.deepEqual(await otp.brevoFailure(response(403,'account_under_validation','Account validation pending')), {reason:'account_restricted',code:'account_under_validation'});
  assert.deepEqual(await otp.brevoFailure(response(403,'private-data','private-data')), {reason:'permission_denied',code:'unknown'});
  assert.equal((await otp.brevoFailure(response(429,'too_many_requests',''))).reason,'rate_limited');
  assert.equal((await otp.brevoFailure(response(402,'not_enough_credits',''))).reason,'credits_or_activation');
});
