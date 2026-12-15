import { describe, expect, it } from "vitest";
import { buildFleet, flattenLocations, matchVehicle, minutesAgo, type FmsLocation } from "./normalize";

const loc = (id: number, number: string, isRunning: boolean, isBadConnection = false): FmsLocation => ({
  id, number, latitude: 37.5, longitude: 126.9, isRunning, isBadConnection, isDeviceNormal: true,
});

describe("FMS 위치 목록", () => {
  it("셀을 펼치고 빈 셀·중복을 정리한다", () => {
    const a = loc(1, "161하9760", true);
    const cells = [
      { carNum: 1, locationList: [a] },
      { carNum: 0, locationList: null },
      { carNum: 2, locationList: [a, loc(2, "720호9855", false)] },
    ];
    expect(flattenLocations(cells).map((l) => l.id)).toEqual([1, 2]);
  });

  it("상세·주소를 합치고 운행중 → 주차중 → 통신불량 순으로 정렬한다", () => {
    const locations = [loc(3, "161하9759", false), loc(1, "161하9760", true), loc(2, "161하9761", true, true)];
    const fleet = buildFleet(
      locations,
      [
        { id: 1, number: "161하9760", manufacturer: "현대", modelName: "스타리아 하이브리드", fuelRemainingRate: 20, locationDateTime: "2026-12-04T13:01:50",
          carTripDailyMileageSummaryDto: { dailyTotalMileage: 74.4, totalMinute: 134, tripCount: 1 } },
        { id: 3, number: "161하9759", isRunning: false, lastTripEndAddress: "인천광역시 중구 공항로 271" },
      ],
      [null, "서울특별시 영등포구 가마산로 584", null],
    );
    expect(fleet.map((c) => [c.number, c.status])).toEqual([
      ["161하9760", "running"],
      ["161하9759", "parked"],
      ["161하9761", "bad"],
    ]);
    expect(fleet[0]).toMatchObject({ model: "현대 스타리아 하이브리드", address: "서울특별시 영등포구 가마산로 584", fuelRate: 20, todayKm: 74.4, todayTrips: 1 });
    // 주소 변환이 안 되면 주차 차량은 마지막 운행 종료 주소를 쓴다
    expect(fleet[1].address).toBe("인천광역시 중구 공항로 271");
  });
});

describe("차량 매칭", () => {
  const vehicles = [
    { id: "a", plate_number: "161하 9760" },
    { id: "b", plate_number: "9855" },
    { id: "c", plate_number: "161허9661" },
    { id: "d", plate_number: "999가9661" },
  ];
  it("번호 전체(공백 무시) → 뒤 4자리 순으로 찾는다", () => {
    expect(matchVehicle("161하9760", vehicles)?.id).toBe("a");
    expect(matchVehicle("720호9855", vehicles)?.id).toBe("b");
    expect(matchVehicle("161허9661", vehicles)?.id).toBe("c");
  });
  it("뒤 4자리가 겹치면 고르지 않는다", () => {
    expect(matchVehicle("123나9661", vehicles)).toBeNull();
    expect(matchVehicle("161하0000", vehicles)).toBeNull();
  });
});

describe("위치 시각", () => {
  it("시간대 없는 시각을 한국 시간으로 본다", () => {
    const now = Date.parse("2026-12-04T13:11:50+09:00");
    expect(minutesAgo("2026-12-04T13:01:50", now)).toBe(10);
    expect(minutesAgo(null, now)).toBeNull();
  });
});
