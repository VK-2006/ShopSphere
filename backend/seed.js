require('dotenv').config();
const mongoose=require('mongoose');
const bcrypt=require('bcryptjs');
const {User,Product}=require('./models');
const {validEmail,validPassword}=require('./utils');
async function seed(){
  await mongoose.connect(process.env.MONGO_URI||'mongodb://127.0.0.1:27017/shopsphere');
  for(const [name,category,pricePaise,stock,description] of [
    ['Everyday backpack','Accessories',149900,25,'Lightweight carry for campus and work.'],
    ['Wireless headphones','Electronics',229900,15,'Comfortable over-ear headphones.'],
    ['Desk lamp','Home',99900,18,'Adjustable warm light for your desk.'],
    ['Classic sneakers','Fashion',189900,20,'Simple everyday shoes.']
  ]) await Product.updateOne({name},{$setOnInsert:{name,category,pricePaise,stock,description}},{upsert:true});
  await Product.bulkWrite(require('./catalog').demoCatalog.map(product=>({
    updateOne:{filter:{sku:product.sku},update:{$setOnInsert:product},upsert:true}
  })));
  const email=process.env.ADMIN_EMAIL,password=process.env.ADMIN_PASSWORD;
  if(email || password){
    if(!validEmail(email)||!validPassword(password)) throw Error('Set valid ADMIN_EMAIL and ADMIN_PASSWORD');
    const existing=await User.findOne({email:email.toLowerCase()});
    if(existing) console.log('Admin seed skipped: account already exists');
    else await User.create({name:'Store Admin',email,password:await bcrypt.hash(password,12),role:'admin'});
  }
  console.log('Sample catalog seeded');
}
seed().catch(e=>{console.error(e.message);process.exitCode=1}).finally(()=>mongoose.disconnect());
