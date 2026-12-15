import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { canonicalDriver, parseDriverAliases } from "@/lib/driverAlias";
import { fetchAll } from "@/lib/fetchAll";
import { monthRange } from "@/lib/format";
import { ko } from "@/lib/ko";
import { fareRulesOf, loadSettings, withholdingOf } from "@/lib/settings";
import { normalizeTripType } from "@/lib/trip";
import { parseDriverCell } from "@/lib/kkday/sheet";
import { isJiipOn, vehicleFare } from "./fare";
import {
  LOW_RATING_FORFEIT, LOW_RATING_FORFEIT_FROM, MERGE_BY_DRIVER, MERGE_HOME, forfeitReviews, mergeByDriver, mergeIntoHomeVehicle, OWN_CALL, assignSettleOperators, cashOrderAmount, computePayout, ownCallAmount, settleKey, summarizeVehicleMonth, tripKind,
  type Expenses, type Payout, type VehicleMonth, type VehicleMonthRow,
} from "./vehicleMonthly";

type Row = {
  id: string;
  booking_id: string | null;
  vehicle_id: string | null;
  unassigned_reason: string | null;
  fare: number;
  settle_amount: number | null;
  vehicles: { plate_number: string; driver_name: string | null; jiip?: boolean | null; jiip_until?: string | null } | null;
  drivers: { name: string } | null;
  dispatch_runs: { service_date: string };
  bookings: {
    booking_no: string | null; flight_no: string | null; trip_type: string | null; source: string | null;
    pickup_at: string | null; vehicle_class: string | null; pax: number | null; memo: string | null;
    fare: number | null; pickup_address: string | null; dropoff_address: string | null;
    pickup_place: string | null; dropoff_place: string | null; raw: Record<string, string> | null;
  } | null;
};

/** 정산에 직접 추가한 항목 (TALIXO 등) */
type ItemRow = {
  id: string; vehicle_id: string; operator: string | null; work_date: string; work_time: string | null; source: string; ref_no: string | null;
  trip_type: string | null; flight_no: string | null; vehicle_class: string | null; pax: number | null; memo: string | null; amount: number;
};

export type ExternalDay = { date: string; pickup: number; sending: number; other: number; fare: number };

export type SettlementStatus = { status: "draft" | "confirmed"; confirmedAt: string | null };

export type VehicleMonthReport = {
  month: string;
  companyName: string | null;
  ownCallFee: number;
  vehicles: (VehicleMonth & { expenses: Expenses | null; payout: Payout; prevReviews: { bookingNo: string; serviceDate: string; amount: number; forfeited?: number }[]; reviewForfeited?: boolean; lowRatings?: number } & SettlementStatus)[];
  /** 외부(타업체)로 넘긴 콜, 날짜별 */
  external: ExternalDay[];
  /** 배차가 초안만 있고 확정되지 않은 날짜 (정산에서 빠짐) */
  draftOnlyDates: string[];
};

export const MANUAL_PREFIX = "m_";

/** 시트 기사 칸("9754 차수영", "金石岗9760")에서 기사 이름만 */
export function operatorOf(raw: Record<string, string> | null | undefined): string | null {
  const label = raw?.["driver"] ?? raw?.["기사"] ?? null;
  if (!label) return null;
  const name = ko(label.replace(/\d{4}/g, " ").replace(/\s+/g, " ").trim());
  return name || null;
}

