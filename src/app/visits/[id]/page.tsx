import { Suspense } from "react";
import { VisitDetail } from "@/components/visit-detail";
export default async function Page({ params }: { params: Promise<{ id: string }> }) { return <Suspense fallback={<p className="loading">기록장을 펼치고 있어요.</p>}><VisitDetail visitId={(await params).id} /></Suspense>; }
