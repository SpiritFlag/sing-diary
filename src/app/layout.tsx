import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import brandAvatar from "../../public/brand/sing-diary-avatar.webp";
import { ClerkProvider } from "@clerk/nextjs";
import { clerkConfigured } from "@/lib/config";
import { AccountQueryProvider, QueryProvider } from "@/components/query-provider";
import { AccountMenu } from "@/components/account-menu";
import { DiaryNav } from "@/components/diary-shared";
import "./globals.css";

export const metadata: Metadata = { title: "Sing Diary · 나의 노래 기록", description: "지난 노래를 찾고, 오늘의 목소리를 기록하는 나만의 노래 일지." };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const configured = clerkConfigured(process.env);
  const content = <>
    <a className="skip-link" href="#main">본문으로 건너뛰기</a>
    <header className="site-header"><Link href="/" className="wordmark" aria-label="Sing Diary 홈"><Image src={brandAvatar} alt="" width={52} height={52} className="brand-avatar" /> sing diary</Link>{configured ? <AccountMenu /> : <span className="status-tag">첫 페이지를 준비 중</span>}</header>
    <DiaryNav />{children}
    <footer className="site-footer">한 곡씩, 나의 목소리를 모으는 곳.</footer>
  </>;
  return <html lang="ko"><body>{configured
    ? <ClerkProvider><QueryProvider>{content}</QueryProvider></ClerkProvider>
    : <AccountQueryProvider accountId={null}>{content}</AccountQueryProvider>}
  </body></html>;
}
