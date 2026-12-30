# Platform Playbook

버전: **v1.5 (2026-11-10)** — 규칙을 바꾸면 아래 변경 이력에 한 줄 추가하고, 로그의 `playbook_version`에 반영한다.

이 문서의 양식은 GOLDENCAR용 초기 템플릿이다. 각 플랫폼의 현재 게시 정책과 허용 링크 형식은 게시 전에 확인한다.
백링크 개수보다 콘텐츠 관련성, 실제 공개 여부, 링크 정상 작동, 유입 성과를 기준으로 관리한다.

## 운영 계정 (2026-11-25부터 기준)

| 플랫폼 | 계정 | 확인 방법 |
|---|---|---|
| Facebook | 노지만 (개인 프로필) | 비로그인 확인 불가 → 사용자에게 공개 범위·링크 확인 |
| LinkedIn | 에쿠스 (dldntjd0542 Gmail 계정) | 게시물 주소(`feed/update/urn:li:activity:…`) 또는 lnkd.in 단축 주소를 비로그인으로 열어 확인 |
| Medium | @dldntjd0542 | RSS `https://medium.com/feed/@dldntjd0542` |
| Tumblr | goldencar138 | 글 페이지 `https://www.tumblr.com/goldencar138/{id}` |

2026-11-24까지의 Medium 글은 이전 계정(@njm260600)에 있다. 재확인 시 해당 계정 RSS를 본다.

## 공통 규칙

- 플랫폼마다 제목·본문·링크·태그 형식을 따로 지킨다 (아래 플랫폼별 양식).
- 게시물마다 언어와 타깃 국가를 정한다.
- **타깃 URL은 게시물 주제와 직접 관련된 GOLDENCAR 페이지 하나**를 쓴다. 링크는 1개가 기본이다.
  - 언어와 URL을 맞춘다: 영어 글 → `/en/...`, 일본어 글 → `/ja/...`, 한국어 글 → `/ko/...`.
  - 주제와 맞춘다: 공항 이동 → `/airport`, 투어 → `/tour`, 의전·기사 → `/protocol`, 렌터카 → `/rentcar`. 홈(`/{locale}`)은 브랜드 소개 글에만.
- 같은 본문을 여러 플랫폼에 그대로 복사하지 않는다. 같은 주제라도 플랫폼 양식에 맞게 새로 쓴다.
- 링크는 서비스가 필요한 문맥에 자연스럽게 넣는다. 홍보 링크만 반복하지 않는다.
- 실제 사업 실적·고객 경험·후기를 확인 없이 사례처럼 꾸며 쓰지 않는다. `facts.md`에 있는 사실만 쓴다.
- 모든 플랫폼에 **UTM 없는 깨끗한 URL**을 쓴다. (2026-11 확인: Facebook·LinkedIn 편집기가 URL을 `?`에서 끊어 UTM 부분이 링크 밖 일반 텍스트로 남음)
- Tumblr는 URL을 붙여 넣지 말고 글자에 텍스트 링크를 건다. (붙여 넣으면 링크 카드가 다른 주소로 바뀐 사례 있음)
- 이미지는 권리와 출처가 확인된 것만. 실제 사진이 없으면 "이미지 제안"만 적는다.
- 게시 여부, 링크 클릭 가능 여부, 공개 상태는 각각 따로 기록한다.

## 플랫폼 목록

