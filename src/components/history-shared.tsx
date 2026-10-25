import type { SongHistory } from "@/lib/diary-api";

export function RangeNote({ range }: { range: SongHistory["range"] }) {
  return <p className="range-note">{range.from ? `${range.from} ~ ${range.to}` : `전체 기록 · ${range.to}까지`} · 방문 날짜 기준</p>;
}
export function ScoreTrend({ brand, items }: { brand: string; items: SongHistory["items"] }) {
  const chronological = [...items].reverse();
  if (!chronological.some(item => item.score !== null)) return <p className="notice">이 구간에는 채점한 기록이 없어 그래프를 그리지 않았어요.</p>;
  const x = (i: number) => 50 + i * 560 / Math.max(1, chronological.length - 1), y = (value: string) => 140 - Number(value) * 1.2;
  const segments: string[][] = [[]];
  chronological.forEach((item, i) => { if (item.score === null) segments.push([]); else segments.at(-1)!.push(`${x(i)},${y(item.score)}`); });
  return <figure className="score-trend"><svg viewBox="0 0 640 180" role="img" aria-label={`${brand} 점수 추이`}>
    <title>{brand} 점수 추이 — 현재 페이지, 오래된 방문부터</title><desc>0~100점 고정 축. 미채점 구간은 연결하지 않습니다. 날짜별 정확한 점수는 아래 목록에 있습니다.</desc>
    {[0, 50, 100].map(value => <g key={value}><line x1="45" x2="620" y1={y(String(value))} y2={y(String(value))} stroke="#d7dfd0" /><text x="7" y={y(String(value)) + 4} fill="#60705b" fontSize="12">{value}</text></g>)}
    {segments.filter(points => points.length > 1).map((points, i) => <polyline key={i} fill="none" stroke="#27665c" strokeWidth="2" points={points.join(" ")} />)}
    {chronological.map((item, i) => item.score !== null && <circle key={item.id} cx={x(i)} cy={y(item.score)} r="5" fill="#27665c"><title>{item.visitDate} · {item.score}점</title></circle>)}
    <text x="50" y="172" fontSize="12" fill="#60705b">{chronological[0]?.visitDate}</text><text x="620" y="172" textAnchor="end" fontSize="12" fill="#60705b">{chronological.at(-1)?.visitDate}</text>
  </svg><figcaption>{brand} · 현재 페이지 {items.length}회, 왼쪽이 이전 방문 · 미채점은 선을 잇지 않아요.</figcaption></figure>;
}
