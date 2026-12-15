document.addEventListener("DOMContentLoaded", () => {
 const hero = document.querySelector(".hero"), heading = hero.querySelector("h1"), copy = hero.querySelector("p"), badge = hero.querySelector(".hero-badge"), img = hero.querySelector(".hero-image img"), chip = hero.querySelector(".hero-chip"), dots = document.getElementById("heroDots");
 const slides = [
 ["Est. Tradition, Sargodha","Authentic Ludhiana Special Barfi","Crafted with Tradition","Handcrafted using khoya and premium ingredients.","images/barfi.png"],
 ["Made with care","A Taste of Tradition","From Our Kitchen","Discover the sweets that bring generations together.","images/karahi.png"],
 ["Celebrate together","Make Every Occasion Sweeter","Share the Joy","Explore our handcrafted sweets for your next celebration.","images/barfi.png"],
 ["Rooted in heritage","Slowly Crafted","Rich in Tradition","Discover the care behind every batch.","images/karahi.png"],
 ["Delivered across Pakistan","Your Favourite Sweets","At Your Doorstep","Explore our collection and order online.","images/barfi.png"]
 ];
 let index=0,timer,paused=matchMedia("(prefers-reduced-motion: reduce)").matches,hover=false,focus=false;
 const pause=document.getElementById("heroPause");
 function show(i){index=(i+slides.length)%slides.length;const [b,h,t,p,src]=slides[index];badge.textContent=b;heading.textContent=h;const span=document.createElement("span");span.className="shimmer";span.textContent=t;heading.append(span);copy.textContent=p;img.src=src;img.alt=h;chip.hidden=true;[...dots.children].forEach((el,j)=>el.setAttribute("aria-current",String(j===index)));}
 function schedule(){clearInterval(timer);pause.textContent=paused?"Play":"Pause";if(!paused&&!hover&&!focus&&!document.hidden)timer=setInterval(()=>show(index+1),3000);}
 slides.forEach((_,i)=>{const b=document.createElement("button");b.type="button";b.setAttribute("aria-label","Show banner "+(i+1));b.addEventListener("click",()=>{show(i);schedule()});dots.append(b)});
 document.getElementById("heroPrev").onclick=()=>{show(index-1);schedule()};document.getElementById("heroNext").onclick=()=>{show(index+1);schedule()};pause.onclick=()=>{paused=!paused;schedule()};
 hero.addEventListener("mouseenter",()=>{hover=true;schedule()});hero.addEventListener("mouseleave",()=>{hover=false;schedule()});hero.addEventListener("focusin",()=>{focus=true;schedule()});hero.addEventListener("focusout",e=>{if(!hero.contains(e.relatedTarget)){focus=false;schedule()}});document.addEventListener("visibilitychange",schedule);
 let start;hero.addEventListener("touchstart",e=>{start=e.changedTouches[0].clientX},{passive:true});hero.addEventListener("touchend",e=>{if(start==null)return;const dx=e.changedTouches[0].clientX-start;if(Math.abs(dx)>60){show(index+(dx<0?1:-1));schedule()}start=null},{passive:true});
 show(0);schedule();
});