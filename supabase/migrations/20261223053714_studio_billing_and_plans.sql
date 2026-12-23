-- New tables only. Existing Wealth Code financial data is untouched.
create table public.studio_plans (
  user_id uuid primary key references auth.users(id) on delete cascade,
  plan jsonb not null check (jsonb_typeof(plan) = 'object'),
  revision bigint not null default 1 check (revision > 0),
  updated_at timestamptz not null default now()
);
alter table public.studio_plans enable row level security;
revoke all on public.studio_plans from anon, authenticated;
grant select, insert, update on public.studio_plans to authenticated;
grant all on public.studio_plans to service_role;
create policy studio_plan_read on public.studio_plans for select to authenticated
  using ((select auth.uid()) = user_id);
create policy studio_plan_insert on public.studio_plans for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy studio_plan_update on public.studio_plans for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.studio_plans;
  end if;
end $$;

create table public.studio_billing (
  user_id uuid primary key references auth.users(id) on delete cascade,
  stripe_customer_id text unique,
  stripe_subscription_id text unique,
  checkout_session_id text,
  status text not null default 'none',
  livemode boolean not null default false,
  period_end timestamptz,
  event_created bigint not null default 0,
  updated_at timestamptz not null default now()
);
alter table public.studio_billing enable row level security;
revoke all on public.studio_billing from anon, authenticated;
grant select on public.studio_billing to authenticated;
grant all on public.studio_billing to service_role;
create policy studio_billing_read on public.studio_billing for select to authenticated
  using ((select auth.uid()) = user_id);
