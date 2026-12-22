const crypto=require('node:crypto');
const nodemailer=require('nodemailer');
const {Otp}=require('./models');
const {fail}=require('./utils');
const TTL=5*60*1000, COOLDOWN=60*1000, MAX_ATTEMPTS=5;
// Explicit provider takes precedence. Partial configuration never bypasses OTP.
function provider(){
  const choice=(process.env.OTP_PROVIDER||'').trim().toLowerCase();
  if(choice)return ['gmail','resend','brevo','brevo-smtp'].includes(choice)?choice:'invalid';
  if(process.env.BREVO_SMTP_USER||process.env.BREVO_SMTP_KEY)return 'brevo-smtp';
  if(process.env.BREVO_API_KEY||process.env.BREVO_SENDER_EMAIL)return 'brevo';
  if(process.env.GMAIL_USER||process.env.GMAIL_APP_PASSWORD)return 'gmail';
  if(process.env.RESEND_API_KEY||process.env.OTP_FROM_EMAIL)return 'resend';
  return 'none';
}
const gmailUser=()=>String(process.env.GMAIL_USER||'').trim();
const gmailPassword=()=>String(process.env.GMAIL_APP_PASSWORD||'').replace(/\s/g,'');
const smtpUser=()=>String(process.env.BREVO_SMTP_USER||'').trim();
const smtpKey=()=>String(process.env.BREVO_SMTP_KEY||'').trim();
const brevoSender=()=>String(process.env.BREVO_SENDER_EMAIL||'').trim();
const emailValid=value=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
const configured=()=>{
  if(provider()==='brevo-smtp')return Boolean(emailValid(smtpUser())&&smtpKey()&&emailValid(brevoSender()));
  if(provider()==='gmail')return /^[^\s@]+@gmail\.com$/i.test(gmailUser())&&/^[a-zA-Z0-9]{16}$/.test(gmailPassword());
  if(provider()==='brevo')return Boolean(process.env.BREVO_API_KEY?.trim()&&emailValid(brevoSender()));
  return provider()==='resend'&&Boolean(process.env.RESEND_API_KEY&&process.env.OTP_FROM_EMAIL);
};
const required=()=>process.env.OTP_REQUIRED==='true'||provider()!=='none';
const testSender=()=>provider()==='resend'&&/@resend\.dev(?:>|$)/i.test(String(process.env.OTP_FROM_EMAIL||'').trim());
function deliveryMode(){return !configured()?'unconfigured':testSender()?'resend-test':provider()}
function digest(challenge,code){return crypto.createHmac('sha256',process.env.JWT_SECRET).update('shopsphere-otp:'+challenge+':'+code).digest('hex')}
function validCode(code){return typeof code==='string'&&/^\d{6}$/.test(code)}
function makeCode(){return String(crypto.randomInt(0,1000000)).padStart(6,'0')}
let gmailTransport, gmailConfig;
function getGmailTransport(){
  const user=gmailUser(),pass=gmailPassword();
  if(!gmailTransport||gmailConfig?.user!==user||gmailConfig?.pass!==pass){
    gmailConfig={user,pass};
    gmailTransport=nodemailer.createTransport({
      host:'smtp.gmail.com',port:465,secure:true,
      auth:{user,pass},
      dnsTimeout:4000,connectionTimeout:6000,greetingTimeout:6000,socketTimeout:10000,
      tls:{minVersion:'TLSv1.2'}
    });
  }
  return gmailTransport;
}
let brevoTransport,brevoConfig;
function getBrevoTransport(){
  const user=smtpUser(),pass=smtpKey();
  if(!brevoTransport||brevoConfig?.user!==user||brevoConfig?.pass!==pass){
    brevoConfig={user,pass};
    // Use Brevo's dedicated SMTP credential, never the HTTP API key. TLS is
    // mandatory and the fixed host prevents arbitrary relay configuration.
    brevoTransport=nodemailer.createTransport({
      host:'smtp-relay.brevo.com',port:465,secure:true,auth:{user,pass},
      dnsTimeout:4000,connectionTimeout:6000,greetingTimeout:6000,socketTimeout:10000,
      tls:{minVersion:'TLSv1.2',rejectUnauthorized:true}
    });
  }
  return brevoTransport;
}
function smtpFailureKind(error){
  return ['EAUTH','ETIMEDOUT','ECONNECTION','ESOCKET','EDNS','EENVELOPE','EMESSAGE'].includes(error?.code)?error.code:'UNKNOWN';
}
// Never log Brevo's raw response or recipient details. Classify into a fixed
// vocabulary so operators can distinguish provider restrictions from app bugs.
async function brevoFailure(response){
  let error={};try{error=await response.json()||{}}catch{}
  const code=typeof error.code==='string'?error.code:'';
  const message=typeof error.message==='string'?error.message.toLowerCase():'';
  const known=new Set(['unauthorized','permission_denied','account_under_validation','not_enough_credits','invalid_parameter','missing_parameter','duplicate_request','out_of_range','document_not_found','method_not_allowed']);
  let reason='provider_rejected';
  if(/\bip\b/.test(message)&&/authoriz|authoris|recogniz|recognis|allowlist|whitelist|block|forbid/.test(message))reason='ip_restricted';
  else if(/sender|from address/.test(message)&&/invalid|verify|verified|authoriz|authoris|not found|not allowed|domain/.test(message))reason='sender_restricted';
  else if(code==='account_under_validation'||/account.*(validation|activat|suspend|restrict)/.test(message))reason='account_restricted';
  else if(code==='not_enough_credits'||response.status===402)reason='credits_or_activation';
  else if(response.status===429)reason='rate_limited';
  else if(response.status===401)reason='api_authentication';
  else if(response.status===403)reason='permission_denied';
  else if(response.status>=500)reason='provider_unavailable';
  else if(response.status===400)reason='invalid_request';
  return {reason,code:known.has(code)?code:'unknown'};
}
async function sendMail(email,code){
  const subject='Your ShopSphere verification code';
  const text='Your ShopSphere code is '+code+'. It expires in 5 minutes. Never share this code. If you did not request it, ignore this email.';
  if(provider()==='brevo-smtp'){
    try{
      const info=await getBrevoTransport().sendMail({from:{name:'ShopSphere',address:brevoSender()},to:email,subject,text,headers:{'X-Mailin-tag':'shopsphere-otp'}});
      if(!info.accepted?.length)throw Object.assign(new Error('Not accepted'),{code:'EENVELOPE'});
      // Log only a safe event; SMTP acceptance is not proof of inbox delivery.
      console.info('Brevo SMTP OTP accepted');
      return;
    }catch(error){
      console.warn('Brevo SMTP OTP delivery failed: '+smtpFailureKind(error));
      fail(503,'Verification email could not be sent. Please try again in a minute or contact ShopSphere support.');
    }
  }
  if(provider()==='brevo'){
    let response;
    try{response=await fetch('https://api.brevo.com/v3/smtp/email',{
      method:'POST',headers:{'api-key':process.env.BREVO_API_KEY.trim(),'Content-Type':'application/json',Accept:'application/json'},
      body:JSON.stringify({sender:{name:'ShopSphere',email:process.env.BREVO_SENDER_EMAIL.trim()},to:[{email}],subject,textContent:text,tags:['shopsphere-otp']}),
      signal:AbortSignal.timeout(8000)
    })}catch{console.warn('Brevo OTP delivery request failed');fail(503,'Unable to send verification email. Please try again in a minute.')}
    if(!response.ok){
      const diagnostic=await brevoFailure(response);
      console.warn('Brevo OTP delivery rejected; HTTP status '+response.status+'; reason='+diagnostic.reason+'; code='+diagnostic.code);
      if(diagnostic.reason==='rate_limited'||diagnostic.reason==='provider_unavailable')fail(503,'Email delivery is temporarily busy. Please try again in a minute.');
      fail(503,'Verification email could not be sent by the email provider. Please contact ShopSphere support if this continues.');
    }
    return;
  }
  if(provider()==='gmail'){
    try{
      const info=await getGmailTransport().sendMail({from:{name:'ShopSphere',address:gmailUser()},to:email,subject,text});
      if(!info.accepted?.length)throw Object.assign(new Error('Not accepted'),{code:'EENVELOPE'});
      return;
    }catch(e){
      // Only log allowlisted error categories, never recipients, codes, credentials
      // or SMTP diagnostic messages (which can contain personal information).
      const kind=smtpFailureKind(e);
      console.warn('Gmail OTP delivery failed: '+kind);
      fail(503,'Unable to send verification email. Please try again in a minute or contact support.');
    }
  }
  let response;
  try{response=await fetch('https://api.resend.com/emails',{
    method:'POST',headers:{Authorization:'Bearer '+process.env.RESEND_API_KEY,'Content-Type':'application/json'},
    body:JSON.stringify({from:process.env.OTP_FROM_EMAIL,to:[email],subject,text}),
    signal:AbortSignal.timeout(8000)
  })}catch{console.warn('Resend OTP delivery request failed');fail(503,'Unable to send verification email. Please try again in a minute.')}
  if(!response.ok){
    console.warn('Resend delivery rejected; HTTP status '+response.status);
    if(response.status===403&&testSender())fail(503,'Email delivery is in test mode. The store must configure a Gmail sender or a verified domain before all customers can register.');
    fail(503,'Unable to send verification email. Please try again in a minute or contact support.');
  }
}
async function issue(data,previousChallenge){
  if(!configured())fail(503,'Email verification is not configured');
  const now=new Date(),challenge=crypto.randomBytes(32).toString('hex'),code=makeCode();
  const id=crypto.createHash('sha256').update(data.email).digest('hex');
  try{
    const updated=await Otp.findOneAndUpdate({_id:id,nextSendAt:{$lte:now},...(previousChallenge?{challenge:previousChallenge,consumed:false,expiresAt:{$gt:now}}:{})},{$set:{...data,challenge,digest:digest(challenge,code),attempts:0,consumed:false,expiresAt:new Date(+now+TTL),nextSendAt:new Date(+now+COOLDOWN)}},{upsert:!previousChallenge,new:true});
    if(!updated)fail(429,'Please wait until the resend timer ends, or sign in again.');
  }catch(e){if(e.code===11000)fail(429,'Please wait 60 seconds before requesting another code');throw e}
  try{await sendMail(data.email,code)}catch(e){await Otp.updateOne({_id:id,challenge},{$set:{consumed:true}});throw e}
  return {otpRequired:true,challenge,expiresIn:TTL/1000,resendAfter:COOLDOWN/1000};
}
async function resend(challenge){
  if(!configured())fail(503,'Email verification is not configured');
  if(typeof challenge!=='string'||!/^([a-f0-9]{64})$/.test(challenge))fail(400,'Invalid verification request');
  const record=await Otp.findOne({challenge,consumed:false,expiresAt:{$gt:new Date()}}).select('+passwordHash +loginProof');
  if(!record)fail(400,'Verification expired. Enter your account details again.');
  return issue({email:record.email,purpose:record.purpose,user:record.user,name:record.name,passwordHash:record.passwordHash,loginProof:record.loginProof},challenge);
}
async function verify(challenge,code){
  if(!configured())fail(503,'Email verification is not configured');
  if(typeof challenge!=='string'||!/^([a-f0-9]{64})$/.test(challenge)||!validCode(code))fail(400,'Enter a valid six-digit code');
  const filter={challenge,consumed:false,expiresAt:{$gt:new Date()},attempts:{$lt:MAX_ATTEMPTS}};
  // Consume only a matching code, atomically. Concurrent replays cannot succeed.
  const verified=await Otp.findOneAndUpdate({...filter,digest:digest(challenge,code)},{$set:{consumed:true}},{new:true}).select('+passwordHash +loginProof');
  if(verified)return verified;
  await Otp.updateOne(filter,{$inc:{attempts:1}});
  fail(401,'Incorrect, expired or already used code. Request a new code if needed.');
}
module.exports={brevoFailure,configured,required,deliveryMode,issue,resend,verify,digest,makeCode,validCode,TTL,COOLDOWN,MAX_ATTEMPTS};
