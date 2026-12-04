import "server-only";
import { env } from "@/lib/env";
import { buildFleet, flattenLocations, type FleetCar, type FmsCarDetail, type FmsCell } from "./normalize";

/**
 * IMS.Connect FMS (https://fms.imsconnect.co.kr) API 클라이언트. 조회만 한다.
 * 시동 제어·GPS 갱신·주행거리 수정 같은 변경 API 는 쓰지 않는다.
 */

type Envelope<T> = { ok: boolean; code: number; response: T };
type Tokens = { accessToken: string; refreshToken: string };

/** 전국 범위 (FMS 웹의 '전체 보기'와 같은 값) */
const NATIONWIDE =
  "mapType=1&mapStartLat=33.0556142844409&mapStartLong=125.27700743406339" +
  "&mapEndLat=39.44036490995902&mapEndLong=130.70886470943506" +
  "&subCellCnt=2&isOperation=true&isDeviceInstalled=true&level=9";

export class FmsError extends Error {}

// 서버 인스턴스가 살아 있는 동안 토큰을 재사용 (매 요청마다 로그인하지 않도록)
let tokens: Tokens | null = null;
let loggingIn: Promise<Tokens> | null = null;

async function call<T>(path: string, init: RequestInit & { token?: string } = {}): Promise<{ status: number; body: Envelope<T> | null }> {
  const { token, ...rest } = init;
  const res = await fetch(`${env.fmsApiUrl()}${path}`, {
    ...rest,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...rest.headers,
    },
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  const body = (await res.json().catch(() => null)) as Envelope<T> | null;
  return { status: res.status, body };
}

async function login(): Promise<Tokens> {
  const creds = env.fms();
  if (!creds) throw new FmsError("FMS 계정이 설정되지 않았습니다.");
  const { status, body } = await call<Tokens>("/fms/v1/user/login", {
    method: "POST",
    body: JSON.stringify({ email: creds.email, password: creds.password }),
  });
  if (!body?.ok || !body.response?.accessToken) {
    throw new FmsError(`FMS 로그인 실패 (HTTP ${status}${body?.code ? `, 코드 ${body.code}` : ""}). 아이디·비밀번호를 확인하세요.`);
  }
  return body.response;
}

async function refresh(t: Tokens): Promise<Tokens | null> {
  try {
    const { body } = await call<Tokens>("/fms/v1/user/refresh-token", { token: t.refreshToken });
    return body?.ok && body.response?.accessToken ? body.response : null;
  } catch {
    return null;
  }
}

async function ensureLogin(): Promise<Tokens> {
  if (tokens) return tokens;
  loggingIn ??= login().finally(() => (loggingIn = null));
  tokens = await loggingIn;
  return tokens;
}

/** 인증이 필요한 조회. 토큰이 만료되면 갱신(안 되면 다시 로그인)한 뒤 한 번 더 시도한다 */
async function authed<T>(path: string, init: RequestInit = {}): Promise<T> {
  let t = await ensureLogin();
  let r = await call<T>(path, { ...init, token: t.accessToken });
  if (r.status === 401 || r.status === 403) {
    const renewed = await refresh(t);
    tokens = null;
    t = renewed ?? (await ensureLogin());
    tokens = t;
    r = await call<T>(path, { ...init, token: t.accessToken });
  }
  if (!r.body?.ok) throw new FmsError(`FMS 조회 실패 (${path.split("?")[0]}, HTTP ${r.status}${r.body?.code ? `, 코드 ${r.body.code}` : ""})`);
  return r.body.response;
}

/** 전 차량 현재 위치·상태 */
export async function getFleet(): Promise<FleetCar[]> {
  const cells = await authed<FmsCell[]>(`/fms/v1/car/clustered-location-list-stable?${NATIONWIDE}`);
  const locations = flattenLocations(cells ?? []);
  if (locations.length === 0) return [];

  const [details, addresses] = await Promise.all([
    authed<FmsCarDetail[]>("/fms/v1/car/by-ids", { method: "POST", body: JSON.stringify({ ids: locations.map((l) => l.id) }) })
      .catch(() => [] as FmsCarDetail[]),
    // 좌표 → 주소 (실패해도 좌표·지도 링크는 보여 준다)
    authed<string[]>("/fms/v1/car/gps/address", {
      method: "POST",
      body: JSON.stringify(locations.map((l) => `${l.latitude},${l.longitude}`)),
    }).catch(() => [] as string[]),
  ]);
  return buildFleet(locations, details ?? [], addresses ?? []);
}
