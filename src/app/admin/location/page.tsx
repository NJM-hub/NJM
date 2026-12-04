import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { env } from "@/lib/env";
import { FmsError, getFleet } from "@/lib/fms/client";
import { checkNextCall, RISK_LABEL, type CallRisk, type VehicleCall } from "@/lib/fms/nextCall";
import { kakaoMapLink, matchVehicle, minutesAgo, STATUS_LABEL, type FleetCar, type FleetStatus } from "@/lib/fms/normalize";
import { todayKst } from "@/lib/format";
import { ko } from "@/lib/ko";
import { loadSettings } from "@/lib/settings";
import { AutoRefresh } from "./AutoRefresh";

const RISK_CLASS: Record<CallRisk, string> = {
  late: "bg-red-100 text-red-800",
  tight: "bg-amber-100 text-amber-800",
  ok: "bg-green-100 text-green-800",
  unknown: "bg-gray-100 text-gray-600",
};

type AssignmentRow = {
  vehicle_id: string;
  bookings: {
    pickup_at: string | null; trip_type: string | null; pickup_place: string | null; pickup_address: string | null;
    pickup_lat: number | null; pickup_lng: number | null; pax: number | null;
  } | null;
};

const hhmm = (iso: string) =>
  new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));

function leftLabel(m: number): string {
  return m < 60 ? `${m}분 뒤` : `${Math.floor(m / 60)}시간 ${m % 60}분 뒤`;
}

/** 오늘·내일 확정 배차의 차량별 콜 (자정 넘는 콜까지) */
async function loadCalls(supabase: Awaited<ReturnType<typeof requireAdmin>>["supabase"]) {
  const today = todayKst();
  const tomorrow = new Date(Date.parse(`${today}T00:00:00+09:00`) + 86_400_000).toISOString().slice(0, 10);
  const { data: runs } = await supabase
    .from("dispatch_runs").select("id,service_date").eq("status", "confirmed").in("service_date", [today, tomorrow]);
  const callsOf = new Map<string, VehicleCall[]>();
  if (!runs?.length) return { callsOf, todayConfirmed: false };
  const { data } = await supabase
    .from("dispatch_assignments")
    .select("vehicle_id,bookings(pickup_at,trip_type,pickup_place,pickup_address,pickup_lat,pickup_lng,pax)")
    .in("run_id", runs.map((r) => r.id))
    .not("vehicle_id", "is", null);
  for (const a of (data ?? []) as unknown as AssignmentRow[]) {
    const b = a.bookings;
    if (!b?.pickup_at) continue;
    const call: VehicleCall = {
      pickupAt: b.pickup_at,
      tripType: b.trip_type,
      place: b.pickup_place || b.pickup_address,
      pickup: b.pickup_lat != null && b.pickup_lng != null ? { lat: b.pickup_lat, lng: b.pickup_lng } : null,
      pax: b.pax,
    };
    callsOf.set(a.vehicle_id, [...(callsOf.get(a.vehicle_id) ?? []), call]);
  }
  return { callsOf, todayConfirmed: runs.some((r) => r.service_date === today) };
}

const STATUS_CLASS: Record<FleetStatus, string> = {
  running: "bg-green-100 text-green-800",
  parked: "bg-gray-100 text-gray-700",
  bad: "bg-red-100 text-red-800",
};

function ago(m: number | null): string {
  if (m == null) return "-";
  if (m < 1) return "방금";
  if (m < 60) return `${m}분 전`;
  if (m < 60 * 24) return `${Math.floor(m / 60)}시간 전`;
  return `${Math.floor(m / 1440)}일 전`;
}

