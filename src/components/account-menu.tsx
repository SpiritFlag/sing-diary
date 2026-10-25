"use client";

import { SignInButton, UserButton, useAuth } from "@clerk/nextjs";

export function AccountMenu() {
  const { isLoaded, userId } = useAuth();
  if (!isLoaded) return <span className="account-pending">로그인 확인 중</span>;
  return userId ? <UserButton /> : <SignInButton mode="redirect"><button className="button button-small">로그인</button></SignInButton>;
}
