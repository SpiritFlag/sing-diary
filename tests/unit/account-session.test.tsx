import { useQueryClient } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ userId: "user_synthetic_a" as string | null, isLoaded: true }));
vi.mock("@clerk/nextjs", () => ({ useAuth: () => session }));
import { QueryProvider } from "@/components/query-provider";
import { reconcileAccount } from "@/lib/account-storage";

beforeEach(() => { sessionStorage.clear(); session.userId = "user_synthetic_a"; session.isLoaded = true; });

function CacheProbe() {
  const client = useQueryClient();
  return <><span>{client.getQueryData<string>(["private-record"]) ?? "empty cache"}</span><button onClick={() => client.setQueryData(["private-record"], "A's private record")}>seed cache</button></>;
}

it("isolates cache and removes only app drafts/checkpoints on logout and direct account switch", () => {
  const { rerender } = render(<QueryProvider><CacheProbe /></QueryProvider>);
  fireEvent.click(screen.getByText("seed cache"));
  sessionStorage.setItem("sing-diary:draft:entry", "98.765");
  sessionStorage.setItem("sing-diary:return:anchor", "row-15");
  sessionStorage.setItem("other-app", "keep me");
  session.userId = null;
  rerender(<QueryProvider><CacheProbe /></QueryProvider>);
  expect(screen.getByText("empty cache")).toBeInTheDocument();
  expect(sessionStorage.getItem("sing-diary:draft:entry")).toBeNull();
  expect(sessionStorage.getItem("sing-diary:return:anchor")).toBeNull();
  expect(sessionStorage.getItem("other-app")).toBe("keep me");

  session.userId = "user_synthetic_a";
  rerender(<QueryProvider><CacheProbe /></QueryProvider>);
  fireEvent.click(screen.getByText("seed cache"));
  sessionStorage.setItem("sing-diary:draft:entry", "99");
  session.userId = "user_synthetic_b";
  rerender(<QueryProvider><CacheProbe /></QueryProvider>);
  expect(screen.getByText("empty cache")).toBeInTheDocument();
  expect(sessionStorage.getItem("sing-diary:draft:entry")).toBeNull();
});

it("preserves the same account's draft across reload reconciliation", () => {
  reconcileAccount(sessionStorage, "user_synthetic_a");
  sessionStorage.setItem("sing-diary:draft:entry", "98.765");
  reconcileAccount(sessionStorage, "user_synthetic_a");
  expect(sessionStorage.getItem("sing-diary:draft:entry")).toBe("98.765");
  reconcileAccount(sessionStorage, "user_synthetic_b");
  expect(sessionStorage.getItem("sing-diary:draft:entry")).toBeNull();
});

it("hides private children while authentication is unresolved", () => {
  session.isLoaded = false;
  render(<QueryProvider><CacheProbe /></QueryProvider>);
  expect(screen.queryByText("seed cache")).not.toBeInTheDocument();
  expect(screen.getByRole("status")).toBeInTheDocument();
});
