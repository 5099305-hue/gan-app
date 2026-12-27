// שליחת מייל ישירה מהכתובת העסקית (Gmail) – רק למשתמשים מורשים של "ניהול הגן".
// הסודות GAN_GMAIL_USER ו-GAN_GMAIL_APP_PASSWORD מוגדרים ב-Supabase ← Edge Functions ← Secrets.
import { createClient } from 'npm:@supabase/supabase-js@2';
import nodemailer from 'npm:nodemailer@6.9.16';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  try {
    const auth = req.headers.get('Authorization') ?? '';
    const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } });
    const { data: ok } = await sb.rpc('gan_is_member');
    if (ok !== true) return json({ error: 'forbidden' }, 403);

    const user = Deno.env.get('GAN_GMAIL_USER'); const pass = Deno.env.get('GAN_GMAIL_APP_PASSWORD');
    if (!user || !pass) return json({ error: 'not_configured' });

    const { to, subject, text, fromName } = await req.json();
    if (typeof to !== 'string' || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to) || String(text ?? '').length > 20000 || String(subject ?? '').length > 300) {
      return json({ error: 'bad_request' }, 400);
    }
    const t = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user, pass: pass.replace(/\s/g, '') } });
    const name = String(fromName ?? '').replace(/["<>\r\n]/g, '').slice(0, 80);
    await t.sendMail({ from: name ? `"${name}" <${user}>` : user, to, subject: String(subject ?? ''), text: String(text ?? '') });
    return json({ ok: true });
  } catch (e) {
    return json({ error: String((e as Error)?.message ?? e) }, 500);
  }
});
