// A component/account lifetime, not an offline queue. Never retry a mutation here.
export function operationScope() {
  let active = true;
  const controllers = new Set<AbortController>();
  return {
    activate() { active = true; },
    active: () => active,
    begin() {
      const controller = new AbortController();
      if (!active) controller.abort();
      else controllers.add(controller);
      return { signal: controller.signal, current: () => active && !controller.signal.aborted, done: () => controllers.delete(controller) };
    },
    close() { active = false; for (const controller of controllers) controller.abort(); controllers.clear(); },
  };
}
