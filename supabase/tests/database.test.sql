-- =============================================================================
-- Database tests: bootstrap, accounting, constraints, RLS isolation, alerts, recurring.
-- Run with: npm run test:db  (local throwaway Postgres; never against production)
-- =============================================================================
\set ON_ERROR_STOP 1
\pset tuples_only on
\set A '''aaaaaaaa-0000-0000-0000-000000000001'''
\set B '''bbbbbbbb-0000-0000-0000-000000000002'''

insert into auth.users (id, email, raw_user_meta_data) values
  (:A, 'a@example.com', '{"full_name":"Asha"}'),
  (:B, 'b@example.com', '{}');

do $$ begin
  assert (select count(*) from public.profiles) = 2, 'profiles are created by trigger';
  assert (select full_name from public.profiles where id = 'aaaaaaaa-0000-0000-0000-000000000001') = 'Asha', 'name copied from metadata';
  assert (select count(*) from public.notification_preferences) = 2, 'notification prefs created';
  assert public.format_inr(12500050) = '₹1,25,000.50', 'format_inr lakh grouping: ' || public.format_inr(12500050);
  assert public.format_inr(100000000) = '₹10,00,000', 'format_inr ten lakh';
  assert public.format_inr(-25000) = '-₹250', 'format_inr negative';
  assert public.next_occurrence('2028-01-31', 'monthly', 1) = '2028-02-29', 'leap-year month clamp';
  assert public.next_occurrence('2027-01-31', 'monthly', 1) = '2027-02-28', 'non-leap month clamp';
  raise notice 'ok: bootstrap & helpers';
end $$;

-- ---------------------------------------------------------------------------
-- Act as user A
-- ---------------------------------------------------------------------------
set role authenticated;
select null from set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', false);

do $$
declare n integer;
begin
  n := public.seed_starter_categories();
  assert n = 87, 'seeded all starter categories, got ' || n;
  n := public.seed_starter_categories();
  assert n = 0, 'seeding is idempotent';
  assert (select count(*) from public.categories where parent_category_id is null) = 12, 'twelve groups';
  raise notice 'ok: starter categories';
end $$;

insert into public.accounts (id, name, account_type, opening_balance_paise) values
  ('a0000000-0000-0000-0000-00000000000b', 'Bank Account', 'bank', 2000000),
  ('a0000000-0000-0000-0000-00000000000c', 'Cash', 'cash', 100000),
  ('a0000000-0000-0000-0000-0000000000cc', 'Credit Card', 'credit_card', 0);

-- Transfer ₹5,000 bank -> cash
insert into public.transactions (account_id, transaction_type, amount_paise, transaction_date, transfer_to_account_id)
values ('a0000000-0000-0000-0000-00000000000b', 'transfer', 500000, current_date, 'a0000000-0000-0000-0000-00000000000c');

do $$ begin
  assert (select balance_paise from public.account_balances where account_id = 'a0000000-0000-0000-0000-00000000000b') = 1500000, 'bank decreased by 5000';
  assert (select balance_paise from public.account_balances where account_id = 'a0000000-0000-0000-0000-00000000000c') = 600000, 'cash increased by 5000';
  assert (select transfer_from_account_id from public.transactions where transaction_type = 'transfer' limit 1) = 'a0000000-0000-0000-0000-00000000000b', 'from-account normalised';
  raise notice 'ok: transfer';
end $$;

-- Credit card: ₹1,000 purchase, then pay ₹1,000 from bank
insert into public.transactions (account_id, category_id, transaction_type, amount_paise, transaction_date, description)
select 'a0000000-0000-0000-0000-0000000000cc', id, 'expense', 100000, current_date, 'Shoes'
from public.categories where name = 'Shoes';

do $$ begin
  assert (select balance_paise from public.account_balances where account_id = 'a0000000-0000-0000-0000-0000000000cc') = 100000, 'card owes 1000';
  assert (select is_liability from public.account_balances where account_id = 'a0000000-0000-0000-0000-0000000000cc'), 'card is a liability';
  assert (select net_value_paise from public.account_balances where account_id = 'a0000000-0000-0000-0000-0000000000cc') = -100000, 'card net value negative';
end $$;

insert into public.transactions (account_id, transaction_type, amount_paise, transaction_date, transfer_to_account_id, description)
values ('a0000000-0000-0000-0000-00000000000b', 'transfer', 100000, current_date, 'a0000000-0000-0000-0000-0000000000cc', 'Card bill');

