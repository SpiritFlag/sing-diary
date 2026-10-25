# Git 연동 운영 배포

2026-10-25 사용자가 공개 GitHub 저장소 push, Vercel Git 자동 배포 및 검증 후 기존 주소 전환을 승인했다.

## 대상

| 용도 | 대상 |
| --- | --- |
| 공개 저장소 | `SpiritFlag/sing-diary` |
| 신규 Vercel 프로젝트 | `sing-diary-app` / `prj_JxYQlk4ffhmHjlmy7YkpkjLUriqA` |
| 팀 | `spiritflag-universe` |
| 운영 브랜치 | `main` |
| 함수/DB 리전 | Singapore / `sin1`, Neon `aws-ap-southeast-1` |
| 검증 주소 | `sing-diary-next.spiritflag.work` |
| 전환할 운영 주소 | `sing-diary.spiritflag.work` |
| 보존할 예전 프로젝트 | `sing-diary` / `prj_I4jOZQUUDRYiDV0b7eAOTsw8SNw8` |

신규 프로젝트의 Git 연결은 GitHub `SpiritFlag/sing-diary`다. main push가 운영 빌드를, 다른 브랜치 push가 Preview 빌드를 만든다.
Node는 검증한 24.x로 고정하고 Vercel 기본 Git 배포를 사용한다. 별도의 배포 토큰/Actions 워크플로는 필요 없다.

예전 프로젝트도 같은 저장소 연결이 확인돼 `commandForIgnoringBuildStep=exit 0`으로 Git 빌드를 동결했다.
기존 배포/DB는 삭제하거나 새 코드로 덮어쓰지 않는다. 주소 전환과 기존 프로젝트의 유지 상태는 아래 진행 기록으로 확인한다.

## 환경 분리

운영은 Universe **운영** Clerk 인스턴스(`clerk.spiritflag.work`)와 신규 Neon 프로젝트의
`production` 브랜치(`br-red-mouse-aoti1c9q`) / `sing_diary_production` DB를 사용한다.
운영 DB는 빈 DB로 새로 만들고 저장소의 Drizzle 마이그레이션 1개를 적용했다. 개발 예시 기록/기존 운영 자료를 이 DB로 복사하지 않았다.
브랜치 생성 특성상 부모의 개발 DB들도 브랜치에 존재하지만, 앱은 이름과 endpoint가 고정된 별도 `sing_diary_production`만 연결한다.

Preview는 개발 Clerk 키와 기존 신규 프로젝트의 `development` / `sing_diary` DB를 사용한다.
운영 DB와 테스트 DB는 Preview에 제공하지 않는다. Preview는 Vercel 인증 보호를 유지한다.
공개 운영/검증 커스텀 도메인의 개인 API는 Clerk 세션의 owner로 제한하고 private/no-store를 유지한다.

Vercel 환경변수는 production/preview 각각 다음 키를 설정한다.

- `SING_DIARY_ENV`: 운영 `production`, Preview `development`
- `DATABASE_URL`, `DATABASE_ALLOWED_HOST`, `DATABASE_ALLOWED_NAME`: 환경별로 다른 DB
- `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`: 운영 live / Preview test
- 로그인/가입 URL `/sign-in`, `/sign-up`, 성공 후 fallback `/`
- `SING_DIARY_METRICS=0`: 기본 숫자 계측 헤더 끔

DB URL/Clerk secret은 Secret 형식으로 저장한다. Publishable Key는 브라우저 공개 설정이므로 Config다.
값은 이 문서에 기록하지 않는다. `.local/` 전체와 `.vercel/`, `.env.local`은 Git에서 제외한다.
`.local/deployment/production.env`는 사용자가 입력한 운영 인증 키의 로컬 전달 파일이고,
`.local/deployment/database.env`는 고정된 신규 운영 DB 마이그레이션 입력이다. 개발 `.env.local`을 덮어쓰지 않는다.

## 마이그레이션과 복구

`npm run db:migrate:production`은 명시적 production 환경과 이번 신규 운영 endpoint/DB 이름이 함께 일치할 때만 실행한다.
개발/테스트 명령은 production 환경에서 계속 거절한다. 새 SQL은 개발/별도 테스트 DB에서 검증한 뒤 버전 관리된 Drizzle 마이그레이션으로 적용한다.
Vercel build에는 마이그레이션/seed 명령을 넣지 않았다. 매 push가 기존 데이터를 초기화하지 않는다.

예전 DB에는 마이그레이션·정리·자료 이전을 수행하지 않는다. 코드 롤백과 DB 복구를 혼동하지 않는다.
주소 전환 실패 시 보존한 예전 프로젝트에 운영 주소를 다시 연결한다. 새 앱 이후 실제 기록이 생겼다면 임의로 삭제/병합하지 않는다.

## 진행 기록

- 신규 Vercel Git 연결, 환경 준비, 빈 운영 DB의 생성 전용 마이그레이션 완료.
- 운영 DB 초기 검증: Visit/Song/Entry 각 0개, migration 1개.
- 운영 인증 키/Universe 기본 도메인 검증 완료. Git 이력 비밀정보 검사에서는 실제 값 노출 없이 합성 테스트 문자열만 확인했다.
- 최초 main push `74a2ab7`가 Git 연동으로 운영 배포 `dpl_2PKD8aER8khsNBN2cX6VLuvVpqC5`를 자동 생성했고 READY/source=git/region=sin1을 확인했다. 별도 CLI deploy는 사용하지 않았다.
- 임시 검증 주소의 DNS/TLS 정상, 홈·로그인·favicon HTTP 200, 비로그인/위조 owner의 me/today/stats 401 및 private/no-store를 확인했다.
- 실제 브라우저에서 기존 Universe 운영 로그인 세션 인식과 새 운영 DB의 오늘 기록 0곡 조회를 확인했다. 새 OAuth 로그인 절차나 운영 DB 쓰기 시험은 수행하지 않았다.
- 사용자 승인대로 `sing-diary.spiritflag.work` 도메인을 신규 프로젝트로 이동했다. 기존 DNS 레코드는 바꾸지 않았고 Vercel 도메인 소속/verified 상태 및 전환 후의 로그인된 오늘 기록 조회를 재확인했다.
- 예전 운영 배포 `dpl_9YKasXLmqZeAv99zCxCgk5myr2r4`(코드 `b1bc3834`)와 예전 DB는 보존한다. `dev.sing-diary.spiritflag.work`와 `sing-diary.vercel.app`도 예전 프로젝트에 유지한다.
- 검증한 로컬 변경: typecheck/lint, 단위 32개 통과(운영 마이그레이션 대상 방어 포함). Vercel npm ci/build 성공 및 최초 배포의 audit 0 vulnerabilities를 관찰했다.
- Git 전체 이력 비밀정보 검사: 206개 blob, 합성 테스트 문자열 7건만 확인, 실제 키/DB 비밀번호 검출 0건. `.local`, 환경 파일, 로컬 인증/검증 산출물은 push하지 않았다.

운영 주소: [Sing Diary](https://sing-diary.spiritflag.work) · [GitHub](https://github.com/SpiritFlag/sing-diary) · [Vercel 프로젝트](https://vercel.com/spiritflag-universe/sing-diary-app).

이후 사용자의 별도 요청으로 기존 자료를 복사 이전했다. TJ 전용 제목/빈 KY 제목과 승인한 Universe 계정 연결을 적용했고, 원본은 그대로 보존한다. 실행/검증 정책은 [LEGACY_MIGRATION.md](LEGACY_MIGRATION.md)를 참조한다.
