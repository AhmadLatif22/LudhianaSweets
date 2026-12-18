-- Run once AFTER discounts-checkout.sql and shipping-update.sql.
-- Safe to rerun. No old order, stock, coupon or payment data is deleted.
begin;
do $$ begin
  if to_regprocedure('public.store_price_cart(jsonb,text,boolean)') is null
  or to_regprocedure('public.store_transition_order(text,text,text,text,text,text)') is null
  then raise exception 'Install the existing discount and shipping migrations first'; end if;
end $$;
alter table public.orders add column if not exists payment_reference text;
alter table public.orders add column if not exists payment_verified_at timestamptz;
create unique index if not exists orders_verified_easypaisa_ref
  on public.orders (upper(payment_reference))
  where payment_method='easypaisa' and payment_status='paid' and payment_reference is not null;

-- Preserve the existing pricing, stock reservation and coupon calculation.
create or replace function public.store_payment_quote(p_items jsonb,p_coupon text,p_reserve boolean,p_payment_method text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare q jsonb;
begin
  if p_payment_method is null or p_payment_method not in ('cod','easypaisa') then raise exception 'ONLINE_PAYMENT_UNAVAILABLE'; end if;
  q := public.store_price_cart(p_items,p_coupon,p_reserve);
  if p_payment_method='easypaisa' then
    q := q || jsonb_build_object('shipping',0,'total',(q->>'total')::integer-(q->>'shipping')::integer);
  end if;
  return q || jsonb_build_object('paymentMethod',p_payment_method);
end;
$$;
revoke all on function public.store_payment_quote(jsonb,text,boolean,text) from public,anon,authenticated;
grant execute on function public.store_payment_quote(jsonb,text,boolean,text) to service_role;
create or replace function public.store_quote(p_items jsonb,p_coupon text,p_payment_method text)
returns jsonb language sql security definer set search_path='' as $$
  select public.store_payment_quote(p_items,p_coupon,false,p_payment_method);
$$;
revoke all on function public.store_quote(jsonb,text,text) from public,anon,authenticated;
grant execute on function public.store_quote(jsonb,text,text) to service_role;

create or replace function public.store_place_order(
  p_items jsonb, p_customer jsonb, p_billing jsonb,
  p_payment_method text, p_idempotency uuid, p_expected_total integer, p_coupon text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders%rowtype; v_quote jsonb;
  v_token text; v_number text;
begin
  if p_payment_method is null or p_payment_method not in ('cod','easypaisa') then raise exception 'ONLINE_PAYMENT_UNAVAILABLE'; end if;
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
    if v_order.payment_method is distinct from p_payment_method or v_order.total is distinct from p_expected_total then raise exception 'PRICE_CHANGED'; end if;
    return jsonb_build_object('orderNumber',v_order.order_number,'trackingToken',v_order.checkout_token,
      'status',v_order.status,'total',v_order.total,'shipping',v_order.shipping,'created',false);
  end if;
  -- Serialize checkout for the same idempotency key even when two requests arrive together.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_idempotency::text, 0));
  select * into v_order from public.orders where idempotency_key = p_idempotency;
  if found then
    if v_order.payment_method is distinct from p_payment_method or v_order.total is distinct from p_expected_total then raise exception 'PRICE_CHANGED'; end if;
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
  v_quote := public.store_payment_quote(p_items,p_coupon,true,p_payment_method);
  if p_expected_total is null or p_expected_total <> (v_quote->>'total')::integer then
    raise exception 'PRICE_CHANGED';
  end if;
  v_token := pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', '') || pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', '');
  v_number := 'LS-' || pg_catalog.to_char(pg_catalog.now(),'YYYYMMDD') || '-' || pg_catalog.upper(pg_catalog.substr(pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 10));
  insert into public.orders(order_number,items,customer,billing_address,payment_method,
    subtotal,shipping,total,coupon_code,coupon_discount,status,payment_status,checkout_token,idempotency_key,stock_reserved)
  values(v_number,v_quote->'items',p_customer,coalesce(p_billing,'{"sameAsShipping":true}'::jsonb),p_payment_method,
    (v_quote->>'subtotal')::integer,(v_quote->>'shipping')::integer,(v_quote->>'total')::integer,v_quote->>'couponCode',(v_quote->>'couponDiscount')::integer,case when p_payment_method='cod' then 'pending_whatsapp_confirmation' when (v_quote->>'total')::integer=0 then 'confirmed' else 'pending_payment' end,case when p_payment_method='easypaisa' and (v_quote->>'total')::integer=0 then 'paid' else 'unpaid' end,v_token,p_idempotency,true)
  returning * into v_order;
  insert into public.order_events(order_id,to_status,note) values(v_order.id,v_order.status,'Order created and stock reserved');
  return jsonb_build_object('orderNumber',v_number,'trackingToken',v_token,
    'status',v_order.status,'subtotal',v_order.subtotal,'shipping',v_order.shipping,
    'total',v_order.total,'created',true);
end;
$$;
revoke all on function public.store_place_order(jsonb,jsonb,jsonb,text,uuid,integer,text) from public, anon, authenticated;
grant execute on function public.store_place_order(jsonb,jsonb,jsonb,text,uuid,integer,text) to service_role;

