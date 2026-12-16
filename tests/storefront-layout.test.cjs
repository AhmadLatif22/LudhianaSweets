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
  for(const a of assets)for(const folder of ['campaign','mobile']){
    const p='images/banners/'+folder+'/'+a;
    assert(fs.existsSync(p));assert(fs.statSync(p).size>10000);
    assert.equal(fs.readFileSync(p).subarray(8,12).toString(),'WEBP');
  }
  assert.match(html,/images\/banners\/campaign\/classic\.webp/);
  assert.match(html,/<source media="\(max-width: 640px\)" srcset="images\/banners\/mobile\/classic\.webp"/);
  assert.match(hero,/mobileMedia = window.matchMedia\('\(max-width: 640px\)'\)/);
  assert.match(hero,/querySelector\('source'\)\.srcset=mobilePath\(slide.image\)/);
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

test('banner fills the screen and mobile layout overlays real copy and dots on continuous portrait art',()=>{
  const css=read('css/storefront.css'), common=read('css/style.css');
  assert.match(css,/width:100%;max-width:none;margin:0/);
  const mobile=css.split('@media(max-width:640px){')[1].split('@media(max-width:360px)')[0];
  assert.match(mobile,/aspect-ratio:4\/5/);
  assert.match(mobile,/\.poster-media\{position:absolute;inset:0;width:100%;height:100%/);
  assert.match(mobile,/\.poster-content\{position:absolute;inset:auto 0 /);
  assert.match(mobile,/\.heritage-hero \.hero-controls\{position:absolute;bottom:/);
  assert.match(mobile,/\.poster-brand\{display:none\}/);
  assert.doesNotMatch(mobile,/order:\d|position:relative;inset:auto/);
  assert.match(css,/object-position:right center/);
  assert.match(common,/\.site-header \.logo, \.site-header\.scrolled \.logo \{ width: 104px; height: 76px;/);
});

test('responsive carousel keeps photos, text, dots and swipe synchronized',async()=>{
  const vm=require('node:vm');
  const makeEl=()=>({
    attrs:{},children:[],classes:new Set(),events:{},dataset:{},textContent:'',
    appendChild(el){this.children.push(el);return el;},
    addEventListener(type,cb){this.events[type]=cb;},
    setAttribute(name,value){this.attrs[name]=String(value);},
    removeAttribute(name){delete this.attrs[name];},
    classList:null,
    getAttribute(name){return this.attrs[name]??null;},
  });
  const hero=makeEl(),title=makeEl(),description=makeEl(),dots=makeEl();
  // Inner HTML's only dynamic nodes are two images, the heading and its dots.
  const photos=[makeEl(),makeEl()].map(photo=>{
    const source={srcset:''};
    photo.parentElement={querySelector:()=>source};
    photo.classList={add:x=>photo.classes.add(x),remove:x=>photo.classes.delete(x)};
    return photo;
  });
  const byId={heroPhoto:photos[0],heroNextPhoto:photos[1],heroTitle:title,heroDescription:description,heroDots:dots};
  const mobile={matches:true,addEventListener(type,cb){this.change=cb;}};
  const motion={matches:false,addEventListener(){}};
  const preloads=[];
  let timer;
  const context={
    window:{matchMedia:q=>q.includes('max-width')?mobile:motion},
    document:{hidden:false,querySelector:()=>hero,getElementById:id=>byId[id],
      createElement:makeEl,addEventListener(type,cb){if(type==='DOMContentLoaded')cb();}},
    Image:class {set src(src){preloads.push(src);queueMicrotask(()=>this.onload());}},
    setInterval:fn=>{timer=fn;return 1;},clearInterval:()=>{},Map,
  };
  vm.runInNewContext(read('js/hero.js'),context);
  const settle=()=>new Promise(r=>setImmediate(r));
  await settle();
  assert.equal(dots.children.length,4);
  assert(preloads.every(p=>p.includes('/mobile/')));
  const verify=(i,file)=>{
    const active=photos.find(p=>p.classes.has('active'));
    assert(active);
    assert.equal(active.src,'images/banners/campaign/'+file);
    assert.equal(active.parentElement.querySelector('source').srcset,'images/banners/mobile/'+file);
    assert.equal(dots.children[i].getAttribute('aria-current'),'true');
    assert.equal(dots.children.filter(d=>d.getAttribute('aria-current')==='true').length,1);
  };
  dots.children[1].onclick();await settle(); verify(1,'signature.webp');
  timer();await settle();verify(2,'jamun-royal.webp');
  hero.events.touchstart({changedTouches:[{clientX:180,clientY:100}]});
  hero.events.touchend({changedTouches:[{clientX:60,clientY:104}]});
  await settle();verify(3,'collection-royal.webp');
  mobile.matches=false;mobile.change();await settle();
  assert(preloads.some(p=>p.includes('/campaign/')));
  dots.children[0].onclick();await settle();verify(0,'classic.webp');
  assert.equal(hero.dataset.tone,'light');
});
