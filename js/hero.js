document.addEventListener('DOMContentLoaded', () => {
  const hero = document.querySelector('.heritage-hero');
  if (!hero) return;
  const slides = [
    {title:'The signature',accent:'almond barfi.',description:'A beloved tradition, presented in our signature golden tin.',image:'almond-barfi.webp',caption:'Ludhiana Special Barfi',tone:'cream'},
    {title:'A taste of',accent:'tradition.',description:'Discover the timeless charm of our classic barfi, made for sharing.',image:'classic-barfi.webp',caption:'Classic Barfi',tone:'brown'},
    {title:'Little moments.',accent:'Sweet memories.',description:'Make the everyday a little sweeter with golden gulab jamun.',image:'gulab-jamun.webp',caption:'Gulab Jamun',tone:'gold'},
    {title:'Soft, delicate.',accent:'Simply delightful.',description:'Enjoy the familiar sweetness of rasgullas in our signature golden tin.',image:'rasgulla.webp',caption:'Rasgulla',tone:'cream'},
    {title:'For every',accent:'sweet occasion.',description:'Bring people together with a selection from Ludhiana Sweets.',image:'celebration.webp',caption:'Share the sweetness',tone:'brown'}
  ];
  const title = document.getElementById('heroTitle');
  const photo = document.getElementById('heroPhoto');
  const dots = document.getElementById('heroDots');
  const pause = document.getElementById('heroPause');
  let index = 0, timer, paused = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let hovered = false, focused = false, touchX = null;
  slides.forEach((slide, i) => {
    const img = new Image(); img.src = 'images/banners/' + slide.image;
    const dot = document.createElement('button'); dot.type = 'button';
    dot.setAttribute('aria-label', 'Show ' + slide.caption);
    dot.onclick = () => { show(i); schedule(); }; dots.appendChild(dot);
  });
  function show(i) {
    index = (i + slides.length) % slides.length;
    const slide = slides[index];
    hero.dataset.tone = slide.tone;
    title.textContent = slide.title;
    title.appendChild(document.createElement('br'));
    const accent = document.createElement('em'); accent.textContent = slide.accent; title.appendChild(accent);
    document.getElementById('heroDescription').textContent = slide.description;
    document.getElementById('heroCaption').textContent = slide.caption;
    photo.src = 'images/banners/' + slide.image;
    photo.alt = slide.caption + ' in a branded Ludhiana Sweets golden tin';
    Array.from(dots.children).forEach((dot, j) => dot.setAttribute('aria-current', String(index === j)));
  }
  function schedule() {
    clearInterval(timer);
    pause.textContent = paused ? 'Play' : 'Pause';
    pause.setAttribute('aria-label', paused ? 'Play banner rotation' : 'Pause banner rotation');
    if (!paused && !hovered && !focused && !document.hidden) timer = setInterval(() => show(index + 1), 3000);
  }
  document.getElementById('heroPrev').onclick = () => { show(index - 1); schedule(); };
  document.getElementById('heroNext').onclick = () => { show(index + 1); schedule(); };
  pause.onclick = () => { paused = !paused; schedule(); };
  hero.addEventListener('mouseenter', () => { hovered = true; schedule(); });
  hero.addEventListener('mouseleave', () => { hovered = false; schedule(); });
  hero.addEventListener('focusin', () => { focused = true; schedule(); });
  hero.addEventListener('focusout', e => { if (!hero.contains(e.relatedTarget)) { focused = false; schedule(); } });
  document.addEventListener('visibilitychange', schedule);
  hero.addEventListener('touchstart', e => { touchX = e.changedTouches[0].clientX; }, {passive:true});
  hero.addEventListener('touchend', e => { if (touchX === null) return; const dx = e.changedTouches[0].clientX - touchX; if (Math.abs(dx) > 55) { show(index + (dx < 0 ? 1 : -1)); schedule(); } touchX = null; }, {passive:true});
  show(0); schedule();
});
