import Link from "next/link";
import { requireViewer } from "@/lib/auth";
import { ReadOnly, ReadOnlyNotice } from "@/components/ReadOnly";
import { isMonth, monthRange, won } from "@/lib/format";
import { ledgerMonths, loadMonthLedger } from "@/lib/settlement/monthlyLedger";
import { loadExternalCalls } from "@/lib/settlement/externalCalls";
import { cashOrderAmount, LOW_RATING_FORFEIT } from "@/lib/settlement/vehicleMonthly";
import { saveMonthLedger } from "../settlement/actions";
import { addLowRating, addReportItem, deleteLowRating, deleteReportItem, saveDirectorCash, updateLowRating, updateReportItem } from "./actions";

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
  const [r, ext, { data: itemRows, error }, { data: ratingRows, error: rErr }] = await Promise.all([
    loadMonthLedger(supabase, month),
    loadExternalCalls(supabase, month),
    supabase.from("report_expense_items").select("*").eq("month", month).order("spent_on", { nullsFirst: false }).order("created_at"),
    supabase.from("low_ratings").select("*").eq("month", month).order("created_at"),
  ]);
  if (error) throw new Error(error.message);
  if (rErr) throw new Error(rErr.message);
  // 낮은 평점(1~2점): 직접 입력, 굿리뷰 표에 함께 표기
  type LowRating = { id: string; driver: string; r1: number; r2: number; memo: string | null };
  const ratings = ((ratingRows ?? []) as LowRating[]).map((x, i) => ({ ...x, total: x.r1 + x.r2, i }))
    .sort((a, b) => b.total - a.total || a.i - b.i);
  const ratingDetail = (x: { r1: number; r2: number }) => [x.r1 ? `1점 ${x.r1}` : "", x.r2 ? `2점 ${x.r2}` : ""].filter(Boolean).join(", ");
  const items = (itemRows ?? []) as ReportItem[];
  const { from, to } = monthRange(month);

  // 기사가 외부에서 받은 콜로 회사에 낸 금액: 기사 지급에서 빼지 않고 따로 받는 돈이므로 수익에 더한다
  const ownIncome = r.ownCallIncome;
  const revenue = r.kkdayNet + ownIncome;
  const driverTotal = r.cost + r.driverPay;
  const remain = r.remain;
  const totalSpend = driverTotal + r.installment + r.officeExpense + r.cashExpense + r.cashSpend;
  const outCalls = ext.out.length;
  // 외부로 넘긴 콜: KKday 금액(부가세 제외) − 외부 업체에 준 금액 (준 금액은 원천·현금 지출 안에 들어 있다)
  const extNet = ext.out.reduce((s, c) => s + (c.kkdayNet ?? 0), 0);
  const extFare = ext.out.reduce((s, c) => s + c.fare, 0);
  const extDiff = extNet - extFare;
  // 기사 운행(자체 배차): 외부 콜 몫을 뺀 KKday 수익 + 기사 외부 콜 입금 − 기사 지급(비용 포함)
  // 기사 운행: 차량별 월정산의 KKday 차액과 같은 값
  const vk = r.vehicleKkday;
  const ownDiff = vk.diff;
  // 기사들이 외부에서 받은 콜: 회사에 낸 금액이 그대로 남는 돈
  const inCount = r.ownCallCount;
  const reviewers = r.byDriver.filter((d) => d.reviews + d.prevReviews > 0)
    .sort((a, b) => b.reviews + b.prevReviews - (a.reviews + a.prevReviews) || a.name.localeCompare(b.name, "ko"));
  // 굿리뷰 표에 1~2점 건수를 함께 (이름이 같은 기사에 붙이고, 굿리뷰가 없는 이름은 아래에 추가)
  const lowOf = new Map<string, { r1: number; r2: number }>();
  for (const x of ratings) { const o = lowOf.get(x.driver) ?? { r1: 0, r2: 0 }; lowOf.set(x.driver, { r1: o.r1 + x.r1, r2: o.r2 + x.r2 }); }
  const reviewRows = [
    ...reviewers.map((d) => ({ name: d.name, plates: d.plates, good: d.reviews + d.prevReviews, prev: d.prevReviews, amount: d.reviewAmount, forfeited: d.reviewForfeited })),
    ...[...lowOf.keys()].filter((n) => !reviewers.some((d) => d.name === n))
      .map((n) => ({ name: n, plates: r.byDriver.find((d) => d.name === n)?.plates ?? [], good: 0, prev: 0, amount: 0, forfeited: false })),
  ];
  // 대표님 오더 (담당자가 현금으로 받음, 회사로 들어오지 않아 월 차액에 넣지 않고 표기만)
  const bossOrders = [
    ...ext.inCalls.filter((c) => c.cash).map((c) => ({ id: c.id, date: c.date, who: [c.plate?.slice(-4), c.driverName].filter(Boolean).join(" "), content: c.content, got: c.settleAmount, paid: c.driverPay ?? 0 })),
    ...ext.out.filter((c) => cashOrderAmount(c.bookingNo) != null).map((c) => ({ id: c.id, date: c.date, who: "외부 업체", content: [c.from, c.to].filter(Boolean).join(" → "), got: cashOrderAmount(c.bookingNo)!, paid: c.fare })),
  ].sort((a, b) => a.date.localeCompare(b.date));
  const per = (n: number, c: number) => (c ? Math.round(n / c) : 0);
  const cnt = (n: number) => n.toLocaleString("ko-KR");
  // 원천·현금 지출은 조운화 이사에게 준 돈: 외부콜 비용·직원 급여(직접 입력)을 쓰고 남은 돈이 이사 지출
  const pool = r.cashExpense + r.cashSpend;
  const itemTotal = items.reduce((s, i) => s + i.amount, 0);
  const leftover = pool - extFare - itemTotal;
  const directorSpend = leftover - r.directorCash;
  const monthEnd = `${Number(to.slice(5, 7))}월 ${Number(to.slice(8))}일`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="page-title">정산 분석 보고</h1>
        <form className="flex items-center gap-2">
          <select name="month" defaultValue={month} className="input">
            {(months.includes(month) ? months : [month, ...months]).map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
          </select>
          <button className="btn-secondary whitespace-nowrap">보기</button>
        </form>
        <Link href={`/admin/settlement/${month}`} className="text-sm text-blue-700 underline">지출 상세 →</Link>
      </div>

      <div className="grid gap-3 sm:grid-cols-4">
        <div className="card"><div className="text-sm text-gray-500">총 수익</div><div className="text-xl font-bold">{won(revenue)}</div>
          <div className="text-xs text-gray-500">KKday {won(r.kkdayNet)} · 기사 외부 콜 입금 {won(ownIncome)}</div></div>
        <div className="card"><div className="text-sm text-gray-500">총 지출</div><div className="text-xl font-bold">{won(totalSpend)}</div></div>
        <div className="card"><div className="text-sm text-gray-500">월 차액</div><div className="text-xl font-bold">{signed(remain)}</div></div>
        <div className="card"><div className="text-sm text-gray-500">차량 1대당 평균 콜</div>
          <div className="text-xl font-bold">{r.vehicleCount ? (r.vehicleCalls / r.vehicleCount).toLocaleString("ko-KR", { maximumFractionDigits: 1 }) : 0}콜</div>
          <div className="text-xs text-gray-500">{cnt(r.vehicleCalls)}콜 ÷ {r.vehicleCount}대 (지입·이상훈 제외)</div></div>
      </div>

      <ReadOnlyNotice on={readOnly} />
      <div className="card max-w-2xl">
        <h2 className="mb-2 font-semibold">{monthLabel(month)} 월 차액</h2>
        <table className="w-full text-sm">
          <tbody className="divide-y divide-gray-100">
            <Line label="KKday 수익 (부가세 제외)" amount={r.kkdayNet} minus={false} note={`정산 금액 ${won(r.kkdayAmount)}`} />
            <Line label="기사 외부 콜 입금" amount={ownIncome} minus={false} note={`기사들이 외부에서 따로 받은 콜 ${cnt(inCount)}건, 회사에 낸 금액`} />
            <tr className="font-semibold"><td className="py-2">총 수익</td><td className="py-2 text-right tabular-nums">{won(revenue)}</td></tr>
            <Line label="기사 지급 (비용 포함)" amount={driverTotal} note={`기사 지급 ${won(r.driverPay)} · 비용 ${won(r.cost)}`} />
            <Line label="차량 할부금" amount={r.installment} />
            <Line label="사무실 지출" amount={r.officeExpense} />
            <Line label="원천·현금 지출 (조운화 이사 지급)" amount={pool} note={`원천 ${won(r.cashExpense)} · 현금 ${won(r.cashSpend)} — 아래 사용 내역 참고`} />
            <tr className="font-semibold"><td className="py-2">총 지출</td><td className="py-2 text-right tabular-nums">− {won(totalSpend)}</td></tr>
            <tr className="text-base font-bold"><td className="py-2">월 차액</td><td className="py-2 text-right tabular-nums">{signed(remain)}</td></tr>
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
          <p className="mt-2 text-xs text-gray-500">기사 외부 콜 입금은 기사 지급에서 빼지 않고 따로 받는 돈이라 수익에 더했습니다. 기사 지급·비용·할부금·사무실 지출은 차량별 월정산과 정산·세무에서 자동으로 옮겨집니다. 상세 내역이 있는 항목은 지출 상세에서 고칩니다.</p>
        </ReadOnly>
      </div>

      <div className="card overflow-x-auto !p-0">
        <h2 className="px-4 pt-4 font-semibold">콜당 차액</h2>
        <table className="table mt-2">
          <thead><tr><th>구분</th><th className="text-right">콜 수</th><th className="text-right">수익</th><th className="text-right">지급</th><th className="text-right">차액</th><th className="text-right">콜당</th></tr></thead>
          <tbody>
            <tr>
              <td>기사 운행 (자체 배차)<div className="text-xs text-gray-500">차량별 월정산 KKday 차액 (정산내역서에 있는 건: 부가세 제외 − 기사에게 준 금액)</div></td>
              <td className="text-right">{cnt(vk.count)}</td><td className="text-right">{won(vk.net)}</td><td className="text-right">{won(vk.paid)}</td>
              <td className="text-right font-medium">{signed(ownDiff)}</td><td className="text-right font-medium">{signed(per(ownDiff, vk.count))}</td>
            </tr>
            <tr>
              <td>외부로 넘긴 콜<div className="text-xs text-gray-500">KKday(부가세 제외) − 외부 업체에 준 금액</div></td>
              <td className="text-right">{cnt(outCalls)}</td><td className="text-right">{won(extNet)}</td><td className="text-right">{won(extFare)}</td>
              <td className="text-right font-medium">{signed(extDiff)}</td><td className="text-right font-medium">{signed(per(extDiff, outCalls))}</td>
            </tr>
            <tr>
              <td>기사들이 외부에서 받은 콜<div className="text-xs text-gray-500">기사가 회사에 낸 금액이 그대로 남은 수익</div></td>
              <td className="text-right">{cnt(inCount)}</td><td className="text-right">{won(ownIncome)}</td><td className="text-right">-</td>
              <td className="text-right font-medium">{signed(ownIncome)}</td><td className="text-right font-medium">{signed(per(ownIncome, inCount))}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="card overflow-x-auto !p-0">
        <div className="flex flex-wrap items-baseline justify-between gap-2 px-4 pt-4">
          <h2 className="font-semibold">원천·현금 지출 사용 내역 (조운화 이사)</h2>
          <div className="text-sm">받은 돈 (원천 + 현금) <b>{won(pool)}</b></div>
        </div>
        <table className="table mt-2 max-w-2xl">
          <tbody>
            <tr><td>원천 지출</td><td className="text-right tabular-nums">{won(r.cashExpense)}</td></tr>
            <tr><td>현금 지출</td><td className="text-right tabular-nums">{won(r.cashSpend)}</td></tr>
            <tr className="font-semibold"><td>받은 돈 합계</td><td className="text-right tabular-nums">{won(pool)}</td></tr>
            <tr><td>외부콜 비용 <span className="text-xs text-gray-500">(외부로 넘긴 콜 {cnt(outCalls)}건, 자동)</span></td><td className="text-right tabular-nums">− {won(extFare)}</td></tr>
            <tr><td>직원 급여 <span className="text-xs text-gray-500">({items.length ? `아래 입력 ${items.length}건` : "아래에서 입력"})</span></td><td className="text-right tabular-nums">− {won(itemTotal)}</td></tr>
            {items.map((it) => (
              <tr key={it.id} className="text-xs text-gray-500"><td className="pl-8">{it.label}{it.memo ? ` · ${it.memo}` : ""}</td><td className="text-right tabular-nums">{won(it.amount)}</td></tr>
            ))}
            <tr className="font-semibold"><td>남은 돈</td><td className="text-right tabular-nums">{signed(leftover)}</td></tr>
            <tr>
              <td>시제 <span className="text-xs text-gray-500">({monthEnd} 기준 조운화 이사 보유)</span></td>
              <td className="text-right tabular-nums">
                {readOnly ? `− ${won(r.directorCash)}` : (
                  <form action={saveDirectorCash} className="inline-flex items-center gap-1">
                    <input type="hidden" name="month" value={month} />
                    <span>−</span>
                    <input name="director_cash" defaultValue={r.directorCash ? String(r.directorCash) : ""} placeholder="0" inputMode="numeric" className="input w-32 text-right" />
                    <button className="btn-secondary whitespace-nowrap">저장</button>
                  </form>
                )}
              </td>
            </tr>
            <tr className="text-base font-bold"><td>조운화 이사 실제 지출</td><td className="text-right tabular-nums">{signed(directorSpend)}</td></tr>
          </tbody>
        </table>
        <h3 className="px-4 pt-4 text-sm font-semibold">직원 급여 입력</h3>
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
              <td><input form="rep-add" name="label" placeholder="이름 (예: 홍길동 11월 급여)" required className="input w-full min-w-40" /></td>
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
        <p className="px-4 pb-4 text-xs text-gray-500">받은 돈에서 외부콜 비용과 직원 급여를 빼고 남은 돈에서, 월말에 조운화 이사가 들고 있는 시제를 뺀 금액을 실제 이사 지출로 봅니다. 나누어 보여 주기만 하므로 월 차액은 바뀌지 않습니다. 원천·현금 금액은 지출 상세에서 지금처럼 입력합니다.</p>
      </div>

      <div className="card overflow-x-auto !p-0">
        <h2 className="px-4 pt-4 font-semibold">{monthLabel(month)} 기사별 콜 수</h2>
        <table className="table mt-2">
          <thead><tr><th>기사</th><th>차량</th><th className="text-right">콜 수 (자체 배차)</th><th className="text-right">외부에서 받은 콜</th></tr></thead>
          <tbody>
            {r.byDriver.map((d) => (
              <tr key={d.name}>
                <td className="font-medium">{d.name}</td>
                <td className="text-gray-600">{d.plates.join(", ")}</td>
                <td className="text-right tabular-nums">{cnt(d.calls)}</td>
                <td className="text-right tabular-nums">{d.own ? cnt(d.own) : "-"}</td>
              </tr>
            ))}
            {!r.byDriver.length && <tr><td colSpan={4} className="text-gray-500">운행 내역이 없습니다.</td></tr>}
          </tbody>
          {r.byDriver.length > 0 && (
            <tfoot>
              <tr className="font-semibold">
                <td className="px-3 py-2">합계 ({r.byDriver.length}명)</td><td />
                <td className="px-3 py-2 text-right">{cnt(r.byDriver.reduce((s, d) => s + d.calls, 0))}</td>
                <td className="px-3 py-2 text-right">{cnt(r.byDriver.reduce((s, d) => s + d.own, 0))}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      <div className="card overflow-x-auto !p-0">
        <h2 className="px-4 pt-4 font-semibold">{monthLabel(month)} 대표님 오더</h2>
        <p className="px-4 pt-1 text-xs text-gray-500">담당자가 현금으로 받은 오더입니다. 회사로 들어오지 않아 월 차액에는 넣지 않고 표기만 합니다. 운행한 기사·외부 업체에 준 금액은 기사 지급·외부콜 비용에 이미 들어 있습니다.</p>
        <table className="table mt-2">
          <thead><tr><th>날짜</th><th>운행</th><th>내용</th><th className="text-right">받은 돈 (담당자)</th><th className="text-right">준 돈</th><th className="text-right">남은 돈</th></tr></thead>
          <tbody>
            {bossOrders.map((o) => (
              <tr key={o.id}>
                <td className="whitespace-nowrap">{o.date.slice(5).replace("-", "/")}</td>
                <td className="whitespace-nowrap">{o.who}</td>
                <td className="text-gray-600">{o.content}</td>
                <td className="text-right tabular-nums">{won(o.got)}</td>
                <td className="text-right tabular-nums">{won(o.paid)}</td>
                <td className="text-right tabular-nums">{signed(o.got - o.paid)}</td>
              </tr>
            ))}
            {!bossOrders.length && <tr><td colSpan={6} className="text-gray-500">이번 달 대표님 오더가 없습니다 (배차 확정된 건만 나옵니다).</td></tr>}
          </tbody>
          {bossOrders.length > 0 && (
            <tfoot>
              <tr className="font-semibold">
                <td className="px-3 py-2">합계 ({bossOrders.length}건)</td><td /><td />
                <td className="px-3 py-2 text-right">{won(bossOrders.reduce((s, o) => s + o.got, 0))}</td>
                <td className="px-3 py-2 text-right">{won(bossOrders.reduce((s, o) => s + o.paid, 0))}</td>
                <td className="px-3 py-2 text-right">{signed(bossOrders.reduce((s, o) => s + o.got - o.paid, 0))}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      <div className="card overflow-x-auto !p-0">
        <h2 className="px-4 pt-4 font-semibold">{monthLabel(month)} 기사별 굿리뷰</h2>
        <table className="table mt-2">
          <thead><tr><th>기사</th><th>차량</th><th className="text-right">굿리뷰</th><th className="text-right">1~2점</th><th className="text-right">금액</th></tr></thead>
          <tbody>
            {reviewRows.map((d) => {
              const low = lowOf.get(d.name);
              return (
                <tr key={d.name}>
                  <td className="font-medium">{d.name}</td>
                  <td className="text-gray-600">{d.plates.join(", ") || "-"}</td>
                  <td className="text-right tabular-nums">
                    {d.good ? `${cnt(d.good)}개` : "-"}
                    {d.prev > 0 && <div className="text-xs text-gray-500">지난달 운행분 {d.prev}개 포함</div>}
                  </td>
                  <td className="text-right tabular-nums">
                    {low ? <span className="text-red-600">{low.r1 + low.r2}개</span> : "-"}
                    {low && <div className="text-xs text-gray-500">{ratingDetail(low)}</div>}
                  </td>
                  <td className="text-right tabular-nums">
                    {d.forfeited ? <span className="text-red-600">0원</span> : d.amount ? won(d.amount) : "-"}
                    {d.forfeited && <div className="text-xs text-red-600">1~2점 {LOW_RATING_FORFEIT}개 이상 · 보상 제외</div>}
                  </td>
                </tr>
              );
            })}
            {!reviewRows.length && <tr><td colSpan={5} className="text-gray-500">이번 달 굿리뷰가 없습니다.</td></tr>}
          </tbody>
          {reviewRows.length > 0 && (
            <tfoot>
              <tr className="font-semibold">
                <td className="px-3 py-2">합계 ({reviewers.length}명)</td><td />
                <td className="px-3 py-2 text-right">{cnt(reviewers.reduce((s, d) => s + d.reviews + d.prevReviews, 0))}개</td>
                <td className="px-3 py-2 text-right">
                  {ratings.reduce((s, x) => s + x.total, 0)}개
                  <div className="text-xs font-normal text-gray-500">{ratingDetail({ r1: ratings.reduce((s, x) => s + x.r1, 0), r2: ratings.reduce((s, x) => s + x.r2, 0) }) || "-"}</div>
                </td>
                <td className="px-3 py-2 text-right">{won(reviewers.reduce((s, d) => s + d.reviewAmount, 0))}</td>
              </tr>
            </tfoot>
          )}
        </table>
        <ReadOnly on={readOnly}>
          <details className="px-4 pb-4">
            <summary className="cursor-pointer text-sm text-blue-700">1~2점 입력·수정 (기사 이름은 위 표와 같게)</summary>
        <table className="table">
          <thead><tr><th>기사</th><th className="w-20 text-right">1점</th><th className="w-20 text-right">2점</th><th>메모</th><th /></tr></thead>
          <tbody>
            {ratings.map((x) => {
              const f = `rate-${x.id}`;
              return (
                <tr key={x.id}>
                  <td><input form={f} name="driver" defaultValue={x.driver} className="input w-full min-w-28" /></td>
                  <td className="text-right"><input form={f} name="r1" defaultValue={String(x.r1)} inputMode="numeric" className="input w-16 text-right" /></td>
                  <td className="text-right"><input form={f} name="r2" defaultValue={String(x.r2)} inputMode="numeric" className="input w-16 text-right" /></td>
                  <td><input form={f} name="memo" defaultValue={x.memo ?? ""} className="input w-full min-w-28" /></td>
                  <td className="whitespace-nowrap">
                    <form id={f} action={updateLowRating} className="inline">
                      <input type="hidden" name="month" value={month} />
                      <input type="hidden" name="id" value={x.id} />
                      <button className="btn-secondary">저장</button>
                    </form>
                    <form action={deleteLowRating} className="ml-1 inline">
                      <input type="hidden" name="id" value={x.id} />
                      <button className="btn-secondary text-red-600">삭제</button>
                    </form>
                  </td>
                </tr>
              );
            })}
            <tr className="bg-gray-50">
              <td><input form="rate-add" name="driver" placeholder="기사 (예: Henry, 외부업체)" required className="input w-full min-w-28" /></td>
              <td className="text-right"><input form="rate-add" name="r1" placeholder="0" inputMode="numeric" className="input w-16 text-right" /></td>
              <td className="text-right"><input form="rate-add" name="r2" placeholder="0" inputMode="numeric" className="input w-16 text-right" /></td>
              <td><input form="rate-add" name="memo" placeholder="메모" className="input w-full min-w-28" /></td>
              <td>
                <form id="rate-add" action={addLowRating}>
                  <input type="hidden" name="month" value={month} />
                  <button className="btn whitespace-nowrap">추가</button>
                </form>
              </td>
            </tr>
          </tbody>
        </table>
          </details>
        </ReadOnly>
      </div>

    </div>
  );
}
