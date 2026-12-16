const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

const item={productId:'barfi-classic',weight:'500g',quantity:1,unitPrice:1200};
const quote=code=>({items:[{...item}],originalSubtotal:1200,subtotal:1200,automaticDiscount:0,
  couponCode:code||null,couponDiscount:code?100:0,shipping:200,total:code?1300:1400});
async function callQuote({body={items:[item],couponCode:''},db}={}){
  const {createQuoteHandler}=await import('../api/_lib/quote-handler.js');
  const calls=[],res={};
  const handler=createQuoteHandler({db:db||(()=>({rpc:async(name,args)=>{
    calls.push({name,args});return {data:quote(args.p_coupon),error:null};
  }})),allowMethod:()=>true,response:(r,status,data)=>Object.assign(r,{status,data}),logger:{error(){}}});
  await handler({body},res);return {...res,calls};
}
test('a cart without any coupon quotes normal prices and string JSON bodies parse safely',async()=>{
  const res=await callQuote({body:JSON.stringify({items:[item],couponCode:''})});
  assert.equal(res.status,200);
  assert.equal(res.data.total,1400);
  assert.equal(res.calls[0].args.p_coupon,null);
  assert.equal(res.calls[0].name,'store_quote');
  const active=await callQuote({body:{items:[item],couponCode:' sale100 '}});
  assert.equal(active.calls[0].args.p_coupon,'SALE100');
  assert.equal(active.data.total,1300);
});
test('missing environment, missing RPC and unavailable stock are not coupon errors',async()=>{
  const missing=await callQuote({db:()=>{throw new Error('Server database is not configured (missing SUPABASE_SERVICE_ROLE_KEY)');}});
  assert.equal(missing.status,503);assert.equal(missing.data.code,'PRICING_SETUP_REQUIRED');
  assert.doesNotMatch(JSON.stringify(missing.data),/SERVICE_ROLE_KEY/);
  const rpc=error=>()=>({rpc:async()=>({error})});
  const schema=await callQuote({db:rpc({code:'PGRST202',message:'Function not found'})});
  assert.equal(schema.status,503);assert.equal(schema.data.code,'PRICING_SETUP_REQUIRED');
  const stock=await callQuote({db:rpc({message:'OUT_OF_STOCK'})});
  assert.equal(stock.status,409);assert.equal(stock.data.code,'ITEM_UNAVAILABLE');
  const coupon=await callQuote({body:{items:[item],couponCode:'EXPIRED'},db:rpc({message:'INVALID_COUPON'})});
  assert.equal(coupon.status,400);assert.equal(coupon.data.code,'INVALID_COUPON');
  const malformed=await callQuote({body:{items:[{...item,productId:''}]}});
  assert.equal(malformed.status,400);assert.equal(malformed.data.code,'INVALID_CART');
});

