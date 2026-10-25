import { Suspense } from "react";
import { ScorePage } from "@/components/score-page";
export default async function Page({ params }: { params: Promise<{ id: string }> }) { return <Suspense fallback={<p className="loading">선곡을 확인하고 있어요.</p>}><ScorePage entryId={(await params).id} /></Suspense>; }
