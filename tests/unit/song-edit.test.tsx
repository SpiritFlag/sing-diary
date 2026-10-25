import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));
import { SongDetail } from "@/components/song-detail";

afterEach(() => vi.unstubAllGlobals());
it("merges only each saved field when successful responses arrive out of order", async () => {
  const initial = { id: "00000000-0000-4000-8000-000000000001", displayTitle: "원래 제목", artist: "원래 가수", memo: null, variants: [{ brand: "KY", title: null, number: null, support: "unknown" }] };
  const pending = new Map<string, (response: Response) => void>();
  vi.stubGlobal("fetch", vi.fn(async (_url, options) => {
    if (options?.method === "PATCH") return new Promise<Response>(resolve => pending.set(JSON.parse(options.body).field, resolve));
    return Response.json(initial);
  }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><SongDetail songId={initial.id} /></QueryClientProvider>);
  fireEvent.change(await screen.findByRole("textbox", { name: "공통 제목" }), { target: { value: "새 제목" } });
  fireEvent.click(screen.getByRole("button", { name: "공통 제목 저장" }));
  fireEvent.change(screen.getByRole("textbox", { name: /^가수$/ }), { target: { value: "새 가수" } });
  fireEvent.click(screen.getByRole("button", { name: /^가수 저장$/ }));
  await waitFor(() => expect(pending.size).toBe(2));
  pending.get("artist")!(Response.json({ ...initial, artist: "새 가수" }));
  await waitFor(() => expect(screen.getByRole("button", { name: /^가수 저장$/ })).toBeDisabled());
  pending.get("displayTitle")!(Response.json({ ...initial, displayTitle: "새 제목" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "공통 제목 저장" })).toBeDisabled());
  expect(screen.getByRole("textbox", { name: /^가수$/ })).toHaveValue("새 가수");
  expect(client.getQueryData(["song", initial.id])).toMatchObject({ artist: "새 가수", displayTitle: "새 제목" });
  client.clear();
});
