/* Private receipt. Payment status and totals are always returned by the server. */
document.addEventListener('DOMContentLoaded',async()=>{
  const $=id=>document.getElementById(id);
  const params=new URLSearchParams(location.hash.replace(/^#/,''));
  const number=params.get('order'),token=params.get('token')||(number?sessionStorage.getItem('ls_track_'+number):null);
  const fmt=n=>'Rs '+Number(n||0).toLocaleString('en-PK');
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const statusLabel=s=>({pending_payment:'Payment pending',pending_whatsapp_confirmation:'Awaiting WhatsApp',pending:'Awaiting confirmation',confirmed:'Confirmed',processing:'Preparing order',out_for_delivery:'Shipped',delivered:'Delivered',cancelled:'Cancelled'}[s]||String(s||'').replace(/_/g,' '));
  const paymentLabel=m=>({cod:'Cash on Delivery',easypaisa:'EasyPaisa QR',card:'Card',jazzcash:'JazzCash'}[m]||m||'Not available');
  let latest=null,busy=false,submitting=false;
  const error=$('receiptError');
  $('summaryDisclosure').open=!window.matchMedia('(max-width: 760px)').matches;
  async function request(extra={}){
    const r=await fetch('/api/track-order',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({orderNumber:number,token,...extra})});
    const data=await r.json().catch(()=>({}));
    if(!r.ok)throw Error(data.error||'Unable to load your order. Please try again.');
    return data;
  }
  const block=(name,value)=>'<div><h3>'+esc(name)+'</h3><p>'+esc(value||'Not provided')+'</p></div>';
  const row=(label,value,cls='')=>'<div class="receipt-line '+cls+'"><span>'+esc(label)+'</span><span>'+esc(value)+'</span></div>';
  const address=(c,phone)=>[c.fullName||[c.firstName,c.lastName].filter(Boolean).join(' '),c.address,[c.city,c.postalCode].filter(Boolean).join(' '),c.country||'Pakistan',phone].filter(Boolean).join('\n');
  function productImage(path){
    if(typeof path!=='string')return '';
    if(/^images\/[a-zA-Z0-9_./%-]+$/.test(path)&&!path.includes('..'))return path;
    if(path.startsWith('https://wnhjfjpmnhnfrtjqbkcv.supabase.co/storage/v1/object/public/product-images/'))return path;
    return '';
  }
  function render(o){
    latest=o;
    const c=o.customer||{},billing=o.billing_address||{};
    const cancelled=o.status==='cancelled', paid=o.payment_status==='paid', online=o.payment_method==='easypaisa';
    const pending=online&&!paid&&o.status==='pending_payment';
    const whatsapp=o.status==='pending_whatsapp_confirmation';
    $('receiptNumber').textContent='Order '+o.order_number;
    $('successHeading').textContent=cancelled?'Order cancelled':c.fullName?'Thank you, '+c.fullName+'!':'Thank you for your order!';
    $('successSubtitle').textContent=cancelled?'This order has been cancelled.':pending?'Your order is saved. Pay and send your payment screenshot for verification.':whatsapp?'Your order has been received. Please confirm it on WhatsApp.':'Your order details and latest status are below.';
    const badge=$('receiptStatus');badge.hidden=false;badge.textContent=statusLabel(o.status);badge.dataset.state=cancelled?'cancelled':paid?'paid':'pending';
    $('receiptGrid').hidden=false;
    $('paymentTitle').textContent=cancelled?'Order cancelled':pending?'Payment pending':whatsapp?'Confirm your order':paid?(Number(o.total)===0?'No payment due':'Payment received'):'Payment on delivery';
    $('paymentMessage').textContent=cancelled?(paid&&online?'Your payment was recorded. Contact us about any refund.':'No payment is requested for this cancelled order.'):pending?'Pay using the merchant QR below, then send the payment screenshot to our WhatsApp. Your order remains pending until our team verifies the payment.':whatsapp?'Check your WhatsApp for our order confirmation message.':paid?(Number(o.total)===0?'Your discounts cover the entire order.':online?'Your EasyPaisa payment has been verified. Your order is confirmed.':'Your payment has been recorded by the store.'):'Please pay '+fmt(o.total)+' when your order arrives.';
    $('whatsappNote').hidden=!whatsapp;
    $('whatsappNote').textContent=whatsapp?'If you do not receive the confirmation message, contact us with your order number. Do not place a duplicate order.':'';
    $('qrPanel').hidden=!pending;
    if(pending){
      $('qrAmount').textContent=fmt(o.total);
      // Only the order number and amount are shared; never include the private receipt token or address.
      $('paymentProofWhatsApp').href='https://wa.me/923296365372?text='+encodeURIComponent('Hello Ludhiana Sweets! I have made an EasyPaisa payment for order '+o.order_number+' (amount '+fmt(o.total)+'). Please find my payment screenshot attached and verify my order.');
      const input=$('paymentReference');
      if(!input.dataset.edited&&!submitting)input.value=o.payment_reference||'';
      if(!submitting)$('referenceFeedback').textContent=o.payment_reference?'Reference '+o.payment_reference+' saved. Please also send your payment screenshot on WhatsApp. Your payment is awaiting verification.':'';
    }
    const shipping=o.shipping?fmt(o.shipping):'Free delivery';
    $('receiptDetails').innerHTML=block('Contact information',c.email||o.customer_name)+block('Shipping address',address(c,c.phone))+block('Shipping method',shipping)+block('Billing address',billing.sameAsShipping===false?address(billing):address(c,c.phone))+block('Payment method',paymentLabel(o.payment_method))+
      block('Payment status',cancelled&&!paid?'Not collected':paid?'Paid':'Pending')+(o.courier||o.tracking_number?block('Shipment tracking',[o.courier,o.tracking_number].filter(Boolean).join('\n')):'');
    const items=o.items||[];
    const original=items.reduce((sum,i)=>sum+Number(i.originalUnitPrice??i.unitPrice)*Number(i.quantity),0);
    const savings=Math.max(0,original-Number(o.subtotal));
    $('receiptSummaryTotal').textContent=fmt(o.total);
    $('orderInfoBox').innerHTML=items.map(i=>'<div class="receipt-item"><div class="receipt-item-copy">'+(productImage(i.image)?'<img src="'+esc(productImage(i.image))+'" alt="" loading="lazy" />':'')+'<div><strong>'+esc(i.name)+'</strong><small>'+esc(i.weight)+' · Qty '+esc(i.quantity)+' × '+fmt(i.unitPrice)+'</small></div></div><strong>'+fmt(Number(i.unitPrice)*Number(i.quantity))+'</strong></div>').join('')+
      '<div class="receipt-totals">'+row('Subtotal',fmt(savings?original:o.subtotal))+(savings?row('Product savings','−'+fmt(savings)):'')+(o.coupon_discount?row('Coupon '+(o.coupon_code||''),'−'+fmt(o.coupon_discount)):'')+row('Shipping',o.shipping?fmt(o.shipping):'Free')+row('Total',fmt(o.total),'total')+
      row(cancelled?'Amount due':online?'Amount to pay':'Due on delivery',fmt(paid||cancelled?0:o.total))+'</div>';
    $('downloadInvoiceBtn').disabled=false;
  }
  async function update(){
    if(busy||submitting)return;
    busy=true;$('refreshOrder').disabled=true;$('referenceSubmit').disabled=true;
    try{render(await request());error.hidden=true;}
    catch(e){error.textContent=e.message;error.hidden=false;if(!latest)$('successSubtitle').textContent='We could not load your receipt. Please reopen your private order link.';}
    finally{busy=false;$('refreshOrder').disabled=false;$('referenceSubmit').disabled=false;}
  }
  $('paymentReference').addEventListener('input',e=>e.target.dataset.edited='true');
  $('referenceForm').addEventListener('submit',async e=>{
    e.preventDefault();if(busy||submitting)return;
    const reference=$('paymentReference').value.trim();
    if(!/^[A-Za-z0-9][A-Za-z0-9_/-]{2,79}$/.test(reference)){$('referenceFeedback').textContent='Enter a valid transaction reference.';return;}
    submitting=true;$('referenceSubmit').disabled=true;$('paymentReference').disabled=true;
    try{await request({action:'submit_payment_reference',reference});delete $('paymentReference').dataset.edited;$('referenceFeedback').textContent='Reference saved. Please send your payment screenshot on WhatsApp. Payment is still pending verification.';}
    catch(err){$('referenceFeedback').textContent=err.message;return;}
    finally{submitting=false;$('referenceSubmit').disabled=false;$('paymentReference').disabled=false;}
    await update();
  });
  $('refreshOrder').addEventListener('click',update);
  $('downloadInvoiceBtn').addEventListener('click',()=>{
    if(!latest)return;
    const o=latest;if(!window.jspdf?.jsPDF){window.print();return;}
    const doc=new window.jspdf.jsPDF();let y=18;
    function line(s,size=10){doc.setFontSize(size);for(const part of doc.splitTextToSize(String(s),180)){if(y>277){doc.addPage();y=18;}doc.text(part,14,y);y+=size===18?10:6;}}
    line('Ludhiana Sweets - Order Receipt',18);line('Order: '+o.order_number);line('Status: '+statusLabel(o.status));line('Payment: '+paymentLabel(o.payment_method)+' / '+o.payment_status);
    line('Shipping address: '+address(o.customer||{},o.customer?.phone));
    if(o.billing_address?.sameAsShipping===false)line('Billing address: '+address(o.billing_address));
    y+=5;for(const i of o.items||[])line(i.name+' ('+i.weight+') x '+i.quantity+' - '+fmt(i.unitPrice*i.quantity));
    line('Subtotal: '+fmt(o.subtotal));if(o.coupon_discount)line('Coupon discount: '+fmt(o.coupon_discount));line('Shipping: '+(o.shipping?fmt(o.shipping):'Free'));line('Total: '+fmt(o.total),13);
    if(o.payment_reference)line('Transaction reference: '+o.payment_reference);
    if(o.tracking_number)line('Tracking: '+(o.courier||'')+' '+o.tracking_number);
    line('Order receipt only; not proof of bank payment.');doc.save(o.order_number+'-receipt.pdf');
  });
  if(!number||!token){$('successHeading').textContent='Find your order';$('successSubtitle').textContent='Open the private order link provided at checkout or in your order email.';return;}
  await update();
  let attempts=0;
  const timer=setInterval(()=>{if(document.hidden)return;if(++attempts>=30||['delivered','cancelled'].includes(latest?.status)){clearInterval(timer);return;}update();},10000);
});
