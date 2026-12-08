"use client";

import type { EveMessage } from "eve/react";
import { useCallback, useEffect, useRef } from "react";

import { isCartMutation } from "@/lib/agent/cart";
import { setAgentCartPending } from "@/lib/agent/cart/client";
import { isSettledToolPart, isToolPart } from "@/lib/agent/messages";
import { useCartActions } from "@/lib/cart/client";

const REFRESH_TIMEOUT_MS = 5_000;

export function AgentCartBridge({
  messages,
  restoring,
}: {
  messages: readonly EveMessage[];
  restoring: boolean;
}) {
  const { refresh } = useCartActions();
  const writing = messages.some((message) =>
    message.parts.some(
      (part) => isToolPart(part) && isCartMutation(part.name) && !isSettledToolPart(part),
    ),
  );
  const settled = useRef(new Set<string>());
  const writingNow = useRef(writing);
  // The refresh in flight; a newer one replaces it, and only the newest ends the pending state.
  const refreshing = useRef<object | null>(null);
  const publish = useCallback(
    () => setAgentCartPending(writingNow.current || refreshing.current !== null),
    [],
  );

  useEffect(() => {
    writingNow.current = writing;
    publish();
  }, [publish, writing]);

  // A settled cart call may have changed the cart even when it failed, so refresh after any of them.
  useEffect(() => {
    let settledNow = false;
    for (const message of messages)
      for (const part of message.parts) {
        if (!isToolPart(part) || !isCartMutation(part.name) || !isSettledToolPart(part)) continue;
        if (settled.current.has(part.callId)) continue;
        settled.current.add(part.callId);
        settledNow = true;
      }
    if (!settledNow || restoring) return;
    const current = {};
    refreshing.current = current;
    publish();
    const finish = () => {
      if (refreshing.current !== current) return;
      refreshing.current = null;
      publish();
    };
    // Checkout unblocks when the cart is read again, or after the timeout when the read hangs.
    const timer = setTimeout(finish, REFRESH_TIMEOUT_MS);
    void refresh().finally(() => {
      clearTimeout(timer);
      finish();
    });
  }, [messages, publish, refresh, restoring]);

  useEffect(
    () => () => {
      refreshing.current = null;
      setAgentCartPending(false);
    },
    [],
  );

  return null;
}
