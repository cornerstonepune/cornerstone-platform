"use client";

// Inside the bell (ADR 0237): turn on phone alerts for parent tickets on this device. On an iPhone they work only once the console is
// on the Home Screen (iOS 16.4 or later), so it says how instead of offering a button that cannot work.
import { useEffect, useState } from "react";
import { alertsOff, alertsOn } from "@/app/push-actions";

type State = "loading" | "none" | "install-first" | "blocked" | "off" | "on" | "failed";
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

const WORDS: Record<Exclude<State, "loading" | "none" | "off" | "on">, string> = {
  "install-first": "For alerts on this iPhone: Share › Add to Home Screen, then open Cornerstone from the Home Screen.",
  blocked: "Alerts are blocked for this site. Allow notifications in the browser's site settings, then reload.",
  failed: "Alerts could not be turned on. Try again.",
};

export function PhoneAlerts() {
  const [state, setState] = useState<State>("loading");
  useEffect(() => {
    (async () => {
      if (!PUBLIC_KEY) return setState("none");
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) return setState(isIos() && !installed() ? "install-first" : "none");
      if (Notification.permission === "denied") return setState("blocked");
      const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
      const sub = await reg.pushManager.getSubscription();
      // "on" only when the school has this device: saved again on each load (the push service may have changed its address)
      setState(sub ? ((await save(sub)) ? "on" : "off") : "off");
    })().catch(() => setState("none"));
  }, []);

  const on = async () => {
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key(PUBLIC_KEY) });
      if (await save(sub)) return setState("on");
      await sub.unsubscribe().catch(() => undefined); // never a browser that thinks it is on while the school has no device
      setState("failed");
    } catch {
      setState(typeof Notification !== "undefined" && Notification.permission === "denied" ? "blocked" : "failed");
    }
  };
  const off = async () => {
    try {
      const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
      if (sub) {
        await alertsOff(sub.endpoint).catch(() => undefined);
        await sub.unsubscribe();
      }
    } finally {
      setState("off");
    }
  };

  if (state === "loading" || state === "none") return null;
  if (state === "install-first" || state === "blocked") return <p data-phone-alerts={state} className="px-[var(--space-2)] text-[var(--ink-muted)]">{WORDS[state]}</p>;
  return (
    <div data-phone-alerts={state} className="flex flex-col gap-[var(--space-1)] border-t border-[var(--line)] px-[var(--space-2)] pt-[var(--space-2)]">
      <button type="button" onClick={state === "on" ? off : on} className="b-btn self-start">
        {state === "on" ? "Turn off phone alerts" : "Turn on phone alerts"}
      </button>
      <span className="text-[var(--ink-muted)]">{state === "on" ? "This device is told when a parent writes, and when a reply is late." : state === "failed" ? WORDS.failed : "Get told on this device when a parent writes."}</span>
    </div>
  );
}
