// ShopSphere storefront: vanilla JavaScript, same-origin REST API, in-memory JWT.
const $ = id => document.getElementById(id);
let token = '', user = null, page = 1, pages = 1, refreshing, toastTimer;
let accountEpoch=0,signingOut=false;
let adminPage=1,adminSearch='',supportPage=1,adminArchive='0',customerPage=1,customerSearch='',customerUnread='0',reviewPage=1,reviewFilter='0',customerMessagePage=1,adminMessagePage=1,selectedCustomer=null;
let otpChallenge='', otpType='login', otpInterval, otpExpires=0, otpEmail='', otpResendAt=0, otpSending=false;
let authBoot;
const catalogCache=new Map(), catalogPending=new Map();
const CATALOG_TTL=30000;
const busyProducts=new Set(),busySaved=new Set();let requests=0,searchTimer,viewRevision=0;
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
let progressTimer;
async function request(url,options={},quiet=false){
  if(!quiet&&++requests===1)progressTimer=setTimeout(()=>$('request-progress').hidden=false,180);
  const method=options.method||'GET';
  let timeout;
  try{
    let signal=options.signal;
    // Older Safari/WebViews provide AbortController but not AbortSignal.timeout.
    if(!signal){
      const duration=method==='GET'?15000:25000;
      if(typeof AbortSignal!=='undefined'&&typeof AbortSignal.timeout==='function')signal=AbortSignal.timeout(duration);
      else if(typeof AbortController!=='undefined'){
        const controller=new AbortController();signal=controller.signal;
        timeout=setTimeout(()=>controller.abort(),duration);
      }
    }
    return await fetch(url,{...options,signal});
  }catch(e){
    if(e.name==='TimeoutError'||e.name==='AbortError')throw Error(method==='GET'?'Request timed out. Please try again.':'Request timed out. Check your account before retrying.');
    throw Error('Unable to connect. Check your connection and try again.');
  }finally{
    clearTimeout(timeout);
    if(!quiet&&--requests===0){clearTimeout(progressTimer);$('request-progress').hidden=true}
  }
}
// Every seeded SKU maps to a unique square within a WebP contact sheet.
const imageObserver='IntersectionObserver' in window?new IntersectionObserver(entries=>{
  for(const entry of entries)if(entry.isIntersecting){entry.target.classList.add('photo-ready');imageObserver.unobserve(entry.target)}
},{rootMargin:'700px'}):null;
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
let guestTheme;
function getGuestTheme(){if(!guestTheme){try{guestTheme=localStorage.getItem('shopsphere-theme')==='dark'?'dark':'light'}catch{guestTheme='light'}}return guestTheme}
function updateUI(){
  $('account').textContent=user?'My profile':'Sign in';$('account').title=user?'Signed in as '+user.name:'Sign in';
  $('admin-nav').hidden=user?.role!=='admin';
  const dark=(user?.theme||getGuestTheme())==='dark';
  document.body.classList.toggle('dark',dark);$('theme').textContent=dark?'☀':'☾';$('theme').setAttribute('aria-label',dark?'Switch to light mode':'Switch to dark mode');
  setCount($('cart-count'),bagCount);setCount($('wish-count'),savedIds.size,true);
  setCount($('mobile-cart-count'),bagCount,true);setCount($('mobile-wish-count'),savedIds.size,true);
  $('mobile-account-label').textContent=user?'Profile':'Account';
  $('mobile-cart-count').parentElement.parentElement.setAttribute('aria-label','Shopping bag, '+bagCount+' items');
  $('mobile-wish-count').parentElement.parentElement.setAttribute('aria-label','Wishlist, '+savedIds.size+' saved items');
  $('profile-bag').textContent='('+bagCount+')';$('profile-wishes').textContent='('+savedIds.size+')';
  $('profile-bag-stat').textContent=bagCount;$('profile-wish-stat').textContent=savedIds.size;
  $('profile-theme-stat').textContent=dark?'Dark':'Light';
  $('profile-light').setAttribute('aria-pressed',String(!dark));$('profile-dark').setAttribute('aria-pressed',String(dark));
  if(!user){$('profile-form').reset();$('password-form').reset();$('profile-name').textContent='Your account';$('profile-email').textContent='';$('profile-role').textContent='';$('profile-since').textContent='';$('profile-avatar').textContent='S';$('support-list').replaceChildren();}
}
function accountSummary(data){
  if(Number.isInteger(data.bagCount)&&Array.isArray(data.wishlistIds)){bagCount=data.bagCount;savedIds=new Set(data.wishlistIds.map(String));updateUI();updateSavedButtons();return true}return false;
}
function session(data){if(user?.id!==data.user.id){if(user){clearAccount();show('catalog')}else accountEpoch++}token=data.accessToken;user=data.user;updateUI();accountSummary(user)}
async function refresh(){
  if(!refreshing){const epoch=accountEpoch;const doRefresh=()=>request('/api/auth/refresh',{method:'POST'}).then(async r=>{
    let data;try{data=await r.json()}catch{data={}}
    if(!r.ok)throw Object.assign(Error(data.message||(r.status===401?'Please sign in':'Could not restore your session. Please try again.')),{status:r.status});
    if(epoch!==accountEpoch)throw Error('Your session changed. Please try again.');
    session(data);
  });refreshing=(navigator.locks?.request?navigator.locks.request('shopsphere-refresh',doRefresh):doRefresh()).finally(()=>refreshing=null);}
  return refreshing;
}
async function api(path,{method='GET',body}={},retry=true){
  const requestToken=token,epoch=accountEpoch;
  const r=await request('/api'+path,{method,headers:{'Content-Type':'application/json',...(requestToken?{Authorization:'Bearer '+requestToken}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});
  if(requestToken&&epoch!==accountEpoch)throw Error('Your session changed. Please try again.');
  if(r.status===401&&retry&&!['/auth/login','/auth/register','/auth/refresh','/auth/logout','/auth/verify-otp','/auth/resend-otp','/auth/config'].includes(path)){
    if(signingOut)throw Error('Signing out. Please wait.');
    try{if(!token||requestToken===token)await refresh()}catch(e){
      if(epoch!==accountEpoch||![401,403].includes(e.status))throw e;
      wantedView=document.querySelector('main>section:not([hidden])')?.id||'catalog';clearAccount();switchAuth('login');show('auth');throw Error(e.message||'Please sign in');
    }
    // A refresh can encounter a different account's cookie after a sign-in in
    // another tab. Never replay the previous account's write as the new user.
    if(signingOut||(requestToken&&epoch!==accountEpoch))throw Error('Your session changed. Please try again.');
    return api(path,{method,body},false)
  }
  let data;try{data=await r.json()}catch{throw Error('The server is temporarily unavailable. Please try again.')}
  if(requestToken&&epoch!==accountEpoch)throw Error('Your session changed. Please try again.');
  if(!r.ok){if(r.status===403&&data.message?.includes('account is suspended')&&user){clearAccount();switchAuth('login');show('auth')}throw Error(data.message||'Request failed')}return data;
}
const publicViews=new Set(['catalog','about','contact','auth']);
const availableViews=new Set([...publicViews,'profile','wishlist','cart','orders','admin']);
function setMobileMenu(open,restoreFocus=false){
  const toggle=$('mobile-menu-toggle');
  toggle.setAttribute('aria-expanded',String(open));toggle.setAttribute('aria-label',open?'Close menu':'Open menu');
  document.querySelector('.header').classList.toggle('mobile-menu-open',open);
  if(restoreFocus)toggle.focus();
}
function show(id){
  if(!availableViews.has(id))id='catalog';
  if(location.hash!=='#'+id)history.pushState(null,'','#'+id);
  document.querySelectorAll('main>section').forEach(s=>s.hidden=s.id!==id);
  document.querySelectorAll('.main-nav [data-view]').forEach(b=>{const active=b.dataset.view===id;b.classList.toggle('active',active);if(active)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')});
  $('account').classList.toggle('account-active',id==='profile');
  setMobileMenu(false);
  document.querySelectorAll('.mobile-nav [data-view]').forEach(b=>{const active=b.dataset.view===(id==='auth'?'profile':id);if(active)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')});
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
  const revision=++viewRevision;if(!publicViews.has(id)){if(!user)await authBoot;if(revision!==viewRevision)return;if(!requireAccount(id))return;}
  if(id==='admin'&&user?.role!=='admin'){show('profile');renderProfile();notify('Administrator access required',true);return;}
  show(id);notify('');
  if(id==='catalog')await catalog();
  if(id==='profile'){renderProfile();customerMessagePage=1;await loadCustomerMessages()}
  if(id==='cart')await cart();
  if(id==='wishlist')await wishlist();
  if(id==='orders'){const accountId=user.id,orders=await api('/orders');if(user&&user.id===accountId)renderOrders($('order-list'),orders)}
  if(id==='admin'){await dashboard();await selectManagement('products')}
}
function empty(title,message,action=true){const e=node('div',undefined,'empty');e.append(node('div','◇','empty-icon'),node('h2',title),node('p',message));if(action)e.append(button('Explore the collection →',()=>view('catalog'),'primary-button'));return e}
function skeletons(){return Array.from({length:12},()=>{const s=node('div',undefined,'skeleton');s.setAttribute('aria-hidden','true');s.append(node('div',undefined,'skeleton-photo'),node('span'),node('span'),node('span'));return s})}
function updateSavedButtons(){document.querySelectorAll('[data-product-save]').forEach(b=>{const saved=savedIds.has(b.dataset.productSave);b.textContent=saved?'♥':'♡';b.classList.toggle('saved',saved);b.setAttribute('aria-pressed',String(saved));b.setAttribute('aria-label',saved?'Remove from wishlist':'Save to wishlist')})}
async function saveProduct(p){
  if(!user)await authBoot;
  if(!requireAccount('wishlist'))return;
  const id=String(p._id);if(busySaved.has(id))return;busySaved.add(id);
  const saved=savedIds.has(id);
  try{await api('/wishlist/'+id,{method:saved?'DELETE':'PUT'});if(saved)savedIds.delete(id);else savedIds.add(id);updateUI();updateSavedButtons();notify(saved?'Removed from wishlist':'Saved to your wishlist');if(!$('wishlist').hidden)await wishlist();}
  finally{busySaved.delete(id)}
}
async function addProduct(p,quantity=1){
  if(!user)await authBoot;
  if(!requireAccount('catalog'))return;
  const id=String(p._id);if(busyProducts.has(id))throw Error('This item is already being added. Please wait.');
  busyProducts.add(id);
  try{const result=await api('/cart/'+id+'/add',{method:'POST',body:{quantity}});bagCount=result.bagCount;updateUI();notify(p.name+' added to your bag')}
  finally{busyProducts.delete(id)}
}
function productCard(p){
  const c=node('article',undefined,'product'),visual=node('div',undefined,'product-visual');
  const saved=savedIds.has(String(p._id)),heart=button(saved?'♥':'♡',async()=>{heart.disabled=true;try{await saveProduct(p)}finally{heart.disabled=false}},'save-button'+(saved?' saved':''));
  heart.dataset.productSave=String(p._id);heart.setAttribute('aria-label',saved?'Remove from wishlist':'Save to wishlist');heart.setAttribute('aria-pressed',String(saved));
  const productArt=artwork(p);visual.append(productArt,heart,node('span',p.active&&p.stock>0?'In stock':'Sold out','stock-pill'+(!p.active||p.stock<=0?' sold-out':'')));
  const preview=button('Quick view',()=>quickView(p),'image-preview');preview.setAttribute('aria-label','View '+p.name);visual.append(preview);
  if(p.edition)visual.append(node('span',p.edition,'edition-pill'));
  const info=node('div',undefined,'product-info');info.append(node('span',p.category,'tag'),node('h3',p.name),node('p',money(p.pricePaise),'price'));
  info.append(ratingBadge(p));
  const actions=node('div',undefined,'product-actions'),add=button(p.stock&&p.active?'Add to bag +':'Sold out',async()=>{add.disabled=true;const label=add.textContent;add.textContent='Adding…';try{await addProduct(p)}finally{add.disabled=!p.stock||!p.active;add.textContent=label}},'primary-button');add.disabled=!p.stock||!p.active;
  actions.append(add,button('View',()=>quickView(p),'secondary-button'));if(p.variant){const variant=node('span',p.variant,'variant-label');info.insertBefore(variant,info.querySelector('.price'))}info.append(actions);c.append(visual,info);return c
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
  copy.append(category,title,ratingBadge(p),pricing,description);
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
  grid.append(media,copy);const reviews=node('section',undefined,'review-section');$('quick-content').replaceChildren(grid,reviews);if(p.active)loadReviews(p,reviews);else reviews.append(node('h2','Product archived'),node('p','This product is no longer in the public catalog. You can remove it from your wishlist.','muted'));
  if(!dialog.open)dialog.showModal();dialog.scrollTop=0;$('close-quick').focus();
}
function catalogKey(pageNumber){
  const query=new URLSearchParams(new FormData($('filters')));query.set('search',query.get('search').trim());query.set('page',pageNumber);return query.toString();
}
async function loadCatalog(key){
  const cached=catalogCache.get(key);if(cached&&Date.now()-cached.time<CATALOG_TTL)return cached.data;
  if(catalogPending.has(key))return catalogPending.get(key);
  const pending=request('/api/products?'+key,{credentials:'omit'},true).then(async response=>{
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
  // Eagerly paint the first visible row and every crop sharing its WebP sheet.
  // Other sheets still load close to the viewport, avoiding wasted downloads.
  const art=Array.from($('products').querySelectorAll('.variant-art'));
  const sheets=new Set(art.slice(0,4).map(el=>Array.from(el.classList).find(c=>/^photo-\d+$/.test(c))));
  for(const el of art){if(Array.from(el.classList).some(c=>sheets.has(c))){el.classList.add('photo-ready');imageObserver?.unobserve(el)}}
  $('filter-status').hidden=true;
  if(!data.products.length)$('products').append(empty('No matching products','Try a different search or category.',false),button('Clear filters',resetFilters,'secondary-button'));
  $('page').textContent='Page '+page+' of '+pages;$('page-number').max=pages;$('page-number').value=page;$('previous').disabled=page<=1;$('next').disabled=page>=pages;document.querySelector('.pagination').hidden=pages<=1;
}
function prefetchNext(request){
  if(page>=pages||navigator.connection?.saveData||$('filters').elements.search.value.trim())return;
  const nextKey=catalogKey(page+1);
  const prefetch=()=>{if(request===catalogRequest)loadCatalog(nextKey).catch(()=>{})};
  if('requestIdleCallback' in window)window.requestIdleCallback(prefetch,{timeout:1800});
  else setTimeout(prefetch,500);
}
async function catalog(){
  const request=++catalogRequest,key=catalogKey(page),cached=catalogCache.get(key);
  if(cached&&Date.now()-cached.time<CATALOG_TTL){renderCatalog(cached.data);$('products').removeAttribute('aria-busy');prefetchNext(request);return}
  $('products').setAttribute('aria-busy','true');$('filter-status').textContent='Updating collection…';$('filter-status').hidden=false;$('previous').disabled=true;$('next').disabled=true;
  if(!$('products').querySelector('.product'))$('products').replaceChildren(...skeletons());
  try{
    const data=await loadCatalog(key);if(request!==catalogRequest)return;
    renderCatalog(data);
    // Fetch only next-page JSON after rendering, not its images.
    prefetchNext(request);
  }catch(e){if(request===catalogRequest){$('products').querySelectorAll('.variant-art').forEach(el=>imageObserver?.unobserve(el));$('products').replaceChildren(empty('Unable to load products','Please try again.',false),button('Retry',catalog));$('result-count').textContent='Unavailable';throw e}}
  finally{if(request===catalogRequest){$('products').removeAttribute('aria-busy');$('filter-status').hidden=true;$('previous').disabled=page<=1;$('next').disabled=page>=pages}}
}
function updateCategory(category){clearTimeout(searchTimer);$('filters').elements.category.value=category;document.querySelectorAll('[data-category]').forEach(b=>{const active=b.dataset.category===category;b.classList.toggle('selected',active);b.setAttribute('aria-pressed',String(active))})}
async function resetFilters(){ clearTimeout(searchTimer);$('filters').reset();$('clear-search').hidden=true;updateCategory('');page=1;await catalog()}
async function jumpToCollection(category){++viewRevision;show('catalog');if(category!==undefined){updateCategory(category);page=1;await catalog()}else if(!$('products').children.length)await catalog();$('collection').scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})}
async function wishlist(){const id=user?.id,items=(await api('/wishlist')).filter(Boolean);if(!user||user.id!==id)return;savedIds=new Set(items.map(p=>String(p._id)));updateUI();$('saved').replaceChildren(...items.map(productCard));if(!items.length)$('saved').append(empty('Nothing saved yet','Tap the heart on a product to keep it here.'))}
// A stock decrease can make several intermediate quantities invalid. Jump
// directly to a valid quantity rather than repeatedly rejecting the minus button.
function cartDecreaseQuantity(quantity,stock){return Math.max(0,Math.min(quantity-1,stock,99))}
async function cart(){
  const id=user?.id,items=await api('/cart');if(!user||user.id!==id)return;if(!$('checkout').elements.address.value&&user?.address)$('checkout').elements.address.value=user.address;let total=0;bagCount=items.reduce((n,i)=>n+i.quantity,0);updateUI();
  const rows=items.map(i=>{
    const p=i.product,row=node('article',undefined,'line cart-line'),details=node('div',undefined,'line-details'),end=node('div',undefined,'line-end');
    const canAdjust=Boolean(p?.active&&p.stock>0);const unavailable=!canAdjust||i.quantity>p.stock;if(!unavailable)total+=p.pricePaise*i.quantity;details.append(node('span',p?.category||'Unavailable','tag'),node('strong',p?.name||'Unavailable product'),node('span',!unavailable?money(p.pricePaise)+' each':canAdjust?'Insufficient stock — adjust quantity or remove':'Unavailable — remove from bag','muted'));
    if(p){const update=async q=>{row.querySelectorAll('button').forEach(b=>b.disabled=true);try{await api('/cart/'+p._id,{method:'PUT',body:{quantity:q}});await cart()}finally{if(row.isConnected){row.querySelectorAll('button').forEach(b=>b.disabled=false);minus.disabled=!canAdjust;plus.disabled=!canAdjust||i.quantity>=Math.min(99,p.stock)}}};const qty=node('div',undefined,'qty'),minus=button('−',()=>update(cartDecreaseQuantity(i.quantity,p.stock)),''),plus=button('+',()=>update(i.quantity+1),'');minus.disabled=!canAdjust;plus.disabled=!canAdjust||i.quantity>=Math.min(99,p.stock);minus.setAttribute('aria-label','Decrease quantity');plus.setAttribute('aria-label','Increase quantity');qty.append(minus,node('span',String(i.quantity)),plus);details.append(qty);end.append(node('strong',unavailable?'—':money(p.pricePaise*i.quantity)),button('Remove',()=>update(0),'text-button'))}
    row.append(artwork(p),details,end);return row
  });
  $('cart-items').replaceChildren(...rows);if(!rows.length)$('cart-items').append(empty('Your bag is empty','Discover everyday essentials in the collection.'));$('cart-total').textContent=money(total);$('checkout').hidden=!items.length;const blocked=items.some(i=>!i.product?.active||i.product.stock<i.quantity);$('checkout').dataset.blocked=String(blocked);$('checkout').querySelector('button').disabled=blocked;inlineStatus('checkout-status',blocked?'Adjust or remove unavailable items before checkout.':'',blocked)
}
function renderOrders(target,orders,isAdmin=false){
  target.replaceChildren(...orders.map(o=>{const row=node('article',undefined,'panel order-card'),head=node('div',undefined,'order-heading');head.append(node('h3','Order #'+o._id.slice(-8)),node('span',o.status,'status'));const progress=node('div',undefined,'order-progress');['placed','shipped','delivered'].forEach((s,i)=>progress.append(node('span',undefined,i<=['placed','shipped','delivered'].indexOf(o.status)?'done':'')));progress.setAttribute('aria-label','Status: '+o.status);row.append(head);if(o.createdAt)row.append(node('p','Placed '+new Date(o.createdAt).toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric'}),'small'));row.append(progress);const stages=node('div',undefined,'order-stages');for(const stage of ['Placed','Shipped','Delivered'])stages.append(node('span',stage));row.append(stages,node('p',money(o.totalPaise),'price'));for(const i of o.items){const line=node('div',undefined,'order-product');line.append(node('span',i.name),node('span','× '+i.quantity));row.append(line)}if(o.address)row.append(node('p','Delivery: '+o.address,'order-address'));if(isAdmin&&o.status!=='delivered')row.append(button(o.status==='placed'?'Mark shipped':'Mark delivered',async()=>{await api('/admin/orders/'+o._id,{method:'PATCH',body:{status:o.status==='placed'?'shipped':'delivered'}});await dashboard()},'primary-button'));return row}));if(!orders.length)target.append(empty('No orders yet','Your completed orders will appear here.',!isAdmin))
}
async function dashboard(){
  const id=user?.id;const [stats,orders,data]=await Promise.all([api('/admin/stats'),api('/admin/orders'),api('/admin/products?'+new URLSearchParams({page:adminPage,search:adminSearch,archived:adminArchive}))]);
  if(!user||user.id!==id||user.role!=='admin')return;
  adminPage=data.page;$('admin-page').textContent='Page '+data.page+' of '+data.pages;$('admin-prev').disabled=data.page<=1;$('admin-next').disabled=data.page>=data.pages;
  $('stats').replaceChildren(...Object.entries({Users:stats.users,'Active products':stats.products,Orders:stats.orders,Suspended:stats.suspended,'Unread messages':stats.unreadMessages}).map(([key,val])=>{const e=node('div',undefined,'stat');e.append(node('span',key),node('strong',String(val)));return e}));
  renderOrders($('admin-orders'),orders,true);
  $('admin-products').replaceChildren(...data.products.map(p=>{const row=node('div',undefined,'line admin-line');row.append(node('strong',p.name),node('span',money(p.pricePaise)),button('Edit',()=>{const f=$('product-form');for(const key of ['name','description','category','stock','variant','edition','imageKey'])f.elements[key].value=p[key]??'';f.elements.id.value=p._id;f.elements.price.value=p.pricePaise/100;f.scrollIntoView({behavior:'smooth'})}),button(p.active?'Delete':'Restore',async()=>{if(p.active&&!window.confirm('Remove '+p.name+' from the public catalog? Its order history will be preserved.'))return;await api(p.active?'/products/'+p._id:'/admin/products/'+p._id+'/restore',{method:p.active?'DELETE':'PATCH'});catalogCache.clear();await dashboard()},'text-button'));return row}))
}
function form(id,fn){$(id).addEventListener('submit',e=>{e.preventDefault();const f=e.currentTarget;if(f.dataset.pending==='true')return;const submit=f.querySelector('button[type="submit"],button:not([type])'),isAuth=['login','register','otp-form'].includes(id);run(async()=>{f.dataset.pending='true';f.setAttribute('aria-busy','true');const original=submit?.textContent;if(submit){submit.disabled=true;if(id!=='filters')submit.textContent='Please wait…'}if(isAuth)$('auth-error').hidden=true;try{await fn(Object.fromEntries(new FormData(f)),f)}catch(e){if(isAuth){$('auth-error').textContent=e.message;$('auth-error').hidden=false}else throw e}finally{delete f.dataset.pending;f.removeAttribute('aria-busy');if(submit){submit.disabled=id==='checkout'&&f.dataset.blocked==='true';submit.textContent=original}}})})}
$('mobile-menu-toggle').addEventListener('click',()=>{
  const open=$('mobile-menu-toggle').getAttribute('aria-expanded')!=='true';setMobileMenu(open);
  if(open)$('main-navigation').querySelector('button:not([hidden])')?.focus();
});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('mobile-menu-toggle').getAttribute('aria-expanded')==='true'){e.preventDefault();setMobileMenu(false,true)}});
document.addEventListener('click',e=>{if(!$('mobile-menu-toggle').closest('.header').contains(e.target)&&$('mobile-menu-toggle').getAttribute('aria-expanded')==='true')setMobileMenu(false)});
const mobileBreakpoint=matchMedia('(max-width:48.75em)');mobileBreakpoint.addEventListener?.('change',()=>setMobileMenu(false));
document.querySelectorAll('[data-view]').forEach(b=>b.addEventListener('click',()=>run(()=>view(b.dataset.view))));
document.querySelectorAll('[data-category]').forEach(b=>b.addEventListener('click',()=>run(async()=>{updateCategory(b.dataset.category);page=1;await catalog()})));
function clearAccount(){
  accountEpoch++;selectedCustomer=null;user=null;token='';savedIds.clear();bagCount=0;
  $('admin-conversation').hidden=true;$('admin-conversation-title').textContent='';$('unread-message-count').textContent='';
  if($('quick-view').open)$('quick-view').close();$('quick-content').replaceChildren();
  for(const id of ['customer-list','admin-message-list','customer-message-list','saved','cart-items','order-list','admin-orders','admin-products','stats','support-list','review-moderation'])$(id).replaceChildren();
  for(const id of ['checkout','product-form','customer-message-form','admin-message-form','profile-form','password-form','login','register','otp-form'])$(id).reset();
  // Clear any pending OTP and private form/status state from the prior account.
  switchAuth('login');$('checkout').dataset.blocked='false';$('checkout').hidden=true;
  for(const id of ['checkout-status','profile-status','password-status']){$(id).textContent='';$(id).hidden=true;}
  adminPage=1;supportPage=1;customerPage=1;reviewPage=1;customerMessagePage=1;adminMessagePage=1;
  updateUI();updateSavedButtons();
}
async function signOut(){if(signingOut)return;signingOut=true;try{if(refreshing)await refreshing.catch(()=>{});await api('/auth/logout',{method:'POST'});clearAccount();await view('catalog');notify('Signed out')}finally{signingOut=false}}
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
async function setTheme(theme){if(!user){guestTheme=theme;try{localStorage.setItem('shopsphere-theme',theme)}catch{}}else user=await api('/auth/theme',{method:'PATCH',body:{theme}});updateUI()}
$('profile-light').onclick=()=>run(()=>setTheme('light'));$('profile-dark').onclick=()=>run(()=>setTheme('dark'));
$('contact-form').elements.message.addEventListener('input',e=>{$('contact-length').textContent=e.target.value.length+' / 2000 characters'});
form('contact-form',async(data,f)=>{
  inlineStatus('contact-status','Sending your message…');
  try{
    // This public endpoint does not need or send an access token.
    const r=await request('/api/contact',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
    const result=await r.json();if(!r.ok)throw Error(result.message||'Unable to submit your message.');
    f.reset();$('contact-length').textContent='0 / 2000 characters';inlineStatus('contact-status','Message received in the demo support inbox. Reference: '+result.reference);notify('Message saved');
  }catch(e){inlineStatus('contact-status',e.message||'Unable to send message. Please try again.',true)}
});
async function supportInbox(){
  const data=await api('/admin/contact?page='+supportPage);
  if(user?.role!=='admin')return;
  $('support-total').textContent=data.total+' messages';supportPage=data.page;$('support-page').textContent='Page '+data.page+' of '+data.pages;$('support-prev').disabled=data.page<=1;$('support-next').disabled=data.page>=data.pages;
  $('support-list').replaceChildren(...data.messages.map(m=>{
    const card=node('article',undefined,'detail-panel support-card'),head=node('div',undefined,'support-heading');
    head.append(node('h3',m.topic),node('span',m.status,'status'));card.append(head,node('p',m.name+' · '+m.email,'muted'),node('p',new Date(m.createdAt).toLocaleString('en-IN'),'small'),node('p',m.message,'support-message'),button(m.status==='new'?'Mark resolved':'Reopen',async()=>{await api('/admin/contact/'+m._id,{method:'PATCH',body:{status:m.status==='new'?'resolved':'new'}});await supportInbox()}));return card;
  }));
  if(!data.messages.length)$('support-list').append(empty('No support messages','Messages sent through the contact form will appear here.',false));
}
$('support-prev').onclick=()=>run(async()=>{supportPage=Math.max(1,supportPage-1);await supportInbox()});$('support-next').onclick=()=>run(async()=>{supportPage++;await supportInbox()});
$('theme').addEventListener('click',()=>run(()=>setTheme(document.body.classList.contains('dark')?'light':'dark')));
const authPending=()=>['login','register','otp-form'].some(id=>$(id).dataset.pending==='true')||otpSending;
$('login-tab').onclick=()=>{if(!authPending())switchAuth('login')};$('register-tab').onclick=()=>{if(!authPending())switchAuth('register')};
$('explore').onclick=()=>run(()=>jumpToCollection());$('collection-nav').onclick=()=>run(()=>jumpToCollection());$('hero-category').onclick=()=>run(()=>jumpToCollection('Electronics'));
$('close-quick').onclick=()=>$('quick-view').close();$('quick-view').addEventListener('click',e=>{if(e.target===$('quick-view'))$('quick-view').close()});$('dismiss-toast').onclick=()=>notify('');
async function finishAuth(result){session(result);switchAuth('login');const target=wantedView;wantedView='catalog';show(target);try{if(!accountSummary(user))await syncAccount();await view(target);notify('Welcome, '+user.name)}catch(e){notify('Signed in, but some account data could not load. Please retry.',true)}}
function showOtp(data,type,email){
  otpChallenge=data.challenge;otpType=type;otpEmail=email;otpExpires=Date.now()+data.expiresIn*1000;otpResendAt=Date.now()+data.resendAfter*1000;$('auth-error').hidden=true;
  $('login').hidden=true;$('register').hidden=true;document.querySelector('.auth-tabs').hidden=true;
  $('otp-form').hidden=false;$('otp-form').reset();$('otp-description').textContent='A six-digit code was sent to '+email+'.';
  clearInterval(otpInterval);const tick=()=>{const remaining=Math.max(0,Math.ceil((otpExpires-Date.now())/1000));$('otp-timer').textContent=remaining?'Expires in '+Math.floor(remaining/60)+':'+String(remaining%60).padStart(2,'0'):'Code expired — select Change email or sign in again to request a new code.';const wait=Math.max(0,Math.ceil((otpResendAt-Date.now())/1000));$('otp-resend').disabled=Boolean(wait)||!remaining||otpSending;$('otp-resend').textContent=wait?'Resend in '+wait+'s':'Resend code';if(!remaining)clearInterval(otpInterval)};tick();otpInterval=setInterval(tick,1000);$('otp-code').focus();
}
for(const type of ['login','register'])form(type,async(data,f)=>{await authBoot;const result=await api('/auth/'+type,{method:'POST',body:data});f.reset();if(result.otpRequired)showOtp(result,type,data.email);else await finishAuth(result)});
form('otp-form',async(data)=>{await finishAuth(await api('/auth/verify-otp',{method:'POST',body:{challenge:otpChallenge,code:data.code}}))});
$('otp-back').onclick=()=>{if(!authPending())switchAuth(otpType)};
$('otp-resend').onclick=()=>run(async()=>{const btn=$('otp-resend');btn.disabled=true;otpSending=true;$('auth-error').hidden=true;try{const data=await api('/auth/resend-otp',{method:'POST',body:{challenge:otpChallenge}});showOtp(data,otpType,otpEmail)}catch(e){$('auth-error').textContent=e.message;$('auth-error').hidden=false;otpResendAt=Date.now()+60000}finally{otpSending=false}});
$('go-page').onclick=()=>run(async()=>{page=Math.max(1,Math.min(pages,Number.parseInt($('page-number').value,10)||1));await catalog();$('collection').scrollIntoView({behavior:'smooth'})});
const departments=[['Electronics','earbuds'],['Fashion','hoodie'],['Accessories','handbag'],['Home','plant'],['Beauty','perfume'],['Sports','mat']];
for(const [name,key] of departments){const b=button('',()=>jumpToCollection(name),'department');b.append(artwork({name,imageKey:key}),node('span',name),node('i','↗'));$('departments').append(b)}
authBoot=(async()=>{try{const config=await api('/auth/config');$('otp-status').textContent=config.otpDelivery==='resend-test'?'Email verification is in test mode; only the sender account may receive a code.':config.emailOtp?'Email verification is enabled.':config.otpRequired?'Email verification is required but delivery is not configured.':'Email OTP is not enabled yet. You can sign in with your password; no code will be sent.';$('otp-status').hidden=false;if(config.sessionPresent){try{await refresh();if(!accountSummary(user))await syncAccount()}catch{}}}catch{$('otp-status').textContent='Authentication service is temporarily unavailable. Please try again.';$('otp-status').hidden=false}})();
const searchInput=$('filters').elements.search;
searchInput.addEventListener('input',()=>{clearTimeout(searchTimer);$('clear-search').hidden=!searchInput.value;searchTimer=setTimeout(()=>run(async()=>{page=1;await catalog()}),380)});
$('clear-search').onclick=()=>{clearTimeout(searchTimer);searchInput.value='';$('clear-search').hidden=true;searchInput.focus();run(async()=>{page=1;await catalog()})};
form('filters',async()=>{clearTimeout(searchTimer);page=1;await catalog()});$('filters').elements.sort.addEventListener('change',()=>run(async()=>{clearTimeout(searchTimer);page=1;await catalog()}));
$('previous').onclick=()=>run(async()=>{if(page>1)page--;await catalog()});$('next').onclick=()=>run(async()=>{if(page<pages)page++;await catalog()});
form('checkout',async(data,f)=>{
  const epoch=accountEpoch;
  try{await api('/orders',{method:'POST',body:data})}
  catch(e){if(user&&epoch===accountEpoch){await cart().catch(()=>{});inlineStatus('checkout-status',e.message,true)}return}
  if(!user||epoch!==accountEpoch)return;
  catalogCache.clear();f.reset();bagCount=0;updateUI();
  try{await view('orders');notify('Demo order placed')}
  catch{notify('Your demo order was placed, but order history could not load. Reopen Orders to view it.',true)}
});
form('admin-search',async(data)=>{adminSearch=data.search;adminArchive=data.archived;adminPage=1;await dashboard()});$('admin-prev').onclick=()=>run(async()=>{adminPage=Math.max(1,adminPage-1);await dashboard()});$('admin-next').onclick=()=>run(async()=>{adminPage++;await dashboard()});
form('product-form',async(data,f)=>{const id=data.id;await api('/products'+(id?'/'+id:''),{method:id?'PUT':'POST',body:{name:data.name,description:data.description,category:data.category,pricePaise:Math.round(Number(data.price)*100),stock:Number(data.stock),variant:data.variant,edition:data.edition,imageKey:data.imageKey}});catalogCache.clear();f.reset();await dashboard();notify('Product saved')});
$('back-top').onclick=()=>window.scrollTo({top:0,behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
let scrollFrame=0;window.addEventListener('scroll',()=>{if(scrollFrame)return;scrollFrame=requestAnimationFrame(()=>{scrollFrame=0;$('back-top').hidden=window.scrollY<500})},{passive:true});
initManagement();
updateUI();
initEditorialMotion();
welcomeIntro();
const initialView=location.hash.slice(1);
if(availableViews.has(initialView)&&initialView!=='catalog')run(()=>view(initialView));else run(catalog);
window.addEventListener('hashchange',()=>{const target=location.hash.slice(1)||'catalog';if(availableViews.has(target)&&$(target).hidden)run(()=>view(target))});

// Reviews are keyed by the product ID, not the displayed name or category.
function ratingBadge(p){
  const real=p.reviewSummary||{count:0,average:0},demo=!real.count&&Boolean(p.demoReviewSummary?.count),r=demo?p.demoReviewSummary:real;
  const el=node('div',undefined,'rating-badge');el.dataset.ratingProduct=String(p._id);
  el.append(node('span',r.count?'★'.repeat(Math.round(r.average))+'☆'.repeat(5-Math.round(r.average)):'☆☆☆☆☆','rating-stars'),node('span',r.count?r.average.toFixed(1)+(demo?' · Demo':' ('+r.count+')'):'No reviews yet','rating-label'));
  el.setAttribute('aria-label',r.count?r.average+' out of five stars, '+r.count+(demo?' sample reviews (not customer feedback)':' customer reviews'):'No reviews yet');return el;
}
function updateRating(p,summary,demoSummary){
  p.reviewSummary=summary;p.demoReviewSummary=demoSummary;catalogCache.clear();
  document.querySelectorAll('[data-rating-product]').forEach(el=>{if(el.dataset.ratingProduct===String(p._id))el.replaceWith(ratingBadge(p))});
}
async function loadReviews(p,root,sort='latest',page=1){
  const revision=String(Number(root.dataset.reviewRevision||0)+1);root.dataset.reviewRevision=revision;
  const current=()=>root.isConnected&&root.dataset.reviewRevision===revision;
  const heading=node('div',undefined,'review-heading');heading.append(node('h2','Customer reviews'),node('p','Share your feedback. Verified demo purchases are marked separately.','muted'));
  const loading=node('p','Loading reviews…','muted');root.replaceChildren(heading,loading);
  try{
    const data=await api('/products/'+p._id+'/reviews?sort='+sort+'&page='+page);
    if(!current())return;
    page=data.page;updateRating(p,data.summary,data.demoReviewSummary);
    const overview=node('div',undefined,'review-overview'),score=node('div',undefined,'review-score');
    score.append(node('strong',data.summary.count?data.summary.average.toFixed(1):'—'),node('span',data.summary.count?'★'.repeat(Math.round(data.summary.average))+'☆'.repeat(5-Math.round(data.summary.average)):'☆☆☆☆☆','rating-stars'),node('span',data.summary.count+' customer review'+(data.summary.count===1?'':'s'),'muted'));
    const bars=node('div',undefined,'rating-distribution');
    for(let i=5;i>=1;i--){const line=node('div',undefined,'rating-line'),bar=node('progress');bar.max=Math.max(1,data.summary.count);bar.value=data.summary.distribution[i-1];bar.setAttribute('aria-label',i+' star reviews');line.append(node('span',i+' ★'),bar,node('span',String(bar.value)));bars.append(line)}
    overview.append(score,bars);root.replaceChildren(heading,overview);
    const controls=node('div',undefined,'review-controls'),label=node('label','Sort reviews '),select=node('select');
    for(const [v,t] of [['latest','Most recent'],['highest','Highest rating'],['lowest','Lowest rating']]){const opt=node('option',t);opt.value=v;select.append(opt)}select.value=sort;select.onchange=()=>loadReviews(p,root,select.value,1);label.append(select);controls.append(label);root.append(controls);
    if(!data.reviews.length)root.append(node('p','No customer reviews yet. Be the first to share your feedback.','review-empty'));
    for(const r of data.reviews){
      const card=node('article',undefined,'review-card'),top=node('div',undefined,'review-card-top'),name=node('div');
      name.append(node('strong',r.author),node('p',r.verifiedPurchase?'✓ Verified demo purchase':'Community review · Purchase not verified','verified-label'));
      top.append(name,node('span','★'.repeat(r.rating)+'☆'.repeat(5-r.rating),'rating-stars'));
      card.append(top,node('p',r.comment),node('small',new Date(r.createdAt).toLocaleDateString('en-IN'),'muted'));if(r.moderatedAt)card.append(node('small','Edited by moderation: '+r.moderationReason,'muted'));
      const actions=node('div',undefined,'review-actions'),help=button('Helpful ('+r.helpfulCount+')',async()=>{if(!requireAccount('catalog'))return;const result=await api('/reviews/'+r._id+'/helpful',{method:'POST'});help.textContent='Helpful ('+result.helpfulCount+')';help.disabled=true},'text-button');
      actions.append(help,button('Report',async()=>{if(!requireAccount('catalog'))return;await api('/reviews/'+r._id+'/report',{method:'POST'});notify('Review reported to moderation')},'text-button'));card.append(actions);root.append(card);
    }
    if(data.pages>1){const pagination=node('div',undefined,'pagination'),prev=button('Previous',()=>loadReviews(p,root,sort,page-1)),next=button('Next',()=>loadReviews(p,root,sort,page+1));prev.disabled=page===1;next.disabled=page>=data.pages;pagination.append(prev,node('span',page+' / '+data.pages),next);root.append(pagination)}
    // Examples are distinct from real customer ratings, pagination, votes and moderation.
    if(data.demoReviews?.length){
      const samples=node('details',undefined,'demo-review-section');samples.open=!data.summary.count;
      const title=node('summary','Example reviews · '+data.demoReviewSummary.average.toFixed(1)+' / 5 (demo)');
      samples.append(title,node('p','Fictional member names and illustrative feedback for this demo storefront. These are not real customer experiences or part of customer ratings.','muted'));
      const list=node('div',undefined,'demo-review-grid');
      for(const r of data.demoReviews){
        const card=node('article',undefined,'review-card demo-member-review'),top=node('div',undefined,'review-card-top'),identity=node('div',undefined,'review-member'),avatar=node('span',r.author.split(/\s+/).map(part=>part[0]).slice(0,2).join(''),'review-avatar'),details=node('div');
        avatar.setAttribute('aria-hidden','true');details.append(node('strong',r.author),node('p','Fictional demo member','verified-label'));identity.append(avatar,details);
        const stars=node('span','★'.repeat(r.rating)+'☆'.repeat(5-r.rating),'rating-stars');stars.setAttribute('aria-label',r.rating+' out of five sample stars');
        top.append(identity,stars);card.append(top,node('h3',r.title,'review-title'),node('p',r.comment,'review-copy'));list.append(card);
      }
      samples.append(list);root.append(samples);
    }
    const formRoot=node('div',undefined,'review-form-wrap');overview.after(formRoot);
    if(!user)await authBoot;
    if(!current())return;
    if(!user){formRoot.append(button('Sign in to write a review',()=>requireAccount('catalog'),'primary-button'));return}
    let own;try{own=await api('/products/'+p._id+'/my-review')}catch(e){if(current())formRoot.append(node('p','Your review permissions could not be loaded. Please try again.','muted'),button('Retry',()=>loadReviews(p,root,sort,page)));return}if(!current())return;
    if(own.review?.hidden){formRoot.append(node('p','Your review is currently hidden by moderation.','muted'),button('Delete my review',async()=>{await api('/reviews/'+own.review._id,{method:'DELETE'});await loadReviews(p,root,sort,1)}));return}
    const form=node('form',undefined,'review-form'),stars=node('fieldset'),legend=node('legend','Your rating'),comment=node('textarea'),submit=node('button',own.review?'Update review':'Publish review','primary-button');stars.append(legend);
    for(let i=1;i<=5;i++){const l=node('label'),input=node('input');input.type='radio';input.name='rating';input.value=i;input.required=true;input.checked=own.review?.rating===i;l.append(input,node('span',i+' ★'));stars.append(l)}
    comment.required=true;comment.minLength=10;comment.maxLength=1500;comment.rows=4;comment.value=own.review?.comment||'';comment.placeholder='Share your experience with this product…';comment.setAttribute('aria-label','Your review');
    submit.type='submit';form.append(node('h3',own.review?'Edit your review':'Write a review'),node('p',(own.review?own.review.verifiedPurchase:own.verifiedPurchase)?'Verified demo purchase':'You can review without buying. Your review will be marked as unverified.','muted'),stars,comment,submit);
    if(own.review)form.append(button('Delete my review',async()=>{await api('/reviews/'+own.review._id,{method:'DELETE'});await loadReviews(p,root,sort,1)},'secondary-button'));
    form.onsubmit=e=>{e.preventDefault();run(async()=>{submit.disabled=true;try{const v=new FormData(form);await api(own.review?'/reviews/'+own.review._id:'/products/'+p._id+'/reviews',{method:own.review?'PUT':'POST',body:{rating:Number(v.get('rating')),comment:comment.value}});notify('Review saved');await loadReviews(p,root,sort,1)}finally{submit.disabled=false}})};
    formRoot.append(form);
  }catch(e){if(current()){loading.textContent=e.message;root.replaceChildren(heading,loading,button('Try again',()=>loadReviews(p,root,sort,page)))}}
}
async function moderationInbox(){
  const target=$('review-moderation'),data=await api('/admin/reviews?'+new URLSearchParams({page:reviewPage,reported:reviewFilter}));
  if(user?.role!=='admin')return;reviewPage=data.page;target.replaceChildren();$('review-page').textContent='Page '+data.page+' / '+data.pages+' · '+data.total+' reviews';$('review-prev').disabled=data.page<=1;$('review-next').disabled=data.page>=data.pages;
  if(!data.reviews.length)target.append(node('p','No matching reviews.','muted'));
  for(const r of data.reviews){
    const card=node('article',undefined,'review-card');card.append(node('strong',(r.product||'Archived product')+' · '+r.author),node('p',r.comment),node('p',r.reportCount+' reports · '+r.rating+' stars · '+(r.hidden?'Hidden':'Published'),'muted'));
    if(r.moderatedAt)card.append(node('p','Moderated: '+r.moderationReason,'muted'));
    const actions=node('div',undefined,'review-actions');
    actions.append(button(r.hidden?'Restore review':'Hide review',async()=>{await api('/admin/reviews/'+r._id,{method:'PATCH',body:{hidden:!r.hidden}});catalogCache.clear();await moderationInbox()}),button('Edit text',()=>{if(card.querySelector('form'))return;const f=node('form',undefined,'review-form'),comment=node('textarea'),reason=node('input'),save=node('button','Save moderated review','primary-button');comment.value=r.comment;comment.required=true;comment.minLength=10;comment.maxLength=1500;comment.setAttribute('aria-label','Moderated text');reason.required=true;reason.maxLength=300;reason.placeholder='Reason for editing';reason.setAttribute('aria-label','Moderation reason');f.append(comment,reason,save,button('Cancel',()=>f.remove()));f.onsubmit=e=>{e.preventDefault();run(async()=>{save.disabled=true;try{await api('/admin/reviews/'+r._id,{method:'PUT',body:{comment:comment.value,reason:reason.value}});catalogCache.clear();await moderationInbox()}finally{save.disabled=false}})};card.append(f)}),button('Delete review',async()=>{if(!confirm('Permanently delete this review?'))return;await api('/admin/reviews/'+r._id,{method:'DELETE'});catalogCache.clear();await moderationInbox()},'text-button'));
    card.append(actions);target.append(card);
  }
}
function welcomeIntro(){
  const dialog=$('welcome-intro');if(!dialog||location.hash&&location.hash!=='#catalog'||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  try{if(sessionStorage.getItem('shopsphere-welcomed'))return;sessionStorage.setItem('shopsphere-welcomed','1')}catch{}
  const video=$('welcome-video');let timer;const close=()=>{clearTimeout(timer);video.pause();if(dialog.open)dialog.close()};
  $('intro-skip').onclick=close;$('intro-enter').onclick=close;dialog.addEventListener('close',()=>{clearTimeout(timer);video.pause()},{once:true});dialog.showModal();video.play().then(()=>dialog.classList.add('video-playing')).catch(()=>{});$('intro-skip').focus();timer=setTimeout(close,6200);
}

function initEditorialMotion(){
  if(!('IntersectionObserver' in window)||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  const observer=new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting){entry.target.classList.add('editorial-visible');observer.unobserve(entry.target)}},{threshold:.12});
  document.querySelectorAll('.editorial-reveal').forEach(el=>{el.classList.add('editorial-pending');observer.observe(el)});
}

async function selectManagement(name){
  for(const b of document.querySelectorAll('[data-management]')){const active=b.dataset.management===name;b.classList.toggle('selected',active);b.setAttribute('aria-pressed',String(active));$('manage-'+b.dataset.management).hidden=!active}
  if(name==='customers')await loadCustomers();
  if(name==='reviews')await moderationInbox();
  if(name==='support')await supportInbox();
}
async function loadCustomers(){
  const data=await api('/admin/users?'+new URLSearchParams({page:customerPage,search:customerSearch,unread:customerUnread}));if(user?.role!=='admin')return;
  customerPage=data.page;$('customer-page').textContent='Page '+data.page+' / '+data.pages+' · '+data.total+' customers';$('customer-prev').disabled=data.page<=1;$('customer-next').disabled=data.page>=data.pages;
  const list=$('customer-list');list.replaceChildren();
  for(const c of data.users){const card=node('article',undefined,'review-card'),head=node('div',undefined,'review-card-top');head.append(node('strong',c.name),node('span',c.suspended?'Suspended':'Active','status'));card.append(head,node('p',c.email,'muted'));if(c.unread)card.append(node('p',c.unread+' unread message'+(c.unread===1?'':'s'),'muted'));if(c.suspended)card.append(node('p',c.suspensionReason,'muted'));const actions=node('div',undefined,'review-actions');actions.append(button('Messages',async()=>{selectedCustomer=c;adminMessagePage=1;$('admin-conversation').hidden=false;$('admin-conversation-title').textContent='Messages with '+c.name;await loadAdminMessages();$('admin-conversation').scrollIntoView({behavior:'smooth'})}),button(c.suspended?'Restore access':'Suspend account',async()=>{if(c.suspended){if(!confirm('Restore account access for '+c.name+'?'))return;await api('/admin/users/'+c._id+'/suspension',{method:'PATCH',body:{suspended:false}});await loadCustomers();return}
  if(card.querySelector('form'))return;const f=node('form',undefined,'review-form'),reason=node('textarea'),submit=node('button','Confirm suspension','primary-button');reason.required=true;reason.maxLength=300;reason.placeholder='Reason for suspending this account';reason.setAttribute('aria-label','Suspension reason');f.append(reason,submit,button('Cancel',()=>f.remove()));f.onsubmit=e=>{e.preventDefault();run(async()=>{submit.disabled=true;try{await api('/admin/users/'+c._id+'/suspension',{method:'PATCH',body:{suspended:true,reason:reason.value}});notify('Customer suspended');await loadCustomers()}finally{submit.disabled=false}})};card.append(f)},'secondary-button'));card.append(actions);list.append(card)}
  if(!data.users.length)list.append(node('p','No matching customers.','muted'));
}
function renderMessages(target,data,ownSide){target.replaceChildren();for(const m of data.messages){const bubble=node('article',undefined,'message-bubble'+(m.sender===ownSide?' mine':''));bubble.append(node('strong',m.senderName),node('p',m.body),node('small',new Date(m.createdAt).toLocaleString('en-IN'),'muted'));target.append(bubble)}if(!data.messages.length)target.append(node('p','No messages yet.','muted'));target.scrollTop=target.scrollHeight}
async function loadCustomerMessages(){const account=user?.id;if(!account)return;const data=await api('/messages?page='+customerMessagePage);if(user?.id!==account)return;customerMessagePage=data.page;renderMessages($('customer-message-list'),data,'customer');$('message-older').disabled=data.page>=data.pages;$('message-newer').disabled=data.page<=1;$('unread-message-count').textContent=''}
async function loadAdminMessages(){const c=selectedCustomer;if(!c)return;const data=await api('/admin/messages/'+c._id+'?page='+adminMessagePage);if(selectedCustomer?._id!==c._id||user?.role!=='admin')return;adminMessagePage=data.page;renderMessages($('admin-message-list'),data,'admin');$('admin-message-older').disabled=data.page>=data.pages;$('admin-message-newer').disabled=data.page<=1}
function initManagement(){
  document.querySelectorAll('[data-management]').forEach(b=>b.onclick=()=>run(()=>selectManagement(b.dataset.management)));
  $('admin-archive-filter').onchange=()=>run(async()=>{adminArchive=$('admin-archive-filter').value;adminPage=1;await dashboard()});
  form('customer-search',async data=>{customerSearch=data.search;customerUnread=data.unread;customerPage=1;await loadCustomers()});
  $('customer-prev').onclick=()=>run(async()=>{customerPage=Math.max(1,customerPage-1);await loadCustomers()});$('customer-next').onclick=()=>run(async()=>{customerPage++;await loadCustomers()});
  $('admin-review-filter').onchange=()=>run(async()=>{reviewFilter=$('admin-review-filter').value;reviewPage=1;await moderationInbox()});
  $('review-prev').onclick=()=>run(async()=>{reviewPage=Math.max(1,reviewPage-1);await moderationInbox()});$('review-next').onclick=()=>run(async()=>{reviewPage++;await moderationInbox()});
  $('profile-message-link').onclick=()=>run(async()=>{customerMessagePage=1;await loadCustomerMessages();$('profile-messages').scrollIntoView({behavior:'smooth'})});
  form('customer-message-form',async(data,f)=>{await api('/messages',{method:'POST',body:data});f.reset();customerMessagePage=1;await loadCustomerMessages();notify('Message sent')});
  form('admin-message-form',async(data,f)=>{if(!selectedCustomer)return;await api('/admin/messages/'+selectedCustomer._id,{method:'POST',body:data});f.reset();adminMessagePage=1;await loadAdminMessages();notify('Message sent')});
  $('message-older').onclick=()=>run(async()=>{customerMessagePage++;await loadCustomerMessages()});$('message-newer').onclick=()=>run(async()=>{customerMessagePage=Math.max(1,customerMessagePage-1);await loadCustomerMessages()});$('message-refresh').onclick=()=>run(()=>loadCustomerMessages());
  $('admin-message-older').onclick=()=>run(async()=>{adminMessagePage++;await loadAdminMessages()});$('admin-message-newer').onclick=()=>run(async()=>{adminMessagePage=Math.max(1,adminMessagePage-1);await loadAdminMessages()});$('admin-message-refresh').onclick=()=>run(()=>loadAdminMessages());
}
