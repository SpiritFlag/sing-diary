"use client";

import { useAuth } from "@clerk/nextjs";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { reconcileAccount } from "@/lib/account-storage";

export function AccountQueryProvider({ accountId, children }: { accountId: string | null; children: ReactNode }) {
  const [storageReady, setStorageReady] = useState(false);
  const [client] = useState(() => new QueryClient({ defaultOptions: {
    queries: { staleTime: 60_000, retry: 1, refetchOnWindowFocus: false },
    mutations: { retry: false },
  } }));

  useLayoutEffect(() => {
    try { reconcileAccount(sessionStorage, accountId); } catch {
      // Private browsing/storage denial must not break authentication.
      // Future draft/checkpoint writes must also tolerate unavailable storage.
    }
    // Child draft readers must mount only after storage belongs to this account.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setStorageReady(true);
  }, [accountId]);

  useEffect(() => () => {
    void client.cancelQueries();
    client.clear();
  }, [client]);

  useEffect(() => {
    const previous = history.scrollRestoration;
    history.scrollRestoration = "manual";
    return () => { history.scrollRestoration = previous; };
  }, []);

  return <QueryClientProvider client={client}>{storageReady ? children : <p role="status" className="loading">기록장을 준비하고 있어요.</p>}</QueryClientProvider>;
}

export function QueryProvider({ children }: { children: ReactNode }) {
  const { userId, isLoaded } = useAuth();
  if (!isLoaded) return <p role="status" className="loading">로그인을 확인하고 있어요.</p>;
  // Remount the entire query scope before rendering a different account's UI.
  return <AccountQueryProvider key={userId ?? "signed-out"} accountId={userId ?? null}>{children}</AccountQueryProvider>;
}
