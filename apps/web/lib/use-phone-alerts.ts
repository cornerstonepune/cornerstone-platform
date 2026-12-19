"use client";

// The one place a device says yes to phone alerts (ADR 0237, ADR 0262): the bell's button and the "Get alerts on this phone" card both read it.
// On an iPhone alerts work only once the console is on the Home Screen (iOS 16.4 or later), so it says how instead of offering a button that cannot work.
import { useCallback, useEffect, useState } from "react";
import { alertsOff, alertsOn, deviceProved } from "@/app/push-actions";

export type AlertState = "loading" | "none" | "install-first" | "blocked" | "off" | "on" | "failed";
const PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";

function key(base64: string): Uint8Array<ArrayBuffer> {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}
const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
const installed = () => window.matchMedia?.("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
const b64 = (b: ArrayBuffer | null) => (b ? btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") : "");
const save = (sub: PushSubscription) => alertsOn(sub.endpoint, b64(sub.getKey("p256dh")), b64(sub.getKey("auth"))).catch(() => false);

export const ALERT_WORDS = {
  "install-first": "For alerts on this iPhone: Share › Add to Home Screen, then open Cornerstone from the Home Screen.",
  blocked: "Alerts are blocked for this site. Allow notifications in the browser's site settings, then reload.",
  failed: "Alerts could not be turned on. Try again.",
} as const;

/** This device's alert state, and how to turn alerts on or off here. `proved`: the person said "It arrived" for this device. */
export function usePhoneAlerts() {
  const [state, setState] = useState<AlertState>("loading");
  const [endpoint, setEndpoint] = useState("");
  const [proved, setProved] = useState(false);
  useEffect(() => {
    (async () => {
      if (!PUBLIC_KEY) return setState("none");
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) return setState(isIos() && !installed() ? "install-first" : "none");
      if (Notification.permission === "denied") return setState("blocked");
      const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
      const sub = await reg.pushManager.getSubscription();
      // "on" only when the school has this device: saved again on each load (the push service may have changed its address)
      if (sub && (await save(sub))) {
        setEndpoint(sub.endpoint);
        setProved(await deviceProved(sub.endpoint).catch(() => false));
        return setState("on");
      }
      setState("off");
    })().catch(() => setState("none"));
  }, []);

  const on = useCallback(async () => {
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key(PUBLIC_KEY) });
      if (await save(sub)) {
        setEndpoint(sub.endpoint);
        return setState("on");
      }
      await sub.unsubscribe().catch(() => undefined); // never a browser that thinks it is on while the school has no device
      setState("failed");
    } catch {
      setState(typeof Notification !== "undefined" && Notification.permission === "denied" ? "blocked" : "failed");
    }
  }, []);
  const off = useCallback(async () => {
    try {
      const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
      if (sub) {
        await alertsOff(sub.endpoint).catch(() => undefined);
        await sub.unsubscribe();
      }
    } finally {
      setState("off");
      setProved(false);
    }
  }, []);
  return { state, endpoint, proved, setProved, on, off };
}
