document.addEventListener("DOMContentLoaded", async () => {
  const params = new URLSearchParams(window.location.search);
  const slug = params.get("slug");

  let product;
  let selectedWeight;
  let quantity = 1;
  let reviewFormRating = 5;
  let reviewsChannel;
  let reviewsProductId, reviewRows = [], reviewRequest = 0;

  function pickProduct() {
    product = slug ? getProductBySlug(slug) : PRODUCTS[0];
    if (!product) return;
    if (!selectedWeight || !product.prices.find((p) => p.weight === selectedWeight)) {
      selectedWeight = product.prices[0]?.weight;
    }
  }

  function renderEmptyState() {
    document.querySelector(".product-detail-grid").innerHTML = `
      <div style="grid-column:1/-1;text-align:center;padding:60px 20px;">
        <h1 style="font-size:1.6rem;">No products yet</h1>
        <p style="color:rgba(74,44,29,.6);margin-top:10px;">Add your first product from the admin panel to see it here.</p>
      </div>`;
    document.querySelector(".product-information").style.display = "none";
    document.querySelector(".related-section").hidden = true;
  }

  function currentPriceInfo() {
    return product.prices.find((p) => p.weight === selectedWeight);
  }

  // ---- Full hydration from live product data (initial load + realtime updates) ----
  function renderProduct() {
    document.getElementById("productName").textContent = product.name;
    document.getElementById("productCrumb").textContent = product.name;
    document.getElementById("productTagline").textContent = product.tagline || "";
    document.getElementById("productRating").textContent = product.reviewCount > 0
      ? `${stars(product.rating)} ${product.rating} (${product.reviewCount} reviews)` : 'No reviews yet';
    document.title = `${product.name} | Ludhiana Sweets`;

    // Gallery
    const thumbs = document.getElementById("galleryThumbs");
    const mainImg = document.getElementById("galleryMainImg");

    const gallery = document.getElementById("galleryMain");
    const images = product.images || [];
    thumbs.replaceChildren();
    mainImg.hidden = images.length === 0;
    gallery.classList.toggle("gallery-empty", images.length === 0);
    if (images.length) {
      const activeImage = images.find(img => mainImg.getAttribute("src") === img) || images[0];
      mainImg.src = activeImage;
      mainImg.alt = product.name;
      if (images.length > 1) images.forEach((img, i) => {
        const btn = document.createElement("button");
        const thumb = document.createElement("img");
        btn.type="button";btn.setAttribute("aria-label", "View image " + (i + 1));
        btn.classList.toggle("active",img === activeImage);
        btn.setAttribute("aria-pressed",String(img === activeImage));
        thumb.src=img;thumb.alt="";thumb.loading="lazy";btn.append(thumb);
        btn.addEventListener("click",()=>{
          thumbs.querySelectorAll("button").forEach(b=>{
            b.classList.toggle("active",b===btn);
            b.setAttribute("aria-pressed",String(b===btn));
          });
          mainImg.src=img;
        });
        thumbs.append(btn);
      });
    } else mainImg.removeAttribute("src");

    // Weight options
    const weightWrap = document.getElementById("weightOptions");
    weightWrap.replaceChildren();
    if (!product.prices || product.prices.length === 0) {
      const message=document.createElement("p");
      message.textContent="No packaging options available.";
      weightWrap.append(message);
    } else {
      product.prices.forEach(p=>{
        const button=document.createElement("button");
        button.type="button";button.textContent=p.weight;
        button.classList.toggle("active",p.weight===selectedWeight);
        button.setAttribute("aria-pressed",String(p.weight===selectedWeight));
        button.addEventListener("click",()=>{
          selectedWeight=p.weight;
          weightWrap.querySelectorAll("button").forEach(b=>{
            b.classList.toggle("active",b===button);
            b.setAttribute("aria-pressed",String(b===button));
          });
          refreshPriceAndStock();
        });
        weightWrap.append(button);
      });
    }

    document.getElementById("productDescription").textContent = product.description || product.tagline || "Description coming soon.";
    renderRelated();
    // Ingredients / storage
    document.getElementById("productIngredients").innerHTML = (product.ingredients || [])
      .map((ing) => `<li>${reviewEscape(ing)}</li>`)
      .join("") || "<li>Contact us for ingredient information.</li>";
    document.getElementById("productStorage").textContent = product.storageInstructions || "Please contact us for storage guidance.";

    refreshPriceAndStock();
    if (reviewsProductId !== product.id) {
      reviewsProductId = product.id;
      reviewRows = [];
      buildReviewsForm();
      refreshReviews();
      if (!reviewsChannel) {
        reviewsChannel = subscribeToReviews(refreshReviews);
        setInterval(() => { if (!document.hidden && product) refreshReviews(); }, 30000);
        document.addEventListener("visibilitychange", () => { if (!document.hidden && product) refreshReviews(); });
      }
    }
  }

  function renderRelated() {
    const wrap = document.getElementById("relatedProducts");
    wrap.replaceChildren();
    for (const item of PRODUCTS.filter(p => p.id !== product.id)) {
      const link = document.createElement("a");
      link.className = "related-card";
      link.href = "product.html?slug=" + encodeURIComponent(item.slug);
      if (item.images?.[0]) {
        const img = document.createElement("img");
        img.src = item.images[0]; img.alt = item.name; img.loading = "lazy"; link.append(img);
      }
      else { const empty=document.createElement("div");empty.className="related-photo";link.append(empty); }
      const name = document.createElement("h3"); name.textContent = item.name; link.append(name);
      const price = document.createElement("p");
      price.innerHTML = priceMarkup(startingVariant(item), "From ");
      link.append(price); wrap.append(link);
    }
    wrap.parentElement.hidden = !wrap.children.length;
  }
  function refreshPriceAndStock() {
    const info = currentPriceInfo();
    const priceEl = document.getElementById("productPrice");
    const stockEl = document.getElementById("stockStatus");
    const addBtn = document.getElementById("addToCartBtn");
    const buyBtn = document.getElementById("buyNowBtn");
    const max = Math.max(1, Math.min(20, Number(info?.stock)||0));
    quantity = Math.min(quantity, max);
    document.getElementById("qtyValue").textContent = quantity;
    document.getElementById("qtyMinus").disabled = quantity <= 1;
    document.getElementById("qtyPlus").disabled = !info || quantity >= max;

    if (!info) {
      priceEl.textContent = "—";
      stockEl.textContent = "Currently unavailable";
      stockEl.className = "stock-status out";
      addBtn.disabled = true;
      buyBtn.disabled = true;
      return;
    }

    priceEl.innerHTML = priceMarkup(info);
    if (info.stock > 0) {
      stockEl.textContent = `In stock — ${info.stock} available`;
      stockEl.className = "stock-status in";
      addBtn.disabled = false;
      buyBtn.disabled = false;
    } else {
      stockEl.textContent = "Currently out of stock";
      stockEl.className = "stock-status out";
      addBtn.disabled = true;
      buyBtn.disabled = true;
    }
  }

  // ---- Reviews: keep the form intact as live feedback arrives ----
  function renderReviewList(reviews) {
    const list = document.getElementById("reviewsList");
    if (!list) return;
    list.innerHTML = reviews.length ? reviews.map(r => {
      const photo = reviewPhotoURL(r.photo_url);
      return `<div class="review-item">
        <div class="stars" aria-label="${Number(r.rating)} out of 5 stars">${starsMarkup(r.rating)}</div>
        ${photo ? `<img src="${reviewEscape(photo)}" alt="Photo from ${reviewEscape(r.name)}'s review" class="review-photo" loading="lazy" />` : ""}
        <p style="font-size:.9rem;color:rgba(74,44,29,.75);overflow-wrap:anywhere;white-space:pre-line;">${reviewEscape(r.comment || "")}</p>
        <p class="review-name">${reviewEscape(r.name)}</p>
      </div>`;
    }).join("") : '<p style="color:rgba(74,44,29,.5);font-size:.9rem;">No reviews yet — be the first to share yours.</p>';
    const rating = document.getElementById("productRating");
    if (reviews.length) {
      const avg = Math.round(reviews.reduce((sum,r)=>sum+Number(r.rating),0)/reviews.length*10)/10;
      rating.textContent = `${stars(avg)} ${avg} (${reviews.length} reviews)`;
    } else rating.textContent = "No reviews yet";
  }

  async function refreshReviews() {
    if (!product) return;
    const pid = product.id, request = ++reviewRequest;
    try {
      const rows = await loadReviewsForProduct(pid);
      if (request !== reviewRequest || product?.id !== pid) return;
      reviewRows = [...new Map(rows.map(r=>[r.id,r])).values()];
      renderReviewList(reviewRows);
    } catch (error) {
      if (request !== reviewRequest || product?.id !== pid) return;
      console.warn("Reviews unavailable", error.message);
      if (!reviewRows.length) document.getElementById("reviewsList").textContent = "Reviews are temporarily unavailable. Please try again later.";
    }
  }

  function buildReviewsForm() {
    const panel = document.getElementById("tab-reviews");
    panel.innerHTML = `
      <div id="reviewsList"><p>Loading reviews…</p></div>
      <div class="review-form-wrap">
        <h3 style="font-size:1.1rem;margin-bottom:14px;">Write a Review</h3>
        <div id="reviewFormMsg" role="status" style="font-size:.85rem;margin-bottom:10px;"></div>
        <form id="reviewForm">
          <div class="field">
            <label for="reviewName">Your Name</label>
            <input class="input" id="reviewName" required minlength="2" maxlength="100" />
          </div>
          <div class="field">
            <label>Rating</label>
            ${renderStarPickerHTML("starPicker", 5)}
          </div>
          <div class="field">
            <label for="reviewComment">Your Review</label>
            <textarea class="input" id="reviewComment" rows="3" required minlength="10" maxlength="2000"></textarea>
          </div>
          <button type="submit" class="btn btn-gold" id="reviewSubmitBtn">Publish Review</button>
        </form>
      </div>
    `;
    reviewFormRating = 5;
    attachStarPicker("starPicker", v => { reviewFormRating = v; });
    document.getElementById("reviewForm").addEventListener("submit", async e => {
      e.preventDefault();
      const form = e.currentTarget, pid = product.id;
      const msgEl = document.getElementById("reviewFormMsg");
      const submitBtn = document.getElementById("reviewSubmitBtn");
      if (submitBtn.disabled) return;
      const name = document.getElementById("reviewName").value.trim();
      const comment = document.getElementById("reviewComment").value.trim();
      if (name.length < 2 || comment.length < 10) {
        msgEl.style.color = "#b23a2e";
        msgEl.textContent = "Enter your name and a review of at least 10 characters.";
        return;
      }
      submitBtn.disabled = true;
      submitBtn.textContent = "Publishing…";
      msgEl.textContent = "";
      try {
        const result = await submitReview({productId:pid,name,rating:reviewFormRating,comment});
        if (product?.id !== pid) return;
        if (result.ok) {
          // Immediately display the saved database row, then reconcile with the live list.
          ++reviewRequest;
          reviewRows = [result.review, ...reviewRows.filter(r=>r.id!==result.review.id)];
          renderReviewList(reviewRows);
          msgEl.style.color = "#3f7d3f";
          msgEl.textContent = "Thank you! Your review has been published.";
          form.reset();
          reviewFormRating = 5;
          setStarPicker("starPicker", 5);
          refreshReviews();
        } else {
          msgEl.style.color = "#b23a2e";
          msgEl.textContent = "Your review could not be published. Please try again later.";
        }
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = "Publish Review";
      }
    });
  }

  // ---- Quantity ----
  const qtyEl = document.getElementById("qtyValue");
  document.getElementById("qtyMinus").addEventListener("click", () => {
    quantity = Math.max(1, quantity - 1);
    if (product) refreshPriceAndStock();
    else qtyEl.textContent = quantity;
  });
  document.getElementById("qtyPlus").addEventListener("click", () => {
    if (!product) return;
    quantity = Math.max(1, Math.min(quantity + 1, 20, Number(currentPriceInfo()?.stock)||0));
    refreshPriceAndStock();
  });

  // ---- Add to cart / Buy now ----
  function buildCartItem() {
    const info = currentPriceInfo();
    if (!info || Number(info.stock) < quantity) return null;
    return {
      productId: product.id,
      name: product.name,
      image: product.images?.[0] || "",
      weight: selectedWeight,
      unitPrice: info.price,
      originalUnitPrice: info.originalPrice || info.price,
      quantity,
    };
  }
  document.getElementById("addToCartBtn").addEventListener("click", () => {
    if (!product) return;
    const item = buildCartItem(); if (item) addToCart(item);
  });
  document.getElementById("buyNowBtn").addEventListener("click", () => {
    if (!product) return;
    const item = buildCartItem(); if (!item) return;
    addToCart(item);
    window.location.href = "checkout.html";
  });

  // ---- Load + realtime ----
  await loadProducts();
  pickProduct();
  if (!product) {
    renderEmptyState();
    return;
  }
  renderProduct();
  subscribeToProductChanges(() => {
    pickProduct();
    if (!product) {
      renderEmptyState();
      return;
    }
    renderProduct(); // price/stock/image edits from the admin appear immediately
  });
});