do $$ begin
  assert (select balance_paise from public.account_balances where account_id = 'a0000000-0000-0000-0000-00000000000b') = 1400000, 'bank paid 1000';
  assert (select balance_paise from public.account_balances where account_id = 'a0000000-0000-0000-0000-0000000000cc') = 0, 'card cleared';
  assert (select sum(amount_paise) from public.transactions where transaction_type = 'expense') = 100000, 'only one expense recorded';
  raise notice 'ok: credit card purchase and payment';
end $$;

-- ---------------------------------------------------------------------------
-- Constraints
-- ---------------------------------------------------------------------------
do $$
declare failed boolean;
begin
  failed := false;
  begin
    insert into public.transactions (account_id, transaction_type, amount_paise, transaction_date)
    values ('a0000000-0000-0000-0000-00000000000b', 'expense', -100, current_date);
  exception when check_violation then failed := true; end;
  assert failed, 'negative expense rejected';

  failed := false;
  begin
    insert into public.transactions (account_id, transaction_type, amount_paise, transaction_date, transfer_to_account_id)
    values ('a0000000-0000-0000-0000-00000000000b', 'transfer', 100, current_date, 'a0000000-0000-0000-0000-00000000000b');
  exception when check_violation then failed := true; end;
  assert failed, 'transfer to same account rejected';

  failed := false;
  begin
    insert into public.transactions (account_id, transaction_type, amount_paise, transaction_date)
    values ('a0000000-0000-0000-0000-00000000000b', 'transfer', 100, current_date);
  exception when check_violation then failed := true; end;
  assert failed, 'transfer without destination rejected';

  failed := false;
  begin
    delete from public.categories where name = 'Shoes';
  exception when foreign_key_violation then failed := true; end;
  assert failed, 'category with transactions cannot be deleted';

  failed := false;
  begin
    delete from public.accounts where name = 'Credit Card';
  exception when foreign_key_violation then failed := true; end;
  assert failed, 'account with transactions cannot be deleted';
  raise notice 'ok: constraints';
end $$;

-- Optimistic concurrency: version increments on every update
do $$
declare v1 integer; v2 integer; tid uuid;
begin
  select t.id, t.version into tid, v1 from public.transactions t where description = 'Shoes';
  update public.transactions set notes = 'blue' where id = tid and version = v1;
  select version into v2 from public.transactions t where t.id = tid;
  assert v2 = v1 + 1, 'version incremented';
  update public.transactions set notes = 'stale' where id = tid and version = v1; -- stale write matches nothing
  assert (select notes from public.transactions t where t.id = tid) = 'blue', 'stale write ignored';
  raise notice 'ok: optimistic concurrency';
end $$;

-- ---------------------------------------------------------------------------
-- Budget alerts: Eating Out ₹2,000
-- ---------------------------------------------------------------------------
insert into public.budgets (id, category_id, period_start, period_end, limit_paise)
select 'b0000000-0000-0000-0000-000000000001', id, date_trunc('month', current_date)::date,
       (date_trunc('month', current_date) + interval '1 month - 1 day')::date, 200000
from public.categories where name = 'Eating Out';

create temp table eo as select id from public.categories where name = 'Eating Out';

insert into public.transactions (account_id, category_id, transaction_type, amount_paise, transaction_date)
select 'a0000000-0000-0000-0000-00000000000c', id, 'expense', 90000, date_trunc('month', current_date)::date from eo; -- 45%
do $$ begin assert (select count(*) from public.notifications) = 0, 'no alert at 45%'; end $$;

insert into public.transactions (account_id, category_id, transaction_type, amount_paise, transaction_date)
select 'a0000000-0000-0000-0000-00000000000c', id, 'expense', 10000, date_trunc('month', current_date)::date from eo; -- 50%
insert into public.transactions (account_id, category_id, transaction_type, amount_paise, transaction_date)
select 'a0000000-0000-0000-0000-00000000000c', id, 'expense', 5000, date_trunc('month', current_date)::date from eo; -- 52.5%
do $$ begin
  assert (select count(*) from public.notifications) = 1, '50% fires once';
  assert (select threshold_percentage from public.notifications) = 50, 'threshold 50 recorded';
end $$;

insert into public.transactions (account_id, category_id, transaction_type, amount_paise, transaction_date)
select 'a0000000-0000-0000-0000-00000000000c', id, 'expense', 35000, date_trunc('month', current_date)::date from eo; -- 70%
insert into public.transactions (account_id, category_id, transaction_type, amount_paise, transaction_date)
select 'a0000000-0000-0000-0000-00000000000c', id, 'expense', 30000, date_trunc('month', current_date)::date from eo; -- 85%
do $$ begin
  assert (select array_agg(threshold_percentage order by threshold_percentage) from public.notifications) = '{50,70,85}', '70 and 85 fire';
