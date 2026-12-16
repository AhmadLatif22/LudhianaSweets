A.start({page:'discounts',title:'Discounts & coupons'},async main=>{
  const request = body => A.api('/api/discounts', body ? {method:'POST',body:JSON.stringify(body)} : {});
  main.innerHTML = '<div class="page-head"><div><h1>Discounts &amp; coupons</h1><p>Set automatic offers and manage customer coupon codes.</p></div></div><p id="promoStatus" role="status" aria-live="polite"></p><div id="promoForms"></div>';
  const status=main.querySelector('#promoStatus'), wrap=main.querySelector('#promoForms');
  function section(title,description) {
    const section=document.createElement('section');section.className='promotion-section';
    const h=document.createElement('h2');h.textContent=title;section.append(h);
    const p=document.createElement('p');p.className='promotion-description';p.textContent=description;section.append(p);
    const grid=document.createElement('div');grid.className='promotion-grid';section.append(grid);wrap.append(section);return grid;
  }
  function add(grid,title,scope,id,code,kind,value,active){
    const form=document.createElement('form');form.className='card promotion-card';
    form.innerHTML='<h3></h3><div class="field" data-code-field><label>Coupon code<input class="input" name="code" maxlength="40" pattern="[A-Za-z0-9_-]{1,40}" autocomplete="off" placeholder="WELCOME10"></label></div><div class="promotion-fields"><div class="field"><label>Discount type<select class="input" name="kind"><option value="percent">Percentage (%)</option><option value="fixed">Fixed amount (PKR)</option></select></label></div><div class="field"><label>Value<input class="input" type="number" name="value" step="1" required></label></div></div><div class="promotion-actions"><label><input type="checkbox" name="active"> Active</label><button class="btn primary" type="submit">Save</button></div>';
    form.querySelector('h3').textContent=title;
    const f=form.elements;
    f.code.value=code||'';f.code.readOnly=!!code;f.code.required=scope==='coupon';
    form.querySelector('[data-code-field]').hidden=scope!=='coupon';
    if(scope!=='coupon')f.code.disabled=true;
    f.kind.value=kind||'percent';f.value.value=value||0;f.active.checked=!!active;
    function limits(){f.value.min=scope==='coupon'?1:0;f.value.max=f.kind.value==='percent'?100:5000000;}
    f.kind.addEventListener('change',limits);limits();
    form.onsubmit=async e=>{
      e.preventDefault();const button=form.querySelector('button');button.disabled=true;status.textContent='Saving…';
      try{
        await request({scope,id,code:f.code.value.trim().toUpperCase(),kind:f.kind.value,value:Number(f.value.value),active:f.active.checked});
        if(scope==='coupon'&&!code)await load();
        status.textContent='Promotion saved.';A.toast('Promotion saved');
      }catch(e){status.textContent=e.message;}
      finally{button.disabled=false;}
    };
    grid.append(form);
  }
  async function load(){
    const d=await request();wrap.replaceChildren();
    const global=section('Storewide discount','Applies to every eligible product variant. The larger of product and storewide discounts is used.');
    add(global,'All products','global',null,null,d.global.kind,d.global.value,d.global.active);
    const products=section('Individual product discounts','A fixed amount is deducted per unit, or choose a percentage.');
    if(!d.products.length)products.textContent='No products found. Add products from the catalogue.';
    for(const p of d.products)add(products,p.name,'product',p.id,null,p.discount_kind,p.discount_value,p.discount_active);
    const coupons=section('Coupon codes','Applied to the discounted merchandise subtotal, excluding shipping. Uncheck Active and save to discontinue a code.');
    add(coupons,'Create coupon','coupon',null,'','percent',10,true);
    for(const c of d.coupons)add(coupons,c.code,'coupon',null,c.code,c.kind,c.value,c.active);
  }
  try{await load()}catch(e){A.errorPanel(wrap,e,()=>location.reload());}
});
