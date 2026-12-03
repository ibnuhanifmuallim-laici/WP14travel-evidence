import { randomBytes, randomUUID, createHash, timingSafeEqual } from "node:crypto";
import { store, sessionKey, assetKey } from "./lib/store.mjs";

const SESSION_TTL_MS = 45 * 60 * 1000;
const MAX_TRIPS = 20;
const MAX_ASSETS = 40;
const MAX_IMAGE_BYTES = 3.8 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

function hashToken(token) { return createHash("sha256").update(String(token)).digest("hex"); }
function safeEqualHex(a, b) {
  try {
    const aa = Buffer.from(String(a || ""), "hex");
    const bb = Buffer.from(String(b || ""), "hex");
    return aa.length === bb.length && aa.length > 0 && timingSafeEqual(aa, bb);
  } catch { return false; }
}
function allowedOrigin(req) {
  const siteOrigin = new URL(req.url).origin;
  const origin = req.headers.get("origin");
  if (!origin) return siteOrigin;
  const permitted = origin === siteOrigin || origin === "https://hrmis2.eghrmis.gov.my" ||
    origin.startsWith("chrome-extension://") || origin === "http://localhost:8888" || origin === "http://127.0.0.1:8888";
  return permitted ? origin : siteOrigin;
}
function json(data, status = 200, req = null, extra = {}) {
  const origin = req ? allowedOrigin(req) : "*";
  return new Response(JSON.stringify(data), { status, headers: {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store, max-age=0",
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Vary": "Origin",
    ...extra
  }});
}
function error(message, status = 400, req = null) { return json({ ok: false, error: message }, status, req); }
function cleanText(value, max = 240) { return String(value ?? "").replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim().slice(0, max); }
function cleanDistance(value) {
  const n = Number(String(value ?? "").trim().replace(",", "."));
  return Number.isFinite(n) && n > 0 && n <= 10000 ? Number(n.toFixed(2)) : null;
}
function publicSession(s, role = "desktop") {
  return {
    sid: s.sid, createdAt: s.createdAt, expiresAt: s.expiresAt,
    status: s.status, tripCount: s.tripCount,
    trips: s.trips.map(t => ({ index:t.index, origin:t.origin, destination:t.destination, distanceKm:t.distanceKm, ...(role === "desktop" ? { caption:t.caption } : {}), assetCount:t.assetIds.length })),
    assets: s.assets.map(a => ({ assetId:a.assetId, tripIndex:a.tripIndex, fileName:a.fileName, contentType:a.contentType, size:a.size, createdAt:a.createdAt, origin:a.origin, destination:a.destination, distanceKm:a.distanceKm }))
  };
}
async function deleteSessionData(db, sid, s) {
  const assetIds = new Set((s?.assets || []).map(a => a.assetId));
  for (const id of assetIds) await db.delete(assetKey(sid, id));
  // Also remove any orphaned blobs under this session prefix.
  const { blobs = [] } = await db.list({ prefix: `asset:${sid}:` });
  for (const blob of blobs) await db.delete(blob.key);
  await db.delete(sessionKey(sid));
}
async function getAuthorizedSession(req, db, role) {
  const url = new URL(req.url);
  const sid = cleanText(url.searchParams.get("sid"), 80);
  const token = String(req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!sid || token.length < 30) return { error: "Sesi atau token tidak sah.", status: 401 };
  const s = await db.get(sessionKey(sid), { type: "json" });
  if (!s) return { error: "Sesi tidak ditemui atau telah dipadam.", status: 404 };
  const expected = role === "upload" ? s.uploadTokenHash : s.desktopTokenHash;
  if (!safeEqualHex(hashToken(token), expected)) return { error: "Token akses tidak sah.", status: 403 };
  if (Date.now() > s.expiresAt || s.status === "closed") {
    await deleteSessionData(db, sid, s);
    return { error: "Sesi telah tamat. Sediakan sesi QR baharu daripada WP1.4 Studio.", status: 410 };
  }
  return { sid, session: s };
}

