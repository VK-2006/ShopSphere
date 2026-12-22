const {test}=require('node:test');
const assert=require('node:assert/strict');
const {Types}=require('mongoose');
const {Review}=require('../backend/models');
const {summarize,summaries,fields,sampleReviews,sampleSummary,serialize}=require('../backend/reviews');
test('review summary calculates true average and distribution',()=>{
  assert.deepEqual(summarize([{_id:5,count:3},{_id:3,count:1}]),{average:4.5,count:4,distribution:[0,0,1,0,3]});
  assert.equal(summarize([]).count,0);
});
test('product ratings remain independent and empty products get no invented ratings',async()=>{
  const a=new Types.ObjectId(),b=new Types.ObjectId(),c=new Types.ObjectId(),original=Review.aggregate;
  Review.aggregate=async()=>[{_id:{product:a,rating:5},count:2},{_id:{product:b,rating:2},count:1}];
  try{const result=await summaries([{_id:a},{_id:b},{_id:c}]);assert.deepEqual(result.map(p=>p.reviewSummary.average),[5,2,0]);assert.deepEqual(result.map(p=>p.reviewSummary.count),[2,1,0]);}finally{Review.aggregate=original}
});
test('rating and written review validation',()=>{
  assert.throws(()=>fields({rating:6,comment:'Long enough review'}),{status:400});
  assert.throws(()=>fields({rating:4,comment:'short'}),{status:400});
  assert.throws(()=>fields({rating:2.5,comment:'Long enough review'}),{status:400});
  assert.deepEqual(fields({rating:4,comment:'  Good demo experience  '}),{rating:4,comment:'Good demo experience'});
});

test('every catalog product has three stable labeled samples without fake customer ratings',()=>{
  const {demoCatalog}=require('../backend/catalog');
  for(const p of demoCatalog){
    const rows=sampleReviews(p);
    assert.equal(rows.length,3);assert.deepEqual(rows,sampleReviews(p));
    assert.equal(new Set(rows.map(r=>r.comment)).size,3);
    assert.ok(rows.every(r=>r.isDemo&&!r.verifiedPurchase&&!r._id));
    assert.equal(new Set(rows.map(r=>r.author)).size,3);
    assert.ok(rows.every(r=>r.author.match(/^[A-Z][a-z]+ [A-Z]\.$/)&&r.title&&r.comment.includes(p.name)&&r.comment.length>=250));
    assert.equal(rows.reduce((sum,r)=>sum+r.rating,0)/3, sampleSummary(p).distribution.reduce((sum,count,i)=>sum+count*(i+1),0)/3);
    assert.equal(sampleSummary(p).count,3);
  }
  assert.equal(serialize({verifiedPurchase:false}).verifiedPurchase,false);
  assert.equal(serialize({}).verifiedPurchase,true); // legacy delivered-order reviews
});
test('demo samples remain separate from real review summaries',async()=>{
  const product=new Types.ObjectId(),original=Review.aggregate;
  Review.aggregate=async()=>[{_id:{product,rating:1},count:1}];
  try{const [p]=await summaries([{_id:product}]);assert.equal(p.reviewSummary.average,1);assert.equal(p.reviewSummary.count,1);assert.equal(p.demoReviewSummary.count,3)}finally{Review.aggregate=original}
});

test('sample reviews use product-specific details and safe fallback for newly added products',()=>{
  const a={_id:new Types.ObjectId(),name:'Example earbuds',imageKey:'earbuds'};
  const b={_id:a._id,name:'Example planter',imageKey:'plant'};
  assert.match(sampleReviews(a)[0].comment,/audio clarity/);
  assert.match(sampleReviews(b)[0].comment,/pot size/);
  assert.deepEqual(sampleSummary(a),sampleSummary(b));
  const custom={_id:new Types.ObjectId(),name:'New custom item',category:'Other'};
  assert.ok(sampleReviews(custom).every(r=>r.comment.includes(custom.name)&&r.isDemo));
});
