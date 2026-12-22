const router = require('express').Router();
const { Types } = require('mongoose');
const { randomUUID } = require('node:crypto');
const { Product, User, Order, Contact, Message } = require('./models');
const { summaries, reviewRouter } = require('./reviews');
const { protect, admin, fail, validEmail, paginated } = require('./utils');
const escapeRegex = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
router.get('/products', async (req, res) => {
  const { search = '', category = '', sort = 'newest' } = req.query;
  if (typeof search !== 'string' || typeof category !== 'string') fail(400, 'Invalid filters');
  const filter = { active: true };
  if (search) { const match={ $regex: escapeRegex(search.slice(0,100)), $options: 'i' }; filter.$or=['name','category','variant'].map(k=>({[k]:match})); }
  if (category) filter.category = category;
  const page = Math.min(1000, Math.max(1, parseInt(req.query.page, 10) || 1));
  const order = sort === 'price-low' ? { pricePaise: 1, _id: 1 } : sort === 'price-high' ? { pricePaise: -1, _id: 1 } : { createdAt: -1, _id: -1 };
  const result=await paginated(page,12,n=>Product.find(filter).select('_id sku name description category pricePaise stock active imageKey variant edition').sort(order).skip((n-1)*12).limit(12).lean(),()=>Product.countDocuments(filter));
  // The catalog contains public products, never session or customer data.
  // Search and administrative fresh reads are intentionally not cached.
  if (!search && !req.query.fresh && !req.get('authorization')) {
    res.set('Cache-Control','public, max-age=5');
    res.set('Vercel-CDN-Cache-Control','public, s-maxage=30, stale-while-revalidate=30');
  }
  res.json({products:await summaries(result.rows),page:result.page,pages:result.pages,total:result.total});
});
router.get('/products/:id', async (req,res) => {
  const product = await Product.findOne({ _id: req.params.id, active: true });
  if (!product) fail(404, 'Product not found');
  res.json((await summaries([product.toObject()]))[0]);
});
function productFields(body={}) {
  if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Invalid product details');
  const {name, description, category, pricePaise, stock} = body;
  if (![[name,120],[description,2000],[category,50]].every(([v,max]) => typeof v === 'string' && v.trim() && v.trim().length<=max) || !Number.isSafeInteger(pricePaise) || pricePaise < 0 || pricePaise > 1000000000 || !Number.isSafeInteger(stock) || stock < 0) fail(400, 'Invalid product details');
  const extras={};
  for(const [key,max] of [['variant',80],['edition',80]])if(body[key]!==undefined){
    if(typeof body[key]!=='string'||body[key].trim().length>max)fail(400,'Invalid '+key);extras[key]=body[key].trim();
  }
  if(body.imageKey!==undefined){if(!['','earbuds','watch','speaker','keyboard','tee','hoodie','handbag','shoe','light','plant','pillow','pot','perfume','skincare','mat','bottle'].includes(body.imageKey))fail(400,'Invalid image selection');extras.imageKey=body.imageKey;}
  return { name:name.trim(), description:description.trim(), category:category.trim(), pricePaise, stock,...extras };
}
router.post('/products', protect, admin, async (req,res) => res.status(201).json(await Product.create(productFields(req.body))));
router.put('/products/:id', protect, admin, async (req,res) => {
  const p = await Product.findByIdAndUpdate(req.params.id, productFields(req.body), { new:true, runValidators:true });
  if (!p) fail(404,'Product not found'); res.json(p);
});
router.delete('/products/:id', protect, admin, async (req,res) => {
  const product = await Product.findByIdAndUpdate(req.params.id,{active:false});
  if (!product) fail(404,'Product not found'); res.json({message:'Product archived'});
});
const contactTopics=['Order question','Account help','Product question','Feedback','Other'];
router.post('/contact', require('express-rate-limit')({windowMs:15*60*1000,limit:10,standardHeaders:true,legacyHeaders:false,message:{message:'Too many messages. Please try again later.'}}), async(req,res)=>{
  const {name,email,topic,message}=req.body||{};
  if(typeof name!=='string'||!name.trim()||name.trim().length>80||!validEmail(email)||
      !contactTopics.includes(topic)||typeof message!=='string'||message.trim().length<10||message.trim().length>2000)fail(400,'Enter your name, a valid email, topic and message (10–2000 characters)');
  const entry=await Contact.create({name:name.trim(),email:email.trim().toLowerCase(),topic,message:message.trim()});
  res.status(201).json({reference:String(entry._id),message:'Your message has been saved to the support inbox.'});
});
router.use(reviewRouter);
router.use(require('./management'));
router.use(protect);
router.get('/admin/contact',admin,async(req,res)=>{
  const page=Math.min(1000,Math.max(1,parseInt(req.query.page,10)||1));
  const {rows:messages,...info}=await paginated(page,20,n=>Contact.find().sort({createdAt:-1,_id:-1}).skip((n-1)*20).limit(20).lean(),()=>Contact.countDocuments());
  res.json({messages,...info});
});
router.patch('/admin/contact/:id',admin,async(req,res)=>{
  if(!['new','resolved'].includes(req.body?.status))fail(400,'Invalid support status');
  const message=await Contact.findByIdAndUpdate(req.params.id,{$set:{status:req.body?.status}},{new:true,runValidators:true});
  if(!message)fail(404,'Message not found');
  res.json({status:message.status});
});
// Return populated references without a redundant user lookup. Preserve missing
// product IDs so customers can remove unavailable items from their bag.
router.get('/cart', async (req,res) => {
  await req.user.populate({path:'cart.product',transform:(doc,id)=>doc||{_id:id,active:false,name:'Unavailable product',pricePaise:0,stock:0}});
  res.json(req.user.cart);
});
function cartProductId(id){if(!Types.ObjectId.isValid(id))fail(400,'Invalid product ID');return new Types.ObjectId(id)}
function cartItemQuantity(id){
  return {$sum:{$map:{input:{$ifNull:['$cart',[]]},as:'item',in:{$cond:[{$eq:['$$item.product',id]},'$$item.quantity',0]}}}};
}
function cartPipeline(id,quantity,remove=false){
  const others={$filter:{input:{$ifNull:['$cart',[]]},as:'item',cond:{$ne:['$$item.product',id]}}};
  return [{$set:{cart:remove?others:{$concatArrays:[others,[{product:id,quantity}]]}}}];
}
const unlockedCart=()=>({$or:[{checkoutLockUntil:{$exists:false}},{checkoutLockUntil:{$lte:new Date()}}]});
const cartCount=user=>(user.cart||[]).reduce((sum,i)=>sum+i.quantity,0);
router.put('/cart/:id', async (req,res) => {
  const q = req.body?.quantity,id=cartProductId(req.params.id);
  if (!Number.isInteger(q) || q < 0 || q > 99) fail(400,'Invalid quantity');
  const p = q && await Product.findOne({_id:id,active:true}).select('stock').lean();
  if (q && (!p || p.stock < q)) fail(400,'Not enough stock');
  const updated=await User.findOneAndUpdate({_id:req.user.id,...unlockedCart()},cartPipeline(id,q,q===0),{new:true,projection:{cart:1}});
  if(!updated)fail(409,'Your bag is being checked out. Please try again shortly.');
  res.json({message:'Cart updated',bagCount:cartCount(updated)});
});
// Increment server-side in one authenticated request; a conditional atomic
// update prevents concurrent additions from exceeding the stock/99-item cap.
router.post('/cart/:id/add',async(req,res)=>{
  const q=req.body?.quantity,id=cartProductId(req.params.id);
  if(!Number.isInteger(q)||q<1||q>99)fail(400,'Invalid quantity');
  const p=await Product.findOne({_id:id,active:true}).select('stock').lean();
  if(!p||p.stock<q)fail(409,'Not enough stock');
  const total={$add:[cartItemQuantity(id),q]};
  const updated=await User.findOneAndUpdate({_id:req.user.id,...unlockedCart(),$expr:{$lte:[total,Math.min(p.stock,99)]}},cartPipeline(id,total),{new:true,projection:{cart:1}});
  if(!updated)fail(409,'Your bag would exceed the available stock. Check your bag and try again.');
  res.json({message:'Cart updated',bagCount:cartCount(updated)});
});
router.get('/wishlist', async (req,res) => {await req.user.populate('wishlist');res.json(await summaries(req.user.wishlist.filter(Boolean).map(p=>p.toObject())))});
router.put('/wishlist/:id', async (req,res) => {
  const p=await Product.findOne({_id:req.params.id,active:true}); if(!p) fail(404,'Product not found');
  await User.updateOne({_id:req.user.id},{$addToSet:{wishlist:p._id}}); res.json({message:'Saved'});
});
router.delete('/wishlist/:id', async (req,res) => {
  await User.updateOne({_id:req.user.id},{$pull:{wishlist:req.params.id}}); res.json({message:'Removed'});
});
router.get('/orders', async (req,res) => res.json(await Order.find({user:req.user.id}).sort({createdAt:-1})));
router.post('/orders', async (req,res) => {
  const {address}=req.body||{};
  if(typeof address!=='string'||address.trim().length<10||address.length>500) fail(400,'Enter a delivery address');
  // A short-lived per-account lease blocks concurrent duplicate checkout and
  // cart writes. Read the cart at acquisition rather than using a stale snapshot.
  const lock=randomUUID(),locked=await User.findOneAndUpdate({_id:req.user.id,...unlockedCart(),'cart.0':{$exists:true}},{$set:{checkoutLock:lock,checkoutLockUntil:new Date(Date.now()+300000)}},{new:true,projection:{cart:1}});
  if(!locked)fail(409,'Your bag is empty or an order is already being placed. Check your bag or orders.');
  // Standalone-compatible demo: conditional reservations plus compensation.
  // A database transaction would be required for crash-atomic multi-document checkout.
  const reserved=[]; let order;
  try {
    for(const i of locked.cart) {
      const p=await Product.findOneAndUpdate({_id:i.product,active:true,stock:{$gte:i.quantity}},{$inc:{stock:-i.quantity}},{new:true});
      if(!p) fail(409,'An item is out of stock');
      reserved.push({product:p._id,name:p.name,pricePaise:p.pricePaise,quantity:i.quantity});
    }
    order=await Order.create({user:req.user.id,items:reserved,totalPaise:reserved.reduce((sum,i)=>sum+i.pricePaise*i.quantity,0),address:address.trim()});
    await User.updateOne({_id:req.user.id,checkoutLock:lock},{$set:{cart:[]},$unset:{checkoutLock:1,checkoutLockUntil:1}});
  } catch(error) {
    // Once the order exists, do not restore the stock of a completed order.
    if(!order)await Promise.all(reserved.map(i=>Product.updateOne({_id:i.product},{$inc:{stock:i.quantity}})));
    await User.updateOne({_id:req.user.id,checkoutLock:lock},{$unset:{checkoutLock:1,checkoutLockUntil:1}});
    throw error;
  }
  res.status(201).json(order);
});
router.get('/admin/orders', admin, async (req,res) => res.json(await Order.find().sort({createdAt:-1})));
router.patch('/admin/orders/:id', admin, async (req,res) => {
  const status=req.body?.status;
  if(status!=='shipped'&&status!=='delivered')fail(400,'Invalid status');
  const previous=status==='shipped'?'placed':'shipped';
  const order=await Order.findOneAndUpdate({_id:req.params.id,status:previous},{status},{new:true});
  if(!order) fail(409,'Order not found or invalid transition'); res.json(order);
});
router.get('/admin/stats', admin, async (req,res) => {const [users,products,orders,suspended,unreadMessages]=await Promise.all([User.countDocuments(),Product.countDocuments({active:true}),Order.countDocuments(),User.countDocuments({suspended:true}),Message.countDocuments({sender:'customer',readAt:{$exists:false}})]);res.json({users,products,orders,suspended,unreadMessages})});
module.exports = router;
