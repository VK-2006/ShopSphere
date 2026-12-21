const router = require('express').Router();
const { Product, User, Order, Contact } = require('./models');
const { protect, admin, fail, validEmail } = require('./utils');
const escapeRegex = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
router.get('/products', async (req, res) => {
  const { search = '', category = '', sort = 'newest' } = req.query;
  if (typeof search !== 'string' || typeof category !== 'string') fail(400, 'Invalid filters');
  const filter = { active: true };
  if (search) { const match={ $regex: escapeRegex(search.slice(0,100)), $options: 'i' }; filter.$or=['name','category','variant'].map(k=>({[k]:match})); }
  if (category) filter.category = category;
  const page = Math.min(1000, Math.max(1, parseInt(req.query.page, 10) || 1));
  const order = sort === 'price-low' ? { pricePaise: 1, _id: 1 } : sort === 'price-high' ? { pricePaise: -1, _id: 1 } : { createdAt: -1, _id: -1 };
  const [products, total] = await Promise.all([Product.find(filter).select('_id sku name description category pricePaise stock active imageKey variant edition').sort(order).skip((page-1)*12).limit(12).lean(), Product.countDocuments(filter)]);
  // The catalog contains public products, never session or customer data.
  // Search and administrative fresh reads are intentionally not cached.
  if (!search && !req.query.fresh && !req.get('authorization')) {
    res.set('Cache-Control','public, max-age=5');
    res.set('Vercel-CDN-Cache-Control','public, s-maxage=30, stale-while-revalidate=30');
  }
  res.json({ products, page, pages: Math.max(1, Math.ceil(total/12)), total });
});
router.get('/products/:id', async (req,res) => {
  const product = await Product.findOne({ _id: req.params.id, active: true });
  if (!product) fail(404, 'Product not found');
  res.json(product);
});
function productFields(body) {
  const {name, description, category, pricePaise, stock} = body;
  if (![name,description,category].every(v => typeof v === 'string' && v.trim()) || !Number.isSafeInteger(pricePaise) || pricePaise < 0 || pricePaise > 1000000000 || !Number.isSafeInteger(stock) || stock < 0) fail(400, 'Invalid product details');
  return { name, description, category, pricePaise, stock };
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
router.use(protect);
router.get('/admin/contact',admin,async(req,res)=>{
  const page=Math.min(1000,Math.max(1,parseInt(req.query.page,10)||1));
  const [messages,total]=await Promise.all([Contact.find().sort({createdAt:-1,_id:-1}).skip((page-1)*20).limit(20).lean(),Contact.countDocuments()]);
  res.json({messages,page,pages:Math.max(1,Math.ceil(total/20)),total});
});
router.patch('/admin/contact/:id',admin,async(req,res)=>{
  if(!['new','resolved'].includes(req.body?.status))fail(400,'Invalid support status');
  const message=await Contact.findByIdAndUpdate(req.params.id,{$set:{status:req.body.status}},{new:true,runValidators:true});
  if(!message)fail(404,'Message not found');
  res.json({status:message.status});
});
router.get('/cart', async (req,res) => res.json((await User.findById(req.user.id).populate('cart.product')).cart));
router.put('/cart/:id', async (req,res) => {
  const q = req.body.quantity;
  if (!Number.isInteger(q) || q < 0 || q > 99) fail(400,'Invalid quantity');
  const p = q && await Product.findOne({_id:req.params.id,active:true});
  if (q && (!p || p.stock < q)) fail(400,'Not enough stock');
  const cart = req.user.cart.filter(i => String(i.product)!==req.params.id);
  if (q) cart.push({product:req.params.id,quantity:q});
  req.user.cart=cart; await req.user.save(); res.json({message:'Cart updated'});
});
router.get('/wishlist', async (req,res) => res.json((await User.findById(req.user.id).populate('wishlist')).wishlist));
router.put('/wishlist/:id', async (req,res) => {
  const p=await Product.findOne({_id:req.params.id,active:true}); if(!p) fail(404,'Product not found');
  await User.updateOne({_id:req.user.id},{$addToSet:{wishlist:p._id}}); res.json({message:'Saved'});
});
router.delete('/wishlist/:id', async (req,res) => {
  await User.updateOne({_id:req.user.id},{$pull:{wishlist:req.params.id}}); res.json({message:'Removed'});
});
router.get('/orders', async (req,res) => res.json(await Order.find({user:req.user.id}).sort({createdAt:-1})));
router.post('/orders', async (req,res) => {
  const {address}=req.body;
  if(typeof address!=='string'||address.trim().length<10||address.length>500) fail(400,'Enter a delivery address');
  if(!req.user.cart.length) fail(400,'Cart is empty');
  // Standalone MongoDB demo: stock changes are conditional, but not a multi-document transaction.
  const reserved=[]; let order;
  try {
    for(const i of req.user.cart) {
      const p=await Product.findOneAndUpdate({_id:i.product,active:true,stock:{$gte:i.quantity}},{$inc:{stock:-i.quantity}},{new:true});
      if(!p) fail(409,'An item is out of stock');
      reserved.push({product:p._id,name:p.name,pricePaise:p.pricePaise,quantity:i.quantity});
    }
    order=await Order.create({user:req.user.id,items:reserved,totalPaise:reserved.reduce((sum,i)=>sum+i.pricePaise*i.quantity,0),address:address.trim()});
  } catch(error) {
    await Promise.all(reserved.map(i=>Product.updateOne({_id:i.product},{$inc:{stock:i.quantity}})));
    throw error;
  }
  await User.updateOne({_id:req.user.id},{$set:{cart:[]}});
  res.status(201).json(order);
});
router.get('/admin/orders', admin, async (req,res) => res.json(await Order.find().sort({createdAt:-1})));
router.patch('/admin/orders/:id', admin, async (req,res) => {
  const previous={shipped:'placed',delivered:'shipped'}[req.body.status];
  if(!previous) fail(400,'Invalid status');
  const order=await Order.findOneAndUpdate({_id:req.params.id,status:previous},{status:req.body.status},{new:true});
  if(!order) fail(409,'Order not found or invalid transition'); res.json(order);
});
router.get('/admin/stats', admin, async (req,res) => res.json({users:await User.countDocuments(),products:await Product.countDocuments({active:true}),orders:await Order.countDocuments()}));
module.exports = router;
