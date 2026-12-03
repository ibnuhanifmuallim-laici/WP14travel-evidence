import { readHash, api, setPill, escapeHtml } from "./common.js";
const { sid, token } = readHash();
const $ = id => document.getElementById(id);
let session=null, pdfBlob=null, pdfUrl=null;
function dataUrl(blob){return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(blob);});}
async function load() {
  if(!sid||!token) throw new Error("Sesi PDF tidak sah.");
  const result=await api(`/api/session?sid=${encodeURIComponent(sid)}&role=desktop`,{headers:{Authorization:`Bearer ${token}`}});
  session=result.session;
  $("compile-summary").innerHTML=`<div><strong>${session.assets.length}</strong><span>Screenshot</span></div><div><strong>${session.tripCount}</strong><span>Perjalanan</span></div><div><strong>${session.trips.filter(t=>t.caption).length}</strong><span>Caption lengkap</span></div>`;
  const missing=session.trips.filter(t=>t.assetCount>0&&!t.caption);
  if(!session.assets.length) throw new Error("Tiada screenshot dalam sesi ini.");
  if(missing.length) throw new Error(`Caption Butiran Tuntutan belum diterima untuk perjalanan: ${missing.map(t=>t.index+1).join(", ")}. Kembali ke HRMIS dan tekan Compile Lampiran sekali lagi.`);
  $("generate-pdf").disabled=false;
  setPill($("compile-status"),"Data sedia","success");
}
async function buildPdf(){
  if(!window.jspdf?.jsPDF) throw new Error("Pustaka PDF tidak dapat dimuatkan. Semak sambungan internet.");
  const {jsPDF}=window.jspdf;
  const doc=new jsPDF({orientation:"portrait",unit:"mm",format:"a4",compress:true});
  const pageW=210,pageH=297,margin=14,imgTop=35,maxW=pageW-margin*2,maxH=185;
  for(let i=0;i<session.assets.length;i++){
    const asset=session.assets[i];
    if(i>0) doc.addPage();
    if(i===0){doc.setFont("helvetica","bold");doc.setFontSize(15);doc.text("LAMPIRAN BUKTI PERJALANAN",pageW/2,17,{align:"center"});doc.setDrawColor(190,190,190);doc.line(margin,23,pageW-margin,23);}
    const trip=session.trips.find(t=>t.index===asset.tripIndex);
    const response=await fetch(`/api/asset?sid=${encodeURIComponent(sid)}&assetId=${encodeURIComponent(asset.assetId)}`,{cache:"no-store",headers:{Authorization:`Bearer ${token}`}});
    if(!response.ok) throw new Error(`Gagal mengambil screenshot ${i+1}.`);
    const blob=await response.blob();const src=await dataUrl(blob);
    const image=await createImageBitmap(blob);
    const ratio=Math.min(maxW/image.width,maxH/image.height);
    const w=image.width*ratio,h=image.height*ratio,x=(pageW-w)/2;
    doc.setFont("helvetica","bold");doc.setFontSize(10);doc.text(`BUKTI PERJALANAN ${asset.tripIndex+1}`,margin,30);
    doc.addImage(src,blob.type.includes("png")?"PNG":"JPEG",x,imgTop,w,h,undefined,"FAST");
    const caption=String(trip?.caption||"").trim();
    const figure=`Rajah ${i+1}: ${caption}`;
    doc.setFont("helvetica","normal");doc.setFontSize(10);
    const lines=doc.splitTextToSize(figure,maxW);
    const captionY=Math.min(pageH-48, imgTop+h+10);
    doc.text(lines,margin,captionY);
    doc.setFontSize(8);doc.setTextColor(110);doc.text(`Muka surat ${i+1}`,pageW/2,pageH-10,{align:"center"});doc.setTextColor(0);
    image.close?.();
  }
  pdfBlob=doc.output("blob"); if(pdfUrl)URL.revokeObjectURL(pdfUrl);pdfUrl=URL.createObjectURL(pdfBlob);
  $("pdf-preview").innerHTML="";const frame=document.createElement("iframe");frame.title="Preview PDF Lampiran";frame.src=pdfUrl;$("pdf-preview").append(frame);
  $("download-pdf").disabled=false;$("print-pdf").disabled=false;setPill($("compile-status"),"PDF siap","success");
}
$("generate-pdf").addEventListener("click",async()=>{const b=$("generate-pdf");b.disabled=true;setPill($("compile-status"),"Menjana PDF","pending");try{await buildPdf();}catch(e){$("compile-errors").textContent=e.message;setPill($("compile-status"),"Ralat","error");}finally{b.disabled=false;}});
$("download-pdf").addEventListener("click",()=>{if(!pdfBlob)return;const a=document.createElement("a");a.href=pdfUrl;a.download=`WP14_Lampiran_Perjalanan_${new Date().toISOString().slice(0,10)}.pdf`;a.click();});
$("print-pdf").addEventListener("click",()=>{if(!pdfUrl)return;const w=window.open(pdfUrl,"_blank");if(!w)alert("Benarkan pop-up untuk membuka PDF sebelum mencetak.");});
$("delete-session").addEventListener("click",async()=>{if(!confirm("Padam semua screenshot dan data sesi sementara? Tindakan ini tidak boleh dibatalkan."))return;try{await api("/api/close",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({sid,token})});$("delete-message").textContent="Sesi dan screenshot sementara telah dipadam.";$("delete-message").className="status-message success";setPill($("compile-status"),"Sesi dipadam","success");}catch(e){$("delete-message").textContent=e.message;$("delete-message").className="status-message error";}});
load().catch(err=>{setPill($("compile-status"),"Tidak sedia","error");$("compile-errors").textContent=err.message;});
