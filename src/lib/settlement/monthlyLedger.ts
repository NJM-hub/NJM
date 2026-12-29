import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAll } from "@/lib/fetchAll";
import { monthRange } from "@/lib/format";
import { withoutVat } from "@/lib/kkday/statement";
import { loadVehicleMonth } from "./vehicleMonthlyLoad";
import { kkdayTotals } from "./vehicleMonthly";
import { isJiipOn } from "./fare";

/** 직접 입력 지출 항목: 정산표 칸 ↔ monthly_ledger 컬럼 */
export const LEDGER_CATEGORIES = [
  { key: "installment", label: "차량 할부금", column: "vehicle_installment" },
  { key: "withholding", label: "원천 지출", column: "cash_expense" },
  { key: "cash", label: "현금 지출", column: "cash_spend" },
  { key: "office", label: "사무실 지출", column: "office_expense" },
] as const;
export type LedgerCategory = (typeof LEDGER_CATEGORIES)[number]["key"];

export type LedgerItem = {
  id: string; month: string; category: LedgerCategory; spent_on: string | null;
  description: string; amount: number; memo: string | null;
};

export type MonthLedger = {
  month: string;
  /** KKday 정산내역서 합계 (실제로 정산 받은 금액, 부가세 포함) */
  kkdayAmount: number;
  /** 정산내역서 합계와 조정 금액 (kkdayAmount = 내역서 + 조정) */
  kkdayStatement: number;
  kkdayAdjust: number;
  kkdayNet: number;
  /** 차량 정산에 입력한 비용 (주유·과태료·통행료·엔진오일·기타) */
  vehicleExpenses: number;
  cost: number;
  /** 기사 지급액 (세액 포함 = 금액 − 비용) */
  driverPay: number;
  /** 차량별 월정산에서 자동 계산한 비용·기사 지급 (직접 고친 값이 있으면 cost·driverPay 와 다르다) */
  costAuto: number;
  driverPayAuto: number;
  costOverridden: boolean;
  driverPayOverridden: boolean;
  installment: number;
  cashExpense: number;
  cashSpend: number;
  officeExpense: number;
  memo: string | null;
  /** 기사별 콜 수 (같은 기사가 여러 차량을 운행해도 1명으로 합친다) */
  byDriver: { name: string; plates: string[]; calls: number; own: number; reviews: number; prevReviews: number; reviewAmount: number; reviewForfeited: boolean }[];
  /** 월말 기준 조운화 이사가 들고 있는 시제 */
  directorCash: number;
  /** 상세 내역이 있는 항목 (정산표에서는 상세 합계를 보여주고 직접 입력을 막는다) */
  itemized: Record<LedgerCategory, boolean>;
  items: LedgerItem[];
  remain: number;
  /** 자체 배차로 운행한 콜 수 (차량별 월정산 합계) */
  ownCalls: number;
  /** 차량 1대당 평균 콜 계산용: 지입·제외 기사 차량을 뺀 운행 차량 수와 그 차량들의 콜 수 (기사가 바뀌어도 같은 차량은 1대) */
  vehicleCount: number;
  vehicleCalls: number;
  /** 기사들이 외부에서 받은 콜로 회사에 낸 금액 (기사 지급에서 빼지 않고 따로 받는 수익) */
  ownCallIncome: number;
  ownCallCount: number;
  /** 차량별 월정산의 KKday 차액 합계 (정산내역서에 있는 건: 부가세 제외 − 기사에게 준 금액) */
  vehicleKkday: { count: number; net: number; paid: number; diff: number };
};

/** 정산내역서·확정 배차·차량별 월정산 비용·직접 입력이 있는 달, 최신 달 먼저 */
export async function ledgerMonths(db: SupabaseClient): Promise<string[]> {
  // 한 번에 1,000건까지만 오므로 끝까지 받는다 (직접 추가 항목은 너무 많아 비용 행으로 달을 찾는다)
  const [st, runs, { data: led }, vExp] = await Promise.all([
    fetchAll((a, b) => db.from("kkday_statements").select("booking_no,period,service_date").order("booking_no").order("period").range(a, b)),
    fetchAll((a, b) => db.from("dispatch_runs").select("id,service_date").eq("status", "confirmed").order("id").range(a, b)),
    db.from("monthly_ledger").select("month"),
    fetchAll((a, b) => db.from("vehicle_month_expenses").select("vehicle_id,month,operator").order("vehicle_id").order("month").order("operator").range(a, b)),
  ]);
  const set = new Set<string>();
  for (const r of st as { service_date: string | null }[]) if (r.service_date) set.add(r.service_date.slice(0, 7));
  for (const r of runs as { service_date: string }[]) set.add(String(r.service_date).slice(0, 7));
  for (const r of [...(led ?? []), ...(vExp as { month: string }[])]) set.add(String(r.month));
  return [...set].sort().reverse();
}

