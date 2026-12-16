document.addEventListener('DOMContentLoaded', () => {
  const hero = document.querySelector('.heritage-hero');
  if (!hero) return;
  const slides = [
    {title:'Ludhiana Special',accent:'Barfi',description:'A taste of tradition, treasured in every bite.',image:'signature.webp',alt:'Golden Ludhiana Sweets tin filled with almond barfi',tone:'dark'},
    {title:'The classic',accent:'Barfi',description:'Timeless sweetness, made for sharing.',image:'classic.webp',alt:'Classic barfi squares in a branded golden tin',tone:'light'},
    {title:'Golden',accent:'Gulab Jamun',description:'Little moments made sweeter.',image:'jamun.webp',alt:'Golden syrup-coated gulab jamun in a Ludhiana Sweets tin',tone:'dark'},
    {title:'Delicate',accent:'Rasgulla',description:'Soft, sweet, simply irresistible.',image:'rasgulla.webp',alt:'Pale rasgullas with a gold Ludhiana Sweets tin',tone:'light'},
    {title:'Made for',accent:'Celebrations',description:'Share the sweetness of Ludhiana Sweets.',image:'collection.webp',alt:'Four golden tins of assorted Ludhiana Sweets products',tone:'dark'}
  ];
  const title = document.getElementById('heroTitle');
  let photo = document.getElementById('heroPhoto');
  let nextPhoto = document.getElementById('heroNextPhoto');
  const description = document.getElementById('heroDescription');
  const dots = document.getElementById('heroDots');
  const pause = document.getElementById('heroPause');
  const path = image => 'images/banners/campaign/' + image;
  const images = new Map();
  let index = 0, requestedIndex = 0, timer, revision = 0;
  let paused = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let focused = false, touchX = null;
  function preload(i) {
    if (images.has(i)) return images.get(i);
    const img = new Image();
    const promise = new Promise((resolve,reject) => {img.onload=()=>resolve(img);img.onerror=reject;});
    img.src = path(slides[i].image);
    images.set(i,promise);
    promise.catch(()=>images.delete(i));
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
    pause.textContent=paused?'Play':'Pause';
    pause.setAttribute('aria-label',paused?'Play banner rotation':'Pause banner rotation');
    if(!paused&&!focused&&!document.hidden)timer=setInterval(()=>show(requestedIndex+1),3000);
  }
  document.getElementById('heroPrev').onclick=()=>{show(requestedIndex-1);schedule();};
  document.getElementById('heroNext').onclick=()=>{show(requestedIndex+1);schedule();};
  pause.onclick=()=>{paused=!paused;if(!paused)focused=false;schedule();};
  // Keep auto-rotation working even when the mouse happens to rest over the poster.
  // Keyboard users can stop movement with the dedicated pause control.
  hero.addEventListener('focusin',e=>{focused=e.target.matches(':focus-visible');schedule();});
  hero.addEventListener('focusout',e=>{if(!hero.contains(e.relatedTarget)){focused=false;schedule();}});
  document.addEventListener('visibilitychange',schedule);
  hero.addEventListener('touchstart',e=>{touchX=e.changedTouches[0].clientX;},{passive:true});
  hero.addEventListener('touchend',e=>{if(touchX===null)return;const dx=e.changedTouches[0].clientX-touchX;if(Math.abs(dx)>50){show(requestedIndex+(dx<0?1:-1));schedule();}touchX=null;},{passive:true});
  photo.classList.add('active');renderCopy(slides[0]);
  // Load other optimized posters early enough for smooth rotation.
  slides.slice(1).forEach((_,i)=>preload(i+1).catch(()=>{}));schedule();
});
