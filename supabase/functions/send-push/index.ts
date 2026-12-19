// Sends a Web Push message for each new row in public.notifications.
// Triggered by a Database Webhook (INSERT on public.notifications) — see README → Background push.
//
// Required secrets (supabase secrets set …):
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (e.g. mailto:you@example.com), PUSH_WEBHOOK_SECRET
// Deploy with JWT verification off (the webhook authenticates with PUSH_WEBHOOK_SECRET instead):
//   supabase functions deploy send-push --no-verify-jwt
import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

webpush.setVapidDetails(Deno.env.get('VAPID_SUBJECT')!, Deno.env.get('VAPID_PUBLIC_KEY')!, Deno.env.get('VAPID_PRIVATE_KEY')!);

Deno.serve(async (req) => {
  if (req.headers.get('x-webhook-secret') !== Deno.env.get('PUSH_WEBHOOK_SECRET')) return new Response('Forbidden', { status: 403 });
  const payload = await req.json();
  const n = payload?.record;
  if (!n?.user_id) return new Response('ignored');

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: prefs } = await admin.from('notification_preferences').select('browser_notifications_enabled').eq('user_id', n.user_id).maybeSingle();
  if (prefs && prefs.browser_notifications_enabled === false) return new Response('disabled');
  const { data: subs } = await admin.from('push_subscriptions').select('id, endpoint, p256dh, auth').eq('user_id', n.user_id);

  const body = JSON.stringify({ title: n.title, body: n.message, tag: n.id, url: n.category_id ? `/transactions?category=${n.category_id}` : '/' });
  let sent = 0;
  for (const s of subs ?? []) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body);
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await admin.from('push_subscriptions').delete().eq('id', s.id); // expired subscription
    }
  }
  return new Response(JSON.stringify({ sent }), { headers: { 'Content-Type': 'application/json' } });
});
