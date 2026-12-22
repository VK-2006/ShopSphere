require('dotenv').config();
const express=require('express');
const mongoose=require('mongoose');
const cookieParser=require('cookie-parser');
const helmet=require('helmet');
const rateLimit=require('express-rate-limit');
const path=require('node:path');
const app=express();
// Vercel replaces X-Forwarded-For with the client IP. Trust only the
// immediate hosting proxy; keep local/direct connections untrusted.
if(process.env.VERCEL==='1')app.set('trust proxy',1);
app.use(helmet(),express.json({limit:'32kb'}),cookieParser());
app.use('/api',(req,res,next)=>{
  res.set('Cache-Control','no-store');
  // No cross-origin cookies or writes; frontend is served by this server.
  if (!['GET','HEAD','OPTIONS'].includes(req.method) && req.get('sec-fetch-site')==='cross-site') return res.status(403).json({message:'Cross-site request denied'});
  next();
});
app.use('/api/auth',rateLimit({windowMs:15*60*1000,limit:120,standardHeaders:true,legacyHeaders:false,message:{message:'Too many authentication requests. Please wait and try again.'}}),require('./auth'));
app.use('/api',require('./shop'));
app.use('/api',(req,res)=>res.status(404).json({message:'Route not found'}));
app.use(express.static(path.join(__dirname,'../public')));
app.use((err,req,res,next)=>{
  const status=err.status || (err.code===11000?409:['ValidationError','CastError'].includes(err.name)?400:500);
  // Driver/validation errors may contain customer data or secrets. Keep logs
  // diagnostic without emitting raw messages, documents or connection details.
  if(status===500) console.error('ShopSphere internal request failure; category='+(['MongoServerError','MongoNetworkError','MongooseError','TypeError','ReferenceError'].includes(err.name)?err.name:'Error'));
  res.status(status).json({message:status===500?'Server error':err.code===11000?'Email already registered':err.message});
});
async function start(){
  if(!process.env.JWT_SECRET || process.env.JWT_SECRET.length<32) throw new Error('Set a strong JWT_SECRET (32+ characters) in .env');
  await mongoose.connect(process.env.MONGO_URI||'mongodb://127.0.0.1:27017/shopsphere');
  app.listen(process.env.PORT||5000,()=>console.log('ShopSphere is ready on port '+(process.env.PORT||5000)));
}
if(require.main===module) start().catch(e=>{console.error(e.message);process.exit(1)});
module.exports=app;
