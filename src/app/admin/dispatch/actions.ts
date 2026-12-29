"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { assertAdmin } from "@/lib/auth";
import { dispatchTiered, simulateRoute, type DispatchOptions, DEFAULT_SHIFT, DEFAULT_RUSH } from "@/lib/dispatch/algorithm";
import { isDate } from "@/lib/format";
import { dispatchOptionsOf, fareRulesOf, loadSettings } from "@/lib/settings";
import { fareFor, vehicleFare } from "@/lib/settlement/fare";
import { OWN_CALL_SOURCE, type GoodReview, type SheetBooking } from "@/lib/kkday/sheet";
import { importSheetDispatchWith, type SheetImportResult } from "@/lib/dispatch/sheetImport";
import { fillCoordinates, toDispatchBooking, toDispatchVehicle, type BookingRow, type VehicleRow } from "@/lib/dispatch/routeHelpers";
import { confirmRunWith } from "@/lib/dispatch/confirm";
import { ko } from "@/lib/ko";

export async function runDispatch(formData: FormData) {
  const { supabase, user } = await assertAdmin();
  const date = String(formData.get("date"));
  if (!isDate(date)) throw new Error("날짜가 올바르지 않습니다.");

  const settings = await loadSettings(supabase);
  const opts: DispatchOptions = dispatchOptionsOf(settings);
  const vehicleIds = formData.getAll("vehicle").map(String);
  // 실행할 때 고르는 옵션: 차량당 최대 콜 수, 차급(컴포트·인승) 엄격 적용 여부
  const maxCalls = Number(formData.get("maxCalls"));
  if (Number.isInteger(maxCalls) && maxCalls >= 1 && maxCalls <= 20) opts.maxCallsPerVehicle = maxCalls;
  const strictClass = formData.get("strictClass") === "on";
  // 기사 피로 고려: 새벽 시작 차량은 밤늦은 콜 제외 (불가피하면 오후에 3시간 이상 쉬는 경우만)
  const fatigue = formData.get("fatigue") === "on";
  if (fatigue) opts.shift = DEFAULT_SHIFT;
  // 퇴근 정체(17~19시): 이동·운행 시간 1.5배, 콜 사이 여유 +15분
  const rush = formData.get("rush") === "on";
  if (rush) opts.rush = DEFAULT_RUSH;
  // 전날 근무 반영: 늦게까지 일한 기사는 휴식 후 시작, 전날 많이 일한 기사는 덜·적게 일한 기사는 더 (공평 배분)
  const prevDay = formData.get("prevDay") === "on";
  if (prevDay) opts.balanceWeight = 4;

  const [{ data: bookings, error: bErr }, { data: vehicles, error: vErr }, { data: drivers }] = await Promise.all([
    supabase
      .from("bookings")
      .select("id,pickup_at,duration_min,pickup_address,pickup_lat,pickup_lng,dropoff_address,dropoff_lat,dropoff_lng,pax,fare,vehicle_class,wait_min,pickup_place,dropoff_place,pickup_geo,dropoff_geo,fixed_vehicle_id,source,memo")
      .eq("service_date", date),
    supabase.from("vehicles").select("id,seats,grade,base_address,base_lat,base_lng,jiip").eq("active", true).order("plate_number"),
    supabase.from("drivers").select("id,vehicle_id").eq("status", "approved").not("vehicle_id", "is", null),
  ]);
  if (bErr || vErr) throw new Error(bErr?.message ?? vErr?.message);
  if (!bookings?.length) throw new Error("해당 날짜에 예약이 없습니다. 먼저 일정표를 업로드하세요.");

  // 체크된 차량만 사용 (체크 정보가 없으면 전체 운행 가능 차량). 기사 자체 콜이 있는 차량은 항상 포함
  const fixedIds = new Set(bookings.map((b) => b.fixed_vehicle_id).filter((v): v is string => !!v));
  const usable = (vehicles ?? []).filter((v) => vehicleIds.length === 0 || vehicleIds.includes(v.id) || fixedIds.has(v.id));
  if (!usable.length) throw new Error("사용할 차량이 없습니다.");

  await fillCoordinates(supabase, bookings, usable);

  // 실제 운영처럼 차급은 보지 않고 인원만 맞추기 (스타리아 9인승이 컴포트·10인승 예약도 운행)
  const toBooking = (b: BookingRow) => {
    const d = toDispatchBooking(b);
    return strictClass ? d : { ...d, minSeats: null, grade: null };
  };
  const prevLoad = prevDay ? await previousDayLoad(supabase, date) : new Map<string, { calls: number; lastPickup: number }>();
  const avgPrev = prevLoad.size ? [...prevLoad.values()].reduce((n, x) => n + x.calls, 0) / prevLoad.size : 0;
  const toVehicle = (v: VehicleRow) => {
    const d = toDispatchVehicle(v);
    if (!prevDay) return d;
    const p = prevLoad.get(v.id);
    // 전날 마지막 콜이 끝난 뒤(픽업 + 약 2시간) 최소 8시간은 쉬게
    const earliestStart = p ? p.lastPickup + (2 + REST_HOURS) * 3_600_000 : null;
    // 전날 콜 수가 평균보다 많으면 건당 +, 적거나 쉬었으면 − (분 단위 비용)
    return { ...d, earliestStart, costPerCall: ((p?.calls ?? 0) - avgPrev) * 8 };
  };
  // 지입 차량은 마지막에: 일반 차량으로 먼저 배차하고 끝내 남는 예약만 지입 차량으로
  const result = dispatchTiered(
    bookings.map(toBooking),
    usable.filter((v) => !v.jiip).map(toVehicle),
    usable.filter((v) => v.jiip).map(toVehicle),
    opts,
  );
  const jiipIds = new Set(usable.filter((v) => v.jiip).map((v) => v.id));
  const driverOf = new Map((drivers ?? []).map((d) => [d.vehicle_id as string, d.id as string]));
  const rules = fareRulesOf(settings);
  const bookingOf = new Map(bookings.map((b) => [b.id, b]));
  // 차량에 배정된 콜 금액 (지입 차량은 건당 고정 금액). 자체 콜은 적힌 금액
  const fareOn = (bookingId: string, vehicleId: string | null) => {
    const b = bookingOf.get(bookingId)!;
    return b.source === OWN_CALL_SOURCE ? b.fare ?? 0 : vehicleFare(b, rules, !!vehicleId && jiipIds.has(vehicleId), date);
  };
  // 시간이 없는 자체 콜(전세 등)은 동선 계산 없이 그 차량에 붙인다
  const usableIds = new Set(usable.map((v) => v.id));
  const fixedUntimed = new Map(
    bookings.filter((b) => b.fixed_vehicle_id && usableIds.has(b.fixed_vehicle_id) && !b.pickup_at).map((b) => [b.id, b.fixed_vehicle_id!]),
  );

  // 같은 날짜의 이전 초안은 정리
  await supabase.from("dispatch_runs").delete().eq("service_date", date).eq("status", "draft");

  const { data: run, error: rErr } = await supabase
    .from("dispatch_runs")
    .insert({
      service_date: date,
      options: { ...opts, vehicleIds: usable.map((v) => v.id), strictClass, fatigue, rush, prevDay },
      summary: result.summary,
      created_by: user.id,
    })
    .select("id")
    .single();
  if (rErr || !run) throw new Error(rErr?.message ?? "배차 저장 실패");

  const rows = [
    ...result.routes.flatMap((r) =>
      r.stops.map((s) => ({
        run_id: run.id,
        booking_id: s.bookingId,
        vehicle_id: r.vehicleId,
        driver_id: driverOf.get(r.vehicleId) ?? null,
        seq: s.seq,
        ready_at: new Date(s.readyAt).toISOString(),
        deadhead_km: s.deadheadKm,
        deadhead_min: s.deadheadMin,
        fare: fareOn(s.bookingId, r.vehicleId),
      })),
    ),
    ...result.unassigned.map((u) => {
      const vid = fixedUntimed.get(u.bookingId) ?? null;
      return {
        run_id: run.id,
        booking_id: u.bookingId,
        vehicle_id: vid,
        driver_id: vid ? driverOf.get(vid) ?? null : null,
        unassigned_reason: vid ? null : u.reason,
        fare: fareOn(u.bookingId, vid),
      };
    }),
  ];
  const { error: aErr } = await supabase.from("dispatch_assignments").insert(rows);
  if (aErr) throw new Error(aErr.message);
  if (fixedUntimed.size) await refreshSummary(supabase, run.id);

  revalidatePath("/admin/dispatch");
  redirect(`/admin/dispatch?date=${date}&run=${run.id}`);
}

