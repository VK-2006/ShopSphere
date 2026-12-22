const {test}=require('node:test');
const assert=require('node:assert/strict');
const {demoCatalog}=require('../backend/catalog');
const otp=require('../backend/otp');
const {Otp}=require('../backend/models');
test('320 unique valid demo products across six categories',()=>{
  assert.equal(demoCatalog.length,320);
  assert.equal(new Set(demoCatalog.map(p=>p.sku)).size,320);
  assert.equal(new Set(demoCatalog.map(p=>p.name)).size,320);
  assert.equal(new Set(demoCatalog.map(p=>p.category)).size,6);
  assert.ok(demoCatalog.every(p=>p.active&&p.stock>0&&Number.isSafeInteger(p.pricePaise)));
});
test('OTP cryptographic generation and challenge-bound digest',()=>{
  process.env.JWT_SECRET='test-secret-'.repeat(4);
  for(let i=0;i<20;i++)assert.ok(otp.validCode(otp.makeCode()));
  assert.equal(otp.validCode('12345'),false);assert.equal(otp.validCode(123456),false);
  assert.notEqual(otp.digest('a','123456'),otp.digest('b','123456'));
  assert.equal(otp.digest('a','123456').length,64);
});
test('OTP issue, cooldown, attempt limit, expiry and replay with mocked database/mail',async()=>{
  process.env.RESEND_API_KEY='test-only';process.env.OTP_FROM_EMAIL='ShopSphere <test@example.com>';
  const original={findOne:Otp.findOne,findOneAndUpdate:Otp.findOneAndUpdate,updateOne:Otp.updateOne,fetch:global.fetch};
  let record,code;
  function match(filter){
    return record && Object.entries(filter).every(([k,v])=>v&&typeof v==='object'
      ? ('$lte' in v?record[k]<=v.$lte:'$gt' in v?record[k]>v.$gt:'$lt' in v?record[k]<v.$lt:false)
      : record[k]===v);
  }
  function query(result){return {then:(resolve,reject)=>Promise.resolve(result).then(resolve,reject),select:()=>Promise.resolve(result)}}
  Otp.findOne=(filter)=>query(match(filter)?{...record}:null);
  Otp.findOneAndUpdate=(filter,update,options)=>{
    if(options.upsert){if(record&&!match(filter))throw Object.assign(new Error('duplicate'),{code:11000});record={_id:filter._id,...update.$set};return query(record)}
    if(!match(filter))return query(null);
    Object.assign(record,update.$set);return query({...record});
  };
  Otp.updateOne=async(filter,update)=>{if(match(filter)){if(update.$inc)record.attempts+=update.$inc.attempts;Object.assign(record,update.$set||{})}};
  global.fetch=async(_url,options)=>{const mail=JSON.parse(options.body);code=mail.text.match(/\b\d{6}\b/)[0];return {ok:true}};
  try{
    const issue=()=>otp.issue({email:'student@example.com',purpose:'login',user:'test',loginProof:'test-password-proof'});
    const a=await issue();assert.equal(a.otpRequired,true);assert.equal(a.code,undefined);assert.notEqual(record.digest,code);
    await assert.rejects(issue(),{status:429});
    await assert.rejects(otp.resend(a.challenge),{status:429});
    record.nextSendAt=new Date(0);
    const renewed=await otp.resend(a.challenge);
    assert.notEqual(renewed.challenge,a.challenge);assert.equal(record.loginProof,'test-password-proof');
    await assert.rejects(otp.verify(a.challenge,code),{status:401});
    await assert.rejects(otp.resend(a.challenge),{status:400});
    const wrong=code==='000000'?'111111':'000000';
    for(let i=0;i<5;i++)await assert.rejects(otp.verify(renewed.challenge,wrong),{status:401});
    await assert.rejects(otp.verify(renewed.challenge,code),{status:401});
    record.nextSendAt=new Date(0);const b=await issue();record.expiresAt=new Date(0);
    await assert.rejects(otp.verify(b.challenge,code),{status:401});
    record.nextSendAt=new Date(0);const c=await issue();assert.equal((await otp.verify(c.challenge,code)).consumed,true);
    await assert.rejects(otp.verify(c.challenge,code),{status:401});
  }finally{Object.assign(Otp,{findOne:original.findOne,findOneAndUpdate:original.findOneAndUpdate,updateOne:original.updateOne});global.fetch=original.fetch;delete process.env.RESEND_API_KEY;delete process.env.OTP_FROM_EMAIL}
});
