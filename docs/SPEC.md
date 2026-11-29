# Sing Diary 기술 명세

2026-10-25, 02 데이터 계약과 03 브라우저 왕복 구현 기준.

## 데이터와 소유권

- `visits`: `UNIQUE(owner_id, visit_date)`. 날짜는 API의 `visitDate`를 사용하고 생략하면 **Asia/Seoul의 오늘**을 계산한다. 같은 날 생성 재시도는 기존 방문을 반환하며 장소/기기를 덮어쓰지 않는다.
- `songs`: 사용자의 곡 정체성. 공통 제목/가수/메모는 비어 있을 수 있다. 곡 생성 시 TJ/KY variant 두 개를 함께 생성한다.
- `song_variants`: `(song_id, brand)` 기본키. 브랜드별 제목/번호와 `unknown`/`available`/`unsupported`를 구분한다. 번호가 있으면 available이어야 하며, available인데 번호가 비어 있는 상태도 허용한다.
- 곡 번호는 앞뒤 공백과 선행 0을 제거한 **1~8자리 양의 숫자 문자열**이다. 같은 사용자·브랜드의 번호는 중복할 수 없다. TJ/KY 번호 공간은 별개다. 이 단계의 곡 생성 중복은 409이며, 번호만으로 등록·선곡하는 멱등 흐름은 05에서 구현한다.
- `entries`: `UNIQUE(visit_id, song_id)`와 `UNIQUE(visit_id, position)`. 선곡 기기·순서·점수·revision을 보존한다. `position`은 1부터 증가한다.
- Entry와 Variant의 복합 FK는 `owner_id`까지 포함한다. 다른 소유자의 방문·곡 연결을 DB에서도 거절한다. FK의 삭제 동작은 `NO ACTION`이다. 이 단계에는 삭제/초기화 API가 없다.
- 모든 API의 owner는 Clerk 서버 `auth()`에서만 얻는다. 본문의 `ownerId`는 허용하지 않으며, 다른 사용자의 ID 조회/쓰기는 해당 기록이 없는 경우와 동일한 404다. API 경계 아래 서버 함수는 인증에서 도출한 owner를 필수 인자로 받는다.

## 기기와 제목 정책

- 방문의 `defaultBrand`는 새 선곡의 기본값이다. Entry는 선택 시점의 `brand`를 보존하므로 이후 방문 기본 기기가 바뀌어도 기존 점수 의미가 달라지지 않는다.
- 지원 여부 `unknown`과 번호 결손은 선곡할 수 있다. **명시적 `unsupported`는 신규 선곡을 거절**한다.
- 이미 선택한 곡의 재시도는 현재 지원 상태나 요청 기기가 달라도 기존 Entry를 반환한다. 점수·revision·기기·순서를 바꾸지 않는다.
- 표시 제목은 Entry 기기의 variant 제목 → 공통 제목 → 해당 기기 번호 → `제목 미입력` 순이다. 가수는 공통 값을 표시한다.
- 과거 기록도 **현재 곡 마스터의 제목/번호**를 표시한다. 당시 표기 스냅샷은 만들지 않았다. 편집해도 당시 Entry의 기기·점수·방문 날짜는 유지된다.

## 점수와 경쟁 저장

- 사용자 확정 정책: **TJ는 정수, KY는 소수 셋째 자리까지**, 범위는 둘 다 0~100. `null`은 미채점이고 `0`은 채점한 유효 점수다.
- 요청 점수는 JSON 숫자가 아닌 **10진 문자열 또는 null**이다. 공백·부호·지수·NaN·빈 문자열·선행 0·소수 넷째 자리·범위 초과를 거절한다. TJ에는 `98.000`도 소수 문자열이므로 허용하지 않는다.
- 저장은 PostgreSQL `numeric(6,3)`이며 float로 변환하지 않는다. KY DTO는 `98.700`, `0.000` 같은 세 자리 문자열, TJ DTO는 `98`, `0` 같은 정수 문자열이다.
- DB에는 0~100과 TJ 정수 CHECK를 추가했다. **numeric 타입은 직접 SQL 입력의 초과 소수를 반올림할 수 있으므로, 문자열 자릿수 검증은 DB 바인딩 전에 서버에서 수행한다.** 직접 SQL의 넷째 자리 거절까지 보장하는 것으로 해석하지 않는다.
- 점수 변경은 owner+Entry ID+요청 revision이 일치할 때만 `UPDATE ... revision = revision + 1`을 실행한다. 같은 revision의 두 요청은 한 개만 성공한다. null로 되돌리는 저장도 revision을 증가시킨다.
- 오래된 요청은 409 `REVISION_CONFLICT`와 `error.details.current`를 반환한다. 현재 점수를 덮어쓰지 않는다.