/**
 * 모든 예약 배차 해제: 그 날짜 예약을 전부 미배정(수동 해제)으로 둔 새 초안을 만든다. 손으로 한 건씩 배차할 때 쓴다.
 * 기사 자체 콜(외부에서 받은 콜)은 그 차량에 그대로 둔다. 확정본은 새 초안을 확정할 때까지 유지된다.
 */
export async function unassignAll(formData: FormData) {
  const { supabase, user } = await assertAdmin();
  const date = String(formData.get("date"));
  if (!isDate(date)) throw new Error("날짜가 올바르지 않습니다.");
  const settings = await loadSettings(supabase);
  const [{ data: bookings, error: bErr }, { data: vehicles }, { data: drivers }] = await Promise.all([
    supabase.from("bookings").select("id,pickup_at,fare,vehicle_class,pax,fixed_vehicle_id,source,memo,pickup_address,dropoff_address,pickup_place,dropoff_place").eq("service_date", date),
    supabase.from("vehicles").select("id").eq("active", true),
    supabase.from("drivers").select("id,vehicle_id").eq("status", "approved").not("vehicle_id", "is", null),
  ]);
  if (bErr) throw new Error(bErr.message);
  if (!bookings?.length) throw new Error("해당 날짜에 예약이 없습니다. 먼저 일정표를 업로드하세요.");
  const driverOf = new Map((drivers ?? []).map((d) => [d.vehicle_id as string, d.id as string]));
  const rules = fareRulesOf(settings);
  const opts = dispatchOptionsOf(settings);

  await supabase.from("dispatch_runs").delete().eq("service_date", date).eq("status", "draft");
  const { data: run, error: rErr } = await supabase
    .from("dispatch_runs")
    .insert({ service_date: date, options: { ...opts, vehicleIds: (vehicles ?? []).map((v) => v.id), manual: true }, summary: { totalBookings: bookings.length }, created_by: user.id })
    .select("id")
    .single();
  if (rErr || !run) throw new Error(rErr?.message ?? "배차 저장 실패");

  const own = (b: (typeof bookings)[number]) => b.source === OWN_CALL_SOURCE && !!b.fixed_vehicle_id;
  const ownSeq = new Map<string, number>();
  const rows = [...bookings]
    .sort((a, b) => (a.pickup_at ?? "").localeCompare(b.pickup_at ?? ""))
    .map((b) => {
      const vid = own(b) ? b.fixed_vehicle_id! : null;
      if (vid) ownSeq.set(vid, (ownSeq.get(vid) ?? 0) + 1);
      return {
        run_id: run.id,
        booking_id: b.id,
        vehicle_id: vid,
        driver_id: vid ? driverOf.get(vid) ?? null : null,
        seq: vid ? ownSeq.get(vid)! : null,
        ready_at: vid && b.pickup_at ? b.pickup_at : null,
        unassigned_reason: vid ? null : "MANUAL",
        fare: b.source === OWN_CALL_SOURCE ? b.fare ?? 0 : fareFor(b, rules),
      };
    });
  const { error: aErr } = await supabase.from("dispatch_assignments").insert(rows);
  if (aErr) throw new Error(aErr.message);
  await refreshSummary(supabase, run.id);

  revalidatePath("/admin/dispatch");
  redirect(`/admin/dispatch?date=${date}&run=${run.id}#unassigned`);
}

