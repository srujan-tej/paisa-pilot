-- =============================================================================
-- Paisa Pilot — core schema
-- Money is stored as bigint paise. Calendar dates are `date` in the user's timezone.
-- Every user-owned table has user_id (default auth.uid()) and RLS (see next migration).
-- =============================================================================

create schema if not exists extensions;
create extension if not exists pg_trgm with schema extensions;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' and to_jsonb(new) ? 'version' then
    new.version := old.version + 1;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- profiles (1:1 with auth.users)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text check (char_length(full_name) <= 120),
  currency text not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  timezone text not null default 'Asia/Kolkata' check (char_length(timezone) between 1 and 64),
  date_format text not null default 'dd MMM yyyy' check (date_format in ('dd MMM yyyy', 'dd/MM/yyyy', 'yyyy-MM-dd')),
  default_account_id uuid,
  onboarding_completed boolean not null default false,
  monthly_report_reminder boolean not null default true,
  allowance_category_ids uuid[],
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- accounts
-- ---------------------------------------------------------------------------
create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 80),
  account_type text not null check (account_type in ('cash', 'bank', 'upi', 'savings', 'credit_card', 'other')),
  -- natural sign: money held for assets, amount owed for liabilities (credit cards)
  opening_balance_paise bigint not null default 0,
  currency text not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  description text check (char_length(description) <= 500),
  include_in_net_worth boolean not null default true,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);
create index accounts_user_idx on public.accounts (user_id, sort_order);
create unique index accounts_user_name_active_uq on public.accounts (user_id, lower(name)) where is_active;

alter table public.profiles
  add constraint profiles_default_account_fk
  foreign key (default_account_id, id) references public.accounts (id, user_id) on delete set null (default_account_id);

-- ---------------------------------------------------------------------------
-- categories (parent/child)
-- ---------------------------------------------------------------------------
create table public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 60),
  parent_category_id uuid,
  icon text not null default 'tag' check (char_length(icon) <= 40),
  color text not null default '#8b8f98' check (color ~ '^#[0-9a-fA-F]{6}$'),
  category_type text not null default 'expense' check (category_type in ('expense', 'income')),
  is_system boolean not null default false,
  is_archived boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  check (parent_category_id is distinct from id),
  -- parent must belong to the same user
  -- NO ACTION (checked at end of statement) so a whole tree can be deleted in one statement
  foreign key (parent_category_id, user_id) references public.categories (id, user_id) on delete no action
);
create index categories_user_idx on public.categories (user_id, parent_category_id, sort_order);
create unique index categories_user_parent_name_uq
  on public.categories (user_id, coalesce(parent_category_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name));

-- ---------------------------------------------------------------------------
-- recurring_transactions (declared before transactions for the FK)
-- ---------------------------------------------------------------------------
create table public.recurring_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  account_id uuid not null,
  category_id uuid,
  amount_paise bigint not null check (amount_paise > 0),
  transaction_type text not null check (transaction_type in ('expense', 'income')),
  description text not null check (char_length(trim(description)) between 1 and 200),
  merchant text check (char_length(merchant) <= 120),
  frequency text not null check (frequency in ('daily', 'weekly', 'monthly', 'yearly')),
  interval_count integer not null default 1 check (interval_count between 1 and 365),
  next_due_date date not null,
  end_date date,
  auto_create boolean not null default false,
  remind boolean not null default true,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  check (end_date is null or end_date >= next_due_date - interval '1 year'),
  foreign key (account_id, user_id) references public.accounts (id, user_id) on delete cascade,
  foreign key (category_id, user_id) references public.categories (id, user_id) on delete restrict
);
create index recurring_user_due_idx on public.recurring_transactions (user_id, is_active, next_due_date);

