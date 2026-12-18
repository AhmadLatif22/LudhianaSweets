/* Secure checkout: the API/SQL compute prices, reserve inventory and create orders.
   A browser is NEVER allowed to mark a payment as collected or an order confirmed. */
function initResponsiveCheckout(couponRoot,root=document,viewport=window){
  const compactCheckout = viewport.matchMedia('(max-width: 960px)');
  const couponMobile = root.getElementById('checkoutPromoMobile');
  const couponDesktop = root.getElementById('checkoutPromoDesktop');
  // Move the actual element, not a duplicate form: applied codes, feedback,
  // input values and event handlers survive viewport/orientation changes.
  function placeCoupon(){
    const destination=compactCheckout.matches?couponMobile:couponDesktop;
    if(couponRoot.parentElement!==destination)destination.appendChild(couponRoot);
  }
  placeCoupon();
  const paymentSection=root.getElementById('checkoutPaymentSection');
  const paymentToggle=root.getElementById('checkoutPaymentToggle');
  const paymentToggleLabel=root.getElementById('checkoutPaymentToggleLabel');
  function setPaymentExpanded(expanded){
    paymentSection.dataset.expanded=String(expanded);
    paymentToggle.setAttribute('aria-expanded',String(expanded));
    paymentToggleLabel.textContent=expanded?'Hide other payment methods':'Show other payment methods';
  }
  function onCompactChange(){placeCoupon();setPaymentExpanded(!compactCheckout.matches);}
  setPaymentExpanded(!compactCheckout.matches);
  paymentToggle.addEventListener('click',()=>setPaymentExpanded(paymentSection.dataset.expanded!=='true'));
  if(compactCheckout.addEventListener)compactCheckout.addEventListener('change',onCompactChange);
  else if(compactCheckout.addListener)compactCheckout.addListener(onCompactChange);
  return {setPaymentExpanded};
}

