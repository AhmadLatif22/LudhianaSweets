-- READ-ONLY checkout diagnostic for the Supabase SQL Editor.
-- No customer data, coupon codes, inventory changes or order creation.
-- The five required objects must all be non-null and the grant must be true.
select
  to_regclass('public.storewide_discount') as storewide_discount_table,
  to_regclass('public.store_coupons') as coupon_table,
  to_regprocedure('public.store_price_cart(jsonb,text,boolean)') as pricing_function,
  to_regprocedure('public.store_quote(jsonb,text)') as quote_function,
  to_regprocedure('public.store_place_order(jsonb,jsonb,jsonb,text,uuid,integer,text)') as order_function,
  has_function_privilege(
    'service_role',to_regprocedure('public.store_quote(jsonb,text)')::oid,'EXECUTE'
  ) as service_role_can_quote;

-- Test one in-stock product with no coupon. Expect a JSON quote with items,
-- subtotal, shipping and total. If no row is returned, inventory is empty.
-- If a required object above is NULL or this fails with a missing object,
-- run sql/discounts-checkout.sql (after the original production schema).
with sample as (
  select pp.product_id,pp.weight
  from public.product_prices pp
  join public.products p on p.id=pp.product_id
  where pp.stock>0 and pp.price>=0
  order by case when p.name='Ludhiana Special Barfi' then 0 else 1 end,pp.id
  limit 1
)
select product_id,weight,public.store_quote(
  jsonb_build_array(jsonb_build_object('productId',product_id,'weight',weight,'quantity',1)),
  null::text
) as normal_cart_quote
from sample;