export default async function LocationPage() {
  const { supabase } = await requireAdmin();

  if (!env.fms()) {
    return (
      <div className="space-y-4">
        <h1 className="page-title">차량 위치</h1>
        <div className="card space-y-2 text-sm text-gray-700">
          <p>IMS.Connect FMS(차량 관제) 계정이 아직 연결되지 않았습니다.</p>
          <p>
            Vercel → 프로젝트 → Settings → Environment Variables 에 <code>FMS_EMAIL</code>(FMS 로그인 아이디),{" "}
            <code>FMS_PASSWORD</code>(비밀번호)를 넣고 다시 배포하면 이 화면에 전 차량의 실시간 위치가 나옵니다.
          </p>
        </div>
      </div>
    );
  }

  let fleet: FleetCar[] = [];
  let error: string | null = null;
  try {
    fleet = await getFleet();
  } catch (e) {
    error = e instanceof FmsError ? e.message : "FMS 서버에 연결하지 못했습니다. 잠시 뒤 다시 시도하세요.";
    console.error("FMS 조회 실패", e);
  }

  const [{ data: vehicles }, { data: drivers }, { callsOf, todayConfirmed }, settings] = await Promise.all([
    supabase.from("vehicles").select("id,plate_number,driver_name,jiip"),
    supabase.from("drivers").select("name,vehicle_id").not("vehicle_id", "is", null),
    loadCalls(supabase),
    loadSettings(supabase).catch(() => null),
  ]);
  const driverOf = new Map((drivers ?? []).map((d) => [d.vehicle_id as string, ko(d.name)]));
  const travel = { avgSpeedKmh: settings?.avg_speed_kmh || 40, roadFactor: settings?.road_factor || 1.3 };

  const count = (s: FleetStatus) => fleet.filter((c) => c.status === s).length;
  const now = Date.now();

  const rows = fleet.map((c) => {
    const v = matchVehicle(c.number, vehicles ?? []);
    const next = v ? checkNextCall({ lat: c.lat, lng: c.lng }, callsOf.get(v.id) ?? [], now, travel) : null;
    return { c, v, next };
  });
  const atRisk = rows.filter((r) => r.next?.risk === "late" || r.next?.risk === "tight").length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="page-title !mb-0">차량 위치</h1>
        <AutoRefresh seconds={60} />
      </div>

      {error && <div className="card border-red-200 bg-red-50 text-sm text-red-800">{error}</div>}

      {!todayConfirmed && (
        <div className="card border-amber-200 bg-amber-50 text-sm text-amber-800">
          오늘 확정된 배차가 없어 다음 콜을 대조하지 못했습니다. <Link className="underline" href={`/admin/dispatch?date=${todayKst()}`}>배차</Link>에서 시트를 가져와 확정하면 표시됩니다.
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-5">
        {[
          { label: "전체", value: fleet.length, cls: "" },
          { label: STATUS_LABEL.running, value: count("running"), cls: "text-green-700" },
          { label: STATUS_LABEL.parked, value: count("parked"), cls: "text-gray-700" },
          { label: STATUS_LABEL.bad, value: count("bad"), cls: "text-red-700" },
          { label: "다음 콜 늦을 위험", value: atRisk, cls: atRisk ? "text-red-700" : "text-gray-700" },
        ].map((s) => (
          <div key={s.label} className="card">
            <div className="text-sm text-gray-500">{s.label}</div>
            <div className={`mt-1 text-3xl font-bold ${s.cls}`}>{s.value}</div>
          </div>
        ))}
      </div>

      <div className="card overflow-x-auto !p-0">
        <table className="table">
          <thead>
            <tr>
              <th>차량</th><th>기사</th><th>상태</th><th>현재 위치</th><th>다음 콜</th><th>위치 시각</th><th>연료</th><th>오늘 운행</th><th>배터리</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ c, v, next }) => {
              const driver = v ? driverOf.get(v.id) ?? (v.driver_name ? ko(v.driver_name) : null) : null;
              const m = minutesAgo(c.locatedAt, now);
              return (
                <tr key={c.id}>
                  <td className="whitespace-nowrap">
                    <div className="font-medium">{c.number}</div>
                    <div className="text-xs text-gray-500">{c.model ?? ""}</div>
                  </td>
                  <td className="whitespace-nowrap">
                    {driver ?? <span className="text-gray-400">-</span>}
                    {v?.jiip && <span className="badge ml-1 bg-violet-100 text-violet-800">지입</span>}
                    {!v && <div className="text-xs text-amber-600">차량 미등록</div>}
                  </td>
                  <td className="whitespace-nowrap">
                    <span className={`badge ${STATUS_CLASS[c.status]}`}>{STATUS_LABEL[c.status]}</span>
                    {c.gpsShade && <div className="text-xs text-amber-600">GPS 음영</div>}
                  </td>
                  <td>
                    <a className="text-blue-600 hover:underline" href={kakaoMapLink(c.number, c.lat, c.lng)} target="_blank" rel="noreferrer">
                      {c.address ?? `${c.lat.toFixed(5)}, ${c.lng.toFixed(5)}`}
                    </a>
                  </td>
                  <td className="min-w-48">
                    {next ? (
                      <>
                        <div className="whitespace-nowrap">
                          <span className="font-medium">{hhmm(next.call.pickupAt)}</span>{" "}
                          <span className="text-gray-500">{next.call.tripType ?? ""}</span>{" "}
                          <span className={`badge ${RISK_CLASS[next.risk]}`}>{RISK_LABEL[next.risk]}</span>
                        </div>
                        <div className="text-xs text-gray-500">{next.call.place ?? "-"}</div>
                        <div className="text-xs text-gray-500">
                          {leftLabel(next.minutesLeft)}
                          {next.travelMin != null && ` · 이동 약 ${next.travelMin}분 (${Math.round(next.km ?? 0)}km)`}
                        </div>
                      </>
                    ) : (
                      <span className="text-gray-400">{v ? "남은 콜 없음" : "-"}</span>
                    )}
                  </td>
                  <td className={`whitespace-nowrap ${m != null && m > 30 && c.status === "running" ? "text-amber-600" : ""}`}>
                    {ago(m)}
                    {c.locatedAt && <div className="text-xs text-gray-400">{c.locatedAt.slice(5, 16).replace("T", " ")}</div>}
                  </td>
                  <td className={`whitespace-nowrap ${c.lowFuel || (c.fuelRate != null && c.fuelRate <= 15) ? "font-medium text-red-600" : ""}`}>
                    {c.fuelRate != null ? `${c.fuelRate}%` : "-"}
                  </td>
                  <td className="whitespace-nowrap">
                    {c.todayKm != null ? `${c.todayKm.toLocaleString("ko-KR")}km` : "-"}
                    {c.todayTrips ? <div className="text-xs text-gray-500">{c.todayTrips}회 · {c.todayMinutes ?? 0}분</div> : null}
                  </td>
                  <td className={`whitespace-nowrap ${c.lowBattery ? "font-medium text-red-600" : ""}`}>
                    {c.battery != null ? `${c.battery}V` : "-"}
                  </td>
                </tr>
              );
            })}
            {!fleet.length && !error && (
              <tr><td colSpan={9} className="text-center text-gray-500">FMS에 수신 중인 차량이 없습니다.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <p className="text-sm text-gray-500">
        IMS.Connect FMS(차량 관제)에서 1분마다 받아 옵니다. 주소를 누르면 카카오맵에서 위치를 엽니다.
        기사는 <Link className="text-blue-600" href="/admin/vehicles">차량</Link>에 등록된 차량번호(또는 뒤 4자리)로 연결합니다.
        다음 콜은 오늘·내일 확정 배차에서 가져오고, 현재 위치에서 출발지까지 이동시간(직선거리 × 도로보정 {travel.roadFactor} ÷ 평균 {travel.avgSpeedKmh}km/h, <Link className="text-blue-600" href="/admin/settings">설정</Link>과 같은 값)이
        남은 시간보다 길면 &lsquo;늦을 수 있음&rsquo;, 여유가 15분 미만이면 &lsquo;빠듯함&rsquo;으로 표시합니다.
        시동 제어 등 차량 조작은 <a className="text-blue-600" href="https://fms.imsconnect.co.kr/location" target="_blank" rel="noreferrer">FMS 화면</a>에서 하세요.
      </p>
    </div>
  );
}
