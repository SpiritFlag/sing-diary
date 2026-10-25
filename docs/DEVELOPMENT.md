# 개발 환경

## 현재 범위

01 기반 작업: Next.js 앱, Universe Clerk 연결 지점, 서버 owner 경계,
계정별 Query 캐시/탭 저장소, lazy PostgreSQL 연결과 테스트 기반을 구성했다.
02의 방문·곡·선곡·점수 API와 DB 제약, 03의 방문 탐색·오늘 기록·전용 점수 입력과 위치 복귀를 구현했다.
데이터/API 및 브라우저 상태 계약은 [SPEC](SPEC.md)을 따른다. 실기기 사용성 관찰은 별도로 남아 있다.

Node.js 22.12 이상이 필요하며 현재 검증 환경은 Windows / Node.js 24.18.0 / npm 11.16.0이다.
패키지는 정확한 버전과 `package-lock.json`으로 고정한다.

```sh
npm ci
# 처음 설정할 때만 .env.example을 .env.local로 복사한다.
# 이미 있는 .env.local을 덮어쓰지 않는다.
npm run dev
```

개발 서버는 `http://localhost:3000`에서 실행한다. Clerk/Next의 내부 rewrite와 호스트를 일치시키기 위해 `127.0.0.1` 대신 `localhost`를 사용한다.
인증 키가 없으면 공개 준비 화면이 나오고 `/api/me`는 401로 거절한다.
Clerk의 keyless 임시 앱 생성은 사용하지 않는다.

## 자원 경계

| 용도 | 대상 | 허용 범위 |
| --- | --- | --- |
| 인증 | 기존 Universe Clerk 앱의 개발 인스턴스 | 개발 키로 로그인·로그아웃. 공유 앱의 설정 변경/테스트 사용자 생성은 별도 합의 |
| 개발 DB | 새 `sing-diary` Neon 프로젝트 / `development` 브랜치 / `sing_diary` DB | 신규 앱 구현과 합성 데이터 |
| 테스트 DB | 같은 신규 프로젝트 / `sing_diary_test` DB | 명시적 테스트 연결. 합성 owner의 데이터만 생성/정리하고 다른 자료는 보존 |
| 기존 운영 | `sing-diary-legacy` 및 기존 배포 | 원본 DB 변경·삭제·초기화 금지. 사용자 후속 승인으로 읽기 전용 복사 이전 완료. [LEGACY_MIGRATION.md](LEGACY_MIGRATION.md) 참조 |
| 배포 | 신규 `sing-diary-app` | 2026-10-25 공개 저장소 push/Git 자동 배포 승인. [DEPLOYMENT.md](DEPLOYMENT.md) 참조 |

2026-10-25 사용자 결정으로 기존 DB 브랜치 대신 **신규 프로젝트**를 만들었다.
Singi 무료 조직, Singapore (`aws-ap-southeast-1`), PostgreSQL 18, compute 0.25 CU를 사용한다.
절전 시간은 무료 계정에서 변경이 거절되어 계정 기본 설정을 유지했다.
유료 플랜 전환은 하지 않았다.

개발 연결 문자열과 비밀번호는 `.env.local`에 두고 Git에 포함하지 않는다.
실 배포는 별도 운영 DB/Universe 운영 키를 Vercel 환경변수에 설정한다. 기존 DB 연결 문자열은 복사하지 않는다.

### Clerk

Universe 앱의 **개발** 인스턴스 키 두 개를 설정한다.

- `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_...`
- `CLERK_SECRET_KEY=sk_test_...`
- `SING_DIARY_ENV=development`

키 한 개만 설정하거나 개발 환경에 live 키를 넣으면 명시적으로 실패한다.
계정 ID는 서버의 Clerk `auth()`에서 가져온다. 클라이언트의 owner 입력을 받지 않는다.
키 설정 후 실행 중인 개발 서버를 재시작한다. 클라이언트 공개 키는 build 시 고정되므로 배포 빌드도 다시 해야 한다.
이 앱에 로그인하면 Universe 계정의 Clerk user ID를 그대로 사용하지만 DB 기록은 신규 Sing Diary DB에만 저장한다.

### DB

- `DATABASE_URL`: 새 프로젝트의 `sing_diary` **pooled** URL.
- `DATABASE_ALLOWED_HOST`: 위 URL의 호스트만. `ep-...-pooler....neon.tech`.
- `DATABASE_ALLOWED_NAME=sing_diary`.
- `TEST_DATABASE_URL`: 별도 `sing_diary_test` DB의 URL.
- `TEST_DATABASE_ALLOWED_HOST`: 테스트 URL의 호스트만.
- `TEST_DATABASE_ALLOWED_NAME=sing_diary_test`.

