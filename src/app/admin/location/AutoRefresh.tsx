"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

/** 일정 간격으로 화면(서버 데이터)을 다시 불러온다. 탭이 숨겨져 있으면 쉬었다가 돌아오면 바로 갱신 */
export function AutoRefresh({ seconds = 60 }: { seconds?: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [left, setLeft] = useState(seconds);

  useEffect(() => {
    const reload = () => {
      setLeft(seconds);
      start(() => router.refresh());
    };
    const timer = setInterval(() => {
      if (document.hidden) return;
      setLeft((s) => {
        if (s > 1) return s - 1;
        reload();
        return seconds;
      });
    }, 1000);
    const onVisible = () => !document.hidden && reload();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [router, seconds]);

  return (
    <div className="flex items-center gap-2 text-sm text-gray-500">
      <span>{pending ? "불러오는 중…" : `${left}초 뒤 자동 새로고침`}</span>
      <button
        type="button"
        className="btn-secondary !px-3 !py-1.5"
        disabled={pending}
        onClick={() => {
          setLeft(seconds);
          start(() => router.refresh());
        }}
      >
        지금 새로고침
      </button>
    </div>
  );
}
