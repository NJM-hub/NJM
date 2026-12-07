import Link from "next/link";
import { requireViewer } from "@/lib/auth";
import { ReadOnly, ReadOnlyNotice } from "@/components/ReadOnly";
import { isMonth, monthRange, won } from "@/lib/format";
import { ledgerMonths, loadMonthLedger } from "@/lib/settlement/monthlyLedger";
import { loadExternalCalls } from "@/lib/settlement/externalCalls";
import { saveMonthLedger } from "../settlement/actions";
import { addReportItem, deleteReportItem, updateReportItem } from "./actions";

type ReportItem = { id: string; month: string; spent_on: string | null; label: string; amount: number; memo: string | null };

const monthLabel = (m: string) => `${m.slice(0, 4)}년 ${Number(m.slice(5))}월`;
const signed = (n: number) => <span className={n < 0 ? "text-red-600" : "text-blue-700"}>{won(n)}</span>;

function Line({ label, amount, note, minus = true }: { label: string; amount: number; note?: React.ReactNode; minus?: boolean }) {
  return (
    <tr>
      <td className="py-2">
        <div>{label}</div>
        {note && <div className="text-xs text-gray-500">{note}</div>}
      </td>
      <td className="py-2 text-right font-medium tabular-nums">{minus && amount ? "− " : ""}{won(amount)}</td>
    </tr>
  );
}

