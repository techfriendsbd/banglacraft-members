"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export function MembershipStatusUpdates({ id, guest }: { id: string; guest: boolean }) {
  const router = useRouter();
  useEffect(() => {
    const url = new URL(`/ws/membership-status/${id}`, window.location.origin);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    url.searchParams.set("view", guest ? "guest" : "account");
    let socket: WebSocket | undefined;
    let stopped = false;
    let ready = false;
    let retryDelay = 1000;
    let retry: number | undefined;
    let lastRefresh = Date.now();

    function refresh() {
      lastRefresh = Date.now();
      router.refresh();
    }

    function connect() {
      if (stopped) return;
      socket = new WebSocket(url);
      socket.onmessage = ({ data }) => {
        if (stopped) return;
        if (data === "ready") {
          ready = true;
          retryDelay = 1000;
          refresh();
        } else if (data === "membership-updated") {
          refresh();
        }
      };
      socket.onclose = ({ code }) => {
        ready = false;
        if (stopped || code === 1008) return;
        retry = window.setTimeout(connect, retryDelay);
        retryDelay = Math.min(retryDelay * 2, 15000);
      };
    }

    function onVisibility() {
      if (document.visibilityState === "visible") refresh();
    }

    retry = window.setTimeout(connect, 0);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onVisibility);
    const fallback = window.setInterval(() => {
      if (!ready || Date.now() - lastRefresh >= 60000) onVisibility();
    }, 15000);
    return () => {
      stopped = true;
      socket?.close();
      window.clearTimeout(retry);
      window.clearInterval(fallback);
      window.removeEventListener("focus", onVisibility);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [guest,id,router]);
  return null;
}
