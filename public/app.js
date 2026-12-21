const $=id=>document.getElementById(id);
let token='',user=null,page=1,pages=1,refreshing;
const money=paise=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(paise/100);
function node(tag,text,cls){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e}
function button(text,fn){const b=node('button',text);b.type='button';b.onclick=()=>run(fn);return b}
function notify(message){$('notice').textContent=message}
async function run(fn){try{await fn()}catch(e){notify(e.message)}}
function session(data){token=data.accessToken;user=data.user;updateUI()}
function updateUI(){$('account').textContent=user?'Sign out ('+user.name+')':'Sign in';$('admin-nav').hidden=user?.role!=='admin';document.body.classList.toggle('dark',user?.theme==='dark')}
async function refresh(){
  if(!refreshing)refreshing=fetch('/api/auth/refresh',{method:'POST'}).then(async r=>{
    if(!r.ok)throw Error('Please sign in');session(await r.json());
  }).finally(()=>refreshing=null);
  return refreshing;
}
async function api(path,{method='GET',body}={},retry=true){
  const r=await fetch('/api'+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});
  if(r.status===401&&retry&&!['/auth/login','/auth/register','/auth/refresh','/auth/logout'].includes(path)){try{await refresh()}catch{token='';user=null;updateUI();show('auth');throw Error('Please sign in')}return api(path,{method,body},false)}
  const data=await r.json();if(!r.ok)throw Error(data.message||'Request failed');return data;
}
function show(id){document.querySelectorAll('main>section').forEach(s=>s.hidden=s.id!==id)}
async function view(id){
  if(id!=='catalog'&&!user){show('auth');return}
  show(id);notify('');
  if(id==='catalog')await catalog();
  if(id==='cart')await cart();
  if(id==='wishlist')await wishlist();
  if(id==='orders')renderOrders($('order-list'),await api('/orders'));
  if(id==='admin')await dashboard();
}
function productCard(p,remove=false){
  const c=node('article',undefined,'product');c.append(node('span',p.category,'tag'),node('h3',p.name),node('p',p.description),node('p',money(p.pricePaise),'price'),node('p',p.stock+' in stock'));
  const actions=node('div',undefined,'product-actions');
  const add=button('Add to cart',async()=>{if(!user){show('auth');return}const items=await api('/cart');const old=items.find(i=>i.product?._id===p._id)?.quantity||0;await api('/cart/'+p._id,{method:'PUT',body:{quantity:old+1}});notify('Added to cart')});add.disabled=!p.stock||!p.active;
  actions.append(add,button(remove?'Remove saved':'Save',async()=>{if(!user){show('auth');return}await api('/wishlist/'+p._id,{method:remove?'DELETE':'PUT'});if(remove)await wishlist();else notify('Saved to wishlist')}));
  c.append(actions);return c;
}
async function catalog(){
  const query=new URLSearchParams(new FormData($('filters')));query.set('page',page);
  const data=await api('/products?'+query);pages=data.pages;$('products').replaceChildren(...data.products.map(p=>productCard(p)));
  if(!data.products.length)$('products').append(node('p','No matching products.'));
  $('page').textContent='Page '+page+' of '+pages;$('previous').disabled=page<=1;$('next').disabled=page>=pages;
}
async function wishlist(){const items=await api('/wishlist');$('saved').replaceChildren(...items.filter(Boolean).map(p=>productCard(p,true)));if(!items.length)$('saved').append(node('p','Nothing saved yet.'))}
async function cart(){
  const items=await api('/cart');let total=0;
  $('cart-items').replaceChildren(...items.map(i=>{
    const p=i.product;const row=node('div',undefined,'line');if(p)total+=p.pricePaise*i.quantity;
    row.append(node('strong',p?.name||'Unavailable product'),node('span',p?money(p.pricePaise*i.quantity):'Unavailable'),node('span','Quantity: '+i.quantity));
    if(p){const update=async quantity=>{await api('/cart/'+p._id,{method:'PUT',body:{quantity}});await cart()};row.append(button('−',()=>update(i.quantity-1)),button('+',()=>update(i.quantity+1)),button('Remove',()=>update(0)))}
    return row;
  }));$('cart-total').textContent='Total: '+money(total);$('checkout').hidden=!items.length;
}
function renderOrders(target,orders,isAdmin=false){
  target.replaceChildren(...orders.map(o=>{const row=node('article',undefined,'panel');row.append(node('h3','Order '+o._id.slice(-8)),node('p',o.status.toUpperCase()+' · '+money(o.totalPaise)));for(const i of o.items)row.append(node('p',i.name+' × '+i.quantity));if(isAdmin&&o.status!=='delivered')row.append(button(o.status==='placed'?'Mark shipped':'Mark delivered',async()=>{await api('/admin/orders/'+o._id,{method:'PATCH',body:{status:o.status==='placed'?'shipped':'delivered'}});await dashboard()}));return row}));if(!orders.length)target.append(node('p','No orders yet.'));
}
async function dashboard(){
  const [stats,orders,data]=await Promise.all([api('/admin/stats'),api('/admin/orders'),api('/products')]);
  $('stats').textContent=stats.users+' users · '+stats.products+' active products · '+stats.orders+' orders';
  renderOrders($('admin-orders'),orders,true);
  $('admin-products').replaceChildren(...data.products.map(p=>{const row=node('div',undefined,'line');row.append(node('strong',p.name),node('span',money(p.pricePaise)),button('Edit',()=>{const f=$('product-form');for(const key of ['name','description','category','stock'])f.elements[key].value=p[key];f.elements.id.value=p._id;f.elements.price.value=p.pricePaise/100;f.scrollIntoView()}),button('Archive',async()=>{await api('/products/'+p._id,{method:'DELETE'});await dashboard()}));return row}));
}
function form(id,fn){$(id).onsubmit=e=>{e.preventDefault();const f=e.currentTarget;run(async()=>fn(Object.fromEntries(new FormData(f)),f))}}
document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>run(()=>view(b.dataset.view)));
$('account').onclick=()=>run(async()=>{if(!user){show('auth');return}await api('/auth/logout',{method:'POST'});user=null;token='';updateUI();await view('catalog');notify('Signed out')});
$('theme').onclick=()=>run(async()=>{if(!user){document.body.classList.toggle('dark');return}user=await api('/auth/theme',{method:'PATCH',body:{theme:user.theme==='dark'?'light':'dark'}});updateUI()});
for(const type of ['login','register'])form(type,async(data,f)=>{session(await api('/auth/'+type,{method:'POST',body:data}));f.reset();await view('catalog');notify('Welcome, '+user.name)});
form('filters',async()=>{page=1;await catalog()});
$('previous').onclick=()=>run(async()=>{if(page>1)page--;await catalog()});
$('next').onclick=()=>run(async()=>{if(page<pages)page++;await catalog()});
form('checkout',async(data,f)=>{await api('/orders',{method:'POST',body:data});f.reset();await view('orders');notify('Order placed')});
form('product-form',async(data,f)=>{const id=data.id;await api('/products'+(id?'/'+id:''),{method:id?'PUT':'POST',body:{name:data.name,description:data.description,category:data.category,pricePaise:Math.round(Number(data.price)*100),stock:Number(data.stock)}});f.reset();await dashboard();notify('Product saved')});
run(async()=>{try{await refresh()}catch{}await catalog()});