| 코드 | 플랫폼 | 주 언어 | 용도 | 지원 상태 |
|---|---|---|---|---|
| MED | Medium | EN (다른 언어 가능) | 해외 검색 유입용 정보성 장문 | 검증 필요 |
| LIN | LinkedIn | EN (다른 언어 가능) | 전문성·사업 인사이트 | 검증 필요 |
| LINA | LinkedIn 아티클 (linkedin.com/article/new) | EN | 장문 인사이트 글 + 공유 게시물. 커버 1920×1080 | 검증 필요 |
| NBL | 네이버 블로그 | KO | 한국어 여행 정보 | 검증 필요 |
| NCF | 네이버 카페 | KO | 커뮤니티 정보 공유 (카페 규칙 확인 필수) | 검증 필요 |
| TUM | Tumblr | EN JA | 짧은 가이드·이미지 중심 | 검증 필요 |
| FB | Facebook 페이지 | 전 언어 | 팔로워·공유 유입 | 검증 필요 |
| IG | Instagram | 전 언어 | 이미지 게시물 + 캡션. **캡션 링크는 클릭 불가 → 백링크 아님**, 프로필 링크로 유입 | 보류 (2026-11-19 사용자 요청. 이전 확인: 공개 계정, 프로필 링크 goldencar.co.kr) |
| BLG | Blogger | 전 언어 | 구글 색인용 블로그 (추천) | 검증 필요 |
| PIN | Pinterest | EN JA TH | 이미지 핀 + 목적지 링크 (추천) | 검증 필요 |
| PIX | PIXNET 痞客邦 | TW | 대만 블로그 (추천) | 검증 필요 |
| NOTE | note | JA | 일본 글 플랫폼 (추천) | 검증 필요 |
| HTN | Hatena Blog | JA | 일본 블로그 (추천) | 검증 필요 |

`검증 필요`는 실제 계정으로 한 번 게시·링크 클릭을 확인한 뒤 `확인됨 (YYYY-MM-DD)`로 바꾼다.
링크 속성(nofollow 등)은 미리 적지 않고 게시 후 실제 HTML로 확인한다.

제외·보류: Reddit(운영 대상 아님), Quora·Pantip·Dcard 등 포럼(홍보 규정이 엄격해 보류), 小红书(외부 링크 클릭 불가, 별도 브랜드 작업).

---

## 1. MED — Medium (영어·해외 검색 유입용)

양식:
```
[TITLE]
[SUBTITLE]
[BODY]
  Introduction — 여행객이 겪는 문제, 준비할 때 고려할 점
  1. 소제목 — 주제의 첫 번째 핵심
  2. 소제목 — 일행 규모·수하물·목적에 따른 선택 기준 등
  3. 소제목 — 일정·도착 시간·숙소 위치 등 계획
  4. Final Checklist — 예약 전 확인 사항 목록
[LINK]  본문 중간, 서비스가 필요한 문맥에 1개
[ENDING]  요약과 독자에게 유용한 마무리
[TAGS]  3~5개, 일반 텍스트, # 없음
```

예시:
```
[TITLE]
A Practical Guide to Airport Transfers in Seoul, South Korea

[SUBTITLE]
What international travelers should know before arriving in Korea.

[LINK]
Explore available airport transfer options: https://goldencar.co.kr/en/airport

[TAGS]
Korea Travel
Seoul Travel
Airport Transfer
South Korea
Travel Tips
```

규칙:
- 정보성 장문. 영어 800~1,500단어 / CJK 2,000~3,500자. 소제목 사용.
- 태그 3~5개, 일반 텍스트, `#` 없음.
- **제목은 100자 이내, 제목 중간에 `?`/`？`를 넣지 않는다.** 중간에 `?`가 있으면 RSS 제목이 `?`에서 잘린다(EN 12/22, VI 12/25). 100자를 넘으면 Story preview Title 칸이 100자에서 잘리고, RSS 제목도 원고 제목이 100자에서 `…`로 잘린다(VI 12/30). `:` 또는 `｜`로 나눈다.
- **본문을 통째로 붙여 넣으면 URL이 링크로 바뀌지 않을 수 있다**(2026-11-25 JA-MED: 일반 텍스트로 남아 백링크 0). 게시 전 URL을 선택 → 링크 버튼(Ctrl/Cmd+K)으로 직접 링크를 건다. 게시 후 RSS에서 `<a href>` 확인.
- 태그는 본문에 쓰지 않는다. Publish 창의 "Add a topic" 칸(게시 후에는 편집 화면 ⋯ → Change topics)에 넣는다. 큐 출력 때 이 안내를 함께 준다.
- 토픽 자동완성에서 **입력한 단어와 정확히 같은 항목**을 고른다. 비슷한 다른 토픽이 먼저 뜰 수 있다(2026-11: `包車` 입력 → `台北包車` 선택됨). 지역이 다른 토픽은 쓰지 않는다. `包車`는 자동완성이 매번 다른 지역 토픽(`台北包車`, `台灣包車旅遊`)으로 잡히므로 쓰지 말고, 큐 출력 때 `韓國包車`를 넣고 목록을 누르지 말고 엔터로 입력하도록 안내한다. `機場接送`도 자동완성에 다른 업체 브랜드 토픽(`海放專業機場接送`)이 먼저 떠서 잘못 선택된 사례가 있다(2026-11-12). 업체명·지역명이 붙은 토픽은 고르지 않는다. 베트남어 `Hàn Quốc`은 `Mỹ Phẩm Hàn Quốc`(한국 화장품)으로 잘못 선택된 사례가 있다(2026-11-16). 주제가 다른 단어가 덧붙은 토픽도 고르지 않는다.

