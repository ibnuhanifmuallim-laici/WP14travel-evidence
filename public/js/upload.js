import { readHash, api, setPill, escapeHtml } from "./common.js";
const { sid, token } = readHash();
const $ = id => document.getElementById(id);
const input = $("file-input"), queue = $("queue"), tripSelect = $("trip-select"), uploadAll = $("upload-all");
let session = null, worker = null, items = [], ocrQueue = Promise.resolve();
function msg(text, type="") { $("upload-message").textContent=text; $("upload-message").className=`status-message ${type}`; }
async function getSession() {
  if (!sid || !token) throw new Error("QR atau token sesi tidak sah.");
  const result = await api(`/api/session?sid=${encodeURIComponent(sid)}&role=upload`,{headers:{Authorization:`Bearer ${token}`}});
  session = result.session;
  tripSelect.innerHTML = session.trips.map(t=>`<option value="${t.index}">Perjalanan ${t.index+1}</option>`).join("");
  tripSelect.disabled=false; input.disabled=false; setPill($("phone-status"),"Sesi aktif","success");
}
async function getWorker() {
  if (worker) return worker;
  if (!window.Tesseract) throw new Error("OCR tidak dapat dimuat. Semak sambungan internet atau isi lokasi dan jarak secara manual.");
  worker = await Tesseract.createWorker("eng", 1, {
    logger: m => { if (m.status === "recognizing text") msg(`OCR sedang membaca screenshot… ${Math.round((m.progress||0)*100)}%`); },
    workerPath:"https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/worker.min.js",
    corePath:"https://cdn.jsdelivr.net/npm/tesseract.js-core@5/tesseract-core.wasm.js",
    langPath:"https://tessdata.projectnaptha.com/4.0.0"
  });
  return worker;
}
async function compressImage(file) {
  const image = await createImageBitmap(file);
  const maxSide = 1800;
  const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width*scale));
  canvas.height = Math.max(1, Math.round(image.height*scale));
  const ctx = canvas.getContext("2d", {alpha:false});
  ctx.fillStyle="#fff"; ctx.fillRect(0,0,canvas.width,canvas.height); ctx.drawImage(image,0,0,canvas.width,canvas.height);
  image.close?.();
  let quality = 0.86;
  let blob = await new Promise(resolve=>canvas.toBlob(resolve,"image/jpeg",quality));
  while (blob && blob.size > 3.7*1024*1024 && quality > 0.55) {
    quality -= 0.08;
    blob = await new Promise(resolve=>canvas.toBlob(resolve,"image/jpeg",quality));
  }
  if (!blob || blob.size > 3.8*1024*1024) throw new Error("Screenshot terlalu besar. Crop atau kecilkan imej sebelum cuba lagi.");
  return blob;
}
function extractDistance(text) {
  const match = String(text).match(/\b(\d{1,4}(?:[.,]\d{1,2})?)\s*(?:km|kilomet(?:er|re)s?)\b/i);
  return match ? match[1].replace(",", ".") : "";
}
function extractRouteCandidates(text) {
  const raw = String(text || "");
  const fromTo = raw.match(/(?:from|dari)\s+([^\n,]{2,90})\s+(?:to|ke)\s+([^\n]{2,90})/i);
  if (fromTo) return {origin:fromTo[1].trim(), destination:fromTo[2].trim()};
  const noise = /google maps|directions|route options|best route|fastest route|traffic|search|add stop|km|\bmin\b|\bhour\b|\bjam\b|arrive|depart|start|end|nearby|report a problem|layers|satellite/i;
  const lines = raw.split(/\r?\n/).map(x=>x.replace(/[•·]/g," ").replace(/\s+/g," ").trim())
    .filter(x=>x.length>=3 && x.length<=90 && /[a-zA-Z]/.test(x) && !noise.test(x));
  const unique = [...new Set(lines)];
  return {origin:unique[0] || "", destination:unique[1] || ""};
}
function addCard(file) {
  const item = { id:crypto.randomUUID(), file, blob:null, ocrText:"", distance:"", origin:"", destination:"", tripIndex:Number(tripSelect.value), uploaded:false };
  items.push(item);
  const card = document.createElement("article"); card.className="upload-item"; card.dataset.id=item.id;
  const img = document.createElement("img"); img.alt="Preview screenshot";
  const reader = new FileReader(); reader.onload=()=>img.src=reader.result; reader.readAsDataURL(file);
  const fields = document.createElement("div"); fields.className="upload-fields";
  fields.innerHTML = `<div class="wide"><label>Untuk perjalanan</label><select data-field="trip">${session.trips.map(t=>`<option value="${t.index}" ${t.index===item.tripIndex?"selected":""}>Perjalanan ${t.index+1}</option>`).join("")}</select></div><div><label>Lokasi asal</label><input data-field="origin" placeholder="Contoh: RUMAH"></div><div><label>Destinasi</label><input data-field="destination" placeholder="Contoh: SMK ..."></div><div class="wide"><label>Jarak (KM)</label><input data-field="distance" inputmode="decimal" placeholder="OCR akan cuba membaca jarak"></div><div class="ocr-line" data-field="ocrstatus">Menunggu OCR…</div><div class="wide"><button class="btn small secondary" data-action="reread" type="button">Baca semula OCR</button> <button class="btn small danger" data-action="remove" type="button">Buang</button></div>`;
  card.append(img,fields); queue.append(card);
  fields.querySelector('[data-field="trip"]').addEventListener("change",e=>item.tripIndex=Number(e.target.value));
  for (const field of ["origin","destination","distance"]) fields.querySelector(`[data-field="${field}"]`).addEventListener("input",e=>item[field]=e.target.value);
  fields.querySelector('[data-action="remove"]').addEventListener("click",()=>{items=items.filter(x=>x.id!==item.id);card.remove();updateUploadButton();});
  fields.querySelector('[data-action="reread"]').addEventListener("click",()=>scheduleOcr(item,card));
  scheduleOcr(item,card); updateUploadButton();
}
function scheduleOcr(item,card) {
  ocrQueue = ocrQueue.then(() => runOcr(item,card)).catch(err => { msg(err.message,"error"); });
  return ocrQueue;
}
async function runOcr(item,card) {
  const status=card.querySelector('[data-field="ocrstatus"]');
  status.textContent="Memampatkan imej dan membaca OCR…";
  try {
    item.blob=await compressImage(item.file);
    const w=await getWorker();
    const result=await w.recognize(item.blob);
    item.ocrText=result.data.text || "";
    const d=extractDistance(item.ocrText);
    const route=extractRouteCandidates(item.ocrText);
    if (d && !item.distance) { item.distance=d; card.querySelector('[data-field="distance"]').value=d; }
    if (route.origin && !item.origin) { item.origin=route.origin; card.querySelector('[data-field="origin"]').value=route.origin; }
    if (route.destination && !item.destination) { item.destination=route.destination; card.querySelector('[data-field="destination"]').value=route.destination; }
    status.textContent=d ? `OCR mencadangkan ${d} km. Lokasi turut dicadangkan jika dikesan. Sila sahkan semua medan.` : "OCR selesai; semak cadangan lokasi dan isi jarak secara manual jika tiada.";
    status.className="ocr-line";
  } catch(err) { status.textContent=err.message; status.className="ocr-line status-message error"; }
  updateUploadButton();
}
function updateUploadButton(){uploadAll.disabled=!items.some(x=>!x.uploaded)||!items.length;}
input.addEventListener("change",()=>{for(const file of [...input.files]) addCard(file);input.value="";});
uploadAll.addEventListener("click",async()=>{
  uploadAll.disabled=true; let ok=0;
  for(const item of items.filter(x=>!x.uploaded)){
    const card=queue.querySelector(`[data-id="${item.id}"]`);
    try {
      if(!item.blob) item.blob=await compressImage(item.file);
      const form=new FormData(); form.append("sid",sid);form.append("token",token);form.append("tripIndex",String(item.tripIndex));form.append("origin",item.origin);form.append("destination",item.destination);form.append("distanceKm",item.distance);form.append("ocrText",item.ocrText);form.append("file",item.blob, item.file.name.replace(/\.[^.]+$/,"")+".jpg");
      const result=await api("/api/upload",{method:"POST",body:form}); item.uploaded=true;ok++;
      card.querySelector('[data-field="ocrstatus"]').textContent=`Berjaya dihantar · ID ${result.assetId.slice(0,8)}`;
      card.querySelector('[data-field="ocrstatus"]').className="ocr-line status-message success";
    }catch(err){card.querySelector('[data-field="ocrstatus"]').textContent=err.message;card.querySelector('[data-field="ocrstatus"]').className="ocr-line status-message error";}
  }
  msg(`${ok} screenshot berjaya dihantar. Kembali ke komputer dan tekan Semak Upload dalam WP1.4 Studio.`,ok?"success":"error");
  updateUploadButton();
});
getSession().catch(err=>{setPill($("phone-status"),"Sesi tidak sah","error");msg(err.message,"error");});
window.addEventListener("pagehide",()=>{worker?.terminate?.();});
