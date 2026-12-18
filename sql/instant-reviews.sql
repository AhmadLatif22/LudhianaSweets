-- Run ONCE in the Supabase SQL Editor after the existing production schema.
-- Safe to rerun. IMPORTANT: every previously unpublished review is made public.
-- Review any old pending feedback before running this migration.
-- No order, payment, coupon, shipping or WhatsApp configuration is modified.
begin;

do $$
begin
  if to_regclass('public.reviews') is null
     or to_regclass('public.products') is null
     or to_regprocedure('public.is_store_admin()') is null then
    raise exception 'The reviews, products and production admin allowlist must exist first.';
  end if;
end;
$$;

alter table public.reviews enable row level security;
alter table public.reviews alter column approved set default true;

-- Replace old review-specific moderation policies, including any broad
-- authenticated-user policies left from the initial reviews schema.
do $$
declare p record;
begin
  for p in select policyname from pg_catalog.pg_policies
           where schemaname = 'public' and tablename = 'reviews'
  loop
    execute format('drop policy %I on public.reviews', p.policyname);
  end loop;
end;
$$;

-- Keep the legacy approved column for compatibility with storefront reads.
-- All existing reviews, including the old approval queue, become public.
update public.reviews set approved = true where approved is distinct from true;

-- Customers can insert valid reviews but cannot change or delete any review.
-- Do not permit public clients to supply IDs, timestamps or arbitrary photos.
revoke all on table public.reviews from public, anon, authenticated;
grant select on table public.reviews to anon, authenticated;
grant insert (product_id, name, rating, comment, approved, source)
  on public.reviews to anon, authenticated;
grant delete on table public.reviews to authenticated;

create policy "Anyone can read published reviews"
  on public.reviews for select to anon, authenticated
  using (approved is true);

create policy "Customers can publish reviews directly"
  on public.reviews for insert to anon, authenticated
  with check (
    approved is true
    and source = 'customer'
    and photo_url is null
    and rating between 1 and 5
    and char_length(btrim(name)) between 2 and 100
    and char_length(btrim(comment)) between 10 and 2000
    and exists (
      select 1 from public.products p where p.id = reviews.product_id
    )
  );

create policy "Store admins can delete reviews"
  on public.reviews for delete to authenticated
  using ((select public.is_store_admin()));

create index if not exists reviews_public_recent_idx
  on public.reviews (created_at desc, id desc) where approved is true;
create index if not exists reviews_public_product_idx
  on public.reviews (product_id, created_at desc, id desc) where approved is true;

-- Update product ratings in the same transaction as review publication/deletion.
-- A SECURITY DEFINER trigger performs the narrowly scoped product update without
-- giving customers permission to edit product prices, stock, or other fields.
create or replace function public.store_sync_review_rating()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ids text[];
  v_pid text;
  v_count integer;
  v_avg numeric;
begin
  if tg_op = 'INSERT' then
    v_ids := array[new.product_id];
  elsif tg_op = 'DELETE' then
    v_ids := array[old.product_id];
  else
    v_ids := array[old.product_id, new.product_id];
  end if;

  for v_pid in select distinct u.id from pg_catalog.unnest(v_ids) as u(id) order by u.id
  loop
    -- Serialize changes for the same product before recalculating its aggregate.
    perform 1 from public.products where id = v_pid for update;
    if found then
      select count(*)::integer, coalesce(round(avg(r.rating), 1), 0)
        into v_count, v_avg
        from public.reviews r
        where r.product_id = v_pid and r.approved is true;
      update public.products set review_count = v_count, rating = v_avg
        where id = v_pid;
    end if;
  end loop;
  return null;
end;
$$;

revoke all on function public.store_sync_review_rating() from public, anon, authenticated;
drop trigger if exists store_review_rating_sync on public.reviews;
create trigger store_review_rating_sync
after insert or update or delete on public.reviews
for each row execute function public.store_sync_review_rating();

-- Recompute the current catalogue, including products that have zero reviews.
update public.products p
set review_count = (
      select count(*)::integer from public.reviews r
      where r.product_id = p.id and r.approved is true
    ),
    rating = (
      select coalesce(round(avg(r.rating), 1), 0) from public.reviews r
      where r.product_id = p.id and r.approved is true
    );

do $$
begin
  if exists (select 1 from pg_catalog.pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_catalog.pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'reviews'
     ) then
    alter publication supabase_realtime add table public.reviews;
  end if;
end;
$$;

notify pgrst, 'reload schema';
commit;
