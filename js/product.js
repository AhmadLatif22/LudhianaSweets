document.addEventListener("DOMContentLoaded", async () => {
  const params = new URLSearchParams(window.location.search);
  const slug = params.get("slug");

  let product;
  let selectedWeight;
  let quantity = 1;
  let reviewFormRating = 5;
  let reviewsChannel;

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
    renderReviewsTab();

    // Re-subscribe to this product's reviews (in case the product changed)
    if (reviewsChannel && typeof reviewsChannel.unsubscribe === "function") {
      reviewsChannel.unsubscribe();
    }
    reviewsChannel = subscribeToReviews(product.id, renderReviewsTab);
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

  // ---- Reviews tab: list + "write a review" form (text + optional photo) ----
  async function renderReviewsTab() {
    const panel = document.getElementById("tab-reviews");
    const reviews = await loadReviewsForProduct(product.id);

    const listHtml = reviews.length
      ? reviews
          .map(
            (r) => `
        <div class="review-item">
          <div class="stars">${starsMarkup(r.rating)}</div>
          ${r.photo_url ? `<img src="${reviewEscape(r.photo_url)}" alt="Photo from ${reviewEscape(r.name)}'s review" class="review-photo" />` : ""}
          <p style="font-size:.9rem;color:rgba(74,44,29,.75);">${reviewEscape(r.comment || "")}</p>
          <p class="review-name">${reviewEscape(r.name)}</p>
        </div>`
          )
          .join("")
      : `<p style="color:rgba(74,44,29,.5);font-size:.9rem;">No reviews yet — be the first to share yours.</p>`;

    panel.innerHTML = `
      <div id="reviewsList">${listHtml}</div>
      <div class="review-form-wrap">
        <h3 style="font-size:1.1rem;margin-bottom:14px;">Write a Review</h3>
        <div id="reviewFormMsg" style="font-size:.85rem;margin-bottom:10px;"></div>
        <form id="reviewForm">
          <div class="field">
            <label for="reviewName">Your Name</label>
            <input class="input" id="reviewName" required />
          </div>
          <div class="field">
            <label>Rating</label>
            ${renderStarPickerHTML("starPicker", 5)}
          </div>
          <div class="field">
            <label for="reviewComment">Your Review</label>
            <textarea class="input" id="reviewComment" rows="3" required></textarea>
          </div>
          <button type="submit" class="btn btn-gold" id="reviewSubmitBtn">Submit Review</button>
        </form>
      </div>
    `;

    reviewFormRating = 5;
    attachStarPicker("starPicker", (v) => (reviewFormRating = v));

    document.getElementById("reviewForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const msgEl = document.getElementById("reviewFormMsg");
      const submitBtn = document.getElementById("reviewSubmitBtn");
      const name = document.getElementById("reviewName").value.trim();
      const comment = document.getElementById("reviewComment").value.trim();
      const photoFile = null;
      if (!name || !comment) return;

      submitBtn.disabled = true;
      submitBtn.textContent = "Submitting…";

      const result = await submitReview({ productId: product.id, name, rating: reviewFormRating, comment, photoFile });

      submitBtn.disabled = false;
      submitBtn.textContent = "Submit Review";

      if (result.ok) {
        msgEl.style.color = "#3f7d3f";
        msgEl.textContent = "Thanks! Your review is awaiting approval and will appear here shortly.";
        e.target.reset();
      } else {
        msgEl.style.color = "#b23a2e";
        msgEl.textContent =
          result.reason === "offline"
            ? "Reviews are temporarily unavailable — please check back later."
            : "Something went wrong — please try again.";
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
