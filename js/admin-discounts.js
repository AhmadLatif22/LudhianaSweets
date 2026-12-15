A.start({page:'settings',title:'Discounts & coupons'},async main=>{
 const request=async(body)=>{const {data:{session}}=await supabaseClient.auth.getSession();const r=await fetch('/api/discounts',{method:body?'POST':'GET',headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});const d=await r.json();if(!r.ok)throw Error(d.error);return d;};
 main.innerHTML='<div class="page-head"><div><h1>Discounts & coupons</h1><p>Manage promotions in PKR or percentage.</p></div></div><div id="promoStatus" role="status"></div><div id="promoForms"></div>';
 const status=main.querySelector('#promoStatus'), wrap=main.querySelector('#promoForms');
 function add(title,scope,id,code,kind,value,active){
 const form=document.createElement('form');form.className='card card-b';form.style.marginBottom='16px';
 form.innerHTML='<h2></h2><div class="field"><label>Coupon code<input class="input" name="code" maxlength="40"></label></div><div class="field"><label>Discount type<select class="select" name="kind"><option value="percent">Percentage (%)</option><option value="fixed">Fixed amount (PKR)</option></select></label></div><div class="field"><label>Value<input class="input" type="number" name="value" min="0" max="5000000" required></label></div><label><input type="checkbox" name="active"> Active</label> <button class="btn primary" type="submit">Save</button>';
 form.querySelector('h2').textContent=title;const f=form.elements;f.code.value=code||'';f.code.readOnly=!!code;f.code.closest('.field').hidden=scope!=='coupon';f.code.required=scope==='coupon';f.kind.value=kind||'percent';f.value.value=value||0;f.active.checked=!!active;
 form.onsubmit=async e=>{e.preventDefault();const b=form.querySelector('button');b.disabled=true;try{await request({scope,id,code:f.code.value.trim().toUpperCase(),kind:f.kind.value,value:Number(f.value.value),active:f.active.checked});await load();status.textContent='Saved successfully.';}catch(e){status.textContent=e.message;}finally{b.disabled=false;}};
 wrap.append(form);
 }
 async function load(){const d=await request();wrap.replaceChildren();add('Storewide discount','global',null,null,d.global.kind,d.global.value,d.global.active);for(const p of d.products)add(p.name,'product',p.id,null,p.discount_kind,p.discount_value,p.discount_active);for(const c of d.coupons)add('Coupon: '+c.code,'coupon',null,c.code,c.kind,c.value,c.active);add('Create coupon','coupon',null,'','percent',10,true);}
 try{await load()}catch(e){status.textContent=e.message;}
});