import { describe, expect, it } from "vitest";
import { checkNextCall, type VehicleCall } from "./nextCall";

const ICN_T1 = { lat: 37.4492, lng: 126.4506 };
const MAGOK = { lat: 37.5605, lng: 126.8255 };
const opts = { avgSpeedKmh: 60, roadFactor: 1.3 };
const now = Date.parse("2026-12-04T14:12:00+09:00");

const call = (time: string, pickup: VehicleCall["pickup"] = ICN_T1): VehicleCall => ({
  pickupAt: `2026-12-04T${time}:00+09:00`, tripType: "공항 픽업", place: "인천국제공항 T1", pickup, pax: 3,
});

describe("다음 콜 대조", () => {
  it("지난 콜은 건너뛰고 가장 가까운 다음 콜을 고른다", () => {
    const r = checkNextCall(MAGOK, [call("21:40"), call("10:55"), call("14:55")], now, opts);
    expect(r?.call.pickupAt).toBe("2026-12-04T14:55:00+09:00");
    expect(r?.minutesLeft).toBe(43);
  });

  it("남은 시간이 이동시간보다 짧으면 늦을 수 있음", () => {
    // 마곡 → 인천 T1 직선 약 35km × 1.3 ≈ 46km, 60km/h 로 약 46분 > 43분
    expect(checkNextCall(MAGOK, [call("14:55")], now, opts)?.risk).toBe("late");
  });

  it("여유가 15분 미만이면 빠듯함, 넉넉하면 여유", () => {
    expect(checkNextCall(MAGOK, [call("15:05")], now, opts)?.risk).toBe("tight");
    expect(checkNextCall(MAGOK, [call("16:00")], now, opts)?.risk).toBe("ok");
  });

  it("출발지 좌표가 없으면 위치 모름, 남은 콜이 없으면 null", () => {
    expect(checkNextCall(MAGOK, [call("16:00", null)], now, opts)?.risk).toBe("unknown");
    expect(checkNextCall(MAGOK, [call("10:00")], now, opts)).toBeNull();
  });
});
