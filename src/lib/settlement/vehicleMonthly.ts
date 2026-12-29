/**
 * 차량별 월정산: 확정된 배차를 차량 → 날짜별로 픽업/샌딩 건수와 금액으로 묶는다.
 * 기존 엑셀 정산(차량별 시트) 방식:
 *   금액 합계 = 회사 배차 건별 금액 합 (전부 지급)
 *   외부오더(기사 자체 콜)의 −금액은 지급에서 빼지 않고 "별도 수금"으로 따로 모은다 (나중에 기사에게 받음)
 *   차액 = 금액 합계 − 비용(주유·과태료·통행료·엔진오일·기타)
 *   지급액 = 차액 − 원천세(3.3%)
 */
import { computeWithholding, type WithholdingOptions } from "@/lib/tax";

export type VehicleMonthRow = {
  /** dispatch_assignments.id */
  id: string;
  serviceDate: string;
  vehicleId: string;
  plate: string;
  driverName: string | null;
  tripType: string | null;
  source: string | null;
  /** 정산 금액 (자체 콜은 음수) */
  amount: number;
  bookingNo?: string | null;
  flightNo?: string | null;
  pickupAt?: string | null;
  vehicleClass?: string | null;
  pax?: number | null;
  memo?: string | null;
  /** 금액을 손으로 고쳤는지 */
  edited?: boolean;
  /** 정산에 직접 추가한 항목이면 그 출처 (TALIXO, 기타 등) */
  manualSource?: string | null;
  /** 시트에 적힌 그날 실제 운행 기사 (차량을 빌려 운행한 경우 차량 담당 기사와 다를 수 있음) */
  operator?: string | null;
  /** 따로 정산할 기사 (빈 값 = 차량 담당 기사). 같은 차량이라도 이 값이 다르면 정산을 나눈다 */
  settleOperator?: string;
  /** 예약 id (배차 건만) */
  bookingId?: string | null;
  /** KKday 정산내역서의 이 예약 금액 (부가세 포함, 내역서에 없으면 null) */
  kkdayAmount?: number | null;
  /** 굿리뷰 추가 금액 (amount 에 이미 포함) */
  reviewBonus?: number;
  /** 1~2점 평점을 여러 번 받아 빼 버린 굿리뷰 금액 (amount 에 들어 있지 않다) */
  reviewForfeited?: number;
  /** 회사가 현금으로 받은 외부 오더 금액 (시트 예약번호 칸에 "＋55000"처럼 적힌 건). KKday 이외 매출, 부가세 빼지 않음 */
  cashAmount?: number | null;
};

/** 예약번호 칸의 "＋55000", "+60,000" → 회사가 현금으로 받은 외부 오더 금액 */
export function cashOrderAmount(bookingNo: string | null | undefined): number | null {
  const m = (bookingNo ?? "").match(/^\s*[+＋]\s*(\d[\d,]*)/);
  return m ? Number(m[1].replace(/,/g, "")) : null;
}

/** KKday 차액 = 정산 금액(부가세 포함)에서 부가세 뺀 금액 − 기사에게 준 금액. 내역서에 없거나 외부오더면 null */
export function kkdayDiffOf(r: Pick<VehicleMonthRow, "kkdayAmount" | "amount" | "source" | "cashAmount">): { net: number; diff: number } | null {
  if (r.source === OWN_CALL) return null;
  // 현금 외부 오더: 받은 금액 그대로 (부가세 빼지 않음)
  if (r.cashAmount != null) return { net: r.cashAmount, diff: r.cashAmount - r.amount };
  if (r.kkdayAmount == null) return null;
  const net = Math.round(r.kkdayAmount / 1.1);
  return { net, diff: net - r.amount };
}

/** 정산 단위의 KKday 차액 합계 (내역서에 있는 건만) */
export function kkdayTotals(rows: VehicleMonthRow[]) {
  const t = { count: 0, amount: 0, net: 0, paid: 0, diff: 0 };
  for (const r of rows) {
    const d = kkdayDiffOf(r);
    if (!d) continue;
    t.count++;
    t.amount += r.kkdayAmount ?? r.cashAmount ?? 0;
    t.net += d.net;
    t.paid += r.amount;
    t.diff += d.diff;
  }
  return t;
}

export type DayCount = {
  pickup: number; sending: number; other: number; own: number;
  /** 지급 대상 금액 (외부오더 제외) */
  amount: number;
  /** 외부오더 금액 합 (음수, 지급에서 빼지 않고 별도 수금) */
  ownAmount: number;
};