export default async (req, context) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: {
    "Access-Control-Allow-Origin": allowedOrigin(req),
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "600"
  }});
  const action = context.params?.action || "";
  const db = store();
  try {
    if (action === "health" && req.method === "GET") return json({ ok:true, service:"WP1.4 Travel Evidence API", storageRegion:"ap-southeast-1", sessionMinutes:45 }, 200, req);

    if (action === "session" && req.method === "POST") {
      let body;
      try { body = await req.json(); } catch { return error("JSON request tidak sah.", 400, req); }
      const tripCount = Math.max(1, Math.min(MAX_TRIPS, Number.parseInt(body.tripCount, 10) || 1));
      const sid = randomUUID();
      const desktopToken = randomBytes(32).toString("base64url");
      const uploadToken = randomBytes(32).toString("base64url");
      const createdAt = Date.now();
      const expiresAt = createdAt + SESSION_TTL_MS;
      const session = {
        sid, createdAt, expiresAt, status:"active", tripCount,
        desktopTokenHash:hashToken(desktopToken), uploadTokenHash:hashToken(uploadToken),
        trips:Array.from({length:tripCount}, (_, index) => ({ index, origin:"", destination:"", distanceKm:null, caption:"", assetIds:[] })),
        assets:[]
      };
      await db.setJSON(sessionKey(sid), session, { metadata:{ expiresAt } });
      const origin = new URL(req.url).origin;
      return json({ ok:true, sid, desktopToken, expiresAt,
        desktopUrl:`${origin}/desktop.html#sid=${encodeURIComponent(sid)}&token=${encodeURIComponent(desktopToken)}`,
        uploadUrl:`${origin}/upload.html#sid=${encodeURIComponent(sid)}&token=${encodeURIComponent(uploadToken)}`
      }, 201, req);
    }

    if (action === "session" && req.method === "GET") {
      const url = new URL(req.url);
      const role = url.searchParams.get("role") === "upload" ? "upload" : "desktop";
      const auth = await getAuthorizedSession(req, db, role);
      if (auth.error) return error(auth.error, auth.status, req);
      return json({ ok:true, session:publicSession(auth.session, role) }, 200, req);
    }

    if (action === "upload" && req.method === "POST") {
      let form;
      try { form = await req.formData(); } catch { return error("Upload tidak dapat dibaca. Cuba semula.", 400, req); }
      const sid = cleanText(form.get("sid"), 80);
      const token = String(form.get("token") || "");
      const s = await db.get(sessionKey(sid), { type:"json" });
      if (!s) return error("Sesi tidak ditemui atau telah tamat.", 404, req);
      if (!safeEqualHex(hashToken(token), s.uploadTokenHash)) return error("Token upload tidak sah.", 403, req);
      if (Date.now() > s.expiresAt || s.status !== "active") { await deleteSessionData(db, sid, s); return error("Sesi telah tamat.", 410, req); }
      if (s.assets.length >= MAX_ASSETS) return error(`Had ${MAX_ASSETS} screenshot bagi satu sesi telah dicapai.`, 413, req);
      const file = form.get("file");
      if (!file || typeof file.arrayBuffer !== "function") return error("Fail imej tidak ditemui.", 400, req);
      if (!ALLOWED_TYPES.has(file.type)) return error("Format imej mesti JPG, PNG atau WebP.", 415, req);
      if (file.size <= 0 || file.size > MAX_IMAGE_BYTES) return error("Setiap screenshot mesti kurang daripada 3.8 MB selepas dimampatkan.", 413, req);
      const tripIndex = Number.parseInt(form.get("tripIndex"), 10);
      if (!Number.isInteger(tripIndex) || tripIndex < 0 || tripIndex >= s.tripCount) return error("Nombor perjalanan tidak sah.", 400, req);
      const assetId = randomUUID();
      const fileName = cleanText(file.name || `travel-${tripIndex+1}.jpg`, 120).replace(/[^\w.() -]/g, "_");
      const origin = cleanText(form.get("origin"), 240);
      const destination = cleanText(form.get("destination"), 240);
      const distanceKm = cleanDistance(form.get("distanceKm"));
      const ocrText = cleanText(form.get("ocrText"), 1800);
      await db.set(assetKey(sid, assetId), file, { metadata:{ expiresAt:s.expiresAt, tripIndex, contentType:file.type } });
      const trip = s.trips[tripIndex];
      if (origin) trip.origin = origin;
      if (destination) trip.destination = destination;
      if (distanceKm !== null) trip.distanceKm = distanceKm;
      trip.assetIds.push(assetId);
      s.assets.push({ assetId, tripIndex, fileName, contentType:file.type, size:file.size, createdAt:Date.now(), origin, destination, distanceKm, ocrText });
      await db.setJSON(sessionKey(sid), s, { metadata:{ expiresAt:s.expiresAt } });
      return json({ ok:true, assetId, tripIndex, assetCount:s.assets.length, trip:{ index:trip.index, origin:trip.origin, destination:trip.destination, distanceKm:trip.distanceKm } }, 201, req);
    }

    if (action === "asset" && req.method === "GET") {
      const auth = await getAuthorizedSession(req, db, "desktop");
      if (auth.error) return error(auth.error, auth.status, req);
      const url = new URL(req.url);
      const assetId = cleanText(url.searchParams.get("assetId"), 80);
      const meta = auth.session.assets.find(a => a.assetId === assetId);
      if (!meta) return error("Screenshot tidak ditemui dalam sesi ini.", 404, req);
      const data = await db.get(assetKey(auth.sid, assetId), { type:"arrayBuffer" });
      if (!data) return error("Fail screenshot telah tamat atau dipadam.", 404, req);
      return new Response(data, { status:200, headers:{
        "Content-Type":meta.contentType || "image/jpeg",
        "Content-Length":String(data.byteLength),
        "Cache-Control":"no-store, max-age=0",
        "Access-Control-Allow-Origin":allowedOrigin(req),
        "Content-Disposition":`inline; filename="${meta.fileName.replace(/"/g, "")}"`
      }});
    }

    if (action === "captions" && req.method === "POST") {
      let body;
      try { body = await req.json(); } catch { return error("JSON caption tidak sah.", 400, req); }
      const sid = cleanText(body.sid, 80);
      const token = String(body.token || "");
      const s = await db.get(sessionKey(sid), { type:"json" });
      if (!s) return error("Sesi tidak ditemui.", 404, req);
      if (!safeEqualHex(hashToken(token), s.desktopTokenHash)) return error("Token desktop tidak sah.", 403, req);
      if (Date.now() > s.expiresAt || s.status !== "active") return error("Sesi telah tamat.", 410, req);
      if (!Array.isArray(body.captions)) return error("Senarai caption tidak sah.", 400, req);
      for (const item of body.captions) {
        const index = Number.parseInt(item.tripIndex, 10);
        if (!Number.isInteger(index) || index < 0 || index >= s.tripCount) continue;
        s.trips[index].caption = cleanText(item.caption, 1200);
      }
      await db.setJSON(sessionKey(sid), s, { metadata:{ expiresAt:s.expiresAt } });
      return json({ ok:true, updated:s.trips.filter(t => !!t.caption).length }, 200, req);
    }

    if (action === "close" && req.method === "POST") {
      let body;
      try { body = await req.json(); } catch { return error("JSON tidak sah.", 400, req); }
      const sid = cleanText(body.sid, 80);
      const token = String(body.token || "");
      const s = await db.get(sessionKey(sid), { type:"json" });
      if (!s) return json({ ok:true, deleted:0 }, 200, req);
      if (!safeEqualHex(hashToken(token), s.desktopTokenHash)) return error("Token desktop tidak sah.", 403, req);
      await deleteSessionData(db, sid, s);
      return json({ ok:true, deleted:s.assets.length, message:"Sesi dan screenshot sementara dipadam." }, 200, req);
    }

    return error("API action atau HTTP method tidak disokong.", 404, req);
  } catch (err) {
    console.error("WP1.4 Travel API error:", err?.message || err);
    return error("Ralat pelayan sementara. Cuba semula sebentar lagi.", 500, req);
  }
};
export const config = { path: "/api/:action" };