## 원자성과 응답 유실 대조

- 방문 생성은 UNIQUE+`ON CONFLICT DO NOTHING` 뒤 기존 방문을 조회한다.
- 곡 생성과 두 variant 생성은 한 트랜잭션이다. 번호 중복으로 실패하면 곡도 남지 않는다.
- 선곡은 방문 행을 `FOR UPDATE`로 잠근 트랜잭션에서 처리한다. 기존 Entry 확인 → 지원 여부 확인 → Entry 생성 → 방문 순서 카운터 갱신 → 요약 응답을 순서대로 수행한다. 동시 다른 곡에도 순서가 중복되지 않는다. 실패 시 순서 카운터도 롤백한다.
- 선곡 응답을 잃으면 **같은 visitId/songId로 재요청**한다. 기존 Entry ID·점수·revision을 반환하며 미채점을 새로 덮어쓰지 않는다.
- 점수 응답을 잃으면 `GET /api/entries/:id`로 현재 score/revision을 먼저 확인한다. 목표 점수와 revision을 대조해 현재 상태를 확인하고, 다른 변경이 있으면 초안을 유지한 채 충돌을 표시한다. 비교 결과만으로 특정 네트워크 요청의 실행 이력까지 증명하지 않는다.
- 자정을 넘겨도 기존 Entry의 대상 방문은 바뀌지 않는다. 요청은 명시적 visitId/entryId에 저장된다. `todaySummary`는 응답 시점 서울 날짜의 요약이므로 과거 방문 저장의 대상과 다를 수 있다.
- `GET /api/today`는 조회만 하며 방문을 자동 생성하지 않는다. 방문이 없으면 visitId=null과 0개 요약을 반환한다.

## HTTP 계약

성공 DTO는 아래 표의 본문을 직접 반환한다. 오류는 `{error:{code,message,...}}`이며 모든 응답은 `Cache-Control: private, no-store`다.

| 경로 | 메서드 | 입력/결과 |
| --- | --- | --- |
| `/api/visits` | POST | `{visitDate?,place?,defaultBrand}` → `{visit,created}`, 신규 201/기존 200 |
| `/api/visits` | GET | `q?,month?,limit?,cursor?` → `{items,nextCursor}`, 날짜 DESC + ID DESC |
| `/api/visits/:id` | GET | `limit?,cursor?` → `{visit,items,nextCursor}`, Entry 순서 ASC |
| `/api/visits/:id/entries` | GET | 위 방문 상세와 같은 곡 페이지 |
| `/api/visits/:id/entries` | POST | `{songId,brand?}` → `{entry,entryId,revision,created,summary,todaySummary}`, 신규 201/재시도 200 |
| `/api/visits/:id/entries/number` | POST | `{brand,number}` → 기존 선곡 DTO, 신규 Entry 201/기존 200. 곡·두 variant·미채점 Entry 원자 저장 |
| `/api/songs` | POST | `{displayTitle?,artist?,memo?,variants?}` → 곡 상세+variants, 201 |
| `/api/songs` | GET | `q?,brand?,missing?,limit?,cursor?` → `{items,nextCursor}`, ID DESC, 페이지 내 TJ/KY 메타 포함 |
| `/api/songs/:id` | GET | 곡 상세+variants |
| `/api/songs/:id` | PATCH | `{field,value,brand?}` → 곡 상세+variants. 한 번에 한 필드만 수정 |
| `/api/songs/:id/history` | GET | `brand?,period?,limit?,cursor?` → `{song,range,brand,summary,items,nextCursor}` |
| `/api/stats` | GET | `brand?,period?,sort?,limit?` → `{range,brand,sort,minimumScoreSamples,limit,items}` |
| `/api/entries/:id` | GET | Entry+현재 표시 제목/가수/번호/지원 상태 |
| `/api/entries/:id/score` | PATCH | `{score:string\|null,revision:number}` → `{entry,todaySummary}` |
| `/api/today` | GET | `{visitId,visitDate,total,scored,pending}` |

