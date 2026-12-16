document.addEventListener('DOMContentLoaded', () => {
  const hero = document.querySelector('.heritage-hero');
  if (!hero) return;
  const slides = [
    {title:'Ludhiana Special',accent:'Barfi',description:'A taste of tradition, treasured in every bite.',image:'classic.webp',alt:'Ludhiana Special Barfi in its branded golden tin',tone:'light'},
    {title:'Anday Ka',accent:'Halwa',description:'A traditional favourite, made for sharing.',image:'signature.webp',alt:'Anday Ka Halwa in a branded golden Ludhiana Sweets tin',tone:'dark'},
    {title:'Golden',accent:'Gulab Jamun',description:'Little moments made sweeter.',image:'jamun-royal.webp',alt:'Golden syrup-coated gulab jamun in an ornate royal brass serving bowl',tone:'dark'},
    {title:'Made for',accent:'Celebrations',description:'Share the sweetness of Ludhiana Sweets.',image:'collection-royal.webp',alt:'Assorted Ludhiana sweets on engraved golden royal serving platters',tone:'dark'}
  ];
  const title = document.getElementById('heroTitle');
  let photo = document.getElementById('heroPhoto');
  let nextPhoto = document.getElementById('heroNextPhoto');
  const description = document.getElementById('heroDescription');
  const dots = document.getElementById('heroDots');
  const path = image => 'images/banners/campaign/' + image;
  const mobilePath = image => 'images/banners/mobile/' + image;
  const mobileMedia = window.matchMedia('(max-width: 640px)');
  const currentPath = image => mobileMedia.matches ? mobilePath(image) : path(image);
  const images = new Map();
  let index = 0, requestedIndex = 0, timer, revision = 0;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let focused = false, touchStart = null;
  function preload(i) {
    const src = currentPath(slides[i].image);
    if (images.has(src)) return images.get(src);
    const img = new Image();
    const promise = new Promise((resolve,reject) => {img.onload=()=>resolve(img);img.onerror=reject;});
    img.src = src;
    images.set(src,promise);
    promise.catch(()=>images.delete(src));
    return promise;
  }
  slides.forEach((slide,i)=>{
    const dot=document.createElement('button');dot.type='button';
    dot.setAttribute('aria-label','Show '+slide.title+' '+slide.accent);
    dot.onclick=()=>{show(i);schedule();};dots.appendChild(dot);
  });
  function renderCopy(slide){
    hero.dataset.tone=slide.tone;
    title.textContent=slide.title;title.appendChild(document.createElement('br'));
    const accent=document.createElement('span');accent.textContent=slide.accent;title.appendChild(accent);
    description.textContent=slide.description;
    Array.from(dots.children).forEach((dot,j)=>dot.setAttribute('aria-current',String(j===index)));
  }
  async function show(i) {
    requestedIndex=(i+slides.length)%slides.length;
    const target=requestedIndex, request=++revision;
    if(target===index)return;
    try {await preload(target);} catch {return;}
    if(request!==revision)return;
    const slide=slides[target];
    // The browser chooses the appropriate source on resize/orientation changes.
    nextPhoto.parentElement.querySelector('source').srcset=mobilePath(slide.image);
    nextPhoto.src=path(slide.image);nextPhoto.alt=slide.alt;
    nextPhoto.removeAttribute('aria-hidden');
    photo.setAttribute('aria-hidden','true');photo.alt='';
    nextPhoto.classList.add('active');photo.classList.remove('active');
    [photo,nextPhoto]=[nextPhoto,photo];
    index=target;renderCopy(slide);
    preload((index+1)%slides.length).catch(()=>{});
  }
  function schedule(){
    clearInterval(timer);
    if(!reducedMotion.matches&&!focused&&!document.hidden)timer=setInterval(()=>show(requestedIndex+1),3000);
  }
  // Auto-rotation pauses during keyboard interaction and honours reduced motion.
  // Swipe navigation and the dots remain available without extra controls.
  if (reducedMotion.addEventListener) reducedMotion.addEventListener('change',schedule);
  else if (reducedMotion.addListener) reducedMotion.addListener(schedule);
  hero.addEventListener('focusin',e=>{focused=e.target.matches(':focus-visible');schedule();});
  hero.addEventListener('focusout',e=>{if(!hero.contains(e.relatedTarget)){focused=false;schedule();}});
  document.addEventListener('visibilitychange',schedule);
  hero.addEventListener('touchstart',e=>{const t=e.changedTouches[0];touchStart={x:t.clientX,y:t.clientY};},{passive:true});
  hero.addEventListener('touchend',e=>{if(!touchStart)return;const t=e.changedTouches[0],dx=t.clientX-touchStart.x,dy=t.clientY-touchStart.y;if(Math.abs(dx)>50&&Math.abs(dx)>Math.abs(dy)*1.4){show(requestedIndex+(dx<0?1:-1));schedule();}touchStart=null;},{passive:true});
  hero.addEventListener('touchcancel',()=>{touchStart=null;},{passive:true});
  photo.classList.add('active');renderCopy(slides[0]);
  // Load other optimized posters early enough for smooth rotation.
  function preloadPosters(){slides.forEach((_,i)=>{if(i!==index)preload(i).catch(()=>{});});}
  if(mobileMedia.addEventListener)mobileMedia.addEventListener('change',preloadPosters);
  else if(mobileMedia.addListener)mobileMedia.addListener(preloadPosters);
  preloadPosters();schedule();
});
