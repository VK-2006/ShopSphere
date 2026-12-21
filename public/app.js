// ShopSphere storefront: vanilla JavaScript, same-origin REST API, in-memory JWT.
const $ = id => document.getElementById(id);
let token = '', user = null, page = 1, pages = 1, refreshing, toastTimer;
let adminPage=1,adminSearch='',supportPage=1;
let otpChallenge='', otpType='login', otpInterval, otpExpires=0, otpEmail='', otpResendAt=0, otpSending=false;
let authBoot;
const catalogCache=new Map(), catalogPending=new Map();
const CATALOG_TTL=20000;
let wantedView = 'catalog', savedIds = new Set(), bagCount = 0, catalogRequest = 0;
const money = paise => new Intl.NumberFormat('en-IN', { style:'currency', currency:'INR', minimumFractionDigits:0, maximumFractionDigits:2 }).format(paise/100);
const imageKeys=['earbuds','watch','speaker','keyboard','tee','hoodie','handbag','shoe','light','plant','pillow','pot','perfume','skincare','mat','bottle'];
const images = new Map([['everyday backpack','backpack'],['wireless headphones','headphones'],['desk lamp','lamp'],['classic sneakers','sneakers']]);
function node(tag,text,cls){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e}
function button(text,fn,cls='secondary-button'){const b=node('button',text,cls);b.type='button';b.addEventListener('click',()=>run(fn));return b}
function notify(message,error=false){
  clearTimeout(toastTimer);
  if(!message){$('notice').hidden=true;return}
  $('notice-message').textContent=message;
  $('notice').classList.toggle('error',error);
  $('notice').querySelector('.toast-mark').textContent=error?'!':'✓';
  $('notice').hidden=false;toastTimer=setTimeout(()=>$('notice').hidden=true,4500);
}
async function run(fn){try{await fn()}catch(e){notify(e.message||'Something went wrong',true)}}
// Every seeded SKU maps to a unique square within a WebP contact sheet.
const imageObserver='IntersectionObserver' in window?new IntersectionObserver(entries=>{
  for(const entry of entries)if(entry.isIntersecting){entry.target.classList.add('photo-ready');imageObserver.unobserve(entry.target)}
},{rootMargin:'260px'}):null;
function variantImage(p){
  const match=/^SS-DEMO-(\d{3})$/.exec(p?.sku||'');
  if(!match)return null;
  const n=Number(match[1])-1;if(n<0||n>=320)return null;
  const art=node('div',undefined,'artwork variant-art photo-'+Math.floor(n/40)+' row-'+Math.floor((n%40)/5)+' col-'+(n%5));
  art.setAttribute('role','img');art.setAttribute('aria-label','Illustrative product image of '+p.name);
  if(imageObserver)imageObserver.observe(art);else art.classList.add('photo-ready');
  return art;
}
function artwork(p){const photo=variantImage(p);if(photo)return photo;const key=imageKeys.includes(p?.imageKey)?'tile-'+p.imageKey:images.get(String(p?.name).toLowerCase());const art=node('div',key?undefined:'◇','artwork '+(key||'generic'));art.setAttribute('role','img');art.setAttribute('aria-label',key?'Illustrative product image of '+p.name:'Product image unavailable');return art}
function setCount(el,count,hide=false){const changed=el.textContent!==String(count);el.textContent=count;el.hidden=hide&&!count;if(changed){el.classList.remove('pop');void el.offsetWidth;el.classList.add('pop')}}
function getGuestTheme(){try{return localStorage.getItem('shopsphere-theme')||'light'}catch{return 'light'}}
function updateUI(){
  $('account').textContent=user?'My profile':'Sign in';$('account').title=user?'Signed in as '+user.name:'Sign in';
  $('admin-nav').hidden=user?.role!=='admin';
  const dark=(user?.theme||getGuestTheme())==='dark';
  document.body.classList.toggle('dark',dark);$('theme').textContent=dark?'☀':'☾';$('theme').setAttribute('aria-label',dark?'Switch to light mode':'Switch to dark mode');
  setCount($('cart-count'),bagCount);setCount($('wish-count'),savedIds.size,true);
  $('profile-bag').textContent='('+bagCount+')';$('profile-wishes').textContent='('+savedIds.size+')';
  $('profile-bag-stat').textContent=bagCount;$('profile-wish-stat').textContent=savedIds.size;
  $('profile-theme-stat').textContent=dark?'Dark':'Light';
  $('profile-light').setAttribute('aria-pressed',String(!dark));$('profile-dark').setAttribute('aria-pressed',String(dark));
  if(!user){$('profile-form').reset();$('password-form').reset();$('profile-name').textContent='Your account';$('profile-email').textContent='';$('profile-role').textContent='';$('profile-since').textContent='';$('profile-avatar').textContent='S';$('support-list').replaceChildren();}
}
function session(data){token=data.accessToken;user=data.user;updateUI()}
async function refresh(){
  if(!refreshing)refreshing=fetch('/api/auth/refresh',{method:'POST'}).then(async r=>{
    if(!r.ok)throw Error('Please sign in');session(await r.json())
  }).finally(()=>refreshing=null);
  return refreshing;
}
async function api(path,{method='GET',body}={},retry=true){
  const r=await fetch('/api'+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});
  if(r.status===401&&retry&&!['/auth/login','/auth/register','/auth/refresh','/auth/logout','/auth/verify-otp','/auth/resend-otp','/auth/config'].includes(path)){
    try{await refresh()}catch{clearAccount();show('auth');throw Error('Please sign in')}
    return api(path,{method,body},false)
  }
  let data;try{data=await r.json()}catch{throw Error('The server is temporarily unavailable. Please try again.')}
  if(!r.ok)throw Error(data.message||'Request failed');return data;
}
const publicViews=new Set(['catalog','about','contact','auth']);
const availableViews=new Set([...publicViews,'profile','wishlist','cart','orders','admin']);
function show(id){
  if(!availableViews.has(id))id='catalog';
  if(location.hash!=='#'+id)history.pushState(null,'','#'+id);
  document.querySelectorAll('main>section').forEach(s=>s.hidden=s.id!==id);
  document.querySelectorAll('.main-nav [data-view]').forEach(b=>b.classList.toggle('active',b.dataset.view===id));
  window.scrollTo({top:0,behavior:'instant'});
}
function requireAccount(view='catalog'){if(user)return true;wantedView=view;switchAuth('login');if($('quick-view').open)$('quick-view').close();show('auth');notify('Sign in to continue');return false}
function switchAuth(which){
  $('auth-error').hidden=true;
  clearInterval(otpInterval);otpChallenge='';$('otp-form').hidden=true;document.querySelector('.auth-tabs').hidden=false;
  for(const type of ['login','register']){const active=type===which;$(type).hidden=!active;$(type+'-tab').classList.toggle('selected',active);$(type+'-tab').setAttribute('aria-pressed',String(active))}
}
async function syncAccount(){
  if(!user)return;
  const [items,saved]=await Promise.all([api('/cart'),api('/wishlist')]);
  bagCount=items.reduce((sum,i)=>sum+i.quantity,0);savedIds=new Set(saved.filter(Boolean).map(p=>String(p._id)));updateUI();updateSavedButtons();
}
async function view(id){
  if(!availableViews.has(id))id='catalog';
  if(!publicViews.has(id)){await authBoot;if(!requireAccount(id))return;}
  if(id==='admin'&&user?.role!=='admin'){show('profile');renderProfile();notify('Administrator access required',true);return;}
  show(id);notify('');
  if(id==='catalog')await catalog();
  if(id==='profile')renderProfile();
  if(id==='cart')await cart();
  if(id==='wishlist')await wishlist();
  if(id==='orders')renderOrders($('order-list'),await api('/orders'));
  if(id==='admin'){await dashboard();await supportInbox();}
}
function empty(title,message,action=true){const e=node('div',undefined,'empty');e.append(node('div','◇','empty-icon'),node('h2',title),node('p',message));if(action)e.append(button('Explore the collection →',()=>view('catalog'),'primary-button'));return e}
function skeletons(){return Array.from({length:4},()=>{const s=node('div',undefined,'skeleton');s.setAttribute('aria-hidden','true');s.append(node('div',undefined,'skeleton-photo'),node('span'),node('span'),node('span'));return s})}
function updateSavedButtons(){document.querySelectorAll('[data-product-save]').forEach(b=>{const saved=savedIds.has(b.dataset.productSave);b.textContent=saved?'♥':'♡';b.classList.toggle('saved',saved);b.setAttribute('aria-pressed',String(saved));b.setAttribute('aria-label',saved?'Remove from wishlist':'Save to wishlist')})}
async function saveProduct(p){
  if(!requireAccount('wishlist'))return;
  const id=String(p._id),saved=savedIds.has(id);await api('/wishlist/'+id,{method:saved?'DELETE':'PUT'});
  if(saved)savedIds.delete(id);else savedIds.add(id);updateUI();updateSavedButtons();notify(saved?'Removed from wishlist':'Saved to your wishlist');
  if(!$('wishlist').hidden)await wishlist();
}
async function addProduct(p,quantity=1){
  if(!requireAccount('catalog'))return;
  const list=await api('/cart');const old=list.find(i=>String(i.product?._id)===String(p._id))?.quantity||0;
  if(old+quantity>p.stock)throw Error('Only '+p.stock+' available in stock');
  await api('/cart/'+p._id,{method:'PUT',body:{quantity:old+quantity}});
  bagCount=list.reduce((sum,i)=>sum+i.quantity,0)+quantity;updateUI();notify(p.name+' added to your bag')
}
function productCard(p){
  const c=node('article',undefined,'product'),visual=node('div',undefined,'product-visual');
  const saved=savedIds.has(String(p._id)),heart=button(saved?'♥':'♡',()=>saveProduct(p),'save-button'+(saved?' saved':''));
  heart.dataset.productSave=String(p._id);heart.setAttribute('aria-label',saved?'Remove from wishlist':'Save to wishlist');heart.setAttribute('aria-pressed',String(saved));
  visual.append(artwork(p),heart,node('span',p.stock>0?'In stock':'Sold out','stock-pill'));
  if(p.edition)visual.append(node('span',p.edition,'edition-pill'));
  const info=node('div',undefined,'product-info');info.append(node('span',p.category,'tag'),node('h3',p.name),node('p',p.description,'product-description'),node('p',money(p.pricePaise),'price'));
  const actions=node('div',undefined,'product-actions'),add=button('Add to bag +',()=>addProduct(p),'primary-button');add.disabled=!p.stock||!p.active;
  actions.append(add,button('View',()=>quickView(p),'secondary-button'));if(p.variant){const variant=node('span',p.variant,'variant-label');info.insertBefore(variant,info.lastChild)}info.append(actions);c.append(visual,info);return c
}
function quantityControl(initial,max,onChange){let value=initial;const wrap=node('div',undefined,'qty'),num=node('span',String(value));const minus=button('−',()=>{if(value>1){value--;update()}},'');const plus=button('+',()=>{if(value<max){value++;update()}},'');minus.setAttribute('aria-label','Decrease quantity');plus.setAttribute('aria-label','Increase quantity');function update(){num.textContent=value;minus.disabled=value<=1;plus.disabled=value>=max;onChange(value)}wrap.append(minus,num,plus);update();return wrap}
function quickView(p){
  const dialog=$('quick-view'),available=Boolean(p.active&&p.stock>0);
  let quantity=1;
  const grid=node('div',undefined,'quick-grid'),media=node('div',undefined,'quick-media'),copy=node('div',undefined,'quick-copy');
  const oldArt=$('quick-content').querySelector('.variant-art');if(oldArt)imageObserver?.unobserve(oldArt);
  const photo=artwork(p);photo.classList.add('quick-photo','photo-ready');imageObserver?.unobserve(photo);
  const frame=node('figure',undefined,'quick-photo-frame');frame.append(photo);
  const caption=node('figcaption','Illustrative product image','quick-caption');frame.append(caption);media.append(frame);
  const title=node('h2',p.name,'quick-title');title.id='quick-title';
  const category=node('span',p.category,'quick-category');
  const price=node('strong',money(p.pricePaise),'quick-price');
  const stock=node('span',available?'In stock · '+p.stock+' available':'Currently unavailable','quick-stock'+(available?'':' unavailable'));
  const pricing=node('div',undefined,'quick-pricing');pricing.append(price,stock);
  const description=node('p',p.description,'quick-description');
  copy.append(category,title,pricing,description);
  const details=node('dl',undefined,'quick-specs');
  for(const [label,value] of [['Edition',p.edition],['Color / variant',p.variant],['SKU',p.sku]]){
    if(!value)continue;const cell=node('div',undefined,'quick-spec');cell.append(node('dt',label),node('dd',value));details.append(cell);
  }
  if(details.children.length)copy.append(details);
  const purchase=node('div',undefined,'quick-purchase'),total=node('strong',money(p.pricePaise),'quick-total-value'),totalRow=node('div',undefined,'quick-total');
  totalRow.append(node('span','Subtotal'),total);totalRow.setAttribute('aria-live','polite');
  if(available){
    const quantityRow=node('div',undefined,'quick-quantity');quantityRow.append(node('span','Quantity','quick-qty-label'),quantityControl(1,Math.min(99,p.stock),q=>{quantity=q;total.textContent=money(p.pricePaise*q)}));purchase.append(quantityRow,totalRow);
  }
  const status=node('p','','quick-status');status.setAttribute('role','status');status.hidden=true;
  const feedback=(message,error=false)=>{status.textContent=message;status.classList.toggle('is-error',error);status.hidden=!message};
  const actions=node('div',undefined,'quick-actions');
  const add=button(available?'Add to shopping bag':'Sold out',async()=>{
    if(!available)return;
    add.disabled=true;save.disabled=true;feedback('Adding to your bag…');
    try{await addProduct(p,quantity);if(user&&dialog.open)dialog.close()}
    catch(e){feedback(e.message||'Could not update your bag. Please try again.',true)}
    finally{add.disabled=!available;save.disabled=false}
  },'primary-button quick-add');add.disabled=!available;
  const save=button('',async()=>{
    save.disabled=true;add.disabled=true;feedback('');
    try{await saveProduct(p);if(user&&dialog.open){updateSave();feedback(savedIds.has(String(p._id))?'Saved to your wishlist.':'Removed from your wishlist.')}}
    catch(e){feedback(e.message||'Could not update your wishlist. Please try again.',true)}
    finally{save.disabled=false;add.disabled=!available}
  },'secondary-button quick-save');
  function updateSave(){const saved=savedIds.has(String(p._id));save.textContent=saved?'♥  Saved to wishlist':'♡  Save to wishlist';save.setAttribute('aria-pressed',String(saved));save.classList.toggle('is-saved',saved)}
  updateSave();actions.append(add,save);purchase.append(actions,status);copy.append(purchase);
  copy.append(node('p','Cash on delivery · Demo store','quick-note'));
  grid.append(media,copy);$('quick-content').replaceChildren(grid);
  if(!dialog.open)dialog.showModal();dialog.scrollTop=0;$('close-quick').focus();
}
function catalogKey(pageNumber){
  const query=new URLSearchParams(new FormData($('filters')));query.set('page',pageNumber);return query.toString();
}
async function loadCatalog(key){
  const cached=catalogCache.get(key);if(cached&&Date.now()-cached.time<CATALOG_TTL)return cached.data;
  if(catalogPending.has(key))return catalogPending.get(key);
  const pending=fetch('/api/products?'+key,{credentials:'omit',signal:AbortSignal.timeout(15000)}).then(async response=>{
    if(!response.ok)throw Error('Unable to load products. Please try again.');
    const data=await response.json();
    if(catalogCache.size>=24)catalogCache.delete(catalogCache.keys().next().value);
    catalogCache.set(key,{data,time:Date.now()});return data;
  }).finally(()=>catalogPending.delete(key));
  catalogPending.set(key,pending);return pending;
}
function renderCatalog(data){
  pages=data.pages;page=data.page;$('result-count').textContent=data.total+' '+(data.total===1?'product':'products');
  $('products').querySelectorAll('.variant-art').forEach(el=>imageObserver?.unobserve(el));
  $('products').replaceChildren(...data.products.map(productCard));
  if(!data.products.length)$('products').append(empty('No matching products','Try a different search or category.',false),button('Clear filters',resetFilters,'secondary-button'));
  $('page').textContent='Page '+page+' of '+pages;$('page-number').max=pages;$('page-number').value=page;$('previous').disabled=page<=1;$('next').disabled=page>=pages;document.querySelector('.pagination').hidden=pages<=1;
}
function prefetchNext(request){
  if(page>=pages||navigator.connection?.saveData)return;
  const nextKey=catalogKey(page+1);
  const prefetch=()=>{if(request===catalogRequest)loadCatalog(nextKey).catch(()=>{})};
  if('requestIdleCallback' in window)window.requestIdleCallback(prefetch,{timeout:1800});
  else setTimeout(prefetch,500);
}
async function catalog(){
  const request=++catalogRequest,key=catalogKey(page),cached=catalogCache.get(key);
  if(cached&&Date.now()-cached.time<CATALOG_TTL){renderCatalog(cached.data);$('products').removeAttribute('aria-busy');prefetchNext(request);return}
  $('products').setAttribute('aria-busy','true');
  if(!$('products').querySelector('.product'))$('products').replaceChildren(...skeletons());
  try{
    const data=await loadCatalog(key);if(request!==catalogRequest)return;
    renderCatalog(data);
    // Fetch only next-page JSON after rendering, not its images.
    prefetchNext(request);
  }catch(e){if(request===catalogRequest){$('products').querySelectorAll('.variant-art').forEach(el=>imageObserver?.unobserve(el));$('products').replaceChildren(empty('Unable to load products','Please try again.',false),button('Retry',catalog));$('result-count').textContent='Unavailable';throw e}}
  finally{if(request===catalogRequest)$('products').removeAttribute('aria-busy')}
}
function updateCategory(category){$('filters').elements.category.value=category;document.querySelectorAll('[data-category]').forEach(b=>{const active=b.dataset.category===category;b.classList.toggle('selected',active);b.setAttribute('aria-pressed',String(active))})}
async function resetFilters(){ $('filters').reset();updateCategory('');page=1;await catalog()}
async function jumpToCollection(category){show('catalog');if(category!==undefined){updateCategory(category);page=1;await catalog()}else if(!$('products').children.length)await catalog();$('collection').scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})}
async function wishlist(){const items=(await api('/wishlist')).filter(Boolean);savedIds=new Set(items.map(p=>String(p._id)));updateUI();$('saved').replaceChildren(...items.map(productCard));if(!items.length)$('saved').append(empty('Nothing saved yet','Tap the heart on a product to keep it here.'))}
async function cart(){
  const items=await api('/cart');if(!$('checkout').elements.address.value&&user?.address)$('checkout').elements.address.value=user.address;let total=0;bagCount=items.reduce((n,i)=>n+i.quantity,0);updateUI();
  const rows=items.map(i=>{
    const p=i.product,row=node('article',undefined,'line cart-line'),details=node('div',undefined,'line-details'),end=node('div',undefined,'line-end');
    if(p)total+=p.pricePaise*i.quantity;details.append(node('span',p?.category||'Unavailable','tag'),node('strong',p?.name||'Unavailable product'),node('span',p?money(p.pricePaise)+' each':'Unavailable','muted'));
    if(p){const update=async q=>{await api('/cart/'+p._id,{method:'PUT',body:{quantity:q}});await cart()};const qty=node('div',undefined,'qty'),minus=button('−',()=>update(i.quantity-1),''),plus=button('+',()=>update(i.quantity+1),'');plus.disabled=i.quantity>=Math.min(99,p.stock);minus.setAttribute('aria-label','Decrease quantity');plus.setAttribute('aria-label','Increase quantity');qty.append(minus,node('span',String(i.quantity)),plus);details.append(qty);end.append(node('strong',money(p.pricePaise*i.quantity)),button('Remove',()=>update(0),'text-button'))}
    row.append(artwork(p),details,end);return row
  });
  $('cart-items').replaceChildren(...rows);if(!rows.length)$('cart-items').append(empty('Your bag is empty','Discover everyday essentials in the collection.'));$('cart-total').textContent=money(total);$('checkout').hidden=!items.length
}
function renderOrders(target,orders,isAdmin=false){
  target.replaceChildren(...orders.map(o=>{const row=node('article',undefined,'panel order-card'),head=node('div',undefined,'order-heading');head.append(node('h3','Order #'+o._id.slice(-8)),node('span',o.status,'status'));const progress=node('div',undefined,'order-progress');['placed','shipped','delivered'].forEach((s,i)=>progress.append(node('span',undefined,i<=['placed','shipped','delivered'].indexOf(o.status)?'done':'')));progress.setAttribute('aria-label','Status: '+o.status);row.append(head,progress,node('p',money(o.totalPaise),'price'));for(const i of o.items){const line=node('div',undefined,'order-product');line.append(node('span',i.name),node('span','× '+i.quantity));row.append(line)}if(isAdmin&&o.status!=='delivered')row.append(button(o.status==='placed'?'Mark shipped':'Mark delivered',async()=>{await api('/admin/orders/'+o._id,{method:'PATCH',body:{status:o.status==='placed'?'shipped':'delivered'}});await dashboard()},'primary-button'));return row}));if(!orders.length)target.append(empty('No orders yet','Your completed orders will appear here.',!isAdmin))
}
async function dashboard(){
  const [stats,orders,data]=await Promise.all([api('/admin/stats'),api('/admin/orders'),api('/products?'+new URLSearchParams({page:adminPage,search:adminSearch,fresh:1}))]);
  $('admin-page').textContent='Page '+data.page+' of '+data.pages;$('admin-prev').disabled=data.page<=1;$('admin-next').disabled=data.page>=data.pages;
  $('stats').replaceChildren(...Object.entries({Users:stats.users,'Active products':stats.products,Orders:stats.orders}).map(([key,val])=>{const e=node('div',undefined,'stat');e.append(node('span',key),node('strong',String(val)));return e}));
  renderOrders($('admin-orders'),orders,true);
  $('admin-products').replaceChildren(...data.products.map(p=>{const row=node('div',undefined,'line admin-line');row.append(node('strong',p.name),node('span',money(p.pricePaise)),button('Edit',()=>{const f=$('product-form');for(const key of ['name','description','category','stock'])f.elements[key].value=p[key];f.elements.id.value=p._id;f.elements.price.value=p.pricePaise/100;f.scrollIntoView({behavior:'smooth'})}),button('Archive',async()=>{if(!window.confirm('Archive '+p.name+'?'))return;await api('/products/'+p._id,{method:'DELETE'});catalogCache.clear();await dashboard()},'text-button'));return row}))
}
function form(id,fn){$(id).addEventListener('submit',e=>{e.preventDefault();const f=e.currentTarget,submit=f.querySelector('button[type="submit"],button:not([type])'),isAuth=['login','register','otp-form'].includes(id);run(async()=>{if(submit)submit.disabled=true;if(isAuth)$('auth-error').hidden=true;try{await fn(Object.fromEntries(new FormData(f)),f)}catch(e){if(isAuth){$('auth-error').textContent=e.message;$('auth-error').hidden=false}else throw e}finally{if(submit)submit.disabled=false}})})}
document.querySelectorAll('[data-view]').forEach(b=>b.addEventListener('click',()=>run(()=>view(b.dataset.view))));
document.querySelectorAll('[data-category]').forEach(b=>b.addEventListener('click',()=>run(async()=>{updateCategory(b.dataset.category);page=1;await catalog()})));
function clearAccount(){user=null;token='';savedIds.clear();bagCount=0;$('checkout').reset();$('saved').replaceChildren();$('cart-items').replaceChildren();$('order-list').replaceChildren();updateUI();}
async function signOut(){await api('/auth/logout',{method:'POST'});clearAccount();await view('catalog');notify('Signed out')}
$('account').addEventListener('click',()=>run(()=>view('profile')));
$('sign-out').onclick=()=>run(signOut);
function renderProfile(){
  if(!user)return;
  $('profile-name').textContent=user.name;$('profile-email').textContent=user.email;$('profile-role').textContent=user.role==='admin'?'Administrator':'Customer';
  $('profile-avatar').textContent=user.name.trim().split(/\s+/).slice(0,2).map(part=>part[0]||'').join('').toUpperCase();
  $('profile-since').textContent=user.createdAt?'Member since '+new Date(user.createdAt).toLocaleDateString('en-IN',{month:'long',year:'numeric'}):'';
  for(const field of ['name','email','phone','address'])$('profile-form').elements[field].value=user[field]||'';
  $('profile-status').textContent='';$('password-status').textContent='';$('password-form').reset();updateUI();
}
function inlineStatus(id,message,error=false){const el=$(id);el.textContent=message;el.hidden=!message;el.classList.toggle('is-error',error)}
form('profile-form',async(data)=>{
  inlineStatus('profile-status','Saving…');
  try{const id=user.id;const updated=await api('/auth/profile',{method:'PATCH',body:{name:data.name,phone:data.phone,address:data.address}});if(user?.id!==id)return;user=updated;$('checkout').reset();renderProfile();inlineStatus('profile-status','Profile saved.');notify('Profile updated')}
  catch(e){inlineStatus('profile-status',e.message,true)}
});
form('password-form',async(data,f)=>{
  if(data.newPassword!==data.confirmPassword){inlineStatus('password-status','New passwords do not match.',true);return;}
  inlineStatus('password-status','Updating…');
  try{await api('/auth/password',{method:'PATCH',body:{currentPassword:data.currentPassword,newPassword:data.newPassword}});f.reset();clearAccount();wantedView='profile';switchAuth('login');show('auth');notify('Password updated. Sign in with your new password.');}
  catch(e){inlineStatus('password-status',e.message,true)}
});
async function setTheme(theme){if(!user){try{localStorage.setItem('shopsphere-theme',theme)}catch{document.body.classList.toggle('dark',theme==='dark');return}}else user=await api('/auth/theme',{method:'PATCH',body:{theme}});updateUI()}
$('profile-light').onclick=()=>run(()=>setTheme('light'));$('profile-dark').onclick=()=>run(()=>setTheme('dark'));
$('contact-form').elements.message.addEventListener('input',e=>{$('contact-length').textContent=e.target.value.length+' / 2000 characters'});
form('contact-form',async(data,f)=>{
  inlineStatus('contact-status','Sending your message…');
  try{
    // This public endpoint does not need or send an access token.
    const r=await fetch('/api/contact',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
    const result=await r.json();if(!r.ok)throw Error(result.message||'Unable to submit your message.');
    f.reset();$('contact-length').textContent='0 / 2000 characters';inlineStatus('contact-status','Message received in the demo support inbox. Reference: '+result.reference);notify('Message saved');
  }catch(e){inlineStatus('contact-status',e.message||'Unable to send message. Please try again.',true)}
});
async function supportInbox(){
  const data=await api('/admin/contact?page='+supportPage);
  if(user?.role!=='admin')return;
  $('support-total').textContent=data.total+' messages';$('support-page').textContent='Page '+data.page+' of '+data.pages;$('support-prev').disabled=data.page<=1;$('support-next').disabled=data.page>=data.pages;
  $('support-list').replaceChildren(...data.messages.map(m=>{
    const card=node('article',undefined,'detail-panel support-card'),head=node('div',undefined,'support-heading');
    head.append(node('h3',m.topic),node('span',m.status,'status'));card.append(head,node('p',m.name+' · '+m.email,'muted'),node('p',new Date(m.createdAt).toLocaleString('en-IN'),'small'),node('p',m.message,'support-message'),button(m.status==='new'?'Mark resolved':'Reopen',async()=>{await api('/admin/contact/'+m._id,{method:'PATCH',body:{status:m.status==='new'?'resolved':'new'}});await supportInbox()}));return card;
  }));
  if(!data.messages.length)$('support-list').append(empty('No support messages','Messages sent through the contact form will appear here.',false));
}
$('support-prev').onclick=()=>run(async()=>{supportPage=Math.max(1,supportPage-1);await supportInbox()});$('support-next').onclick=()=>run(async()=>{supportPage++;await supportInbox()});
$('theme').addEventListener('click',()=>run(()=>setTheme(document.body.classList.contains('dark')?'light':'dark')));
$('login-tab').onclick=()=>switchAuth('login');$('register-tab').onclick=()=>switchAuth('register');
$('explore').onclick=()=>run(()=>jumpToCollection());$('collection-nav').onclick=()=>run(()=>jumpToCollection());$('hero-category').onclick=()=>run(()=>jumpToCollection('Electronics'));
$('close-quick').onclick=()=>$('quick-view').close();$('quick-view').addEventListener('click',e=>{if(e.target===$('quick-view'))$('quick-view').close()});$('dismiss-toast').onclick=()=>notify('');
async function finishAuth(result){session(result);switchAuth('login');const target=wantedView;wantedView='catalog';show(target);try{await syncAccount();await view(target);notify('Welcome, '+user.name)}catch(e){notify('Signed in, but some account data could not load. Please retry.',true)}}
function showOtp(data,type,email){
  otpChallenge=data.challenge;otpType=type;otpEmail=email;otpExpires=Date.now()+data.expiresIn*1000;otpResendAt=Date.now()+data.resendAfter*1000;$('auth-error').hidden=true;
  $('login').hidden=true;$('register').hidden=true;document.querySelector('.auth-tabs').hidden=true;
  $('otp-form').hidden=false;$('otp-form').reset();$('otp-description').textContent='A six-digit code was sent to '+email+'.';
  clearInterval(otpInterval);const tick=()=>{const remaining=Math.max(0,Math.ceil((otpExpires-Date.now())/1000));$('otp-timer').textContent=remaining?'Expires in '+Math.floor(remaining/60)+':'+String(remaining%60).padStart(2,'0'):'Code expired — request a new one.';const wait=Math.max(0,Math.ceil((otpResendAt-Date.now())/1000));$('otp-resend').disabled=Boolean(wait)||!remaining||otpSending;$('otp-resend').textContent=wait?'Resend in '+wait+'s':'Resend code';if(!remaining)clearInterval(otpInterval)};tick();otpInterval=setInterval(tick,1000);$('otp-code').focus();
}
for(const type of ['login','register'])form(type,async(data,f)=>{await authBoot;const result=await api('/auth/'+type,{method:'POST',body:data});f.reset();if(result.otpRequired)showOtp(result,type,data.email);else await finishAuth(result)});
form('otp-form',async(data)=>{await finishAuth(await api('/auth/verify-otp',{method:'POST',body:{challenge:otpChallenge,code:data.code}}))});
$('otp-back').onclick=()=>switchAuth(otpType);
$('otp-resend').onclick=()=>run(async()=>{const btn=$('otp-resend');btn.disabled=true;otpSending=true;$('auth-error').hidden=true;try{const data=await api('/auth/resend-otp',{method:'POST',body:{challenge:otpChallenge}});showOtp(data,otpType,otpEmail)}catch(e){$('auth-error').textContent=e.message;$('auth-error').hidden=false;otpResendAt=Date.now()+60000}finally{otpSending=false}});
$('go-page').onclick=()=>run(async()=>{page=Math.max(1,Math.min(pages,Number.parseInt($('page-number').value,10)||1));await catalog();$('collection').scrollIntoView({behavior:'smooth'})});
const departments=[['Electronics','earbuds'],['Fashion','hoodie'],['Accessories','handbag'],['Home','plant'],['Beauty','perfume'],['Sports','mat']];
for(const [name,key] of departments){const b=button('',()=>jumpToCollection(name),'department');b.append(artwork({name,imageKey:key}),node('span',name),node('i','↗'));$('departments').append(b)}
authBoot=(async()=>{try{const config=await api('/auth/config');$('otp-status').textContent=config.emailOtp?'Email verification is enabled.':config.otpRequired?'Email verification is required but delivery is not configured.':'Email OTP is not enabled yet. You can sign in with your password; no code will be sent.';$('otp-status').hidden=false;if(config.sessionPresent){try{await refresh();await syncAccount()}catch{}}}catch{$('otp-status').textContent='Authentication service is temporarily unavailable. Please try again.';$('otp-status').hidden=false}})();
form('filters',async()=>{page=1;await catalog()});$('filters').elements.sort.addEventListener('change',()=>run(async()=>{page=1;await catalog()}));
$('previous').onclick=()=>run(async()=>{if(page>1)page--;await catalog()});$('next').onclick=()=>run(async()=>{if(page<pages)page++;await catalog()});
form('checkout',async(data,f)=>{await api('/orders',{method:'POST',body:data});catalogCache.clear();f.reset();await syncAccount();await view('orders');notify('Demo order placed')});
form('admin-search',async(data)=>{adminSearch=data.search;adminPage=1;await dashboard()});$('admin-prev').onclick=()=>run(async()=>{adminPage=Math.max(1,adminPage-1);await dashboard()});$('admin-next').onclick=()=>run(async()=>{adminPage++;await dashboard()});
form('product-form',async(data,f)=>{const id=data.id;await api('/products'+(id?'/'+id:''),{method:id?'PUT':'POST',body:{name:data.name,description:data.description,category:data.category,pricePaise:Math.round(Number(data.price)*100),stock:Number(data.stock)}});catalogCache.clear();f.reset();await dashboard();notify('Product saved')});
updateUI();
const initialView=location.hash.slice(1);
if(availableViews.has(initialView)&&initialView!=='catalog')run(()=>view(initialView));else run(catalog);
window.addEventListener('hashchange',()=>{const target=location.hash.slice(1)||'catalog';if(availableViews.has(target)&&$(target).hidden)run(()=>view(target))});