-- ---------------------------------------------------------------------------
-- transactions
-- ---------------------------------------------------------------------------
create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  account_id uuid not null,
  category_id uuid,
  transaction_type text not null check (transaction_type in ('expense', 'income', 'transfer', 'refund', 'adjustment')),
  amount_paise bigint not null,
  transaction_date date not null check (transaction_date between date '1970-01-01' and date '2200-12-31'),
  merchant text check (char_length(merchant) <= 120),
  description text check (char_length(description) <= 300),
  notes text check (char_length(notes) <= 2000),
  payment_method text check (payment_method in ('cash', 'upi', 'debit_card', 'credit_card', 'net_banking', 'wallet', 'other')),
  tags text[] not null default '{}' check (cardinality(tags) <= 20),
  transfer_from_account_id uuid,
  transfer_to_account_id uuid,
  transfer_group_id uuid,
  recurring_id uuid,
  recurring_occurrence date,
  refund_of_id uuid,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  search_text text generated always as (
    lower(coalesce(description, '') || ' ' || coalesce(merchant, '') || ' ' || coalesce(notes, ''))
  ) stored,

  -- amounts: positive, except adjustments (signed, non-zero)
  constraint transactions_amount_ck check (
    (transaction_type = 'adjustment' and amount_paise <> 0) or (transaction_type <> 'adjustment' and amount_paise > 0)
  ),
  -- transfers need two different accounts and no category; other types must not carry a destination
  constraint transactions_transfer_ck check (
    (transaction_type = 'transfer'
      and transfer_to_account_id is not null
      and transfer_to_account_id <> account_id
      and coalesce(transfer_from_account_id, account_id) = account_id
      and category_id is null)
    or (transaction_type <> 'transfer' and transfer_to_account_id is null and transfer_from_account_id is null)
  ),
  constraint transactions_adjustment_ck check (transaction_type <> 'adjustment' or category_id is null),
  constraint transactions_recurring_ck check ((recurring_id is null) = (recurring_occurrence is null)),
  constraint transactions_recurring_uq unique (recurring_id, recurring_occurrence),

  -- every referenced row must belong to the same user (composite FKs)
  foreign key (account_id, user_id) references public.accounts (id, user_id) on delete restrict,
  foreign key (transfer_to_account_id, user_id) references public.accounts (id, user_id) on delete restrict,
  foreign key (category_id, user_id) references public.categories (id, user_id) on delete restrict,
  constraint transactions_id_user_uq unique (id, user_id),
  foreign key (recurring_id, user_id) references public.recurring_transactions (id, user_id) on delete set null (recurring_id),
  foreign key (refund_of_id, user_id) references public.transactions (id, user_id) on delete set null (refund_of_id)
);
-- set null on recurring_id must also clear the occurrence: handled by trigger below
create index transactions_user_date_idx on public.transactions (user_id, transaction_date desc, created_at desc);
create index transactions_user_cat_date_idx on public.transactions (user_id, category_id, transaction_date);
create index transactions_user_acc_date_idx on public.transactions (user_id, account_id, transaction_date);
create index transactions_user_to_acc_idx on public.transactions (user_id, transfer_to_account_id) where transfer_to_account_id is not null;
create index transactions_user_amount_idx on public.transactions (user_id, amount_paise);
create index transactions_search_trgm_idx on public.transactions using gin (search_text extensions.gin_trgm_ops);
create index transactions_tags_idx on public.transactions using gin (tags);

create or replace function public.transactions_clear_orphan_occurrence()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.recurring_id is null then
    new.recurring_occurrence := null;
  end if;
  if new.transaction_type = 'transfer' and new.transfer_from_account_id is null then
    new.transfer_from_account_id := new.account_id;
  end if;
  return new;
end;
$$;
create trigger transactions_normalise before insert or update on public.transactions
  for each row execute function public.transactions_clear_orphan_occurrence();

-- ---------------------------------------------------------------------------
-- budgets
-- ---------------------------------------------------------------------------
create table public.budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  category_id uuid not null,
  period_start date not null,
  period_end date not null,
  limit_paise bigint not null check (limit_paise >= 0),
  rollover_enabled boolean not null default false,
  is_paused boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  unique (user_id, category_id, period_start),
  check (period_end >= period_start and period_end - period_start <= 366),
  foreign key (category_id, user_id) references public.categories (id, user_id) on delete restrict
);
create index budgets_user_period_idx on public.budgets (user_id, period_start, period_end);

