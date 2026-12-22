// Fictional examples for the demo storefront. No real identities, purchase claims,
// measurements or firsthand experiences are represented here.
const names=['Aarav M.','Ananya R.','Rohan K.','Meera S.','Vihaan P.','Ishita B.','Arjun N.','Kavya D.','Aditya V.','Diya C.','Siddharth J.','Priya L.','Nikhil T.','Sana A.','Rahul G.','Neha H.','Vikram E.','Riya F.','Kiran W.','Aditi Q.','Harsh U.','Tanvi Z.','Dev O.','Naina I.','Manav Y.','Pooja X.','Reyansh S.','Sneha K.','Akash R.','Maya P.'];
// Each product family has three different review perspectives: use, practical
// comparison, and information the shopper would want before deciding.
const profiles={
  earbuds:['A compact option for music, calls and commuting','ear-tip fit, audio clarity and battery life','the charging case, microphone performance and pairing compatibility'],
  watch:['A wearable for everyday notifications and activity tracking','screen readability, strap comfort and battery life','supported phone models, sensor accuracy and charging time'],
  speaker:['A portable option for listening at home or with friends','sound balance, portability and playback time','speaker dimensions, connectivity and water-resistance information'],
  keyboard:['A desktop accessory for study, office work or gaming','key feel, layout and typing comfort','switch type, connection options and whether replacement keycaps are supported'],
  tee:['A simple piece for casual outfits and layering','fabric feel, fit and ease of care','a size chart, fabric composition and washing instructions'],
  hoodie:['A relaxed layer for cooler days and casual outfits','warmth, sleeve fit and flexibility','fabric weight, measurements and care instructions'],
  handbag:['An everyday accessory for work, errands and travel','compartment layout, strap comfort and carrying capacity','bag dimensions, closure type and lining material'],
  shoe:['A casual pair for walking and everyday outfits','sole flexibility, sizing and cushioning','a detailed size guide, outsole material and care recommendations'],
  light:['An accent piece for a desk, bedside table or reading corner','light warmth, placement and ease of use','bulb compatibility, cord length and available brightness settings'],
  plant:['A decorative option for small indoor plants or shelves','pot size, stability and appearance','drainage holes, inner dimensions and cleaning instructions'],
  pillow:['A decorative accent for a sofa, reading chair or bedroom','texture, support and colour coordination','cover material, filling details and whether the cover can be removed'],
  pot:['A practical option for everyday kitchen preparation','capacity, handle comfort and cleaning','stove compatibility, coating details and lid dimensions'],
  perfume:['A fragrance option for daily routines or special occasions','fragrance notes, intensity and overall scent profile','bottle size, ingredient information and guidance on sampling'],
  skincare:['A skincare option to compare for a daily routine','ingredient transparency, skin-type suitability and ease of use','full ingredient lists, application directions and any relevant cautions'],
  mat:['A fitness accessory for stretching, yoga or home workouts','surface grip, thickness and portability','mat dimensions, material and cleaning recommendations'],
  bottle:['An accessory for carrying drinks during work, college or travel','capacity, lid design and ease of cleaning','insulation specifications, leak-resistance details and whether it fits common bottle holders']
};
const categories={
  Electronics:['A practical option for daily technology needs','ease of use, compatibility and portability','technical specifications, included accessories and warranty details'],
  Fashion:['An option for everyday styling and wardrobe basics','fit, material and comfort','measurements, fabric information and care instructions'],
  Accessories:['An accessory to coordinate with everyday outfits','size, materials and usability','dimensions, construction details and care guidance'],
  Home:['An option to coordinate with an everyday living space','dimensions, finish and maintenance','material specifications, care instructions and practical setup details'],
  Beauty:['An option to compare for a personal care routine','ingredient transparency and suitability','ingredients, application guidance and usage cautions'],
  Sports:['An option for exercise and everyday activity','fit, portability and ease of use','dimensions, material and care guidance']
};
const fallback=['An option to consider for everyday use','design, practicality and value','dimensions, material information and care or usage instructions'];
function seedFor(product){
  const key=String(product?._id||product?.sku||product||'');let seed=0;
  for(const c of key)seed=(Math.imul(seed,31)+c.charCodeAt(0))>>>0;
  return seed;
}
// Keep existing product demo scores stable when expanding the written reviews.
function sampleRatings(product){
  const seed=seedFor(product),ratings=[5,4,5,3,4,5];
  return [0,1,2].map(i=>ratings[(seed+i*2+Math.floor(i/2))%ratings.length]);
}
function sampleReviews(product){
  const seed=seedFor(product),label=typeof product==='object'&&product?.name?product.name:'this product';
  const [purpose,criteria,details]=(Object.hasOwn(profiles,product?.imageKey)?profiles[product.imageKey]:Object.hasOwn(categories,product?.category)?categories[product.category]:fallback);
  const ratings=sampleRatings(product),nameIndex=seed%names.length;
  const comments=[
    {title:'Thoughtful everyday option',comment:`I would shortlist the ${label} because it looks like ${purpose.charAt(0).toLowerCase()+purpose.slice(1)}. The design and presentation make it easy to imagine where it might fit into my routine. Before choosing, I would pay particular attention to ${criteria}. Based on the listing alone, the overall concept appeals to me, although the actual product performance would still need to be assessed.`},
    {title:'Promising design, more details welcome',comment:`The ${label} has a presentation that would catch my attention while comparing similar products. I appreciate being able to evaluate the design and intended purpose, but I would also want information about ${details}. That would make it easier to compare alternatives fairly and decide whether it represents good value for my needs. I would keep it on my shortlist while checking those details.`},
    {title:'A practical comparison',comment:`When considering the ${label}, I would focus on ${criteria} rather than choosing purely by appearance. I would compare the product information and price against other options in the same category, then look for clearer information about ${details}. It could suit the right shopper, but my final choice would depend on those specifications and real customer feedback. The design gives me a useful starting point for that comparison.`}
  ];
  return comments.map((r,i)=>({...r,rating:ratings[i],author:names[(nameIndex+i*7)%names.length],isDemo:true,verifiedPurchase:false}));
}
module.exports={sampleReviews,sampleRatings};
