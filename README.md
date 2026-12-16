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
