import { Suspense } from "react";
import { SongDetail } from "@/components/song-detail";
export default async function Page({ params }: { params: Promise<{ id: string }> }) { const { id } = await params; return <Suspense fallback={<p className="loading">곡 정보를 펼치고 있어요.</p>}><SongDetail songId={id} /></Suspense>; }
