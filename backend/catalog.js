// Fictional demo merchandise. Product pictures are representative illustrations.
const types = [
 ['Electronics','Wireless earbuds','earbuds',1799,['Charcoal','Ivory','Slate','Sage','Rose']],
 ['Electronics','Smartwatch','watch',3499,['Midnight','Silver','Sand','Forest','Rose']],
 ['Electronics','Bluetooth speaker','speaker',2499,['Black','Cream','Ocean','Olive','Terracotta']],
 ['Electronics','Mechanical keyboard','keyboard',2999,['Graphite','White','Lilac','Sage','Sand']],
 ['Fashion','Cotton tee','tee',599,['White','Black','Olive','Navy','Clay']],
 ['Fashion','Fleece hoodie','hoodie',1499,['Oat','Charcoal','Forest','Navy','Rose']],
 ['Accessories','Everyday handbag','handbag',1999,['Tan','Black','Ivory','Wine','Olive']],
 ['Fashion','Street sneakers','shoe',2299,['White','Black','Sand','Blue','Grey']],
 ['Home','Ambient table lamp','light',1399,['Cream','Black','Brass','Sage','Terracotta']],
 ['Home','Ceramic planter','plant',699,['Sand','Ivory','Sage','Rust','Charcoal']],
 ['Home','Textured cushion','pillow',799,['Oat','Slate','Rose','Olive','Amber']],
 ['Home','Cookware pot','pot',1899,['Cream','Black','Sage','Blue','Rust']],
 ['Beauty','Signature fragrance','perfume',1499,['Amber','Citrus','Rose','Wood','Fresh']],
 ['Beauty','Daily skincare set','skincare',1199,['Hydrate','Calm','Glow','Fresh','Balance']],
 ['Sports','Studio yoga mat','mat',999,['Sage','Stone','Rose','Navy','Lilac']],
 ['Sports','Insulated bottle','bottle',899,['Black','White','Ocean','Olive','Pink']]
];
const editions = ['Essential','Studio','Select','Signature'];
const demoCatalog = types.flatMap(([category,type,imageKey,base,colors],i)=>editions.flatMap((edition,e)=>colors.map((color,c)=>({
  sku:'SS-DEMO-'+String(i*20+e*5+c+1).padStart(3,'0'),
  name:edition+' '+type+' · '+color,
  description:edition+' edition of our '+type.toLowerCase()+', in '+color.toLowerCase()+'. Representative image; fictional demo merchandise.',
  category,imageKey,variant:color,edition,
  pricePaise:(base+e*Math.round(base*.14)+c*50)*100,
  stock:10+(i*7+e*11+c*3)%66,active:true
}))));
module.exports={demoCatalog};
