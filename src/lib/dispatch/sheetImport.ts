import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { simulateRoute, type DispatchOptions } from "@/lib/dispatch/algorithm";
import { dispatchOptionsOf, fareRulesOf, loadSettings } from "@/lib/settings";
import { fareFor, GOOD_REVIEW_BONUS, vehicleFare } from "@/lib/settlement/fare";
import { OWN_CALL_SOURCE, parseDriverCell, type GoodReview, type SheetBooking } from "@/lib/kkday/sheet";
import { planSheetVehicles, sheetVehicleKey } from "@/lib/dispatch/sheetPlan";
import { saveBookingsWith } from "@/lib/upload/saveBookings";
import { fillCoordinates, toDispatchBooking, toDispatchVehicle, type VehicleRow } from "@/lib/dispatch/routeHelpers";

export type SheetImportResult =
  | {
      ok: true; count: number; dates: string[]; assigned: number; external: number; unassigned: number; ownCalls: number;
      /** 차량 목록에 없어 미배정으로 둔 시트 차량(번호 뒤 4자리 또는 기사명) */
      unmatchedVehicles: string[];
      /** 날짜별로 만든 배차 id */
      runIds: Record<string, string>;
      /** 굿리뷰: 적용된 예약번호 / 예약(확정 배차)을 못 찾은 번호 / 다른 차량이 운행한 번호 */
      review: { total: number; applied: string[]; notFound: string[]; otherVehicle: string[] };
    }
  | { ok: false; error: string };

/**
 * 구글 시트 배차표를 그대로 전산에 반영한다.
 * 예약을 저장하고, 시트의 기사/차량(차량번호 뒤 4자리)을 차량 목록과 맞춰 (차량 목록은 고치지 않는다. 없는 차량의 건은 미배정)
 * 날짜별로 시트와 똑같은 배차를 만들어 확정한다. 금액만 적힌 건은 외부 배차로 기록한다.
 * 표 아래 기사별 칸의 자체 콜은 출처(driver_own)를 달아 그 기사 차량에 고정한다.
 */
