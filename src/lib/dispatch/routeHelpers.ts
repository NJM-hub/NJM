import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { DispatchBooking, DispatchVehicle } from "@/lib/dispatch/algorithm";
import { gradeRequired, parseVehicleClass } from "@/lib/dispatch/vehicleClass";
import { areaLocation } from "@/lib/areas";
import { geocodeAddresses } from "@/lib/geocode";

export type BookingRow = {
  id: string;
  pickup_at: string | null;
  duration_min: number | null;
  pickup_address: string | null;
  pickup_lat: number | null;
  pickup_lng: number | null;
  dropoff_address: string | null;
  dropoff_lat: number | null;
  dropoff_lng: number | null;
  pax: number;
  fare: number | null;
  vehicle_class: string | null;
  wait_min: number | null;
  pickup_place: string | null;
  dropoff_place: string | null;
  pickup_geo: string | null;
  dropoff_geo: string | null;
  fixed_vehicle_id?: string | null;
  memo?: string | null;
};

export type VehicleRow = {
  id: string;
  jiip?: boolean | null;
  seats: number;
  grade: string | null;
  base_address: string | null;
  base_lat: number | null;
  base_lng: number | null;
};

export const pt = (lat: number | null, lng: number | null) => (lat != null && lng != null ? { lat, lng } : null);

export function toDispatchBooking(b: BookingRow): DispatchBooking {
  const cls = parseVehicleClass(b.vehicle_class);
  return {
    minSeats: cls.seats,
    grade: gradeRequired(cls.grade),
    waitMin: b.wait_min,
    fixedVehicleId: b.fixed_vehicle_id ?? null,
    id: b.id,
    pickupAt: b.pickup_at ? new Date(b.pickup_at).getTime() : null,
    durationMin: b.duration_min,
    pickup: pt(b.pickup_lat, b.pickup_lng),
    dropoff: pt(b.dropoff_lat, b.dropoff_lng),
    pax: b.pax,
  };
}

export function toDispatchVehicle(v: VehicleRow): DispatchVehicle {
  return { id: v.id, seats: v.seats, grade: v.grade, base: pt(v.base_lat, v.base_lng) };
}

/**
 * 좌표가 없거나 대략 위치(구 중심)인 예약의 주소를 지도 검색으로 정확한 좌표로 바꾼다.
 * 시간 안에 못 찾은 곳은 구·동네 중심 좌표로 추정해서라도 거리를 계산한다.
 */
export async function fillCoordinates(
  db: SupabaseClient,
  bookings: BookingRow[],
  vehicles: VehicleRow[],
) {
  const need = (lat: number | null, geo: string | null) => lat == null || geo === "area";
  const addrs: string[] = [];
  for (const b of bookings) {
    if (need(b.pickup_lat, b.pickup_geo)) addrs.push(...[b.pickup_address, b.pickup_place].filter((x): x is string => !!x));
    if (need(b.dropoff_lat, b.dropoff_geo)) addrs.push(...[b.dropoff_address, b.dropoff_place].filter((x): x is string => !!x));
  }
  for (const v of vehicles) if (v.base_lat == null && v.base_address) addrs.push(v.base_address);
  if (!addrs.length) return;
  const geo = await geocodeAddresses(db, addrs);
  const lookup = (a: string | null) => (a ? geo.get(a.trim()) ?? null : null);

  type Fix = { lat: number; lng: number; geo: "exact" | "area" };
  const locate = (addr: string | null, place: string | null): Fix | null => {
    // 상세 주소로 못 찾으면 장소명(호텔명), 그래도 없으면 구·동네 중심
    const exact = lookup(addr) ?? lookup(place);
    if (exact) return { ...exact, geo: "exact" };
    const area = areaLocation(addr, place);
    return area ? { ...area, geo: "area" } : null;
  };

  const updates: PromiseLike<unknown>[] = [];
  for (const b of bookings) {
    const p = need(b.pickup_lat, b.pickup_geo) ? locate(b.pickup_address, b.pickup_place) : null;
    const d = need(b.dropoff_lat, b.dropoff_geo) ? locate(b.dropoff_address, b.dropoff_place) : null;
    const changed = (f: Fix | null, geoNow: string | null) => f && !(f.geo === "area" && geoNow === "area");
    if (!changed(p, b.pickup_geo) && !changed(d, b.dropoff_geo)) continue;
    if (p) [b.pickup_lat, b.pickup_lng, b.pickup_geo] = [p.lat, p.lng, p.geo];
    if (d) [b.dropoff_lat, b.dropoff_lng, b.dropoff_geo] = [d.lat, d.lng, d.geo];
    updates.push(
      db.from("bookings").update({
        pickup_lat: b.pickup_lat, pickup_lng: b.pickup_lng, pickup_geo: b.pickup_geo,
        dropoff_lat: b.dropoff_lat, dropoff_lng: b.dropoff_lng, dropoff_geo: b.dropoff_geo,
      }).eq("id", b.id),
    );
  }
  for (const v of vehicles) {
    const p = v.base_lat == null ? lookup(v.base_address) ?? areaLocation(v.base_address) : null;
    if (!p) continue;
    [v.base_lat, v.base_lng] = [p.lat, p.lng];
    updates.push(db.from("vehicles").update({ base_lat: p.lat, base_lng: p.lng }).eq("id", v.id));
  }
  await Promise.all(updates);
}