/** 기사 이름별 자체 배차 콜·외부에서 받은 콜 (차량 번호는 뒤 4자리) */
function driverSummary(units: {
  plate: string; operator: string; driverName: string | null; total: { calls: number; own: number };
  rows: { reviewBonus?: number; reviewForfeited?: number }[]; prevReviews: { amount: number }[]; reviewForfeited?: boolean;
}[]) {
  type D = { name: string; plates: string[]; calls: number; own: number; reviews: number; prevReviews: number; reviewAmount: number; reviewForfeited: boolean };
  const by = new Map<string, D>();
  for (const u of units) {
    const cur = u.rows.filter((r) => r.reviewBonus || r.reviewForfeited);
    if (!u.total.calls && !u.total.own && !cur.length && !u.prevReviews.length) continue;
    const name = u.driverName || u.operator || u.plate;
    const d = by.get(name) ?? { name, plates: [], calls: 0, own: 0, reviews: 0, prevReviews: 0, reviewAmount: 0, reviewForfeited: false };
    const plate = u.plate.slice(-4);
    if (!d.plates.includes(plate)) d.plates.push(plate);
    d.calls += u.total.calls;
    d.own += u.total.own;
    // 굿리뷰: 이번 달 운행분 + 지난달 운행분을 이번 달 시트에서 받은 것 (차량별 월정산 굿리뷰 합계와 같다)
    d.reviews += cur.length;
    d.prevReviews += u.prevReviews.length;
    d.reviewForfeited ||= !!u.reviewForfeited;
    d.reviewAmount += cur.reduce((s, r) => s + (r.reviewBonus ?? 0), 0) + u.prevReviews.reduce((s, x) => s + x.amount, 0);
    by.set(name, d);
  }
  return [...by.values()].map((d) => ({ ...d, plates: d.plates.sort() })).sort((a, b) => b.calls - a.calls || b.own - a.own || a.name.localeCompare(b.name, "ko"));
}

/** 차량 1대당 평균 콜에서 빼는 기사 (가끔 운행: 이 기사의 차량과 운행 건을 뺀다) */
const AVG_EXCLUDED_DRIVERS = ["이상훈"];

/** 지입(그날 지입인 운행)과 제외 기사를 뺀 운행 차량 수·콜 수 */
function avgVehicles(
  units: { vehicleId: string; operator: string; driverName: string | null; days: { date: string; pickup: number; sending: number; other: number }[] }[],
  vehicles: { id: string; jiip: boolean | null; jiip_until: string | null }[],
  roster: { name: string; vehicle_id: string | null }[],
) {
  const jiipOf = new Map(vehicles.map((v) => [v.id, v]));
  const excludedVehicles = new Set(roster.map((r) => r.vehicle_id).filter(Boolean));
  const ids = new Set<string>();
  let calls = 0;
  for (const u of units) {
    if (excludedVehicles.has(u.vehicleId) || AVG_EXCLUDED_DRIVERS.includes(u.driverName ?? "") || AVG_EXCLUDED_DRIVERS.includes(u.operator)) continue;
    for (const d of u.days) {
      const n = d.pickup + d.sending + d.other;
      if (!n || isJiipOn(jiipOf.get(u.vehicleId), d.date)) continue;
      calls += n;
      ids.add(u.vehicleId);
    }
  }
  return { vehicleCount: ids.size, vehicleCalls: calls };
}