## 2. LIN — LinkedIn (전문성·사업 인사이트용)

양식 (순서 고정):
```
첫 문장: 관심을 끄는 한 줄
문제 제기 1~2문장
핵심 정보 2~3개 (번호 목록)
한 줄 정리
링크 안내 문장 + URL
독자에게 던지는 질문
해시태그 3~5개 (# 붙임)
```

예시:
```
Arriving in Seoul? Plan Your Airport Transfer Before You Fly.

Travel planning doesn't end with booking a flight and hotel. International travelers should also consider arrival time, luggage, group size, and the distance to their accommodation.

Here are three things to check before choosing an airport transfer:
1. Confirm your arrival airport and terminal.
2. Choose a vehicle that fits your group and luggage.
3. Check pickup instructions and waiting-time policies before booking.

Planning transportation in advance can make the first part of a Korea trip much easier.

Explore transportation options for your Korea trip:
https://goldencar.co.kr/en/airport?utm_source=linkedin&utm_medium=social&utm_campaign=backlink

How do you usually plan airport transportation when traveling abroad?

#KoreaTravel #SeoulTravel #AirportTransfer #TravelPlanning
```

규칙:
- 첫 문장으로 관심 유도 → 핵심 정보 2~3개 → 관련 링크 → 질문.
- 해시태그는 `#`을 붙여 3~5개.
- 사업 실적·고객 경험을 확인 없이 사례처럼 쓰지 않는다.
- 일반 텍스트만 (마크다운 없음). 길이 600~1,300자 안팎.
- 본문 링크가 노출에 미치는 영향은 검증 필요. 가끔 "첫 댓글 링크"와 비교해 notes에 기록.
- **아티클(linkedin.com/article/new) 말고 일반 게시물(피드 "게시물 작성")로 올린다.** 2026-11 확인: 아티클 페이지는 비로그인 기준 meta robots에 noindex, 일반 게시물은 noindex 없음.
- **일반 게시물도 나중에 noindex가 붙을 수 있다 (2026-12-10 확인).** 피드 게시물 31건 중 9건이 noindex로 바뀌어 있었다(검수 당시에는 모두 없음, Googlebot UA로 받아도 동일). 언어·랜딩·URL 형식(activity/share)과는 관계없어 보이며 LinkedIn 쪽 판단으로 추정한다. 게시자가 고칠 수 있는 설정이 아니므로 재게시하지 않고, 검수 때 robots를 기록하고 주기적으로 index_status만 갱신한다.
  - robots를 읽을 때는 받은 HTML이 게시물 페이지인지 먼저 본다. 가끔 `<title>Sign Up | LinkedIn`(가입 유도 페이지, 약 66KB, `noarchive, noindex`)이 대신 오는데, 이것은 게시물의 noindex가 아니다. 본문(`main-feed-activity-card__commentary`)이 있는 응답에서만 판단하고, 없으면 20초쯤 뒤 다시 받는다 (2026-12-16 확인).
