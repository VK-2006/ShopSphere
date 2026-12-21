const crypto=require('node:crypto');
const {Otp}=require('./models');
const {fail}=require('./utils');
const TTL=5*60*1000, COOLDOWN=60*1000, MAX_ATTEMPTS=5;
const configured=()=>Boolean(process.env.RESEND_API_KEY&&process.env.OTP_FROM_EMAIL);
const required=()=>Boolean(process.env.OTP_REQUIRED==='true'||process.env.RESEND_API_KEY||process.env.OTP_FROM_EMAIL);
function digest(challenge,code){return crypto.createHmac('sha256',process.env.JWT_SECRET).update('shopsphere-otp:'+challenge+':'+code).digest('hex')}
function validCode(code){return typeof code==='string'&&/^\d{6}$/.test(code)}
function makeCode(){return String(crypto.randomInt(0,1000000)).padStart(6,'0')}
async function sendMail(email,code){
  let response;
  try{response=await fetch('https://api.resend.com/emails',{
    method:'POST',headers:{Authorization:'Bearer '+process.env.RESEND_API_KEY,'Content-Type':'application/json'},
    body:JSON.stringify({from:process.env.OTP_FROM_EMAIL,to:[email],subject:'Your ShopSphere verification code',text:'Your ShopSphere code is '+code+'. It expires in 5 minutes. Never share this code. If you did not request it, ignore this email.'}),
    signal:AbortSignal.timeout(8000)
  })}catch{fail(503,'Unable to send email. Try again later.')}
  if(!response.ok)fail(503,'Unable to send verification email. Try again later.');
}
async function issue(data){
  if(!configured())fail(503,'Email verification is not configured');
  const now=new Date(),challenge=crypto.randomBytes(32).toString('hex'),code=makeCode();
  const id=crypto.createHash('sha256').update(data.email).digest('hex');
  try{
    await Otp.findOneAndUpdate({_id:id,nextSendAt:{$lte:now}},{$set:{...data,challenge,digest:digest(challenge,code),attempts:0,consumed:false,expiresAt:new Date(+now+TTL),nextSendAt:new Date(+now+COOLDOWN)}},{upsert:true,new:true});
  }catch(e){if(e.code===11000)fail(429,'Please wait 60 seconds before requesting another code');throw e}
  try{await sendMail(data.email,code)}catch(e){await Otp.updateOne({_id:id,challenge},{$set:{consumed:true}});throw e}
  return {otpRequired:true,challenge,expiresIn:TTL/1000,resendAfter:COOLDOWN/1000};
}
async function verify(challenge,code){
  if(!configured())fail(503,'Email verification is not configured');
  if(typeof challenge!=='string'||!/^([a-f0-9]{64})$/.test(challenge)||!validCode(code))fail(400,'Enter a valid six-digit code');
  const filter={challenge,consumed:false,expiresAt:{$gt:new Date()},attempts:{$lt:MAX_ATTEMPTS}};
  // Consume only a matching code, atomically. Concurrent replays cannot succeed.
  const verified=await Otp.findOneAndUpdate({...filter,digest:digest(challenge,code)},{$set:{consumed:true}},{new:true}).select('+passwordHash');
  if(verified)return verified;
  await Otp.updateOne(filter,{$inc:{attempts:1}});
  fail(401,'Incorrect, expired or already used code. Request a new code if needed.');
}
module.exports={configured,required,issue,verify,digest,makeCode,validCode,TTL,COOLDOWN,MAX_ATTEMPTS};