type Db = Awaited<ReturnType<typeof assertAdmin>>["supabase"];

/** 전날 마지막 콜이 끝난 뒤 다음 날 첫 콜까지 최소 휴식 (시간) */
const REST_HOURS = 8;

/** 전날 확정 배차의 차량별 콜 수(자체 콜 포함)와 마지막 픽업 시각 */
async function previousDayLoad(db: Db, date: string) {
  const prev = new Date(`${date}T00:00:00+09:00`);
  prev.setUTCDate(prev.getUTCDate() - 1);
  const prevDate = new Date(prev.getTime() + 9 * 3_600_000).toISOString().slice(0, 10);
  const { data } = await db
    .from("dispatch_assignments")
    .select("vehicle_id,bookings(pickup_at),dispatch_runs!inner(service_date,status)")
    .eq("dispatch_runs.status", "confirmed")
    .eq("dispatch_runs.service_date", prevDate)
    .not("vehicle_id", "is", null);
  const out = new Map<string, { calls: number; lastPickup: number }>();
  for (const a of data ?? []) {
    const t = (a.bookings as unknown as { pickup_at: string | null } | null)?.pickup_at;
    const x = out.get(a.vehicle_id as string) ?? { calls: 0, lastPickup: -Infinity };
    x.calls++;
    if (t) x.lastPickup = Math.max(x.lastPickup, new Date(t).getTime());
    out.set(a.vehicle_id as string, x);
  }
  for (const [k, x] of out) if (!Number.isFinite(x.lastPickup)) out.set(k, { ...x, lastPickup: prev.getTime() });
  return out;
}