실제 URL과 허용 호스트/DB 이름이 정확히 일치해야 Pool을 만들 수 있다.
원격 연결은 Neon + TLS만 허용하고 앱 트래픽은 pooled URL을 사용한다.
테스트 연결은 앱 URL로 대체하지 않는다. 앱과 동일한 호스트/DB 조합은 pooled/direct 표기가 달라도 거절한다.
호스트와 DB 이름을 모두 함께 바꾸면 다른 DB를 승인하는 셈이므로 기존 운영 값을 넣지 않는다.
`NODE_ENV=production`인 로컬 build와 운영 자원 사용 승인은 별개다. 자원 환경은 `SING_DIARY_ENV`로 명시한다.
이미 열린 Pool의 연결 설정과 현재 URL이 달라지면 이전 DB로 요청을 보내지 않고 실패한다. DB 연결 설정을 바꾼 뒤 서버를 재시작한다.

## 검증

스키마 수정 뒤 `npm run db:generate`로 SQL을 생성하고 먼저 `npm run test:db`를 실행한다.
이 명령의 pretest 단계는 테스트 DB에 Drizzle migration을 적용한다. 통과 후
`npm run db:migrate:dev`로 **새 프로젝트의 개발 DB에만** 같은 SQL을 적용한다.
스크립트는 승인된 endpoint·DB 이름과 비운영 환경을 확인하고 직접 연결을 사용한다.
승인된 신규 운영 endpoint/DB만 허용하는 `db:migrate:production` 명령을 별도로 제공한다. reset/drop/truncate 명령은 제공하지 않는다.

```sh
npm run typecheck
npm run lint
npm test
npm run test:db
npx playwright install chromium
npm run test:e2e
npm audit
```

- `npm test`: 설정 방어, Clerk 서버 어댑터, 계정 캐시/초안 격리, Pool 수명, 점수/날짜 정책과 HTTP 입력 방어 테스트.
- `npm run test:db`: 실제 Postgres의 연결 대상, UNIQUE/복합 FK/CHECK, 동시 방문/선곡/순서/revision, 정밀도와 원자성, 제한 조회, 실제 HTTP 핸들러까지 검증.
  각 실행에서 만든 무작위 합성 owner의 데이터만 정리한다. 인증 어댑터는 mock이며 도메인 함수와 SQL은 실제 실행한다.
  연결 설정이 없으면 **실패**한다. skip이나 앱 DB 대체로 통과시키지 않는다.
- `npm run test:e2e`: 키 없는 격리 모드로 production build/start하고 모바일 Chromium에서 홈, 로그인 준비 화면, 비인증 API 401을 확인한다.
  추가 왕복 테스트는 브라우저 네트워크를 합성 REST 응답으로 대체하여 필터/커서/상대 offset/history/cache/점수 초안을 검증한다. 실제 DB 연동 시험과 구분한다.
  3100 포트를 사용하며 기존 서버를 재사용하지 않는다. 개발 서버와 동시에 실행하지 않는 것을 권장한다.
- 이 E2E는 실제 Clerk 로그인 성공을 증명하지 않는다. 공유 앱의 개발 키와 승인된 계정으로 별도 확인해야 한다.

2026-10-25 실제 실행에서는 Universe 개발 키를 연결한 로컬 앱에서 기존 개발 로그인 세션 인식과
`/api/me` owner 응답을 브라우저로 관찰했다. 별도 비인증 요청은 위조 owner 헤더/쿼리에도 401을 반환했다.
OAuth 로그인 절차를 처음부터 실행하거나 실제 브라우저에서 로그아웃한 검증은 포함하지 않는다.

### 개발용 합성 과거 방문

`npm run db:seed:dev -- user_개발계정ID`는 승인된 새 개발 DB에만 예시 방문 80개·곡 40개·과거 기록 3,200개를 추가한다.
현재 서울 날짜 이전의 80일을 사용하며 모든 곡/방문은 `예시`로 표시한다. 실제 곡 번호가 아니다.
명시한 개발 Clerk 계정의 화면에서 보인다. 기존 날짜 방문은 건너뛰고 기존 행은 덮어쓰지 않는다.
동일 실행의 재시도는 추가 방문/Entry 0개다. 운영 환경과 다른 endpoint/DB는 거절한다.
실제 사용자 자료 이전/삭제/초기화 기능은 없다. 민감한 계정 ID를 저장소나 기록 본문에 남기지 않는다.

`@vercel/cli-config`가 고정한 구버전 Zod의 취약점을 해소하기 위해 같은 4.x의 수정 버전을
루트 `zod`와 일치시키는 좁은 npm override를 두었다. 변경/제거 시 audit과 build를 다시 확인한다.
Drizzle Kit의 구형 loader 하위 `esbuild`에도 수정된 `0.25.12`를 지정했다.
이 도구의 development server는 사용하지 않으며 실제 schema generation으로 호환성을 확인한다.

## 최소 구조

04 검증은 `npm test`, `npm run test:db`, `npm run test:e2e`로 실행한다.
추가 브라우저 시나리오는 쓰기 전 단절·반영 후 응답 유실·두 탭 충돌·401·삭제 행·35분 가상 시간/cache GC를 다룬다.
계정 전환 중 진행 요청의 abort와 늦은 응답 무시는 컴포넌트 단위 테스트로 검증한다.
가상 시간과 모바일 에뮬레이션은 실제 휴대폰의 앱 전환/키보드/OS 정지를 대신하지 않는다.

