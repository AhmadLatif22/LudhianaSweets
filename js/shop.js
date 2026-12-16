document.addEventListener("DOMContentLoaded", async () => {
  const safe = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
  const grid = document.getElementById("productGrid");
  if (!grid) return;

  function render() {
    grid.innerHTML = PRODUCTS.map((p) => {
      const hasPrices = p.prices && p.prices.length > 0;
      const startingPrice = hasPrices ? Math.min(...p.prices.map((pr) => pr.price)) : null;
      const thumb = p.images && p.images.length
        ? `<img src="${safe(p.images[0])}" alt="${safe(p.name)}" loading="lazy" />`
        : "";

      return `
        <a class="product-card" href="product.html?slug=${encodeURIComponent(p.slug)}">
          <div class="thumb">${thumb}</div>
          <div class="body">
            ${p.reviewCount>0 ? `<div class="rating">${stars(p.rating)} <span>(${p.reviewCount})</span></div>` : ""}
            <h3>${safe(p.name)}</h3>
            <p class="tagline">${safe(p.tagline)}</p>
            <p class="price">${priceMarkup(startingVariant(p), "From ")}</p>
          </div>
        </a>`;
    }).join("");
  }

  await loadProducts();
  render();
  subscribeToProductChanges(render); // storefront updates the instant admin changes something
});