/** 차량 변경에서 "외부콜"을 고를 때의 값과 기본 금액 (외부 업체에 주는 금액, 나중에 고칠 수 있음) */
const EXTERNAL = "__external";
const EXTERNAL_DEFAULT_FARE = 55000;

/**
 * 배차 결과를 수동으로 옮긴다 (초안·확정 모두). 옮긴 뒤 관련 차량의 경로를 다시 계산해 순번/공차 정보를 갱신한다.
 * 시간상 무리한 동선이 되는 차량 id 목록을 돌려준다 (dryRun 이면 저장하지 않고 확인만).
 * 그 달 정산을 확정한 차량에서 빼거나 넣는 것은 막는다 (정산 확정 해제 후 가능).
 */
async function applyMoves(db: Db, runId: string, moves: Map<string, string | null>, dryRun = false): Promise<{ conflicts: string[]; serviceDate: string }> {
  const { data: run, error: rErr } = await db.from("dispatch_runs").select("status,service_date,options").eq("id", runId).single();
  if (rErr || !run) throw new Error("배차 정보를 찾을 수 없습니다.");
  const opts = run.options as DispatchOptions;

  const { data: all } = await db
    .from("dispatch_assignments")
    .select("id,vehicle_id,booking_id,unassigned_reason,fare,bookings(id,pickup_at,duration_min,pickup_lat,pickup_lng,dropoff_lat,dropoff_lng,pax,vehicle_class,wait_min,fare,memo,source,pickup_address,dropoff_address,pickup_place,dropoff_place)")
    .eq("run_id", runId);
  const rows = all ?? [];
  const vehicleOfTarget = (t: string | null | undefined) => (t && t !== EXTERNAL ? t : null);
  for (const id of moves.keys()) if (!rows.some((x) => x.id === id)) throw new Error("같은 날짜 배차의 예약만 옮길 수 있습니다.");
  const affected = [
    ...new Set(
      rows.filter((x) => moves.has(x.id)).flatMap((x) => [x.vehicle_id, vehicleOfTarget(moves.get(x.id))]).filter((v): v is string => !!v),
    ),
  ];

  // 확정된 배차를 고치면 정산에 반영되므로, 그 달 정산을 확정한 차량은 막는다
  if (run.status === "confirmed" && affected.length) {
    const { data: locked } = await db
      .from("vehicle_month_expenses")
      .select("vehicle_id")
      .eq("month", String(run.service_date).slice(0, 7))
      .eq("status", "confirmed")
      .in("vehicle_id", affected);
    if (locked?.length) throw new Error("정산을 확정한 차량이 있어 옮길 수 없습니다. 차량별 월정산에서 확정을 해제한 뒤 옮기세요.");
  }

  const [{ data: vehicles }, { data: drivers }] = await Promise.all([
    affected.length ? db.from("vehicles").select("id,seats,grade,base_address,base_lat,base_lng,jiip").in("id", affected) : Promise.resolve({ data: [] as VehicleRow[] }),
    affected.length ? db.from("drivers").select("id,vehicle_id").eq("status", "approved").in("vehicle_id", affected) : Promise.resolve({ data: [] as { id: string; vehicle_id: string }[] }),
  ]);
  const driverOf = new Map((drivers ?? []).map((d) => [d.vehicle_id as string, d.id as string]));
  const list = rows.map((x) => ({ ...x, vehicle_id: moves.has(x.id) ? vehicleOfTarget(moves.get(x.id)) : x.vehicle_id }));
  const strict = (opts as DispatchOptions & { strictClass?: boolean }).strictClass === true;
  const toBooking = (x: (typeof list)[number]) => {
    const d = toDispatchBooking(x.bookings as unknown as BookingRow);
    return strict ? d : { ...d, minSeats: null, grade: null };
  };

  const conflicts: string[] = [];
  const updates: { id: string; seq: number; ready_at: string; deadhead_km: number | null; deadhead_min: number }[] = [];
  for (const v of vehicles ?? []) {
    const own = list.filter((x) => x.vehicle_id === v.id);
    const bs = own.map(toBooking).filter((b) => b.pickupAt != null);
    bs.sort((p, q) => p.pickupAt! - q.pickupAt!);
    // 최대 콜 수는 수동 조정에서는 경고만: 한도 없이 시뮬레이션
    // 손으로 옮길 때는 시간·이동만 확인 (기사 피로 규칙은 자동 배차에서만)
    const stops = simulateRoute(toDispatchVehicle(v), bs as Parameters<typeof simulateRoute>[1], { ...opts, shift: null, maxCallsPerVehicle: Number.MAX_SAFE_INTEGER });
    if (!stops) {
      conflicts.push(v.id);
      // 무리한 동선이면 시간순으로 순번만 매긴다
      bs.forEach((b, i) => updates.push({ id: own.find((x) => x.booking_id === b.id)!.id, seq: i + 1, ready_at: new Date(b.pickupAt!).toISOString(), deadhead_km: null, deadhead_min: 0 }));
      continue;
    }
    for (const st of stops) {
      const row = own.find((x) => x.booking_id === st.bookingId)!;
      updates.push({ id: row.id, seq: st.seq, ready_at: new Date(st.readyAt).toISOString(), deadhead_km: st.deadheadKm, deadhead_min: st.deadheadMin });
    }
  }
  if (dryRun) return { conflicts, serviceDate: run.service_date };

  const rules = fareRulesOf(await loadSettings(db));
  for (const [id, target] of moves) {
    const row = rows.find((x) => x.id === id)!;
    const b = row.bookings as unknown as BookingRow & { source: string | null };
    const vehicleId = vehicleOfTarget(target);
    // 외부콜: 기본 55,000원 (이미 외부콜이던 건은 금액 유지). 차량으로 옮기면 차량 기본 금액으로
    const fare =
      target === EXTERNAL
        ? row.unassigned_reason === "EXTERNAL" ? row.fare : EXTERNAL_DEFAULT_FARE
        : vehicleId
          ? b.source === OWN_CALL_SOURCE ? b.fare ?? 0 : vehicleFare(b, rules, (vehicles ?? []).find((v) => v.id === vehicleId)?.jiip, run.service_date)
          : row.fare;
    const { error } = await db
      .from("dispatch_assignments")
      .update({
        vehicle_id: vehicleId,
        driver_id: vehicleId ? driverOf.get(vehicleId) ?? null : null,
        unassigned_reason: target === EXTERNAL ? "EXTERNAL" : vehicleId ? null : "MANUAL",
        fare,
        seq: null,
      })
      .eq("id", id);
    if (error) throw new Error(error.message);
  }
  await Promise.all(
    updates.map((u) => db.from("dispatch_assignments").update({ seq: u.seq, ready_at: u.ready_at, deadhead_km: u.deadhead_km, deadhead_min: u.deadhead_min }).eq("id", u.id)),
  );
  await refreshSummary(db, runId);
  revalidatePath("/admin/dispatch");
  revalidatePath("/admin/vehicle-settlement");
  return { conflicts, serviceDate: run.service_date };
}

