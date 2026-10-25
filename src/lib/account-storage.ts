export const STORAGE_PREFIX = "sing-diary:";
const ACCOUNT_KEY = `${STORAGE_PREFIX}account`;

export function reconcileAccount(storage: Storage, accountId: string | null) {
  const next = accountId ?? "signed-out";
  if (storage.getItem(ACCOUNT_KEY) === next) return;
  const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index));
  for (const key of keys) {
    if (key?.startsWith(STORAGE_PREFIX)) storage.removeItem(key);
  }
  storage.setItem(ACCOUNT_KEY, next);
}
