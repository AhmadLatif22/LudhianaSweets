-- Ludhiana Sweets: apply this entire file in Supabase SQL Editor.
-- Requires the existing production catalogue/orders schema and admin setup.
-- Safe to rerun; does not delete existing orders, products, or promotions.
begin;
do $$
begin
  if to_regclass('public.products') is null or to_regclass('public.product_prices') is null
     or to_regclass('public.orders') is null or to_regclass('public.order_events') is null
     or to_regprocedure('public.is_store_admin()') is null then
    raise exception 'Existing production schema is missing. Install the original store schema and secure checkout before running this migration.';
  end if;
end;
$$;
alter table public.products add column if not exists discount_kind text not null default 'fixed' check (discount_kind in ('fixed','percent'));
alter table public.products add column if not exists discount_value integer not null default 0 check (discount_value >= 0);
alter table public.products add column if not exists discount_active boolean not null default false;
create table if not exists public.storewide_discount (
 id boolean primary key default true check(id), active boolean not null default false,
 kind text not null default 'fixed' check(kind in ('fixed','percent')), value integer not null default 0 check(value >= 0 and (kind <> 'percent' or value <= 100))
);
insert into public.storewide_discount(id) values(true) on conflict do nothing;
create table if not exists public.store_coupons (
 code text primary key check(code ~ '^[A-Z0-9_-]{1,40}$'), active boolean not null default true,
 kind text not null check(kind in ('fixed','percent')), value integer not null check(value > 0 and (kind <> 'percent' or value <= 100))
);
alter table public.storewide_discount enable row level security;
alter table public.store_coupons enable row level security;
revoke all on public.storewide_discount, public.store_coupons from anon,authenticated;
grant select,insert,update,delete on public.storewide_discount, public.store_coupons to service_role;
-- Only the public storewide promotion is readable; coupon codes remain private.
drop policy if exists "Public read storewide promotion" on public.storewide_discount;
create policy "Public read storewide promotion" on public.storewide_discount for select to anon,authenticated using (true);
grant select on public.storewide_discount to anon,authenticated;
-- Restrict any old grants to the private coupons table.
revoke all on public.store_coupons from public,anon,authenticated;

alter table public.products drop constraint if exists products_discount_range;
alter table public.products add constraint products_discount_range check (discount_value >= 0 and (discount_kind <> 'percent' or discount_value <= 100));
alter table public.orders add column if not exists coupon_code text;
alter table public.orders add column if not exists coupon_discount integer not null default 0;
create or replace function public.store_discount_amount(amount integer, kind text, value integer) returns integer
language sql immutable set search_path = '' as $$
 select least(greatest(amount,0), greatest(0,case when kind='percent' then round(amount::numeric * least(value,100)/100)::integer when kind='fixed' then value else 0 end));