export default async function ReportPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const sp = await searchParams;
  const { supabase, readOnly } = await requireViewer();
  const months = await ledgerMonths(supabase);
  const month = isMonth(sp.month) ? sp.month : (months[0] ?? new Date().toISOString().slice(0, 7));
  const [r, ext, { data: itemRows, error }] = await Promise.all([
    loadMonthLedger(supabase, month),
    loadExternalCalls(supabase, month),
    supabase.from("report_expense_items").select("*").eq("month", month).order("spent_on", { nullsFirst: false }).order("created_at"),
  ]);
  if (error) throw new Error(error.message);
  const items = (itemRows ?? []) as ReportItem[];
  const { from, to } = monthRange(month);

  const driverTotal = r.cost + r.driverPay;
  const totalSpend = driverTotal + r.installment + r.officeExpense + r.cashExpense + r.cashSpend;
  const outCalls = ext.out.length;
  const calls = r.ownCalls + outCalls;
  const perCall = calls ? Math.round(r.remain / calls) : 0;
  const itemTotal = items.reduce((s, i) => s + i.amount, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="page-title">정산 분석 보고</h1>
        <form className="flex items-center gap-2">
          <select name="month" defaultValue={month} className="input">
            {(months.includes(month) ? months : [month, ...months]).map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
          </select>
          <button className="btn-secondary">보기</button>
        </form>
        <Link href={`/admin/settlement/${month}`} className="text-sm text-blue-700 underline">지출 상세 →</Link>
      </div>

      <div className="grid gap-3 sm:grid-cols-4">
        <div className="card"><div className="text-sm text-gray-500">수익 (부가세 제외)</div><div className="text-xl font-bold">{won(r.kkdayNet)}</div></div>
        <div className="card"><div className="text-sm text-gray-500">총 지출</div><div className="text-xl font-bold">{won(totalSpend)}</div></div>
        <div className="card"><div className="text-sm text-gray-500">월 차액</div><div className="text-xl font-bold">{signed(r.remain)}</div></div>
        <div className="card"><div className="text-sm text-gray-500">콜당 차액</div><div className="text-xl font-bold">{signed(perCall)}</div>
          <div className="text-xs text-gray-500">총 {calls.toLocaleString("ko-KR")}콜 (자체 {r.ownCalls.toLocaleString("ko-KR")} · 외부로 넘긴 {outCalls.toLocaleString("ko-KR")})</div></div>
      </div>

      <ReadOnlyNotice on={readOnly} />
      <div className="card max-w-2xl">
        <h2 className="mb-2 font-semibold">{monthLabel(month)} 월 차액</h2>
        <table className="w-full text-sm">
          <tbody className="divide-y divide-gray-100">
            <Line label="수익 (KKday 정산, 부가세 제외)" amount={r.kkdayNet} minus={false} note={`정산 금액 ${won(r.kkdayAmount)}`} />
            <Line label="기사 지급 (비용 포함)" amount={driverTotal} note={`기사 지급 ${won(r.driverPay)} · 비용 ${won(r.cost)}`} />
            <Line label="차량 할부금" amount={r.installment} />
            <Line label="사무실 지출" amount={r.officeExpense} />
            <Line label="원천 지출" amount={r.cashExpense} />
            <Line label="현금 지출" amount={r.cashSpend} />
            <tr className="font-semibold"><td className="py-2">총 지출</td><td className="py-2 text-right tabular-nums">− {won(totalSpend)}</td></tr>
            <tr className="text-base font-bold"><td className="py-2">월 차액</td><td className="py-2 text-right tabular-nums">{signed(r.remain)}</td></tr>
            <tr><td className="py-2 text-gray-600">콜당 차액 (월 차액 ÷ {calls.toLocaleString("ko-KR")}콜)</td><td className="py-2 text-right tabular-nums">{signed(perCall)}</td></tr>
          </tbody>
        </table>

        <ReadOnly on={readOnly}>
          {!(r.itemized.withholding && r.itemized.cash) && (
            <form action={saveMonthLedger} className="mt-4 flex flex-wrap items-end gap-3 border-t pt-4 text-sm">
              <input type="hidden" name="month" value={month} />
              {!r.itemized.withholding && (
                <label className="space-y-1"><div className="text-gray-600">원천 지출</div>
                  <input name="cash_expense" defaultValue={String(r.cashExpense)} inputMode="numeric" className="input w-40 text-right" /></label>
              )}
              {!r.itemized.cash && (
                <label className="space-y-1"><div className="text-gray-600">현금 지출</div>
                  <input name="cash_spend" defaultValue={String(r.cashSpend)} inputMode="numeric" className="input w-40 text-right" /></label>
              )}
              <button className="btn">저장</button>
            </form>
          )}
          <p className="mt-2 text-xs text-gray-500">기사 지급·비용·할부금·사무실 지출은 차량별 월정산과 정산·세무에서 자동으로 옮겨집니다. 상세 내역이 있는 항목은 지출 상세에서 고칩니다.</p>
        </ReadOnly>
      </div>

      <div className="card overflow-x-auto !p-0">
        <div className="flex flex-wrap items-baseline justify-between gap-2 px-4 pt-4">
          <h2 className="font-semibold">총 지출 내역서</h2>
          <div className="text-sm">
            내역서 합계 <b>{won(itemTotal)}</b>
            {items.length > 0 && itemTotal !== totalSpend && (
              <span className="ml-2 text-amber-700">(총 지출과 {won(totalSpend - itemTotal)} 차이)</span>
            )}
          </div>
        </div>
        <ReadOnly on={readOnly}>
        <table className="table mt-2">
          <thead><tr><th className="w-40">날짜</th><th>항목</th><th className="text-right">금액</th><th>메모</th><th /></tr></thead>
          <tbody>
            {items.map((it) => {
              const f = `rep-${it.id}`;
              return (
                <tr key={it.id}>
                  <td><input form={f} type="date" name="spent_on" defaultValue={it.spent_on ?? ""} min={from} max={to} className="input w-36" /></td>
                  <td><input form={f} name="label" defaultValue={it.label} className="input w-full min-w-40" /></td>
                  <td className="text-right"><input form={f} name="amount" defaultValue={String(it.amount)} inputMode="numeric" className="input w-32 text-right" /></td>
                  <td><input form={f} name="memo" defaultValue={it.memo ?? ""} className="input w-full min-w-32" /></td>
                  <td className="whitespace-nowrap">
                    <form id={f} action={updateReportItem} className="inline">
                      <input type="hidden" name="month" value={month} />
                      <input type="hidden" name="id" value={it.id} />
                      <button className="btn-secondary">저장</button>
                    </form>
                    <form action={deleteReportItem} className="ml-1 inline">
                      <input type="hidden" name="id" value={it.id} />
                      <button className="btn-secondary text-red-600">삭제</button>
                    </form>
                  </td>
                </tr>
              );
            })}
            <tr className="bg-gray-50">
              <td><input form="rep-add" type="date" name="spent_on" min={from} max={to} className="input w-36" /></td>
              <td><input form="rep-add" name="label" placeholder="항목 (예: 기사 급여, 보험료)" required className="input w-full min-w-40" /></td>
              <td className="text-right"><input form="rep-add" name="amount" placeholder="0" inputMode="numeric" required className="input w-32 text-right" /></td>
              <td><input form="rep-add" name="memo" placeholder="메모" className="input w-full min-w-32" /></td>
              <td>
                <form id="rep-add" action={addReportItem}>
                  <input type="hidden" name="month" value={month} />
                  <button className="btn whitespace-nowrap">추가</button>
                </form>
              </td>
            </tr>
          </tbody>
        </table>
        </ReadOnly>
        <p className="px-4 pb-4 text-xs text-gray-500">내역서는 설명용이며 월 차액 계산에는 들어가지 않습니다.</p>
      </div>
    </div>
  );
}
