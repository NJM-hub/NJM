-- KKday 정산내역서를 정산 월(period)별로 저장: 다음 달 정산서에 지난달 예약의 환불·조정이 나오면
-- 같은 예약번호라도 덮어쓰지 않고 따로 쌓아서 합계를 낸다 (예약번호 + 정산 월이 키)
alter table public.kkday_statements add column if not exists period text;
update public.kkday_statements set period = to_char(service_date, 'YYYY-MM') where period is null and service_date is not null;
update public.kkday_statements set period = to_char(uploaded_at at time zone 'Asia/Seoul', 'YYYY-MM') where period is null;
alter table public.kkday_statements alter column period set not null;
alter table public.kkday_statements drop constraint if exists kkday_statements_pkey;
alter table public.kkday_statements add primary key (booking_no, period);
