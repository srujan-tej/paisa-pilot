/**
 * Shows a browser notification for new alerts while the app is open, but only if the user
 * enabled it in Settings and granted permission. Closed-browser push needs the server-side
 * setup described in the README (VAPID keys + send-push Edge Function).
 */
import { useEffect, useRef } from 'react';
import { useNotificationPrefs, useNotifications } from './queries';

export function browserNotificationsSupported() {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export async function requestNotificationPermission(): Promise<NotificationPermission> {
  if (!browserNotificationsSupported()) return 'denied';
  if (Notification.permission !== 'default') return Notification.permission;
  return Notification.requestPermission();
}

export async function showBrowserNotification(title: string, body: string, tag: string) {
  if (!browserNotificationsSupported() || Notification.permission !== 'granted') return;
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) await reg.showNotification(title, { body, tag, icon: `${import.meta.env.BASE_URL}icons/icon-192.png`, badge: `${import.meta.env.BASE_URL}icons/icon-192.png` });
    else new Notification(title, { body, tag });
  } catch {
    /* some browsers throw if not supported in this context */
  }
}

export function useBrowserNotifications() {
  const prefs = useNotificationPrefs();
  const notes = useNotifications();
  const seen = useRef<Set<string> | null>(null);

  useEffect(() => {
    const list = notes.data;
    if (!list) return;
    // First load: remember what already exists; only newer alerts trigger a popup.
    if (seen.current === null) {
      seen.current = new Set(list.map((n) => n.id));
      return;
    }
    const fresh = list.filter((n) => !seen.current!.has(n.id));
    fresh.forEach((n) => seen.current!.add(n.id));
    if (!prefs.data?.browser_notifications_enabled) return;
    for (const n of fresh.filter((x) => !x.is_read).slice(0, 3)) showBrowserNotification(n.title, n.message, n.id);
  }, [notes.data, prefs.data?.browser_notifications_enabled]);
}
