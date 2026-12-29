import { db } from "@/lib/supabase";

export const dynamic = "force-dynamic";

/**
 * DB 깨우기 (무료 Supabase 는 7일 동안 사용이 없으면 자동 일시 정지됨).
 * Vercel Cron 이 매일 한 번 이 주소를 호출해 DB 에 가벼운 조회를 보낸다 (vercel.json 참고).
 * 장부 내용은 돌려주지 않는다. CRON_SECRET 환경변수가 있으면 Vercel Cron 호출만 받는다.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response("Unauthorized", { status: 401 });
  }

  const { error } = await db().from("profiles").select("id", { head: true, count: "exact" });
  if (error) return Response.json({ ok: false }, { status: 503, headers: { "Cache-Control": "no-store" } });
  return Response.json({ ok: true, at: new Date().toISOString() }, { headers: { "Cache-Control": "no-store" } });
}
