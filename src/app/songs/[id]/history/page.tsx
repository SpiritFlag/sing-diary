import { Suspense } from "react";
import { SongHistory } from "@/components/song-history";
export default async function Page({ params }: { params: Promise<{ id: string }> }) { const { id } = await params; return <Suspense fallback={<p className="loading">이력을 펼치고 있어요.</p>}><SongHistory songId={id} /></Suspense>; }