export async function loadMonthLedger(db: SupabaseClient, month: string): Promise<MonthLedger> {
  const { from, to } = monthRange(month);
  const [st, report, { data: led }, { data: itemRows, error: iErr }, { data: manualKk, error: mErr }] = await Promise.all([
    fetchAll((a, b) => db.from("kkday_statements").select("booking_no,period,amount").gte("service_date", from).lte("service_date", to).order("booking_no").order("period").range(a, b)),
    loadVehicleMonth(db, month),
    db.from("monthly_ledger").select("*").eq("month", month).maybeSingle(),
    db.from("monthly_ledger_items").select("*").eq("month", month).order("spent_on", { nullsFirst: false }).order("created_at"),
    // 예약번호 없이 직접 넣은 외부 콜의 KKday 금액 (정산내역서에 없는 금액)
    db.from("bookings").select("raw").gte("service_date", from).lte("service_date", to).is("booking_no", null).not("raw->kkday_amount", "is", null),
  ]);
  const [{ data: jiipRows }, { data: rosterRows }] = await Promise.all([
    db.from("vehicles").select("id,jiip,jiip_until"),
    db.from("driver_roster").select("name,vehicle_id").in("name", AVG_EXCLUDED_DRIVERS),
  ]);
  if (mErr) throw new Error(mErr.message);
  if (iErr) throw new Error(iErr.message);
  const items = (itemRows ?? []) as LedgerItem[];
  const valueOf = (c: (typeof LEDGER_CATEGORIES)[number]) => {
    const list = items.filter((i) => i.category === c.key);
    return list.length ? list.reduce((s, i) => s + i.amount, 0) : ((led?.[c.column] as number | undefined) ?? 0);
  };
  const [installment, cashExpense, cashSpend, officeExpense] = LEDGER_CATEGORIES.map(valueOf);
  const itemized = Object.fromEntries(LEDGER_CATEGORIES.map((c) => [c.key, items.some((i) => i.category === c.key)])) as Record<LedgerCategory, boolean>;
  const manualKkday = (manualKk ?? []).reduce((s, b) => s + (Number((b.raw as Record<string, unknown> | null)?.kkday_amount) || 0), 0);
  const kkdayStatement = (st as { amount: number }[]).reduce((s, r) => s + r.amount, 0) + manualKkday;
  const kkdayAdjust = led?.kkday_adjust ?? 0;
  const kkdayAmount = kkdayStatement + kkdayAdjust;
  const kkdayNet = withoutVat(kkdayAmount);
  // 지난달 굿리뷰는 회사 비용이 아니라 기사에게 더 주는 돈이므로 비용에서 뺀다 (기사 지급에 들어감)
  const vehicleExpenses = report.vehicles.reduce((s, v) => s + v.payout.expenses - (v.expenses?.prev_review ?? 0), 0);
  const driverPayAuto = report.vehicles.reduce((s, v) => s + v.payout.diff, 0);
  const costAuto = vehicleExpenses;
  const costOverridden = led?.cost_override != null;
  const driverPayOverridden = led?.driver_pay_override != null;
  const cost = costOverridden ? (led!.cost_override as number) : costAuto;
  const driverPay = driverPayOverridden ? (led!.driver_pay_override as number) : driverPayAuto;
  // 기사 지급을 확정 금액으로 고정한 달(1~8월)은 그 금액에 이미 반영되어 있으므로 따로 더하지 않는다
  const ownCallIncome = driverPayOverridden ? 0 : -report.vehicles.reduce((s, v) => s + v.total.ownAmount, 0) || 0;
  return {
    month, kkdayAmount, kkdayStatement, kkdayAdjust, kkdayNet, vehicleExpenses, cost, driverPay, costAuto, driverPayAuto, costOverridden, driverPayOverridden,
    installment, cashExpense, cashSpend, officeExpense, memo: led?.memo ?? null, directorCash: (led?.director_cash as number | undefined) ?? 0, itemized, items,
    ownCallIncome,
    ownCallCount: driverPayOverridden ? 0 : report.vehicles.reduce((s, v) => s + v.total.own, 0),
    remain: kkdayNet + ownCallIncome - cost - driverPay - installment - cashExpense - cashSpend - officeExpense,
    ownCalls: report.vehicles.reduce((s, v) => s + v.total.calls, 0),
    byDriver: driverSummary(report.vehicles),
    ...avgVehicles(report.vehicles, jiipRows ?? [], rosterRows ?? []),
    vehicleKkday: report.vehicles.reduce((t, v) => {
      const k = kkdayTotals(v.rows);
      return { count: t.count + k.count, net: t.net + k.net, paid: t.paid + k.paid, diff: t.diff + k.diff };
    }, { count: 0, net: 0, paid: 0, diff: 0 }),
  };
}
