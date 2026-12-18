# Ludhiana Sweets

Plain HTML, CSS and vanilla JavaScript storefront and admin panel, backed by Supabase and Vercel serverless API functions. No Next.js or framework build step.

## Run locally (including checkout and admin)

Use Node.js 22 or later and run from the project directory:

```bash
npm install
npm run dev
```

A static-only HTTP server cannot run the `/api/*` routes. The storefront catalogue can appear while order pricing and admin services fail, because they require the server-side Supabase configuration.

Both of these variables must be set in **Development** on Vercel or in the local, git-ignored `.env.local` file:

```dotenv
SUPABASE_URL=https://wnhjfjpmnhnfrtjqbkcv.supabase.co
SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVER_ONLY_KEY
```

Use the same project URL as `js/supabase-client.js`. Never put the service-role key in browser JavaScript, commit it to Git, or share it in screenshots. Do not use the public/anon key as the service-role key.

The local launcher explicitly loads the two required server variables from the runtime environment, the private .env.local file or Vercel Development cache, then starts Vercel dev. Deployed functions use only their runtime environment. After modifying environment variables, stop Vercel dev and restart with npm run dev. If Vercel asks to overwrite the local file, make sure the development environment has **both** variables first.

Check the configuration and real read-only backend services without revealing credentials:

```bash
npm run check:backend
```

## Supabase

The existing catalogue, review, orders and production admin schema must be installed before the discounts migration. The admin signs in using Supabase Auth; the account must be in the `store_admins` allowlist.

- `sql/discounts-checkout.sql` installs the product/storewide discounts, coupons and shared secure quote/order pricing functions.
- `sql/checkout-diagnostics.sql` is read-only and checks the pricing functions and one available product without a coupon.

Apply database migrations manually in the Supabase SQL Editor. Do not rerun the original seed schema against a production catalogue.

## Structure

- `index.html` — storefront with responsive banners
- `shop.html`, `product.html` — catalogue and details
- `checkout.html` — server-verified COD checkout (online payment methods remain unavailable until integrated)
- `admin/` — secured admin pages
- `api/` — Vercel serverless checkout, order and promotion handlers
- `css/`, `js/`, `images/` — storefront assets
- `sql/` — manual Supabase migrations and diagnostics
- `tests/` — automated checks

```bash
npm test
```


## EasyPaisa QR / prepaid orders

Apply `sql/easypaisa-checkout.sql` once in the Supabase SQL Editor **after** the existing discounts and shipping migrations. The website will keep EasyPaisa disabled until the new database functions are installed. The original merchant QR is in `images/payments/easypaisa-qr.webp`. Confirm it belongs to the production merchant account before enabling payment.

- COD: Rs 200 shipping, the existing WhatsApp confirmation workflow.
- EasyPaisa QR: Rs 0 shipping. The customer receives a private order receipt with the payable amount and QR, then sends the payment screenshot to our WhatsApp (0329 6365372). An optional website transaction reference is not proof of payment.
- Admin > Orders > Payment pending: compare the order amount and transaction reference with the actual merchant statement; then use **Verify payment & confirm order**. After successful verification, the customer receives an order confirmation email showing EasyPaisa, Paid, and Rs 0 due. Use Resend paid confirmation email if the email provider fails. Until verification the order cannot be dispatched. Zero-total prepaid orders (after discounts) require no payment.
- Pending prepaid orders reserve stock. Cancel abandoned orders to release that stock. Any refund for a cancelled paid order is a separate manual operation.
- No payment gateway or automatic payment reconciliation is included. JazzCash and card checkout choices are removed until supported.

Run `npm run check:backend` after applying the migration to check the new read-only pricing RPC. Do not rerun older checkout or shipping migrations after this one, since they replace the same functions.


## Instant customer reviews

Run `sql/instant-reviews.sql` in the Supabase SQL Editor after the original reviews schema and production admin allowlist. Review any unpublished feedback first: this migration publishes all existing reviews, including previously pending ones. It replaces review policies so anyone may submit valid feedback, reviews are immediately public, nobody can edit them through the storefront or admin, and only allowlisted admins can delete. Product rating and count are maintained by a database trigger.

The Customer Love section cycles through reviews from every product, newest first, repeating every five seconds. New reviews and deletions are refreshed from Supabase Realtime, with a 30-second fallback refresh. The Reviews admin page offers search, product and rating filters, and individual/bulk deletion. Public reviews are not automatically verified purchases.
