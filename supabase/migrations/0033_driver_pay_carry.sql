-- 기사 지급표: 이월 (그 달 급여를 지급하지 않고 다음 달 지급표에 더한다)
alter table public.driver_month_notes add column if not exists carry_over boolean not null default false;
