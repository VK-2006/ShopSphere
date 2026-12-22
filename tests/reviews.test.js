const {test}=require('node:test');
const assert=require('node:assert/strict');
const {Types}=require('mongoose');
const {Review}=require('../backend/models');
const {summarize,summaries,fields}=require('../backend/reviews');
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
