/* ==========================================================================
   cart.js — shared cart state (localStorage) + cart drawer + toast helper
   Include this on every page BEFORE any page-specific script.
   ========================================================================== */

const CART_KEY = "ls_cart";
const COD_SHIPPING_CHARGE = 200;
const COUPON_KEY = "ls_coupon";
function getCoupon() { try { return (localStorage.getItem(COUPON_KEY) || "").trim().toUpperCase(); } catch { return ""; } }
function setCoupon(code, notify = true) {
  if (code) localStorage.setItem(COUPON_KEY, code);
  else localStorage.removeItem(COUPON_KEY);
  if (notify) document.dispatchEvent(new Event("ls:coupon"));
}
function escapeCart(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}
function quoteKey(paymentMethod = "cod") {
  return JSON.stringify([getCart().map(({productId,weight,quantity}) => ({productId,weight,quantity})), getCoupon(), paymentMethod]);
}
class CartQuoteError extends Error {
  constructor(message, code = "PRICING_UNAVAILABLE") { super(message); this.code = code; }
}
async function requestCartQuote(code = getCoupon(), paymentMethod = "cod") {
  const items = getCart().map(({productId,weight,quantity}) => ({productId,weight,quantity}));
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  let response;
  try {
    response = await fetch("/api/quote", {
      method:"POST", headers:{"Content-Type":"application/json"}, signal:controller.signal,
      body:JSON.stringify({items,couponCode:code,paymentMethod})
    });
  } catch (e) { throw new CartQuoteError("Could not verify prices. Please try again."); }
  finally { clearTimeout(timeout); }
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !Number.isSafeInteger(data.total) || !Array.isArray(data.items)) {
    throw new CartQuoteError(data.error || "Pricing is temporarily unavailable. Please try again.", data.code);
  }
  return data;
}
function couponMarkup(prefix) {
  return `<div class="promo-entry">
    <label for="${prefix}Coupon">Coupon code</label>
    <div class="promo-input-row">
      <input id="${prefix}Coupon" maxlength="40" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Enter code" />
      <button type="button" data-promo-apply>Apply</button>
    </div>
    <button type="button" class="promo-remove" data-promo-remove hidden>Remove coupon</button>
    <p class="promo-message" data-promo-message role="status" aria-live="polite"></p>
  </div>
  <div class="pricing-status" data-pricing-status hidden>
    <span data-price-message role="status" aria-live="polite"></span>
    <button type="button" data-price-retry hidden>Retry prices</button>
  </div>`;
}
/* Shared UI. A failed/expired coupon cannot silently be used for checkout.
   Quotes are authoritative only for the basket snapshot that requested them. */
function connectCoupon(root, onQuote, getPaymentMethod = () => "cod") {
  const input = root.querySelector("input"), apply = root.querySelector("[data-promo-apply]");
  const remove = root.querySelector("[data-promo-remove]"), message = root.querySelector("[data-promo-message]");
  const status = root.nextElementSibling;
  const priceMessage = status.querySelector("[data-price-message]"), retry = status.querySelector("[data-price-retry]");
  let generation = 0;
  function feedback(text, error = false) { message.textContent = text; message.dataset.error = String(error); }
  function pricing(text, error = false) {
    status.hidden = !text;
    status.dataset.state = error ? "error" : "loading";
    priceMessage.textContent = text;
    retry.hidden = !error;
  }
  function isInvalidCoupon(error){return error.code === "INVALID_COUPON";}
  async function refresh(candidate = getCoupon(), commit = false) {
    if (!root.isConnected || !getCart().length) return;
    if (candidate && !/^[A-Z0-9_-]{1,40}$/.test(candidate)) {
      if (commit) {feedback("Enter a valid coupon code.", true);return;}
      // A malformed value left by an older site version should not block a basket.
      setCoupon("",false);candidate="";
    }
    if (!commit) { input.value = candidate; remove.hidden = !getCoupon(); }
    const version = ++generation;
    const paymentMethod = getPaymentMethod();
    let before = quoteKey(paymentMethod), removedExpiredCoupon = false;
    const relevant = () => version === generation && before === quoteKey(getPaymentMethod()) && root.isConnected;
    onQuote(null);
    apply.disabled = true;
    pricing("Verifying prices…");
    feedback(commit&&candidate?"Checking coupon…":"");
    try {
      const quote = await requestCartQuote(candidate,paymentMethod);
      if (!relevant()) return;
      if (commit && candidate !== getCoupon()) setCoupon(quote.couponCode || "");
      input.value = getCoupon();
      remove.hidden = !getCoupon();
      onQuote(quote);
      pricing("");
      feedback(quote.couponCode ? "Coupon " + quote.couponCode + " applied." : "");
    } catch (error) {
      if (!relevant()) return;
      if (candidate && isInvalidCoupon(error)) {
        // A rejected code is a coupon concern, not a pricing outage. Restore
        // the last valid quote or, if an existing coupon expired, quote without it.
        feedback(error.message || "This coupon is invalid or inactive.", true);
        let saved = getCoupon();
        if (saved === candidate) {
          setCoupon("",false);removedExpiredCoupon=true;before=quoteKey(paymentMethod);saved="";remove.hidden=true;
        }
        try {
          let fallback;
          try {fallback=await requestCartQuote(saved,paymentMethod);}
          catch (fallbackError) {
            if (!saved || !isInvalidCoupon(fallbackError)) throw fallbackError;
            if (!relevant()) return;
            setCoupon("",false);removedExpiredCoupon=true;before=quoteKey(paymentMethod);remove.hidden=true;
            fallback=await requestCartQuote("",paymentMethod);
          }
          if (!relevant()) return;
          onQuote(fallback);pricing("");remove.hidden=!getCoupon();
          if (fallback.couponCode) feedback("This coupon is invalid or inactive. " + fallback.couponCode + " remains applied.",true);
        } catch (fallbackError) {
          if (relevant()) pricing(fallbackError.message || "Prices could not be verified. Please retry.",true);
        }
      } else {
        // No coupon was rejected. Keep the coupon field neutral and present an
        // accurate, retryable error in the order summary instead.
        feedback("");
        pricing(error.message || "Prices could not be verified. Please retry.",true);
      }
    } finally {
      if (version === generation && root.isConnected) apply.disabled = false;
      if (removedExpiredCoupon) document.dispatchEvent(new CustomEvent("ls:coupon",{detail:{origin:root}}));
    }
  }
  input.value = getCoupon();
  remove.hidden = !getCoupon();
  const submit = () => {
    const code = input.value.trim().toUpperCase();
    if (!code) { refresh(getCoupon()); return; }
    refresh(code,true);
  };
  apply.addEventListener("click",submit);
  input.addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();submit();}});
  retry.addEventListener("click",()=>refresh(getCoupon()));
  remove.addEventListener("click",()=>{setCoupon("");input.value="";remove.hidden=true;refresh("");});
  return {refresh};
}

