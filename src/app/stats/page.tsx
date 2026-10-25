import { Suspense } from "react";
import { SongRankings } from "@/components/song-rankings";
export default function Page() { return <Suspense fallback={<p className="loading">통계를 펼치고 있어요.</p>}><SongRankings /></Suspense>; }
