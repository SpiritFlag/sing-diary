import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { historyPeriod, rankingQuerySchema } from "@/lib/history-contract";
import { ScoreTrend } from "@/components/history-shared";
it("resolves inclusive visit-date periods and rejects arbitrary statistics parameters", () => {
  expect(historyPeriod("90", "2024-03-01")).toEqual({ period: "90", from: "2023-12-03", to: "2024-03-01" });
  expect(historyPeriod("all", "2024-03-01").from).toBeNull();
  expect(rankingQuerySchema.safeParse({ ownerId: "forged" }).success).toBe(false);
});
it("plots zero as a real score and breaks the line across an unscored visit", () => {
  const items = ["0.000", null, "100.000"].map((score, i) => ({ id: String(i), visitId: String(i), visitDate: `2026-10-${25 - i}`, place: "합성", brand: "KY" as const, score }));
  const { container } = render(<ScoreTrend brand="KY" items={items} />);
  expect(screen.getByRole("img", { name: "KY 점수 추이" })).toBeInTheDocument();
  expect(container.querySelectorAll("circle")).toHaveLength(2);
  expect(container.querySelectorAll("polyline")).toHaveLength(0);
  expect(container.querySelector('circle[cy="140"]')).not.toBeNull();
});
