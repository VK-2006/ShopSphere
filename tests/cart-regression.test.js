const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {Types}=require('mongoose');
const {User,Session,Product,Order}=require('../backend/models');
const {accessToken,publicUser}=require('../backend/utils');
const app=require('../backend/server');
process.env.JWT_SECRET='local-only-test-secret-for-cart-regression';
const userId=new Types.ObjectId(),productId=new Types.ObjectId(),sessionId=new Types.ObjectId();
let server,base,token,lastFilter,lastPipeline,cart=[],locked=false,stock=5,orders=0,reservationDelay=0;
const original={User:{findById:User.findById,findOneAndUpdate:User.findOneAndUpdate,updateOne:User.updateOne},Session:{findOne:Session.findOne},Product:{findOne:Product.findOne,findOneAndUpdate:Product.findOneAndUpdate,updateOne:Product.updateOne},Order:{create:Order.create}};
before(async()=>{
  token=accessToken({_id:userId},{_id:sessionId});
  Session.findOne=async()=>({_id:sessionId});
  User.findById=async()=>({_id:userId,id:String(userId),role:'customer',cart:cart.slice()});
  Product.findOne=()=>({select:()=>({lean:async()=>({_id:productId,stock})})});
  User.findOneAndUpdate=async(filter,update)=>{
    lastFilter=filter;assert.ok(filter.$or,'cart writes must respect checkout lease');
    if(locked)return null;
    if(!Array.isArray(update)){if(!cart.length)return null;locked=true;return{cart:cart.slice()}}
    lastPipeline=update;
    // Pass through Mongoose's real casting logic before simulating the DB update.
    const query=original.User.findOneAndUpdate.call(User,filter,update);
    assert.doesNotThrow(()=>query.cast());assert.doesNotThrow(()=>query._castUpdate(query.getUpdate()));
    const expression=update[0].$set.cart.$concatArrays;
    if(!expression){cart=[];return{cart}}
    const item=expression[1][0];assert.equal(String(item.product),String(productId));
    const n=typeof item.quantity==='number'?item.quantity:(cart[0]?.quantity||0)+item.quantity.$add[1];
    if(filter.$expr&&n>filter.$expr.$lte[1])return null;
    cart=[{product:productId,quantity:n}];return{cart};
  };
  User.updateOne=async(filter,update)=>{assert.equal(typeof filter.checkoutLock,'string');if(update.$set?.cart)cart=[];locked=false;return{modifiedCount:1}};
  Product.findOneAndUpdate=async(_filter,update)=>{if(reservationDelay)await new Promise(r=>setTimeout(r,reservationDelay));if(stock+update.$inc.stock<0)return null;stock+=update.$inc.stock;return{_id:productId,name:'Example',pricePaise:100}};
  Product.updateOne=async(_filter,update)=>{stock+=update.$inc.stock};
  Order.create=async data=>{orders++;return{_id:new Types.ObjectId(),...data}};
  await new Promise(resolve=>server=app.listen(0,'127.0.0.1',resolve));base='http://127.0.0.1:'+server.address().port;
});
after(async()=>{for(const [model,methods] of [[User,original.User],[Session,original.Session],[Product,original.Product],[Order,original.Order]])Object.assign(model,methods);await new Promise(resolve=>server.close(resolve))});
const request=(path,method,body,auth=true)=>fetch(base+'/api'+path,{method,headers:{'Content-Type':'application/json',...(auth?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});
test('account summary avoids extra cart and wishlist reads and excludes private credentials',()=>{const data=publicUser({_id:userId,cart:[{quantity:2},{quantity:3}],wishlist:[productId],password:'secret'});assert.equal(data.bagCount,5);assert.deepEqual(data.wishlistIds,[String(productId)]);assert.equal(data.password,undefined)});
test('one-request add validates quantity, auth and atomically caps stock',async()=>{
  const path='/cart/'+productId+'/add';assert.equal((await request(path,'POST',{quantity:1},false)).status,401);
  assert.equal((await request(path,'POST',{quantity:0})).status,400);
  assert.equal((await request('/cart/bad/add','POST',{quantity:1})).status,400);
  assert.equal((await (await request(path,'POST',{quantity:2})).json()).bagCount,2);
  assert.equal((await (await request(path,'POST',{quantity:2})).json()).bagCount,4);
  assert.ok(lastFilter.$expr);assert.equal(lastFilter.$expr.$lte[1],5);assert.ok(lastPipeline[0].$set.cart.$concatArrays);
  assert.equal((await request(path,'POST',{quantity:2})).status,409);assert.equal(cart[0].quantity,4);
});
test('cart quantities can be updated and removed without deleting other fields',async()=>{
  const path='/cart/'+productId;assert.equal((await (await request(path,'PUT',{quantity:2})).json()).bagCount,2);
  assert.equal((await (await request(path,'PUT',{quantity:0})).json()).bagCount,0);assert.ok(lastPipeline[0].$set.cart.$filter);
});
test('concurrent checkout is rejected and reserves stock once',async()=>{
  cart=[{product:productId,quantity:2}];stock=5;orders=0;reservationDelay=70;
  const results=await Promise.all([request('/orders','POST',{address:'Example delivery location'}),request('/orders','POST',{address:'Example delivery location'})]);
  assert.deepEqual(results.map(r=>r.status).sort(),[201,409]);assert.equal(orders,1);assert.equal(stock,3);assert.deepEqual(cart,[]);assert.equal(locked,false);reservationDelay=0;
});
test('checkout with unavailable stock releases lease and keeps bag',async()=>{
  cart=[{product:productId,quantity:4}];stock=3;
  const result=await request('/orders','POST',{address:'Example delivery location'});assert.equal(result.status,409);assert.equal(locked,false);assert.equal(cart[0].quantity,4);assert.equal(stock,3);
});