export async function loadVehicleMonth(db: SupabaseClient, month: string): Promise<VehicleMonthReport> {
  const { from, to } = monthRange(month);
  const settings = await loadSettings(db);
  const ownCallFee = settings.own_call_fee ?? 15000;
  const rules = fareRulesOf(settings);
  const [data, { data: runs }, { data: expenses }, items] = await Promise.all([
    fetchAll((a, b) => db
      .from("dispatch_assignments")
      .select(
        "id,booking_id,vehicle_id,unassigned_reason,fare,settle_amount,vehicles(plate_number,driver_name,jiip,jiip_until),drivers(name),dispatch_runs!inner(service_date,status)," +
          "bookings(booking_no,flight_no,trip_type,source,pickup_at,vehicle_class,pax,memo,fare,pickup_address,dropoff_address,pickup_place,dropoff_place,raw)",
      )
      .eq("dispatch_runs.status", "confirmed")
      .gte("dispatch_runs.service_date", from)
      .lte("dispatch_runs.service_date", to)
      .order("id")
      .range(a, b)),
    db.from("dispatch_runs").select("service_date,status").gte("service_date", from).lte("service_date", to),
    db.from("vehicle_month_expenses").select("vehicle_id,operator,fuel,fines,tolls,engine_oil,other,memo,status,confirmed_at").eq("month", month),
    // 급여명세서를 옮긴 달은 직접 추가 항목이 1,000건을 넘는다
    fetchAll((a, b) => db.from("vehicle_month_items").select("*").eq("month", month).order("id").range(a, b)),
  ]);
  const rows = data as unknown as Row[];
  const manual = items as ItemRow[];

  const vehicleRows: VehicleMonthRow[] = rows
    .filter((r) => r.vehicle_id)
    .map((r) => {
      const own = r.bookings?.source === OWN_CALL;
      // 기본 금액: 외부오더는 시트 금액(없으면 −차감액), 지입 차량은 건당 고정 금액, 그 외는 콜 금액 규칙(기본·김포·피켓·어린이 좌석).
      // 손으로 고친 값이 있으면 그 값
      const base = own
        ? ownCallAmount(r.bookings?.fare, ownCallFee)
        : r.bookings ? vehicleFare(r.bookings, rules, isJiipOn(r.vehicles, r.dispatch_runs.service_date), r.dispatch_runs.service_date) : r.fare ?? 0;
      return {
        id: r.id,
        serviceDate: r.dispatch_runs.service_date,
        vehicleId: r.vehicle_id!,
        plate: r.vehicles?.plate_number ?? "(삭제된 차량)",
        driverName: ko(r.drivers?.name ?? r.vehicles?.driver_name ?? null),
        // 구분이 비어 있으면 주소로 판단 (출발지 공항 = 픽업, 도착지 공항 = 샌딩)
        tripType: normalizeTripType(r.bookings?.trip_type, r.bookings?.pickup_address, r.bookings?.dropoff_address),
        source: r.bookings?.source ?? null,
        amount: r.settle_amount ?? base,
        edited: r.settle_amount != null,
        bookingNo: r.bookings?.booking_no ?? null,
        flightNo: r.bookings?.flight_no ?? null,
        pickupAt: r.bookings?.pickup_at ?? null,
        vehicleClass: r.bookings?.vehicle_class ?? null,
        pax: r.bookings?.pax ?? null,
        memo: r.bookings?.memo ?? null,
        operator: operatorOf(r.bookings?.raw),
        bookingId: r.booking_id,
      };
    });
  // 굿리뷰 받은 예약은 +금액 (시트에 적힌 기사의 차량이 운행한 건만).
  // 같은 달 시트의 굿리뷰만 그 예약 줄에 더하고, 다음 달 시트에서 받은 굿리뷰는 그 달 "지난달 굿리뷰" 비용으로 넣는다
  const reviewNos = [...new Set(vehicleRows.map((r) => r.bookingNo).filter((n): n is string => !!n))];
  const reviews = new Map<string, { vehicle_id: string | null; amount: number; sheet_date: string }>();
  for (let i = 0; i < reviewNos.length; i += 300) {
    const { data: rv } = await db.from("good_reviews").select("booking_no,vehicle_id,amount,sheet_date").in("booking_no", reviewNos.slice(i, i + 300));
    for (const x of rv ?? []) reviews.set(x.booking_no as string, x as { vehicle_id: string | null; amount: number; sheet_date: string });
  }
  for (const r of vehicleRows) {
    const rv = r.bookingNo ? reviews.get(r.bookingNo) : undefined;
    if (!rv || r.source === OWN_CALL || (rv.vehicle_id && rv.vehicle_id !== r.vehicleId)) continue;
    if (String(rv.sheet_date).slice(0, 7) !== r.serviceDate.slice(0, 7)) continue;
    r.reviewBonus = rv.amount;
    r.amount += rv.amount;
  }
  // 이번 달 시트에서 받은 지난달 이전 운행 예약의 굿리뷰
  const { data: monthReviews } = await db.from("good_reviews").select("booking_no,driver_label,vehicle_id,amount").gte("sheet_date", from).lte("sheet_date", to);
  const prevReviewList: { booking_no: string; driver_label: string; vehicle_id: string | null; amount: number; serviceDate: string }[] = [];
  if (monthReviews?.length) {
    const { data: rb } = await db.from("bookings").select("booking_no,service_date").in("booking_no", monthReviews.map((x) => x.booking_no as string));
    const dateOf = new Map((rb ?? []).map((b) => [b.booking_no as string, b.service_date as string]));
    for (const x of monthReviews) {
      const d = dateOf.get(x.booking_no as string);
      if (d && d < from) prevReviewList.push({ ...(x as { booking_no: string; driver_label: string; vehicle_id: string | null; amount: number }), serviceDate: d });
    }
  }
  // 같은 사람 다른 이름은 한 이름으로 (설정 → 같은 기사 이름 합치기)
  const aliases = parseDriverAliases(settings.driver_aliases);
  for (const r of vehicleRows) {
    r.driverName = canonicalDriver(r.driverName, aliases);
    r.operator = canonicalDriver(r.operator, aliases);
  }
  assignSettleOperators(vehicleRows);
  // 직접 추가 항목에 기사 이름을 따로 적어 둔 달(급여명세서를 옮긴 달)은 같은 기사의 배차도 그 이름 줄로 모은다
  const manualOps = new Map<string, Set<string>>();
  for (const m of manual) if (m.operator) manualOps.set(m.vehicle_id, (manualOps.get(m.vehicle_id) ?? new Set()).add(canonicalDriver(m.operator, aliases) ?? m.operator));
  for (const r of vehicleRows) {
    const name = r.operator ?? r.driverName;
    if (!r.settleOperator && name && manualOps.get(r.vehicleId)?.has(name)) r.settleOperator = name;
  }

  // 직접 추가한 항목: 그 차량의 번호·기사 이름이 필요하다
  if (manual.length) {
    const ids = [...new Set(manual.map((m) => m.vehicle_id))];
    const [{ data: vs }, { data: ds }] = await Promise.all([
      db.from("vehicles").select("id,plate_number,driver_name").in("id", ids),
      db.from("drivers").select("name,vehicle_id").in("vehicle_id", ids),
    ]);
    const plateOf = new Map((vs ?? []).map((v) => [v.id as string, v]));
    const driverOf = new Map((ds ?? []).map((d) => [d.vehicle_id as string, d.name as string]));
    for (const m of manual) {
      const v = plateOf.get(m.vehicle_id);
      vehicleRows.push({
        id: `${MANUAL_PREFIX}${m.id}`,
        serviceDate: m.work_date,
        vehicleId: m.vehicle_id,
        plate: v?.plate_number ?? "(삭제된 차량)",
        driverName: canonicalDriver(ko(driverOf.get(m.vehicle_id) ?? v?.driver_name ?? null), aliases),
        tripType: m.trip_type,
        source: null,
        manualSource: m.source,
        amount: m.amount,
        bookingNo: m.ref_no ?? m.source,
        settleOperator: m.operator ?? "",
        ...(m.operator ? { driverName: m.operator, operator: m.operator } : {}),
        flightNo: m.flight_no,
        pickupAt: m.work_time && /^\d{1,2}:\d{2}$/.test(m.work_time) ? `${m.work_date}T${m.work_time.padStart(5, "0")}:00+09:00` : null,
        vehicleClass: m.vehicle_class,
        pax: m.pax,
        memo: m.memo,
      });
    }
  }

  const ext = new Map<string, ExternalDay>();
  for (const r of rows) {
    if (r.vehicle_id || r.unassigned_reason !== "EXTERNAL") continue;
    const date = r.dispatch_runs.service_date;
    const d = ext.get(date) ?? { date, pickup: 0, sending: 0, other: 0, fare: 0 };
    ext.set(date, d);
    d[tripKind(normalizeTripType(r.bookings?.trip_type, r.bookings?.pickup_address, r.bookings?.dropoff_address))]++;
    d.fare += r.fare ?? 0;
  }

  const confirmed = new Set((runs ?? []).filter((r) => r.status === "confirmed").map((r) => r.service_date as string));
  const draftOnlyDates = [...new Set((runs ?? []).map((r) => r.service_date as string))].filter((d) => !confirmed.has(d)).sort();
  type ExpenseRow = Expenses & { vehicle_id: string; operator: string | null; status: string | null; confirmed_at: string | null };
  const expenseOf = new Map(((expenses ?? []) as ExpenseRow[]).map((e) => [settleKey(e.vehicle_id, e.operator ?? ""), e]));
  // KKday 정산내역서 금액 붙이기 (예약번호 기준, 직접 추가 항목은 참조번호)
  const nos = [...new Set(vehicleRows.map((r) => r.bookingNo).filter((n): n is string => !!n && /^\d*KK/i.test(n)))];
  const kkdayOf = new Map<string, number>();
  for (let i = 0; i < nos.length; i += 200) {
    const { data: st, error: sErr } = await db.from("kkday_statements").select("booking_no,amount").in("booking_no", nos.slice(i, i + 200));
    if (sErr) throw new Error(sErr.message);
    // 정산 월별로 나뉜 금액(지난달 정산 + 이번 달 환불 등)은 합친다
    for (const s of st ?? []) kkdayOf.set(s.booking_no as string, (kkdayOf.get(s.booking_no as string) ?? 0) + (s.amount as number));
  }
  for (const r of vehicleRows) {
    r.kkdayAmount = r.bookingNo ? kkdayOf.get(r.bookingNo) ?? null : null;
    r.cashAmount = r.source === OWN_CALL ? null : cashOrderAmount(r.bookingNo);
  }

  if (MERGE_HOME[month]) mergeIntoHomeVehicle(vehicleRows, MERGE_HOME[month]);
  if (MERGE_BY_DRIVER.has(month)) mergeByDriver(vehicleRows);
  // 1~2점 평점을 2개 이상 받은 기사: 그 달 굿리뷰 보상 제외 (보고서 → 기사별 굿리뷰에서 입력)
  const { data: lowRows } = await db.from("low_ratings").select("driver,r1,r2").eq("month", month);
  const lowCount = new Map<string, number>();
  for (const x of lowRows ?? []) {
    const name = canonicalDriver(x.driver as string, aliases) ?? (x.driver as string);
    lowCount.set(name, (lowCount.get(name) ?? 0) + (x.r1 as number) + (x.r2 as number));
  }
  const forfeited = new Set(month >= LOW_RATING_FORFEIT_FROM ? [...lowCount].filter(([, n]) => n >= LOW_RATING_FORFEIT).map(([k]) => k) : []);
  forfeitReviews(vehicleRows, forfeited);

  const tax = withholdingOf(settings);

  return {
    month,
    companyName: settings.company_name,
    ownCallFee,
    vehicles: (() => {
      const units = summarizeVehicleMonth(vehicleRows);
      // 지난달 굿리뷰를 정산 단위로: 시트 기사 칸의 차량 중 그 기사 이름 단위, 없으면 차량 담당 기사 단위
      const prevOf = new Map<string, { bookingNo: string; serviceDate: string; amount: number; forfeited: number }[]>();
      for (const x of prevReviewList) {
        const label = parseDriverCell(x.driver_label);
        const name = canonicalDriver(ko(label?.kind === "vehicle" ? label.driverName : x.driver_label), aliases);
        const cands = units.filter((u) => u.vehicleId === x.vehicle_id);
        // 차량을 합친 달은 같은 이름의 정산이 다른 차량에 있을 수 있다
        const u = cands.find((c) => name && c.driverName === name) ?? (MERGE_BY_DRIVER.has(month) ? units.find((c) => name && c.driverName === name) : undefined)
          ?? cands.find((c) => c.key === c.vehicleId) ?? cands[0];
        if (!u) continue;
        const lost = !!u.driverName && forfeited.has(u.driverName);
        prevOf.set(u.key, [...(prevOf.get(u.key) ?? []), { bookingNo: x.booking_no, serviceDate: x.serviceDate, amount: lost ? 0 : x.amount, forfeited: lost ? x.amount : 0 }]);
      }
      return units.map((v) => {
      const e = expenseOf.get(v.key) ?? null;
      const prevReviews = prevOf.get(v.key) ?? [];
      const prev = -prevReviews.reduce((s, x) => s + x.amount, 0);
      const ex: Expenses | null = e
        ? { fuel: e.fuel, fines: e.fines, tolls: e.tolls, engine_oil: e.engine_oil, prev_review: prev, other: e.other, memo: e.memo }
        : prev ? { fuel: 0, fines: 0, tolls: 0, engine_oil: 0, prev_review: prev, other: 0, memo: null } : null;
      return {
        ...v,
        prevReviews,
        reviewForfeited: !!v.driverName && forfeited.has(v.driverName),
        lowRatings: v.driverName ? lowCount.get(v.driverName) ?? 0 : 0,
        expenses: ex,
        payout: computePayout(v.total.amount, ex, tax),
        status: e?.status === "confirmed" ? "confirmed" : "draft",
        confirmedAt: e?.confirmed_at ?? null,
      };
      });
    })(),
    external: [...ext.values()].sort((a, b) => a.date.localeCompare(b.date)),
    draftOnlyDates,
  };
}
