import { readHash, api, setPill, escapeHtml } from "./common.js";
const { sid, token, uploadToken } = readHash();
const $ = id => document.getElementById(id);
const statusEl = $("session-status");
let timer = null;
let uploadUrl = "";
async function refresh() {
  if (!sid || !token) { setPill(statusEl,"Sesi tidak sah","error"); $("trip-list").innerHTML="<p class='muted'>Buka tab Lampiran dalam WP1.4 Studio dan sediakan sesi baharu.</p>"; return; }
  try {
    const result = await api(`/api/session?sid=${encodeURIComponent(sid)}&role=desktop`,{headers:{Authorization:`Bearer ${token}`}});
    const s = result.session;
    setPill(statusEl,"Menunggu / aktif","success");
    $("sid-label").textContent = sid;
    $("asset-count").textContent = s.assets.length;
    $("trip-count").textContent = s.tripCount;
    const mins = Math.max(0, Math.ceil((s.expiresAt-Date.now())/60000));
    $("expiry-count").textContent = `${mins} min`;
    const groups = s.trips.map(t => {
      const assets = s.assets.filter(a => a.tripIndex === t.index);
      return `<article class="trip-card"><h3>Perjalanan ${t.index+1}</h3><div class="trip-meta"><span>${escapeHtml(t.origin || "Lokasi asal belum diisi")}</span><span>${escapeHtml(t.destination || "Destinasi belum diisi")}</span><span>${t.distanceKm ? `${t.distanceKm} km` : "Jarak belum dibaca"}</span><span>${assets.length} screenshot</span></div></article>`;
    }).join("");
    $("trip-list").innerHTML = groups || "<p class='muted'>Belum ada perjalanan.</p>";
    if (mins <= 0) { setPill(statusEl,"Sesi tamat","error"); clearInterval(timer); }
  } catch (err) { setPill(statusEl,"Sesi tamat / ralat","error"); $("trip-list").innerHTML=`<p class='status-message error'>${escapeHtml(err.message)}</p>`; clearInterval(timer); }
}
if (sid && token && uploadToken) {
  uploadUrl = `${location.origin}/upload.html#sid=${encodeURIComponent(sid)}&token=${encodeURIComponent(uploadToken)}`;
  if (window.QRCode) new QRCode($("qrcode"), { text:uploadUrl, width:220, height:220, correctLevel:QRCode.CorrectLevel.M });
  else { $("qr-fallback").hidden=false; $("qr-fallback").textContent=uploadUrl; }
} else if (sid && token) {
  setPill(statusEl,"Token telefon tiada","error");
  $("qr-fallback").hidden=false;
  $("qr-fallback").textContent="Token upload telefon tiada. Kembali ke WP1.4 Studio dan sediakan sesi QR baharu selepas mengemas kini extension.";
}
$("refresh").addEventListener("click", refresh);
refresh(); timer = setInterval(()=>{ if (!document.hidden) refresh(); }, 8000);