end $$;

-- One big expense jumps from 85% to 112.5%: record 100 and 101, notify only overspending
insert into public.transactions (account_id, category_id, transaction_type, amount_paise, transaction_date)
select 'a0000000-0000-0000-0000-00000000000c', id, 'expense', 55000, date_trunc('month', current_date)::date from eo;
do $$ begin
  assert (select array_agg(threshold_percentage order by threshold_percentage) from public.budget_alert_events) = '{50,70,85,100,101}', 'all crossed thresholds recorded';
  assert (select count(*) from public.notifications) = 4, 'only one new notification for a multi-threshold jump';
  assert (select message from public.notifications where threshold_percentage = 101) like '%₹2,250 of ₹2,000 — ₹250 over%', 'overspend message: '
    || (select message from public.notifications where threshold_percentage = 101);
  assert (select public.budget_spent(user_id, category_id, period_start, period_end) from public.budgets) = 225000, 'spent ₹2,250';
end $$;

-- Further spending and edits never re-notify
insert into public.transactions (account_id, category_id, transaction_type, amount_paise, transaction_date)
select 'a0000000-0000-0000-0000-00000000000c', id, 'expense', 10000, date_trunc('month', current_date)::date from eo;
update public.budgets set limit_paise = 210000;
do $$ begin
  assert (select count(*) from public.notifications) = 4, 'no repeat notifications';
  raise notice 'ok: budget threshold alerts';
end $$;

-- Refunds reduce budget spending
insert into public.transactions (account_id, category_id, transaction_type, amount_paise, transaction_date)
select 'a0000000-0000-0000-0000-00000000000c', id, 'refund', 35000, date_trunc('month', current_date)::date from eo;
do $$ begin
  assert (select public.budget_spent(user_id, category_id, period_start, period_end) from public.budgets) = 200000, 'refund reduced spending';
  raise notice 'ok: refunds';
end $$;

-- Rollover: unused funds of a contiguous previous month carry over
insert into public.budgets (category_id, period_start, period_end, limit_paise, rollover_enabled)
select id, date_trunc('month', current_date - interval '1 month')::date, (date_trunc('month', current_date) - interval '1 day')::date, 100000, true
from public.categories where name = 'Coffee';
insert into public.budgets (id, category_id, period_start, period_end, limit_paise, rollover_enabled)
select 'b0000000-0000-0000-0000-0000000000c0', id, date_trunc('month', current_date)::date, (date_trunc('month', current_date) + interval '1 month - 1 day')::date, 100000, true
from public.categories where name = 'Coffee';
insert into public.transactions (account_id, category_id, transaction_type, amount_paise, transaction_date)
select 'a0000000-0000-0000-0000-00000000000c', id, 'expense', 40000, date_trunc('month', current_date - interval '1 month')::date
from public.categories where name = 'Coffee';
do $$ begin
  assert public.budget_effective_limit('b0000000-0000-0000-0000-0000000000c0') = 160000, 'rollover adds ₹600 unused';
  raise notice 'ok: rollover';
end $$;

-- ---------------------------------------------------------------------------
-- Recurring: posting is idempotent across devices
-- ---------------------------------------------------------------------------
insert into public.recurring_transactions (id, account_id, category_id, amount_paise, transaction_type, description, frequency, next_due_date)
select 'c0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-00000000000b', id, 129900, 'expense', 'Gym', 'monthly', '2028-01-31'
from public.categories where name = 'Gym Membership';

do $$
declare first uuid; second uuid;
begin
  first := public.post_recurring('c0000000-0000-0000-0000-000000000001', '2028-01-31');
  second := public.post_recurring('c0000000-0000-0000-0000-000000000001', '2028-01-31'); -- e.g. second device
  assert first is not null, 'first post creates a transaction';
  assert second is null, 'second post is a no-op';
  assert (select count(*) from public.transactions where recurring_id = 'c0000000-0000-0000-0000-000000000001') = 1, 'no duplicate recurring transaction';
  assert (select next_due_date from public.recurring_transactions) = '2028-02-29', 'advanced with leap-year clamp';
  perform public.post_recurring('c0000000-0000-0000-0000-000000000001', '2028-02-29', true);
  assert (select count(*) from public.transactions where recurring_id = 'c0000000-0000-0000-0000-000000000001') = 1, 'skip creates nothing';
  assert (select next_due_date from public.recurring_transactions) = '2028-03-29', 'skip advances';
  delete from public.recurring_transactions where id = 'c0000000-0000-0000-0000-000000000001';
  assert (select count(*) from public.transactions where description = 'Gym' and recurring_id is null and recurring_occurrence is null) = 1,
    'history kept when schedule deleted';
  raise notice 'ok: recurring';