function formatPKR(amount) {
  return "Rs " + Math.round(amount).toLocaleString("en-PK");
}

function getCart() {
  try {
    const items=JSON.parse(localStorage.getItem(CART_KEY));
    // Legacy baskets may contain quantity strings; normalize only identifiers
    // and counts. The server still validates variants and calculates all prices.
    return Array.isArray(items) ? items.filter(item=>item&&typeof item==="object"&&!Array.isArray(item)).map(item=>({
      ...item,productId:typeof item.productId==="number"?String(item.productId):item.productId,
      quantity:typeof item.quantity==="string"&&/^\d+$/.test(item.quantity)?Number(item.quantity):item.quantity
    })) : [];
  } catch {
    return [];
  }
}

function saveCart(items) {
  localStorage.setItem(CART_KEY, JSON.stringify(items));
  if (!items.length && getCoupon()) setCoupon("");
  renderCartDrawer();
  updateCartCount();
  document.dispatchEvent(new Event("ls:cart"));
}

function addToCart(item) {
  const items = getCart();
  const existing = items.find((i) => i.productId === item.productId && i.weight === item.weight);
  if (existing) {
    existing.quantity = Math.min(20, existing.quantity + item.quantity);
  } else {
    items.push(item);
  }
  saveCart(items);
  openCart();
  showToast(`Added ${item.quantity} × ${item.name} (${item.weight}) to cart`);
}

function updateQuantity(productId, weight, quantity) {
  let items = getCart();
  if (quantity <= 0) {
    items = items.filter((i) => !(i.productId === productId && i.weight === weight));
  } else {
    items = items.map((i) =>
      i.productId === productId && i.weight === weight ? { ...i, quantity: Math.min(20, quantity) } : i
    );
  }
  saveCart(items);
}

function removeFromCart(productId, weight) {
  const items = getCart().filter((i) => !(i.productId === productId && i.weight === weight));
  saveCart(items);
}

function clearCart() {
  saveCart([]);
}

function cartSubtotal() {
  return getCart().reduce((sum, i) => sum + i.unitPrice * i.quantity, 0);
}

function cartCount() {
  return getCart().reduce((sum, i) => sum + i.quantity, 0);
}

function cartShipping(paymentMethod) {
  const items = getCart();
  if (items.length === 0) return 0;
  // Cart drawer doesn't know the payment method yet (chosen at checkout),
  // so it shows the COD estimate by default — checkout.html passes the
  // actual selected method once one is picked.
  if (paymentMethod && paymentMethod !== "cod") return 0;
  return COD_SHIPPING_CHARGE;
}

function updateCartCount() {
  document.querySelectorAll("[data-cart-count]").forEach((el) => {
    const count = cartCount();
    el.textContent = count;
    el.style.display = count > 0 ? "flex" : "none";
  });
}

function openCart() {
  document.getElementById("cartOverlay")?.classList.add("open");
  document.getElementById("cartDrawer")?.classList.add("open");
  renderCartDrawer();
}