document.addEventListener('DOMContentLoaded', async () => {
  const form=document.getElementById('checkoutForm'), summary=document.getElementById('summaryItems');
  const button=document.getElementById('placeOrderBtn');
  const options=[...document.querySelectorAll('.checkout-payment-option')];
  const shippingOptions=[...document.querySelectorAll('.shipping-option')];
  const notice=document.getElementById('paymentShippingNotice');
  const formError=document.getElementById('checkoutError');
  const format=n=>typeof formatPKR==='function'?formatPKR(n):`Rs ${Number(n).toLocaleString('en-PK')}`;
  const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const shipping=200;
  let method='cod', prepaidAvailable=false;
  let sending=false;
  const idKey='ls_checkout_request_id';
  let currentQuote = null, currentQuoteKey = null, couponController;
  const fingerprintKey = idKey + '_basket';
  if(!getCart().length) {
    document.querySelector('.checkout-grid').innerHTML=`<div class="checkout-empty"><h2>Your basket is empty</h2><p>Discover our handcrafted sweets to get started.</p><a href="shop.html" class="btn btn-primary">Browse Sweets</a></div>`;
    return;
  }
  function displayError(message) {
    if(!formError){if(message)alert(message);return;}
    formError.textContent=message;formError.style.display=message?'block':'none';
  }
  function renderSummary(quote = currentQuote) {
    const cart=getCart();
    if(!cart.length) {location.href='shop.html';return;}
    summary.innerHTML=cart.map((item,index)=>`<div class="summary-line-item checkout-line">
      <img src="${escape(item.image||'images/barfi.png')}" alt="" />
      <div class="checkout-line-info"><strong>${escape(item.name)}</strong><span>${escape(item.weight)}</span>
      <div class="checkout-quantity"><button type="button" data-index="${index}" data-change="-1" aria-label="Decrease quantity">−</button><span>${Number(item.quantity)}</span><button type="button" data-index="${index}" data-change="1" aria-label="Increase quantity">+</button><button type="button" data-index="${index}" data-remove="true" class="checkout-remove">Remove</button></div></div>
      <strong>${format(Number((quote?.items.find(x=>x.productId===item.productId&&x.weight===item.weight)||item).unitPrice)*Number(item.quantity))}</strong></div>`).join('');
    summary.querySelectorAll('button[data-index]').forEach(b=>b.addEventListener('click',()=>{
      const i=getCart()[Number(b.dataset.index)];if(!i)return;
      if(b.dataset.remove) removeFromCart(i.productId,i.weight);
      else updateQuantity(i.productId,i.weight,Math.min(20,i.quantity+Number(b.dataset.change)));
      // The shared cart event refreshes the authoritative quote.
    }));
    document.getElementById('summarySubtotal').textContent=quote?format(quote.originalSubtotal):'—';
    document.getElementById('summaryShipping').textContent=quote?(quote.shipping?format(quote.shipping):'Free'):method==='cod'?format(shipping):'Free';
    document.getElementById('summaryAutoRow').hidden=!quote||!quote.automaticDiscount;
    document.getElementById('summaryCouponRow').hidden=!quote||!quote.couponDiscount;
    if(quote){
      document.getElementById('summaryAuto').textContent='−'+format(quote.automaticDiscount);
      document.getElementById('summaryCoupon').textContent='−'+format(quote.couponDiscount);
    }
    document.getElementById('summaryTotal').textContent=quote?format(quote.total):'—';
    document.getElementById('checkoutFinalAmount').textContent=quote?format(quote.total):'—';
    button.disabled=sending||!quote;
    button.textContent=sending?'Submitting your order…':quote?`Place Order · ${format(quote.total)}`:'Verify cart prices to continue';
    summary.querySelectorAll('button').forEach(b=>b.disabled=sending);
  }
  const couponRoot = document.getElementById('checkoutPromo');
  const {setPaymentExpanded}=initResponsiveCheckout(couponRoot);
  couponRoot.innerHTML = couponMarkup('checkout');
  couponController = connectCoupon(couponRoot.querySelector('.promo-entry'), quote=>{
    currentQuote=quote; currentQuoteKey=quote?quoteKey(method):null; renderSummary(quote);
  },()=>method);
  let refreshScheduled = false;
  function refreshCheckout(event){
    if(event?.detail?.origin===couponRoot.querySelector('.promo-entry'))return;
    if(sending||refreshScheduled) return;
    if(!getCart().length){location.href='shop.html';return;}
    refreshScheduled=true;
    Promise.resolve().then(()=>{refreshScheduled=false;couponController.refresh();});
  }
  document.addEventListener('ls:cart',refreshCheckout);
  document.addEventListener('ls:coupon',refreshCheckout);

  function choose(methodName) {
    if(sending)return;
    if(methodName!=='cod'&&!(methodName==='easypaisa'&&prepaidAvailable)){displayError('EasyPaisa is not available yet. Please choose Cash on Delivery.');return;}
    const changed=method!==methodName;
    method=methodName;form.elements.paymentMethod.value=method;displayError('');
    options.forEach(opt=>{const active=opt.dataset.method===method;opt.classList.toggle('active',active);opt.setAttribute('aria-pressed',String(active));});
    shippingOptions.forEach(opt=>opt.classList.toggle('active',opt.dataset.shippingType===(method==='cod'?'cod':'prepaid')));
    notice.textContent=method==='cod'?'Rs 200 delivery charge applies to Cash on Delivery. We will request confirmation on WhatsApp.':'Free delivery. Scan the EasyPaisa QR after placing your order, then send the payment screenshot to our WhatsApp. We will confirm your order after verifying payment.';
    if(changed)couponController.refresh();else renderSummary();
  }
  options.forEach(opt=>opt.addEventListener('click',()=>{
    choose(opt.dataset.method);
    setPaymentExpanded(false);
  }));
  // The "Shipping Method" cards used to have no click handler at all, so Cash on Delivery looked unselectable.
  shippingOptions.forEach(opt=>opt.addEventListener('click',()=>choose(opt.dataset.shippingType==='cod'?'cod':'easypaisa')));
  document.querySelectorAll('.billing-option').forEach(opt=>opt.addEventListener('click',()=>{
    const radio=opt.querySelector('input[name="billingAddress"]');if(radio)radio.checked=true;
    document.querySelectorAll('.billing-option').forEach(x=>x.classList.toggle('active',x===opt));
    document.getElementById('differentBillingAddress')?.classList.toggle('show',radio?.value==='different');
  }));
  const fields=['email','firstName','lastName','address','city','phone'];
  function validate() {
    let ok=true;
    fields.forEach(name=>{
      const el=form.elements[name],value=(el.value||'').trim(), messageEl=form.querySelector(`[data-error-for="${name}"]`);
      let message='';if(!value)message='This field is required.';
      else if(name==='email'&&!/^\S+@\S+\.\S+$/.test(value))message='Please enter a valid email address.';
      else if(name==='phone'&&!/^(?:\+?92|0)3\d{9}$/.test(value.replace(/[\s-]/g,'')))message='Use a valid Pakistani mobile number (03XXXXXXXXX).';
      else if(name==='address'&&value.length<6)message='Enter a complete delivery address.';
      if(messageEl)messageEl.textContent=message;
      el.classList.toggle('invalid',Boolean(message));if(message)ok=false;
    });
    if(form.querySelector('[name="billingAddress"]:checked')?.value==='different'){
      ['billingFirstName','billingLastName','billingAddressInput','billingCity'].forEach(name=>{
        const el=form.elements[name];const invalid=!el.value.trim();el.classList.toggle('invalid',invalid);if(invalid)ok=false;
      });
    }
    if(!ok) {displayError('Please correct the highlighted delivery details.');form.querySelector('.invalid')?.focus();}
    return ok;
  }
  fields.forEach(name=>form.elements[name]?.addEventListener('input',()=>{
    form.elements[name].classList.remove('invalid');const error=form.querySelector(`[data-error-for="${name}"]`);if(error)error.textContent='';
  }));
  async function submit(event){
    event.preventDefault();if(sending||!currentQuote||!validate())return;
    const basket = quoteKey(method);
    if (currentQuoteKey !== basket || currentQuote.paymentMethod!==method) {refreshCheckout();displayError('Your cart has changed. Please wait for prices to refresh.');return;}
    const quoted = currentQuote;
    if(sessionStorage.getItem(fingerprintKey)!==basket||!sessionStorage.getItem(idKey)){
      const bytes = new Uint8Array(16); crypto.getRandomValues(bytes);
      bytes[6]=(bytes[6]&15)|64; bytes[8]=(bytes[8]&63)|128;
      const hex=Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('');
      sessionStorage.setItem(idKey, [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-'));
      sessionStorage.setItem(fingerprintKey,basket);
    }
    sending=true;[...options,...shippingOptions].forEach(el=>el.disabled=true);renderSummary();couponRoot.querySelectorAll('input,button').forEach(el=>el.disabled=true);displayError('');
    const val=name=>(form.elements[name]?.value || '').trim();
    const customer={firstName:val('firstName'),lastName:val('lastName'),fullName:`${val('firstName')} ${val('lastName')}`,email:val('email'),phone:val('phone'),address:val('address'),city:val('city'),country:'Pakistan',postalCode:val('postalCode'),notes:val('notes')};
    const different=form.querySelector('input[name="billingAddress"]:checked')?.value==='different';
    const billingAddress=different?{sameAsShipping:false,firstName:val('billingFirstName'),lastName:val('billingLastName'),address:val('billingAddressInput'),city:val('billingCity'),postalCode:val('billingPostalCode')}:{sameAsShipping:true};
    const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),25000);
    try {
      const result=await fetch('/api/orders',{method:'POST',signal:controller.signal,headers:{'Content-Type':'application/json'},body:JSON.stringify({items:getCart().map(({productId,weight,quantity})=>({productId,weight,quantity})),customer,billingAddress,paymentMethod:method,expectedTotal:quoted.total,couponCode:quoted.couponCode,idempotencyKey:sessionStorage.getItem(idKey)})});
      const data=await result.json().catch(()=>({}));
      if(!result.ok||!data.trackingToken)throw new Error(data.error||'Could not create your order. No order has been confirmed.');
      sessionStorage.removeItem(idKey);sessionStorage.removeItem(fingerprintKey);
      // Keep only the private access token; never cache sensitive customer data in localStorage.
      sessionStorage.setItem(`ls_track_${data.orderNumber}`,data.trackingToken);
      clearCart();
      const hash=new URLSearchParams({order:data.orderNumber,token:data.trackingToken});
      window.location.assign(`order-success.html#${hash}`);
    } catch(e){
      displayError(e.name==='AbortError'?'The server took too long to respond. Please check your connection and try again.':(e.message||'Connection error. Please retry.'));
      sending=false;[...options,...shippingOptions].forEach(el=>el.disabled=(el.dataset.method||el.dataset.shippingType)!=='cod'&&!prepaidAvailable);couponRoot.querySelectorAll('input,button').forEach(el=>el.disabled=false);couponController.refresh();
    } finally {clearTimeout(timer);}
  }
  form.addEventListener('submit',submit);
  choose('cod');
  couponController.refresh();
  try {
    const response=await fetch('/api/payment-options');
    if(!response.ok)throw new Error();
    const config=await response.json();
    prepaidAvailable=config.easypaisa===true;
    for(const opt of [...options,...shippingOptions]) {
      if((opt.dataset.method||opt.dataset.shippingType)==='cod')continue;
      opt.classList.toggle('payment-unavailable',!prepaidAvailable);
      opt.disabled=!prepaidAvailable||sending;
      opt.setAttribute('aria-disabled',String(!prepaidAvailable));
    }
    document.getElementById('prepaidShippingLabel').textContent=prepaidAvailable?'Free delivery with EasyPaisa':'Online payment not available yet';
    document.getElementById('prepaidShippingPrice').textContent=prepaidAvailable?'Free':'Unavailable';
    document.getElementById('easypaisaLabel').textContent=prepaidAvailable?'Scan QR after placing your order · Free delivery':'Temporarily unavailable';
  }catch{prepaidAvailable=false;}
});
