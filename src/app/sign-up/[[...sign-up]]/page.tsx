import { SignUp } from "@clerk/nextjs";
import Link from "next/link";
import { clerkConfigured } from "@/lib/config";

export default function SignUpPage() {
  return <main id="main" className="auth-page">{clerkConfigured(process.env)
    ? <SignUp />
    : <div><h1>회원가입 연결을 준비하고 있어요</h1><p>잠시 후 다시 방문해 주세요.</p><Link href="/" className="button">홈으로</Link></div>}
  </main>;
}
