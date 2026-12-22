const router = require('express').Router();
const bcrypt = require('bcryptjs');
const crypto = require('node:crypto');
const otp = require('./otp');
const { User, Session, Otp } = require('./models');
const { ensureActive, DAYS, hash, cookieOptions, fail, accessToken, newSession, protect, publicUser, validEmail, validPassword } = require('./utils');
// Bind a login challenge to the password version that was actually checked.
const loginProof=password=>crypto.createHmac('sha256',process.env.JWT_SECRET).update('shopsphere-login:'+password).digest('hex');
router.get('/config', (req,res)=>res.json({emailOtp:otp.configured(),otpRequired:otp.required(),otpDelivery:otp.deliveryMode(),sessionPresent:Boolean(req.cookies.refresh)}));
router.post('/register', async (req, res) => {
  const { name, email, password } = req.body || {};
  if (typeof name !== 'string' || !name.trim() || name.length > 80 || !validEmail(email) || !validPassword(password)) fail(400, 'Enter a valid name, email and password (10+ characters, max 72 bytes)');
  const normalized=email.trim().toLowerCase();
  if(otp.required()){
    if(await User.exists({email:normalized}))fail(409,'Email already registered');
    return res.status(202).json(await otp.issue({email:normalized,name:name.trim(),passwordHash:await bcrypt.hash(password,12),purpose:'register',user:null,loginProof:null}));
  }
  const user = await User.create({ name, email:normalized, password: await bcrypt.hash(password, 12) });
  res.status(201).json({ user: publicUser(user), accessToken: await newSession(user, res) });
});
router.post('/login', async (req, res) => {
  const { email, password } = req.body || {};
  if (!validEmail(email) || !validPassword(password)) fail(401, 'Invalid credentials');
  const user = await User.findOne({ email: email.trim().toLowerCase() }).select('+password');
  if (!user || !await bcrypt.compare(password, user.password)) fail(401, 'Invalid credentials');
  ensureActive(user);
  if(otp.required())return res.status(202).json(await otp.issue({email:user.email,user:user._id,purpose:'login',name:null,passwordHash:null,loginProof:loginProof(user.password)}));
  res.json({ user: publicUser(user), accessToken: await newSession(user, res) });
});
router.post('/resend-otp', async(req,res)=>res.status(202).json(await otp.resend(req.body?.challenge)));
router.post('/verify-otp', async(req,res)=>{
  const challenge=await otp.verify(req.body?.challenge,req.body?.code);
  const user=challenge.purpose==='register'
    ? await User.create({name:challenge.name,email:challenge.email,password:challenge.passwordHash})
    : await User.findById(challenge.user).select('+password');
  ensureActive(user);
  if(challenge.purpose==='login'&&(!challenge.loginProof||challenge.loginProof!==loginProof(user.password)))fail(401,'Your password or verification session changed. Sign in again.');
  res.json({user:publicUser(user),accessToken:await newSession(user,res)});
});
router.post('/refresh', async (req, res) => {
  const old = req.cookies.refresh;
  if (typeof old!=='string'||!old) fail(401, 'Please sign in');
  const raw = crypto.randomBytes(32).toString('hex');
  // Atomically replace the stored hash; the previous refresh token cannot be used again.
  const session = await Session.findOneAndUpdate({ hash: hash(old), expiresAt: { $gt: new Date() } }, { hash: hash(raw), expiresAt: new Date(Date.now() + DAYS) }, { new: true });
  if (!session) {res.clearCookie('refresh',cookieOptions);fail(401, 'Session expired');}
  const user = await User.findById(session.user);
  if (!user || user.suspended) { await Session.deleteOne({_id:session._id});res.clearCookie('refresh',cookieOptions);ensureActive(user); }
  res.cookie('refresh', raw, { ...cookieOptions, maxAge: DAYS });
  res.json({ user: publicUser(user), accessToken: accessToken(user, session) });
});
router.post('/logout', async (req, res) => {
  if (typeof req.cookies.refresh==='string'&&req.cookies.refresh) await Session.deleteOne({ hash: hash(req.cookies.refresh) });
  res.clearCookie('refresh', cookieOptions).json({ message: 'Logged out' });
});
router.get('/me', protect, (req, res) => res.json(publicUser(req.user)));
router.patch('/theme', protect, async (req, res) => {
  if (!['dark','light'].includes(req.body?.theme)) fail(400, 'Invalid theme');
  req.user.theme = req.body?.theme;
  await req.user.save();
  res.json(publicUser(req.user));
});
router.patch('/profile', protect, async (req,res)=>{
  const {name,phone='',address=''}=req.body||{};
  if(typeof name!=='string'||!name.trim()||name.trim().length>80||
     typeof phone!=='string'||phone.length>25||(phone.trim()&&(!/^[+\d ()-]{7,25}$/.test(phone.trim())||phone.replace(/\D/g,'').length<7))||
     typeof address!=='string'||address.length>500) fail(400,'Enter valid profile details');
  const updated=await User.findByIdAndUpdate(req.user.id,{$set:{name:name.trim(),phone:phone.trim(),address:address.trim()}},{new:true,runValidators:true});
  if(!updated)fail(401,'Account not found');
  res.json(publicUser(updated));
});
router.patch('/password', protect, async (req,res)=>{
  const {currentPassword,newPassword}=req.body||{};
  if(!validPassword(currentPassword)||!validPassword(newPassword)||currentPassword===newPassword)fail(400,'Enter your current password and a different new password (10+ characters, max 72 bytes)');
  const account=await User.findById(req.user.id).select('+password');
  if(!account||!await bcrypt.compare(currentPassword,account.password))fail(400,'Current password is incorrect');
  const result=await User.updateOne({_id:account.id,password:account.password},{$set:{password:await bcrypt.hash(newPassword,12)}});
  if(!result.modifiedCount)fail(409,'Password changed elsewhere. Sign in again.');
  await Promise.all([Session.deleteMany({user:account.id}),Otp.updateMany({user:account.id,purpose:'login'},{$set:{consumed:true}})]);
  res.clearCookie('refresh',cookieOptions).json({message:'Password updated. Sign in again.'});
});
module.exports = router;
