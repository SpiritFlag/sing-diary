import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { eq } from "drizzle-orm";
import { chromium, devices, type Browser } from "@playwright/test";
import { databaseTarget } from "@/lib/config";
import { seoulDate } from "@/lib/diary-contract";
import * as schema from "@/server/schema";
import { measurePool } from "@/server/metrics";

const owner = `perf:${randomUUID()}`;
const target = databaseTarget(process.env, "test");
const pool = measurePool(new Pool({ connectionString: target.connectionString, max: 5, idleTimeoutMillis: 5_000 }));
let db = drizzle({ client: pool, schema });
vi.mock("@/server/auth", () => ({ authenticatedOwner: async () => owner }));
vi.mock("@/server/db", () => ({ getDb: () => db }));
const ids = { visits: Array.from({ length: 365 }, randomUUID), songs: Array.from({ length: 1_000 }, randomUUID) };
const samples: { route: string; wall: number; queries: number; bytes: number; auth: number; acquire: number; query: number; response: number; total: number }[] = [];
let next: ChildProcess | undefined, browser: Browser | undefined;
const http = createServer();
let serverUrl = "";
const site = "http://localhost:3110";

const stats = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return { n: sorted.length, p50: Number((sorted[Math.max(0, Math.ceil(sorted.length * .5) - 1)] ?? 0).toFixed(2)), p95: Number((sorted[Math.max(0, Math.ceil(sorted.length * .95) - 1)] ?? 0).toFixed(2)), max: Number((sorted.at(-1) ?? 0).toFixed(2)) };
};
function record(route: string, response: Response, wall: number) {
  const timing = Object.fromEntries((response.headers.get("server-timing") ?? "").split(",").map(part => { const [name, duration] = part.trim().split(";dur="); return [name, Number(duration)]; }));
  samples.push({ route, wall, queries: Number(response.headers.get("x-diary-queries")), bytes: Number(response.headers.get("x-diary-bytes")), auth: timing.auth, acquire: timing.acquire, query: timing.query, response: timing.response, total: timing.total });
}

beforeAll(async () => {
  vi.stubEnv("SING_DIARY_METRICS", "1");
  expect((await pool.query("select current_database() as name")).rows[0].name).toBe("sing_diary_test");
  const day = new Date(`${seoulDate()}T12:00:00Z`);
  await db.transaction(async tx => {
    await tx.insert(schema.songs).values(ids.songs.map((id, i) => ({ id, ownerId: owner, displayTitle: `합성 성능 곡 ${i}`, artist: "성능 가수" })));
    await tx.insert(schema.songVariants).values(ids.songs.flatMap((id, i) => (["TJ", "KY"] as const).map(brand => ({ songId: id, ownerId: owner, brand, title: `${brand} 성능 곡 ${i}`, number: String(80_000_000 + i), support: "available" as const }))));
    await tx.insert(schema.visits).values(ids.visits.map((id, i) => ({ id, ownerId: owner, visitDate: new Date(day.getTime() - (i + 1) * 86_400_000).toISOString().slice(0, 10), defaultBrand: "KY" as const, place: `합성 성능 방문 ${i}`, lastPosition: 30 })));
    const rows = ids.visits.flatMap((visitId, v) => Array.from({ length: 30 }, (_, s) => ({ ownerId: owner, visitId, songId: ids.songs[(v * 30 + s) % 1_000], brand: "KY" as const, position: s + 1, score: s % 5 ? "90.123" : null })));
    for (let i = 0; i < rows.length; i += 1_000) await tx.insert(schema.entries).values(rows.slice(i, i + 1_000));
  });
  const visits = await import("@/app/api/visits/route"), detail = await import("@/app/api/visits/[id]/route"), selection = await import("@/app/api/visits/[id]/entries/route"), entry = await import("@/app/api/entries/[id]/route"), score = await import("@/app/api/entries/[id]/score/route"), today = await import("@/app/api/today/route");
  http.on("request", async (incoming, outgoing) => {
    try {
      const parts = incoming.url!.split("?")[0].split("/"), context = { params: Promise.resolve({ id: parts[3] }) };
      const chunks: Buffer[] = []; for await (const chunk of incoming) chunks.push(Buffer.from(chunk));
      const request = new Request(site + incoming.url, { method: incoming.method, headers: { "content-type": "application/json" }, ...(chunks.length ? { body: Buffer.concat(chunks) } : {}) });
      let response: Response;
      if (parts[2] === "today") response = await today.GET(request);
      else if (parts[2] === "visits" && !parts[3]) response = incoming.method === "POST" ? await visits.POST(request) : await visits.GET(request);
      else if (parts[2] === "visits" && parts[4] === "entries") response = await selection.POST(request, context);
      else if (parts[2] === "visits") response = await detail.GET(request, context);
      else if (parts[4] === "score") response = await score.PATCH(request, context);
      else response = await entry.GET(request, context);
      outgoing.writeHead(response.status, Object.fromEntries(response.headers)); outgoing.end(await response.text());
    } catch { outgoing.writeHead(500); outgoing.end("benchmark handler failed"); }
  });
  await new Promise<void>(resolve => http.listen(0, "127.0.0.1", resolve));
  const address = http.address(); serverUrl = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
  next = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--hostname", "localhost", "--port", "3110"], { env: { ...process.env, NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "", CLERK_SECRET_KEY: "", SING_DIARY_ENV: "test" }, stdio: "pipe", windowsHide: true });
  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("performance app startup timeout")), 30_000);
    next!.stdout!.on("data", chunk => { if (String(chunk).includes("Ready")) { clearTimeout(timeout); resolve(); } });
    next!.once("exit", () => { clearTimeout(timeout); reject(new Error("performance app exited")); });
  });
  browser = await chromium.launch();
});

