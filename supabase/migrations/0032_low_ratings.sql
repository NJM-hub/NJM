-- 정산 분석 보고: 기사별 낮은 평점(1~2점) 건수 (직접 입력)
create table if not exists public.low_ratings (
  id uuid primary key default gen_random_uuid(),
  month text not null check (month ~ '^\d{4}-\d{2}$'),
  driver text not null,
  r1 int not null default 0 check (r1 >= 0),
  r2 int not null default 0 check (r2 >= 0),
  memo text,
  created_at timestamptz not null default now()
);
create index if not exists low_ratings_month on public.low_ratings (month);
alter table public.low_ratings enable row level security;
drop policy if exists "admin low ratings" on public.low_ratings;
create policy "admin low ratings" on public.low_ratings for all using (public.is_admin()) with check (public.is_admin());
drop policy if exists "viewer reads low ratings" on public.low_ratings;
create policy "viewer reads low ratings" on public.low_ratings for select using (public.is_viewer());
