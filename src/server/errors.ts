export class DiaryError extends Error {
  constructor(public code: string, public status: number, message: string, public details?: unknown) {
    super(message);
  }
}

export function notFound(kind: "VISIT" | "SONG" | "ENTRY"): never {
  throw new DiaryError(`${kind}_NOT_FOUND`, 404, "기록을 찾을 수 없습니다.");
}
