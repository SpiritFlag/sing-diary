# 기존 기록의 비파괴 이전

2026-10-25 사용자가 기존 자료를 새 운영 앱으로 옮기고, 별도 레거시 로그인 ID를 현재 Universe 계정에 연결하도록 승인했다.
이전은 완료했으며 원본 DB는 수정하지 않았다. 개인 곡명·메모·계정 ID·원본 데이터와 연결 문자열은 이 문서/저장소에 기록하지 않는다.

## 매핑

| 기존 필드 | 신규 필드/정책 |
| --- | --- |
| songs.id / artist / memo / created_at | 동일 ID/가수/메모/시각 보존 |
| songs.title | **TJ variant.title에만** 저장 |
| 공통 제목 / KY 제목 | null. TJ 제목이 KY의 공통 제목으로 표시되지 않게 함 |
| song_numbers | 기기별 번호 정규화와 available/unsupported 보존. 원래 없는 기기는 unknown/null |
| sessions | visits로 변환. ID·방문일·장소·기기·생성 시각 보존 |
| entries | ID·곡/방문 관계·원래 순서·기기·점수·미채점·생성 시각 보존, revision=0 |
| owner_id | 사용자가 승인한 비공개 owner-map으로 Universe 계정에 연결. 원본 값은 변경하지 않음 |
| updated_at / is_public / closed_at | 새 모델에 없는 필드로 원본 및 비공개 원본 백업에 보존 |

생성 시각은 PostgreSQL의 마이크로초까지 보존/대조한다. 기존 DB의 KY numeric(5,2) 점수는 값 그대로 새 numeric(6,3)에 저장하며, 원래 저장되지 않은 소수 셋째 자리를 복원했다고 주장하지 않는다.

## 실행과 검증

1. 원본 연결은 세션 전체에 `default_transaction_read_only=on`을 강제하고 repeatable-read/read-only 트랜잭션으로 네 테이블을 읽는다.
2. `.local/migration/source-snapshot.json`과 SHA256을 보존한다. 계정 연결은 승인한 `.local/migration/owner-map.json`에만 둔다.
3. `node scripts/import-legacy.ts rehearse`는 전용 `sing_diary_migration_rehearsal` DB에 동일 스키마를 적용해 먼저 이전한다.
4. 모든 행/관계/메타/점수/시각을 예상값과 대조하고 재실행 시 추가 0건인지 확인한다.
5. 운영 반영 전 compute 없는 `before-legacy-import-20261025` 백업 브랜치를 확보했다. 복구 근거는 `.local/migration/` 영수증/원본 백업에 둔다.
6. `node scripts/import-legacy.ts production`은 동일 snapshot/plan 해시의 성공한 rehearsal 영수증이 있어야 실행된다. 승인된 신규 운영 endpoint/DB만 허용한다.
7. 삽입과 전체 행 검증은 한 serializable 트랜잭션이다. 같은 ID의 다른 내용, 같은 계정/날짜의 다른 방문, 중복 번호 등 충돌 시 실패하며 기존 행을 덮어쓰지 않는다.
8. 이전 후 원본의 모든 행이 백업과 같은지 다시 확인한다. 운영 앱을 새로고침해 로그인된 계정의 방문/곡 목록을 확인한다.

원본 snapshot과 owner-map, 자격증명은 `.local/`에만 있고 Git/Vercel 업로드에서 제외한다. 기존 앱에서 새로 적은 자료가 원본 snapshot 이후에 생겼다면 새 백업/검토 없이 자동 합치지 않는다.
같은 자료의 재실행은 일치하는 행을 건너뛴다. 새 앱에서 이미 편집한 행이 있으면 중단하므로, 재시도를 강제로 업데이트/초기화하는 용도로 쓰지 않는다.

단위 테스트는 TJ 전용 제목/빈 KY 제목, 승인 계정 연결, 메모/순서, null/0/KY 소수와 충돌 거절을 검사한다.
실제 비공개 자료는 rehearsal의 전체 행 대조와 재실행, 운영의 전체 행 대조, 원본 불변 검증으로 확인했다.
