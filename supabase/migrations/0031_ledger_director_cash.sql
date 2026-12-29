-- 정산 분석 보고: 월말 기준 조운화 이사가 들고 있는 시제 (남은 돈에서 빼고 나머지를 실제 이사 지출로 본다)
alter table public.monthly_ledger add column if not exists director_cash int not null default 0;