$$;
-- One pricing path for both previews and checkout. Reservations happen only
-- inside store_place_order's transaction; failed orders roll back stock changes.
create or replace function public.store_price_cart(p_items jsonb,p_coupon text,p_reserve boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_item jsonb; v_variant record; v_qty integer; v_unit integer;
  v_subtotal bigint := 0; v_original bigint := 0; v_discount integer := 0;
  v_items jsonb := '[]'::jsonb; v_global public.storewide_discount%rowtype;
  v_coupon public.store_coupons%rowtype; v_code text;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' then raise exception 'INVALID_CART'; end if;
  if jsonb_array_length(p_items) not between 1 and 30 then raise exception 'INVALID_CART'; end if;
  if exists(select 1 from jsonb_array_elements(p_items) as e(item)
      where jsonb_typeof(item) <> 'object'
        or coalesce(item->>'quantity','') !~ '^[0-9]{1,2}$'
        or coalesce(item->>'productId','') = '' or coalesce(item->>'weight','') = '') then
    raise exception 'INVALID_ITEM';
  end if;
  -- SQL callers may send duplicate variants; aggregate first so stock checks cannot be bypassed.
  if p_reserve then
    select * into v_global from public.storewide_discount where id=true for share;
  else
    select * into v_global from public.storewide_discount where id=true;
  end if;
  v_code := nullif(upper(trim(p_coupon)), '');
  if v_code is not null then
    if p_reserve then
      select * into v_coupon from public.store_coupons where code=v_code and active for share;
    else
      select * into v_coupon from public.store_coupons where code=v_code and active;
    end if;
    if not found then raise exception 'INVALID_COUPON'; end if;
  end if;
  for v_item in
    select jsonb_build_object('productId', item->>'productId','weight',item->>'weight','quantity',sum((item->>'quantity')::integer))
    from jsonb_array_elements(p_items) as e(item)
    group by item->>'productId',item->>'weight'
    order by item->>'productId',item->>'weight'
  loop
    v_qty := (v_item->>'quantity')::integer;
    if v_qty not between 1 and 20 then raise exception 'INVALID_QUANTITY'; end if;
    if p_reserve then
      select pp.id,pp.price,pp.stock,p.name,p.images,p.discount_kind,p.discount_value,p.discount_active into v_variant
      from public.product_prices pp join public.products p on p.id=pp.product_id
      where pp.product_id=v_item->>'productId' and pp.weight=v_item->>'weight'
      order by pp.id limit 1 for update of pp for share of p;
    else
      select pp.id,pp.price,pp.stock,p.name,p.images,p.discount_kind,p.discount_value,p.discount_active into v_variant
      from public.product_prices pp join public.products p on p.id=pp.product_id
      where pp.product_id=v_item->>'productId' and pp.weight=v_item->>'weight'
      order by pp.id limit 1;
    end if;
    if not found then raise exception 'PRODUCT_NOT_FOUND'; end if;
    if v_variant.price < 0 or v_variant.stock < v_qty then raise exception 'OUT_OF_STOCK'; end if;
    v_unit := v_variant.price - greatest(
      case when v_variant.discount_active then public.store_discount_amount(v_variant.price,v_variant.discount_kind,v_variant.discount_value) else 0 end,
      case when v_global.active then public.store_discount_amount(v_variant.price,v_global.kind,v_global.value) else 0 end);
    v_subtotal := v_subtotal + v_unit::bigint * v_qty;
    v_original := v_original + v_variant.price::bigint * v_qty;
    if v_original > 5000000 or v_subtotal > 5000000 then raise exception 'ORDER_TOO_LARGE'; end if;
    if p_reserve then update public.product_prices set stock=stock-v_qty where id=v_variant.id; end if;
    v_items := v_items || jsonb_build_array(jsonb_build_object(
      'variantId',v_variant.id,'productId',v_item->>'productId','weight',v_item->>'weight',
      'name',v_variant.name,'quantity',v_qty,'unitPrice',v_unit,'originalUnitPrice',v_variant.price,
      'image',coalesce(v_variant.images[1],'images/barfi.png')));
  end loop;
  if v_code is not null then
    v_discount := public.store_discount_amount(v_subtotal::integer,v_coupon.kind,v_coupon.value);
  end if;
  return jsonb_build_object('items',v_items,'originalSubtotal',v_original,'automaticDiscount',v_original-v_subtotal,
    'subtotal',v_subtotal,'couponCode',v_code,'couponDiscount',v_discount,'shipping',200,'total',v_subtotal-v_discount+200);
end;
$$;
revoke all on function public.store_price_cart(jsonb,text,boolean) from public,anon,authenticated;
grant execute on function public.store_price_cart(jsonb,text,boolean) to service_role;

-- Replace older incomplete quote definitions without carrying over defaults.
drop function if exists public.store_quote(jsonb,text);
create function public.store_quote(p_items jsonb,p_coupon text)
returns jsonb language sql security definer set search_path = '' as $$
  select public.store_price_cart(p_items,p_coupon,false);
$$;
revoke all on function public.store_quote(jsonb,text) from public,anon,authenticated;
grant execute on function public.store_quote(jsonb,text) to service_role;

create or replace function public.store_place_order(
  p_items jsonb, p_customer jsonb, p_billing jsonb,
  p_payment_method text, p_idempotency uuid, p_expected_total integer, p_coupon text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders%rowtype; v_quote jsonb;
  v_token text; v_number text;
begin
  if p_payment_method is distinct from 'cod' then raise exception 'ONLINE_PAYMENT_UNAVAILABLE'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 30 then
    raise exception 'INVALID_CART';
  end if;
  if p_idempotency is null then raise exception 'INVALID_IDEMPOTENCY'; end if;
  if length(trim(coalesce(p_customer->>'fullName',''))) not between 2 and 120
    or length(trim(coalesce(p_customer->>'address',''))) not between 6 and 250
    or length(trim(coalesce(p_customer->>'city',''))) not between 2 and 90
    or length(coalesce(p_customer->>'phone','')) not between 10 and 25
    or length(coalesce(p_customer->>'email','')) not between 5 and 160 then
    raise exception 'INVALID_CUSTOMER';
  end if;
  select * into v_order from public.orders where idempotency_key = p_idempotency;
  if found then
    return jsonb_build_object('orderNumber',v_order.order_number,'trackingToken',v_order.checkout_token,
      'status',v_order.status,'total',v_order.total,'shipping',v_order.shipping,'created',false);
  end if;
  -- Serialize checkout for the same idempotency key even when two requests arrive together.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_idempotency::text, 0));
  select * into v_order from public.orders where idempotency_key = p_idempotency;
  if found then
    return jsonb_build_object('orderNumber',v_order.order_number,'trackingToken',v_order.checkout_token,
      'status',v_order.status,'total',v_order.total,'shipping',v_order.shipping,'created',false);
  end if;
  -- Limit repeated unverified COD orders per phone to reduce stock exhaustion.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('phone:' || (p_customer->>'phone'), 0));
  if (select count(*) from public.orders
      where customer->>'phone' = p_customer->>'phone' and created_at > now() - interval '1 hour'
        and status <> 'cancelled') >= 5 then
    raise exception 'RATE_LIMITED';
  end if;
  v_quote := public.store_price_cart(p_items,p_coupon,true);
  if p_expected_total is null or p_expected_total <> (v_quote->>'total')::integer then
    raise exception 'PRICE_CHANGED';
  end if;
  v_token := pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', '') || pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', '');
  v_number := 'LS-' || pg_catalog.to_char(pg_catalog.now(),'YYYYMMDD') || '-' || pg_catalog.upper(pg_catalog.substr(pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 10));
  insert into public.orders(order_number,items,customer,billing_address,payment_method,
    subtotal,shipping,total,coupon_code,coupon_discount,status,payment_status,checkout_token,idempotency_key,stock_reserved)
  values(v_number,v_quote->'items',p_customer,coalesce(p_billing,'{"sameAsShipping":true}'::jsonb),'cod',
    (v_quote->>'subtotal')::integer,(v_quote->>'shipping')::integer,(v_quote->>'total')::integer,v_quote->>'couponCode',(v_quote->>'couponDiscount')::integer,'pending_whatsapp_confirmation','unpaid',v_token,p_idempotency,true)
  returning * into v_order;
  insert into public.order_events(order_id,to_status,note) values(v_order.id,v_order.status,'Order created and stock reserved');
  return jsonb_build_object('orderNumber',v_number,'trackingToken',v_token,
    'status',v_order.status,'subtotal',v_order.subtotal,'shipping',v_order.shipping,
    'total',v_order.total,'created',true);
end;
$$;
revoke all on function public.store_place_order(jsonb,jsonb,jsonb,text,uuid,integer,text) from public, anon, authenticated;
grant execute on function public.store_place_order(jsonb,jsonb,jsonb,text,uuid,integer,text) to service_role;


-- Preserve existing API signature while ensuring automatic discounts cannot be bypassed.
create or replace function public.store_place_order(p_items jsonb,p_customer jsonb,p_billing jsonb,p_payment_method text,p_idempotency uuid,p_expected_total integer)
returns jsonb language sql security definer set search_path = '' as $$
 select public.store_place_order(p_items,p_customer,p_billing,p_payment_method,p_idempotency,p_expected_total,null::text);
$$;
revoke all on function public.store_place_order(jsonb,jsonb,jsonb,text,uuid,integer) from public,anon,authenticated;
grant execute on function public.store_place_order(jsonb,jsonb,jsonb,text,uuid,integer) to service_role;
-- Refresh PostgREST's exposed function/table metadata.
notify pgrst, 'reload schema';
commit;

