begin;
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
alter table public.orders add column if not exists coupon_code text;
alter table public.orders add column if not exists coupon_discount integer not null default 0;
create or replace function public.store_discount_amount(amount integer, kind text, value integer) returns integer
language sql immutable set search_path = '' as $$
 select least(greatest(amount,0), greatest(0,case when kind='percent' then round(amount::numeric * least(value,100)/100)::integer when kind='fixed' then value else 0 end));
$$;
create or replace function public.store_place_order(
  p_items jsonb, p_customer jsonb, p_billing jsonb,
  p_payment_method text, p_idempotency uuid, p_expected_total integer, p_coupon text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_item jsonb; v_variant record; v_qty integer; v_subtotal integer := 0;
  v_shipping integer; v_items jsonb := '[]'::jsonb; v_order public.orders%rowtype;
  v_token text; v_number text; v_count integer := 0;
  v_unit integer; v_discount integer := 0; v_coupon public.store_coupons%rowtype; v_global public.storewide_discount%rowtype;
begin
  if p_payment_method <> 'cod' then raise exception 'ONLINE_PAYMENT_UNAVAILABLE'; end if;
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
  select * into v_global from public.storewide_discount where id = true for share;
  -- Lock variants in deterministic order to avoid two concurrent carts deadlocking.
  for v_item in select value from jsonb_array_elements(p_items) value order by (value->>'productId'), (value->>'weight') loop
    if jsonb_typeof(v_item) <> 'object' or (v_item->>'quantity') !~ '^[0-9]{1,2}$' then
      raise exception 'INVALID_ITEM';
    end if;
    v_qty := (v_item->>'quantity')::integer;
    if v_qty not between 1 and 20 then raise exception 'INVALID_QUANTITY'; end if;
    select pp.id,pp.price,pp.stock,p.name,p.images,p.discount_kind,p.discount_value,p.discount_active into v_variant
      from public.product_prices pp join public.products p on p.id = pp.product_id
      where pp.product_id = (v_item->>'productId') and pp.weight = (v_item->>'weight')
      order by pp.id limit 1 for update of pp for share of p;
    if not found then raise exception 'PRODUCT_NOT_FOUND'; end if;
    if v_variant.price < 0 or v_variant.stock < v_qty then raise exception 'OUT_OF_STOCK'; end if;
    update public.product_prices set stock = stock - v_qty where id = v_variant.id;
    v_unit := v_variant.price - greatest(
      case when v_variant.discount_active then public.store_discount_amount(v_variant.price,v_variant.discount_kind,v_variant.discount_value) else 0 end,
      case when v_global.active then public.store_discount_amount(v_variant.price,v_global.kind,v_global.value) else 0 end);
    v_subtotal := v_subtotal + v_unit * v_qty;
    if v_subtotal > 5000000 then raise exception 'ORDER_TOO_LARGE'; end if;
    v_items := v_items || jsonb_build_array(jsonb_build_object(
      'variantId',v_variant.id,'productId',v_item->>'productId','weight',v_item->>'weight',
      'name',v_variant.name,'quantity',v_qty,'unitPrice',v_unit,'originalUnitPrice',v_variant.price,
      'image',coalesce(v_variant.images[1], 'images/barfi.png')));
    v_count := v_count + 1;
  end loop;
  if v_count = 0 then raise exception 'INVALID_CART'; end if;
  if nullif(trim(p_coupon),'') is not null then
    select * into v_coupon from public.store_coupons where code = upper(trim(p_coupon)) and active for share;
    if not found then raise exception 'INVALID_COUPON'; end if;
    v_discount := public.store_discount_amount(v_subtotal,v_coupon.kind,v_coupon.value);
  end if;
  v_shipping := 200; -- COD delivery, server controlled; extend for shipping zones later.
  if p_expected_total is null or p_expected_total <> (v_subtotal - v_discount + v_shipping) then
    raise exception 'PRICE_CHANGED';
  end if;
  v_token := pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', '') || pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', '');
  v_number := 'LS-' || pg_catalog.to_char(pg_catalog.now(),'YYYYMMDD') || '-' || pg_catalog.upper(pg_catalog.substring(pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', '') from 1 for 10));
  insert into public.orders(order_number,items,customer,billing_address,payment_method,
    subtotal,shipping,total,coupon_code,coupon_discount,status,payment_status,checkout_token,idempotency_key,stock_reserved)
  values(v_number,v_items,p_customer,coalesce(p_billing,'{"sameAsShipping":true}'::jsonb),'cod',
    v_subtotal,v_shipping,v_subtotal - v_discount + v_shipping,v_coupon.code,v_discount,'pending_whatsapp_confirmation','unpaid',v_token,p_idempotency,true)
  returning * into v_order;
  insert into public.order_events(order_id,to_status,note) values(v_order.id,v_order.status,'Order created and stock reserved');
  return jsonb_build_object('orderNumber',v_number,'trackingToken',v_token,
    'status',v_order.status,'subtotal',v_subtotal,'shipping',v_shipping,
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
commit;
