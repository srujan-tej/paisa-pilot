-- =============================================================================
-- Paisa Pilot — Row Level Security, privileges, and server-side logic
-- =============================================================================

-- ---------------------------------------------------------------------------
-- RLS: a user can only ever see and change their own rows
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.accounts enable row level security;
alter table public.categories enable row level security;
alter table public.transactions enable row level security;
alter table public.budgets enable row level security;
alter table public.recurring_transactions enable row level security;
alter table public.notification_preferences enable row level security;
alter table public.notifications enable row level security;
alter table public.budget_alert_events enable row level security;
alter table public.push_subscriptions enable row level security;

-- profiles: keyed by id
create policy profiles_select on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy profiles_insert on public.profiles for insert to authenticated with check (id = (select auth.uid()));
create policy profiles_update on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- full CRUD on own rows
do $$
declare t text;
begin
  foreach t in array array['accounts', 'categories', 'transactions', 'budgets', 'recurring_transactions'] loop
    execute format('create policy %1$s_select on public.%1$s for select to authenticated using (user_id = (select auth.uid()))', t);
    execute format('create policy %1$s_insert on public.%1$s for insert to authenticated with check (user_id = (select auth.uid()))', t);
    execute format('create policy %1$s_update on public.%1$s for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    execute format('create policy %1$s_delete on public.%1$s for delete to authenticated using (user_id = (select auth.uid()))', t);
  end loop;
end
$$;

create policy notification_prefs_select on public.notification_preferences for select to authenticated using (user_id = (select auth.uid()));
create policy notification_prefs_insert on public.notification_preferences for insert to authenticated with check (user_id = (select auth.uid()));
create policy notification_prefs_update on public.notification_preferences for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- notifications are written by the server (triggers / functions); users read, mark read, delete
create policy notifications_select on public.notifications for select to authenticated using (user_id = (select auth.uid()));
create policy notifications_update on public.notifications for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy notifications_delete on public.notifications for delete to authenticated using (user_id = (select auth.uid()));

create policy alert_events_select on public.budget_alert_events for select to authenticated using (user_id = (select auth.uid()));

create policy push_select on public.push_subscriptions for select to authenticated using (user_id = (select auth.uid()));
create policy push_insert on public.push_subscriptions for insert to authenticated with check (user_id = (select auth.uid()));
create policy push_delete on public.push_subscriptions for delete to authenticated using (user_id = (select auth.uid()));

-- Users may only flip is_read on notifications
revoke update on public.notifications from authenticated;
grant update (is_read) on public.notifications to authenticated;

-- ---------------------------------------------------------------------------
-- Privileges (explicit, so it works whether or not the project auto-grants)
-- ---------------------------------------------------------------------------
grant usage on schema public to anon, authenticated;
revoke all on all tables in schema public from anon;
grant select, insert, update, delete on public.profiles, public.accounts, public.categories, public.transactions,
  public.budgets, public.recurring_transactions, public.notification_preferences, public.push_subscriptions to authenticated;
revoke delete on public.profiles from authenticated;
grant select, delete on public.notifications to authenticated;
grant select on public.budget_alert_events, public.account_balances to authenticated;

-- ---------------------------------------------------------------------------
-- New user bootstrap: profile + notification preferences
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, nullif(left(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', ''), 120), ''))
  on conflict (id) do nothing;
  insert into public.notification_preferences (user_id) values (new.id) on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Called by the client on first load in case the trigger was added after the user existed.
create or replace function public.ensure_profile()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Not authenticated'; end if;
  insert into public.profiles (id) values (uid) on conflict (id) do nothing;
  insert into public.notification_preferences (user_id) values (uid) on conflict (user_id) do nothing;
end;
$$;

-- ---------------------------------------------------------------------------
-- Starter categories (mirrors src/lib/finance/starterCategories.ts)
-- p_groups: names of top-level groups to create; null = all
-- ---------------------------------------------------------------------------
create or replace function public.seed_starter_categories(p_groups text[] default null)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  v_count integer := 0;
  r record;
  v_parent uuid;
begin
  if uid is null then raise exception 'Not authenticated'; end if;
  for r in
    select * from (values
      ('Food and Dining', null, 'utensils', '#e07a3f', 'expense', 0),
      ('Eating Out', 'Food and Dining', 'utensils', '#e07a3f', 'expense', 0),
      ('Restaurants', 'Food and Dining', 'utensils', '#e07a3f', 'expense', 1),
      ('Online Food Orders', 'Food and Dining', 'utensils', '#e07a3f', 'expense', 2),
      ('Chicken', 'Food and Dining', 'utensils', '#e07a3f', 'expense', 3),
      ('Eggs', 'Food and Dining', 'utensils', '#e07a3f', 'expense', 4),
      ('Groceries', 'Food and Dining', 'utensils', '#e07a3f', 'expense', 5),
      ('Fruits', 'Food and Dining', 'utensils', '#e07a3f', 'expense', 6),
      ('Vegetables', 'Food and Dining', 'utensils', '#e07a3f', 'expense', 7),
      ('Coffee', 'Food and Dining', 'utensils', '#e07a3f', 'expense', 8),
      ('Tea', 'Food and Dining', 'utensils', '#e07a3f', 'expense', 9),
      ('Snacks', 'Food and Dining', 'utensils', '#e07a3f', 'expense', 10),
      ('Beverages', 'Food and Dining', 'utensils', '#e07a3f', 'expense', 11),
      ('Other Food', 'Food and Dining', 'utensils', '#e07a3f', 'expense', 12),
      ('Transport', null, 'car', '#3b82c4', 'expense', 1),
      ('Fuel', 'Transport', 'car', '#3b82c4', 'expense', 0),
      ('Public Transport', 'Transport', 'car', '#3b82c4', 'expense', 1),
      ('Cab / Auto', 'Transport', 'car', '#3b82c4', 'expense', 2),
      ('Vehicle Maintenance', 'Transport', 'car', '#3b82c4', 'expense', 3),
      ('Parking', 'Transport', 'car', '#3b82c4', 'expense', 4),
      ('Tolls', 'Transport', 'car', '#3b82c4', 'expense', 5),
      ('Other Transport', 'Transport', 'car', '#3b82c4', 'expense', 6),
      ('Shopping', null, 'shopping-bag', '#b4569e', 'expense', 2),
      ('Clothes', 'Shopping', 'shopping-bag', '#b4569e', 'expense', 0),
      ('Shoes', 'Shopping', 'shopping-bag', '#b4569e', 'expense', 1),
      ('Accessories', 'Shopping', 'shopping-bag', '#b4569e', 'expense', 2),
      ('Electronics', 'Shopping', 'shopping-bag', '#b4569e', 'expense', 3),
      ('Personal Shopping', 'Shopping', 'shopping-bag', '#b4569e', 'expense', 4),
      ('Other Shopping', 'Shopping', 'shopping-bag', '#b4569e', 'expense', 5),
      ('Health and Fitness', null, 'heart-pulse', '#d6455d', 'expense', 3),
      ('Gym Membership', 'Health and Fitness', 'heart-pulse', '#d6455d', 'expense', 0),
      ('Supplements', 'Health and Fitness', 'heart-pulse', '#d6455d', 'expense', 1),
      ('Medicines', 'Health and Fitness', 'heart-pulse', '#d6455d', 'expense', 2),
      ('Medical Expenses', 'Health and Fitness', 'heart-pulse', '#d6455d', 'expense', 3),
      ('Sports Equipment', 'Health and Fitness', 'heart-pulse', '#d6455d', 'expense', 4),
      ('Fitness Activities', 'Health and Fitness', 'heart-pulse', '#d6455d', 'expense', 5),
      ('Home and Household', null, 'house', '#7a8b3c', 'expense', 4),
      ('Rent', 'Home and Household', 'house', '#7a8b3c', 'expense', 0),
      ('Electricity', 'Home and Household', 'house', '#7a8b3c', 'expense', 1),
      ('Internet', 'Home and Household', 'house', '#7a8b3c', 'expense', 2),
      ('Household Groceries', 'Home and Household', 'house', '#7a8b3c', 'expense', 3),
      ('Repairs', 'Home and Household', 'house', '#7a8b3c', 'expense', 4),
      ('Household Supplies', 'Home and Household', 'house', '#7a8b3c', 'expense', 5),
      ('Entertainment', null, 'clapperboard', '#7c5cc4', 'expense', 5),
      ('Movies', 'Entertainment', 'clapperboard', '#7c5cc4', 'expense', 0),
      ('Events', 'Entertainment', 'clapperboard', '#7c5cc4', 'expense', 1),
      ('Games', 'Entertainment', 'clapperboard', '#7c5cc4', 'expense', 2),
      ('Outings', 'Entertainment', 'clapperboard', '#7c5cc4', 'expense', 3),
      ('Subscriptions', 'Entertainment', 'clapperboard', '#7c5cc4', 'expense', 4),
      ('Personal', null, 'sparkles', '#c48a2c', 'expense', 6),
      ('Grooming', 'Personal', 'sparkles', '#c48a2c', 'expense', 0),
      ('Personal Care', 'Personal', 'sparkles', '#c48a2c', 'expense', 1),
      ('Haircut', 'Personal', 'sparkles', '#c48a2c', 'expense', 2),
      ('Skincare', 'Personal', 'sparkles', '#c48a2c', 'expense', 3),
      ('Gifts', 'Personal', 'sparkles', '#c48a2c', 'expense', 4),
      ('Travel', null, 'plane', '#2a9d8f', 'expense', 7),
      ('Accommodation', 'Travel', 'plane', '#2a9d8f', 'expense', 0),
      ('Flights', 'Travel', 'plane', '#2a9d8f', 'expense', 1),
      ('Trains', 'Travel', 'plane', '#2a9d8f', 'expense', 2),
      ('Food During Travel', 'Travel', 'plane', '#2a9d8f', 'expense', 3),
      ('Activities', 'Travel', 'plane', '#2a9d8f', 'expense', 4),
      ('Other Travel', 'Travel', 'plane', '#2a9d8f', 'expense', 5),
      ('Education and Career', null, 'graduation-cap', '#4f6bd8', 'expense', 8),
      ('Courses', 'Education and Career', 'graduation-cap', '#4f6bd8', 'expense', 0),
      ('Books', 'Education and Career', 'graduation-cap', '#4f6bd8', 'expense', 1),
      ('Software', 'Education and Career', 'graduation-cap', '#4f6bd8', 'expense', 2),
      ('Professional Expenses', 'Education and Career', 'graduation-cap', '#4f6bd8', 'expense', 3),
      ('Certifications', 'Education and Career', 'graduation-cap', '#4f6bd8', 'expense', 4),
      ('Financial', null, 'landmark', '#5b6573', 'expense', 9),
      ('Investments', 'Financial', 'landmark', '#5b6573', 'expense', 0),
      ('Insurance', 'Financial', 'landmark', '#5b6573', 'expense', 1),
      ('Loan Payments', 'Financial', 'landmark', '#5b6573', 'expense', 2),
      ('Bank Charges', 'Financial', 'landmark', '#5b6573', 'expense', 3),
      ('Taxes', 'Financial', 'landmark', '#5b6573', 'expense', 4),
      ('Other Financial Expenses', 'Financial', 'landmark', '#5b6573', 'expense', 5),
      ('Other', null, 'circle-ellipsis', '#8b8f98', 'expense', 10),
      ('Miscellaneous', 'Other', 'circle-ellipsis', '#8b8f98', 'expense', 0),
      ('Uncategorised', 'Other', 'circle-ellipsis', '#8b8f98', 'expense', 1),
      ('Income', null, 'wallet', '#2f9e6b', 'income', 11),
      ('Salary', 'Income', 'wallet', '#2f9e6b', 'income', 0),
      ('Freelance', 'Income', 'wallet', '#2f9e6b', 'income', 1),
      ('Business', 'Income', 'wallet', '#2f9e6b', 'income', 2),
      ('Interest', 'Income', 'wallet', '#2f9e6b', 'income', 3),
      ('Dividends', 'Income', 'wallet', '#2f9e6b', 'income', 4),
      ('Gifts Received', 'Income', 'wallet', '#2f9e6b', 'income', 5),
      ('Cashback', 'Income', 'wallet', '#2f9e6b', 'income', 6),
      ('Other Income', 'Income', 'wallet', '#2f9e6b', 'income', 7)
    ) as v(name, parent, icon, color, ctype, ord)
    where p_groups is null or coalesce(parent, name) = any (p_groups)
    order by (parent is not null), ord
  loop
    if r.parent is null then
      if not exists (select 1 from public.categories c where c.user_id = uid and c.parent_category_id is null and lower(c.name) = lower(r.name)) then
        insert into public.categories (user_id, name, icon, color, category_type, is_system, sort_order)
        values (uid, r.name, r.icon, r.color, r.ctype, true, r.ord);
        v_count := v_count + 1;
      end if;
    else
      select c.id into v_parent from public.categories c
      where c.user_id = uid and c.parent_category_id is null and lower(c.name) = lower(r.parent);
      if v_parent is not null and not exists (
        select 1 from public.categories c where c.user_id = uid and c.parent_category_id = v_parent and lower(c.name) = lower(r.name)
      ) then
        insert into public.categories (user_id, name, parent_category_id, icon, color, category_type, is_system, sort_order)
        values (uid, r.name, v_parent, r.icon, r.color, r.ctype, true, r.ord);
        v_count := v_count + 1;
      end if;
    end if;
  end loop;
  return v_count;
end;
$$;

-- ---------------------------------------------------------------------------
-- Budget maths in SQL (mirrors src/lib/finance/budgets.ts)
-- ---------------------------------------------------------------------------
create or replace function public.category_tree_ids(p_category uuid)
returns setof uuid
language sql
stable
set search_path = ''
as $$
  with recursive tree as (
    select id from public.categories where id = p_category
    union
    select c.id from public.categories c join tree t on c.parent_category_id = t.id
  )
  select id from tree;
$$;

-- net spending (expenses − refunds) in a category tree for a period
create or replace function public.budget_spent(p_user uuid, p_category uuid, p_from date, p_to date)
returns bigint
language sql
stable
set search_path = ''
as $$
  select coalesce(sum(case t.transaction_type when 'expense' then t.amount_paise when 'refund' then -t.amount_paise else 0 end), 0)::bigint
  from public.transactions t
  where t.user_id = p_user
    and t.transaction_date between p_from and p_to
    and t.transaction_type in ('expense', 'refund')
    and t.category_id in (select public.category_tree_ids(p_category));
$$;

-- limit + unused funds carried from the contiguous previous budget (chained while rollover is on)
create or replace function public.budget_effective_limit(p_budget_id uuid, p_depth integer default 0)
returns bigint
language plpgsql
stable
set search_path = ''
as $$
declare
  b public.budgets;
  prev public.budgets;
  v_prev_limit bigint;
  v_prev_spent bigint;
begin
  select * into b from public.budgets where id = p_budget_id;
  if not found then return 0; end if;
  if not b.rollover_enabled or p_depth > 36 then return b.limit_paise; end if;
  select * into prev from public.budgets
   where user_id = b.user_id and category_id = b.category_id and period_end = b.period_start - 1;
  if not found or not prev.rollover_enabled or prev.is_paused then return b.limit_paise; end if;
  v_prev_limit := public.budget_effective_limit(prev.id, p_depth + 1);
  v_prev_spent := public.budget_spent(prev.user_id, prev.category_id, prev.period_start, prev.period_end);
  return b.limit_paise + greatest(0, v_prev_limit - v_prev_spent);
end;
$$;

-- ₹ with Indian digit grouping, e.g. 12500050 -> ₹1,25,000.50
create or replace function public.format_inr(p_paise bigint)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_abs bigint := abs(p_paise);
  v_r text := (v_abs / 100)::text;
  v_p integer := (v_abs % 100)::integer;
  v_out text;
begin
  if length(v_r) > 3 then
    v_out := regexp_replace(left(v_r, length(v_r) - 3), '(\d)(?=(\d\d)+$)', '\1,', 'g') || ',' || right(v_r, 3);
  else
    v_out := v_r;
  end if;
  return case when p_paise < 0 then '-' else '' end || '₹' || v_out || case when v_p <> 0 then '.' || lpad(v_p::text, 2, '0') else '' end;
end;
$$;

-- ---------------------------------------------------------------------------
-- Budget threshold alerts. Fires each threshold once per budget period.
-- If one change crosses several thresholds, all are recorded and only the highest is notified.
-- 101 = overspending (spent strictly more than the limit).
-- ---------------------------------------------------------------------------
create or replace function public.evaluate_budget_alerts(p_user uuid, p_dates date[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  prefs public.notification_preferences;
  b public.budgets;
  v_limit bigint;
  v_spent bigint;
  v_util numeric;
  v_t integer;
  v_rows integer;
  v_notify integer;
  v_cat text;
  v_title text;
  v_msg text;
  v_type text;
  v_created integer := 0;
begin
  select * into prefs from public.notification_preferences where user_id = p_user;
  for b in
    select distinct bu.* from public.budgets bu
    where bu.user_id = p_user and not bu.is_paused
      and exists (select 1 from unnest(p_dates) d where d between bu.period_start and bu.period_end)
  loop
    v_limit := public.budget_effective_limit(b.id);
    if v_limit <= 0 then continue; end if;
    v_spent := public.budget_spent(b.user_id, b.category_id, b.period_start, b.period_end);
    v_util := round(v_spent * 1000.0 / v_limit) / 10;
    v_notify := null;

    for v_t in
      select distinct x from unnest(coalesce(prefs.alert_thresholds, '{50,70,85,100}'::integer[])) x
      where x between 1 and 100 order by x
    loop
      if v_util >= v_t then
        insert into public.budget_alert_events (user_id, budget_id, threshold_percentage)
        values (b.user_id, b.id, v_t) on conflict (budget_id, threshold_percentage) do nothing;
        get diagnostics v_rows = row_count;
        if v_rows > 0 then v_notify := v_t; end if;
      end if;
    end loop;

    if v_spent > v_limit then
      insert into public.budget_alert_events (user_id, budget_id, threshold_percentage)
      values (b.user_id, b.id, 101) on conflict (budget_id, threshold_percentage) do nothing;
      get diagnostics v_rows = row_count;
      if v_rows > 0 then v_notify := 101; end if;
    end if;

    if v_notify is not null and coalesce(prefs.in_app_enabled, true) then
      select name into v_cat from public.categories where id = b.category_id;
      if v_notify = 101 then
        v_type := 'budget_exceeded';
        v_title := v_cat || ': budget exceeded';
        v_msg := 'You''ve spent ' || public.format_inr(v_spent) || ' of ' || public.format_inr(v_limit) || ' — '
                 || public.format_inr(v_spent - v_limit) || ' over your limit.';
      elsif v_notify >= 100 then
        v_type := 'budget_threshold';
        v_title := v_cat || ': budget exhausted';
        v_msg := 'You''ve used your full ' || public.format_inr(v_limit) || ' budget.';
      else
        v_type := 'budget_threshold';
        v_title := v_cat || ': ' || v_notify || '% used';
        v_msg := case when v_notify >= 85 then 'Strong warning' when v_notify >= 70 then 'Approaching limit' else 'Heads up' end
                 || ' — ' || public.format_inr(v_spent) || ' of ' || public.format_inr(v_limit) || ' spent this period.';
      end if;
      insert into public.notifications (user_id, category_id, budget_id, notification_type, title, message, threshold_percentage, dedupe_key)
      values (b.user_id, b.category_id, b.id, v_type, v_title, v_msg, v_notify, 'budget:' || b.id || ':' || v_notify)
      on conflict (user_id, dedupe_key) do nothing;
      v_created := v_created + 1;
    end if;
  end loop;
  return v_created;
end;
$$;
revoke all on function public.evaluate_budget_alerts(uuid, date[]) from public, anon, authenticated;

-- Statement-level triggers (one evaluation per affected user/date set, efficient for bulk imports)
create or replace function public.tg_tx_alerts_ins()
returns trigger language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in select user_id, array_agg(distinct transaction_date) ds from new_rows
           where transaction_type in ('expense', 'refund') group by user_id loop
    perform public.evaluate_budget_alerts(r.user_id, r.ds);
  end loop;
  return null;
end;
$$;
create or replace function public.tg_tx_alerts_upd()
returns trigger language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in select user_id, array_agg(distinct d) ds from (
             select user_id, transaction_date d from new_rows where transaction_type in ('expense', 'refund')
             union all
             select user_id, transaction_date d from old_rows where transaction_type in ('expense', 'refund')
           ) x group by user_id loop
    perform public.evaluate_budget_alerts(r.user_id, r.ds);
  end loop;
  return null;
end;
$$;
create trigger transactions_alerts_ins after insert on public.transactions
  referencing new table as new_rows for each statement execute function public.tg_tx_alerts_ins();
create trigger transactions_alerts_upd after update on public.transactions
  referencing new table as new_rows old table as old_rows for each statement execute function public.tg_tx_alerts_upd();
-- Deletions only lower spending, so they can never cross a threshold upward: no trigger needed.

create or replace function public.tg_budget_alerts()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.evaluate_budget_alerts(new.user_id, array[new.period_start]);
  return null;
end;
$$;
create trigger budgets_alerts after insert or update of limit_paise, is_paused, rollover_enabled on public.budgets
  for each row execute function public.tg_budget_alerts();

revoke all on function public.tg_tx_alerts_ins() from public, anon, authenticated;
revoke all on function public.tg_tx_alerts_upd() from public, anon, authenticated;
revoke all on function public.tg_budget_alerts() from public, anon, authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Recurring: post or skip one occurrence atomically. Safe to call from several
-- devices at once — only the first call for a given due date creates a transaction.
-- ---------------------------------------------------------------------------
create or replace function public.next_occurrence(p_date date, p_frequency text, p_interval integer)
returns date
language sql
immutable
set search_path = ''
as $$
  select case p_frequency
    when 'daily' then p_date + p_interval
    when 'weekly' then p_date + 7 * p_interval
    when 'monthly' then (p_date + make_interval(months => p_interval))::date
    when 'yearly' then (p_date + make_interval(years => p_interval))::date
  end;
$$;

create or replace function public.post_recurring(p_recurring_id uuid, p_due date, p_skip boolean default false)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  r public.recurring_transactions;
  v_id uuid;
  v_next date;
begin
  select * into r from public.recurring_transactions
   where id = p_recurring_id and user_id = auth.uid()
   for update;
  if not found then raise exception 'Recurring schedule not found'; end if;
  if r.next_due_date <> p_due then
    return null; -- already handled (e.g. on another device)
  end if;
  if not p_skip then
    insert into public.transactions (user_id, account_id, category_id, transaction_type, amount_paise, transaction_date,
                                     merchant, description, recurring_id, recurring_occurrence)
    values (r.user_id, r.account_id, r.category_id, r.transaction_type, r.amount_paise, p_due,
            r.merchant, r.description, r.id, p_due)
    on conflict (recurring_id, recurring_occurrence) do nothing
    returning id into v_id;
  end if;
  v_next := public.next_occurrence(p_due, r.frequency, r.interval_count);
  update public.recurring_transactions
     set next_due_date = v_next,
         is_active = case when r.end_date is not null and v_next > r.end_date then false else is_active end
   where id = r.id;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Delete all of the caller's financial data (keeps the login; see the
-- delete-account Edge Function to remove the login itself)
-- ---------------------------------------------------------------------------
create or replace function public.delete_my_data()
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Not authenticated'; end if;
  delete from public.notifications where user_id = uid;
  delete from public.transactions where user_id = uid;
  delete from public.budgets where user_id = uid;
  delete from public.recurring_transactions where user_id = uid;
  delete from public.categories where user_id = uid;
  update public.profiles set default_account_id = null, onboarding_completed = false, allowance_category_ids = null where id = uid;
  delete from public.accounts where user_id = uid;
  delete from public.push_subscriptions where user_id = uid;
end;
$$;

revoke all on function public.post_recurring(uuid, date, boolean) from public, anon;
revoke all on function public.delete_my_data() from public, anon;
revoke all on function public.seed_starter_categories(text[]) from public, anon;
revoke all on function public.ensure_profile() from public, anon;
grant execute on function public.post_recurring(uuid, date, boolean), public.delete_my_data(),
  public.seed_starter_categories(text[]), public.ensure_profile() to authenticated;

-- ---------------------------------------------------------------------------
-- Realtime (cross-device sync). Ignored if the publication does not exist.
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['transactions', 'notifications', 'budgets', 'accounts', 'categories'] loop
      begin
        execute format('alter publication supabase_realtime add table public.%I', t);
      exception when duplicate_object then null;
      end;
    end loop;
  end if;
end
$$;
