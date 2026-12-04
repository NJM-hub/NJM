import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { env } from "@/lib/env";
import { FmsError, getFleet } from "@/lib/fms/client";
import { kakaoMapLink, matchVehicle, minutesAgo, STATUS_LABEL, type FleetCar, type FleetStatus } from "@/lib/fms/normalize";
import { ko } from "@/lib/ko";
import { AutoRefresh } from "./AutoRefresh";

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

  const [{ data: vehicles }, { data: drivers }] = await Promise.all([
    supabase.from("vehicles").select("id,plate_number,driver_name,jiip"),
    supabase.from("drivers").select("name,vehicle_id").not("vehicle_id", "is", null),
  ]);
  const driverOf = new Map((drivers ?? []).map((d) => [d.vehicle_id as string, ko(d.name)]));

  const count = (s: FleetStatus) => fleet.filter((c) => c.status === s).length;
  const now = Date.now();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="page-title !mb-0">차량 위치</h1>
        <AutoRefresh seconds={60} />
      </div>

      {error && <div className="card border-red-200 bg-red-50 text-sm text-red-800">{error}</div>}

      <div className="grid gap-4 sm:grid-cols-4">
        {[
          { label: "전체", value: fleet.length, cls: "" },
          { label: STATUS_LABEL.running, value: count("running"), cls: "text-green-700" },
          { label: STATUS_LABEL.parked, value: count("parked"), cls: "text-gray-700" },
          { label: STATUS_LABEL.bad, value: count("bad"), cls: "text-red-700" },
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
              <th>차량</th><th>기사</th><th>상태</th><th>현재 위치</th><th>위치 시각</th><th>연료</th><th>오늘 운행</th><th>배터리</th>
            </tr>
          </thead>
          <tbody>
            {fleet.map((c) => {
              const v = matchVehicle(c.number, vehicles ?? []);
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
              <tr><td colSpan={8} className="text-center text-gray-500">FMS에 수신 중인 차량이 없습니다.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <p className="text-sm text-gray-500">
        IMS.Connect FMS(차량 관제)에서 1분마다 받아 옵니다. 주소를 누르면 카카오맵에서 위치를 엽니다.
        기사는 <Link className="text-blue-600" href="/admin/vehicles">차량</Link>에 등록된 차량번호(또는 뒤 4자리)로 연결합니다.
        시동 제어 등 차량 조작은 <a className="text-blue-600" href="https://fms.imsconnect.co.kr/location" target="_blank" rel="noreferrer">FMS 화면</a>에서 하세요.
      </p>
    </div>
  );
}
