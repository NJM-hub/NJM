/**
 * IMS.Connect FMS (차량 관제) 응답 → 화면용 데이터.
 * 네트워크 없이 테스트할 수 있도록 순수 함수만 둔다. 호출은 ./client.ts
 */

/** 위치 목록 API(clustered-location-list-stable)의 차량 1대 */
export type FmsLocation = {
  id: number;
  number: string;
  latitude: number;
  longitude: number;
  isRunning: boolean;
  isBadConnection: boolean;
  isDeviceNormal: boolean;
};

/** 위치 목록 API 응답의 셀 (지도 영역을 나눈 칸) */
export type FmsCell = { carNum: number; locationList: FmsLocation[] | null };

/** 차량 상세 API(by-ids)에서 화면에 쓰는 항목만 */
export type FmsCarDetail = {
  id: number;
  number: string;
  manufacturer?: string | null;
  modelName?: string | null;
  isRunning?: boolean;
  isBadConnection?: boolean;
  isGpsShade?: boolean;
  location?: { latitude: number; longitude: number } | null;
  locationDateTime?: string | null;
  lastTripEndAddress?: string | null;
  fuelRemainingRate?: number | null;
  batteryVoltage?: number | null;
  isBatteryLow?: boolean;
  isRunningOutOfFuel?: boolean;
  lastMileage?: number | null;
  carTripDailyMileageSummaryDto?: { dailyTotalMileage?: number | null; totalMinute?: number | null; tripCount?: number | null } | null;
};

export type FleetStatus = "running" | "parked" | "bad";

export type FleetCar = {
  id: number;
  number: string;
  model: string | null;
  status: FleetStatus;
  lat: number;
  lng: number;
  address: string | null;
  /** 위치 시각 (KST, "YYYY-MM-DDTHH:mm:ss") */
  locatedAt: string | null;
  fuelRate: number | null;
  lowFuel: boolean;
  battery: number | null;
  lowBattery: boolean;
  gpsShade: boolean;
  todayKm: number | null;
  todayMinutes: number | null;
  todayTrips: number | null;
  mileage: number | null;
};

export const STATUS_LABEL: Record<FleetStatus, string> = { running: "운행중", parked: "주차중", bad: "통신불량" };

/** 셀 배열 → 차량 목록 (중복 id 제거) */
export function flattenLocations(cells: FmsCell[]): FmsLocation[] {
  const seen = new Map<number, FmsLocation>();
  for (const c of cells) for (const l of c.locationList ?? []) seen.set(l.id, l);
  return [...seen.values()];
}

/** 위치 목록 + 상세 + 주소 → 화면용 차량 목록. 운행중 → 주차중 → 통신불량, 같은 상태는 차량번호 순 */
export function buildFleet(locations: FmsLocation[], details: FmsCarDetail[], addresses: (string | null)[]): FleetCar[] {
  const detailOf = new Map(details.map((d) => [d.id, d]));
  const cars = locations.map((l, i): FleetCar => {
    const d = detailOf.get(l.id);
    const bad = l.isBadConnection || d?.isBadConnection === true;
    const running = d?.isRunning ?? l.isRunning;
    const model = [d?.manufacturer, d?.modelName].filter(Boolean).join(" ") || null;
    const daily = d?.carTripDailyMileageSummaryDto;
    return {
      id: l.id,
      number: l.number,
      model,
      status: bad ? "bad" : running ? "running" : "parked",
      lat: l.latitude,
      lng: l.longitude,
      address: addresses[i] || (!running ? d?.lastTripEndAddress ?? null : null),
      locatedAt: d?.locationDateTime ?? null,
      fuelRate: d?.fuelRemainingRate ?? null,
      lowFuel: d?.isRunningOutOfFuel === true,
      battery: d?.batteryVoltage ?? null,
      lowBattery: d?.isBatteryLow === true,
      gpsShade: d?.isGpsShade === true,
      todayKm: daily?.dailyTotalMileage ?? null,
      todayMinutes: daily?.totalMinute ?? null,
      todayTrips: daily?.tripCount ?? null,
      mileage: d?.lastMileage ?? null,
    };
  });
  const order: Record<FleetStatus, number> = { running: 0, parked: 1, bad: 2 };
  return cars.sort((a, b) => order[a.status] - order[b.status] || a.number.localeCompare(b.number, "ko"));
}

const plateKey = (p: string) => p.replace(/\s+/g, "");
const last4 = (p: string) => plateKey(p).match(/(\d{4})$/)?.[1] ?? null;

/**
 * FMS 차량번호 → 우리 차량. 번호 전체가 같으면 그 차량,
 * 아니면 뒤 4자리가 같은 차량이 하나뿐일 때 그 차량 (배차 시트처럼 뒤 4자리만 등록한 경우).
 */
export function matchVehicle<V extends { plate_number: string }>(fmsNumber: string, vehicles: V[]): V | null {
  const key = plateKey(fmsNumber);
  const exact = vehicles.find((v) => plateKey(v.plate_number) === key);
  if (exact) return exact;
  const tail = last4(fmsNumber);
  if (!tail) return null;
  const byTail = vehicles.filter((v) => last4(v.plate_number) === tail);
  return byTail.length === 1 ? byTail[0] : null;
}

/** FMS 시각(KST, 시간대 표기 없음) → 몇 분 전 */
export function minutesAgo(kst: string | null, now = Date.now()): number | null {
  if (!kst) return null;
  const t = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(kst) ? kst : `${kst}+09:00`);
  return Number.isNaN(t) ? null : Math.max(0, Math.round((now - t) / 60_000));
}

/** 카카오맵에서 해당 위치 열기 */
export const kakaoMapLink = (name: string, lat: number, lng: number) =>
  `https://map.kakao.com/link/map/${encodeURIComponent(name)},${lat},${lng}`;
