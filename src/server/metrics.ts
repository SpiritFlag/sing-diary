import { AsyncLocalStorage } from "node:async_hooks";
import type { Pool } from "pg";

export type RequestMetrics = { auth: number; acquire: number; query: number; response: number; total: number; queries: number; bytes: number };
export const requestMetrics = new AsyncLocalStorage<RequestMetrics>();
export const emptyMetrics = (): RequestMetrics => ({ auth: 0, acquire: 0, query: 0, response: 0, total: 0, queries: 0, bytes: 0 });
const instrumented = new WeakSet<Pool>();

// Only numeric timings/counts are collected; SQL, parameters, URLs and identities are never recorded.
export function measurePool(pool: Pool) {
  if (instrumented.has(pool)) return pool;
  instrumented.add(pool);
  pool.on("connect", client => {
    const original = client.query;
    client.query = function (this: typeof client, ...args: unknown[]) {
      const metrics = requestMetrics.getStore(), start = performance.now();
      if (metrics) metrics.queries++;
      let ended = false;
      const end = () => { if (!ended && metrics) { ended = true; metrics.query += performance.now() - start; } };
      const last = args.at(-1);
      if (typeof last === "function") args[args.length - 1] = function (...result: unknown[]) { end(); return Reflect.apply(last, undefined, result); };
      try {
        const result = Reflect.apply(original, this, args);
        if (result && typeof result.finally === "function") return result.finally(end);
        return result;
      } catch (error) { end(); throw error; }
    } as typeof client.query;
  });
  const originalConnect = pool.connect;
  pool.connect = function (this: Pool, ...args: unknown[]) {
    const metrics = requestMetrics.getStore(), start = performance.now();
    const end = () => { if (metrics) metrics.acquire += performance.now() - start; };
    if (typeof args[0] === "function") {
      const callback = args[0];
      args[0] = (...result: unknown[]) => {
        end();
        return metrics ? requestMetrics.run(metrics, () => Reflect.apply(callback, undefined, result)) : Reflect.apply(callback, undefined, result);
      };
      return Reflect.apply(originalConnect, this, args);
    }
    return Reflect.apply(originalConnect, this, args).then((client: unknown) => { end(); return client; }, (error: unknown) => { end(); throw error; });
  } as typeof pool.connect;
  return pool;
}

export function timingHeader(metrics: RequestMetrics) {
  return (["auth", "acquire", "query", "response", "total"] as const).map(key => `${key};dur=${metrics[key].toFixed(2)}`).join(", ");
}