export async function importSheetDispatchWith(
  supabase: SupabaseClient,
  userId: string,
  filename: string,
  rows: SheetBooking[],
  cancelledNos: string[] = [],
  /** confirm: false 면 확정하지 않고 초안으로 만든다 (확인 후 배차 확정을 직접 누름). 기존 확정본은 그대로 둔다
   *  reviews: 시트 기사 칸 아래의 굿리뷰 예약번호 */
  { confirm = true, reviews = [] }: { confirm?: boolean; reviews?: GoodReview[] } = {},
): Promise<SheetImportResult> {
  const saved = await saveBookingsWith(supabase, userId, filename, rows);
  if (!saved.ok) return saved;
  // 시트에서 취소 표시된 예약은 전산에서도 지운다 (배차 내역은 함께 삭제됨)
  if (cancelledNos.length) {
    const { error } = await supabase.from("bookings").delete().in("booking_no", cancelledNos).in("service_date", saved.dates);
    if (error) return { ok: false, error: error.message };
  }
  const settings = await loadSettings(supabase);
  const opts: DispatchOptions = dispatchOptionsOf(settings);
  const valid = rows.filter((r) => r.serviceDate);

  // 1. 차량 맞추기 (차량 목록은 새로 만들거나 고치지 않는다)
  const { data: vehicles, error: vErr } = await supabase.from("vehicles").select("id,plate_number,driver_name");
  if (vErr) return { ok: false, error: vErr.message };
  const plan = planSheetVehicles(valid, vehicles ?? []);
  const vehicleOf = new Map(plan.matched);
  const unmatchedVehicles = plan.create.map((c) => c.key);

  // 기사 자체 콜: 차량 고정, 시트에서 지워진 자체 콜은 삭제
  const ownSheet = valid.filter((r) => r.source === OWN_CALL_SOURCE && r.bookingNo);
  const ownByVehicle = new Map<string, string[]>();
  for (const r of ownSheet) {
    const vid = vehicleOf.get(sheetVehicleKey(r) ?? "");
    if (vid) ownByVehicle.set(vid, [...(ownByVehicle.get(vid) ?? []), r.bookingNo!]);
  }
  for (const [vid, nos] of ownByVehicle) {
    const { error } = await supabase.from("bookings").update({ fixed_vehicle_id: vid }).in("booking_no", nos).in("service_date", saved.dates);
    if (error) return { ok: false, error: error.message };
  }
  for (const date of saved.dates) {
    const keep = ownSheet.filter((r) => r.serviceDate === date).map((r) => r.bookingNo!);
    let q = supabase.from("bookings").delete().eq("service_date", date).eq("source", OWN_CALL_SOURCE);
    if (keep.length) q = q.not("booking_no", "in", `(${keep.map((n) => `"${n}"`).join(",")})`);
    const { error } = await q;
    if (error) return { ok: false, error: error.message };
  }

  const { data: drivers } = await supabase.from("drivers").select("id,vehicle_id").eq("status", "approved").not("vehicle_id", "is", null);
  const driverOf = new Map((drivers ?? []).map((d) => [d.vehicle_id as string, d.id as string]));

  // 2. 날짜별 배차 만들기
  const totals = { assigned: 0, external: 0, unassigned: 0, ownCalls: 0 };
  const runIds: Record<string, string> = {};
  for (const date of saved.dates) {
    const sheetRows = valid.filter((r) => r.serviceDate === date);
    const sheetByNo = new Map(sheetRows.filter((r) => r.bookingNo).map((r) => [r.bookingNo!, r]));
    const { data: bookings, error: bErr } = await supabase
      .from("bookings")
      .select("id,booking_no,pickup_at,duration_min,pickup_address,pickup_lat,pickup_lng,dropoff_address,dropoff_lat,dropoff_lng,pax,fare,vehicle_class,wait_min,pickup_place,dropoff_place,pickup_geo,dropoff_geo,source,memo")
      .eq("service_date", date);
    if (bErr || !bookings) return { ok: false, error: bErr?.message ?? "예약을 불러오지 못했습니다." };

    const vehicleIdOf = (b: { booking_no: string | null }) => {
      const r = b.booking_no ? sheetByNo.get(b.booking_no) : undefined;
      const k = r ? sheetVehicleKey(r) : null;
      return k ? vehicleOf.get(k) ?? null : null;
    };
    const usedIds = [...new Set(bookings.map(vehicleIdOf).filter((v): v is string => !!v))];
    const { data: used } = usedIds.length
      ? await supabase.from("vehicles").select("id,seats,grade,base_address,base_lat,base_lng,jiip").in("id", usedIds)
      : { data: [] as VehicleRow[] };
    await fillCoordinates(supabase, bookings, used ?? []);

    type Row = {
      run_id?: string; booking_id: string; vehicle_id: string | null; driver_id: string | null; seq: number | null;
      ready_at: string | null; deadhead_km: number | null; deadhead_min: number | null; unassigned_reason: string | null; fare: number;
    };
    const rowsOut: Row[] = [];
    for (const v of used ?? []) {
      const own = bookings.filter((b) => vehicleIdOf(b) === v.id).sort((p, q) => (p.pickup_at ?? "").localeCompare(q.pickup_at ?? ""));
      const timed = own.map(toDispatchBooking).filter((b) => b.pickupAt != null) as Parameters<typeof simulateRoute>[1];
      // 시트대로 배정하므로 콜 수 제한 없이 동선만 계산 (시간상 무리한 동선이면 순번만 매긴다)
      const stops = simulateRoute(toDispatchVehicle(v), timed, { ...opts, maxCallsPerVehicle: Number.MAX_SAFE_INTEGER });
      const timedIds = timed.map((b) => b.id);
      for (const b of own) {
        const s = stops?.find((x) => x.bookingId === b.id);
        const idx = timedIds.indexOf(b.id);
        rowsOut.push({
          booking_id: b.id, vehicle_id: v.id, driver_id: driverOf.get(v.id) ?? null, seq: s?.seq ?? (idx >= 0 ? idx + 1 : null),
          ready_at: s ? new Date(s.readyAt).toISOString() : null, deadhead_km: s?.deadheadKm ?? null, deadhead_min: s?.deadheadMin ?? null,
          unassigned_reason: null, fare: b.source === OWN_CALL_SOURCE ? b.fare ?? 0 : vehicleFare(b, fareRulesOf(settings), v.jiip, date),
        });
      }
    }
    for (const b of bookings) {
      if (vehicleIdOf(b)) continue;
      const d = b.booking_no ? sheetByNo.get(b.booking_no)?.sheetDriver : undefined;
      const reason = d === undefined ? "NOT_IN_SHEET" : d?.kind === "external" ? "EXTERNAL" : d?.kind === "vehicle" ? "SHEET_NO_VEHICLE" : "SHEET_EMPTY";
      rowsOut.push({
        booking_id: b.id, vehicle_id: null, driver_id: null, seq: null, ready_at: null, deadhead_km: null, deadhead_min: null,
        unassigned_reason: reason, fare: d?.kind === "external" ? d.fare : fareFor(b, fareRulesOf(settings)),
      });
    }

    const assigned = rowsOut.filter((r) => r.vehicle_id).length;
    const external = rowsOut.filter((r) => r.unassigned_reason === "EXTERNAL").length;
    const ownCalls = bookings.filter((b) => b.source === OWN_CALL_SOURCE).length;
    const byReason: Record<string, number> = {};
    for (const r of rowsOut) if (r.unassigned_reason && r.unassigned_reason !== "EXTERNAL") byReason[r.unassigned_reason] = (byReason[r.unassigned_reason] ?? 0) + 1;
    const summary = {
      totalBookings: rowsOut.length,
      assigned,
      external,
      ownCalls,
      unassigned: rowsOut.length - assigned - external,
      vehiclesUsed: usedIds.length,
      totalDeadheadKm: Math.round(rowsOut.reduce((s, r) => s + (r.deadhead_km ?? 0), 0)),
      byReason,
      extraVehiclesNeeded: 0,
    };
    totals.assigned += assigned;
    totals.external += external;
    totals.unassigned += summary.unassigned;
    totals.ownCalls += ownCalls;

    // 확정: 시트가 최종 배차이므로 확정본으로 만든다 (기존 확정본은 초안으로 남기고, 이전 초안은 정리)
    // 초안: 이전 초안만 정리하고 확정본은 새 초안을 확정할 때까지 유지
    await supabase.from("dispatch_runs").delete().eq("service_date", date).eq("status", "draft");
    if (confirm) await supabase.from("dispatch_runs").update({ status: "draft", confirmed_at: null }).eq("service_date", date).eq("status", "confirmed");
    const { data: run, error: rErr } = await supabase
      .from("dispatch_runs")
      .insert({
        service_date: date,
        status: confirm ? "confirmed" : "draft",
        confirmed_at: confirm ? new Date().toISOString() : null,
        options: { ...opts, vehicleIds: usedIds, source: "sheet", filename },
        summary,
        created_by: userId,
      })
      .select("id")
      .single();
    if (rErr || !run) return { ok: false, error: rErr?.message ?? "배차 저장 실패" };
    const { error: aErr } = await supabase.from("dispatch_assignments").insert(rowsOut.map((r) => ({ ...r, run_id: run.id })));
    if (aErr) return { ok: false, error: aErr.message };
    runIds[date] = run.id;
  }

  const review = await saveGoodReviews(supabase, reviews, saved.dates, vehicles ?? []);

  return { ok: true, count: saved.count, dates: saved.dates, ...totals, unmatchedVehicles, runIds, review };
}

