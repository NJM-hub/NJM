"use server";
import { revalidatePath } from "next/cache";
import { assertOwner } from "@/lib/auth";
import { isMonth } from "@/lib/format";

const won = (v: FormDataEntryValue | null) => {
  const n = Number(String(v ?? "").replace(/[,\s원]/g, "") || 0);
  if (!Number.isFinite(n) || Math.abs(n) > 2_000_000_000) throw new Error("금액이 올바르지 않습니다.");
  return Math.round(n);
};
const text = (v: FormDataEntryValue | null) => String(v ?? "").trim() || null;

function fields(formData: FormData) {
  const month = String(formData.get("month"));
  if (!isMonth(month)) throw new Error("월이 올바르지 않습니다.");
  const spentOn = text(formData.get("spent_on"));
  if (spentOn && !/^\d{4}-\d{2}-\d{2}$/.test(spentOn)) throw new Error("날짜가 올바르지 않습니다.");
  return { month, spent_on: spentOn, label: text(formData.get("label")) ?? "", amount: won(formData.get("amount")), memo: text(formData.get("memo")) };
}

/** 총 지출 내역서 (직접 입력) */
export async function addReportItem(formData: FormData) {
  const { supabase } = await assertOwner();
  const { error } = await supabase.from("report_expense_items").insert(fields(formData));
  if (error) throw new Error(error.message);
  revalidatePath("/admin/report");
}

export async function updateReportItem(formData: FormData) {
  const { supabase } = await assertOwner();
  const { error } = await supabase.from("report_expense_items").update(fields(formData)).eq("id", String(formData.get("id")));
  if (error) throw new Error(error.message);
  revalidatePath("/admin/report");
}

export async function deleteReportItem(formData: FormData) {
  const { supabase } = await assertOwner();
  const { error } = await supabase.from("report_expense_items").delete().eq("id", String(formData.get("id")));
  if (error) throw new Error(error.message);
  revalidatePath("/admin/report");
}
