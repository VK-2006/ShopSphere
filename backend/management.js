const router=require('express').Router();
const {Types}=require('mongoose');
const limiter=require('express-rate-limit');
const {User,Session,Otp,Message,Product}=require('./models');
const {protect,admin,fail}=require('./utils');
const id=value=>{if(!Types.ObjectId.isValid(value))fail(400,'Invalid ID');return new Types.ObjectId(value)};
const limit=limiter({windowMs:60*1000,limit:25,standardHeaders:true,legacyHeaders:false,message:{message:'Too many messages. Try again shortly.'}});
const searchRegex=value=>value.replace(/[.*+?^$${}()|[\]\\]/g,'\\$&');
const pageNum=req=>Math.min(1000,Math.max(1,parseInt(req.query.page,10)||1));
const safeUser=u=>({_id:u._id,name:u.name,email:u.email,role:u.role,suspended:!!u.suspended,suspensionReason:u.suspensionReason||'',createdAt:u.createdAt});
async function customer(value){const u=await User.findOne({_id:id(value),role:'customer'}).select('name email role suspended');if(!u)fail(404,'Customer not found');return u}
router.get('/admin/users',protect,admin,async(req,res)=>{
  const page=pageNum(req),q=req.query.search;
  if(q!==undefined&&typeof q!=='string')fail(400,'Invalid search');
  const filter={role:'customer'};
  if(req.query.unread==='1')filter._id={$in:await Message.distinct('user',{sender:'customer',readAt:{$exists:false}})};
  if(q){const rx={$regex:searchRegex(q.trim().slice(0,100)),$options:'i'};filter.$or=[{name:rx},{email:rx}]}
  const [users,total]=await Promise.all([User.find(filter).select('name email role suspended suspensionReason createdAt').sort({createdAt:-1,_id:-1}).skip((page-1)*20).limit(20).lean(),User.countDocuments(filter)]);
  const unread=await Message.aggregate([{$match:{user:{$in:users.map(u=>u._id)},sender:'customer',readAt:{$exists:false}}},{$group:{_id:'$user',count:{$sum:1}}}]);const counts=new Map(unread.map(r=>[String(r._id),r.count]));
  res.json({users:users.map(u=>({...safeUser(u),unread:counts.get(String(u._id))||0})),total,page,pages:Math.max(1,Math.ceil(total/20))});
});
router.patch('/admin/users/:id/suspension',protect,admin,async(req,res)=>{
  const {suspended,reason}=req.body||{};
  if(typeof suspended!=='boolean'||(suspended&&(typeof reason!=='string'||!reason.trim()||reason.length>300)))fail(400,'A suspension reason is required (up to 300 characters).');
  const u=await User.findOneAndUpdate({_id:id(req.params.id),role:'customer'},{$set:{suspended,suspendedAt:suspended?new Date():null,suspensionReason:suspended?reason.trim():''}},{new:true,runValidators:true});
  if(!u)fail(404,'Customer not found');
  if(suspended)await Promise.all([Session.deleteMany({user:u._id}),Otp.updateMany({user:u._id,purpose:'login'},{$set:{consumed:true}})]);
  res.json({user:safeUser(u),message:suspended?'Account suspended and sessions revoked':'Account restored'});
});
const publicMessage=m=>({_id:m._id,sender:m.sender,senderName:m.senderName,body:m.body,createdAt:m.createdAt,readAt:m.readAt});
async function conversation(userId,reader,res,req){
  const page=pageNum(req),filter={user:userId};
  const [messages,total]=await Promise.all([Message.find(filter).sort({createdAt:-1,_id:-1}).skip((page-1)*30).limit(30).lean(),Message.countDocuments(filter)]);
  const opposite=reader==='admin'?'customer':'admin';
  await Message.updateMany({_id:{$in:messages.filter(m=>m.sender===opposite&&!m.readAt).map(m=>m._id)}},{$set:{readAt:new Date()}});
  res.json({messages:messages.reverse().map(publicMessage),total,page,pages:Math.max(1,Math.ceil(total/30))});
}
async function send(userId,sender,req,res){
  const body=req.body?.body;
  if(typeof body!=='string'||!body.trim()||body.trim().length>2000)fail(400,'Write a message of 1–2000 characters.');
  const message=await Message.create({user:userId,sender,senderName:sender==='admin'?'ShopSphere support':req.user.name,body:body.trim()});
  res.status(201).json(publicMessage(message));
}
router.get('/messages',protect,async(req,res)=>conversation(req.user._id,'customer',res,req));
router.post('/messages',protect,limit,async(req,res)=>send(req.user._id,'customer',req,res));
router.get('/messages/unread',protect,async(req,res)=>res.json({count:await Message.countDocuments({user:req.user._id,sender:'admin',readAt:{$exists:false}})}));
router.get('/admin/messages/:id',protect,admin,async(req,res)=>{const u=await customer(req.params.id);return conversation(u._id,'admin',res,req)});
router.post('/admin/messages/:id',protect,admin,limit,async(req,res)=>{const u=await customer(req.params.id);return send(u._id,'admin',req,res)});
router.get('/admin/products',protect,admin,async(req,res)=>{
  const page=pageNum(req),q=req.query.search,filter={};
  if(q!==undefined&&typeof q!=='string')fail(400,'Invalid search');
  if(q){const rx={$regex:searchRegex(q.trim().slice(0,100)),$options:'i'};filter.$or=[{name:rx},{category:rx},{sku:rx}]}
  if(req.query.archived==='1')filter.active=false;else if(req.query.archived!=='all')filter.active=true;
  const [products,total]=await Promise.all([Product.find(filter).sort({createdAt:-1,_id:-1}).skip((page-1)*12).limit(12).lean(),Product.countDocuments(filter)]);
  res.json({products,total,page,pages:Math.max(1,Math.ceil(total/12))});
});
router.patch('/admin/products/:id/restore',protect,admin,async(req,res)=>{
  if(!await Product.findByIdAndUpdate(id(req.params.id),{$set:{active:true}}))fail(404,'Product not found');
  res.json({message:'Product restored'});
});
module.exports=router;