- **rel 기록 기준 (2026-12-03 확인):** 일반 게시물의 비로그인 화면에서 본문 링크(`public_post-text`, lnkd.in)는 `rel="nofollow"`, 미리보기 카드 링크(`feed-article-content`, linkedin.com/redir 경유)는 rel 없음. link_rel에는 둘을 나눠 적는다. (11/11~12/01 기록의 "rel 없음"은 오기라 정정함. 아티클 2건 11/02·11/03은 본문 링크 rel 없음이 맞음)

## 3. NBL — 네이버 블로그 (한국어 여행 정보용)

양식 (순서 고정):
```
[제목]
[도입부]
[소제목 1] 확인할 사항 (목록)
[소제목 2] 선택 기준·비교
[소제목 3] 예약 전 체크리스트 (목록)
[마무리]
[관련 서비스] 안내 문장 + URL
[태그] # 없이, 쉼표 구분
```

예시:
```
[제목]
인천공항에서 서울 숙소까지, 한국 여행 전 알아두면 좋은 교통 준비

[도입부]
한국 여행을 준비할 때 항공권과 숙소만큼 중요한 것이 공항에서 숙소까지의 이동 계획입니다. 도착 시간과 인원, 수하물에 따라 적합한 이동 방법이 달라질 수 있습니다.

[소제목 1] 공항 이동 전 확인할 사항
- 인천공항 또는 김포공항 도착 여부
- 항공편과 도착 시간
- 여행 인원 및 수하물
- 숙소 주소와 이동 거리

[소제목 2] 일행에 맞는 이동 방법 선택
여행 인원과 일정에 따라 대중교통, 택시, 사전 예약 차량 등의 장단점을 비교합니다.

[소제목 3] 예약 전 체크리스트
- 픽업 장소
- 차량 인원 및 수하물 적재 가능 여부
- 대기 시간 및 추가 요금 조건
- 예약 변경 및 취소 규정

[마무리]
출발 전에 이동 계획을 확인하면 도착 후 불필요한 혼란을 줄이는 데 도움이 됩니다.

[관련 서비스]
한국 공항 이동 및 차량 서비스 안내
https://goldencar.co.kr/ko/airport

[태그]
한국여행, 인천공항, 공항픽업, 서울여행, 프라이빗투어
```

규칙:
- 제목 → 도입부 → 소제목별 정보 → 체크리스트 → 관련 링크 → 태그.
- 태그는 `#` 없이.
- 실제 이용 후기처럼 쓰지 않고 여행 정보형으로.
- 길이 1,500~3,000자.

## 4. NCF — 네이버 카페 (커뮤니티 정보 공유용)

양식:
```
[제목]  질문 또는 여행 팁 형태
[본문]
  상황 소개 1~2문장
  체크 항목 3~5개 (번호 목록)
  한 줄 조언
  (카페 규칙상 허용될 때만) 링크 안내 문장 + URL
[태그]  # 없이, 2~4개
```

규칙:
- 질문이나 여행 팁 중심. 짧게 (500~1,000자).
- **게시 전 해당 카페의 홍보·링크 규칙을 먼저 확인한다.** 광고성 링크가 금지면 링크 없이 게시하거나 게시하지 않는다. 규칙을 모르면 큐 결과에 `카페 규칙 확인 필요`를 표시하고, 링크 없는 버전도 함께 준다.
- 태그는 `#` 없이.
- 작성자가 골든카 관계자임을 숨기지 않는다.

## 5. TUM — Tumblr (해외 여행 콘텐츠·짧은 가이드용)

양식:
```
[IMAGE]  골든카 키워드 이미지 1장 (본문 맨 위, 이미지에도 같은 URL 링크)
[TITLE]
[BODY]
  짧은 도입 질문 1줄
  체크 목록 4~6개
  한 줄 정리
  ▶ 키워드 링크 문구 (따로 한 줄, 이 글자에 텍스트 링크)
[LINK URL]  링크 문구와 이미지에 걸 주소 (본문에 붙여 넣지 않음)
[ALT]  이미지 설명 (키워드 + GOLDENCAR)
[TAGS]  5~10개, 일반 텍스트, # 없음, 중요한 것부터
```

