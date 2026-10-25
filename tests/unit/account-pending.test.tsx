import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
const navigation = vi.hoisted(() => ({ back: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => navigation, useSearchParams: () => new URLSearchParams() }));
import { AccountQueryProvider } from "@/components/query-provider";
import { ScorePage } from "@/components/score-page";
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); sessionStorage.clear(); });
it("ignores a late mutation response after the account and private storage scope change", async () => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const id = "00000000-0000-4000-8000-000000009999";
  const entry = { id, visitId: "visit", songId: "song", title: "계정 A의 곡", artist: null, number: null, brand: "KY", position: 1, score: null, revision: 0, support: "unknown" };
  let resolveSave!: (response: Response) => void;
  let mutationSignal: AbortSignal | undefined;
  vi.stubGlobal("fetch", vi.fn(async (_url, options) => {
    if (options?.method === "PATCH") { mutationSignal = options.signal; return new Promise<Response>(resolve => { resolveSave = resolve; }); }
    return Response.json(entry);
  }));
  const { rerender } = render(<AccountQueryProvider key="a" accountId="account-a"><ScorePage entryId={id} /></AccountQueryProvider>);
  fireEvent.change(await screen.findByLabelText("이번 곡 점수"), { target: { value: "98.765" } });
  fireEvent.click(screen.getByRole("button", { name: /^저장하고 돌아가기$/ }));
  await waitFor(() => expect(resolveSave).toBeDefined());
  rerender(<AccountQueryProvider key="b" accountId="account-b"><p>계정 B</p></AccountQueryProvider>);
  expect(mutationSignal?.aborted).toBe(true);
  resolveSave(Response.json({ entry: { ...entry, score: "98.765", revision: 1 }, todaySummary: { total: 1 } }));
  await waitFor(() => expect(screen.getByText("계정 B")).toBeInTheDocument());
  expect(navigation.replace).not.toHaveBeenCalled(); expect(navigation.back).not.toHaveBeenCalled();
  expect(sessionStorage.getItem(`sing-diary:draft:${id}`)).toBeNull();
});