조회는 owner 범위와 LIMIT를 사용한다. 방문/곡 목록 기본 20, 방문 곡 기본 30, 최대 50이다.
`limit+1`개로 다음 커서를 판단하며 전체 본문을 조회하지 않는다. 곡 목록은 긴 메모를 제외하고 현재 페이지 곡의 variant 메타만 한 번에 조회한다.
방문 검색은 장소 및 수록 곡의 공통/브랜드 제목·가수·번호에 적용된다. `%`/`_`는 와일드카드로 확장하지 않고 입력 문자 그대로 찾는다.
월 필터는 날짜 범위 조건을 사용한다. 커서는 위치 정보이며 권한 증명이 아니다. 각 페이지에서 owner 조건을 다시 적용한다.

| 오류 | 상태 | 의미 |
| --- | --- | --- |
| `UNAUTHENTICATED` | 401 | 로그인 필요 |
| `VISIT_NOT_FOUND` / `SONG_NOT_FOUND` / `ENTRY_NOT_FOUND` | 404 | 해당 owner의 기록 없음 |
| `INVALID_INPUT` / `INVALID_SCORE` | 422 | 입력/기기별 점수 정책 위반 |
| `SONG_UNSUPPORTED` | 422 | 명시적 미지원 기기 |
| `SONG_NUMBER_EXISTS` | 409 | 같은 owner·브랜드의 번호 중복 |
| `REVISION_CONFLICT` | 409 | 다른 점수 저장이 먼저 완료됨 |
| `INVALID_CURSOR` / `INVALID_JSON` | 400 | 잘못된 목록 위치/본문 |
| `ORIGIN_MISMATCH` | 403 | 다른 origin의 쓰기 요청 |
| `JSON_REQUIRED` / `BODY_TOO_LARGE` | 415 / 413 | JSON 필수 / 본문 16KiB 초과 |
| `INTERNAL_ERROR` | 500 | 원본 DB 오류/비밀정보 없이 재조회·재시도 안내 |

## 마이그레이션과 검증 범위

`src/server/schema.ts` → `drizzle-kit generate` → 버전 관리된 `drizzle/` SQL → Drizzle migrator로 적용한다.
최초 마이그레이션은 ENUM/테이블/제약/인덱스 생성뿐이며 기존 데이터 삭제나 변환이 없다.
적용한 마이그레이션 파일을 다시 고치지 않고 다음 마이그레이션을 생성한다.
실행 스크립트는 기존 URL 검증에 더해 **새 Sing Diary의 대상별 endpoint와 DB 이름을 고정**한다. 개발/테스트 명령은 운영 환경을 거절하며, 별도 production 대상은 승인된 신규 운영 브랜치/DB와 production 환경이 함께 일치해야 한다. 직접 연결로 실행한다.

통합 테스트는 `sing_diary_test`에서만 실행하며 각 실행마다 무작위 합성 owner를 만든다.
종료 시 그 owner들의 Entry→Variant→Song→Visit만 제거한다. truncate/drop/reset이나 다른 사용자 자료 정리는 하지 않는다.
HTTP 핸들러 통합 테스트는 실제 Postgres와 실제 핸들러를 쓰되, Clerk owner 어댑터만 테스트용으로 대체한다.
실제 Clerk 로그인·브라우저 왕복/복귀·장시간 대기/성능 목표는 이 테스트로 증명하지 않으며 03~04에서 검증한다.

