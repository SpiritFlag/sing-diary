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
- 배포 빌드·실제 로그인·주소 전환 결과는 검증 후 아래에 추가한다.
