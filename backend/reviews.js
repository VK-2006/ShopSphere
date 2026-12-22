const {Router}=require('express');
const {Types}=require('mongoose');
const {Product,Order,Review}=require('./models');
const {protect,admin,fail,paginated}=require('./utils');
const reviewRouter=Router();
const id=value=>{if(!Types.ObjectId.isValid(value))fail(400,'Invalid ID');return new Types.ObjectId(value)};
const visible={hidden:{$ne:true}};
const emptySummary=()=>({average:0,count:0,distribution:[0,0,0,0,0]});
function summarize(groups){
  const result=emptySummary();let total=0;
  for(const row of groups){if(row._id<1||row._id>5)continue;result.distribution[row._id-1]=row.count;result.count+=row.count;total+=row._id*row.count}
  result.average=result.count?Math.round(total/result.count*10)/10:0;return result;
}
// Synthetic examples are generated at read time, never stored as customer reviews.
const sampleTemplates=[
  {rating:5,comment:'I like the look of this option and would consider it for everyday use.'},
  {rating:4,comment:'The listing is easy to understand; more details about the materials would be useful.'},
  {rating:5,comment:'This design stands out to me. I would add it to my shortlist.'},
  {rating:3,comment:'I would compare the available options before deciding which one suits me.'},
  {rating:4,comment:'The product presentation is inviting. I would like to see more close-up photos.'},
  {rating:5,comment:'The style fits what I am looking for in this demo collection.'}
];
function sampleReviews(productId){
  const key=String(productId||'');let seed=0;
  for(const c of key)seed=(Math.imul(seed,31)+c.charCodeAt(0))>>>0;
  return [0,1,2].map((_,i)=>({...sampleTemplates[(seed+i*2+Math.floor(i/2))%sampleTemplates.length],author:'Example review '+(i+1),isDemo:true,verifiedPurchase:false}));
}
function sampleSummary(productId){
  const distribution=[0,0,0,0,0];
  for(const r of sampleReviews(productId))distribution[r.rating-1]++;
  return summarize(distribution.map((count,i)=>({_id:i+1,count})));
}
const withSummary=(p,reviewSummary)=>({...p,reviewSummary,demoReviewSummary:sampleSummary(p._id)});
async function summaries(products){
  const ids=products.map(p=>p._id).filter(Boolean);
  if(!ids.length)return products.map(p=>withSummary(p,emptySummary()));
  const groups=await Review.aggregate([{$match:{product:{$in:ids},...visible}},{$group:{_id:{product:'$product',rating:'$rating'},count:{$sum:1}}}]);
  const map=new Map();
  for(const row of groups){const key=String(row._id.product);if(!map.has(key))map.set(key,[]);map.get(key).push({_id:row._id.rating,count:row.count})}
  return products.map(p=>withSummary(p,summarize(map.get(String(p._id))||[])));
}
async function existingProduct(value){const product=id(value);if(!await Product.exists({_id:product,active:true}))fail(404,'Product not found');return product}
const serialize=r=>({_id:r._id,author:r.author,rating:r.rating,comment:r.comment,createdAt:r.createdAt,helpfulCount:r.helpful?.length||0,verifiedPurchase:r.verifiedPurchase!==false,moderatedAt:r.moderatedAt,moderationReason:r.moderationReason});
function fields(body){const {rating,comment}=body||{};if(!Number.isInteger(rating)||rating<1||rating>5||typeof comment!=='string'||comment.trim().length<10||comment.trim().length>1500)fail(400,'Choose 1–5 stars and write 10–1500 characters.');return {rating,comment:comment.trim()}}
const sorts={latest:{createdAt:-1,_id:-1},highest:{rating:-1,createdAt:-1,_id:-1},lowest:{rating:1,createdAt:-1,_id:-1}};
reviewRouter.get('/products/:id/reviews',async(req,res)=>{
  const product=await existingProduct(req.params.id);
  const page=Math.min(1000,Math.max(1,parseInt(req.query.page,10)||1));
  const filter={product,...visible};
  const order=typeof req.query.sort==='string'&&Object.hasOwn(sorts,req.query.sort)?sorts[req.query.sort]:sorts.latest;
  const read=n=>Review.find(filter).sort(order).skip((n-1)*10).limit(10).lean();
  const [initial,groups]=await Promise.all([read(page),Review.aggregate([{$match:filter},{$group:{_id:'$rating',count:{$sum:1}}}])]);
  const summary=summarize(groups),pages=Math.max(1,Math.ceil(summary.count/10)),actualPage=Math.min(page,pages);
  const rows=actualPage===page?initial:summary.count?await read(actualPage):[];
  res.json({reviews:rows.map(serialize),summary,demoReviews:sampleReviews(product),demoReviewSummary:sampleSummary(product),page:actualPage,pages});
});
reviewRouter.get('/products/:id/my-review',protect,async(req,res)=>{
  const product=await existingProduct(req.params.id);
  const [review,order]=await Promise.all([Review.findOne({product,user:req.user.id}).lean(),Order.exists({user:req.user.id,status:'delivered','items.product':product})]);
  res.json({review:review?{...serialize(review),hidden:review.hidden===true}:null,eligible:true,verifiedPurchase:Boolean(order)});
});
reviewRouter.post('/products/:id/reviews',protect,async(req,res)=>{
  const product=await existingProduct(req.params.id),data=fields(req.body);
  const verifiedPurchase=Boolean(await Order.exists({user:req.user.id,status:'delivered','items.product':product}));
  try{await Review.create({product,user:req.user.id,author:req.user.name,verifiedPurchase,...data})}catch(error){if(error.code===11000)fail(409,'You have already reviewed this product. Edit your existing review.');throw error}
  res.status(201).json({message:'Review published'});
});
reviewRouter.put('/reviews/:id',protect,async(req,res)=>{
  const review=await Review.findOneAndUpdate({_id:id(req.params.id),user:req.user.id,hidden:{$ne:true}},{$set:fields(req.body),$unset:{moderatedAt:1,moderationReason:1}},{new:true,runValidators:true});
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
  const filter=req.query.reported==='1'?{'reports.0':{$exists:true}}:{};
  const page=Math.min(1000,Math.max(1,parseInt(req.query.page,10)||1));
  const {rows:reviews,...info}=await paginated(page,20,n=>Review.find(filter).sort({updatedAt:-1,_id:-1}).skip((n-1)*20).limit(20).populate('product','name').lean(),()=>Review.countDocuments(filter));
  res.json({reviews:reviews.map(r=>({...serialize(r),product:r.product?.name,hidden:r.hidden,reportCount:r.reports?.length||0})),...info});
});
reviewRouter.patch('/admin/reviews/:id',protect,admin,async(req,res)=>{
  if(typeof req.body?.hidden!=='boolean')fail(400,'Invalid moderation action');
  if(!await Review.findByIdAndUpdate(id(req.params.id),{$set:{hidden:req.body.hidden}}))fail(404,'Review not found');
  res.json({message:'Review moderation updated'});
});
// Admins may redact or edit review text, but cannot alter a customer's star rating.
reviewRouter.put('/admin/reviews/:id',protect,admin,async(req,res)=>{
  const comment=req.body?.comment,reason=req.body?.reason;
  if(typeof comment!=='string'||comment.trim().length<10||comment.trim().length>1500||typeof reason!=='string'||!reason.trim()||reason.length>300)fail(400,'Enter a review comment (10–1500 characters) and moderation reason.');
  const review=await Review.findById(id(req.params.id)).select('+originalComment');
  if(!review)fail(404,'Review not found');
  if(!review.originalComment)review.originalComment=review.comment;
  review.comment=comment.trim();review.moderatedAt=new Date();review.moderationReason=reason.trim();await review.save();
  res.json({message:'Review text updated and marked as moderated'});
});
reviewRouter.delete('/admin/reviews/:id',protect,admin,async(req,res)=>{
  if(!await Review.findOneAndDelete({_id:id(req.params.id)}))fail(404,'Review not found');res.json({message:'Review deleted'});
});
module.exports={reviewRouter,summaries,summarize,fields,sampleReviews,sampleSummary,serialize};
