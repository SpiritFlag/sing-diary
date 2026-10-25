import { expect, it } from "vitest";
import { operationScope } from "@/lib/operation-scope";
it("aborts prior lifetime operations even if the component scope is activated again", () => {
  const scope = operationScope(), first = scope.begin();
  expect(first.current()).toBe(true);
  scope.close(); expect(first.signal.aborted).toBe(true); expect(first.current()).toBe(false);
  scope.activate(); expect(first.current()).toBe(false);
  const next = scope.begin(); expect(next.current()).toBe(true); next.done();
  scope.close(); expect(next.current()).toBe(false);
});
