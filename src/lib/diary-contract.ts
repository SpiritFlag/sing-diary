import { z } from "zod";

export const brandSchema = z.enum(["TJ", "KY"]);
export type Brand = z.infer<typeof brandSchema>;
export const idSchema = z.uuid();
export const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const parsed = new Date(`${value}T00:00:00Z`);
  return !value.startsWith("0000") && Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}, "실제 날짜를 입력하세요.");

export function seoulDate(now: Date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

const optionalText = (max: number) => z.string().trim().max(max).nullable().optional().transform(value => value || null);
export const numberSchema = z.string().trim().regex(/^\d{1,8}$/).transform(v => v.replace(/^0+(?=\d)/, "")).refine(v => v !== "0", "곡 번호는 1 이상이어야 합니다.");
export const variantSchema = z.strictObject({
  brand: brandSchema,
  title: optionalText(300),
  number: numberSchema.nullable().optional(),
  support: z.enum(["unknown", "available", "unsupported"]).default("unknown"),
}).refine(v => !v.number || v.support === "available", "번호가 있으면 지원 상태는 available이어야 합니다.");

export const createVisitSchema = z.strictObject({ visitDate: dateSchema.optional(), place: z.string().trim().max(200).default(""), defaultBrand: brandSchema });
export const createSongSchema = z.strictObject({
  displayTitle: optionalText(300), artist: optionalText(200), memo: optionalText(2_000),
  variants: z.array(variantSchema).max(2).default([]),
}).refine(v => new Set(v.variants.map(item => item.brand)).size === v.variants.length, "같은 브랜드를 두 번 지정할 수 없습니다.");
export const selectSongSchema = z.strictObject({ songId: idSchema, brand: brandSchema.optional() });
export const registerNumberSchema = z.strictObject({ brand: brandSchema, number: numberSchema });
export const editSongSchema = z.discriminatedUnion("field", [
  z.strictObject({ field: z.literal("displayTitle"), value: optionalText(300) }),
  z.strictObject({ field: z.literal("artist"), value: optionalText(200) }),
  z.strictObject({ field: z.literal("memo"), value: optionalText(2_000) }),
  z.strictObject({ field: z.literal("title"), brand: brandSchema, value: optionalText(300) }),
  z.strictObject({ field: z.literal("number"), brand: brandSchema, value: numberSchema.nullable() }),
  z.strictObject({ field: z.literal("support"), brand: brandSchema, value: z.enum(["unknown", "available", "unsupported"]) }),
]);
export const scoreSchema = z.strictObject({
  score: z.union([z.null(), z.string().max(7).regex(/^(?:0|[1-9]\d{0,2})(?:\.\d{1,3})?$/)]),
  revision: z.number().int().min(0).max(2_147_483_646),
});

export function validScoreForBrand(score: string | null, brand: Brand) {
  if (score === null) return true;
  if (!scoreSchema.shape.score.safeParse(score).success) return false;
  if (brand === "TJ" && score.includes(".")) return false;
  const [whole, fraction = ""] = score.split(".");
  return Number(whole) < 100 || (whole === "100" && /^0*$/.test(fraction));
}

export const pageSchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().max(300).optional(),
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).refine(v => !v.startsWith("0000")).optional(),
  q: z.string().trim().max(100).default(""),
});
