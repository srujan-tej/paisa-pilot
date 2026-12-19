-- =============================================================================
-- OPTIONAL sample data for LOCAL DEVELOPMENT ONLY.
-- Never run this against your real account: it inserts illustrative transactions.
--
-- Usage (Supabase SQL editor or psql), after signing up once in the app:
--   1. Replace the email below with your *test* user's email.
--   2. Run the whole script.
-- The in-app Demo mode is the recommended way to explore sample data — it never touches the database.
-- =============================================================================
do $$
declare
  uid uuid := (select id from auth.users where email = 'test-user@example.com');
  bank uuid; cash uuid; card uuid;
  m date := date_trunc('month', current_date)::date;
begin
  if uid is null then raise exception 'Create a test user first and put its email in seed.sql'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  perform public.seed_starter_categories(null);

  insert into public.accounts (user_id, name, account_type, opening_balance_paise) values (uid, 'Sample Bank', 'bank', 5000000) returning id into bank;
  insert into public.accounts (user_id, name, account_type, opening_balance_paise) values (uid, 'Sample Cash', 'cash', 300000) returning id into cash;
  insert into public.accounts (user_id, name, account_type, opening_balance_paise) values (uid, 'Sample Card', 'credit_card', 0) returning id into card;

  insert into public.transactions (user_id, account_id, category_id, transaction_type, amount_paise, transaction_date, description)
  select uid, bank, c.id, 'income', 6500000, m, 'Salary (sample)' from public.categories c where c.user_id = uid and c.name = 'Salary';
  insert into public.transactions (user_id, account_id, category_id, transaction_type, amount_paise, transaction_date, description)
  select uid, v.acc, c.id, 'expense', v.amt, m + v.d, v.descr
  from (values (cash, 'Chicken', 15000, 1, 'Chicken (sample)'), (cash, 'Coffee', 8000, 2, 'Coffee (sample)'), (card, 'Fuel', 20000, 3, 'Petrol (sample)'),
               (bank, 'Groceries', 45000, 4, 'Groceries (sample)'), (cash, 'Eggs', 12000, 5, 'Eggs (sample)'), (card, 'Clothes', 120000, 6, 'Clothing (sample)'),
               (bank, 'Rent', 1500000, 2, 'Rent (sample)')) as v(acc, cname, amt, d, descr)
  join public.categories c on c.user_id = uid and c.name = v.cname;
  insert into public.transactions (user_id, account_id, transaction_type, amount_paise, transaction_date, transfer_to_account_id, description)
  values (uid, bank, 'transfer', 500000, m + 1, cash, 'ATM withdrawal (sample)');

  insert into public.budgets (user_id, category_id, period_start, period_end, limit_paise)
  select uid, c.id, m, (m + interval '1 month - 1 day')::date, v.lim
  from (values ('Eating Out', 200000), ('Chicken', 150000), ('Eggs', 60000), ('Coffee', 50000), ('Tea', 30000), ('Fuel', 250000), ('Groceries', 300000), ('Clothes', 150000)) as v(cname, lim)
  join public.categories c on c.user_id = uid and c.name = v.cname;
end $$;
