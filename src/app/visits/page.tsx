import { Suspense } from "react";
import { VisitExplorer } from "@/components/visit-explorer";
export default function Page() { return <Suspense fallback={<p className="loading">기록장을 펼치고 있어요.</p>}><VisitExplorer /></Suspense>; }
