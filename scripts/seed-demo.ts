import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrationTarget } from "../src/lib/migration-target.ts";
import { seoulDate } from "../src/lib/diary-contract.ts";
import { entries, songs, songVariants, visits } from "../src/server/schema.ts";

if (process.env.SING_DIARY_ENV !== "development") throw new Error("합성 예시는 개발 환경에서만 생성합니다.");
const ownerId = process.argv[2] === "--owner-file" ? readFileSync(process.argv[3], "utf8").trim() : process.argv[2];
if (!/^user_[A-Za-z0-9]+$/.test(ownerId ?? "")) throw new Error("개발 Clerk 계정의 owner ID를 명시하세요.");
const target = migrationTarget(process.env, "development");
const pool = new Pool({ connectionString: target.connectionString, max: 1, connectionTimeoutMillis: 10_000 });
const db = drizzle({ client: pool });
function id(label: string) {
  const bytes = createHash("sha256").update(`sing-diary-demo-v1:${ownerId}:${label}`).digest();
  bytes[6] = (bytes[6] & 15) | 64; bytes[8] = (bytes[8] & 63) | 128;
  const h = bytes.subarray(0, 16).toString("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
try {
  const result = await db.transaction(async tx => {
    const syntheticSongs = Array.from({ length: 40 }, (_, i) => ({ id: id(`song:${i}`), ownerId, displayTitle: `예시 노래 ${String(i + 1).padStart(2, "0")} · 다시 부르고 싶은 봄`, artist: `예시 가수 ${i % 6 + 1}`, memo: "개발 검증용 합성 곡입니다. 실제 곡/번호가 아닙니다." }));
    await tx.insert(songs).values(syntheticSongs).onConflictDoNothing({ target: songs.id });
    await tx.insert(songVariants).values(syntheticSongs.flatMap((song, i) => (["TJ", "KY"] as const).map(brand => ({ songId: song.id, ownerId, brand, title: `${brand} · ${song.displayTitle}`, number: i % 9 === 0 ? null : String(99_001_000 + i), support: i % 9 === 0 ? "unknown" as const : "available" as const })))).onConflictDoNothing({ target: [songVariants.songId, songVariants.brand] });
    const base = new Date(`${seoulDate()}T12:00:00Z`);
    const dates = Array.from({ length: 80 }, (_, i) => new Date(base.getTime() - (i + 1) * 86_400_000).toISOString().slice(0, 10));
    const created = await tx.insert(visits).values(dates.map((date, i) => ({ id: id(`visit:${date}`), ownerId, visitDate: date, defaultBrand: "KY" as const, place: `예시 방문 · ${["동네 노래방", "퇴근길 한 곡", "주말 연습실"][i % 3]}`, lastPosition: 40 }))).onConflictDoNothing().returning({ id: visits.id });
    if (created.length) await tx.insert(entries).values(created.flatMap(visit => syntheticSongs.map((song, i) => ({ id: id(`entry:${visit.id}:${song.id}`), ownerId, visitId: visit.id, songId: song.id, brand: "KY" as const, position: i + 1, score: i % 7 === 0 ? null : `${90 + i % 10}.${String(i * 17 % 1_000).padStart(3, "0")}` }))));
    return { visitsAdded: created.length, entriesAdded: created.length * 40, syntheticSongs: 40 };
  });
  console.log(JSON.stringify(result));
} catch {
  console.error("합성 예시 생성 실패. 트랜잭션을 롤백했으며 기존 자료를 덮어쓰지 않습니다."); process.exitCode = 1;
} finally { await pool.end(); }
