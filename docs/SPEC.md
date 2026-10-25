# Sing Diary 기술 명세

2026-10-25, 02 데이터 계약 구현 기준. 방문 탐색/점수 화면의 연결은 03 작업이다.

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
| `/api/songs` | POST | `{displayTitle?,artist?,memo?,variants?}` → 곡 상세+variants, 201 |
| `/api/songs` | GET | `q?,limit?,cursor?` → `{items,nextCursor}`, ID DESC |
| `/api/songs/:id` | GET | 곡 상세+variants |
| `/api/entries/:id` | GET | Entry+현재 표시 제목/가수/번호/지원 상태 |
| `/api/entries/:id/score` | PATCH | `{score:string\|null,revision:number}` → `{entry,todaySummary}` |
| `/api/today` | GET | `{visitId,visitDate,total,scored,pending}` |

조회는 owner 범위와 LIMIT를 사용한다. 방문/곡 목록 기본 20, 방문 곡 기본 30, 최대 50이다.
`limit+1`개로 다음 커서를 판단하며 전체 본문을 조회하지 않는다. 곡 목록은 긴 메모와 variants 전체를 가져오지 않는다.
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
실행 스크립트는 기존 URL 검증에 더해 **새 Sing Diary endpoint와 DB 이름을 고정**하고, 운영 환경을 거절한다. 직접 연결로 실행한다.

통합 테스트는 `sing_diary_test`에서만 실행하며 각 실행마다 무작위 합성 owner를 만든다.
종료 시 그 owner들의 Entry→Variant→Song→Visit만 제거한다. truncate/drop/reset이나 다른 사용자 자료 정리는 하지 않는다.
HTTP 핸들러 통합 테스트는 실제 Postgres와 실제 핸들러를 쓰되, Clerk owner 어댑터만 테스트용으로 대체한다.
실제 Clerk 로그인·브라우저 왕복/복귀·장시간 대기/성능 목표는 이 테스트로 증명하지 않으며 03~04에서 검증한다.

참고: [Drizzle 마이그레이션](https://orm.drizzle.team/docs/drizzle-kit-migrate), [PostgreSQL numeric 반올림 정책](https://www.postgresql.org/docs/current/datatype-numeric.html).