export type VehicleMonth = {
  /** 정산 단위 키: 차량 id, 다른 기사가 운행한 건은 "차량 id~기사" */
  key: string;
  vehicleId: string;
  /** 따로 정산하는 운행 기사 (빈 값 = 차량 담당 기사) */
  operator: string;
  plate: string;
  driverName: string | null;
  days: ({ date: string } & DayCount)[];
  total: DayCount & { calls: number; workDays: number };
  rows: VehicleMonthRow[];
};

/** prev_review: 지난달 굿리뷰 (지난달 이전 운행 예약이 이번 달 시트에서 굿리뷰를 받은 금액, 음수 = 기사에게 더 줌). 자동 계산 */
export type Expenses = { fuel: number; fines: number; tolls: number; engine_oil: number; prev_review: number; other: number; memo?: string | null };

export const EXPENSE_LABELS: Record<Exclude<keyof Expenses, "memo">, string> = {
  fuel: "주유",
  fines: "과태료",
  tolls: "통행료",
  engine_oil: "엔진오일",
  prev_review: "지난달 굿리뷰",
  other: "기타",
};

/** 손으로 입력하는 비용 (DB 컬럼). 지난달 굿리뷰는 굿리뷰에서 자동 계산 */
export const INPUT_EXPENSE_KEYS = ["fuel", "fines", "tolls", "engine_oil", "other"] as const;

export type TripKind = "pickup" | "sending" | "other";

export const OWN_CALL = "driver_own";

/** 자체 콜 기본 정산 금액: 시트에 금액(전세 80000 등)이 적혀 있으면 −그 금액, 없으면 −차감액 */
export function ownCallAmount(fare: number | null | undefined, ownCallFee: number): number {
  return fare && fare > 0 ? -fare : -ownCallFee;
}

export function tripKind(tripType: string | null): TripKind {
  if (/샌딩|送机|送機|sending|drop/i.test(tripType ?? "")) return "sending";
  if (/픽업|接机|接機|pick/i.test(tripType ?? "")) return "pickup";
  return "other";
}

/** 엑셀 정산표의 "인아웃" 표기 */
export function inOutLabel(r: Pick<VehicleMonthRow, "tripType" | "source" | "manualSource">): string {
  if (r.source === OWN_CALL) return "외부오더";
  const k = tripKind(r.tripType);
  return k === "pickup" ? "픽업" : k === "sending" ? "샌딩" : r.tripType ?? r.manualSource ?? "기타";
}

const empty = (): DayCount => ({ pickup: 0, sending: 0, other: 0, own: 0, amount: 0, ownAmount: 0 });

/** 차량번호 뒤 4자리 순으로 (예: 9661, 9754, 9755 …) */
const plateKey = (p: string) => p.replace(/\D/g, "").slice(-4).padStart(4, "0") + p;

/**
 * 같은 차량을 여러 기사가 운행했으면 기사별로 정산을 나눈다.
 * 차량 담당 기사(차량에 등록된 기사 이름)의 건과 기사 칸이 없는 건은 기본(빈 값),
 * 그 외 운행 기사는 그 이름으로 따로. 차량에 기사 이름이 없으면 가장 많이 운행한 기사가 기본.
 */
export function assignSettleOperators(rows: VehicleMonthRow[]) {
  const byVehicle = new Map<string, VehicleMonthRow[]>();
  for (const r of rows) byVehicle.set(r.vehicleId, [...(byVehicle.get(r.vehicleId) ?? []), r]);
  for (const list of byVehicle.values()) {
    let main = list.find((r) => r.driverName)?.driverName ?? null;
    if (!main) {
      const counts = new Map<string, number>();
      for (const r of list) if (r.operator) counts.set(r.operator, (counts.get(r.operator) ?? 0) + 1);
      main = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    }
    for (const r of list) {
      const other = r.operator && r.operator !== main;
      r.settleOperator = other ? r.operator! : "";
      r.driverName = other ? r.operator! : main;
    }
  }
}

/**
 * 다른 차량의 담당 기사가 잠깐 다른 차량으로 운행한 건을 그 기사의 담당 차량 정산으로 합치는 달과 기사.
 * "all" 이면 그 달 모든 기사 (10월: 임걸 9860 → 9914), 이름 목록이면 그 기사만 (11월: 김용철 9755 → 9778).
 * 그 밖의 달·기사는 차량을 바꾸면 차량별로 따로 정산한다 (예: 11/25 정림건 9756 → 9661, 동효천 9661 → 9688)
 * 12월부터는 항상 시트에 적힌 이름·차량 그대로 (예: 12/10 차수영 9754 수리 → "车秀荣9760" 은 9760 차수영으로 따로)
 */
export const MERGE_HOME: Record<string, "all" | string[]> = { "2026-10": "all", "2026-11": ["김용철"] };

