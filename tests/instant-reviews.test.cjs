const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'), vm=require('node:vm');
const read=p=>fs.readFileSync(p,'utf8');
function context(overrides={}){
  const ctx=vm.createContext({console, URL, document:{addEventListener(){},baseURI:'https://example.test/'},...overrides});
  vm.runInContext(read('js/reviews.js'),ctx);
  return ctx;
}
test('homepage review query paginates all published reviews across all products in stable order',async()=>{
  const rows=Array.from({length:503},(_,i)=>({id:String(i),product_id:i%3?'halwa':'barfi'}));
  const queries=[];
  const ctx=context({isDatabaseConnected:()=>true,supabaseClient:{from(table){
    assert.equal(table,'reviews'); const q={filters:[],orders:[]};queries.push(q);
    const b={select(){return b},eq(...args){q.filters.push(args);return b},order(...args){q.orders.push(args);return b},range(a,z){q.range=[a,z];return Promise.resolve({data:rows.slice(a,z+1)})}};return b;
  }}});
  const result=await ctx.loadReviewRows();
  assert.equal(result.length,503);assert.equal(new Set(result.map(r=>r.product_id)).size,2);
  assert.equal(queries.length,3);
  for(const q of queries){
    assert.deepEqual(q.filters,[['approved',true]]);
    assert.deepEqual(q.orders.map(x=>[x[0],x[1].ascending]),[['created_at',false],['id',false]]);
  }
  await ctx.loadReviewsForProduct('barfi');
  assert.deepEqual(queries[3].filters,[['approved',true],['product_id','barfi']]);
});
test('customer inserts directly as published and receives the saved review; invalid data never writes',async()=>{
  let value,writes=0;
  const row={id:'1',product_id:'barfi',name:'Ali',rating:5,comment:'Very delicious'};
  const ctx=context({isDatabaseConnected:()=>true,supabaseClient:{from(){
    return {insert(v){value=v;writes++;return {select(){return {single:async()=>({data:row,error:null})}}}}};
  }}});
  const result=await ctx.submitReview({productId:'barfi',name:' Ali ',rating:5,comment:'Very delicious'});
  assert.equal(result.ok,true);assert.equal(result.review,row);
  assert.equal(value.approved,true);assert.equal(value.source,'customer');
  assert.equal(value.name,'Ali');
  const bad=await ctx.submitReview({productId:'barfi',name:'A',rating:7,comment:'short'});
  assert.equal(bad.ok,false);assert.equal(writes,1);
});
test('three reviews cycle in order forever, with single-review and empty-list handling',()=>{
  const ctx=context();vm.runInContext(read('js/home.js'),ctx);
  let index=0;const sequence=[];
  for(let i=0;i<9;i++){sequence.push(index);index=ctx.nextTestimonialIndex(index,3);}
  assert.deepEqual(sequence,[0,1,2,0,1,2,0,1,2]);
  assert.equal(ctx.nextTestimonialIndex(0,3,-1),2);
  assert.equal(ctx.nextTestimonialIndex(0,1),0);
  assert.equal(ctx.nextTestimonialIndex(0,0),0);
  assert.match(read('index.html'),/reviews\.js.*\n.*home\.js/);
  assert.match(read('js/home.js'),/loadReviewRows\(\)/);
});
test('review comments are escaped and only safe photo URLs are rendered',()=>{
  const ctx=context();
  assert.equal(vm.runInContext('reviewEscape',ctx)('<img onerror="x">'),'&lt;img onerror=&quot;x&quot;&gt;');
  assert.equal(ctx.reviewPhotoURL('javascript:alert(1)'),'');
  assert.equal(ctx.reviewPhotoURL('https://example.test/photo.jpg'),'https://example.test/photo.jpg');
  assert.equal(ctx.starsMarkup(12),'★★★★★');
  assert.equal(ctx.starsMarkup(-4),'☆☆☆☆☆');
});
test('migration implements public inserts, admin-only deletes and transactional rating sync',()=>{
  const sql=read('sql/instant-reviews.sql');
  assert.match(sql,/begin;[\s\S]*commit;/);
  assert.match(sql,/alter column approved set default true/);
  assert.match(sql,/update public\.reviews set approved = true/);
  assert.match(sql,/for insert to anon, authenticated[\s\S]*approved is true[\s\S]*source = 'customer'/);
  assert.match(sql,/for delete to authenticated\s+using \(\(select public\.is_store_admin\(\)\)\)/);
  assert.doesNotMatch(sql,/for update to|grant update|for delete to anon/);
  assert.match(sql,/security definer\s+set search_path = ''/);
  assert.match(sql,/for update;[\s\S]*update public\.products set review_count = v_count, rating = v_avg/);
  assert.match(sql,/after insert or update or delete on public\.reviews/);
  const admin=read('js/admin-reviews.js');
  assert.match(admin,/\.delete\(\)\.in\("id",batch\)\.select\("id"\)/);
  assert.doesNotMatch(admin,/Approve|Unpublish|Add review|setApproved|\.update\(/);
  assert.doesNotMatch(read('js/admin-dashboard.js'),/waiting for approval/);
});
test('homepage shows actual review and product names and loops; live insert/delete refresh the list',async()=>{
  let rows=[{id:'3',product_id:'barfi',name:'Ali',rating:5,comment:'Wonderful barfi'},{id:'2',product_id:'halwa',name:'Sara',rating:4,comment:'Good halwa'},{id:'1',product_id:'barfi',name:'Bilal',rating:5,comment:'Tasty sweets'}];
  const products=[{id:'barfi',slug:'special-barfi',name:'Special Barfi'},{id:'halwa',slug:'halwa',name:'Anday Ka Halwa'}];
  const elements={};
  for(const id of ['testimonialWrap','testimonialCard','testimonialNavigation']) {
    elements[id]={innerHTML:'',hidden:false,contains:()=>false,replaceChildren(){this.innerHTML='';},querySelectorAll(){return[];},querySelector(){return null;},addEventListener(){}};
  }
  const timers=new Map();
  let receive;
  const client={from(table){return { select(){return table==='products'?Promise.resolve({data:products}):this},eq(){return this},order(){return this},range(){return Promise.resolve({data:rows})}}},channel(){return {on(_type,_filter,cb){receive=cb;return this},subscribe(){return this}}}};
  const ctx=context({isDatabaseConnected:()=>true,supabaseClient:client,document:{addEventListener(){},getElementById:id=>elements[id],hidden:false},setInterval:(cb,ms)=>timers.set(ms,cb)});
  vm.runInContext(read('js/home.js'),ctx);
  await ctx.initTestimonials();
  const card=elements.testimonialCard;
  assert.match(card.innerHTML,/Ali/); assert.match(card.innerHTML,/Special Barfi/);
  timers.get(5000)();assert.match(card.innerHTML,/Sara/);assert.match(card.innerHTML,/Anday Ka Halwa/);
  timers.get(5000)();assert.match(card.innerHTML,/Bilal/);
  timers.get(5000)();assert.match(card.innerHTML,/Ali/);
  rows=[{id:'4',product_id:'halwa',name:'New customer',rating:5,comment:'Really wonderful'},...rows.filter(r=>r.id!=='3')];
  await receive();assert.match(card.innerHTML,/New customer/);
  assert.doesNotMatch(card.innerHTML,/Ali/);
  rows=[];await receive();assert.match(card.innerHTML,/No customer reviews yet/);
  assert.equal(elements.testimonialNavigation.hidden,true);
});
