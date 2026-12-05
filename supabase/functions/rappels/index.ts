// @ts-nocheck
// Mes tâches : envoi des rappels et du récap du matin (Supabase Edge Function « rappels »).
// Appelée chaque minute par la base (pg_cron). Elle demande à la base les notifications à
// envoyer maintenant, puis les envoie aux téléphones et navigateurs (Web Push, RFC 8291/8292).
//
// Secrets à créer dans Supabase > Edge Functions > Secrets :
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY : clés d'identification des notifications
//   RAPPELS_SECRET : mot de passe partagé avec la tâche planifiée (empêche les appels extérieurs)
// La clé d'accès à la base est fournie automatiquement par Supabase.

import { createClient } from "npm:@supabase/supabase-js@2";

const SUBJECT = "https://ylesaux-hub.github.io/mes-taches/";

// ---------- Web Push (sans dépendance, uniquement Web Crypto) ----------
const enc = new TextEncoder();
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const concat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
async function hmac(key, data) {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, data));
}

// Clé VAPID (publique 65 octets + privée 32 octets, en base64url) -> clé de signature
async function vapidKey(pub, priv) {
  const p = unb64u(pub);
  return crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", x: b64u(p.slice(1, 33)), y: b64u(p.slice(33, 65)), d: priv, ext: true },
    { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
}

// Jeton VAPID (JWT ES256) pour un service de notification donné
async function vapidHeader(endpoint, pub, key) {
  const head = b64u(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const body = b64u(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: SUBJECT })));
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(head + "." + body));
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${pub}`;
}

// Chiffrement du message pour l'appareil (aes128gcm, RFC 8291)
async function encrypt(sub, text) {
  const uaPub = unb64u(sub.p256dh), authSecret = unb64u(sub.auth);
  const eph = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const asPub = new Uint8Array(await crypto.subtle.exportKey("raw", eph.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", uaPub, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, eph.privateKey, 256));
  const prkKey = await hmac(authSecret, shared);
  const ikm = await hmac(prkKey, concat(enc.encode("WebPush: info\0"), uaPub, asPub, new Uint8Array([1])));
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, enc.encode("Content-Encoding: aes128gcm\0\x01"))).slice(0, 16);
  const nonce = (await hmac(prk, enc.encode("Content-Encoding: nonce\0\x01"))).slice(0, 12);
  const aes = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aes, concat(enc.encode(text), new Uint8Array([2]))));
  const header = new Uint8Array(21); header.set(salt); new DataView(header.buffer).setUint32(16, 4096); header[20] = 65;
  return concat(header, asPub, ct);
}

async function sendPush(sub, payload, pub, key) {
  const res = await fetch(sub.endpoint, {
    method: "POST",
    headers: { "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: "43200", Urgency: "high",
      Authorization: await vapidHeader(sub.endpoint, pub, key) },
    body: await encrypt(sub, JSON.stringify(payload)),
  });
  await res.body?.cancel();
  return res.status;
}
// ---------- fin Web Push ----------

function sameSecret(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

function serviceKey() {
  try { const k = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}"); if (k.default) return k.default; } catch (_) { /* clé classique */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
}

Deno.serve(async (req) => {
  if (!sameSecret(req.headers.get("x-rappels-secret") || "", Deno.env.get("RAPPELS_SECRET") || "")) return new Response("Accès refusé", { status: 401 });
  const pub = Deno.env.get("VAPID_PUBLIC_KEY"), priv = Deno.env.get("VAPID_PRIVATE_KEY");
  if (!pub || !priv) return new Response("Clés VAPID manquantes", { status: 500 });
  const db = createClient(Deno.env.get("SUPABASE_URL"), serviceKey(), { auth: { persistSession: false } });
  const { data: msgs, error } = await db.rpc("reminders_due");
  if (error) return new Response("Base : " + error.message, { status: 500 });
  const key = await vapidKey(pub, priv);
  const gone = [], report = { envoyes: 0, echecs: 0 };
  await Promise.all((msgs || []).flatMap((m) => m.subs.map(async (s) => {
    try {
      const st = await sendPush(s, { title: m.title, body: m.body, tag: m.tag, task: m.task }, pub, key);
      if (st === 404 || st === 410) gone.push(s.endpoint);
      else if (st >= 200 && st < 300) report.envoyes++;
      else { report.echecs++; console.error("Envoi refusé", st, new URL(s.endpoint).host); }
    } catch (e) { report.echecs++; console.error("Envoi impossible", e); }
  })));
  if (gone.length) await db.rpc("forget_push", { endpoints: gone });
  return Response.json({ ...report, appareils_oublies: gone.length });
});