create or replace function public.store_transition_order(
  p_number text, p_status text, p_courier text default null,
  p_tracking_number text default null, p_tracking_url text default null,
  p_expected_status text default null
) returns boolean language plpgsql security definer set search_path = '' as $$
declare v_order public.orders%rowtype; v_allowed boolean;
begin
  select * into v_order from public.orders where order_number = p_number for update;
  if not found then return false; end if;
  if p_expected_status is not null and v_order.status <> p_expected_status then return false; end if;

  if v_order.payment_method='easypaisa' and v_order.payment_status <> 'paid' and p_status <> 'cancelled' then raise exception 'PAYMENT_NOT_VERIFIED'; end if;

  -- Same status: only a shipped order may have its shipping details corrected.
  if v_order.status = p_status then
    if p_status = 'out_for_delivery' and (p_courier is not null or p_tracking_number is not null or p_tracking_url is not null) then
      if coalesce(trim(coalesce(p_courier, v_order.courier)),'') = ''
         or coalesce(trim(coalesce(p_tracking_number, v_order.tracking_number)),'') = '' then
        raise exception 'TRACKING_REQUIRED';
      end if;
      update public.orders set updated_at=now(),
        courier=coalesce(p_courier,courier), tracking_number=coalesce(p_tracking_number,tracking_number),
        tracking_url=p_tracking_url
      where id=v_order.id;
      insert into public.order_events(order_id,from_status,to_status,note)
        values(v_order.id,v_order.status,p_status,'Shipping details updated');
    end if;
    return true;
  end if;

  v_allowed := case v_order.status
    when 'pending_payment' then p_status='cancelled'
    when 'pending' then p_status in ('confirmed','cancelled')
    when 'pending_whatsapp_confirmation' then p_status in ('confirmed','cancelled')
    when 'confirmed' then p_status in ('processing','out_for_delivery','cancelled')
    when 'processing' then p_status in ('out_for_delivery','cancelled')
    when 'out_for_delivery' then p_status in ('delivered','cancelled')
    else false end;
  if not v_allowed then raise exception 'INVALID_STATUS_TRANSITION'; end if;
  if p_status = 'out_for_delivery' and (coalesce(trim(p_courier),'') = '' or coalesce(trim(p_tracking_number),'') = '') then
    raise exception 'TRACKING_REQUIRED';
  end if;
  if p_status = 'cancelled' and v_order.stock_reserved and not v_order.stock_restored then
    update public.product_prices pp set stock = pp.stock + (x.quantity)::integer
    from jsonb_to_recordset(v_order.items) as x("variantId" uuid,quantity integer)
    where pp.id = x."variantId";
  end if;
  update public.orders set status=p_status, updated_at=now(),
    stock_restored=case when p_status='cancelled' then true else stock_restored end,
    courier=coalesce(p_courier,courier), tracking_number=coalesce(p_tracking_number,tracking_number),
    tracking_url=coalesce(p_tracking_url,tracking_url)
  where id=v_order.id;
  insert into public.order_events(order_id,from_status,to_status,note)
    values(v_order.id,v_order.status,p_status,
      case when p_status='out_for_delivery'
        then 'Shipped via '||coalesce(trim(p_courier),'courier')||' — tracking '||coalesce(trim(p_tracking_number),'')
        else 'Status updated' end);
  return true;
end;
$$;
revoke all on function public.store_transition_order(text,text,text,text,text,text) from public, anon, authenticated;
grant execute on function public.store_transition_order(text,text,text,text,text,text) to service_role;



-- Customer reference submission is NOT proof of payment. Only the private
-- receipt token authorizes this operation; it never changes payment status.
create or replace function public.store_submit_payment_reference(p_number text,p_token text,p_reference text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if p_reference is null or trim(p_reference) !~ '^[A-Za-z0-9][A-Za-z0-9_/-]{2,79}$' then raise exception 'INVALID_REFERENCE'; end if;
  update public.orders set payment_reference=upper(trim(p_reference)),updated_at=now()
    where order_number=p_number and checkout_token=p_token and payment_method='easypaisa'
      and status='pending_payment' and payment_status='unpaid';
  return found;
end;
$$;
revoke all on function public.store_submit_payment_reference(text,text,text) from public,anon,authenticated;
grant execute on function public.store_submit_payment_reference(text,text,text) to service_role;

-- Admin must check the actual merchant account, amount and transaction ID first.
-- One transaction ID cannot be used to verify two orders.
create or replace function public.store_verify_prepaid(p_number text,p_reference text)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_order public.orders%rowtype;
begin
  if p_reference is null or trim(p_reference) !~ '^[A-Za-z0-9][A-Za-z0-9_/-]{2,79}$' then raise exception 'INVALID_REFERENCE'; end if;
  select * into v_order from public.orders where order_number=p_number for update;
  if not found or v_order.payment_method <> 'easypaisa' or v_order.status <> 'pending_payment' or v_order.payment_status <> 'unpaid' then return false; end if;
  update public.orders set payment_reference=upper(trim(p_reference)),payment_verified_at=now(),
    payment_status='paid',status='confirmed',updated_at=now() where id=v_order.id;
  insert into public.order_events(order_id,from_status,to_status,note)
    values(v_order.id,v_order.status,'confirmed','EasyPaisa payment manually verified by admin');
  return true;
end;
$$;
revoke all on function public.store_verify_prepaid(text,text) from public,anon,authenticated;
grant execute on function public.store_verify_prepaid(text,text) to service_role;

-- The storefront fails closed until this migration is present.
create or replace function public.store_prepaid_available()
returns boolean language sql stable security definer set search_path='' as $$
 select true;
$$;
revoke all on function public.store_prepaid_available() from public,anon,authenticated;
grant execute on function public.store_prepaid_available() to service_role;
notify pgrst, 'reload schema';
commit;
