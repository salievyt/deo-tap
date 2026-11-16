import { venueFetch } from "../../shared/venue";

export type PushStatus =
  "unsupported" | "unconfigured" | "denied" | "off" | "on";
function keyBytes(base64url: string) {
  const padded =
    base64url.replace(/-/g, "+").replace(/_/g, "/") +
    "=".repeat((4 - (base64url.length % 4)) % 4);
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
}
export function pushSupported() {
  return (
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}
async function registration() {
  return navigator.serviceWorker.register("/sw.js", { scope: "/" });
}
export async function pushStatus(
  publicKey: string | null,
): Promise<PushStatus> {
  if (!pushSupported()) return "unsupported";
  if (!publicKey) return "unconfigured";
  if (Notification.permission === "denied") return "denied";
  const reg = await navigator.serviceWorker.getRegistration("/");
  const sub = await reg?.pushManager.getSubscription();
  return sub && Notification.permission === "granted" ? "on" : "off";
}
export async function enablePush(org: number, publicKey: string) {
  const permission = await Notification.requestPermission();
  if (permission !== "granted")
    throw new Error(
      "Браузер не разрешил уведомления. Разрешение можно изменить в настройках сайта.",
    );
  const reg = await registration();
  await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub)
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(publicKey),
    });
  await venueFetch(`venue/${org}/push/subscribe`, {
    method: "POST",
    body: { subscription: sub.toJSON() },
  });
}
export async function disablePush(org: number) {
  const reg = await navigator.serviceWorker.getRegistration("/");
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await venueFetch(`venue/${org}/push/unsubscribe`, {
    method: "POST",
    body: { endpoint: sub.endpoint },
  }).catch(() => undefined);
  await sub.unsubscribe();
}
export async function testPush(org: number) {
  return venueFetch<{ configured: boolean; sent: number; targets?: number }>(
    `venue/${org}/push/test`,
    { method: "POST", body: {} },
  );
}