참고: [Drizzle 마이그레이션](https://orm.drizzle.team/docs/drizzle-kit-migrate), [PostgreSQL numeric 반올림 정책](https://www.postgresql.org/docs/current/datatype-numeric.html).

## 방문 탐색과 점수 왕복

- `/visits`는 검색 `q`와 월 `month`를 URL에 보존하고 최근 방문 순으로 커서 조회한다. 상세 링크의 `from`은 상위 목록 URL이다.
- `/visits/:id`는 과거 곡의 당시 기기/점수와 현재 제목/번호를 표시한다. ‘오늘 선곡’은 오늘 방문에 저장된 기본 기기를 따른다. 오늘 방문이 없을 때만 기기와 선택 사항인 장소를 입력할 수 있고, 첫 선곡과 함께 방문을 만든다. Entry 저장 성공 응답을 받은 뒤에만 점수 페이지로 이동한다.
- `/today`는 오늘 방문 생성 및 미채점/채점 기록의 점수 입력·수정 진입을 제공한다.
- `/entries/:id/score`는 공통 헤더/메뉴를 숨긴 전용 화면이다. 제목·기기·번호·점수·저장/나중에 입력만 기본 표시하며 입력칸에 자동 포커스하지 않는다.
- 상태 소유자는 단일 계정별 QueryClient다. 과거 목록/상세는 `staleTime: Infinity`, `gcTime: 30분`으로 왕복 시 mount refetch를 피한다. 최신 기록은 점수 페이지 진입 때 해당 Entry만 다시 확인한다.
- 선곡/점수 응답으로 해당 Entry와 오늘 요약만 갱신한다. 오늘 곡 목록 캐시가 끝까지 읽힌 상태면 새 Entry를 추가한다. 과거 방문/곡 목록 전체 invalidation이나 router.refresh를 사용하지 않는다.

### 탭별 체크포인트

`sing-diary:place:<내부URL>`에는 `{url,anchor,offset,scrollY,cursor,position?}`를 저장한다.
선곡 직전에 같은 위치를 UUID `sing-diary:return:<key>`로도 저장한다. 곡 제목/목록 본문/인증 정보는 저장하지 않는다.
상위 방문 목록 위치와 상세 곡 행 위치는 각각 자신의 URL로 보존한다.

같은 문서의 정상 왕복은 메모리 표식과 history state를 함께 확인해 `router.back()`한다.
새로고침/직접 진입은 이 메모리 표식이 없으므로 허용된 `/visits`, `/visits/:uuid`, `/songs`, `/songs/:uuid`, `/songs/:uuid/history`, `/stats`, `/today` 내부 URL로 replace한다.
외부/프로토콜 상대/역슬래시 URL은 거절한다. 복귀 URL 검증은 서버 인증/owner 검증을 대신하지 않는다.

복귀 시 행의 화면 내 상대 offset을 맞추고 해당 선곡 버튼으로 포커스를 복원한다.
캐시가 없으면 체크포인트 커서의 한 페이지부터 읽어 anchor를 렌더링한다. `처음부터 보기`로 그 목록만 초기 구간으로 전환할 수 있다.
행이 삭제됐으면 저장한 position에 가장 가까운 행으로 offset/포커스를 복원한다. 해당 페이지에 행이 없으면 같은 방문 상단으로 복귀한다. 저장소 사용이 차단되면 안전한 내부 URL 복귀를 우선한다.
계정 전환은 기존 공통 저장소 정리로 체크포인트/초안을 제거하고 QueryClient도 교체한다.

### 점수 초안과 저장 확인

`sing-diary:draft:<entryId>`에는 `{value,revision,pending}`만 저장한다. 사용자가 입력할 때 초안을 남기고, 저장 성공 확인 후 제거한다.
실패·응답 유실은 초안을 유지한다. `저장 상태 확인`으로 GET한 revision이 요청+1이고 점수가 일치하면 서버 상태를 확인한 뒤 복귀한다.
변경이 없으면 재시도할 수 있고, 다른 revision/점수면 충돌로 보여 준다. 최신 기록 기준으로 검토하는 명시적 동작 없이 오래된 초안을 덮어쓰지 않는다.
`나중에 입력`이나 브라우저 뒤로 가기는 DB의 미채점 Entry를 삭제하지 않는다.

자동 검증: 합성 REST 브라우저 10개와 단위 26개, 고정 모바일 Chromium에서 행/부모 방문 offset 오차 0px, 과거 조회 4→4.
실제 개발 로그인+신규 DB의 선곡/98.765 저장/복귀도 별도로 관찰했다.
실휴대폰의 가상 키보드·한손 사용성은 아직 검증한 것으로 취급하지 않는다.

## 내 곡 검색·번호 선등록·빈칸 정리

`/songs`는 q/brand/missing을 URL에 보존하며 제목(공통/TJ/KY)·가수·번호를 검색한다.
번호 검색은 숫자 입력의 앞 0을 정규화한다. brand는 선곡 기기와 결손 필터 기준이며 검색은 두 기기의 별칭/번호를 모두 찾는다.
missing은 all/title/artist/number/unknown/unsupported다. title 결손은 공통 제목과 선택 브랜드 제목이 모두 없을 때다.
번호 없음, 지원 여부 모름, 명시적 미지원은 별도 상태다. 모름은 선곡 가능하고 미지원은 차단한다.

내 곡/오늘 기록에서 번호만으로 등록할 수 있다. 오늘 방문이 없으면 먼저 방문을 만든다.
기존 방문 대상 번호 등록 트랜잭션은 방문 row lock과 owner·기기·정규화 번호별 transaction advisory lock을 잡고
기존 variant를 재사용하거나 새 곡/두 variant를 만든 뒤 기존 멱등 선곡 함수를 호출한다.
새 번호는 해당 기기 available, 반대 기기 unknown, 제목/가수 null로 등록된다. Entry 저장 실패 시 새 곡/variant도 롤백된다.
반영 후 응답 유실/다른 방문 동시 등록도 같은 번호의 곡 하나로 수렴하고, 기존 채점 기록은 덮어쓰지 않는다.

`/songs/:id`는 공통 제목·가수·메모·브랜드 제목/번호/지원 여부를 필드별로 수정한다.
번호 설정은 해당 브랜드를 available로 함께 변경한다. 번호가 있는데 unknown/unsupported로 변경하려면 번호를 먼저 비워야 한다.
서버는 owner 범위의 곡을 잠그고 요청한 필드만 저장한다. 클라이언트도 응답의 해당 필드만 합쳐 늦은 응답이 다른 저장 결과를 되돌리지 않게 한다.
편집 실패 초안은 열린 화면의 해당 칸에 남는다. 편집 초안의 새로고침 영속화는 제공하지 않는다.
선택 곡 상세 캐시/방문 Entry의 표시 메타를 갱신하며 점수/revision은 수정하지 않는다.
메타 편집/번호 등록은 검색 결과의 포함 여부를 바꾸므로 내 곡 목록 캐시만 비운다. 다음 진입 시 저장된 커서의 한 페이지를 새로 읽고 과거 방문 목록은 재조회하지 않는다.
곡 검색 선곡과 번호 선등록 모두 기존 전용 점수 화면/초안/내부 URL·커서·행 복귀 계약을 사용한다.

## 곡별 이력·애창곡·기기별 통계

`/stats`는 기기와 기간에 따른 순위를 제공한다. `/songs/:uuid/history`는 곡의 기기별 요약과 선택 기기의 방문별 기록/그래프를 제공한다.
내 곡의 이력 링크, 곡 정보의 ‘점수 이력 보기’, 과거 방문/오늘 기록의 곡 제목에서도 이력으로 진입한다.

- 기간: 기본 최근 90일(오늘 포함 90개의 날짜), 최근 1년(365일), 전체. 끝 날짜는 서울의 오늘이고 미래 방문은 제외한다.
- 시간 기준: Entry 생성/수정 시각이 아닌 Visit의 방문 날짜다. 과거 기록을 오늘 입력해도 해당 방문일로 집계한다.
- 분리: TJ와 KY를 합산하지 않는다. 이력의 두 요약 카드도 각각 해당 기간 전체에 대한 별도 집계다.
- 횟수: 선곡 횟수는 미채점 포함, 채점 표본은 null 제외/0 포함이다. 평균/최고도 null 제외/0 포함이다.
- 최근: 최근 선곡일은 미채점 포함, 최근 채점 점수/날짜는 마지막 유효 점수가 있는 방문을 뜻한다.
- 순위: 자주 부른 곡은 선곡 횟수 DESC → 최근 방문 DESC → 곡 UUID DESC. 평균 점수 순위는 채점 3회 이상, 원래 평균 DESC → 채점 표본 수 DESC → 곡 UUID DESC다.
- 표시: 평균은 DB numeric으로 계산하고 소수 셋째 자리로 반올림한다. 개별 TJ 점수는 정수, KY는 소수 셋째 자리다. 평균의 반올림 표시가 같아도 원래 평균이 다르면 순위가 다를 수 있다.
- 제한: 순위 기본 상위 20곡/최대 50곡, 곡 이력 기본 20회/최대 50회. 방문 날짜 DESC + Entry UUID DESC의 커서로 이전 구간을 조회한다. 범위 집계와 현재 페이지의 크기를 구분한다.

집계는 기존 owner 범위의 Entry/Visit/Song을 SQL로 계산한다. 통계 저장소·배치·새 테이블/인덱스는 추가하지 않았다.
개인 API의 인증/소유권 검사, strict 입력과 private/no-store 응답을 유지한다.
이력 응답은 메모를 제외한 곡 메타와 기기별 요약, 현재 페이지의 방문/점수만 포함한다.

SVG는 현재 페이지를 오래된 방문부터 0~100 고정 축으로 그린다. null 구간은 잇지 않고 0은 실제 점으로 표시한다.
정확한 날짜/점수와 미채점은 별도의 표에서도 모두 읽을 수 있다. 그래프가 없는 빈 상태에도 숫자 목록/안내를 유지한다.
이력의 ‘오늘 선곡’은 기존 미채점 저장/점수 입력/복귀를 재사용한다. 원 방문 링크도 제공한다.
선곡/점수 저장은 해당 곡 이력 및 통계 키를 stale 처리한다. 다음 진입 시 캐시를 먼저 보여주고 제한 조회로 갱신한다.
갱신으로 위에 새 기록이 생기면 원 행의 offset/포커스를 다시 복원한다. 실시간 탭 간 동기화 기능은 아니다.

자동 검증은 수치/날짜/권한·필터·표본 기준·선곡/복귀를 확인한다. 그래프 없이 숫자만으로 이해하는 실제 사용성은 별도의 사용자 관찰 항목이다.

### 04의 수명·실패 방어와 계측

선곡/방문 생성/점수 저장/저장 확인은 컴포넌트 수명의 AbortController로 관리한다.
계정 전환이나 화면 이탈 시 요청을 중단하고, 이미 완료되어 늦게 도착한 응답도 캐시·초안·탐색에 적용하지 않는다.
중단은 서버 트랜잭션 취소를 보장하지 않으므로 재진입 시 서버 기록을 확인한다. 서울 날짜가 바뀌면 캐시의 어제 방문을 오늘 선곡 대상으로 재사용하지 않는다.
점수 저장/확인 중 401이면 초안을 남기고 입력/반복 저장을 잠근 뒤 로그인 링크를 표시한다. 계정 변경 시에는 기존 격리 정책으로 폐기한다.
응답 유실 후 선곡 재시도는 기존 UNIQUE 계약을 사용하고, 두 탭 점수 충돌은 최신 revision을 명시적으로 검토해야 재저장할 수 있다.

`SING_DIARY_METRICS=1`에서 성공 API 응답에 숫자만 담은 `Server-Timing`(auth/acquire/query/response/total),
`X-Diary-Queries`, `X-Diary-Bytes`를 붙인다. SQL·파라미터·owner·URL은 수집하지 않는다.
query에는 트랜잭션 제어문도 포함하며 response는 JSON 직렬화, bytes는 압축 전 JSON 본문 크기다.
계측은 요청별 AsyncLocalStorage로 분리한다. 실제 인증/배포 환경과 분리한 로컬 측정의 결과·한계는 [PERFORMANCE.md](PERFORMANCE.md)에 기록한다.
