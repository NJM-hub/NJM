"use server";
import { revalidatePath } from "next/cache";
import { assertAdmin } from "@/lib/auth";
import { statementPeriod, type StatementBooking } from "@/lib/kkday/statement";

export type StatementSaveResult = { ok: true; count: number } | { ok: false; error: string };

/**
 * KKday 정산내역서(예약번호별 금액)를 저장한다. 정산 월(내역서에서 가장 많은 이용 월)별로 따로 쌓아서,
 * 다음 달 내역서에 지난달 예약의 환불이 나와도 지난달 금액을 덮어쓰지 않는다. 같은 달 내역서를 다시 올리면 그 달 값만 바뀐다
 */
export async function saveKkdayStatement(items: StatementBooking[]): Promise<StatementSaveResult> {
  const { supabase } = await assertAdmin();
  const period = statementPeriod(items);
  const rows = items
    .filter((b) => b.bookingNo && Number.isFinite(b.amount))
    .map((b) => ({
      booking_no: b.bookingNo.slice(0, 40),
      amount: Math.round(b.amount),
      lines: b.lines,
      service_date: /^\d{4}-\d{2}-\d{2}$/.test(b.serviceDate ?? "") ? b.serviceDate : null,
      status: b.status?.slice(0, 40) ?? null,
      period,
      uploaded_at: new Date().toISOString(),
    }));
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await supabase.from("kkday_statements").upsert(rows.slice(i, i + 500), { onConflict: "booking_no,period" });
    if (error) return { ok: false, error: error.message };
  }
  revalidatePath("/admin/external-calls");
  return { ok: true, count: rows.length };
}
