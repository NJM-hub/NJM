-- 정산 분석 보고: 월별 총 지출 내역서 (직접 입력, 차액 계산에는 쓰지 않는 설명용 내역)
create table if not exists public.report_expense_items (
  id uuid primary key default gen_random_uuid(),
  month text not null check (month ~ '^\d{4}-\d{2}$'),
  spent_on date,
  label text not null default '',
  amount int not null default 0,
  memo text,
  created_at timestamptz not null default now()
);
create index if not exists report_expense_items_month on public.report_expense_items (month);
alter table public.report_expense_items enable row level security;
drop policy if exists "admin report expense items" on public.report_expense_items;
create policy "admin report expense items" on public.report_expense_items for all using (public.is_admin()) with check (public.is_admin());
drop policy if exists "viewer reads report expense items" on public.report_expense_items;
create policy "viewer reads report expense items" on public.report_expense_items for select using (public.is_viewer());
