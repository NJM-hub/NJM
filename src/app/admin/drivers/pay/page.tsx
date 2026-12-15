import Link from "next/link";
import { notFound } from "next/navigation";
import { SubmitButton } from "@/components/SubmitButton";
import { requireViewer } from "@/lib/auth";
import { decrypt } from "@/lib/crypto";
import { canonicalDriver, parseDriverAliases } from "@/lib/driverAlias";
import { fmtDateTime, isMonth, won } from "@/lib/format";
import { formatRrn } from "@/lib/pii";
import { loadSettings } from "@/lib/settings";
import { loadVehicleMonth } from "@/lib/settlement/vehicleMonthlyLoad";
import { ko } from "@/lib/ko";
import { saveDriverMonthNote } from "../rosterActions";

const monthLabel = (m: string) => `${m.slice(2, 4)}년 ${Number(m.slice(5))}월`;
const norm = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, "");

type Roster = { id: string; name: string; name_zh: string | null; vehicle_id: string | null; rrn_enc: string | null; bank_name: string | null; bank_account_enc: string | null; account_holder: string | null };

/** 월별 기사 지급표: 차량별 월정산의 기사(정산 단위)마다 명단의 주민번호·계좌와 실제 지급액 */
export default async function DriverPayPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const { month } = await searchParams;
  if (!isMonth(month)) notFound();
  const { supabase } = await requireViewer();
  const [report, settings, { data: rosterRows }, { data: notes }] = await Promise.all([
    loadVehicleMonth(supabase, month),
    loadSettings(supabase),
    supabase.from("driver_roster").select("id,name,name_zh,vehicle_id,rrn_enc,bank_name,bank_account_enc,account_holder"),
    supabase.from("driver_month_notes").select("unit_key,note,paid,paid_at,carry_over").eq("month", month),
  ]);
  // 지난달 지급표에서 "이월"로 둔 기사의 지난달 지급액을 이번 달에 더한다
  const prevMonth = (() => { const [y, m] = month.split("-").map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`; })();
  const { data: prevCarry } = await supabase.from("driver_month_notes").select("unit_key").eq("month", prevMonth).eq("carry_over", true);
  const carryIn = new Map<string, { amount: number; plate: string; vehicleId: string; key: string }>();
  if (prevCarry?.length) {
    const prevReport = await loadVehicleMonth(supabase, prevMonth);
    for (const c of prevCarry) {
      const v = prevReport.vehicles.find((x) => x.key === c.unit_key);
      if (!v) continue;
      const name = v.operator || v.driverName || "";
      const o = carryIn.get(name);
      carryIn.set(name, { amount: (o?.amount ?? 0) + v.payout.pay, plate: v.plate, vehicleId: v.vehicleId, key: `carry~${v.key}` });
    }
  }
  const aliases = parseDriverAliases(settings.driver_aliases);
  const key = (n: string | null | undefined) => norm(canonicalDriver(n ?? "", aliases) ?? n);
  const roster = (rosterRows ?? []) as Roster[];
  // 같은 이름이 여럿이면 같은 차량을 먼저
  const find = (name: string, vehicleId: string) => {
    // 한국어 이름, 또는 중국어 이름(그대로·한국어로 바꾼 것)이 정산 이름과 같으면 같은 기사
    const list = roster.filter((r) => [r.name, r.name_zh, ko(r.name_zh)].some((n) => n && key(n) === key(name)));
    return list.find((r) => r.vehicle_id === vehicleId) ?? list[0] ?? null;
  };
  const noteOf = new Map((notes ?? []).map((n) => [n.unit_key as string, n as { note: string | null; paid: boolean; paid_at: string | null; carry_over: boolean }]));

  // 이월받을 기사가 이번 달 정산에 없으면 이월분만 한 줄로
  const units = [
    ...report.vehicles.map((v) => ({ key: v.key, vehicleId: v.vehicleId, plate: v.plate, name: v.operator || v.driverName || "", status: v.status as string, pay: v.payout.pay })),
    ...[...carryIn].filter(([n]) => !report.vehicles.some((v) => (v.operator || v.driverName) === n))
      .map(([n, c]) => ({ key: c.key, vehicleId: c.vehicleId, plate: c.plate, name: n, status: "confirmed", pay: 0 })),
  ];
  const carried = new Set<string>();
  const rows = units.map((v) => {
    const name = v.name;
    // 같은 기사가 여러 줄이면 이월분은 첫 줄에만
    const carry = name && !carried.has(name) ? carryIn.get(name)?.amount ?? 0 : 0;
    if (carry) carried.add(name);
    const r = name ? find(name, v.vehicleId) : null;
    const rrn = r ? decrypt(r.rrn_enc) : null;
    return {
      key: v.key, plate: v.plate, name, status: v.status, pay: v.pay + carry, base: v.pay, carry,
      rrn: rrn ? formatRrn(rrn) : null,
      account: r ? [r.bank_name, decrypt(r.bank_account_enc), r.account_holder && r.account_holder !== r.name ? `(${r.account_holder})` : null].filter(Boolean).join(" ") || null : null,
      inRoster: !!r,
      note: noteOf.get(v.key)?.note ?? "",
      paid: noteOf.get(v.key)?.paid ?? false,
      carryOver: noteOf.get(v.key)?.carry_over ?? false,
      paidAt: noteOf.get(v.key)?.paid_at ?? null,
    };
  });
  const total = rows.reduce((s, r) => s + r.pay, 0);
  const paidTotal = rows.filter((r) => r.paid).reduce((s, r) => s + r.pay, 0);
  const paidCount = rows.filter((r) => r.paid).length;
  const carryRows = rows.filter((r) => r.carryOver);
  const carryTotal = carryRows.reduce((s, r) => s + r.pay, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-baseline gap-3">
        <Link href="/admin/drivers" className="text-sm text-blue-700 underline">← 기사 관리</Link>
        <h1 className="page-title">{monthLabel(month)} 기사 지급표</h1>
      </div>
      <form className="card flex flex-wrap items-end gap-3">
        <div>
          <label className="label" htmlFor="month">지급 월</label>
          <input id="month" type="month" name="month" defaultValue={month} required className="input" />
        </div>
        <button className="btn-secondary">조회</button>
      </form>
      <p className="text-sm text-gray-500">
        지급액은 차량별 월정산의 실제 지급액(원천세 뺀 금액)입니다. 주민번호·계좌는 기사 관리의 소속 기사 명단에서 이름으로 찾아옵니다.
      </p>
      <div className="card overflow-x-auto !p-0">
        <table className="table">
          <thead>
            <tr><th>차량</th><th>기사</th><th>주민번호</th><th>계좌번호</th><th className="text-right">지급액</th><th>지급 / 비고</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const f = `note-${r.key}`;
              return (
                <tr key={r.key} className={r.paid ? "bg-green-50" : r.carryOver ? "bg-amber-50" : ""}>
                  <td className="whitespace-nowrap">{r.plate}</td>
                  <td className="whitespace-nowrap">
                    {r.name || "-"}
                    {r.status !== "confirmed" && <span className="badge ml-1 bg-gray-100 text-gray-600">미확정</span>}
                  </td>
                  <td className="whitespace-nowrap">{r.rrn ?? <span className="text-xs text-red-600">{r.inRoster ? "없음" : "명단에 없음"}</span>}</td>
                  <td className="whitespace-nowrap">{r.account ?? <span className="text-xs text-red-600">{r.inRoster ? "없음" : "명단에 없음"}</span>}</td>
                  <td className={`whitespace-nowrap text-right font-semibold ${r.pay < 0 ? "text-red-600" : ""}`}>
                    {won(r.pay)}
                    {r.carry > 0 && <div className="text-xs font-normal text-amber-700">{monthLabel(month)} {won(r.base)} + {Number(prevMonth.slice(5))}월 이월 {won(r.carry)}</div>}
                  </td>
                  <td className="whitespace-nowrap">
                    <form id={f} action={saveDriverMonthNote} className="flex gap-1">
                      <input type="hidden" name="month" value={month} />
                      <input type="hidden" name="unitKey" value={r.key} />
                      <select name="paid" defaultValue={r.paid ? "1" : r.carryOver ? "2" : "0"} className={`input !w-28 !py-1 ${r.paid ? "text-green-700" : r.carryOver ? "text-amber-700" : "text-red-600"}`}>
                        <option value="0">미지급</option>
                        <option value="1">지급완료</option>
                        <option value="2">이월</option>
                      </select>
                      <input name="note" defaultValue={r.note} placeholder="비고" className="input !w-48 !py-1" />
                      <SubmitButton className="btn-secondary !px-2 !py-1 text-xs" pendingText="...">저장</SubmitButton>
                    </form>
                    {r.paid && r.paidAt && <div className="mt-0.5 text-xs text-green-700">지급완료 {fmtDateTime(r.paidAt)}</div>}
                    {r.carryOver && <div className="mt-0.5 text-xs text-amber-700">다음 달 지급표에 더해집니다</div>}
                  </td>
                </tr>
              );
            })}
            {!rows.length && <tr><td colSpan={6} className="text-gray-500">{monthLabel(month)} 정산 내역이 없습니다.</td></tr>}
          </tbody>
          {rows.length > 0 && (
            <tfoot>
              <tr className="font-semibold">
                <td className="px-3 py-2">합계 ({rows.length}명)</td><td /><td /><td />
                <td className="px-3 py-2 text-right">{won(total)}</td>
                <td className="px-3 py-2 text-sm font-normal">
                  <span className="text-green-700">지급완료 {paidCount}명 {won(paidTotal)}</span>
                  <span className="ml-3 text-red-600">미지급 {rows.length - paidCount - carryRows.length}명 {won(total - paidTotal - carryTotal)}</span>
                  {carryRows.length > 0 && <span className="ml-3 text-amber-700">이월 {carryRows.length}명 {won(carryTotal)}</span>}
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