function couponUI(initialCode='',respond=code=>({ok:true,data:quote(code)})){
  const node=()=>({dataset:{},hidden:false,value:'',textContent:'',disabled:false,events:{},
    addEventListener(name,cb){this.events[name]=cb;}});
  const input=node(),apply=node(),remove=node(),message=node(),priceMessage=node(),retry=node(),status=node();
  status.querySelector=s=>s==='[data-price-message]'?priceMessage:retry;
  const controls={'input':input,'[data-promo-apply]':apply,'[data-promo-remove]':remove,'[data-promo-message]':message};
  const root={isConnected:true,nextElementSibling:status,querySelector:s=>controls[s]};
  const storage=new Map([['ls_cart',JSON.stringify([{...item,quantity:'1'}])],['ls_coupon',initialCode]]);
  const events=[],requests=[],quotes=[];
  const context=vm.createContext({console,root,quotes,
    localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
    document:{addEventListener(){},dispatchEvent:e=>events.push(e)},Event,CustomEvent,AbortController,setTimeout,clearTimeout,
    fetch:async(url,options)=>{const body=JSON.parse(options.body);requests.push(body);const r=respond(body.couponCode);return {ok:r.ok,json:async()=>r.data};}
  });
  vm.runInContext(fs.readFileSync('js/cart.js','utf8'),context);
  const controller=vm.runInContext('connectCoupon(root,q=>quotes.push(q))',context);
  return {controller,input,apply,remove,message,priceMessage,status,retry,events,requests,quotes,storage};
}
const rejected={ok:false,data:{code:'INVALID_COUPON',error:'This coupon is invalid or inactive.'}};
test('blank coupon stays neutral; quote errors have a separate retry state and legacy quantity is normalized',async()=>{
  let outage=true;
  const ui=couponUI('',code=>outage?{ok:false,data:{code:'PRICING_SETUP_REQUIRED',error:'Prices unavailable.'}}:{ok:true,data:quote(code)});
  await ui.controller.refresh();
  assert.equal(ui.message.textContent,'');
  assert.equal(ui.status.hidden,false);assert.equal(ui.retry.hidden,false);
  assert.equal(ui.priceMessage.textContent,'Prices unavailable.');
  assert.equal(ui.quotes.at(-1),null);
  assert.equal(ui.requests[0].items[0].quantity,1);
  outage=false;
  await ui.controller.refresh();
  assert.equal(ui.message.textContent,'');assert.equal(ui.status.hidden,true);
  assert.equal(ui.quotes.at(-1).total,1400);
});
test('invalid attempted coupon does not block a valid normal basket',async()=>{
  const ui=couponUI('',code=>code?rejected:{ok:true,data:quote(code)});
  await ui.controller.refresh('NOPE',true);
  assert.equal(ui.message.dataset.error,'true');assert.match(ui.message.textContent,/inactive/);
  assert.equal(ui.status.hidden,true);assert.equal(ui.quotes.at(-1).total,1400);
  assert.deepEqual(ui.requests.map(x=>x.couponCode),['NOPE','']);
});
test('a valid saved coupon survives rejected new code; discontinued saved coupon is removed safely',async()=>{
  const valid=couponUI('SALE100',code=>code==='NOPE'?rejected:{ok:true,data:quote(code)});
  await valid.controller.refresh('NOPE',true);
  assert.equal(valid.storage.get('ls_coupon'),'SALE100');assert.equal(valid.quotes.at(-1).total,1300);
  assert.match(valid.message.textContent,/SALE100 remains applied/);
  const expired=couponUI('EXPIRED',code=>code?rejected:{ok:true,data:quote(code)});
  await expired.controller.refresh();
  assert.equal(expired.storage.has('ls_coupon'),false);
  assert.equal(expired.quotes.at(-1).total,1400);
  assert.equal(expired.status.hidden,true);assert.match(expired.message.textContent,/inactive/);
});
test('a valid admin coupon is persisted only after successful server validation',async()=>{
  const ui=couponUI();
  await ui.controller.refresh('SALE100',true);
  assert.equal(ui.storage.get('ls_coupon'),'SALE100');
  assert.equal(ui.quotes.at(-1).total,1300);assert.match(ui.message.textContent,/applied/);
});
test('checkout has zero-minimum grid tracks and responsive summary and form controls',()=>{
  const css=fs.readFileSync('css/style.css','utf8'),html=fs.readFileSync('checkout.html','utf8');
  assert.match(html,/class="section checkout-page"/);
  assert.match(css,/\.checkout-grid\s*\{grid-template-columns:minmax\(0,1fr\)/);
  assert.match(css,/\.checkout-section \.field-row \{grid-template-columns:minmax\(0,1fr\)/);
  assert.match(css,/\.checkout-line \{grid-template-columns:50px minmax\(0,1fr\) auto/);
  assert.match(css,/\.promo-input-row input \{width:0;flex:1 1 0;max-width:100%/);
  assert.match(css,/\.checkout-section input\.input,\.checkout-section select\.input,\.checkout-section textarea\.input \{\s*display:block;width:100%;min-width:0;max-width:100%/);
});
