let mode = "text", uploadedReference = null, currentJob = null;
let scenes = JSON.parse(localStorage.getItem("kd-scenes") || "[]");
const $ = id => document.getElementById(id);
function msg(t){$("message").textContent=t}
const API_BASE = "https://kd-cartoon-ai-studio.onrender.com";

function api(path, options) {
  return fetch(`${API_BASE}/${path.replace(/^\.?\//, "")}`, options);
}
function tab(name){
 document.querySelectorAll(".tab").forEach(x=>x.classList.toggle("active",x.id===name));
 document.querySelectorAll(".nav").forEach(x=>x.classList.toggle("active",x.dataset.tab===name));
 if(name==="library") loadAssets(); if(name==="history") loadHistory(); if(name==="scenes") renderScenes();
}
document.querySelectorAll(".nav").forEach(b=>b.addEventListener("click",()=>tab(b.dataset.tab)));
document.querySelectorAll(".mode").forEach(b=>b.addEventListener("click",()=>{
 mode=b.dataset.mode;document.querySelectorAll(".mode").forEach(x=>x.classList.toggle("active",x===b));
 $("imagePicker").classList.toggle("hidden",mode!=="image");
}));
$("reference").addEventListener("change",async e=>{
 const f=e.target.files[0];if(!f)return;
 const fd=new FormData();fd.append("files",f);
 try{const r=await api("./api/upload",{method:"POST",body:fd});const a=await r.json();if(!r.ok)throw Error(a.error);uploadedReference=a[0].name;
 $("referencePreview").innerHTML=`<img src="${a[0].url}"><span>${f.name}</span>`;}
 catch(err){msg(err.message)}
});
$("generateBtn").addEventListener("click",async()=>{
 const prompt=$("prompt").value.trim();if(!prompt)return msg("Please write a prompt.");
 if(mode==="image"&&!uploadedReference)return msg("Please upload a reference image.");
 $("generateBtn").disabled=true;msg("Sending request…");$("jobStatus").textContent="";
 try{
  const r=await api("./api/generate",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({
   prompt,mode,imageName:uploadedReference,aspectRatio:$("ratio").value,resolution:$("resolution").value,durationFrames:$("frames").value
  })});
  const j=await r.json();if(!r.ok)throw Error(j.error||"Generation request failed.");
  currentJob=j;msg("Generation started. Waiting for the AI provider…");pollJob(j.id);
 }catch(e){msg(e.message)}finally{$("generateBtn").disabled=false}
});
async function pollJob(id){
 for(let i=0;i<90;i++){
  await new Promise(r=>setTimeout(r,5000));
  try{
   const r=await api(`./api/jobs/${id}`);const j=await r.json();if(!r.ok)throw Error(j.error);
   $("jobStatus").textContent=`Status: ${j.status}`;
   if(j.status==="succeeded"){
    const url=j.localOutput||j.output;
    if(url){$("resultVideo").src=url;$("resultVideo").classList.remove("hidden");$("emptyPreview").classList.add("hidden");$("resultActions").classList.remove("hidden");$("downloadLink").href=url;}
    msg("Video generated successfully.");currentJob=j;return;
   }
   if(j.status==="failed"||j.status==="canceled"){msg(j.error||"Generation did not complete.");return;}
  }catch(e){$("jobStatus").textContent=e.message;return}
 }
 msg("Still processing. Check Generation History in a little while.");
}
$("addSceneBtn").addEventListener("click",()=>{
 if(!currentJob)return;
 scenes.push({id:currentJob.id,prompt:currentJob.prompt,url:currentJob.localOutput||currentJob.output||$("resultVideo").src});
 saveScenes();tab("scenes");
});
function saveScenes(){localStorage.setItem("kd-scenes",JSON.stringify(scenes));renderScenes()}
function renderScenes(){
 const box=$("sceneList");box.innerHTML="";
 if(!scenes.length){box.innerHTML='<div class="empty compact">No clips added yet.</div>';return}
 scenes.forEach((s,i)=>{
  const el=document.createElement("div");el.className="sceneitem";
  el.innerHTML=`<div class="grow"><b>Scene ${i+1}</b><small>${escapeHtml(s.prompt)}</small></div><button class="ghost" data-up="${i}">↑</button><button class="ghost" data-down="${i}">↓</button><button class="ghost" data-remove="${i}">✕</button>`;
  box.appendChild(el);
 });
 box.querySelectorAll("[data-up]").forEach(b=>b.onclick=()=>{let i=+b.dataset.up;if(i>0){[scenes[i-1],scenes[i]]=[scenes[i],scenes[i-1]];saveScenes()}});
 box.querySelectorAll("[data-down]").forEach(b=>b.onclick=()=>{let i=+b.dataset.down;if(i<scenes.length-1){[scenes[i+1],scenes[i]]=[scenes[i],scenes[i+1]];saveScenes()}});
 box.querySelectorAll("[data-remove]").forEach(b=>b.onclick=()=>{scenes.splice(+b.dataset.remove,1);saveScenes()});
}
$("clearScenes").onclick=()=>{scenes=[];saveScenes()};
$("libraryFiles").addEventListener("change",async e=>{
 const fd=new FormData();[...e.target.files].forEach(f=>fd.append("files",f));
 try{const r=await api("./api/upload",{method:"POST",body:fd});const j=await r.json();if(!r.ok)throw Error(j.error);loadAssets()}
 catch(err){alert(err.message)}
});
async function loadAssets(){
 try{const r=await api("./api/assets");const a=await r.json();const box=$("assetGrid");box.innerHTML="";
 a.forEach(x=>{const d=document.createElement("div");d.className="asset";const ext=x.name.split(".").pop().toLowerCase();const isImg=["png","jpg","jpeg","webp","gif"].includes(ext);
 d.innerHTML=`${isImg?`<img src="${x.url}">`:`<div class="previewmini">MEDIA FILE</div>`}<small>${escapeHtml(x.name)}</small>`;box.appendChild(d);});}
 catch(e){$("assetGrid").textContent="Media library needs the backend server."}
}
async function loadHistory(){
 try{const r=await api("./api/jobs");const rows=await r.json();const box=$("historyList");box.innerHTML="";
 if(!rows.length){box.innerHTML='<div class="empty compact">No generation jobs yet.</div>';return}
 rows.forEach(j=>{const d=document.createElement("div");d.className="historyitem";d.innerHTML=`<div class="grow"><b>${escapeHtml((j.mode||"").toUpperCase())} · ${escapeHtml(j.status)}</b><small>${escapeHtml(j.prompt)}</small></div>${j.localOutput?`<a class="secondary small" href="${j.localOutput}" download>Download</a>`:""}`;box.appendChild(d)});}
 catch(e){$("historyList").textContent="Generation history needs the backend server."}
}
function escapeHtml(s){return String(s||"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
async function status(){
 try{const r=await api("./api/status");const s=await r.json();
 $("engineStatus").textContent=s.configured?(s.paidGenerationEnabled?"AI engine connected":"Engine connected · locked"):"AI engine not connected";
 }catch{$("engineStatus").textContent="Backend not connected"}
}
$("refreshBtn").onclick=()=>{status();loadHistory()};
status();renderScenes();