function closeCart() {
  document.getElementById("cartOverlay")?.classList.remove("open");
  document.getElementById("cartDrawer")?.classList.remove("open");
}

function renderCartDrawer() {
  const itemsEl = document.getElementById("cartItems");
  const footerEl = document.getElementById("cartFooter");
  if (!itemsEl) return;

  const items = getCart();

  if (items.length === 0) {
    itemsEl.innerHTML = `<div class="cart-empty"><p style="font-family:var(--font-display);font-size:1.1rem;margin-bottom:8px;">Your cart is empty</p><p>Add some barfi to get started.</p></div>`;
    if (footerEl) footerEl.style.display = "none";
    return;
  }

  itemsEl.innerHTML = items
    .map(
      (item,index) => `
      <div class="cart-item">
        <img src="${escapeCart(item.image)}" alt="${escapeCart(item.name)}" loading="lazy" />
        <div class="cart-item-info">
          <p class="name">${escapeCart(item.name)}</p>
          <p class="weight">${escapeCart(item.weight)}</p>
          <div class="cart-item-row">
            <div class="qty-control">
              <button aria-label="Decrease quantity" data-cart-index="${index}" data-cart-change="-1">−</button>
              <span>${item.quantity}</span>
              <button aria-label="Increase quantity" data-cart-index="${index}" data-cart-change="1">+</button>
            </div>
            <strong class="gold-text">${formatPKR(item.unitPrice * item.quantity)}</strong>
          </div>
        </div>
        <button class="cart-item-remove" aria-label="Remove ${escapeCart(item.name)}" data-cart-index="${index}" data-cart-remove>✕</button>
      </div>`
    )
    .join("");

  itemsEl.querySelectorAll("[data-cart-index]").forEach(button => button.addEventListener("click", () => {
    const item = getCart()[Number(button.dataset.cartIndex)];
    if (!item) return;
    if (button.hasAttribute("data-cart-remove")) removeFromCart(item.productId,item.weight);
    else updateQuantity(item.productId,item.weight,item.quantity+Number(button.dataset.cartChange));
  }));
  if (!footerEl) return;
  footerEl.style.display = "block";
  footerEl.innerHTML = couponMarkup("cart") + `
    <div class="summary-row"><span>Subtotal</span><span data-cart-sub>—</span></div>
    <div class="summary-row" data-cart-auto hidden><span>Automatic savings</span><span></span></div>
    <div class="summary-row" data-cart-coupon hidden><span>Coupon savings</span><span></span></div>
    <div class="summary-row"><span>COD shipping</span><span data-cart-ship>Rs 200</span></div>
    <div class="summary-row promo-total"><span>Estimated total</span><span data-cart-total>—</span></div>
    <a href="checkout.html" class="btn btn-primary btn-block">Proceed to Checkout</a>
    <button class="btn btn-outline btn-block" type="button" onclick="closeCart()">Continue Shopping</button>
  `;
  const controller = connectCoupon(footerEl.querySelector(".promo-entry"), quote => {
    const field = key => footerEl.querySelector("[data-cart-" + key + "]");
    field("sub").textContent = quote ? formatPKR(quote.originalSubtotal) : "—";
    field("total").textContent = quote ? formatPKR(quote.total) : "—";
    field("auto").hidden = !quote || !quote.automaticDiscount;
    field("coupon").hidden = !quote || !quote.couponDiscount;
    if (!quote) return;
    field("auto").lastElementChild.textContent = "−" + formatPKR(quote.automaticDiscount);
    field("coupon").lastElementChild.textContent = "−" + formatPKR(quote.couponDiscount);
    itemsEl.querySelectorAll(".cart-item-row strong").forEach((el,i) => {
      const item = items[i], line = quote.items.find(x=>x.productId===item.productId&&x.weight===item.weight);
      if (line) el.textContent = formatPKR(line.unitPrice*line.quantity);
    });
  });
  if (document.getElementById("cartDrawer")?.classList.contains("open")) controller.refresh();

}

function showToast(message, isError = false) {
  let toast = document.getElementById("appToast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "appToast";
    toast.className = "toast";
    document.body.appendChild(toast);
  }
  toast.textContent = message;
  toast.className = "toast show" + (isError ? " error" : "");
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => toast.classList.remove("show"), 3000);
}

document.addEventListener("DOMContentLoaded", () => {
  renderCartDrawer();
  updateCartCount();
  document.getElementById("cartOverlay")?.addEventListener("click", closeCart);
  document.getElementById("cartOpenBtn")?.addEventListener("click", openCart);
  document.getElementById("cartCloseBtn")?.addEventListener("click", closeCart);
  window.addEventListener("storage", e => { if (e.key === CART_KEY || e.key === COUPON_KEY) { renderCartDrawer(); updateCartCount(); document.dispatchEvent(new Event("ls:cart")); } });
});


