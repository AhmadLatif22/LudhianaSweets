/* ==========================================================================
   home.js — testimonials carousel, FAQ accordion, newsletter (index.html only)
   Requires products-data.js to be loaded first.
   ========================================================================== */

document.addEventListener("DOMContentLoaded", () => {
  const safe=reviewEscape;
  initTestimonials();

  // ---- Products: horizontal carousel ----
  initProductCarousel(safe);

  // ---- FAQ accordion ----
  const FAQS = [
    { q: "How long does delivery take?", a: "Orders within Punjab typically arrive within 1-2 days. Other regions across Pakistan usually take 2-4 days depending on courier availability." },
    { q: "How do you keep the barfi fresh during delivery?", a: "Every order is packed in sealed, insulated boxes shortly after preparation to lock in freshness and prevent damage in transit." },
    { q: "What payment methods do you accept?", a: "We currently accept Cash on Delivery. Online payment methods are awaiting PayFast approval and secure integration." },
    { q: "How should I store the barfi after it arrives?", a: "Keep it in an airtight container at room temperature for up to 4 days, or refrigerate for up to 10 days. Let it reach room temperature before serving." },
  ];
  const faqList = document.getElementById("faqList");
  if (faqList) {
    faqList.innerHTML = FAQS.map(
      (f, i) => `
      <div class="faq-item${i === 0 ? " open" : ""}">
        <button class="faq-question" aria-expanded="${i === 0}">
          ${f.q}
          <span class="faq-chevron">▾</span>
        </button>
        <div class="faq-answer"><p>${f.a}</p></div>
      </div>`
    ).join("");

    faqList.querySelectorAll(".faq-item").forEach((item) => {
      const btn = item.querySelector(".faq-question");
      btn.addEventListener("click", () => {
        const isOpen = item.classList.contains("open");
        faqList.querySelectorAll(".faq-item").forEach((i) => i.classList.remove("open"));
        if (!isOpen) item.classList.add("open");
      });
    });
  }

  // ---- Newsletter ----
  document.getElementById("newsletterForm")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const email = e.target.querySelector("input").value;
    if (!email.includes("@")) {
      showToast("Please enter a valid email address.", true);
      return;
    }
    showToast("Newsletter registration is temporarily unavailable. Please contact the store for updates.", true);
  });
});