/**
 * 따로 정산되는 줄(settleOperator)인데 그 기사가 같은 달 다른 차량의 담당 기사이면, 그 담당 차량 정산으로 옮긴다.
 * 예) 임걸이 9914 담당인데 10/1에 9860으로 3건 운행 → 9914 임걸 정산에 합침. 담당 차량이 둘 이상이면 그대로 둔다.
 */
export function mergeIntoHomeVehicle(rows: VehicleMonthRow[], drivers: "all" | string[] = "all") {
  const home = new Map<string, Set<string>>();
  const plateOf = new Map<string, string>();
  for (const r of rows) {
    if (r.settleOperator || !r.driverName) continue;
    home.set(r.driverName, (home.get(r.driverName) ?? new Set()).add(r.vehicleId));
    plateOf.set(r.vehicleId, r.plate);
  }
  for (const r of rows) {
    if (!r.settleOperator || r.manualSource) continue;
    if (drivers !== "all" && !drivers.includes(r.settleOperator)) continue;
    const vs = home.get(r.settleOperator);
    if (!vs || vs.size !== 1) continue;
    const w = [...vs][0];
    if (w === r.vehicleId) continue;
    r.vehicleId = w;
    r.plate = plateOf.get(w) ?? r.plate;
    r.settleOperator = "";
  }
}

/**
 * 기사 이름 기준으로 한 줄에 합치는 달: 같은 기사가 여러 차량을 운행했으면 모두 가장 최근에 운행한 차량 정산으로 모은다.
 * (11월: 정림건 9756 → 9661, 동효천 9661 → 9688, Henry 9721·9759, 손학송, 김세곤 등)
 */
export const MERGE_BY_DRIVER = new Set(["2026-11"]);

/** 정산 줄의 기사 이름 */
const rowDriver = (r: VehicleMonthRow) => r.settleOperator || r.driverName || null;

/**
 * 같은 기사의 줄을 가장 최근 운행 차량 하나로 모은다. 그 차량의 담당 기사면 기본 줄, 아니면 그 기사 이름 줄.
 * 돌려주는 값: 옮긴 정산 단위 키 → 새 키 (비용을 합칠 때 쓴다)
 */
export function mergeByDriver(rows: VehicleMonthRow[]): Map<string, string> {
  const mainOf = new Map<string, string>();
  for (const r of rows) if (!r.settleOperator && r.driverName && !mainOf.has(r.vehicleId)) mainOf.set(r.vehicleId, r.driverName);
  const byDriver = new Map<string, VehicleMonthRow[]>();
  for (const r of rows) {
    const d = rowDriver(r);
    if (d) byDriver.set(d, [...(byDriver.get(d) ?? []), r]);
  }
  const moved = new Map<string, string>();
  for (const [driver, list] of byDriver) {
    if (new Set(list.map((r) => r.vehicleId)).size < 2) continue;
    // 가장 최근 운행 날짜의 차량 (직접 추가 항목보다 배차 건 우선)
    const runs = list.filter((r) => !r.manualSource);
    const latest = [...(runs.length ? runs : list)].sort((a, b) => b.serviceDate.localeCompare(a.serviceDate))[0];
    const target = latest.vehicleId;
    const op = mainOf.get(target) === driver ? "" : driver;
    for (const r of list) {
      const from = settleKey(r.vehicleId, r.settleOperator ?? "");
      const to = settleKey(target, op);
      if (from !== to) moved.set(from, to);
      r.vehicleId = target;
      r.plate = latest.plate;
      r.settleOperator = op;
      r.driverName = driver;
    }
  }
  return moved;
}

/** 한 달에 1~2점 평점을 이만큼 이상 받은 기사는 그 달 굿리뷰 보상을 주지 않는다 */
export const LOW_RATING_FORFEIT = 2;
/** 위 규칙을 적용하는 첫 달 (12/1부터 시행, 11월 이전 정산은 그대로) */
export const LOW_RATING_FORFEIT_FROM = "2026-12";

/** 굿리뷰 보상을 빼는 기사: 그 달 줄의 굿리뷰 금액을 0으로 (개수는 reviewForfeited 로 남긴다) */
export function forfeitReviews(rows: VehicleMonthRow[], drivers: Set<string>) {
  if (!drivers.size) return;
  for (const r of rows) {
    if (!r.reviewBonus || !r.driverName || !drivers.has(r.driverName)) continue;
    r.amount -= r.reviewBonus;
    r.reviewForfeited = r.reviewBonus;
    r.reviewBonus = 0;
  }
}

/** 정산 단위 키 (URL·선택 값에 쓴다) */
export const settleKey = (vehicleId: string, operator = "") => (operator ? `${vehicleId}~${operator}` : vehicleId);