예시:
```
[TITLE]
Planning Your Arrival in Seoul: An Airport Transfer Checklist

[BODY]
Traveling to Seoul soon?

Before you arrive, make sure you have checked:
- Your arrival airport and terminal
- Your hotel address
- The number of passengers and bags
- Your preferred transportation option
- Pickup instructions and booking conditions

A little preparation can make airport arrival smoother, especially when traveling with family or a group.

▶ Incheon & Gimpo airport transfer booking

[LINK URL]  (위 ▶ 문구와 이미지에 링크)
https://goldencar.co.kr/en/airport

[ALT]
Seoul airport transfer checklist - GOLDENCAR

[TAGS]
Korea Travel
Seoul
Airport Transfer
Travel Tips
South Korea
```

규칙:
- 짧은 문단, 목록, 이미지와 함께 읽기 쉽게. 영어 150~400단어 / 일본어 400~1,000자.
- 태그는 `#` 없이, 본문이 아니라 태그 칸에.
- **링크는 URL을 붙여 넣지 않고 글자에 텍스트 링크로 건다.** 붙여 넣으면 Tumblr가 링크 카드로 바꾸면서 연결 주소가 언어 홈(`/ja/`)으로 바뀐 사례가 있다(2026-11, JA-TUM).
- **링크 문구는 키워드 문구로, 따로 한 줄에 `▶`를 붙여 쓴다.** Tumblr는 글자 링크를 밑줄로만 표시해서 문장 속에 섞이면 잘 안 보인다. 예: `▶ ソウル 貸切チャーター・プレミアム送迎の詳細はこちら`. 「詳しくはこちら」 같은 일반 문구만 쓰지 않는다.
- **골든카 키워드 이미지 1장을 본문 맨 위에 넣고, 이미지에도 같은 URL 링크를 건다.** 카드 대신 사람 눈을 끄는 역할. 이미지는 `templates/`의 카드·커버 템플릿으로 만들고 설명(alt)에 키워드와 GOLDENCAR를 넣는다.
- 링크 카드는 사이트의 페이지별 og:title·og:url이 고쳐진 뒤에만 텍스트 링크와 함께 쓴다(지금은 모든 페이지가 공항 제목으로 나옴).
- 게시 후 글 페이지 HTML로 연결 주소를 확인한다. 블로그 RSS는 수정 내용이 늦게 반영된다.
- 이미지는 권리와 출처 확인.

## 6. 기타 플랫폼 (v1.0 규칙 유지)

