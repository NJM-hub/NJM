import { haversineKm, type LatLng } from "@/lib/dispatch/geo";

/** 확정 배차에서 뽑은 차량의 콜 1건 */
export type VehicleCall = {
  pickupAt: string;
  tripType: string | null;
  place: string | null;
  pickup: LatLng | null;
  pax: number | null;
};

export type CallRisk = "late" | "tight" | "ok" | "unknown";

export type NextCallCheck = {
  call: VehicleCall;
  /** 픽업까지 남은 분 */
  minutesLeft: number;
  /** 현재 위치 → 출발지 예상 도로거리(km). 출발지 좌표를 모르면 null */
  km: number | null;
  /** 예상 이동 시간(분). 출발지 좌표를 모르면 null */
  travelMin: number | null;
  risk: CallRisk;
};

export const RISK_LABEL: Record<CallRisk, string> = { late: "늦을 수 있음", tight: "빠듯함", ok: "여유", unknown: "위치 모름" };

/** 이동시간 외에 남겨 둘 여유(분). 이보다 적게 남으면 '빠듯함' */
export const TIGHT_SLACK_MIN = 15;

/**
 * 차량의 다음 콜과 현재 위치를 비교한다.
 * 이동시간 = 직선거리 × 도로보정계수 ÷ 평균속도 (자동 배차와 같은 방식)
 */
export function checkNextCall(
  position: LatLng,
  calls: VehicleCall[],
  now: number,
  opts: { avgSpeedKmh: number; roadFactor: number },
): NextCallCheck | null {
  const upcoming = calls
    .map((c) => ({ c, t: Date.parse(c.pickupAt) }))
    .filter((x) => !Number.isNaN(x.t) && x.t > now)
    .sort((a, b) => a.t - b.t)[0];
  if (!upcoming) return null;

  const minutesLeft = Math.round((upcoming.t - now) / 60_000);
  if (!upcoming.c.pickup) return { call: upcoming.c, minutesLeft, km: null, travelMin: null, risk: "unknown" };

  const km = haversineKm(position, upcoming.c.pickup) * opts.roadFactor;
  const travelMin = Math.round((km / opts.avgSpeedKmh) * 60);
  const slack = minutesLeft - travelMin;
  const risk: CallRisk = slack < 0 ? "late" : slack < TIGHT_SLACK_MIN ? "tight" : "ok";
  return { call: upcoming.c, minutesLeft, km, travelMin, risk };
}
