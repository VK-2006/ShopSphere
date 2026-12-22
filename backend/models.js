const mongoose = require('mongoose');
const { Schema } = mongoose;
const ref = model => ({ type: Schema.Types.ObjectId, ref: model, required: true });
const item = new Schema({ product: ref('Product'), quantity: { type: Number, min: 1, max: 99, required: true } }, { _id: false });
const User = mongoose.model('User', new Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  password: { type: String, required: true, select: false },
  role: { type: String, enum: ['customer', 'admin'], default: 'customer' },
  suspended: { type:Boolean, default:false },
  suspendedAt: Date, suspensionReason: {type:String,maxlength:300},
  theme: { type: String, enum: ['light', 'dark'], default: 'light' },
  phone: { type: String, trim:true, maxlength:25, default:'' },
  address: { type: String, trim:true, maxlength:500, default:'' },
  cart: [item], wishlist: [ref('Product')],
  checkoutLock: { type: String, select:false },
  checkoutLockUntil: { type: Date, select:false }
}, { timestamps: true }));
const Product = mongoose.model('Product', new Schema({
  name: { type: String, required: true, maxlength: 120 },
  description: { type: String, required: true, maxlength: 2000 },
  category: { type: String, required: true, maxlength: 50 },
  pricePaise: { type: Number, required: true, min: 0, validate: Number.isSafeInteger },
  stock: { type: Number, required: true, min: 0, validate: Number.isSafeInteger },
  sku: { type: String, unique: true, sparse: true },
  imageKey: String, variant: String, edition: String,
  active: { type: Boolean, default: true }
}, { timestamps: true }));
const Session = mongoose.model('Session', new Schema({
  user: ref('User'), hash: { type: String, required: true, unique: true },
  expiresAt: { type: Date, required: true, index: { expires: 0 } }
}, { timestamps: true }));
const Order = mongoose.model('Order', new Schema({
  user: ref('User'), items: [{ product: ref('Product'), name: String, pricePaise: Number, quantity: Number }],
  totalPaise: { type: Number, required: true }, address: { type: String, required: true },
  paymentMethod: { type: String, enum: ['cod'], default: 'cod' },
  status: { type: String, enum: ['placed', 'shipped', 'delivered'], default: 'placed' }
}, { timestamps: true }));
const Otp = mongoose.model('Otp', new Schema({
  _id: String, challenge: {type:String,required:true}, email: String,
  purpose: {type:String,enum:['login','register']}, user: Schema.Types.ObjectId,
  name: String, passwordHash: {type:String,select:false}, loginProof: {type:String,select:false}, digest: {type:String,select:false},
  attempts: Number, expiresAt: {type:Date,index:{expires:0}}, nextSendAt: Date,
  consumed: {type:Boolean,default:false}
}, {timestamps:true}));
const Contact = mongoose.model('Contact', new Schema({
  name: {type:String,required:true,trim:true,maxlength:80},
  email: {type:String,required:true,trim:true,lowercase:true,maxlength:254},
  topic: {type:String,enum:['Order question','Account help','Product question','Feedback','Other'],required:true},
  message: {type:String,required:true,trim:true,maxlength:2000},
  status: {type:String,enum:['new','resolved'],default:'new'}
}, {timestamps:true}));
const reviewSchema = new Schema({
  product: ref('Product'), user: ref('User'),
  author: {type:String,required:true,maxlength:80},
  rating: {type:Number,required:true,min:1,max:5,validate:Number.isInteger},
  comment: {type:String,required:true,trim:true,minlength:10,maxlength:1500},
  // Legacy reviews required a delivered order; new reviews explicitly record eligibility.
  verifiedPurchase: {type:Boolean,default:true},
  hidden: {type:Boolean,default:false},
  moderatedAt: Date, moderationReason: {type:String,maxlength:300},
  originalComment: {type:String,select:false},
  helpful: [{type:Schema.Types.ObjectId,ref:'User'}],
  reports: [{type:Schema.Types.ObjectId,ref:'User'}]
}, {timestamps:true});
reviewSchema.index({product:1,user:1},{unique:true});
reviewSchema.index({product:1,hidden:1,createdAt:-1});
const Review = mongoose.model('Review',reviewSchema);
const Message = mongoose.model('Message',new Schema({
  user: ref('User'), sender: {type:String,enum:['admin','customer'],required:true},
  senderName: {type:String,required:true,maxlength:80},
  body: {type:String,trim:true,required:true,maxlength:2000},
  readAt: Date
},{timestamps:true}));
Message.schema.index({user:1,createdAt:-1});
module.exports = { User, Product, Session, Order, Otp, Contact, Review, Message };