### FB — Facebook 페이지
- 300~700자, 첫 문장에 질문이나 상황 제시, 링크 1개(UTM 없음), 해시태그 2~4개(# 붙임).
- **이미지는 만들지 않는다(2026-11-25 사용자 요청).** 이미지 없이 올려 링크 미리보기 카드가 보이게 한다. 게시 전 공유 디버거로 랜딩 URL을 다시 스크랩한다.
- 게시 후 링크 미리보기 카드의 제목·이미지가 언어에 맞게 나오는지 확인.
- 미리보기 카드가 도메인만 나오고 제목·이미지가 없으면 Facebook 공유 디버거(https://developers.facebook.com/tools/debug/)에 랜딩 URL을 넣고 "다시 스크랩"한다. 페이스북이 처음 읽은 결과를 캐시해 두기 때문(2026-11-17, VI-FB 사례). 게시 전에 미리 스크랩해 두면 예방된다.
- 디버거는 정상(200·제목·이미지)인데 작성창에서 카드가 "읽어들이는 중"에 멈추면 Facebook 작성창 쪽 문제다(2026-12-03, HK-FB 사례). 링크가 열리면 백링크 목적은 달성이므로 게시물은 그대로 둔다. 카드를 원하면 **새 작성창(모바일 앱 또는 시크릿 창)에 URL만 먼저 붙여 카드가 뜨는지 시험**하고, 뜰 때만 기존 글을 지우고 다시 올린다. 확인 없이 삭제·재게시를 반복하지 않는다.
- 게시 후 시간 옆 아이콘이 🌐(전체 공개)인지 캡처로 확인한다. 👥는 친구 공개.
- 그룹 게시는 그룹 규칙에서 홍보 허용 확인 전 금지.

### IG — Instagram
- **백링크가 아니다.** 캡션의 URL은 클릭되지 않는다. 목적은 브랜드 노출·팔로워·프로필 링크 유입.
- 캡션에 URL을 쓰지 않고 "予約はプロフィールのリンクから"처럼 **프로필 링크로 안내**한다.
- 프로필 링크(Bio)에는 `https://goldencar.co.kr` 를 둔다(브라우저 언어로 자동 이동). 한 언어만 운영하면 그 언어 주소.
- 이미지 필수: 1080×1350(4:5) 키워드 카드. 템플릿 `templates/instagram-1080x1350-ja.html`.
- 캡션: 첫 줄에 핵심 키워드 문장 → 체크 목록(✔) → 사실 1~2개 → 프로필 링크 안내 → 저장 유도(📌).
- 해시태그 8~15개, 그 나라 사람이 실제로 쓰는 태그 + #GOLDENCAR. 캡션 끝 또는 첫 댓글.
- 대체 텍스트(고급 설정 → 접근성)에 키워드 + GOLDENCAR.
- link_check는 `N/A`로 기록. 게시 URL과 공개 여부만 기록.
- **Facebook 자동 공유는 끈다.** 인스타 캡션이 그대로 FB에 올라가면 링크 없는 글에 "プロフィールのリンク"라는 맞지 않는 안내가 남고, 같은 날 FB 큐 글과 겹친다. FB는 FB 양식(URL 1개)으로 따로 올린다.

### BLG — Blogger
- Medium과 비슷한 장문이되 주제·구성을 다르게. 검색 설명(150자 안팎), 라벨 3~5개. 언어별 블로그 분리 권장.

### PIN — Pinterest
- 제목 100자 이내, 설명 500자 이내(공식 기준, 검증일 기록 필요), 세로 2:3 이미지, 목적지 링크 1개(UTM 없음). 실제 사진 없으면 보류.

### PIX — PIXNET / NOTE — note / HTN — Hatena Blog
- 현지 블로그 장문(1,500~4,000자). 현지 표현 사용(대만: 保母車·九人座·接送 / 일본: です・ます체). 태그·카테고리 3~5개. 링크 1개.

## 변경 이력

| 버전 | 날짜 | 내용 |
|---|---|---|
| v1.0 | 2026-10-28 | 최초 작성. 운영 4개 + 추천 6개 플랫폼 |
| v1.1 | 2026-10-28 | 사용자 제공 양식 반영: Medium·LinkedIn·네이버 블로그·네이버 카페·Tumblr 게시 양식과 예시. 네이버 블로그·카페 추가. 링크 1개 기본, 언어·주제에 맞는 URL 원칙. 상태값 Draft/Reviewed/Approved/Published 도입 |
| v1.2 | 2026-11-03 | UTM 사용 중단(소셜 편집기가 ?에서 URL을 끊음), Tumblr 텍스트 링크 규칙, Medium 토픽 칸 규칙, LinkedIn은 아티클 대신 일반 게시물 |
| v1.3 | 2026-11-03 | Tumblr: 키워드 링크 문구를 ▶로 따로 한 줄, 키워드 이미지 1장(이미지에도 링크), 링크 카드는 og 수정 후에만, 게시 후 글 페이지로 확인 |
| v1.4 | 2026-11-10 | Instagram 추가(캡션 링크 클릭 불가, 프로필 링크 안내, 1080×1350 이미지, 해시태그 8~15개) |
| v1.5 | 2026-11-10 | Instagram → Facebook 자동 공유 끄기 |
