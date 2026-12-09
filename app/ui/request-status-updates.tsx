"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export function RequestStatusUpdates({ id, guest = false, realtime }: { id: string; guest?: boolean; realtime: boolean }) {
  const router = useRouter();
  useEffect(() => {
    // Share the deployed membership socket route with the other request types.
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
        if (stopped) return;
        if (code === 1008) {
          refresh();
          return;
        }
        retry = window.setTimeout(connect, retryDelay);
        retryDelay = Math.min(retryDelay * 2, 15000);
      };
    }

    function onVisibility() {
      if (document.visibilityState === "visible") refresh();
    }

    if (realtime) retry = window.setTimeout(connect, 0);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onVisibility);
    const fallback = window.setInterval(() => {
      if (!ready || Date.now() - lastRefresh >= 60000) onVisibility();
    }, 5000);
    return () => {
      stopped = true;
      socket?.close();
      window.clearTimeout(retry);
      window.clearInterval(fallback);
      window.removeEventListener("focus", onVisibility);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [guest,id,realtime,router]);
  return null;
}
