import { z } from "zod";
import { brandSchema, seoulDate } from "./diary-contract";

export const periodSchema = z.enum(["90", "365", "all"]);
export const minimumScoreSamples = 3;
export const historyQuerySchema = z.strictObject({
  period: periodSchema.default("90"), brand: brandSchema.default("KY"),
  limit: z.coerce.number().int().min(1).max(50).default(20), cursor: z.string().max(300).optional(),
});
export const rankingQuerySchema = historyQuerySchema.omit({ cursor: true }).extend({ sort: z.enum(["frequent", "score"]).default("frequent") });
export function historyPeriod(period: z.infer<typeof periodSchema>, today = seoulDate()) {
  return { period, from: period === "all" ? null : new Date(Date.parse(`${today}T00:00:00Z`) - (Number(period) - 1) * 86_400_000).toISOString().slice(0, 10), to: today };
}