afterAll(async () => {
  await browser?.close(); next?.kill();
  await new Promise<void>(resolve => http.close(() => resolve()));
  db = drizzle({ client: pool, schema });
  try {
    await db.transaction(async tx => {
      await tx.delete(schema.entries).where(eq(schema.entries.ownerId, owner));
      await tx.delete(schema.songVariants).where(eq(schema.songVariants.ownerId, owner));
      await tx.delete(schema.songs).where(eq(schema.songs.ownerId, owner));
      await tx.delete(schema.visits).where(eq(schema.visits.ownerId, owner));
    });
  } finally { await pool.end(); vi.unstubAllEnvs(); }
});

it("measures 30 warm real-DB browser roundtrips and five connection-cold score writes", async () => {
  const context = await browser!.newContext(devices["Pixel 7"]), page = await context.newPage();
  const feedback: number[] = [], returns: number[] = [];
  await page.route("**/api/**", async route => {
    const request = route.request(), url = new URL(request.url()), start = performance.now();
    const response = await fetch(serverUrl + url.pathname + url.search, { method: request.method(), ...(request.postData() ? { headers: { "content-type": "application/json" }, body: request.postData() } : {}) });
    const wall = performance.now() - start;
    record(`${request.method()} ${url.pathname.replace(/[0-9a-f-]{36}/g, ":id")}`, response, wall);
    if (request.method() === "PATCH") await page.evaluate(() => { (window as unknown as { perf: { response: number } }).perf.response = performance.now(); });
    await route.fulfill({ response: undefined, status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
  });
  await page.goto(`${site}/visits/${ids.visits[0]}`);
  await page.getByRole("button", { name: "오늘 선곡", exact: true }).first().waitFor();
  for (let i = 0; i < 30; i++) {
    const row = page.locator(".song-row").nth(i), button = row.getByRole("button", { name: "오늘 선곡" });
    await row.scrollIntoViewIfNeeded();
    const anchor = await row.getAttribute("id");
    await page.evaluate(anchor => {
      const w = window as unknown as { perf: { start: number; feedback: number; response: number; returned: number } };
      w.perf = { start: 0, feedback: 0, response: 0, returned: 0 };
      document.addEventListener("click", () => { w.perf.start = performance.now(); }, { once: true, capture: true });
      const observer = new MutationObserver(() => { if (w.perf.start && !w.perf.feedback && document.body.textContent?.includes("선곡 저장 중")) { w.perf.feedback = performance.now() - w.perf.start; observer.disconnect(); } });
      observer.observe(document.body, { subtree: true, childList: true, characterData: true });
      document.addEventListener("focusin", function handler(event) { if (w.perf.response && document.getElementById(anchor!)?.contains(event.target as Node)) { w.perf.returned = performance.now() - w.perf.response; document.removeEventListener("focusin", handler); } });
    }, anchor);
    await button.click();
    await page.getByLabel("이번 곡 점수").fill("98.765");
    await page.getByRole("button", { name: "저장하고 돌아가기", exact: true }).click();
    await button.waitFor();
    await page.waitForFunction(() => (window as unknown as { perf: { returned: number } }).perf.returned > 0);
    const measured = await page.evaluate(() => (window as unknown as { perf: { feedback: number; returned: number } }).perf);
    feedback.push(measured.feedback); returns.push(measured.returned);
  }
  await context.close();
  for (let i = 0; i < 30; i++) {
    const start = performance.now(), response = await fetch(`${serverUrl}/api/visits?limit=20&q=${encodeURIComponent("성능")}`);
    expect(response.status).toBe(200); record("GET /api/visits search", response, performance.now() - start); await response.text();
  }
  const warmSamples = [...samples], cold: typeof samples = [];
  const selected = await pool.query("select e.id,e.revision from entries e join visits v on v.id=e.visit_id where e.owner_id=$1 and v.visit_date=$2 order by e.position limit 1", [owner, seoulDate()]);
  for (let i = 0; i < 5; i++) {
    const fresh = measurePool(new Pool({ connectionString: target.connectionString, max: 5 }));
    db = drizzle({ client: fresh, schema });
    const start = performance.now();
    const response = await fetch(`${serverUrl}/api/entries/${selected.rows[0].id}/score`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ score: "98.765", revision: selected.rows[0].revision + i }) });
    expect(response.status).toBe(200); record("connection-cold PATCH", response, performance.now() - start); cold.push(samples.at(-1)!);
    await response.text(); await fresh.end();
  }
  db = drizzle({ client: pool, schema });
  const group = (rows: typeof samples) => Object.fromEntries(["wall", "auth", "acquire", "query", "response", "total", "queries", "bytes"].map(key => [key, stats(rows.map(row => row[key as keyof typeof row] as number))]));
  const selectWrites = warmSamples.filter(s => s.route === "POST /api/visits/:id/entries"), scoreWrites = warmSamples.filter(s => s.route === "PATCH /api/entries/:id/score"), listReads = warmSamples.filter(s => s.route === "GET /api/visits search");
  const pastDetailReads = warmSamples.filter(s => s.route === "GET /api/visits/:id").length;
  const report = { date: new Date().toISOString(), environment: { runtime: process.version, platform: process.platform, app: "local Next production build", browser: "headless Chromium Pixel7 412x839", database: "isolated Neon PostgreSQL test DB/Singapore", auth: "synthetic owner adapter; real Clerk timing NOT measured", cold: "five new pg Pools/TLS connections; Neon compute/Vercel startup cold NOT measured" }, scale: { initialVisits: 365, entriesPerVisit: 30, songs: 1_000 }, feedbackMs: stats(feedback), cachedReturnMs: stats(returns), warmSelection: group(selectWrites), warmScore: group(scoreWrites), warmSearch: group(listReads), connectionColdScore: group(cold), transport: { calls: warmSamples.length, bytes: warmSamples.reduce((sum, s) => sum + s.bytes, 0), pastDetailReads }, goals: { feedback: stats(feedback).p95 <= 100, cachedReturn: stats(returns).p95 <= 200, selection: stats(selectWrites.map(s => s.wall)).p95 <= 1_000, score: stats(scoreWrites.map(s => s.wall)).p95 <= 1_000 } };
  await mkdir(".local/performance", { recursive: true }); await writeFile(".local/performance/report.json", JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
  expect(selectWrites).toHaveLength(30); expect(scoreWrites).toHaveLength(30);
  expect(pastDetailReads).toBe(1);
  expect(samples.every(row => row.queries > 0 && row.bytes > 0 && [row.auth, row.acquire, row.query, row.response, row.total].every(Number.isFinite))).toBe(true);
  expect(feedback.every(v => v > 0)).toBe(true);
  // Missed goals remain visible in the report; they are not converted into false functional failures.
});