export function summarizeVehicleMonth(rows: VehicleMonthRow[]): VehicleMonth[] {
  const byVehicle = new Map<string, { info: VehicleMonthRow; days: Map<string, DayCount>; rows: VehicleMonthRow[] }>();
  for (const r of rows) {
    const key = settleKey(r.vehicleId, r.settleOperator);
    const v = byVehicle.get(key) ?? { info: r, days: new Map<string, DayCount>(), rows: [] as VehicleMonthRow[] };
    byVehicle.set(key, v);
    v.rows.push(r);
    if (!v.info.driverName && r.driverName) v.info = r;
    const d = v.days.get(r.serviceDate) ?? empty();
    v.days.set(r.serviceDate, d);
    if (r.source === OWN_CALL) {
      d.own++;
      d.ownAmount += r.amount ?? 0;
      continue;
    }
    // 직접 추가한 가감 항목(픽업/샌딩이 아닌 것)은 운행 건수에 넣지 않고 금액만 더한다
    if (!(r.manualSource && tripKind(r.tripType) === "other")) d[tripKind(r.tripType)]++;
    d.amount += r.amount ?? 0;
  }

  return [...byVehicle.values()]
    .map(({ info, days, rows: list }) => {
      const dayList = [...days].sort((a, b) => a[0].localeCompare(b[0])).map(([date, c]) => ({ date, ...c }));
      const total = dayList.reduce(
        (t, d) => ({
          pickup: t.pickup + d.pickup, sending: t.sending + d.sending, other: t.other + d.other,
          own: t.own + d.own, amount: t.amount + d.amount, ownAmount: t.ownAmount + d.ownAmount,
          calls: t.calls + d.pickup + d.sending + d.other,
          workDays: t.workDays + 1,
        }),
        { ...empty(), calls: 0, workDays: 0 },
      );
      // 건별 내역: 회사 콜을 날짜·시간순으로, 외부오더는 엑셀처럼 맨 아래에
      const sorted = [...list].sort(
        (a, b) =>
          Number(a.source === OWN_CALL) - Number(b.source === OWN_CALL) ||
          (a.pickupAt ?? a.serviceDate).localeCompare(b.pickupAt ?? b.serviceDate),
      );
      const operator = info.settleOperator ?? "";
      return { key: settleKey(info.vehicleId, operator), vehicleId: info.vehicleId, operator, plate: info.plate, driverName: info.driverName, days: dayList, total, rows: sorted };
    })
    // 차량번호 순, 같은 차량은 담당 기사 먼저
    .sort((a, b) => plateKey(a.plate).localeCompare(plateKey(b.plate)) || Number(!!a.operator) - Number(!!b.operator) || a.operator.localeCompare(b.operator));
}

export type Payout = { amount: number; expenses: number; diff: number; tax: number; incomeTax: number; localTax: number; pay: number };

/** 금액 합계 − 비용 = 차액, 차액에서 원천세(소득세+지방소득세)를 떼고 지급 */
export function computePayout(amount: number, ex: Expenses | null, opts: WithholdingOptions): Payout {
  const expenses = ex ? ex.fuel + ex.fines + ex.tolls + ex.engine_oil + (ex.prev_review ?? 0) + ex.other : 0;
  const diff = amount - expenses;
  const w = computeWithholding(Math.max(0, diff), opts);
  return { amount, expenses, diff, tax: w.totalTax, incomeTax: w.incomeTax, localTax: w.localTax, pay: diff - w.totalTax };
}

export type OperatorSummary = { name: string; calls: number; pickup: number; sending: number; own: number; amount: number; ownAmount: number };

/**
 * 같은 차량번호 안에서 운행 기사별로 나눈다 (차량을 빌려 운행한 기사 구분).
 * 시트에 운행 기사가 없는 건(직접 추가 항목 등)은 차량 담당 기사로 본다.
 */
export function summarizeOperators(rows: VehicleMonthRow[], vehicleDriver: string | null): OperatorSummary[] {
  const by = new Map<string, OperatorSummary>();
  for (const r of rows) {
    const name = r.operator ?? vehicleDriver ?? "(기사 미상)";
    const o = by.get(name) ?? { name, calls: 0, pickup: 0, sending: 0, own: 0, amount: 0, ownAmount: 0 };
    by.set(name, o);
    if (r.source === OWN_CALL) {
      o.own++;
      o.ownAmount += r.amount ?? 0;
      continue;
    }
    const k = tripKind(r.tripType);
    if (k === "pickup") o.pickup++;
    if (k === "sending") o.sending++;
    if (!(r.manualSource && k === "other")) o.calls++;
    o.amount += r.amount ?? 0;
  }
  // 담당 기사 먼저, 나머지는 건수 많은 순
  return [...by.values()].sort(
    (a, b) => Number(b.name === vehicleDriver) - Number(a.name === vehicleDriver) || b.calls + b.own - (a.calls + a.own),
  );
}
