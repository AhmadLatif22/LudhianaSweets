const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const read=p=>fs.readFileSync(p,'utf8');
const items=[{productId:'barfi',weight:'500g',quantity:1}];
test('quote routes COD to legacy secure RPC and EasyPaisa to payment-aware RPC',async()=>{
  const {createQuoteHandler}=await import('../api/_lib/quote-handler.js');
  const calls=[];
  const handler=createQuoteHandler({allowMethod:()=>true,response:(r,status,body)=>Object.assign(r,{status,body}),db:()=>({rpc:async(name,args)=>{calls.push(args);const online=args.p_payment_method==='easypaisa';return {data:{items,shipping:online?0:200,total:online?900:1100,paymentMethod:online?'easypaisa':'cod'}};}})});
  for(const method of ['cod','easypaisa']){
    const res={};await handler({body:{items,couponCode:'SAVE10',paymentMethod:method}},res);
    assert.equal(res.status,200);assert.equal(res.body.paymentMethod,method);assert.equal(res.body.shipping,method==='cod'?200:0);
  }
  assert(!('p_payment_method' in calls[0]));assert.equal(calls[1].p_payment_method,'easypaisa');
  const res={};await handler({body:{items,paymentMethod:'jazzcash'}},res);assert.equal(res.status,400);
});
test('server rejects an online quote that includes delivery charges or the wrong method',async()=>{
  const {createQuoteHandler}=await import('../api/_lib/quote-handler.js');
  for(const data of [{shipping:200,paymentMethod:'easypaisa'},{shipping:0,paymentMethod:'cod'}]){
    const handler=createQuoteHandler({allowMethod:()=>true,response:(r,status,body)=>Object.assign(r,{status,body}),logger:{error(){}},db:()=>({rpc:async()=>({data:{items,total:100,...data}})})});
    const res={};await handler({body:{items,paymentMethod:'easypaisa'}},res);assert.equal(res.status,503);
  }
});
test('order placement invokes WhatsApp only for a newly saved COD order',async()=>{
  const source=read('api/orders.js').replace(/^import .*;\n/gm,'').replace('export default async function handler','async function handler');
  for(const method of ['cod','easypaisa']){
    let calls=0,params;
    const order={id:1,order_number:'LS-test',payment_method:method,status:method==='cod'?'pending_whatsapp_confirmation':'pending_payment',payment_status:'unpaid'};
    const context=vm.createContext({console,allowMethod:()=>true,cleanCustomer:x=>x,cleanItems:x=>x,validUUID:()=>true,response:(r,status,body)=>Object.assign(r,{status,body}),sendWhatsApp:async()=>{calls++;return {ok:false};},sendOrderEmail:async()=>{},db:()=>({rpc:async(n,p)=>{params=p;return {data:{created:true,orderNumber:'LS-test',trackingToken:'token'}}},from:()=>({select:()=>({eq:()=>({single:async()=>({data:order})})})})})});
    vm.runInContext(source,context);
    const res={};await context.handler({body:{items,customer:{},paymentMethod:method,expectedTotal:method==='cod'?1100:900,idempotencyKey:'id'}},res);
    assert.equal(res.status,201);assert.equal(params.p_payment_method,method);assert.equal(calls,method==='cod'?1:0);
  }
});
test('SQL uses authoritative free shipping, manual verification and protected reference submission',()=>{
  const sql=read('sql/easypaisa-checkout.sql');
  assert.match(sql,/public.store_price_cart\(p_items,p_coupon,p_reserve\)/);
  assert.match(sql,/jsonb_build_object\('shipping',0,'total',\(q->>'total'\)::integer-\(q->>'shipping'\)::integer\)/);
  assert.match(sql,/v_quote := public.store_payment_quote\(p_items,p_coupon,true,p_payment_method\)/);
  assert.match(sql,/p_expected_total <> \(v_quote->>'total'\)::integer/);
  assert.match(sql,/when 'pending_payment' then p_status='cancelled'/);
  assert.match(sql,/PAYMENT_NOT_VERIFIED/);
  const submission=sql.slice(sql.indexOf('create or replace function public.store_submit_payment_reference'),sql.indexOf('-- Admin must check'));
  assert.match(submission,/checkout_token=p_token/);assert.doesNotMatch(submission,/set payment_status=/);
  assert.match(sql,/payment_status='paid',status='confirmed'/);
  assert.match(sql,/create unique index if not exists orders_verified_easypaisa_ref/);
});
test('receipt includes exact supplied QR, contact and payment sections, without customer token disclosure',()=>{
  const html=read('order-success.html'),js=read('js/order-success.js'),api=read('api/track-order.js');
  assert.match(html,/images\/payments\/easypaisa-qr.webp/);
  assert.equal(fs.readFileSync('images/payments/easypaisa-qr.webp').subarray(8,12).toString(),'WEBP');
  assert.match(html,/name="referrer" content="no-referrer"/);
  for(const value of ['Contact information','Shipping address','Billing address','Payment method','Payment pending'])assert(js.includes(value));
  assert.match(js,/online&&!paid&&o.status==='pending_payment'/);
  assert.match(api,/eq\('checkout_token',token\)/);assert.doesNotMatch(api,/\.\.\.order/);
});
test('private receipt toggles QR and payment status for COD, prepaid, paid and cancelled orders',async()=>{
  const html=read('order-success.html'),source=read('js/order-success.js');
  for(const [method,status,payment,showQR] of [
    ['cod','pending_whatsapp_confirmation','unpaid',false],
    ['easypaisa','pending_payment','unpaid',true],
    ['easypaisa','confirmed','paid',false],
    ['easypaisa','cancelled','unpaid',false]
  ]){
    const nodes=Object.fromEntries([...html.matchAll(/id="([^"]+)"/g)].map(m=>[m[1],{dataset:{},hidden:true,addEventListener(){}}]));
    let init;
    const order={order_number:'LS-20261218-ABCD123456',status,payment_status:payment,payment_method:method,total:1000,subtotal:1000,shipping:0,customer:{fullName:'<Sample>',address:'Test address',city:'Test city'},items:[{name:'Barfi',weight:'500g',quantity:1,unitPrice:1000,image:'images/barfi.png'}]};
    const context=vm.createContext({URLSearchParams,encodeURIComponent,location:{hash:'#order='+order.order_number+'&token='+'a'.repeat(64)},sessionStorage:{getItem:()=>null},window:{matchMedia:()=>({matches:true})},document:{getElementById:id=>nodes[id],addEventListener:(name,cb)=>{init=cb;}},fetch:async()=>({ok:true,json:async()=>order}),setInterval:()=>1,clearInterval(){}});
    vm.runInContext(source,context);await init();
    assert.equal(nodes.qrPanel.hidden,!showQR);
    assert.equal(nodes.whatsappNote.hidden,status!=='pending_whatsapp_confirmation');
    assert.equal(nodes.receiptGrid.hidden,false);
    assert.match(nodes.receiptDetails.innerHTML,/Shipping address/);
    if(showQR){
      assert.equal(nodes.qrAmount.textContent,'Rs 1,000');
      const link=new URL(nodes.paymentProofWhatsApp.href);
      assert.equal(link.origin,'https://wa.me');assert.equal(link.pathname,'/923296365372');
      assert.match(link.searchParams.get('text'),/LS-20261218-ABCD123456/);
      assert.match(link.searchParams.get('text'),/Rs 1,000/);
      assert(!link.href.includes('a'.repeat(64)));
    }else assert.equal(nodes.paymentProofWhatsApp.href,undefined);
  }
});

test('customer email labels verified EasyPaisa as paid and pending orders as pending',async()=>{
  const source=read('api/_lib/notifications.js').replace(/^import .*;\n/gm,'').replace(/export /g,'');
  const sent=[];
  const context=vm.createContext({console,URLSearchParams,AbortSignal,process:{env:{SITE_URL:'https://ludhianasweets.com',RESEND_API_KEY:'test',RESEND_FROM_EMAIL:'store@example.com'}},fetch:async(url,options)=>{sent.push(JSON.parse(options.body));return {ok:true};}});
  vm.runInContext(source,context);
  const order={customer:{fullName:'Sample',email:'customer@example.com',address:'Sample address',city:'Sargodha'},order_number:'LS-20261218-ABCD123456',checkout_token:'private-token',payment_method:'easypaisa',payment_status:'unpaid',status:'pending_payment',total:1000,shipping:0,items:[]};
  const pending=await context.sendOrderEmail(order,'Payment pending','Awaiting verification');
  assert.equal(pending.customerAccepted,true);
  assert.match(sent[0].html,/Payment method:<\/b> EasyPaisa/);
  assert.match(sent[0].html,/Payment pending<\/b>/);
  assert.match(sent[0].html,/0329 6365372/);
  assert.doesNotMatch(sent[0].html,/>Paid<\/b>/);
  const verified=await context.sendOrderEmail({...order,payment_status:'paid',status:'confirmed'},'Order confirmed','Verified');
  assert.equal(verified.customerAccepted,true);
  assert.match(sent[1].html,/Payment method:<\/b> EasyPaisa/);
  assert.match(sent[1].html,/>Paid<\/b>/);
  assert.match(sent[1].html,/Amount due:<\/b> Rs 0/);
  assert.doesNotMatch(sent[1].html,/send your EasyPaisa payment screenshot/i);
});

test('admin verification sends confirmation only after the database records a paid confirmed order',async()=>{
  const source=read('api/admin-orders.js').replace(/^import .*;\n/gm,'').replace('export default async function handler','async function handler');
  const verified={order_number:'LS-test',payment_method:'easypaisa',payment_status:'paid',status:'confirmed',payment_verified_at:'2026-12-18'};
  for(const scenario of ['unauthorized','rejected','pending','accepted','email_failure','resend_pending','resend_paid']){
    const calls=[];
    const order=scenario==='pending'||scenario==='resend_pending'?{...verified,status:'pending_payment',payment_status:'unpaid'}:verified;
    const context=vm.createContext({console,response:(r,status,body)=>Object.assign(r,{status,body}),adminBackendFailure:()=>({error:'test failure'}),requireAdmin:async()=>scenario==='unauthorized'?null:{supabase:{
      rpc:async()=>{calls.push('verify');return {data:scenario!=='rejected'};},
      from:()=>({select:()=>({eq:()=>({single:async()=>({data:order})})})})
    }},sendOrderEmail:async(o,subject,lead)=>{calls.push('send');assert.equal(o.payment_status,'paid');assert.match(subject,/Order confirmed/);assert.match(lead,/EasyPaisa payment has been verified/);return {customerAccepted:scenario!=='email_failure'};},sendShippedEmail:async()=>{}});
    vm.runInContext(source,context);
    const res={};
    await context.handler({method:'PATCH',body:{action:scenario.startsWith('resend')?'resend_prepaid_confirmation':'verify_prepaid',orderNumber:'LS-test',reference:'EP-1234'}},res);
    if(scenario==='unauthorized'){assert.equal(res.status,403);assert.deepEqual(calls,[]);}
    if(scenario==='rejected'){assert.equal(res.status,409);assert.deepEqual(calls,['verify']);}
    if(scenario==='pending'){assert.equal(res.body.emailAccepted,false);assert.deepEqual(calls,['verify']);}
    if(scenario==='accepted'){assert.equal(res.body.emailAccepted,true);assert.deepEqual(calls,['verify','send']);}
    if(scenario==='email_failure'){assert.equal(res.status,200);assert.equal(res.body.emailAccepted,false);assert.deepEqual(calls,['verify','send']);}
    if(scenario==='resend_pending'){assert.equal(res.status,409);assert.deepEqual(calls,[]);}
    if(scenario==='resend_paid'){assert.equal(res.body.emailAccepted,true);assert.deepEqual(calls,['send']);}
  }
});
