-- 지입이 끝난 날: 지입 표시를 꺼도 이 날까지의 운행은 지입 금액으로 정산 (예: 9660 JACKY 지입 → 12/2부터 손학송)
alter table public.vehicles add column if not exists jiip_until date;
