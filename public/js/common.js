export function readHash() {
  const raw = location.hash.replace(/^#/, "");
  const params = new URLSearchParams(raw);
  return { sid: params.get("sid") || "", token: params.get("token") || "", uploadToken: params.get("uploadToken") || "" };
}
export async function api(path, options = {}) {
  const response = await fetch(path, { cache:"no-store", ...options });
  const type = response.headers.get("content-type") || "";
  const data = type.includes("application/json") ? await response.json() : await response.text();
  if (!response.ok) throw new Error(data?.error || data || `HTTP ${response.status}`);
  return data;
}
export function setPill(el, text, state="pending") { el.textContent = text; el.className = `pill ${state}`; }
export function escapeHtml(value) { return String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
