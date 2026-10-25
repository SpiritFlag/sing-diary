"use client";
import { useLayoutEffect, useState } from "react";
import { operationScope } from "@/lib/operation-scope";

export function useOperation() {
  const [scope] = useState(operationScope);
  useLayoutEffect(() => { scope.activate(); return () => scope.close(); }, [scope]);
  return scope;
}
