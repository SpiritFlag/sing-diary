import Link from "next/link";
import Image from "next/image";
import { authenticatedOwner } from "@/server/auth";
import { clerkConfigured } from "@/lib/config";

export default async function Home() {
  const configured = clerkConfigured(process.env);
  const owner = await authenticatedOwner();
  return <main id="main" className="home">
    <section className="intro">
      <p className="eyebrow"><span aria-hidden="true">●</span> A LITTLE DIARY FOR YOUR VOICE</p>
      <h1>오늘의 한 곡이,<br />내일의 <em>애창곡.</em></h1>
      <p className="intro-copy">다시 부르고 싶은 노래, 기억해 두고 싶은 점수.<br className="desktop-break" /> 나의 목소리가 쌓이는 작은 기록장을 만들고 있어요.</p>
      {configured && !owner && <Link href="/sign-in" className="button">내 기록장에 로그인 <span aria-hidden="true">↗</span></Link>}
      {owner && <div className="home-actions"><Link href="/visits" className="button">지난 방문에서 선곡 ↗</Link><Link href="/today" className="text-button">오늘의 기록</Link></div>}
    </section>
    <section className="diary-card" aria-labelledby="diary-title">
      <div className="card-heading"><span className="eyebrow">MY SINGING DIARY</span><span className="record-icon" aria-hidden="true">♪</span></div>
      <div className="empty-record"><Image src="/brand/sing-diary-profile.webp" alt="마이크를 들고 노래하는 Sing Diary 캐릭터와 노래 일지" width={240} height={240} className="diary-profile" loading="eager" /><h2 id="diary-title">첫 번째 노래를 기다려요</h2><p>지난 기록에서 고르고, 오늘의 점수를 남겨요.<br />차곡차곡, 우리만의 플레이리스트.</p></div>
      <div className="card-footnote"><span>YOUR VOICE, YOUR RECORD.</span><span aria-hidden="true">✦</span></div>
    </section>
    <div className="flow-note" aria-label="앞으로 연결할 기록 흐름"><span>지난 기록 찾기</span><b aria-hidden="true">→</b><span>오늘의 선곡</span><b aria-hidden="true">→</b><span>점수 남기기</span></div>
  </main>;
}
