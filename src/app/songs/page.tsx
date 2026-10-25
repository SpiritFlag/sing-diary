import { Suspense } from "react";
import { SongExplorer } from "@/components/song-explorer";
export default function Page() { return <Suspense fallback={<p className="loading">내 곡을 펼치고 있어요.</p>}><SongExplorer /></Suspense>; }