/* Real testimonials from all products, newest first, looping continuously. */
function nextTestimonialIndex(index, count, step=1) {
  return count ? ((index + step) % count + count) % count : 0;
}
async function initTestimonials() {
  const wrap = document.getElementById("testimonialWrap");
  if (!wrap) return;
  let reviews = [], products = new Map(), index = 0, loading = false, refreshAgain = false, loaded = false;
  let displayedIds = "";
  wrap.innerHTML = '<div class="testimonial-card" id="testimonialCard"><p>Loading customer reviews…</p></div><div class="testimonial-dots" id="testimonialNavigation" hidden></div>';
  const card = document.getElementById("testimonialCard");
  const nav = document.getElementById("testimonialNavigation");
  function render() {
    const r = reviews[index];
    if (!r) {
      card.innerHTML = '<p>No customer reviews yet. Share your experience on any product page.</p>';
      nav.hidden = true; nav.replaceChildren(); displayedIds = ""; return;
    }
    const product = products.get(r.product_id);
    card.innerHTML = `
      <div class="testimonial-stars" aria-label="${Number(r.rating)} out of 5 stars">${starsMarkup(r.rating)}</div>
      <p class="testimonial-comment">“${reviewEscape(r.comment || "")}”</p>
      <p class="name">${reviewEscape(r.name)}</p>
      <p class="testimonial-product">${product ? `<a href="product.html?slug=${encodeURIComponent(product.slug)}">${reviewEscape(product.name)}</a>` : "Customer review"}</p>`;
    nav.hidden = reviews.length <= 1;
    if (reviews.length <= 1) { nav.replaceChildren(); displayedIds = ""; return; }
    const ids = reviews.map(r => r.id).join(",");
    if (ids !== displayedIds) {
      displayedIds = ids;
      nav.innerHTML = reviews.length <= 10
        ? reviews.map((_,i) => `<button type="button" aria-label="Show review ${i+1}" data-i="${i}"></button>`).join("")
        : '<button type="button" class="testimonial-step" data-step="-1" aria-label="Previous review">‹</button><span class="testimonial-count"></span><button type="button" class="testimonial-step" data-step="1" aria-label="Next review">›</button>';
    }
    nav.querySelectorAll("[data-i]").forEach(btn => {
      const active = Number(btn.dataset.i) === index;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-pressed", String(active));
    });
    const count = nav.querySelector(".testimonial-count");
    if (count) count.textContent = `${index+1} / ${reviews.length}`;
  }
  nav.addEventListener("click", e => {
    const btn = e.target.closest("button");
    if (!btn) return;
    index = btn.dataset.i !== undefined ? Number(btn.dataset.i) : nextTestimonialIndex(index, reviews.length, Number(btn.dataset.step));
    render();
  });
  async function refresh() {
    if (loading) { refreshAgain = true; return; }
    loading = true;
    try {
      const [rows, catalogue] = await Promise.all([
        loadReviewRows(),
        isDatabaseConnected() ? supabaseClient.from("products").select("id,name,slug") : Promise.resolve({data:[]})
      ]);
      const currentId = reviews[index]?.id;
      // Deduplicate in case a new row was inserted while paginating.
      reviews = [...new Map(rows.map(r => [r.id,r])).values()];
      if (!catalogue.error) products = new Map((catalogue.data || []).map(p => [p.id,p]));
      const currentIndex = reviews.findIndex(r => r.id === currentId);
      index = currentIndex >= 0 ? currentIndex : 0;
      loaded = true;
      render();
    } catch (error) {
      console.warn("Customer reviews unavailable", error.message);
      if (!loaded) card.innerHTML = '<p>Customer reviews are temporarily unavailable. Please check back soon.</p>';
    } finally {
      loading = false;
      if (refreshAgain) { refreshAgain = false; refresh(); }
    }
  }
  subscribeToReviews(refresh);
  await refresh();
  setInterval(() => {
    if (document.hidden || reviews.length < 2 || card.contains(document.activeElement)) return;
    index = nextTestimonialIndex(index, reviews.length);
    render();
  }, 5000);
  // Poll as a fallback when realtime is disconnected or delete events are not delivered.
  setInterval(() => { if (!document.hidden) refresh(); }, 30000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
}

/* --------------------------------------------------------------------------
   Home page product carousel (horizontal scroll with snap + arrow buttons)
   -------------------------------------------------------------------------- */
async function initProductCarousel(safe) {
  const track = document.getElementById("homeProductTrack");
  const carousel = document.getElementById("homeCarousel");
  const status = document.getElementById("homeProductStatus");
  const prev = document.getElementById("carouselPrev");
  const next = document.getElementById("carouselNext");
  if (!track || !carousel) return;

  function updateArrows() {
    const overflow = track.scrollWidth > track.clientWidth + 4;
    carousel.classList.toggle("no-overflow", !overflow);
    prev.disabled = track.scrollLeft <= 8;
    next.disabled = track.scrollLeft + track.clientWidth >= track.scrollWidth - 8;
  }

  function scrollByCard(dir) {
    const card = track.querySelector(".product-card");
    const step = card ? card.offsetWidth + 20 : track.clientWidth * 0.8;
    track.scrollBy({ left: dir * step, behavior: "smooth" });
  }

  function render() {
    if (!PRODUCTS.length) {
      carousel.hidden = true;
      status.hidden = false;
      status.textContent = "New sweets are on the way — check back soon.";
      return;
    }
    status.hidden = true;
    carousel.hidden = false;

    track.innerHTML = PRODUCTS.map((p) => {
      const hasPrices = p.prices && p.prices.length > 0;
      const startingPrice = hasPrices ? Math.min(...p.prices.map((pr) => pr.price)) : null;
      const thumb = p.images && p.images.length
        ? `<img src="${safe(p.images[0])}" alt="${safe(p.name)}" loading="lazy" />`
        : `<div class="no-image-placeholder">No image yet</div>`;
      const rating = p.reviewCount > 0
        ? `<div class="rating">${stars(p.rating)} <span style="color:rgba(74,44,29,.4)">(${p.reviewCount})</span></div>`
        : "";

      return `
        <a class="product-card" href="product.html?slug=${encodeURIComponent(p.slug)}">
          <div class="thumb">${thumb}</div>
          <div class="body">
            ${rating}
            <h3>${safe(p.name)}</h3>
            <p class="tagline">${safe(p.tagline)}</p>
            <p class="price">${priceMarkup(startingVariant(p), "From ")}</p>
          </div>
        </a>`;
    }).join("");

    track.scrollLeft = 0;
    updateArrows();
  }

  prev.addEventListener("click", () => scrollByCard(-1));
  next.addEventListener("click", () => scrollByCard(1));
  track.addEventListener("scroll", updateArrows, { passive: true });
  window.addEventListener("resize", updateArrows);

  await loadProducts();
  render();
  subscribeToProductChanges(render); // updates live when admin edits products
}
