const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const read = p => fs.readFileSync(p,'utf8');
test('all four posters are unique, present and addressable by the carousel',()=>{
  const hero=read('js/hero.js'), html=read('index.html');
  const assets=[...hero.matchAll(/image:'([^']+\.webp)'/g)].map(x=>x[1]);
  assert.equal(assets.length,4);assert.equal(new Set(assets).size,4);
  assert.equal(assets[0],'classic.webp');assert.equal(assets[1],'signature.webp');assert(!assets.includes('rasgulla.webp'));
  assert.match(hero,/title:'Ludhiana Special',accent:'Barfi'.*image:'classic.webp'/);
  assert.match(hero,/title:'Anday Ka',accent:'Halwa'.*image:'signature.webp'/);
  assert.doesNotMatch(html,/id="hero(?:Prev|Next|Pause)"/);
  assert.doesNotMatch(hero,/getElementById\('hero(?:Prev|Next|Pause)'\)/);
  for(const a of assets){
    const p='images/banners/campaign/'+a;
    assert(fs.existsSync(p));assert(fs.statSync(p).size>10000);
    assert.equal(fs.readFileSync(p).subarray(8,12).toString(),'WEBP');
  }
  assert.match(html,/images\/banners\/campaign\/classic\.webp/);
  assert.match(hero,/setInterval\(\(\)=>show\(requestedIndex\+1\),3000\)/);
});
test('product details have every static DOM target and no hidden info tabs',()=>{
  const js=read('js/product.js'), html=read('product.html');
  const dynamicReviewIds=new Set(['reviewForm','reviewFormMsg','reviewSubmitBtn','reviewName','reviewComment','starPicker']);
  for(const m of js.matchAll(/getElementById\("([^"]+)"\)/g)){
    if(!dynamicReviewIds.has(m[1]))assert.match(html,new RegExp('id="'+m[1]+'"'),m[1]);
  }
  assert.doesNotMatch(html,/tab-buttons|tab-panel|<details/);
  for(const id of ['productDescription','productIngredients','productStorage','tab-reviews','relatedProducts'])assert.match(html,new RegExp('id="'+id+'"'));
});
test('catalogue, product gallery and recommendations cannot letterbox photos',()=>{
  const css=read('css/storefront.css'), common=read('css/style.css');
  assert.match(css,/\.gallery-main img\{[^}]*object-fit:cover/);
  assert.match(css,/\.related-card img[^}]*object-fit:cover/);
  assert.match(common,/\.product-card \.thumb img\{[^}]*object-fit:cover/);
  assert.doesNotMatch(css,/object-fit:contain/);
});

test('banner fills the screen and mobile layout stacks the image before the copy and dots',()=>{
  const css=read('css/storefront.css'), common=read('css/style.css');
  assert.match(css,/width:100%;max-width:none;margin:0/);
  assert.match(css,/@media\(max-width:900px\)/);
  assert.match(css,/\.poster-media\{position:relative;inset:auto;order:0;width:100%/);
  assert.match(css,/\.poster-content\{position:relative;inset:auto;order:1;/);
  assert.match(css,/\.heritage-hero \.hero-controls\{position:relative;order:2;/);
  assert.match(css,/object-position:right center/);
  assert.match(common,/\.site-header \.logo, \.site-header\.scrolled \.logo \{ width: 104px; height: 76px;/);
});