`npm run build` 다음 `npm run test:perf`는 별도 `sing_diary_test`에 실행별 합성 owner로
365방문×30곡/곡 1,000개를 만들고 실제 SQL/API와 production UI를 측정한다. 종료 시 그 owner만 정리한다.
3110 포트를 사용하므로 E2E와 순차 실행한다. 인증 어댑터와 API 전달 경계의 한계는 [PERFORMANCE.md](PERFORMANCE.md)를 확인한다.
원시 보고서는 Git/배포에서 제외한 `.local/performance/report.json`에 남으며, 검토한 결과만 문서로 보존한다.
`SING_DIARY_METRICS=1`로 성공 API의 숫자 계측 헤더를 켤 수 있다. 기본값은 꺼짐이다.

05는 `/songs`와 `/songs/:id`, 오늘 기록의 ‘새 곡 번호로 기록하기’로 제공한다.
번호 등록/메타 편집은 새 스키마나 마이그레이션 없이 기존 제약/트랜잭션을 사용한다.
`npm run test:db`에는 번호 동시 등록/재시도/원자 롤백/필드 수정/결손 필터/새 HTTP 핸들러 검증이 포함된다.
`npm run test:e2e -- tests/e2e/songs.spec.ts --workers=2`는 등록→점수→검색/행 복귀와 편집 실패 보존을 검사한다.
Windows에서 빌드와 단위 테스트 동시 실행 시 모듈 import가 5초 제한을 넘긴 관측이 있어, 부하가 높으면 순차 실행하거나 `npm test -- --maxWorkers=2`를 사용한다. 테스트 제한을 늘려 숨기지는 않았다.
2026-10-25 사용자 결정에 따라 디로그 조회/기록/복구 재시도는 종료했으며, 이후 진행 기록은 로컬 문서와 Git으로 관리한다.

06의 `/stats`와 `/songs/:uuid/history`는 기존 Entry를 읽는 화면이다. DB migration이나 운영 데이터 수정 없이 사용한다.
`tests/database/history.test.ts`는 실제 별도 테스트 DB에 실행별 합성 owner를 만들고 0/null, 기기 분리, 방문일 기간/미래 제외, 반올림, 표본 3회, 소유권/HTTP 인증을 확인한 뒤 그 owner만 정리한다.
`tests/e2e/history.spec.ts`는 합성 REST 응답을 사용해 순위 기준/표본 표시, 페이지 제한, 숫자 표/그래프, 새 선곡 후 원 행 복귀와 빈 상태/401을 검증한다. 실제 DB 통합 시험과 구분한다.
기본 기간/집계 정의는 [SPEC.md](SPEC.md)의 ‘곡별 이력·애창곡·기기별 통계’를 기준으로 한다.

```text
src/app/                  App Router 페이지와 HTTP Route Handler
src/components/           인증 메뉴와 계정별 단일 QueryProvider
src/lib/config.ts         자원 환경/연결 대상 검증
src/lib/account-storage.ts 탭별 저장소의 계정 전환 정리
src/server/auth.ts         Clerk 서버 세션에서 owner 도출
src/server/db.ts           lazy pg.Pool + attachDatabasePool + Drizzle
src/proxy.ts               Clerk 요청 인증 연결
tests/unit/               어댑터 mock/브라우저 상태 단위 테스트
tests/database/           별도 실제 Postgres 연결 테스트
tests/e2e/                실제 앱 서버 + 모바일 브라우저 검증
```

도메인 repository/DI container, 별도 백엔드, 운영 migration/reset 명령은 만들지 않았다.
`visits.ts`/`songs.ts`/`entries.ts`가 기능별 서버 함수이고 `schema.ts`/`drizzle/`가 DB 계약이다.
Query 캐시는 계정 경계에서 새로 만들며 이전 요청을 취소하고 캐시를 정리한다.
탭 저장소에서는 `sing-diary:` 접두사만 정리하고, 같은 계정의 새로고침은 초안을 보존한다.
다른 계정으로 바뀌면 저장소 정리가 끝난 뒤에만 하위 화면을 마운트한다.

## 앱 프로필

사용자가 제공한 두 원본을 `public/brand/`에 보존한다. 상세 버전인 `sing-diary-profile.png`의
512px WebP는 홈 본문에 표시하고, 간결한 `sing-diary-avatar.png`의 256px WebP는 상단 프로필에 표시한다.
`src/app/favicon.ico`(16/32/48/64/256px), `icon.png`(192px), `apple-icon.png`(180px)는 간결한 버전에서 변환했다.
상단 원본과 모든 파생 아이콘의 투명 배경을 유지한다. 상단 이미지는 static import로 콘텐츠 해시 URL을 사용해 교체 후 이전 이미지 캐시가 남는 것을 피한다.

## 참고한 공식 문서

- [Next.js App Router 설치](https://nextjs.org/docs/app/getting-started/installation)
- [Clerk Next.js 시작하기](https://clerk.com/docs/getting-started/quickstart)
- [Clerk middleware](https://clerk.com/docs/reference/nextjs/clerk-middleware)
- [Vercel attachDatabasePool](https://vercel.com/docs/functions/functions-api-reference/vercel-functions-package#attachdatabasepool)
