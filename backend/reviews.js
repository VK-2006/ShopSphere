const {Router}=require('express');
const {Types}=require('mongoose');
const {Product,Order,Review}=require('./models');
const {protect,admin,fail}=require('./utils');
const reviewRouter=Router();
const id=value=>{if(!Types.ObjectId.isValid(value))fail(400,'Invalid ID');return new Types.ObjectId(value)};
const visible={hidden:{$ne:true}};
const emptySummary=()=>({average:0,count:0,distribution:[0,0,0,0,0]});
function summarize(groups){
  const result=emptySummary();let total=0;
  for(const row of groups){if(row._id<1||row._id>5)continue;result.distribution[row._id-1]=row.count;result.count+=row.count;total+=row._id*row.count}
  result.average=result.count?Math.round(total/result.count*10)/10:0;return result;
}
async function summaries(products){
  const ids=products.map(p=>p._id).filter(Boolean);
  if(!ids.length)return products.map(p=>({...p,reviewSummary:emptySummary()}));
  const groups=await Review.aggregate([{$match:{product:{$in:ids},...visible}},{$group:{_id:{product:'$product',rating:'$rating'},count:{$sum:1}}}]);
  const map=new Map();
  for(const row of groups){const key=String(row._id.product);if(!map.has(key))map.set(key,[]);map.get(key).push({_id:row._id.rating,count:row.count})}
  return products.map(p=>({...p,reviewSummary:summarize(map.get(String(p._id))||[])}));
}
async function existingProduct(value){const product=id(value);if(!await Product.exists({_id:product,active:true}))fail(404,'Product not found');return product}
const serialize=r=>({_id:r._id,author:r.author,rating:r.rating,comment:r.comment,createdAt:r.createdAt,helpfulCount:r.helpful?.length||0,verifiedPurchase:true});
function fields(body){const {rating,comment}=body||{};if(!Number.isInteger(rating)||rating<1||rating>5||typeof comment!=='string'||comment.trim().length<10||comment.trim().length>1500)fail(400,'Choose 1–5 stars and write 10–1500 characters.');return {rating,comment:comment.trim()}}
const sorts={latest:{createdAt:-1,_id:-1},highest:{rating:-1,createdAt:-1,_id:-1},lowest:{rating:1,createdAt:-1,_id:-1}};
reviewRouter.get('/products/:id/reviews',async(req,res)=>{
  const product=await existingProduct(req.params.id);
  const page=Math.min(1000,Math.max(1,parseInt(req.query.page,10)||1));
  const filter={product,...visible};
  const [rows,groups]=await Promise.all([Review.find(filter).sort(Object.hasOwn(sorts,req.query.sort)?sorts[req.query.sort]:sorts.latest).skip((page-1)*10).limit(10).lean(),Review.aggregate([{$match:filter},{$group:{_id:'$rating',count:{$sum:1}}}])]);
  const summary=summarize(groups);
  res.json({reviews:rows.map(serialize),summary,page,pages:Math.max(1,Math.ceil(summary.count/10))});
});
reviewRouter.get('/products/:id/my-review',protect,async(req,res)=>{
  const product=await existingProduct(req.params.id);
  const [review,order]=await Promise.all([Review.findOne({product,user:req.user.id}).lean(),Order.exists({user:req.user.id,status:'delivered','items.product':product})]);
  res.json({review:review?{...serialize(review),hidden:review.hidden===true}:null,eligible:Boolean(order)});
});
reviewRouter.post('/products/:id/reviews',protect,async(req,res)=>{
  const product=await existingProduct(req.params.id),data=fields(req.body);
  if(!await Order.exists({user:req.user.id,status:'delivered','items.product':product}))fail(403,'Reviews are available after your demo order is delivered.');
  try{await Review.create({product,user:req.user.id,author:req.user.name,...data})}catch(error){if(error.code===11000)fail(409,'You have already reviewed this product. Edit your existing review.');throw error}
  res.status(201).json({message:'Review published'});
});
reviewRouter.put('/reviews/:id',protect,async(req,res)=>{
  const review=await Review.findOneAndUpdate({_id:id(req.params.id),user:req.user.id,hidden:{$ne:true}},{$set:fields(req.body)},{new:true,runValidators:true});
  if(!review)fail(404,'Review not found or moderated');res.json({message:'Review updated'});
});
reviewRouter.delete('/reviews/:id',protect,async(req,res)=>{
  if(!await Review.findOneAndDelete({_id:id(req.params.id),user:req.user.id}))fail(404,'Review not found');res.json({message:'Review deleted'});
});
for(const [action,key] of [['helpful','helpful'],['report','reports']])reviewRouter.post('/reviews/:id/'+action,protect,async(req,res)=>{
  const review=await Review.findOneAndUpdate({_id:id(req.params.id),...visible,user:{$ne:req.user.id}},{$addToSet:{[key]:req.user.id}},{new:true});
  if(!review)fail(404,'Review not found or this is your own review');
  res.json({message:action==='helpful'?'Helpful vote saved':'Review reported',helpfulCount:review.helpful.length});
});
reviewRouter.get('/admin/reviews',protect,admin,async(req,res)=>{
  const reviews=await Review.find({'reports.0':{$exists:true}}).sort({updatedAt:-1}).limit(50).populate('product','name').lean();
  res.json(reviews.map(r=>({...serialize(r),product:r.product?.name,hidden:r.hidden,reportCount:r.reports.length})));
});
reviewRouter.patch('/admin/reviews/:id',protect,admin,async(req,res)=>{
  if(typeof req.body?.hidden!=='boolean')fail(400,'Invalid moderation action');
  if(!await Review.findByIdAndUpdate(id(req.params.id),{$set:{hidden:req.body.hidden}}))fail(404,'Review not found');
  res.json({message:'Review moderation updated'});
});
module.exports={reviewRouter,summaries,summarize,fields};