/** 외부콜 금액 수정 (외부 업체에 주는 금액) */
export async function setExternalFare(formData: FormData) {
  const { supabase } = await assertAdmin();
  const id = String(formData.get("assignmentId"));
  const fare = Number(String(formData.get("fare") ?? "").replace(/[,\s원]/g, ""));
  if (!Number.isFinite(fare) || fare < 0 || fare > 10_000_000) throw new Error("금액이 올바르지 않습니다.");
  const { data: row, error } = await supabase
    .from("dispatch_assignments")
    .update({ fare: Math.round(fare) })
    .eq("id", id)
    .eq("unassigned_reason", "EXTERNAL")
    .is("vehicle_id", null)
    .select("run_id,dispatch_runs(service_date)")
    .single();
  if (error || !row) throw new Error(error?.message ?? "외부콜이 아닙니다.");
  revalidatePath("/admin/dispatch");
  revalidatePath("/admin/external-calls");
  const date = (row.dispatch_runs as unknown as { service_date: string }).service_date;
  redirect(`/admin/dispatch?date=${date}&run=${row.run_id}`);
}

/** 한 건 옮기기. 옮길 차량 동선이 시간상 무리하면 확인 화면으로 (force 면 그대로 저장) */
export async function moveAssignment(formData: FormData) {
  const { supabase } = await assertAdmin();
  const id = String(formData.get("assignmentId"));
  const target = String(formData.get("vehicleId") || "") || null;
  const force = formData.get("force") === "1";
  const { data: a } = await supabase.from("dispatch_assignments").select("run_id").eq("id", id).single();
  if (!a) throw new Error("배차 정보를 찾을 수 없습니다.");
  const moves = new Map([[id, target]]);
  if (!force && target && target !== EXTERNAL) {
    const check = await applyMoves(supabase, a.run_id, moves, true);
    if (check.conflicts.includes(target)) redirect(`/admin/dispatch?date=${check.serviceDate}&run=${a.run_id}&conflict=${id}&to=${target}${formData.get("anchor") === "unassigned" ? "&anchor=unassigned" : ""}`);
  }
  const { serviceDate } = await applyMoves(supabase, a.run_id, moves);
  redirect(`/admin/dispatch?date=${serviceDate}&run=${a.run_id}${formData.get("anchor") === "unassigned" ? `&moved=${id}#unassigned` : ""}`);
}

/** 체크한 여러 건을 한 차량으로 한 번에 옮기기 (배차 해제·외부 포함 아무 상태에서나) */
export async function moveSelected(formData: FormData) {
  const { supabase } = await assertAdmin();
  const runId = String(formData.get("runId"));
  const date = String(formData.get("date"));
  const target = String(formData.get("vehicleId") || "") || null;
  const ids = [...new Set(formData.getAll("sel").map(String))];
  const back = (msg: string) => redirect(`/admin/dispatch?date=${date}&run=${runId}&msg=${encodeURIComponent(msg)}`);
  if (!ids.length) back("옮길 예약을 체크하세요.");
  const { conflicts } = await applyMoves(supabase, runId, new Map(ids.map((id) => [id, target])));
  const { data: vs } = conflicts.length ? await supabase.from("vehicles").select("plate_number").in("id", conflicts) : { data: [] };
  back(
    `${ids.length}건을 ${target === EXTERNAL ? `외부콜로 넘겼습니다 (기본 ${EXTERNAL_DEFAULT_FARE.toLocaleString("ko-KR")}원, 금액은 외부 배차 표에서 고칠 수 있음)` : target ? "옮겼습니다" : "배차 해제했습니다"}.` +
      (vs?.length ? ` 시간상 무리한 동선이 된 차량: ${vs.map((v) => v.plate_number).join(", ")} (순번만 시간순으로 매김)` : ""),
  );
}

async function refreshSummary(db: Db, runId: string) {
  const { data: run } = await db.from("dispatch_runs").select("summary").eq("id", runId).single();
  const { data: rows } = await db.from("dispatch_assignments").select("vehicle_id,unassigned_reason,deadhead_km").eq("run_id", runId);
  if (!run || !rows) return;
  const byReason: Record<string, number> = {};
  const external = rows.filter((r) => !r.vehicle_id && r.unassigned_reason === "EXTERNAL").length;
  for (const r of rows) {
    if (r.vehicle_id || r.unassigned_reason === "EXTERNAL") continue;
    byReason[r.unassigned_reason ?? "MANUAL"] = (byReason[r.unassigned_reason ?? "MANUAL"] ?? 0) + 1;
  }
  const assigned = rows.filter((r) => r.vehicle_id).length;
  await db
    .from("dispatch_runs")
    .update({
      summary: {
        ...run.summary,
        assigned,
        external,
        unassigned: rows.length - assigned - external,
        vehiclesUsed: new Set(rows.filter((r) => r.vehicle_id).map((r) => r.vehicle_id)).size,
        totalDeadheadKm: Math.round(rows.reduce((s, r) => s + (r.vehicle_id ? r.deadhead_km ?? 0 : 0), 0)),
        byReason,
      },
    })
    .eq("id", runId);
}

export async function confirmRun(formData: FormData) {
  const { supabase } = await assertAdmin();
  const runId = String(formData.get("runId"));
  const { serviceDate } = await confirmRunWith(supabase, runId);
  revalidatePath("/admin/dispatch");
  redirect(`/admin/dispatch?date=${serviceDate}&run=${runId}`);
}

/**
 * 외부에서 받은 콜(기사 자체 콜)을 직접 넣는다: 차량·기사 이름·예약 시간(·내용·금액).
 * 화면에서 보고 있는 배차(없으면 초안을 새로 만든다)에 그 차량으로 고정해서 넣는다.
 * 초안에 넣으면 배차 확정을 눌러야 정산에 반영된다.
 * 금액을 비우면 정산에서 기본 차감액(설정)으로, 적으면 −그 금액으로 별도 수금 처리된다.
 */
export async function addOwnCall(formData: FormData) {
  const { supabase, user } = await assertAdmin();
  const date = String(formData.get("date"));
  if (!isDate(date)) throw new Error("날짜가 올바르지 않습니다.");
  const vehicleId = String(formData.get("vehicleId") ?? "");
  const driverName = String(formData.get("driverName") ?? "").trim();
  const time = String(formData.get("time") ?? "").trim();
  const content = String(formData.get("content") ?? "").trim() || null;
  const amountRaw = String(formData.get("amount") ?? "").replace(/[,\s원]/g, "");
  const amount = amountRaw ? Math.round(Number(amountRaw)) : null;
  if (!vehicleId) throw new Error("차량을 고르세요.");
  if (!/^\d{1,2}:\d{2}$/.test(time)) throw new Error("예약 시간을 입력하세요.");
  if (amount != null && (!Number.isFinite(amount) || amount < 0 || amount > 10_000_000)) throw new Error("금액이 올바르지 않습니다.");

  const { data: vehicle } = await supabase.from("vehicles").select("id,plate_number,driver_name").eq("id", vehicleId).single();
  if (!vehicle) throw new Error("차량을 찾을 수 없습니다.");
  const { data: locked } = await supabase
    .from("vehicle_month_expenses").select("vehicle_id").eq("month", date.slice(0, 7)).eq("vehicle_id", vehicleId).eq("status", "confirmed");
  if (locked?.length) throw new Error("이 차량은 그 달 정산을 확정해서 넣을 수 없습니다. 차량별 월정산에서 확정을 해제하세요.");

  const { data: runs } = await supabase.from("dispatch_runs").select("id,status").eq("service_date", date).order("created_at", { ascending: false });
  const wanted = String(formData.get("runId") ?? "");
  let runId = (runs ?? []).find((r) => r.id === wanted)?.id ?? (runs ?? []).find((r) => r.status === "confirmed")?.id ?? runs?.[0]?.id;
  if (!runId) {
    const { data: run, error } = await supabase
      .from("dispatch_runs").insert({ service_date: date, status: "draft", options: {}, summary: {}, created_by: user.id }).select("id").single();
    if (error || !run) throw new Error(error?.message ?? "배차를 만들지 못했습니다.");
    runId = run.id;
  }

  const name = driverName || ko(vehicle.driver_name) || "";
  const { data: booking, error: bErr } = await supabase
    .from("bookings")
    .insert({
      service_date: date, source: OWN_CALL_SOURCE, pax: 1, pickup_at: `${date}T${time.padStart(5, "0")}:00+09:00`,
      fare: amount, trip_type: content, memo: content, fixed_vehicle_id: vehicleId,
      raw: { 기사: `${vehicle.plate_number.slice(-4)} ${name}`.trim(), 내용: content ?? "외부오더", 입력: "직접" },
    })
    .select("id")
    .single();
  if (bErr || !booking) throw new Error(bErr?.message ?? "저장하지 못했습니다.");
  const { error: aErr } = await supabase
    .from("dispatch_assignments").insert({ run_id: runId, booking_id: booking.id, vehicle_id: vehicleId, fare: amount ?? 0 });
  if (aErr) throw new Error(aErr.message);
  revalidatePath("/admin/dispatch");
  redirect(`/admin/dispatch?date=${date}&run=${runId}#own-calls`);
}

/** 직접 넣은 외부에서 받은 콜 삭제 (예약을 지우면 배차 내역도 함께 지워진다) */
export async function deleteOwnCall(formData: FormData) {
  const { supabase } = await assertAdmin();
  const bookingId = String(formData.get("bookingId"));
  const date = String(formData.get("date"));
  const { data: b } = await supabase.from("bookings").select("source").eq("id", bookingId).single();
  if (b?.source !== OWN_CALL_SOURCE) throw new Error("외부에서 받은 콜만 여기서 지울 수 있습니다.");
  const { error } = await supabase.from("bookings").delete().eq("id", bookingId);
  if (error) throw new Error(error.message);
  revalidatePath("/admin/dispatch");
  redirect(`/admin/dispatch?date=${date}#own-calls`);
}

export async function unconfirmRun(formData: FormData) {
  const { supabase } = await assertAdmin();
  const runId = String(formData.get("runId"));
  const { data: run } = await supabase.from("dispatch_runs").update({ status: "draft", confirmed_at: null }).eq("id", runId).select("service_date").single();
  revalidatePath("/admin/dispatch");
  redirect(`/admin/dispatch?date=${run?.service_date ?? ""}&run=${runId}`);
}

export type { SheetImportResult } from "@/lib/dispatch/sheetImport";

/**
 * 구글 시트 배차표를 그대로 전산에 반영한다 (자세한 내용은 importSheetDispatchWith).
 */
export async function importSheetDispatch(
  filename: string,
  rows: SheetBooking[],
  cancelledNos: string[] = [],
  opts: { confirm?: boolean; reviews?: GoodReview[] } = {},
): Promise<SheetImportResult> {
  const { supabase, user } = await assertAdmin();
  const r = await importSheetDispatchWith(supabase, user.id, filename, rows, cancelledNos, opts);
  revalidatePath("/admin");
  revalidatePath("/admin/dispatch");
  revalidatePath("/admin/vehicles");
  revalidatePath("/admin/vehicle-settlement");
  return r;
}
