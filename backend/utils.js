const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const { Session, User } = require('./models');
const DAYS = 7 * 24 * 60 * 60 * 1000;
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const cookieOptions = { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', path: '/api/auth' };
function fail(status, message) { throw Object.assign(new Error(message), { status }); }
function accessToken(user, session) {
  return jwt.sign({ sid: String(session._id) }, process.env.JWT_SECRET, {
    subject: String(user._id), algorithm: 'HS256', expiresIn: '15m', issuer: 'shopsphere', audience: 'shopsphere-web'
  });
}
function ensureActive(user) { if (!user) fail(401, 'Account not found'); if (user.suspended) fail(403, 'Your account is suspended. Contact support.'); }
async function newSession(user, res) {
  ensureActive(user);
  const raw = crypto.randomBytes(32).toString('hex');
  const session = await Session.create({ user: user._id, hash: hash(raw), expiresAt: new Date(Date.now() + DAYS) });
  res.cookie('refresh', raw, { ...cookieOptions, maxAge: DAYS });
  return accessToken(user, session);
}
async function protect(req, res, next) {
  let claims;
  try {
    const token = (req.get('authorization') || '').match(/^Bearer (\S+)$/)?.[1];
    claims = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'], issuer: 'shopsphere', audience: 'shopsphere-web' });
  } catch { return next(Object.assign(new Error('Please sign in'), { status: 401 })); }
  const [session,user] = await Promise.all([
    Session.findOne({ _id: claims.sid, user: claims.sub, expiresAt: { $gt: new Date() } }),
    User.findById(claims.sub)
  ]);
  if (!session) fail(401, 'Session expired');
  req.user = user;
  ensureActive(req.user);
  next();
}
function admin(req, res, next) { if (req.user.role !== 'admin') fail(403, 'Admin only'); next(); }
function publicUser(user) { return { id: user._id, name: user.name, email: user.email, role: user.role, theme: user.theme, phone:user.phone||'', address:user.address||'', createdAt:user.createdAt, bagCount:(user.cart||[]).reduce((sum,item)=>sum+item.quantity,0), wishlistIds:(user.wishlist||[]).filter(Boolean).map(String) }; }
function validEmail(email) { return typeof email === 'string' && email.trim().length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()); }
function validPassword(password) { return typeof password === 'string' && password.length >= 10 && Buffer.byteLength(password) <= 72; }
// Start list/count in parallel on the usual path. If records were removed while
// browsing, recover to the last existing page instead of showing a dead end.
async function paginated(requested, size, read, count) {
  const [initial,total] = await Promise.all([read(requested),count()]);
  const pages=Math.max(1,Math.ceil(total/size)),page=Math.min(requested,pages);
  return {rows:page===requested?initial:total?await read(page):[],total,page,pages};
}
module.exports = { paginated, ensureActive, DAYS, hash, cookieOptions, fail, accessToken, newSession, protect, admin, publicUser, validEmail, validPassword };