/**
 * 굿리뷰 저장: 시트 날짜별로 시트에 적힌 것만 남긴다 (지운 번호는 빠진다).
 * 기사 칸의 차량번호 뒤 4자리로 차량을 찾고, 그 예약을 실제로 그 차량이 운행했는지 확인한다.
 */
async function saveGoodReviews(db: SupabaseClient, reviews: GoodReview[], dates: string[], vehicles: { id: string; plate_number: string; driver_name: string | null }[]) {
  const list = reviews.filter((r) => dates.includes(r.date));
  const vehicleOf = (label: string) => {
    const d = parseDriverCell(label);
    const suffix = d?.kind === "vehicle" ? d.plateSuffix : null;
    if (!suffix) return null;
    const hits = vehicles.filter((v) => v.plate_number.replace(/\D/g, "").endsWith(suffix));
    return (hits.find((v) => d?.kind === "vehicle" && v.driver_name === d.driverName) ?? hits[0])?.id ?? null;
  };
  for (const date of dates) {
    const keep = list.filter((r) => r.date === date).map((r) => r.bookingNo);
    let q = db.from("good_reviews").delete().eq("sheet_date", date);
    if (keep.length) q = q.not("booking_no", "in", `(${keep.map((n) => `"${n}"`).join(",")})`);
    await q;
  }
  const out = { total: list.length, applied: [] as string[], notFound: [] as string[], otherVehicle: [] as string[] };
  if (!list.length) return out;
  const rows = list.map((r) => ({ booking_no: r.bookingNo, driver_label: r.driver, vehicle_id: vehicleOf(r.driver), sheet_date: r.date, amount: GOOD_REVIEW_BONUS }));
  const { error } = await db.from("good_reviews").upsert(rows);
  if (error) throw new Error(error.message);
  // 확인: 그 예약의 확정 배차 차량
  const { data: found } = await db
    .from("bookings")
    .select("booking_no,dispatch_assignments(vehicle_id,dispatch_runs!inner(status))")
    .in("booking_no", rows.map((r) => r.booking_no))
    .eq("dispatch_assignments.dispatch_runs.status", "confirmed");
  for (const r of rows) {
    const b = (found ?? []).find((x) => x.booking_no === r.booking_no);
    const vids = ((b?.dispatch_assignments ?? []) as { vehicle_id: string | null }[]).map((a) => a.vehicle_id);
    if (!b || !vids.length) out.notFound.push(r.booking_no);
    else if (r.vehicle_id && !vids.includes(r.vehicle_id)) out.otherVehicle.push(r.booking_no);
    else out.applied.push(r.booking_no);
  }
  return out;
}