end $$;

-- ---------------------------------------------------------------------------
-- RLS isolation: act as user B
-- ---------------------------------------------------------------------------
select null from set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', false);

do $$
declare failed boolean; n integer;
begin
  assert (select count(*) from public.transactions) = 0, 'B cannot read A transactions';
  assert (select count(*) from public.accounts) = 0, 'B cannot read A accounts';
  assert (select count(*) from public.categories) = 0, 'B cannot read A categories';
  assert (select count(*) from public.budgets) = 0, 'B cannot read A budgets';
  assert (select count(*) from public.notifications) = 0, 'B cannot read A notifications';
  assert (select count(*) from public.budget_alert_events) = 0, 'B cannot read A alert events';
  assert (select count(*) from public.account_balances) = 0, 'B cannot read A balances via the view';
  assert (select count(*) from public.profiles) = 1, 'B sees only own profile';

  update public.transactions set amount_paise = 1 where true;
  get diagnostics n = row_count;
  assert n = 0, 'B cannot update A transactions';
  delete from public.accounts where true;
  get diagnostics n = row_count;
  assert n = 0, 'B cannot delete A accounts';

  failed := false;
  begin
    insert into public.accounts (user_id, name, account_type) values ('aaaaaaaa-0000-0000-0000-000000000001', 'Sneaky', 'cash');
  exception when insufficient_privilege then failed := true; end;
  assert failed, 'B cannot insert rows owned by A';

  insert into public.accounts (id, name, account_type) values ('b0000000-0000-0000-0000-0000000000bb', 'B Cash', 'cash');
  failed := false;
  begin
    -- B tries to attach a transaction to A's account
    insert into public.transactions (account_id, transaction_type, amount_paise, transaction_date)
    values ('a0000000-0000-0000-0000-00000000000b', 'income', 100, current_date);
  exception when foreign_key_violation then failed := true; end;
  assert failed, 'B cannot reference A account';

  failed := false;
  begin
    insert into public.transactions (account_id, transaction_type, amount_paise, transaction_date, transfer_to_account_id)
    values ('b0000000-0000-0000-0000-0000000000bb', 'transfer', 100, current_date, 'a0000000-0000-0000-0000-00000000000b');
  exception when foreign_key_violation then failed := true; end;
  assert failed, 'B cannot transfer into A account';

  failed := false;
  begin
    perform public.evaluate_budget_alerts('aaaaaaaa-0000-0000-0000-000000000001', array[current_date]);
  exception when insufficient_privilege then failed := true; end;
  assert failed, 'B cannot call internal alert function';

  failed := false;
  begin
    insert into public.notifications (notification_type, title, message) values ('system', 'x', 'y');
  exception when insufficient_privilege then failed := true; end;
  assert failed, 'clients cannot forge notifications';

  failed := false;
  begin
    perform public.post_recurring('c0000000-0000-0000-0000-000000000001', '2028-03-29');
  exception when others then failed := true; end;
  assert failed, 'B cannot post A recurring schedule';

  perform public.delete_my_data();
  raise notice 'ok: RLS isolation';
end $$;

-- A's data must be intact after B deletes "their" data
select null from set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', false);
do $$ begin
  assert (select count(*) from public.transactions) > 5, 'A data untouched by B delete_my_data';
end $$;

-- Anonymous users see nothing
reset role;
set role anon;
do $$
declare failed boolean := false;
begin
  begin
    perform count(*) from public.transactions;
  exception when insufficient_privilege then failed := true; end;
  assert failed, 'anon has no table access';
  raise notice 'ok: anon locked out';
end $$;
reset role;

-- A deletes all data
set role authenticated;
select null from set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', false);
select public.delete_my_data();
do $$ begin
  assert (select count(*) from public.transactions) = 0 and (select count(*) from public.categories) = 0 and (select count(*) from public.accounts) = 0, 'delete_my_data wipes own data';
  raise notice 'ok: delete_my_data';
end $$;
reset role;
