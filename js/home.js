/* ==========================================================================
   home.js — testimonials carousel, FAQ accordion, newsletter (index.html only)
   Requires products-data.js to be loaded first.
   ========================================================================== */

document.addEventListener("DOMContentLoaded", () => {
  // ---- Testimonials: only real, approved customer reviews ----
  const safe=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const wrap = document.getElementById("testimonialWrap");
  if (wrap) {
    if (!REVIEWS.length) {
      wrap.innerHTML = `<div class="testimonial-card"><p>Verified customer feedback will appear here as reviews arrive.</p></div>`;
    } else {
    let index = 0;
    function renderTestimonial() {
      const r = REVIEWS[index];
      wrap.innerHTML = `
        <div class="testimonial-card">
          <div class="testimonial-stars">${stars(r.rating)}</div>
          <p>"${safe(r.comment)}"</p>
          <p class="name">${safe(r.name)}</p>
        </div>
        <div class="testimonial-dots">
          ${REVIEWS.map((_, i) => `<button aria-label="Show testimonial ${i + 1}" class="${i === index ? "active" : ""}" data-i="${i}"></button>`).join("")}
        </div>`;
      wrap.querySelectorAll(".testimonial-dots button").forEach((btn) => {
        btn.addEventListener("click", () => {
          index = Number(btn.dataset.i);
          renderTestimonial();
        });
      });
    }
    renderTestimonial();
    setInterval(() => {
      index = (index + 1) % REVIEWS.length;
      renderTestimonial();
    }, 5000);
    }
  }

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
            <p class="price">${hasPrices ? "From " + formatPKR(startingPrice) : "Pricing coming soon"}</p>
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