-- ---------------------------------------------------------------------------
-- notifications & alerts
-- ---------------------------------------------------------------------------
create table public.notification_preferences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique default auth.uid() references auth.users (id) on delete cascade,
  in_app_enabled boolean not null default true,
  browser_notifications_enabled boolean not null default false,
  alert_thresholds integer[] not null default '{50,70,85,100}'
    check (cardinality(alert_thresholds) between 0 and 10 and 0 < all (alert_thresholds) and 100 >= all (alert_thresholds)),
  recurring_reminders boolean not null default true,
  monthly_report_reminder boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  category_id uuid references public.categories (id) on delete set null,
  budget_id uuid references public.budgets (id) on delete set null,
  notification_type text not null check (notification_type in ('budget_threshold', 'budget_exceeded', 'recurring_due', 'monthly_report', 'system')),
  title text not null check (char_length(title) <= 200),
  message text not null check (char_length(message) <= 1000),
  threshold_percentage integer,
  is_read boolean not null default false,
  dedupe_key text,
  created_at timestamptz not null default now(),
  unique (user_id, dedupe_key)
);
create index notifications_user_created_idx on public.notifications (user_id, created_at desc);
create index notifications_user_unread_idx on public.notifications (user_id) where not is_read;

create table public.budget_alert_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  budget_id uuid not null references public.budgets (id) on delete cascade,
  -- 101 = "spent strictly more than the limit"
  threshold_percentage integer not null check (threshold_percentage between 1 and 101),
  triggered_at timestamptz not null default now(),
  unique (budget_id, threshold_percentage)
);
create index budget_alert_events_user_idx on public.budget_alert_events (user_id, triggered_at desc);

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now()
);
create index push_subscriptions_user_idx on public.push_subscriptions (user_id);

-- ---------------------------------------------------------------------------
-- updated_at triggers
-- ---------------------------------------------------------------------------
create trigger profiles_updated before update on public.profiles for each row execute function public.set_updated_at();
create trigger accounts_updated before update on public.accounts for each row execute function public.set_updated_at();
create trigger categories_updated before update on public.categories for each row execute function public.set_updated_at();
create trigger transactions_updated before update on public.transactions for each row execute function public.set_updated_at();
create trigger budgets_updated before update on public.budgets for each row execute function public.set_updated_at();
create trigger recurring_updated before update on public.recurring_transactions for each row execute function public.set_updated_at();
create trigger notification_prefs_updated before update on public.notification_preferences for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Account balances view (security_invoker so RLS of the caller applies)
-- net_value_paise is asset-signed (credit cards negative); balance_paise is natural.
-- ---------------------------------------------------------------------------
create or replace view public.account_balances
with (security_invoker = true)
as
with effects as (
  select t.account_id, t.user_id,
         case t.transaction_type
           when 'income' then t.amount_paise
           when 'refund' then t.amount_paise
           when 'adjustment' then t.amount_paise
           when 'expense' then -t.amount_paise
           when 'transfer' then -t.amount_paise
         end as delta
  from public.transactions t
  union all
  select t.transfer_to_account_id, t.user_id, t.amount_paise
  from public.transactions t
  where t.transaction_type = 'transfer'
)
select a.id as account_id,
       a.user_id,
       (case when a.account_type = 'credit_card' then -a.opening_balance_paise else a.opening_balance_paise end
         + coalesce(sum(e.delta), 0))::bigint as net_value_paise,
       (case when a.account_type = 'credit_card'
             then a.opening_balance_paise - coalesce(sum(e.delta), 0)
             else a.opening_balance_paise + coalesce(sum(e.delta), 0) end)::bigint as balance_paise,
       a.account_type = 'credit_card' as is_liability
from public.accounts a
left join effects e on e.account_id = a.id and e.user_id = a.user_id
group by a.id;
