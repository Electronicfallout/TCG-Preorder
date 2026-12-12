// TCG Vorbestellungen: Oberfläche und Logik.
// Daten liegen ausschließlich in der Dropbox (App-Ordner) oder beim Ausprobieren im Browser.
import { LS, LocalProvider, DropboxProvider, DiskProvider, desktopInfo, desk, startDropboxLogin, finishDropboxLogin, makeInvite, parseInvite, redirectUri } from './storage.js';
import { SyncDoc, DATA_PATH, emptyData, now, stable, clone, merge } from './store.js';
import { APP_VERSION } from './version.js';
import { renderVerkauf } from './verkauf.js';
import { renderKosten } from './kosten.js';
import { renderCardmarket } from './cardmarket.js';
import { norm, lev, similar, telKey } from './namen.js';
import { renderEtKunden } from './etkunden.js';
import { renderAbholungen, loadPickups, updateBadge as abBadge } from './abholung.js';
import { webshopPanel, bindWebshop, webshopDaily, ribbonForNew } from './webshop.js';

const STATUSES = ["Offen","Zugeteilt","Auftrag angelegt","Abgeholt","Warteliste","Storniert"];
const LOCKED = new Set(["Auftrag angelegt","Abgeholt"]);
// „Auftrag in etron“ ist ab vb-v249 ein eigener Haken (o.etron), damit eine Vorbestellung z. B. „Warteliste“ sein kann und trotzdem einen Auftrag hat (Tommy, 30.11.).
// Alter Status „Auftrag angelegt“ zählt weiter als Auftrag.
const isEt = o => !!o && (o.status==="Auftrag angelegt" || !!o.etron);         // Zuteilung steht fest
const COUNTS = s => s !== "Storniert" && s !== "Warteliste";       // zählt zur Vorbestellung
const S = { products:{}, customers:{}, orders:{}, loaded:{p:false,c:false,o:false}, db:null, canWrite:true, downloads:null, err:null, sugg:{} };
try{ S.min1 = localStorage.getItem("vb.min1")==="1"; S.one1 = localStorage.getItem("vb.one1")==="1"; }catch(e){}
const $ = s => document.querySelector(s);
const app = $("#app");
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
// Preis (Tommy, 27.11.): „49,90“ oder „49.90“ → 49.9; Anzeige „49,90 €“
const priceOf = v => { const t=String(v??"").trim().replace(/[€\s]/g,""); if(!t) return null; const x=+(t.includes(",")?t.replace(/\./g,"").replace(",","."):t); return isNaN(x)||x<0?null:Math.round(x*100)/100; };
const fmtPrice = x => x==null||x==="" ? "" : Number(x).toLocaleString("de-AT",{minimumFractionDigits:2,maximumFractionDigits:2})+" €";
const num = v => (v === "" || v == null || isNaN(+v)) ? null : +v;
const today = () => { const d=new Date(); return new Date(d-d.getTimezoneOffset()*60000).toISOString().slice(0,10); };
const fmtDate = d => d ? d.split("-").reverse().join(".") : "";
const pill = s => `<span class="pill s-${esc((s||"").split(" ")[0])}">${esc(s)}</span>`;
function toast(t,ms=2600){const el=$("#toast");el.textContent=t;el.hidden=false;clearTimeout(toast.t);toast.t=setTimeout(()=>el.hidden=true,ms)}
const store = (k,v) => { try { if (v===undefined) return localStorage.getItem(k); localStorage.setItem(k,v);} catch(e){ return null; } };

// ---------- Kürzel
// Kürzel gilt nur für dieses App-Fenster (geteilte Flex-PCs): sessionStorage + Rücksetzen nach 30 Min. ohne Eingabe
const STAFF_IDLE = 30*60*1000;
const sess = (k,v) => { try { if (v===undefined) return sessionStorage.getItem(k); if (v===null) sessionStorage.removeItem(k); else sessionStorage.setItem(k,v); } catch(e){ return null; } };
try { localStorage.removeItem("staff"); } catch(e){}
let lastAct = Number(sess("vb.act")) || 0;
// vb-v302 (Tommy, 08.12.): Mitarbeiter mit PIN bleiben auf diesem PC angemeldet (kein Abmelden nach 30 Min., auch nach Fenster schließen), bis jemand abmeldet oder wechselt
const KEEP = "vb.keep"; const keepK = () => store(KEEP) || "";
const staffEl = $("#staff"); staffEl.value = (Date.now()-lastAct < STAFF_IDLE && sess("vb.staff")) || keepK() || "";
const touch = () => { lastAct = Date.now(); sess("vb.act", String(lastAct)); };
["pointerdown","keydown"].forEach(ev => document.addEventListener(ev, touch, { passive: true })); touch();
setInterval(() => { if (staffEl.value && !staffRec()?.pin && Date.now()-lastAct > STAFF_IDLE) { staffEl.value = ""; sess("vb.staff", null); markStaff(); toast("Kürzel nach 30 Minuten ohne Eingabe zurückgesetzt."); } }, 60000);
function markStaff(){ const v=staffEl.value.toUpperCase().trim(); const known=Object.values(S.staff||{}); const rec=known.find(m=>m.kuerzel===v);
  const btn=$("#staffbtn"), lab=$("#staffl"); if(btn){ btn.hidden=!known.length; lab.hidden=known.length>0;
    btn.textContent = rec ? `${rec.name} (${rec.kuerzel})` : "Wer bist du?"; btn.classList.toggle("need", !rec); btn.title = rec ? "Klicken, um zu wechseln" : "Bitte deinen Namen auswählen"; }
  gateStaff(); betaNav();
  staffEl.classList.toggle("need", !v || (known.length>0 && !rec)); staffEl.title = rec ? `Angemeldet als ${rec.name}` : (v && known.length ? "Kürzel nicht angelegt" : ""); }
staffEl.addEventListener("change", () => { const k=staffEl.value.toUpperCase().trim(); if(staffRec(k)?.pin && k!==keepK()){ staffEl.value=""; sess("vb.staff", null); markStaff(); return askPin(k); } staffEl.value = k; sess("vb.staff", k); markStaff(); });
staffEl.addEventListener("input", markStaff); $("#staffbtn").onclick=()=>pickStaff(); markStaff();
const staff = () => staffEl.value.toUpperCase().trim();
function setStaff(k, keep){ staffEl.value=k||""; sess("vb.staff", k||null); try{ if(keep&&k) localStorage.setItem(KEEP,k); else localStorage.removeItem(KEEP); }catch(e){} touch(); markStaff(); }
// PIN als Prüfsumme (SHA-256), nie im Klartext gespeichert
async function pinHash(id, pin){ const b=await crypto.subtle.digest("SHA-256", new TextEncoder().encode("vb-pin|"+id+"|"+pin)); return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,"0")).join(""); }
function askPin(k, done){
  const m=staffRec(k); if(!m) return; document.getElementById("askpin")?.remove();
  const box=document.createElement("div"); box.className="modal"; box.id="askpin"; box.style.zIndex="60"; document.body.appendChild(box);
  box.innerHTML=`<form class="panel modal-card" role="dialog" aria-modal="true" aria-labelledby="aph" style="max-width:360px">
    <h2 id="aph">PIN für ${esc(m.name||m.kuerzel)}</h2><p class="muted">Danach bleibst du auf diesem PC angemeldet, bis du dich abmeldest oder jemand anderer seinen Namen anklickt.</p>
    <input id="ap-in" type="password" inputmode="numeric" autocomplete="off" maxlength="12" style="width:100%;font-size:20px;letter-spacing:4px" placeholder="PIN">
    <p class="bad" id="ap-err" hidden>PIN falsch.</p>
    <div class="row spread"><span></span><span class="row"><button type="button" id="ap-x">Abbrechen</button><button class="pri">Anmelden</button></span></div></form>`;
  const close=()=>box.remove(); box.querySelector("#ap-x").onclick=close; box.onclick=e=>{ if(e.target===box) close(); };
  box.querySelector("form").onsubmit=async e=>{ e.preventDefault(); const v=$("#ap-in").value.trim();
    if(!v || await pinHash(m.id,v)!==m.pin){ $("#ap-err").hidden=false; $("#ap-in").select(); return; }
    close(); document.getElementById("pickstaff")?.remove(); setStaff(m.kuerzel,true); if(done) done(); toast(`Hallo ${m.name||m.kuerzel}! Du bleibst auf diesem PC angemeldet.`); };
  setTimeout(()=>$("#ap-in")?.focus(),0);
}
// Namensauswahl: auf geteilten PCs klickt jeder vor dem Anlegen seinen Namen an
// Ohne Anmeldung nichts sehen und nichts bearbeiten (Tommy, 27.11.): Namensauswahl mittig, nicht wegklickbar.
const staffGate = () => Object.keys(S.staff||{}).length>0 && !staffRec();
function gateStaff(){ setTimeout(()=>{ if(staffGate()) pickStaff(true); else document.getElementById("pickstaff")?.classList.contains("gate") && document.getElementById("pickstaff").remove(); }, 0); }
function pickStaff(force){
  if(document.getElementById("pickstaff")) return;
  const list=Object.values(S.staff||{}).sort((a,b)=>(a.name||"").localeCompare(b.name||"","de"));
  const box=document.createElement("div"); box.className="modal"+(force?" gate":""); box.id="pickstaff"; document.body.appendChild(box);
  box.innerHTML=`<div class="panel modal-card" role="dialog" aria-modal="true" aria-labelledby="psh" style="max-width:520px">
    <h2 id="psh">Wer bist du?</h2><p class="muted">${force?"Bitte zuerst anmelden: deinen Namen anklicken. ":"Bitte deinen Namen anklicken. "}Er gilt für dieses Fenster und wird nach 30 Minuten ohne Eingabe gelöscht.</p>
    <div class="pickgrid">${list.map(m=>`<button type="button" class="pick ${m.kuerzel===staff()?"on":""}" data-k="${esc(m.kuerzel)}"><b>${esc(m.name||m.kuerzel)}${m.pin?" 🔒":""}</b><span>${esc(m.kuerzel)}</span></button>`).join("")}</div>
    ${force?"":`<div class="row spread"><a class="back" href="#einstellungen" id="ps-set">Mitarbeiter verwalten</a><span class="row">${staff()?`<button type="button" id="ps-out">Abmelden</button>`:""}<button type="button" id="ps-x">Abbrechen</button></span></div>`}</div>`;
  const close=()=>box.remove();
  box.querySelectorAll("[data-k]").forEach(b=>b.onclick=()=>{ if(staffRec(b.dataset.k)?.pin && b.dataset.k!==staff()) return askPin(b.dataset.k); if(staffRec(b.dataset.k)?.pin){ close(); return; } setStaff(b.dataset.k); close(); toast(`Hallo ${staffRec()?.name||b.dataset.k}! Jetzt kannst du weitermachen.`); });
  if(!force){ box.querySelector("#ps-x").onclick=close; box.querySelector("#ps-set").onclick=close;
    const o=box.querySelector("#ps-out"); if(o) o.onclick=()=>{ setStaff(""); close(); };
    box.onclick=e=>{ if(e.target===box) close(); }; }
  box.querySelector(".pick")?.focus();
}
function staffRec(k){ return Object.values(S.staff||{}).find(m=>m.kuerzel===(k??staff())); }
const staffName = () => staffRec()?.name || staff();
function needStaff(){
  if(Object.keys(S.staff||{}).length && !staffRec()){ pickStaff(); return true; }
  if(!staff()){ markStaff(); staffEl.focus(); toast("Bitte zuerst oben rechts dein Kürzel eintragen."); return true; }
  if(Object.keys(S.staff||{}).length && !staffRec()){ pickStaff(); return true; }
  return false; }

// ---------- Spiele
const BASE_GAMES = ["One Piece","Pokémon","Riftbound","Magic","Yu-Gi-Oh!"];
const NO_GAME = "Ohne Spiel";
const gameId = n => "g-" + n.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
// Spielsysteme: feste Grundliste + selbst angelegte (Sammlung games); „Ohne Spiel“ ist immer wählbar
function games(){ const g=Object.values(S.games||{}); const hidden=new Set(g.filter(x=>x.hidden).map(x=>x.name));
  return [...new Set([...BASE_GAMES.filter(x=>!hidden.has(x)), ...g.filter(x=>!x.hidden).sort((a,b)=>(a.createdAt||0)-(b.createdAt||0)).map(x=>x.name)])]; }
const gameOptions = cur => { const l=games(); if(cur && cur!==NO_GAME && !l.includes(cur)) l.push(cur); return [...l, NO_GAME].map(g=>`<option value="${esc(g)}" ${g===cur?"selected":""}>${esc(g)}</option>`).join(""); };
const gameOf = p => p?.game || "One Piece";
S.game = store("game") || "Alle";
const inGame = p => S.game==="Alle" || gameOf(p)===S.game;
function setGame(g){ S.game=g; store("game",g); drawGames(); render(); }
function drawGames(){ const g=$("#games"); const used=new Set(Object.values(S.products||{}).map(gameOf));
  const list=["Alle",...games(),...(used.has(NO_GAME)?[NO_GAME]:[])];
  if(S.loaded?.p && !list.includes(S.game)) { S.game="Alle"; }
  g.innerHTML=list.map(x=>`<button type="button" class="${x===S.game?"on":""}" data-g="${esc(x)}">${esc(x)}</button>`).join("");
  g.querySelectorAll("button").forEach(b=>b.onclick=()=>{ S.game=b.dataset.g; store("game",S.game); drawGames(); render(); }); }
drawGames();

// ---------- name matching (Dubletten)
const notDupe = (a,b) => (a.notDupes||[]).includes(b.id) || (b.notDupes||[]).includes(a.id);
const sameEtron = (a,b) => a.etronId && b.etronId && String(a.etronId).trim()===String(b.etronId).trim();
// Dubletten: ähnlicher Name, gleiche etron-Nr., gleiche Telefonnummer oder gleiche E-Mail (automatisch geprüft)
const CKEYS = new WeakMap();
const ckeys = c => { let k=CKEYS.get(c); if(!k){ const cf=contactFields(c); k={tel:telKey(cf.tel), mail:String(cf.mail||"").trim().toLowerCase()}; CKEYS.set(c,k); } return k; };
const sameTel = (a,b) => { const x=ckeys(a).tel; return !!x && x===ckeys(b).tel; };
const sameMail = (a,b) => { const x=ckeys(a).mail; return !!x && x===ckeys(b).mail; };
const dupeWhy = (a,b) => [similar(a.name,b.name)&&"ähnlicher Name", sameEtron(a,b)&&"gleiche etron-Nr.", sameTel(a,b)&&"gleiche Telefonnummer", sameMail(a,b)&&"gleiche E-Mail"].filter(Boolean);
const dupesOf = c => Object.values(S.customers).filter(x => x.id!==c.id && !notDupe(c,x) && (similar(x.name,c.name) || sameEtron(x,c) || sameTel(x,c) || sameMail(x,c)));
// Namenssuche: jedes eingegebene Wort (auch Teile) muss im Namen vorkommen, Reihenfolge egal
const nameMatch = (q, c) => { const w=norm(q).split(" ").filter(Boolean); if(!w.length) return true; const n=norm(c?.name||""); return w.every(x=>n.includes(x)); };
// Anzeige-Sortierung der Vorbesteller (ändert nichts an der Zuteilungs-Reihenfolge)
const SORTS = [["","Reihenfolge wie eingetragen"],["first","A–Z nach Vorname"],["last","A–Z nach Nachname"]];
const sortSel = () => `<select id="osort" aria-label="Sortierung">${SORTS.map(([v,t])=>`<option value="${v}" ${v===(S.osort||"")?"selected":""}>${t}</option>`).join("")}</select>`;
function bindSort(){ const el=$("#osort"); if(el) el.onchange=e=>{ S.osort=e.target.value; render(); }; }
function sortView(list, cidOf){ if(!S.osort) return list; const key=x=>{ const np=nameParts(S.customers[cidOf(x)]||{}); return S.osort==="last" ? (np.last+" "+np.first) : (np.first+" "+np.last); };
  return [...list].sort((a,b)=>key(a).localeCompare(key(b),"de",{sensitivity:"base"})); }
const oqInput = () => `<input id="oq" type="search" class="search" placeholder="Kunde suchen (Vor-/Nachname)" value="${esc(S.oq||"")}" style="width:220px">`;
function bindOq(){ const el=$("#oq"); if(el) el.oninput=e=>{S.oq=e.target.value;render();}; }
const custByName = n => Object.values(S.customers).find(c => norm(c.name)===norm(n));
// Vor-/Nachname: gespeichert in firstName/lastName; ältere Kunden haben nur name (dann: erstes Wort = Vorname, ungeprüft)
const nameChecked = c => !!(c && c.firstName);
const nameParts = c => { if (nameChecked(c)) return { first: c.firstName, last: c.lastName || "" }; const t=(c?.name||"").trim().split(/\s+/); return { first: t[0]||"", last: t.slice(1).join(" ") }; };
// Vor dem Namen: Haken zum Bestätigen eines ungeprüften Vor-/Nachnamens (verschwindet danach), Hinweis bei fehlender Telefonnummer
function custFlags(c){ if(!c||!c.id) return ""; const np=nameParts(c); let h="";
  if(!nameChecked(c)) h+=`<input type="checkbox" class="ncheck" data-ncheck="${c.id}" title="Ungeprüft: Vorname „${esc(np.first)}“, Nachname „${esc(np.last)}“. Abhaken, wenn das stimmt (sonst Name anklicken und korrigieren).">`;
  if(!contactFields(c).tel) h+=`<span class="pill nonr" title="Keine Telefonnummer hinterlegt">keine Nr.</span>`;
  return h; }
document.addEventListener("change", e=>{ const t=e.target; if(!t.matches||!t.matches("[data-ncheck]")||!t.checked) return; const c=S.customers[t.dataset.ncheck]; if(!c) return;
  const np=nameParts(c); write("customers",c.id,{firstName:np.first,lastName:np.last,name:(np.first+" "+np.last).trim()}).then(ok=>ok&&toast(`Name bestätigt: ${np.first} ${np.last}`)); });
const custByParts = (fn, ln) => { const a=norm(fn+" "+ln), b=norm(ln+" "+fn); return Object.values(S.customers).find(c => { const n=norm(c.name); return n===a || n===b; }); };

// ---------- derived numbers
function ordersOf(pid){ return Object.values(S.orders).filter(o=>o.productId===pid); }
// „Egal welches“-Bestellungen einer Serie: productId ist leer, choices nennt die möglichen Produkte
function flexOf(pid){ return Object.values(S.orders).filter(o=>!o.productId && (o.choices||[]).includes(pid)); }
const seriesOf = p => (p?.series||"").trim();
const siblings = p => seriesOf(p) ? Object.values(S.products).filter(x=>!x.archived && seriesOf(x)===seriesOf(p)).sort((a,b)=>a.name.localeCompare(b.name)) : (p?[p]:[]);
const orderLabel = o => o.productId ? (S.products[o.productId]?.name||"?") : (o.choices||[]).map(id=>S.products[id]?.name||"?").join(" oder ");
function stats(p){
  const os = ordersOf(p.id);
  const pre = os.filter(o=>COUNTS(o.status)).reduce((s,o)=>s+(o.qty||0),0);
  const alloc = os.filter(o=>o.status!=="Storniert").reduce((s,o)=>s+(o.alloc||0),0);
  const open = os.filter(o=>o.status==="Offen" && (o.qty||0)>0).length;
  const wait = os.filter(o=>o.status==="Warteliste").length;
  const rec = num(p.received);
  const flex = flexOf(p.id).filter(o=>COUNTS(o.status)).reduce((s,o)=>s+(o.qty||0),0);
  return { flex, pre, alloc, open, wait, rec, free: rec==null?null:rec-alloc, n: os.filter(o=>COUNTS(o.status)).length, over: rec!=null && alloc>rec };
}
// Release als sortierbarer Schlüssel (JJJJ-MM-TT). Versteht: 2027-05-15, 15.05.2027, 15.5.27, 05/2027, 5.2027, 2027-05, Mai 2027, Q2 2027, H1 2027, 2027. Unbekannt/leer ans Ende.
const MONTHS = {jan:1,jän:1,jaen:1,feb:2,mär:3,maer:3,mar:3,apr:4,mai:5,may:5,jun:6,jul:7,aug:8,sep:9,okt:10,oct:10,nov:11,dez:12,dec:12};
const relKey = r => { r=String(r||"").trim(); if(!r) return "9999"; const P=n=>String(n).padStart(2,"0"), Y=y=>y.length===2?"20"+y:y; let m;
  if(m=r.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)) return `${m[1]}-${P(m[2])}-${P(m[3])}`;
  if(m=r.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})$/)) return `${Y(m[3])}-${P(m[2])}-${P(m[1])}`;
  if(m=r.match(/^(\d{4})-(\d{1,2})$/)) return `${m[1]}-${P(m[2])}-32`;
  if(m=r.match(/^(\d{1,2})[./](\d{4})$/)) return `${m[2]}-${P(m[1])}-32`;
  if(m=r.match(/Q\s*(\d)\D*(\d{4})/i)) return `${m[2]}-${P(m[1]*3)}-33`;
  if(m=r.match(/H\s*([12])\D*(\d{4})/i)) return `${m[2]}-${m[1]==="1"?"06":"12"}-34`;
  if(m=r.match(/([A-Za-zÄÖÜäöü]{3,})\.?\s*(\d{4})/)){ const mo=MONTHS[m[1].toLowerCase().slice(0,3)]||MONTHS[m[1].toLowerCase().slice(0,4)]; if(mo) return `${m[2]}-${P(mo)}-32`; }
  if(m=r.match(/^(\d{4})$/)) return `${m[1]}-12-35`;
  if(m=r.match(/(\d{4})/)) return `${m[1]}-12-36`;
  return "9998"; };
const relTxt = r => /^\d{4}-\d{2}-\d{2}$/.test(r||"") ? fmtDate(r) : (r || "offen");
const sortOrders = (a,b) => (a.date||"9999").localeCompare(b.date||"9999") || (a.createdAt||"").localeCompare(b.createdAt||"") || a.id.localeCompare(b.id);

// ---------- Sicherung (Tommy, 03.12.): Warnbalken + Übersicht „Wer hat was“, damit Doppeltes sofort auffällt
// Warnbalken: alles, was in den letzten Tagen zu Doppelten geführt hat, an einer Stelle. Klick springt zur Stelle mit der Lösung.
function healthList(pids){ const out=[]; const ps=pids.map(id=>S.products[id]).filter(Boolean); const many=ps.length>1;
  const nm=p=>many?`${p.name}: `:"";
  for(const p of ps){ const s=stats(p);
    if(s.rec!=null && s.alloc>s.rec) out.push({t:`${nm(p)}${s.alloc} Stk. vergeben, aber nur ${s.rec} Wareneingang`, go:many?`produkt-${p.id}`:"#mode"});
    const r=S.etChk[p.id]; const rs=etRecSum(r); if(rs!=null && !r?.shared && num(p.received)!==rs) out.push({t:`${nm(p)}Wareneingang ${p.received??"leer"}, laut etron-Zugängen ${rs}`, go:many?`produkt-${p.id}`:"#etchk-box"});
    { const y=etFreeMax(p.id,r); if(y!=null&&s.free!=null&&s.free>y) out.push({t:`${nm(p)}App zeigt ${s.free} frei, laut etron höchstens ${Math.max(0,y)}`, go:many?`produkt-${p.id}`:"#etchk-box"}); }
    { const U=r?etUnder(p.id,r):[]; if(U.length) out.push({t:`${nm(p)}${U.length} Kunden haben in etron mehr als in der App (${U.reduce((t,x)=>t+x.eq-x.aq,0)} Stk.)`, go:many?`produkt-${p.id}`:"#etchk-box"}); }
    const c=r?etCmp(p.id,r):null; if(c&&c.extra>0) out.push({t:`${nm(p)}${c.extra} Stk. als vergeben gezählt ohne passenden etron-Auftrag`, go:many?`produkt-${p.id}`:"#etchk-box"});
    if(r?.pick?.length){ const lq=o=>o&&o.status!=="Storniert"&&(o.etron||o.status==="Auftrag angelegt"); const n=r.pick.filter(x=>x.over?x.oids.filter(id=>lq(S.orders[id])).length>1:x.oids.some(id=>S.orders[id]&&!lq(S.orders[id]))).length; if(n) out.push({t:`${nm(p)}${n} Kunden: unklar, welches Deck zum etron-Auftrag gehört`, go:many?`produkt-${p.id}`:"#etchk-box"}); }
    const d=prodDupes(p.id).length; if(d) out.push({t:`${nm(p)}${d} mögliche Dubletten`, go:many?`produkt-${p.id}`:"#etchk-box"});
    const fs=flexStuck(p.id).length; if(fs&&!many) out.push({t:`${fs} „egal welches“ mit Zuteilung, aber ohne Produkt`, go:"#flexfix"}); }
  if(many){ const fs=Object.values(S.orders).filter(o=>!o.productId&&(o.alloc||0)>0&&o.status!=="Storniert"&&(o.choices||[]).some(c=>pids.includes(c))).length; if(fs) out.push({t:`${fs} „egal welches“ mit Zuteilung, aber ohne Produkt (auf der Produktseite zuordnen)`, go:"#who"}); }
  return out; }
function healthHtml(pids){ const L=healthList(pids); if(!L.length) return "";
  return `<div class="note bad" id="health" style="margin:8px 0"><b>⚠ ${L.length===1?"1 Punkt":L.length+" Punkte"} bitte prüfen</b>${L.map(x=>`<div class="row" style="gap:8px;margin-top:4px">• ${esc(x.t)} <button type="button" class="sm" data-hgo="${esc(x.go)}">Zeigen</button></div>`).join("")}</div>`; }
function bindHealth(){ app.querySelectorAll("[data-hgo]").forEach(b=>b.onclick=()=>{ const g=b.dataset.hgo; if(!g.startsWith("#")){ location.hash=g; return; }
  if(g==="#who"&&!S.whoOpen){ S.whoOpen=true; render(); } const el=document.querySelector(g)||$("#etchk"); el?.scrollIntoView({block:"center",behavior:"smooth"}); }); }

// Übersicht „Wer hat was“ je Serie: eine Zeile pro Person (Dubletten zusammen), je Produkt bestellt / bekommen / in etron
function whoRows(sib){ const sv=servedInfo(sib); const ids=sib.map(p=>p.id); const by=new Map();
  for(const o of sv.os){ if(o.status==="Storniert") continue; const k=sv.key(o.customerId); if(!by.has(k)) by.set(k,{k,cids:new Set(),os:[]}); const g=by.get(k); g.cids.add(o.customerId); g.os.push(o); }
  return [...by.values()].map(g=>{ const per={}; let got=0, notPicked=0, dbl=false, etBad=false, etKnown=false;
    for(const id of ids){ const os=g.os.filter(o=>o.productId===id); const ord=os.reduce((t,o)=>t+(o.qty||0),0);
      const ab=os.filter(o=>o.status==="Abgeholt").reduce((t,o)=>t+(o.alloc||o.qty||0),0), et=os.filter(o=>o.status!=="Abgeholt"&&isEt(o)).reduce((t,o)=>t+(o.alloc||0),0), zu=os.filter(o=>!isEt(o)&&o.status!=="Abgeholt"&&(o.alloc||0)>0&&o.status!=="Warteliste").reduce((t,o)=>t+o.alloc,0);
      const r=S.etChk[id]; let eq=null; if(r?.etQ){ eq=0; for(const c of g.cids){ const pt=parseInt(S.customers[c]?.etronId,10); if(pt) eq+=r.etQ[pt]?.q||0; } if(r.shared) eq=null; }
      if(eq!=null){ etKnown=true; if(ab+et>eq) etBad=true; }
      if(os.filter(o=>o.status!=="Warteliste").length>1 && os.some(o=>!/Teillieferung/.test(o.comment||""))) dbl=true; if(ab+et+zu>ord&&ord>0) dbl=true;
      got+=ab+et+zu; notPicked+=et+zu; per[id]={ord,ab,et,zu,eq}; }
    const flex=g.os.filter(o=>!o.productId).reduce((t,o)=>t+(o.qty||0),0); const wl=g.os.some(o=>o.status==="Warteliste");
    const names=[...g.cids].map(c=>S.customers[c]?.name||"?");
    return {g,per,got,notPicked,dbl:dbl||g.cids.size>1,etBad,etKnown,flex,wl,names}; }).sort((a,b)=>a.names[0].localeCompare(b.names[0],"de")); }
const WHO_F=[["alle","alle"],["nichts","hat noch nichts"],["offen","nicht abgeholt"],["etron","passt nicht zu etron"],["doppelt","doppelt / Dublette"]];
function whoHtml(sib){ const ids=sib.map(p=>p.id); if(!S.whoOpen) return `<div class="panel" id="who"><div class="row spread"><h2>Wer hat was</h2><button class="sm" id="who-open">Übersicht öffnen</button></div><p class="muted">Eine Zeile pro Kunde (Dubletten zusammengefasst): je Produkt bestellt, abgeholt, mit etron-Auftrag, zugeteilt und die Menge in etron.</p></div>`;
  const all=whoRows(sib); const f=S.whoF||"alle";
  const rows=all.filter(r=>f==="alle"||(f==="nichts"&&r.got===0)||(f==="offen"&&r.notPicked>0)||(f==="etron"&&r.etBad)||(f==="doppelt"&&r.dbl));
  const cnt=k=>all.filter(r=>(k==="nichts"&&r.got===0)||(k==="offen"&&r.notPicked>0)||(k==="etron"&&r.etBad)||(k==="doppelt"&&r.dbl)).length;
  const etDone=ids.every(id=>S.etChk[id]?.etQ); const short=p=>esc(p.name.length>22?p.name.slice(0,21)+"…":p.name);
  const cell=x=>{ if(!x.ord&&!x.ab&&!x.et&&!x.zu) return '<span class="muted">·</span>'; const parts=[]; if(x.ab) parts.push(`<span class="ok">${x.ab} abgeholt</span>`); if(x.et) parts.push(`${x.et} Auftrag`); if(x.zu) parts.push(`${x.zu} zugeteilt`);
    return `${x.ord} bestellt${parts.length?"<br>"+parts.join(", "):'<br><span class="muted">noch nichts</span>'}${x.eq!=null?`<br><span class="${x.ab+x.et>x.eq?"bad":"muted"}">etron: ${x.eq}</span>`:""}`; };
  return `<div class="panel" id="who"><div class="row spread"><h2>Wer hat was (${all.length} Kunden)</h2><span class="row" style="gap:6px">
    ${etronOn()?`<button class="sm" id="who-et" ${S.whoRun?"disabled":""}>${S.whoRun?"Prüfe etron …":etDone?"etron neu abgleichen":"Mit etron abgleichen"}</button>`:""}
    <select id="who-f">${WHO_F.map(([v,t])=>`<option value="${v}" ${v===f?"selected":""}>${t}${v==="alle"?"":` (${cnt(v)})`}</option>`).join("")}</select><button class="sm" id="who-x">Schließen</button></span></div>
    ${etronOn()&&!etDone?`<p class="muted">Die Spalte „etron“ erscheint nach „Mit etron abgleichen“ (prüft alle Produkte der Serie).</p>`:""}
    <div class="tablebox scroll" style="max-height:60vh"><table><thead><tr><th>Kunde</th>${sib.map(p=>`<th title="${esc(p.name)}">${short(p)}</th>`).join("")}<th>egal</th><th>Hinweis</th></tr></thead><tbody>
    ${rows.map(r=>`<tr><td>${[...r.g.cids].map(c=>`<a href="#kunde-${c}">${esc(S.customers[c]?.name||"?")}</a>`).join("<br>")}</td>${ids.map(id=>`<td>${cell(r.per[id])}</td>`).join("")}<td>${r.flex||""}</td>
      <td>${[r.got===0?'<span class="pill s-Offen">hat noch nichts</span>':"",r.notPicked?'<span class="pill s-Zugeteilt">nicht abgeholt</span>':"",r.wl?'<span class="pill s-Warteliste">Warteliste</span>':"",r.etBad?'<span class="pill s-Storniert">mehr als in etron</span>':"",r.g.cids.size>1?'<span class="pill s-Warteliste">Dublette</span>':(r.dbl?'<span class="pill s-Warteliste">doppelt?</span>':"")].join(" ")}</td></tr>`).join("")||`<tr><td colspan="${3+ids.length}" class="empty">Keine Kunden für diesen Filter.</td></tr>`}
    </tbody></table></div></div>`; }
function bindWho(sib){ const o=$("#who-open"); if(o) o.onclick=()=>{ S.whoOpen=true; render(); }; const x=$("#who-x"); if(x) x.onclick=()=>{ S.whoOpen=false; render(); };
  const f=$("#who-f"); if(f) f.onchange=()=>{ S.whoF=f.value; render(); };
  const e=$("#who-et"); if(e) e.onclick=async()=>{ if(needStaff()) return; S.whoRun=true; render(); const done=new Set(); let err=0;
    for(const p of sib){ if(done.has(p.id)||!(p.etronArtId||p.articleNo||p.supCode)) continue; try{ await etChkRun(p.id); (S.etChk[p.id]?.shared||[p.id]).forEach(id=>done.add(id)); }catch(x){ err++; dlog("WARN",`Wer hat was: etron-Prüfung ${p.id}: ${x.message||x}`); } }
    S.whoRun=false; toast(err?`${err} Produkte konnten nicht geprüft werden (Log)`:"etron-Abgleich fertig"); render(); }; }

// ---------- „Schon versorgt“ (Tommy, 03.12.): wer in einer Serie schon ein Produkt hat (zugeteilt, etron-Auftrag, abgeholt),
// bekommt bei Option „nur 1 pro Kunde“ nichts weiter. Dubletten (ähnlicher Name, gleiche Tel./E-Mail/etron-Nr.) zählen als dieselbe Person.
const gotOrder = o => !!o && !!o.productId && o.status!=="Storniert" && o.status!=="Warteliste" && ((o.alloc||0)>0 || o.status==="Abgeholt" || isEt(o));
const gotTxt = o => `${S.products[o.productId]?.name||"?"} (${o.status==="Abgeholt"?"abgeholt":isEt(o)?"etron-Auftrag":"zugeteilt"})`;
function servedInfo(sib){ const ids=new Set(sib.map(p=>p.id)); const ck=[...ids].join(",")+"|"+S.doc?.ver+"|"+(S.doc?.chg||0); if(S.svC?.k===ck) return S.svC.v;
  const os=Object.values(S.orders).filter(o=>o&&(ids.has(o.productId)||(!o.productId&&(o.choices||[]).some(c=>ids.has(c)))));
  const cids=[...new Set(os.map(o=>o.customerId).filter(Boolean))]; const par=new Map(cids.map(c=>[c,c]));
  const fd=x=>{ while(par.get(x)!==x){ par.set(x,par.get(par.get(x))); x=par.get(x); } return x; };
  for(let i=0;i<cids.length;i++){ const a=S.customers[cids[i]]; if(!a) continue;
    for(let j=i+1;j<cids.length;j++){ const b=S.customers[cids[j]]; if(!b||notDupe(a,b)) continue; if(sameTel(a,b)||sameMail(a,b)||sameEtron(a,b)||similar(a.name,b.name)) par.set(fd(cids[i]),fd(cids[j])); } }
  const got=new Map(); for(const o of os) if(gotOrder(o)){ const k=fd(o.customerId); if(!got.has(k)) got.set(k,[]); got.get(k).push(o); }
  const v={key:c=>par.has(c)?fd(c):c, got, os}; S.svC={k:ck,v}; return v; }
// skip(o): true, wenn die Person schon etwas aus der Serie hat (strict: auch die eigene Teilzuteilung zählt) oder in diesem Lauf schon etwas bekommt (extra)
function oneSkip(p, extra, strict){ if(!S.one1||!p) return null; const sv=servedInfo(siblings(p));
  return o=>{ const k=sv.key(o.customerId); if(extra?.has(k)) return true; const g=sv.got.get(k); return !!g && (strict || g.some(x=>x.id!==o.id)); }; }
// Offene Bestellungen (Offen/Warteliste ohne Zuteilung) von Kunden, die schon ein Produkt der Serie haben → „als erledigt markieren“
// vb-v330 (Tommy, 11.12.): Bestellungen mit Menge 0 (Kunde will das andere Produkt nicht mehr) gehören nicht in diese Liste
function servedCands(sib){ const sv=servedInfo(sib); return sv.os.filter(o=>(o.status==="Offen"||o.status==="Warteliste")&&(o.qty||0)>0&&!((o.alloc||0)>0)&&sv.got.has(sv.key(o.customerId))&&!sv.got.get(sv.key(o.customerId)).some(x=>x.id===o.id))
  .map(o=>({o, by:sv.got.get(sv.key(o.customerId))})); }
function servedHtml(sib){ const c=servedCands(sib); if(!c.length) return "";
  const n=new Set(c.map(x=>x.o.customerId)).size;
  return `<div class="note" id="srv-box"><b>${n} Kunden haben schon ein Produkt dieser Serie</b> (zugeteilt, etron-Auftrag oder abgeholt), aber noch ${c.length} offene Bestellungen für ein anderes. <button class="sm" id="srv-show">${S.srvShow?"Liste ausblenden":"Liste zeigen"}</button> <button class="sm pri" id="srv-go" ${S.canWrite?"":"disabled"}>Als erledigt markieren</button>
    <br><span class="muted">Erledigt heißt: Status „Storniert“ mit Vermerk „Erledigt: hat schon …“, ohne Storno-Nachricht. Rückgängig: Status wieder auf „Offen“ setzen.</span>
    ${S.srvShow?`<ul style="margin:6px 0 0">${c.map(x=>`<li><a href="#kunde-${x.o.customerId}">${esc(S.customers[x.o.customerId]?.name||"?")}</a>: offen ${esc(orderLabel(x.o))} · hat ${esc(x.by.map(gotTxt).join(", "))}</li>`).join("")}</ul>`:""}</div>`; }
function bindServed(sib){ const sh=$("#srv-show"); if(sh) sh.onclick=()=>{ S.srvShow=!S.srvShow; render(); };
  const b=$("#srv-go"); if(!b) return; b.onclick=async()=>{ if(needStaff()) return; const c=servedCands(sib); b.disabled=true;
    await pool(c, ({o,by})=>{ const t=`Erledigt: hat schon ${by.map(gotTxt).join(", ")}`; return S.db.collection("orders").doc(o.id).update({status:"Storniert",served:{date:today(),staff:staff(),by:t},comment:[o.comment,t].filter(Boolean).join(" · ")}); });
    dlog("INFO",`Schon versorgt: ${c.length} Bestellungen als erledigt markiert`); toast(`${c.length} Bestellungen als erledigt markiert`); render(); }; }
const one1Box = () => `<label class="row muted" style="gap:4px" title="Wer schon ein Produkt dieser Serie hat (zugeteilt, etron-Auftrag oder abgeholt, auch als Dublette), bekommt nichts weiter. Neue Ware geht nur an Kunden, die bisher leer ausgegangen sind."><input type="checkbox" id="one1" ${S.one1?"checked":""}> Nur wer noch nichts hat</label>`;
const bindOne1 = after => { const el=$("#one1"); if(el) el.onchange=e=>{ S.one1=e.target.checked; try{localStorage.setItem("vb.one1",S.one1?"1":"");}catch(x){} after(); render(); }; };

// ---------- Zuteilung: proportional mit Restverteilung (größter Rest, bei Gleichstand frühere Bestellung) oder nach Eingang
function suggest(p, mode, noFlex, skip){
  if (skip===undefined) skip = oneSkip(p);
  const os = ordersOf(p.id).filter(o=>o.status!=="Storniert" && o.status!=="Warteliste" && (o.qty||0)>0).sort(sortOrders);
  const fixed = os.filter(o=>LOCKED.has(o.status)||skip?.(o)); const flex = os.filter(o=>!LOCKED.has(o.status)&&!skip?.(o));
  let avail = (num(p.received)||0) - fixed.reduce((s,o)=>s+(o.alloc||0),0);
  const res = {}; avail = Math.max(0, avail);
  const want = flex.reduce((s,o)=>s+o.qty,0);
  if (want <= avail){ flex.forEach(o=>res[o.id]=o.qty); }
  else {
    // Option „Jeder mindestens 1 Stück“: zuerst 1 Stück pro Kunde (nach Bestelldatum; reicht die Ware nicht für alle, bekommen die Früheren eins),
    // der Rest wird wie gewählt verteilt. Kunden, die schon fest zugeteilt (Zugeteilt/Abgeholt …) etwas haben, zählen als versorgt.
    const base = {}; let a = avail;
    if (S.min1) { const had = new Set(fixed.filter(o=>(o.alloc||0)>0).map(o=>o.customerId));
      for (const o of flex){ if(a<=0) break; if(had.has(o.customerId)) continue; base[o.id]=1; had.add(o.customerId); a--; } }
    const need = o => o.qty-(base[o.id]||0), wantR = flex.reduce((t,o)=>t+need(o),0);
    flex.forEach(o=>res[o.id]=base[o.id]||0);
    if (mode==="fifo"){ for(const o of flex){ const g=Math.min(need(o),a); res[o.id]+=g; a-=g; } }
    else if (wantR>0 && a>0) {
      let used=0; const rest=[];
      flex.forEach((o,i)=>{ const exact=need(o)*a/wantR; const b=Math.floor(exact+1e-9); res[o.id]+=b; used+=b; rest.push({o,r:exact-b,i}); });
      rest.sort((x,y)=> y.r-x.r || x.i-y.i);
      for (const {o} of rest){ if(used>=a) break; if(res[o.id]<o.qty){ res[o.id]++; used++; } }
    }
  }
  if (noFlex) return res;
  // Was übrig bleibt, geht an „egal welches“-Bestellungen der Serie (nach Bestelldatum)
  let left = avail - Object.values(res).reduce((a,b)=>a+b,0);
  for (const o of flexOf(p.id).filter(o=>o.status==="Offen" && (o.qty||0)>0 && !skip?.(o)).sort(sortOrders)){ if(left<=0) break; const g=Math.min(o.qty,left); res[o.id]=g; left-=g; }
  return res;
}

// ---------- Nachzuteilen: nach abgeschlossener Zuteilung wird wieder Menge frei (Storno, Nachlieferung).
// Bestehende Zuteilungen bleiben, nur die freie Menge geht an Bestellungen, die noch nicht alles haben
// (alle außer Storniert, die weniger als bestellt haben). Hat die Bestellung schon einen etron-Auftrag („Auftrag angelegt“/„Abgeholt“),
// bleibt der Status, und im Kommentar steht, dass die Menge im etron-Auftrag angepasst werden muss (Tommy, 25.11.).
const NACH = new Set(["Offen","Warteliste","Zugeteilt","Auftrag angelegt","Abgeholt"]);
function nachCands(p){ return ordersOf(p.id).filter(o=>NACH.has(o.status)&&(o.qty||0)>(o.alloc||0)).sort(sortOrders); }
function nachFree(p){ const r=num(p.received); if(r==null) return 0; return Math.max(0, r-ordersOf(p.id).filter(o=>o.status!=="Storniert").reduce((t,o)=>t+(o.alloc||0),0)); }
function suggestRest(p, mode){
  const sk = oneSkip(p, null, true); const cand = nachCands(p).filter(o=>!sk?.(o)); let a = nachFree(p); const res = {};
  cand.forEach(o=>res[o.id]=o.alloc||0);
  const need = o => o.qty-res[o.id];
  if (S.min1) { const had = new Set(ordersOf(p.id).filter(o=>o.status!=="Storniert"&&(o.alloc||0)>0).map(o=>o.customerId));
    for (const o of cand){ if(a<=0) break; if(had.has(o.customerId)) continue; res[o.id]++; had.add(o.customerId); a--; } }
  const wantR = cand.reduce((t,o)=>t+need(o),0);
  if (wantR<=a){ cand.forEach(o=>res[o.id]=o.qty); a-=wantR; }
  else if (mode==="fifo"){ for(const o of cand){ const g=Math.min(need(o),a); res[o.id]+=g; a-=g; } }
  else if (wantR>0 && a>0){ const base=a; let used=0; const rest=[];
    cand.forEach((o,i)=>{ const exact=need(o)*base/wantR; const b=Math.floor(exact+1e-9); res[o.id]+=b; used+=b; rest.push({o,r:exact-b,i}); });
    rest.sort((x,y)=> y.r-x.r || x.i-y.i);
    for (const {o} of rest){ if(used>=base) break; if(res[o.id]<o.qty){ res[o.id]++; used++; } } a-=used; }
  for (const o of flexOf(p.id).filter(o=>o.status==="Offen" && (o.qty||0)>0 && !sk?.(o)).sort(sortOrders)){ if(a<=0) break; const g=Math.min(o.qty,a); res[o.id]=g; a-=g; }
  return res;
}

// ---------- writes
async function write(col,id,data,mode="update"){
  if(!S.db){ toast("Speichern nicht möglich: nicht verbunden."); return false; }
  try { const ref=S.db.collection(col).doc(id); await (mode==="set"?ref.set(data):mode==="delete"?ref.delete():ref.update(data)); return true; }
  catch(e){ if(e.code==="invalid_argument"&&mode!=="set"){ S.canWrite=false; } toast(e.code==="quota_exceeded"?"Datenbank voll: bitte alte Einträge löschen.":"Nicht gespeichert: "+(e.message||e.code)); return false; }
}
async function pool(items, fn, n=4){ const d=S.doc; if(!d?.holdEmit||items.length<3) return pool1(items,fn,n); d.holdEmit(); try{ return await pool1(items,fn,n); } finally{ d.releaseEmit(); } }
async function pool1(items, fn, n=4){ let i=0, done=0; const run=async()=>{ while(i<items.length){ const it=items[i++]; for(let t=0;t<4;t++){ try{ await fn(it); break; } catch(e){ if(e.code!=="resource_exhausted"&&e.code!=="unavailable") throw e; await new Promise(r=>setTimeout(r,800*(t+1)+Math.random()*400)); } } done++; } }; await Promise.all(Array.from({length:n},run)); return done; }
const newId = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2,6);

// ---------- views
const h0=()=>(location.hash||"#produkte").slice(1);
function route(){ const h=(location.hash||"#produkte").slice(1); if(h!=="gw"&&typeof app!=="undefined"&&app) app.classList.remove("gwtab"); document.querySelectorAll("#nav a").forEach(a=>{const v=a.dataset.v; a.classList.toggle("on", h===v || (v==="produkte"&&(h.startsWith("produkt-")||h.startsWith("serie-"))) || (v==="kunden"&&h.startsWith("kunde-")) || (v==="etartikel"&&h.startsWith("etartikel")));}); document.querySelectorAll("#nav .navdd").forEach(d=>{ d.classList.remove("open"); d.querySelector(".navbtn").classList.toggle("on",!!d.querySelector("a.on")); }); render(); }
// Dropdown-Menüs oben (Tommy, 30.11.): „etron ▾“ und „Mehr ▾“
document.addEventListener("click",e=>{ const b=e.target.closest&&e.target.closest("#nav .navbtn"); document.querySelectorAll("#nav .navdd").forEach(d=>{ if(b&&d.contains(b)) d.classList.toggle("open"); else d.classList.remove("open"); }); });
// Ruhig neu zeichnen (Tommy, 26.11.): Während die Maustaste gedrückt ist, wird nicht neu gezeichnet (sonst geht der Klick verloren).
// Scrollposition (Seite und Tabellen), Fokus und ein gerade getippter Wert bleiben erhalten.
// Höchstens 700 ms warten (z. B. öffnet eine Auswahlliste und Chrome meldet das Loslassen nicht), danach wird auf jeden Fall gezeichnet.
S.ptr = 0; S.renderLater = false;
const ptrFlush = () => { if (S.renderLater) { S.renderLater = false; render(); } };
// vb-v282 (Tommy, 03.12.): offenes Formular „Neuer Kunde“ nicht durch Neuzeichnen im Hintergrund (Sync, etron-Prüfung, Zähler) verlieren.
// Solange es offen ist, wird das Neuzeichnen derselben Seite aufgeschoben und danach nachgeholt.
const formOpen = () => !!document.querySelector('#app form[id$="-nform"]');
setInterval(() => { if (S.renderLater && !formOpen() && !(S.ptr && Date.now() - S.ptr < 700)) ptrFlush(); }, 500);
addEventListener("pointerdown", e => { if (e.target?.closest?.("select")) return; S.ptr = Date.now(); clearTimeout(S.ptrT); S.ptrT = setTimeout(() => { S.ptr = 0; ptrFlush(); }, 700); }, true);
const ptrUp = () => { if (!S.ptr) return; S.ptr = 0; clearTimeout(S.ptrT); setTimeout(ptrFlush, 120); };
addEventListener("pointerup", ptrUp, true); addEventListener("pointercancel", ptrUp, true); addEventListener("blur", ptrUp);
function render(){
  if (S.ptr && Date.now() - S.ptr < 700 && S.loaded?.o && S.rh === h0()) { S.renderLater = true; return; }
  if (S.rh === h0() && S.loaded?.o && formOpen()) { S.renderLater = true; return; }
  S.renderLater = false;
  const same = S.rh === h0(); S.rh = h0(); if (!same) return renderNow();
  const ae = document.activeElement, typing = ae && ae.id && /^(INPUT|TEXTAREA)$/.test(ae.tagName) && !/^(checkbox|radio|file|button|submit)$/.test(ae.type||"") && ae.value !== ae.defaultValue ? ae.value : null;
  const boxes = [...document.querySelectorAll("#app .tablebox")].map(b => [b.scrollTop, b.scrollLeft]); const sx = scrollX, sy = scrollY;
  renderNow();
  document.querySelectorAll("#app .tablebox").forEach((b, i) => { if (boxes[i]) { b.scrollTop = boxes[i][0]; b.scrollLeft = boxes[i][1]; } });
  if (scrollY !== sy || scrollX !== sx) scrollTo(sx, sy);
  if (typing != null && ae.id) { const el = document.getElementById(ae.id); if (el && el !== ae && /^(INPUT|TEXTAREA)$/.test(el.tagName) && el.value !== typing) el.value = typing; }
}
function renderNow(){
  if (S.err) { app.innerHTML = `<div class="note bad">${esc(S.err)}</div>`; return; }
  if (!(S.loaded.p&&S.loaded.c&&S.loaded.o)) return;
  if (!S.skipImport && !Object.keys(S.products).length && !Object.keys(S.orders).length && h0()!=="einstellungen") return renderImport();
  const h=h0();
  const keepFocus = document.activeElement && document.activeElement.id; const sel = keepFocus && document.activeElement.selectionStart;
  S.waqPage = h.startsWith("produkt-") || h.startsWith("serie-"); betaNav();
  try{ const nk=document.querySelector('#nav a[data-v="kunden"]'); if(nk){ const nd=Object.values(S.customers).filter(c=>dupesOf(c).length).length; nk.innerHTML=`Kunden${nd?` <span class="pill s-Warteliste" title="${nd} Kunden sehen nach Dublette aus (Name, etron-Nr., Telefon oder E-Mail)" style="font-size:11px;padding:0 6px">${nd}</span>`:""}`; } }catch(e){}
  if (h.startsWith("produkt-")) renderProduct(h.slice(8));
  else if (h.startsWith("kunde-")) renderCustomer(h.slice(6));
  else if (h.startsWith("serie-")) renderSeries(h.slice(6));
  else if (h==="kunden") renderCustomers();
  else if (h==="dubletten") renderDupes();
  else if (h==="export") renderExport();
  else if (h==="einstellungen") renderSettings();
  else if (h==="protokoll") renderLog();
  else if (h==="verkauf") renderVerkauf(app, VK_CTX);
  else if (h==="kosten") renderKosten(app, KO_CTX);
  else if (h==="cardmarket") renderCardmarket(app, CM_CTX);
  else if (h==="etkunden") renderEtKunden(app, EK_CTX);
  else if (h==="abholungen") renderAbholungen(app, AB_CTX);
  else if (h==="gw") { ART.tab="gw"; renderArtikel(""); }
  else if (h==="etartikel"||h.startsWith("etartikel-")) { ART.tab=""; renderArtikel(h.slice(10)); }
  else renderProducts();
  if (keepFocus){ const el=document.getElementById(keepFocus); if(el){ el.focus({preventScroll:true}); try{ if(sel!=null) el.setSelectionRange(sel,sel);}catch(e){} } }
}

function renderImport(){
  app.innerHTML = `<div class="panel setup"><h1>Noch keine Daten</h1>
  <p class="sub">Die Datei <span class="mono">vorbestellungen.json</span> in der Dropbox ist leer. Du kannst eine Sicherung übernehmen (z. B. den JSON-Export der bisherigen App) oder direkt unter Produkte loslegen.</p>
  <div class="row"><label class="row"><input type="file" id="impf" accept=".json,application/json"></label><span id="impst" class="muted"></span></div>
  <div class="row"><button id="start">Ohne Daten starten</button>${S.provider?.kind==="local"?'<button id="demo">Beispieldaten laden</button>':""}</div></div>
  ${S.provider?.kind==="disk"?migratePanel():""}`;
  if (S.provider?.kind==="disk") bindMigrate();
  $("#impf").onchange = e => importFile(e.target.files[0], $("#impst"));
  $("#start").onclick = () => { S.skipImport=true; location.hash="produkte"; renderProducts(); };
  const d=$("#demo"); if(d) d.onclick=()=>importObj(demoData());
}
// Produkte einer Serie (mind. 2 aktive) als eine Zeile zeigen
function listRows(ps){
  const out=[]; const done=new Set();
  for (const p of ps){ const sib=siblings(p).filter(x=>ps.includes(x));
    if (seriesOf(p) && !p.archived && sib.length>1){ if(done.has(seriesOf(p))) continue; done.add(seriesOf(p)); out.push({isSeries:true, sib}); }
    else out.push(p); }
  return out;
}
// Abgeschlossen (Feld archived) = Zuteilung erledigt. Wieder geöffnet für Nachlieferung = Feld restock, deutlich markiert (Tommy, 25.11.).
const RESTOCK_PILL = `<span class="pill s-Warteliste" title="Wieder geöffnet: neue Einträge für eine zukünftige Nachlieferung">Wartend auf Nachlieferung</span>`;
function seriesRow({sib}){
  const st=sib.map(stats); const sum=k=>st.reduce((a,s)=>a+(s[k]||0),0); const flex=Math.max(...st.map(s=>s.flex||0));
  const rec=st.some(s=>s.rec!=null)?sum("rec"):null; const pre=sum("pre")+flex; const pct=rec&&pre?Math.min(100,Math.round(rec/pre*100)):0; const free=rec==null?null:rec-sum("alloc");
  return `<tr class="click" data-go="serie-${sib[0].id}"><td><a href="#serie-${sib[0].id}"><b>Serie ${esc(seriesOf(sib[0]))}</b></a> <span class="muted">${sib.map(x=>esc(x.name)).join(" + ")}</span>${sib.some(x=>x.restock)?" "+RESTOCK_PILL:""}${S.game==="Alle"?`<span class="gtag">${esc(gameOf(sib[0]))}</span>`:""}</td>
    <td>${esc(relTxt(sib[0].release))}</td><td class="n">${pre}</td><td class="n">${sum("n")+(flex?Object.values(S.orders).filter(o=>!o.productId&&COUNTS(o.status)&&(o.choices||[]).some(c=>sib.some(x=>x.id===c))).length:0)}</td>
    <td class="n">${rec??"–"}</td><td class="n">${sum("alloc")||""}</td>
    <td>${rec==null?'<span class="muted">Ware fehlt</span>':`<div class="bar-meter" title="${pct}% gedeckt"><i style="width:${pct}%"></i></div>`}</td><td class="n">${free??""}</td></tr>`;
}
function renderProducts(){
  const q = (S.pq||"").toLowerCase(); const showArch = S.parch;
  const ps = Object.values(S.products).filter(p=>inGame(p) && (showArch||!p.archived) && (!q || p.name.toLowerCase().includes(q))).sort((a,b)=>relKey(a.release).localeCompare(relKey(b.release))||a.name.localeCompare(b.name));
  const tot = ps.reduce((a,p)=>{const s=stats(p);a.pre+=s.pre;a.open+=s.open;a.over+=s.over?1:0;a.wait+=s.wait;return a},{pre:0,open:0,over:0,wait:0});
  app.innerHTML = `
  <div class="row spread"><div><h1>Produkte${S.game==="Alle"?"":" · "+esc(S.game)}</h1><p class="sub">Sortiert nach Release. Auf ein Produkt klicken, um Bestellungen zu sehen und zuzuteilen.</p></div></div>
  <div class="tiles">
    <div class="tile"><b>${ps.length}</b><span>Produkte</span></div>
    <div class="tile"><b>${tot.pre}</b><span>Stück vorbestellt</span></div>
    <div class="tile"><b>${tot.open}</b><span>Bestellungen offen</span></div>
    <div class="tile"><b>${tot.wait}</b><span>auf Warteliste</span></div>
    <div class="tile ${tot.over?"bad":""}"><b>${tot.over}</b><span>überzugeteilt</span></div>
    ${ps.some(p=>p.restock)?`<div class="tile"><b>${ps.filter(p=>p.restock).length}</b><span>wartend auf Nachlieferung</span></div>`:""}
  </div>
  <div class="row"><input id="pq" class="search" placeholder="Produkt suchen, z. B. OP19" value="${esc(S.pq||"")}"><label class="row muted"><input type="checkbox" id="parch" ${showArch?"checked":""}> Abgeschlossene Zuteilungen zeigen</label></div>
  <div class="tablebox"><table><thead><tr><th>Produkt</th><th>Release</th><th class="n">Vorbestellt</th><th class="n">Bestellungen</th><th class="n">Wareneingang</th><th class="n">Zugeteilt</th><th>Deckung</th><th class="n">Frei</th></tr></thead><tbody>
  ${listRows(ps).map(p=>{ if(p.isSeries) return seriesRow(p); const s=stats(p);const pct=s.rec&&s.pre?Math.min(100,Math.round(s.rec/s.pre*100)):0;return `<tr class="click ${p.archived?"dim":""}" data-go="produkt-${p.id}">
    <td><a href="#produkt-${p.id}">${esc(p.name)}</a>${seriesOf(p)?` <a class="gtag" href="#serie-${p.id}">Serie ${esc(seriesOf(p))}</a>`:""}${S.game==="Alle"?`<span class="gtag">${esc(gameOf(p))}</span>`:""}${p.archived?' <span class="muted">(Zuteilung abgeschlossen)</span>':""}${p.restock&&!p.archived?" "+RESTOCK_PILL:""}</td><td>${esc(relTxt(p.release))}</td>
    <td class="n">${s.pre}${s.flex?`<span class="gtag" title="Kunden, denen egal ist, welches Produkt der Serie">+${s.flex} egal</span>`:""}</td><td class="n">${s.n}</td><td class="n">${s.rec??"–"}</td><td class="n">${s.alloc||""}</td>
    <td>${s.rec==null?'<span class="muted">Ware fehlt</span>':`<div class="bar-meter ${s.over?"over":""}" title="${pct}% der Vorbestellung gedeckt"><i style="width:${pct}%"></i></div>`}</td>
    <td class="n" style="${s.over?"color:var(--bad);font-weight:700":""}">${s.free??""}</td></tr>`}).join("") || `<tr><td colspan="8" class="empty">Kein Produkt passt zur Suche.</td></tr>`}
  </tbody></table></div>
  <div class="panel"><h2>Neues Produkt anlegen</h2>
    <form class="form" id="np">
      <label class="wide">Produktname<input id="np-name" required placeholder="z. B. OP22, Pokémon Prismatic ETB, Riftbound Origins"></label>
      <label>Release<input id="np-rel" placeholder="2027-05-15, Q3 2027 oder leer"></label>
      <label>Spiel<select id="np-game">${gameOptions(S.game==="Alle"?"One Piece":S.game)}</select></label>
      <label>Einheit<input id="np-unit" placeholder="Display, Case, Stück"></label>
      ${etSearchHtml("np","")}<div class="wide muted" id="np-etsel"></div>
      <button class="pri" ${S.canWrite?"":"disabled"}>Anlegen</button>
    </form><p class="muted">Varianten (Decks, Artworks) als eigenes Produkt anlegen, z. B. „ST45 | Rot“. Dann zählt jede Variante getrennt. Mehrere Produkte in einer gemeinsamen Liste (z. B. zwei Sets am selben Release): erstes Produkt anlegen, dann auf seiner Seite „+ Weiteres Produkt in diese Liste“.</p></div>`;
  $("#pq").oninput = e => { S.pq=e.target.value; render(); };
  const sa=$("#showall"); if(sa) sa.onclick=()=>setGame("Alle");
  $("#parch").onchange = e => { S.parch=e.target.checked; renderProducts(); };
  app.querySelectorAll("tr[data-go]").forEach(tr=>tr.onclick=e=>{ if(e.target.tagName!=="A"&&e.target.tagName!=="INPUT") location.hash=tr.dataset.go; });
  let npEt=null; bindEtSearch("np", x=>{ npEt=x; const n=$("#np-name"); if(!n.value.trim()) n.value=x.name; $("#np-etsel").innerHTML=`<span class="ok">✓ etron-Artikel ${esc(String(x.id))}${x.code?", Art.-Nr. "+esc(x.code):""} wird verknüpft${typeof x.price==="number"?", Preis "+esc(fmtPrice(x.price)):""}.</span>`; $("#np-etsr").innerHTML=""; });
  $("#np").onsubmit = async e => { e.preventDefault(); const name=$("#np-name").value.trim(); if(!name) return;
    if (Object.values(S.products).some(p=>p.name.toLowerCase()===name.toLowerCase())) return toast("Dieses Produkt gibt es schon.");
    const id = "p-"+name.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,50)+"-"+Date.now().toString(36).slice(-4);
    if (await write("products",id,{name,group:name.split("|")[0].trim(),variant:(name.split("|")[1]||"").trim(),release:$("#np-rel").value.trim(),unit:$("#np-unit").value.trim(),game:$("#np-game").value,...etNew(npEt),received:null,supplierOrdered:null,supplierConfirmed:null,archived:false},"set")) { toast("Produkt angelegt"); location.hash="produkt-"+id; } };
}

// etron-Artikelsuche (Name, Referenz, Barcode): Treffer anklicken -> onPick({id,code,name})
function etSearchHtml(k, q, linked, fold){ if(!etronOn()) return ""; const h=`etron-Artikel${linked?` <span class="ok" style="font-size:.8em">✓ verknüpft (ID ${esc(String(linked))})</span>`:""}`;
  const body=`<div class="row" style="gap:6px"><input id="${k}-etq" value="${esc(q||"")}" placeholder="In etron suchen: Name oder Nummer, z. B. OP-18" style="flex:1"><button type="button" id="${k}-ets" class="sm">Artikel in etron suchen</button></div><div id="${k}-etsr" class="muted"></div>`;
  if(fold) return foldPanel(fold, h, body, `id="${k}-etbox"`);
  const inForm=k==="np"||k==="av"; return `<div class="${inForm?"wide":"panel"}" id="${k}-etbox">${inForm?(k==="av"?`<span>etron-Artikel (optional)</span>`:""):`<h2>${h}</h2>`}
  ${body}</div>`; }
// Eingeklappter Bereich (Tommy, 26.11.): bleibt auf/zu, auch wenn die Seite neu gezeichnet wird.
S.fold = S.fold || {};
const foldPanel = (key, title, body, attr="") => `<details class="panel fold" data-fold="${esc(key)}" ${attr} ${S.fold[key]?"open":""}><summary><h2>${title}</h2></summary>${body}</details>`;
const bindFold = () => app.querySelectorAll("details[data-fold]").forEach(d=>d.ontoggle=()=>{ S.fold[d.dataset.fold]=d.open; });
function bindEtSearch(k, onPick){ const ets=$("#"+k+"-ets"); if(!ets) return; const q0=$("#"+k+"-etq");
  q0.onkeydown=e=>{ if(e.key==="Enter"){ e.preventDefault(); ets.click(); } };
  ets.onclick=async()=>{ const out=$("#"+k+"-etsr"), q=q0.value.trim(); if(q.length<2) return toast("Bitte mindestens 2 Zeichen eingeben."); out.innerHTML="… suche"; ets.disabled=true;
    try{ const it=(await etronCall("product_search",{q})).items||[];
      out.innerHTML=it.length?`<p>Bitte den passenden Artikel anklicken:</p><div class="tablebox"><table><thead><tr><th>Artikel in etron</th><th>Interne Referenz</th><th>Barcode</th><th>ID</th><th></th></tr></thead><tbody>${it.map((x,n)=>`<tr${x.active?"":' class="dim"'}><td>${esc(x.name)}${x.active?"":" (archiviert)"}</td><td class="mono">${esc(x.code||"–")}</td><td class="mono">${esc(x.barcode||"–")}</td><td class="mono">${esc(String(x.id))}</td><td><button type="button" class="sm pri" data-etpick="${n}">Übernehmen</button></td></tr>`).join("")}</tbody></table></div>`:`<p class="bad">Kein Artikel gefunden. Anderen Suchbegriff probieren, z. B. nur „OP-18“ oder „OP18“. Wenn gar nichts gefunden wird: unter Einstellungen „Verbindung testen“ zeigt, ob der Zugang Artikel lesen darf.</p>`;
      out.querySelectorAll("[data-etpick]").forEach(b=>b.onclick=()=>onPick(it[+b.dataset.etpick])); }
    catch(e){ out.innerHTML=`<p class="bad">✗ ${esc(e.message||e)}</p>`; } ets.disabled=false; }; }

function veTxt(n, ps){ if(n==null||!ps) return ""; const v=Math.floor(n/ps), r=n%ps; return v&&r?`${v} VE + ${r} Stk.`:v?`${v} VE`:`${r} Stk.`; }
function veField(f, label, p){ const ps=p.packSize; const n=p[f];
  return `<label>${label}<span class="row" style="gap:6px;flex-wrap:nowrap"><input id="pd-${f}" type="number" min="0" value="${n??""}" style="flex:1" title="Stück">${ps?`<input id="ve-${f}" type="number" min="0" step="1" class="ve" value="${n!=null&&n%ps===0?n/ps:""}" placeholder="VE" title="In VE eintragen (1 VE = ${ps} Stück)"><span class="muted">VE</span>`:""}</span>${ps&&n!=null&&n%ps?`<span class="muted">= ${veTxt(n,ps)}</span>`:""}</label>`; }

// ---------- weiteres Produkt in dieselbe Liste (Serie) aufnehmen
const addVarBtn = () => `<button class="sm" id="addv" title="Weiteres Produkt (z. B. zweites Set am selben Release) in diese gemeinsame Liste aufnehmen">+ Weiteres Produkt in diese Liste</button>`;
function bindAddVar(p){ const b=$("#addv"); if(!b) return;
  b.onclick=()=>{ const box=$("#addvbox"); box.innerHTML=`<div class="panel"><h2>Weiteres Produkt in diese Liste</h2><form class="form" id="av-f">
      <label class="wide">Produktname<input id="av-name" required placeholder="z. B. IB-10"></label>
      <label>Artikelnummer<input id="av-art" placeholder="optional"></label>
      ${etSearchHtml("av","")}<div class="wide muted" id="av-etsel"></div>
      <button class="pri" ${S.canWrite?"":"disabled"}>Anlegen</button><button type="button" id="av-x">Abbrechen</button></form>
      <p class="muted">Spiel, Release, Einheit und VE werden von „${esc(p.name)}“ übernommen. Danach stehen beide Produkte gemeinsam in einer Liste, und Bestellungen bekommen ein Mengenfeld je Produkt.</p></div>`;
    $("#av-x").onclick=()=>{ box.innerHTML=""; }; $("#av-name").focus();
    let avEt=null; bindEtSearch("av", x=>{ avEt=x; const n=$("#av-name"); if(!n.value.trim()) n.value=x.name; if(x.code&&!$("#av-art").value.trim()) $("#av-art").value=x.code; $("#av-etsel").innerHTML=`<span class="ok">✓ etron-Artikel ${esc(String(x.id))}${x.code?", Art.-Nr. "+esc(x.code):""} wird verknüpft${typeof x.price==="number"?", Preis "+esc(fmtPrice(x.price)):""}.</span>`; $("#av-etsr").innerHTML=""; });
    $("#av-f").onsubmit=async e=>{ e.preventDefault(); const name=$("#av-name").value.trim(), art=$("#av-art").value.trim(); if(!name) return;
      if (Object.values(S.products).some(x=>x.name.toLowerCase()===name.toLowerCase())) return toast("Dieses Produkt gibt es schon.");
      let ser=seriesOf(p); if(!ser){ ser=p.name+" / "+name; if(!await write("products",p.id,{series:ser})) return; }
      const id="p-"+name.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,50)+"-"+Date.now().toString(36).slice(-4);
      if (await write("products",id,{name,group:name.split("|")[0].trim(),variant:(name.split("|")[1]||"").trim(),series:ser,release:p.release||"",unit:p.unit||"",packSize:p.packSize??null,game:gameOf(p),articleNo:art||undefined,...etNew(avEt),...(art?{articleNo:art}:{}),received:null,supplierOrdered:null,supplierConfirmed:null,archived:false},"set")) { toast("Produkt angelegt"); location.hash="serie-"+id; } }; }; }

function renderProduct(pid){
  const p = S.products[pid]; if(!p){ app.innerHTML=`<a class="back" href="#produkte">← Produkte</a><div class="empty">Dieses Produkt gibt es nicht mehr.</div>`; return; }
  const s = stats(p); const sug = S.sugg[pid];
  const os = [...ordersOf(pid), ...flexOf(pid)].sort(sortOrders);
  const fstat = S.fstat||"aktiv";
  const shown = sortView(os.filter(o => nameMatch(S.oq, S.customers[o.customerId])).filter(o => fstat==="alle" || (fstat===PICK_OPEN ? pickOpen(o) : fstat===MSG_OPEN ? msgOpenType([o]) : fstat==="aktiv" ? isActive(o, sug) : o.status===fstat)), o=>o.customerId);
  const sugSum = sug ? Object.entries(sug.map).reduce((a,[id,v])=>a+v-(sug.nach?(S.orders[id]?.productId?(S.orders[id].alloc||0):0):0),0) : 0;
  const nFree = nachFree(p), nCand = nFree>0 ? nachCands(p).length + flexOf(pid).filter(o=>o.status==="Offen"&&(o.qty||0)>0).length : 0;
  const closed = ordersOf(pid).some(o=>o.status==="Zugeteilt"||LOCKED.has(o.status));
  app.innerHTML = `
  <a class="back" href="#produkte">← Produkte</a>
  <div class="row spread"><div><h1>${esc(p.name)}</h1><p class="sub"><a class="back" href="#protokoll" data-logq="${esc(p.name)}">Verlauf</a>${/^https?:\/\//.test(p.etronUrl||"")?` · <a class="back" href="${esc(p.etronUrl)}" target="_blank" rel="noopener">In etron öffnen</a>`:""} · ${p.articleNo?"Art.-Nr. "+esc(p.articleNo)+" · ":""}${esc(gameOf(p))} · Release ${esc(relTxt(p.release))}${p.unit?" · Einheit "+esc(p.unit):""}${siblings(p).length>1?` · <a class="back" href="#serie-${p.id}">Ganze Serie „${esc(seriesOf(p))}“ zuteilen →</a>`:""}</p></div>
   <div class="row">${addVarBtn()}${p.archived?`<button class="sm" id="arch" title="Für neue Einträge wieder öffnen. Das Produkt ist dann als „Wartend auf Nachlieferung“ markiert.">Für Nachlieferung wieder öffnen</button>`:`<button class="sm" id="arch" title="Zuteilung ist erledigt: Produkt aus der Liste nehmen (mit „Abgeschlossene Zuteilungen zeigen“ weiter sichtbar)">Zu „Abgeschlossene Zuteilungen“</button>`}<button class="sm danger" id="del">Löschen</button><span id="delc"></span></div></div>
  <div id="addvbox"></div>${healthHtml([pid])}
  ${etSearchHtml("pd",(p.group||p.name||"").split("|")[0].trim(),p.etronArtId,p.etronArtId?"et-"+pid:null)}
  ${betaOn()&&!p.etronArtId?`<div class="row"><button type="button" class="sm" data-hash="etartikel-${esc(pid)}">Gibt es noch nicht in etron? Hier anlegen</button></div>`:""}
  ${p.archived?`<div class="note">Die Zuteilung für dieses Produkt ist abgeschlossen. Es erscheint nur mit „Abgeschlossene Zuteilungen zeigen“ in der Produktliste. Für neue Einträge oben „Für Nachlieferung wieder öffnen“.</div>`:p.restock?`<div class="note warn">${RESTOCK_PILL} Dieses Produkt wurde für eine zukünftige Nachlieferung wieder geöffnet. Neue Einträge sind möglich. Wenn die Nachlieferung zugeteilt ist, oben „Zu Abgeschlossene Zuteilungen“ klicken.</div>`:""}
  <div class="tiles">
    <div class="tile"><b>${s.pre}</b><span>vorbestellt</span></div>
    ${s.flex?`<div class="tile"><b>+${s.flex}</b><span>egal welches (Serie)</span></div>`:""}
    <div class="tile"><b>${s.rec??"–"}</b><span>Wareneingang${p.packSize&&s.rec!=null?` (${veTxt(s.rec,p.packSize)})`:""}</span></div>
    <div class="tile"><b>${s.alloc}</b><span>zugeteilt</span></div>
    <div class="tile ${s.over?"bad":s.free===0?"ok":""}"><b>${s.free??"–"}</b><span>noch frei</span></div>
    <div class="tile ${s.rec!=null&&s.pre>s.rec?"bad":""}"><b>${s.rec==null?"–":Math.max(0,s.pre-s.rec)}</b><span>Fehlmenge</span></div>
  </div>
  ${(()=>{ /* vb-v267: woraus „zugeteilt“ besteht (Tommy, 02.12.: mehr zugeteilt als angeliefert) */ const os=ordersOf(pid).filter(o=>o.status!=="Storniert"&&(o.alloc||0)>0), g=f=>os.filter(f).reduce((t,o)=>t+(o.alloc||0),0);
    const old=g(o=>/Alte Zuteilung/.test(o.comment||"")), dl=g(o=>o.status==="Abgeholt"&&!/Alte Zuteilung/.test(o.comment||"")), et=g(o=>o.status!=="Abgeholt"&&isEt(o)), zt=g(o=>o.status!=="Abgeholt"&&!isEt(o));
    return s.alloc?`<p class="muted" style="margin:4px 0 0">Zugeteilt ${s.alloc} = ${old?`<b>${old} alte Zuteilung (Excel, schon früher bekommen)</b> + `:""}${dl} abgeholt/ausgeliefert + ${et} mit etron-Auftrag + ${zt} neu zugeteilt (ohne etron-Auftrag).${old&&s.over?` <span class="bad">Die alte Zuteilung stammt aus früherer Ware: der Wareneingang muss sie mit enthalten (alte Menge + neue Lieferung), sonst ist „zugeteilt“ zu hoch. Unten bei „Zubuchungen in etron“ → „Wareneingang auf … setzen“.</span>`:""}</p>`:""; })()}
  ${s.over?`<div class="note bad">Es sind ${s.alloc-s.rec} Stück mehr zugeteilt als geliefert. Bitte Zuteilungen reduzieren.</div>`:""}
  ${(p.etronArtId?(b=>foldPanel("pd-"+pid,`Produktdaten <span class="muted" style="font-size:.8em;font-weight:500">${p.articleNo?"Art.-Nr. "+esc(p.articleNo)+" · ":""}${p.price!=null?fmtPrice(p.price)+" · ":""}Wareneingang ${s.rec??"–"}</span>`,b)):(b=>`<div class="panel"><h2>Produktdaten</h2>${b}</div>`))(`
    <div class="form">
      <label class="wide">Produktname<input id="pd-name" value="${esc(p.name||"")}"></label>
      <label>Artikelnummer<input id="pd-articleNo" value="${esc(p.articleNo||"")}" placeholder="etron-Artikelnr."></label>
      <label>etron-Artikel-ID <span class="muted">(optional, hat Vorrang)</span><input id="pd-etronArtId" value="${esc(p.etronArtId||"")}" placeholder="z. B. 47411"></label>
      <label class="wide">etron-Link zum Artikel<span class="row" style="gap:6px;flex-wrap:nowrap"><input id="pd-etronUrl" type="url" value="${esc(p.etronUrl||"")}" placeholder="https://… (Adresse aus dem Browser kopieren)" style="flex:1">${/^https?:\/\//.test(p.etronUrl||"")?`<a class="btn" href="${esc(p.etronUrl)}" target="_blank" rel="noopener">Öffnen</a>`:""}</span></label>
      <label class="wide">Name in Kundennachrichten<input id="pd-msgName" value="${esc(p.msgName||"")}" placeholder="leer = Produktname (ohne Artikelnummer eintragen)"></label>
      <label>Preis (€ pro Stück)<input id="pd-price" value="${p.price!=null?esc(String(p.price).replace(".",",")):""}" placeholder="z. B. 49,90" inputmode="decimal">${etronOn()&&p.etronArtId?`<button type="button" class="sm" id="pd-etp" style="align-self:flex-start;margin-top:4px" title="Verkaufspreis aus etron holen">Preis aus etron holen</button>`:""}${p.etronPrice!=null&&p.price!=null&&Math.abs(p.price-p.etronPrice)>0.004?`<span class="bad" style="font-size:12px">etron: ${fmtPrice(p.etronPrice)}</span>`:""}</label>
      <label>Release<input id="pd-release" value="${esc(p.release||"")}" placeholder="JJJJ-MM-TT, Q2 2027"></label>
      <label>Serie<input id="pd-series" value="${esc(p.series||"")}" placeholder="z. B. Mega Evolution"></label>
      <label>Spiel<select id="pd-game">${gameOptions(gameOf(p))}</select></label>
      <label>Einheit<input id="pd-unit" value="${esc(p.unit||"")}"></label>
      <label>VE (Stück pro Karton)<input title="Verpackungseinheit" id="pd-packSize" type="number" min="1" step="1" value="${p.packSize??""}" placeholder="z. B. 8 Displays pro Karton"></label>
      ${veField("supplierOrdered","Beim Lieferanten bestellt",p)}
      ${veField("supplierConfirmed","Lieferant zugesagt",p)}
      ${veField("received","Wareneingang (verfügbar)",p)}
    </div>`)}
  <div class="panel"><div class="row spread"><h2>Zuteilung</h2>
    <div class="row">
      <select id="mode"><option value="prop">Proportional (fair verteilt)</option><option value="fifo" ${S.mode==="fifo"?"selected":""}>Nach Bestelldatum (wer zuerst kommt)</option></select><label class="row muted" style="gap:4px" title="Zuerst bekommt jeder Kunde 1 Stück (nach Bestelldatum, falls nicht genug für alle da ist), der Rest wird wie gewählt verteilt."><input type="checkbox" id="min1" ${S.min1?"checked":""}> Jeder mind. 1 Stück</label>${one1Box()}
      <button id="sug" ${s.rec==null?"disabled":""}>Vorschlag berechnen</button>
      ${sug?`<button class="pri" id="apply" ${S.canWrite?"":"disabled"}>${sug.nach?`Nachzuteilung übernehmen (+${sugSum} Stück)`:`Vorschlag übernehmen (${sugSum} Stück)`}</button><button id="dis">Verwerfen</button>`:""}
      <button id="close" ${s.alloc?"":"disabled"} title="Alle offenen Bestellungen mit Zuteilung auf Zugeteilt setzen">Zuteilung abschließen</button>
      <button id="rest" title="Alle offenen Bestellungen ohne Zuteilung auf Warteliste setzen">Rest auf Warteliste</button>
      ${etronOn()&&(p.etronArtId||p.articleNo||p.supCode)?`<button id="etchk" title="In etron nachsehen, ob Vorbesteller dieses Artikels schon einen Auftrag oder ein Angebot haben">etron-Aufträge prüfen</button>`:""}
    </div></div>
    ${prodDupesHtml(pid)}${flexFixHtml(pid)}${seriesOf(p)?servedHtml(siblings(p)):""}<div id="etchk-box">${etChkHtml(pid)}</div>
    ${!sug&&closed&&nFree>0&&!nCand?`<div class="note">Es sind ${nFree} Stück frei, aber keine Bestellung wartet noch auf Ware (alle haben ihre bestellte Menge oder sind storniert). Wer wieder Interesse hat: Status auf „Warteliste“ oder „Offen“ setzen, dann erscheint hier „Freie Menge nachzuteilen“.</div>`:""}
    ${sug?.nach&&Object.keys(sug.map).some(id=>LOCKED.has(S.orders[id]?.status)&&sug.map[id]>(S.orders[id].alloc||0))?`<div class="note">Einige Bestellungen mit mehr Stück haben schon einen etron-Auftrag. Ihr Status bleibt, im Kommentar steht dann „Menge im etron-Auftrag anpassen“. Das bitte in etron von Hand ändern.</div>`:""}
    ${!sug&&closed&&nFree>0&&nCand?`<div class="note">Es sind wieder <b>${nFree} Stück frei</b> (z. B. durch Storno oder Nachlieferung) und ${nCand} Bestellungen haben noch nicht alles bekommen. <button class="pri sm" id="nach">Freie Menge nachzuteilen</button><br><span class="muted">Bestehende Zuteilungen bleiben. Verteilt wird wie oben gewählt (proportional oder nach Bestelldatum, „mind. 1 Stück“ zählt mit). „Auftrag angelegt“ und „Abgeholt“ bleiben unverändert.</span></div>`:""}
    ${s.rec==null?'<p class="muted">Erst den Wareneingang eintragen, dann kann ein Vorschlag berechnet werden.</p>':sug?.nach?'<p class="muted">Nachzuteilung steht in der Spalte „Vorschlag“ (neue Gesamtmenge, in Klammern das Plus). Noch nichts gespeichert. Beim Übernehmen bekommen diese Bestellungen den Status „Zugeteilt“ und die Abholnachricht gilt wieder als offen.</p>':sug?'<p class="muted">Vorschlag steht in der Spalte „Vorschlag“. Noch nichts gespeichert.</p>':'<p class="muted">Zuteilungen können auch direkt in der Tabelle eingetragen werden. Bestellungen mit Status „Auftrag angelegt“ oder „Abgeholt“ bleiben beim Vorschlag unverändert.</p>'}
  </div>
  ${orderForm("pr", pid)}
  <div class="row spread"><h2>Bestellungen (${shown.length})</h2>
    <span class="row" style="gap:6px">${waBtn(waGroups(os.filter(o=>nameMatch(S.oq, S.customers[o.customerId])).map(o=>[o])))}${relBtn(os.map(o=>[o]),[pid])}${remBtn(os.map(o=>[o]))}${oqInput()}${sortSel()}<select id="fstat">${["aktiv","alle",...STATUSES,PICK_OPEN,MSG_OPEN].map(x=>`<option value="${x}" ${x===fstat?"selected":""}>${x==="aktiv"?"aktiv (offen, Warteliste, Nachricht offen)":x}</option>`).join("")}</select>${typeSel(fstat)}</span></div>
  <div id="waq-box">${waqHtml()}</div>
  <div class="tablebox"><table><thead><tr><th>Kunde</th><th class="n">Menge</th><th>Bestellt am</th><th>MA</th><th>Status</th><th class="n">Zuteilung</th>${sug?'<th class="n">Vorschlag</th>':""}<th>Auftrag</th><th>Nachricht</th><th>Kommentar</th></tr></thead><tbody>
  ${shown.map(o=>{const c=S.customers[o.customerId];const d=c?dupesOf(c):[];return `<tr data-o="${o.id}" class="${o.status==="Storniert"?"dim":""}">
    <td>${custFlags(c)}<a href="#kunde-${o.customerId}">${esc(c?.name||"?")}</a>${!o.productId?` <span class="pill s-Offen" title="${esc(orderLabel(o))}">egal welches</span>`:o.pairId?` <span class="gtag">Teil von „beide“</span>`:""}${d.length?` <span class="pill s-Warteliste" title="Ähnlich: ${esc(d.map(x=>x.name).join(", "))}">Dublette?</span>`:""}</td>
    <td class="n"><input type="number" min="0" data-f="qty" id="q-${o.id}" value="${o.qty??""}"></td>
    <td><input type="date" data-f="date" id="d-${o.id}" value="${esc(o.date||"")}"></td>
    <td class="mono">${esc(o.staff||"")}</td>
    <td><select data-f="status" id="s-${o.id}">${STATUSES.map(x=>`<option ${x===o.status?"selected":""}>${x}</option>`).join("")}</select>${o.etron&&o.status!=="Auftrag angelegt"?`<br><span class="pill" title="In etron gibt es einen Auftrag${o.etronOrder?" ("+esc(o.etronOrder)+")":""}">Auftrag ✓</span>`:""}</td>
    <td class="n"><input type="number" min="0" data-f="alloc" id="a-${o.id}" value="${o.alloc??""}"></td>
    ${sug?`<td class="n" style="font-weight:700;color:var(--accent)">${sug.map[o.id]??""}${sug.nach&&sug.map[o.id]!=null&&o.productId&&sug.map[o.id]>(o.alloc||0)?` <span class="muted">(+${sug.map[o.id]-(o.alloc||0)})</span>`:""}</td>`:""}
    <td style="text-align:center">${auftragBox([o])}</td><td>${msgBtn([o])}</td>
    <td><input class="c" data-f="comment" id="k-${o.id}" value="${esc(o.comment||"")}"></td></tr>`}).join("") || `<tr><td colspan="8" class="empty">Noch keine Bestellungen. Unten die erste erfassen.</td></tr>`}
  </tbody></table></div>`;
  // product fields
  $("#pd-game").onchange=e=>write("products",pid,{game:e.target.value}).then(ok=>ok&&toast("Gespeichert"));
  ["name","msgName","articleNo","etronArtId","etronUrl","release","series","unit","packSize","supplierOrdered","supplierConfirmed","received"].forEach(f=>{ const el=$("#pd-"+f); el.onchange=()=>{ const v=el.type==="number"?num(el.value):el.value.trim(); if(f==="packSize"&&v!=null&&!(v>=1&&Number.isInteger(v))){ el.value=p.packSize??""; return toast("Bitte eine ganze Zahl ab 1 eintragen."); } if(f==="name"&&!v){ el.value=p.name; return toast("Produktname darf nicht leer sein."); } if(f==="etronArtId"&&v&&!artIdOf(v)){ el.value=p.etronArtId||""; return toast("Bitte nur die Zahl eintragen, z. B. 47411."); } if(f==="etronUrl"&&v&&!/^https?:\/\//.test(v)) return toast("Bitte die vollständige Adresse mit https:// einfügen."); write("products",pid,{[f]:v}).then(ok=>ok&&toast("Gespeichert")); }; });
  bindFold();
  $("#pd-price").onchange=e=>{ const t=e.target.value.trim(), v=priceOf(t); if(t&&v==null){ e.target.value=p.price!=null?String(p.price).replace(".",","):""; return toast("Bitte einen Preis wie 49,90 eintragen."); } write("products",pid,{price:v}).then(ok=>ok&&toast(v==null?"Preis gelöscht":"Preis gespeichert: "+fmtPrice(v))); };
  const etp=$("#pd-etp"); if(etp) etp.onclick=async()=>{ etp.disabled=true; try{ const r=await etronCall("product_by_id",{id:artIdOf(p.etronArtId),code:p.articleNo||""}); if(typeof r.price!=="number") throw new Error("etron liefert keinen Preis");
      await write("products",pid,{price:r.price,etronPrice:r.price}); toast("Preis aus etron: "+fmtPrice(r.price)); }catch(e){ toast("Preis holen fehlgeschlagen: "+(e.message||e),6000); etp.disabled=false; } };
  bindEtSearch("pd", async x=>{ const patch={etronArtId:String(x.id)}; if(x.code) patch.articleNo=x.code; if(typeof x.price==="number"){ patch.etronPrice=x.price; if(p.price==null) patch.price=x.price; } if(await write("products",pid,patch)) toast(`Übernommen: etron-Artikel ${x.id}${x.code?", Art.-Nr. "+x.code:""}`,5000); });
  if(p.packSize) ["supplierOrdered","supplierConfirmed","received"].forEach(f=>{ const el=$("#ve-"+f); el.onchange=()=>{ const v=num(el.value); write("products",pid,{[f]:v==null?null:v*p.packSize}).then(ok=>ok&&toast(v==null?"Gespeichert":`Gespeichert: ${v*p.packSize} Stück`)); }; });
  bindAddVar(p);
  $("#arch").onclick=()=>write("products",pid,p.archived?{archived:false,restock:true}:{archived:true,restock:false}).then(ok=>ok&&toast(p.archived?"Wieder geöffnet: wartend auf Nachlieferung":"Zuteilung abgeschlossen"));
  $("#del").onclick=()=>{ const own=ordersOf(pid), fl=flexOf(pid);
    $("#delc").innerHTML=` <button class="sm danger" id="delok">Ja: Produkt und ${own.length} Bestellungen endgültig löschen</button>`;
    $("#delok").onclick=()=>{ const t=now(); S.doc.update(o=>{ o.products[pid]={deleted:true,updatedAt:t};
        for(const x of own) o.orders[x.id]={deleted:true,updatedAt:t};
        /* vb-v308: als ganz ersetzt stempeln (_ft "*"), sonst holt ein anderer PC mit altem Stand das gelöschte Produkt in die Bestellung zurück */
        for(const x of fl){ const old=o.orders[x.id], t2=Math.max(t,(old.updatedAt||0)+1), ch=(old.choices||[]).filter(c=>c!==pid); const {choices:_c,_ft:_f,...rest}=old;
          o.orders[x.id]= ch.length>1 ? {...rest,choices:ch,_ft:{"*":t2},updatedAt:t2} : ch.length===1 ? {...rest,productId:ch[0],_ft:{"*":t2},updatedAt:t2} : {deleted:true,updatedAt:t2}; } });
      toast("Produkt gelöscht"); location.hash="produkte"; }; };
  $("#fstat").onchange=e=>{S.fstat=e.target.value;render();}; bindTypeSel(); bindOq(); bindSort(); bindWaq();
  const reSug=()=>{ const m=$("#mode").value; S.sugg[pid]=S.sugg[pid].nach?{map:suggestRest(p,m),nach:true}:{map:suggest(p,m)}; };
  $("#mode").onchange=e=>{S.mode=e.target.value; if(S.sugg[pid]){reSug();render();}};
  $("#min1").onchange=e=>{S.min1=e.target.checked; try{localStorage.setItem("vb.min1",S.min1?"1":"");}catch(x){} if(S.sugg[pid]) reSug(); render();};
  bindOne1(()=>{ if(S.sugg[pid]) reSug(); }); bindFlexFix(pid); bindHealth(); if(seriesOf(p)) bindServed(siblings(p));
  const nb=$("#nach"); if(nb) nb.onclick=()=>{ S.sugg[pid]={map:suggestRest(p,$("#mode").value),nach:true}; dlog("INFO",`Nachzuteilung berechnet: ${nFree} frei`); render(); };
  $("#sug").onclick=()=>{ S.sugg[pid]={map:suggest(p,$("#mode").value)}; render(); };
  if (sug){ $("#dis").onclick=()=>{delete S.sugg[pid];render();};
    $("#apply").onclick=async()=>{ const b=$("#apply"); b.disabled=true; const ch=Object.entries(sug.map).filter(([id,v])=>S.orders[id] && (S.orders[id].alloc!==v || !S.orders[id].productId) && !(!S.orders[id].productId && !v));
      // Nachzuteilung: wer mehr bekommt, steht danach auf „Zugeteilt“; eine schon gesendete Abholnachricht gilt wieder als offen (neue Stückzahl).
      const patchOf=(id,v)=>{ const o=S.orders[id]; const pt=o.productId?{alloc:v}:{alloc:v,productId:pid,comment:[o.comment,`war: ${orderLabel(o)}`].filter(Boolean).join(" · ")};
        const plus=v-(o.productId?(o.alloc||0):0);
        if(sug.nach&&plus>0){ if(LOCKED.has(o.status)) pt.comment=[o.comment,`+${plus} nachzugeteilt am ${fmtDate(today())}: Menge im etron-Auftrag${o.etronOrder?" "+o.etronOrder:""} anpassen`].filter(Boolean).join(" · "); else pt.status="Zugeteilt"; if(o.notified) pt.notified=null; } return pt; };
      try{ await pool(ch, ([id,v])=>S.db.collection("orders").doc(id).update(patchOf(id,v))); delete S.sugg[pid]; if(sug.nach) dlog("INFO",`Nachzuteilung übernommen: ${ch.length} Bestellungen`); toast(sug.nach?`${ch.length} Bestellungen nachzugeteilt (Status Zugeteilt). Abholnachrichten sind offen.`:`${ch.length} Zuteilungen gespeichert`,5000); render(); }catch(e){ toast("Nicht alles gespeichert: "+(e.message||e.code)); b.disabled=false; } }; }
  bindRest(()=>ordersOf(pid)); // „egal welches“ nur auf der Serienseite
  $("#close").onclick=async()=>{ const ch=ordersOf(pid).filter(o=>o.status==="Offen"&&(o.alloc||0)>0); if(!ch.length) return toast("Keine offene Bestellung mit Zuteilung.");
    try{ await pool(ch,o=>S.db.collection("orders").doc(o.id).update({status:"Zugeteilt"})); toast(`${ch.length} Bestellungen auf Zugeteilt gesetzt. Jetzt im etron-Export.`);}catch(e){toast("Fehler: "+(e.message||e.code));} };
  bindEtChk(pid);
  bindRows(); bindOrderForm("pr");
}

// Häkchen „Auftrag angelegt“: an = Auftrag in etron angelegt, aus = zurück auf Zugeteilt
S.doneNow = new Set();
function auftragBox(list){
  const os=list.filter(o=>o&&o.productId&&((o.alloc||0)>0||o.status==="Warteliste")&&o.status!=="Storniert"); if(!os.length) return `<span class="muted" title="Erst zuteilen">–</span>`;
  const on=os.every(o=>LOCKED.has(o.status)||isEt(o));
  return `<input type="checkbox" class="auftrag" data-auftrag="${os.map(o=>o.id).join(",")}" id="au-${os[0].id}" ${on?"checked":""} title="${on?"Auftrag in etron angelegt":"Haken setzen, wenn der Auftrag in etron angelegt ist"}">`;
}
function bindAuftrag(){
  app.querySelectorAll("[data-msg]").forEach(b=>b.onclick=()=>msgDialog(b.dataset.msg.split(",")));
  app.querySelectorAll("[data-copy]").forEach(b=>b.onclick=()=>quickCopy(b.dataset.copy.split(",")));
  app.querySelectorAll("[data-auftrag]").forEach(el=>el.onchange=async()=>{ const ids=el.dataset.auftrag.split(","); const on=el.checked;
    ids.forEach(id=>on?S.doneNow.add(id):S.doneNow.delete(id));
    // Status nur bei Offen/Zugeteilt ↔ Auftrag angelegt umstellen; Warteliste usw. bleibt, der Haken steht extra (vb-v249)
    await pool(ids, id=>{ const o=S.orders[id]||{}; const st=on?(["Offen","Zugeteilt"].includes(o.status)?"Auftrag angelegt":o.status):(o.status==="Auftrag angelegt"?"Zugeteilt":o.status); return S.db.collection("orders").doc(id).update({status:st,etron:on}); });
    toast(on?"Auftrag angelegt ✓":"Auftrag-Haken entfernt"); });
}
function bindRows(){
  bindAuftrag();
  app.querySelectorAll("tr[data-o] [data-f]").forEach(el=>el.onchange=async()=>{ const id=el.closest("tr").dataset.o, f=el.dataset.f;
    let v = el.type==="number"?num(el.value):el.value.trim();
    if (f==="status" && v==="Storniert") return cancelOrders([id]);
    if (f==="alloc") return saveAlloc(id, v);
    const o=S.orders[id]; const patch={[f]:v};
    // Auftrag-Haken bleibt beim Statuswechsel (z. B. Auftrag angelegt → Warteliste), vb-v249
    if (f==="status" && o && o.status==="Auftrag angelegt" && v!=="Auftrag angelegt" && v!=="Zugeteilt" && v!=="Offen") patch.etron=true;
    if (f==="status" && v==="Auftrag angelegt") patch.etron=true;
    if (f==="status" && o?.served) patch.served=null;
    if (f==="status" && v==="Offen" && o && isResolvedFlex(o) && !(o.alloc>0)) Object.assign(patch, unflex(o), {status:"Offen"});
    write("orders",id,patch).then(ok=>ok&&toast(patch.productId===null?"Wieder offen: „egal welches“":"Gespeichert")); });
}

// ---------- Nachrichten an Kunden
const DEFAULT_TEMPLATES = [
  { id: "t-abholbereit", name: "Abholbereit", text: "Hallo {Vorname},\nDeine Vorbestellung von {Stück}x {Spiel} {Produkt} ist angekommen.\nDu kannst sie ab {Tag} im Shop abholen.\n\nLiebe Grüße\nHive Games\n{Mitarbeiter}" },
  { id: "t-release", name: "Releaseinfo", text: "Hallo {Vorname},\ndeine Vorbestellung von {Stück}x {Spiel} {Produkt} ist ab {Releasetag} im Shop zur Abholung bereit. Wir melden uns, sobald die Ware da ist.\n\nLiebe Grüße\nHive Games\n{Mitarbeiter}" },
  { id: "t-erinnerung", name: "Abholerinnerung", text: "Hallo {Vorname},\nkleine Erinnerung: deine Vorbestellung von {Stück}x {Spiel} {Produkt} liegt im Shop für dich bereit. Bitte hol sie bei deinem nächsten Besuch ab.\n\nLiebe Grüße\nHive Games\n{Mitarbeiter}" },
  { id: "t-erinnerung-auftrag", name: "Abholerinnerung Auftrag", text: "Hallo {Vorname},\nkleine Erinnerung: deine Bestellung {Auftrag} ({Produkt}) liegt seit {Tage} Tagen im Shop für dich bereit. Bitte hol sie bei deinem nächsten Besuch ab.\n\nLiebe Grüße\nHive Games\n{Mitarbeiter}" },
  { id: "t-storno", name: "Storno", text: "Hallo {Vorname},\nleider müssen wir deine Vorbestellung von {Produkt} stornieren, da wir nicht genug Ware bekommen haben. Das tut uns sehr leid.\n\nLiebe Grüße\nHive Games\n{Mitarbeiter}" },
  { id: "t-warteliste", name: "Warteliste", text: "Hallo {Vorname},\nvon {Produkt} haben wir leider nicht genug für alle Vorbestellungen bekommen. Du stehst auf der Warteliste und wir melden uns, sobald eine Nachlieferung kommt.\n\nLiebe Grüße\nHive Games\n{Mitarbeiter}" },
];
function templates(){ const all = Object.values(S.templates||{}); const ids = new Set(all.map(t=>t.id)); const own = all.filter(t=>!t.hidden); return [...own, ...DEFAULT_TEMPLATES.filter(t=>!ids.has(t.id))].sort((a,b)=>(a.order??99)-(b.order??99)||a.name.localeCompare(b.name)); }
const autoTplId = os => os.find(o=>o.status==="Storniert"&&!o.served)?"t-storno":os.find(o=>o.status==="Warteliste")?"t-warteliste":"t-abholbereit";
const QUICK = {"t-abholbereit":"Abholung","t-storno":"Storno","t-warteliste":"Warteliste"};
function quickTpl(os){ if(!os.some(o=>["Zugeteilt","Auftrag angelegt","Abgeholt","Storniert","Warteliste"].includes(o.status)&&!o.served)) return null; return templates().find(t=>t.id===autoTplId(os))||null; }
async function copyText(txt){ try{ await navigator.clipboard.writeText(txt); return true; }
  catch(e){ const ta=document.createElement("textarea"); ta.value=txt; document.body.appendChild(ta); ta.select(); let ok=false; try{ ok=document.execCommand("copy"); }catch(_){} ta.remove(); return ok; } }
const markSent = (os, t) => pool(os, o=>S.db.collection("orders").doc(o.id).update({notified:{date:today(),template:t?.name||"Eigene Nachricht",tid:t?.id||"",staff:staff()}}));
async function quickCopy(ids){ if(needStaff()) return; const os=ids.map(id=>S.orders[id]).filter(Boolean); const t=quickTpl(os); if(!t) return;
  if(!await copyText(fillTemplate(t.text,os))) return toast("Kopieren nicht möglich, bitte über „Nachricht“");
  await markSent(os, t); toast(`„${t.name}“ kopiert und als gesendet markiert`); }
const TID_BY_NAME = {Abholbereit:"t-abholbereit", Storno:"t-storno", Warteliste:"t-warteliste"};
const MSG_OPEN = "Nachricht noch nicht gesendet";
// „aktiv“ = noch offen: Status Offen oder Warteliste. Während ein Zuteilungsvorschlag offen ist, auch Zugeteilte (die der Vorschlag ändern kann).
// Eine noch nicht gesendete Nachricht (Abholung/Storno/Warteliste) ist eine offene Aufgabe und zählt deshalb auch als aktiv (Tommy, 25.11.).
const isActive = (o, sug) => o.status==="Offen" || o.status==="Warteliste" || (!!sug && o.status==="Zugeteilt") || msgOpen([o]);
const MSG_TYPES = [["","alle Nachrichtentypen"],["t-abholbereit","nur Abholung"],["t-storno","nur Storno"],["t-warteliste","nur Warteliste"]];
const msgOpenType = list => msgOpen(list) && (!S.mtype || autoTplId(list.filter(o=>o&&!o.served&&["Zugeteilt","Auftrag angelegt","Storniert","Warteliste"].includes(o.status)))===S.mtype);
const typeSel = f => f===MSG_OPEN ? `<select id="ftype" aria-label="Nachrichtentyp">${MSG_TYPES.map(([v,t])=>`<option value="${v}" ${v===(S.mtype||"")?"selected":""}>${t}</option>`).join("")}</select>` : "";
function bindTypeSel(){ const el=$("#ftype"); if(el) el.onchange=e=>{S.mtype=e.target.value;render();}; }
const notifiedTid = n => n ? (n.tid || TID_BY_NAME[n.template] || "") : null;
// offen = Status braucht eine Nachricht, und die passende (Abholung/Storno/Warteliste) wurde noch nicht gesendet
function msgOpen(list){ const os=list.filter(o=>o&&!o.served&&["Zugeteilt","Auftrag angelegt","Storniert","Warteliste"].includes(o.status)); if(!os.length) return false;
  const want=autoTplId(os); const n=os.find(o=>o.notified)?.notified; if(!n) return true;
  const got=notifiedTid(n); return Object.values(TID_BY_NAME).includes(got) ? got!==want : false; } // eigene Nachricht gilt als gesendet
function msgClass(n, os){ if(!n || (os && msgOpen(os))) return "msg-new"; const id=notifiedTid(n); return id==="t-storno"?"msg-storno":id==="t-warteliste"?"msg-wait":"msg-ok"; }
function msgBtn(list){ const os=list.filter(Boolean); if(!os.length) return ""; const n=os.find(o=>o.notified)?.notified;
  const q=quickTpl(os);
  let wa1 = ""; if(S.waqPage && q && msgOpenType(os)){ const c=S.customers[os[0].customerId], cp=contactParts(c); const ids=os.map(o=>o.id).join(",");
    wa1 = cp.wa&&!c?.noWhatsapp ? `<a class="btn sm" data-wa1="${ids}" href="${esc(waLink(cp.wa,fillTemplate(q.text,os,today())))}" ${waTarget()} title="WhatsApp mit fertigem Text öffnen (${esc(q.name)})">📱</a>` : `<button class="sm" data-wa1="${ids}" title="WhatsApp nur für diesen Kunden: keine Nummer oder kein WhatsApp, Text kopieren">📱</button>`; }
  return `<span class="row" style="gap:4px;flex-wrap:wrap;min-width:0">${wa1}${q?`<button class="sm" data-copy="${os.map(o=>o.id).join(",")}" title="Text „${esc(q.name)}“ mit heutigem Datum kopieren und als gesendet markieren">📋 ${esc(QUICK[q.id]||q.name)}</button>`:""}<button class="sm ${msgClass(n, os)}" data-msg="${os.map(o=>o.id).join(",")}" title="${n?`Zuletzt: ${esc(n.template)} am ${fmtDate(n.date)} (${esc(n.staff||"")})`:"Noch keine Nachricht gesendet"}">${n?"✓ ":""}Nachricht</button>${S.customers[os[0].customerId]?.noWhatsapp?`<span class="pill" style="background:var(--grey-soft)" title="Kunde hat kein WhatsApp: per SMS schicken">SMS</span>`:""}</span>`; }
const firstName = n => (n||"").trim().split(/\s+/)[0] || "";
const WEEKDAYS=["Sonntag","Montag","Dienstag","Mittwoch","Donnerstag","Freitag","Samstag"];
const fmtTag = d => d ? WEEKDAYS[new Date(d+"T12:00:00").getDay()]+", "+fmtDate(d) : "";
const spielOf = os => [...new Set(os.map(o=>gameOf(S.products[o.productId||(o.choices||[])[0]])))].join(" und ");
function fillTemplate(text, os, tag){
  const o=os[0], c=S.customers[o.customerId]||{}; const np=nameParts(c);
  const mn=id=>{ const p=S.products[id]; return p?(p.msgName||p.name):"?"; };
  const prod=os.map(x=>x.productId?mn(x.productId):(x.choices||[]).map(mn).join(" oder ")).join(" und ");
  const menge=os.map(x=>x.alloc||x.qty||"").filter(Boolean).join(" + ");
  // {Bestellt}: bestellte Menge. {Teillieferung}: nur wenn weniger zugeteilt als bestellt ein fertiger Satz, sonst leer (Tommy, 25.11.).
  const bestellt=os.map(x=>x.qty||"").filter(Boolean).join(" + ");
  const part=os.filter(x=>(x.alloc||0)>0&&(x.qty||0)>(x.alloc||0));
  const teil=part.length?`Leider konnten wir ${part.length===1?`nur ${part[0].alloc} von ${part[0].qty} bestellten Stück`:"nicht alle bestellten Stück"} für dich reservieren.`:"";
  // {Releasetag}: Release-Datum der Produkte (Tommy, 27.11.), z. B. „20.11.2026“ oder „Q2 2027“.
  const rel=[...new Set(os.map(x=>x.productId?S.products[x.productId]?.release:(x.choices||[]).map(id=>S.products[id]?.release).find(Boolean)).filter(Boolean).map(relTxt))].join(" bzw. ");
  const pr=os.map(x=>{ const id=x.productId||(x.choices||[])[0]; return S.products[id]?.price; });
  const preis=[...new Set(pr.filter(v=>v!=null).map(fmtPrice))].join(" bzw. ");
  const gesamt=pr.every(v=>v!=null)&&pr.length?fmtPrice(os.reduce((t,x,i)=>t+pr[i]*(x.alloc||x.qty||0),0)):"";
  const map={ Preis: preis, Gesamtpreis: gesamt, Releasetag: rel||"Release", Bestellt: String(bestellt), Teillieferung: teil, Vorname: np.first, Nachname: np.last, Name: c.name||"", Produkt: prod, Menge: String(menge), "Stück": String(os.map(x=>x.alloc||x.qty||"").filter(Boolean).join(" + ")), Stueck: String(menge), Mitarbeiter: staffName(), Datum: fmtDate(today()), Spiel: spielOf(os), Tag: fmtTag(tag||today()) };
  return text.replace(/\{([\wÄÖÜäöüß]+)\}/g, (m,k)=> k in map ? map[k] : m).replace(/[ \t]+\n/g,"\n").replace(/\n{3,}/g,"\n\n");
}
// Telefon/E-Mail einzeln bearbeiten; sonstiger Text im Kontaktfeld bleibt erhalten
function contactFields(c){ const t=c?.contact||""; const mail=(t.match(/[^\s·,;]+@[^\s·,;]+/)||[])[0]||""; const tel=((t.replace(mail,"").match(/\+?[\d][\d\s/()-]{5,}/)||[])[0]||"").trim();
  const rest=t.replace(mail,"").replace(tel,"").replace(/^[\s·,;]+|[\s·,;]+$/g,"").replace(/\s*[·,;]\s*[·,;]\s*/g," · ").trim(); return { tel, mail, rest }; }
const joinContact = (tel, mail, c) => [tel.trim(), mail.trim(), contactFields(c).rest].filter(Boolean).join(" · ");
function contactParts(c){ const t=c?.contact||""; const mail=(t.match(/[^\s·,;]+@[^\s·,;]+/)||[])[0]||"";
  let tel=(t.replace(mail,"").match(/\+?[\d][\d\s/()-]{5,}/)||[])[0]||""; tel=tel.replace(/[^\d+]/g,"");
  const wa = tel ? (tel.startsWith("+") ? tel.slice(1) : tel.startsWith("00") ? tel.slice(2) : tel.startsWith("0") ? "43"+tel.slice(1) : tel) : "";
  return { mail, tel, wa }; }
// ---------- WhatsApp nacheinander (halbautomatisch): die App öffnet WhatsApp mit fertigem Text, gesendet wird von Hand.
// Nichts geht über fremde Server: der Text steht nur im Link, den WhatsApp auf diesem PC öffnet.
const waGroups = list => list.filter(r=>r.length&&msgOpenType(r)&&quickTpl(r));
const waBtn = groups => groups.length?`<button class="sm" id="waq-go" data-wag="${esc(groups.map(r=>r.map(o=>o.id).join(",")).join(";"))}" title="Für alle mit offener Nachricht nacheinander WhatsApp mit dem fertigen Text öffnen">📱 WhatsApp nacheinander (${groups.length})</button>`:"";
// Release-Info an alle (Tommy, 30.11.): alle aktiven Vorbestellungen (nicht storniert/abgeholt, Warteliste nur auf Wunsch),
// Vorlage „Releaseinfo“, {Releasetag} = gewähltes Abholdatum. Gesendet wird in WhatsApp von Hand; markiert in o.relInfo (nicht doppelt).
const relTpl = () => templates().find(t=>t.id==="t-release")||DEFAULT_TEMPLATES.find(t=>t.id==="t-release");
const relCand = (o, wl) => o && !["Storniert","Abgeholt"].includes(o.status) && (wl || o.status!=="Warteliste") && !(o.relInfo?.date) && (o.qty||0)>0;
const relGroups = (groups, wl) => groups.map(r=>r.filter(o=>relCand(o,wl))).filter(r=>r.length);
const relBtn = (groups, pids) => { const n=relGroups(groups,false).length, nw=relGroups(groups,true).length; return nw?`<button class="sm" id="rel-go" data-relg="${esc(groups.map(r=>r.map(o=>o.id).join(",")).join(";"))}" data-relp="${esc(pids.join(","))}" title="Allen aktiven Vorbesteller nacheinander per WhatsApp die Release-Info schicken (Vorlage „Releaseinfo“, Abholdatum wählbar)">📢 Release-Info an alle (${n})</button>`:""; };
// Abhol-Erinnerung (Tommy, 03.12.): alle mit Zuteilung oder etron-Auftrag, die noch nicht abgeholt haben. Markiert o.remind (nicht zweimal am selben Tag).
const PICK_OPEN = "noch nicht abgeholt";
const pickOpen = o => !!o && ((o.status==="Zugeteilt"&&(o.alloc||0)>0) || o.status==="Auftrag angelegt");
const remTpl = () => templates().find(t=>t.id==="t-erinnerung")||DEFAULT_TEMPLATES.find(t=>t.id==="t-erinnerung");
const remGroups = groups => groups.map(r=>r.filter(o=>pickOpen(o)&&o.remind?.date!==today())).filter(r=>r.length);
const remBtn = groups => { const n=remGroups(groups).length; return n?`<button class="sm" id="rem-go" data-remg="${esc(remGroups(groups).map(r=>r.map(o=>o.id).join(",")).join(";"))}" title="Allen, die zugeteilt oder einen etron-Auftrag haben und noch nicht abgeholt haben, nacheinander per WhatsApp eine Erinnerung schicken (Vorlage „Abholerinnerung“)">🔔 Abhol-Erinnerung (${n})</button>`:""; };
const markRem = os => { remNote(os); return pool(os, o=>S.db.collection("orders").doc(o.id).update({remind:{date:today(),staff:staff()},notified:{date:today(),template:remTpl()?.name||"Abholerinnerung",tid:"t-erinnerung",staff:staff()}})); };
// Abhol-Erinnerung auch als interne Notiz im etron-Auftrag vermerken (wie die Seite „Abholungen“), damit Hermes und die
// Seite „Abholungen“ sie sehen und zählen (Tommy, 03.12.). Läuft im Hintergrund; schlägt es fehl, gibt es nur einen Hinweis.
async function remNote(os){ if(!etronOn()||S.desktop) return; const names=[...new Set(os.filter(isEt).flatMap(o=>String(o.etronOrder||"").split(/,\s*/)).map(x=>x.trim()).filter(Boolean))]; if(!names.length) return;
  try{ const c=await ewCfg(); if(!c?.key) return;
    for(const so of ewList(await ewCall(c,"GET","/search_read/sale.order",{domain:[["name","in",names]],fields:["id","name","state"],limit:20}))){ if(!["sale","done"].includes(so.state)) continue;
      const prev=ewList(await ewCall(c,"GET","/search_read/mail.message",{domain:["&","&",["model","=","sale.order"],["res_id","=",so.id],["body","ilike","Abholerinnerung"]],fields:["body"],limit:50})).filter(m=>String(m.body||"").replace(/<[^>]*>/g," ").trim().startsWith("Abholerinnerung")).length;
      await ewCall(c,"POST","/call/sale.order/message_post",null,{ids:[so.id],args:[],kwargs:{body:`Abholerinnerung ${prev+1} per WhatsApp am ${fmtDate(today())}${staffName()?" ("+staffName()+")":""}`,message_type:"comment",subtype_xmlid:"mail.mt_note"}});
      dlog("INFO",`Abholerinnerung ${prev+1} (Vorbestellung) in etron vermerkt (Auftrag ${so.id})`); } }
  catch(e){ dlog("WARN","Abholerinnerung in etron vermerken: "+(e.message||e)); toast("Erinnerung gespeichert, aber nicht im etron-Auftrag vermerkt: "+(e.message||e),6000); } }
// Abholdatum vorschlagen: Release des Produkts, wenn es ein Datum in der Zukunft ist, sonst heute
const relDay = pids => { const d=pids.map(id=>String(S.products[id]?.release||"")).find(r=>/^\d{4}-\d{2}-\d{2}$/.test(r)&&r>=today()); return d||today(); };
const markRel = (os, tag) => pool(os, o=>S.db.collection("orders").doc(o.id).update({relInfo:{date:today(),pickup:tag||"",staff:staff()},notified:{date:today(),template:relTpl()?.name||"Releaseinfo",tid:relTpl()?.id||"t-release",staff:staff()}}));
const waqTpl = (q, os) => q.rel ? relTpl() : q.rem ? remTpl() : quickTpl(os);
const waqFill = (q, t, os) => t ? (q.rel ? fillTemplate(String(t.text).replace(/\{Releasetag\}/g,"{Tag}"), os, q.tag) : fillTemplate(t.text, os, q.tag)) : "";
// Womit WhatsApp geöffnet wird: Einstellung pro PC (Einstellungen → WhatsApp). Standard: WhatsApp-App am PC (Tommy, 25.11.).
const waMode = () => { try{ return localStorage.getItem("vb.wamode3")||"app"; }catch(e){ return "app"; } };
const setWaMode = v => { try{ localStorage.setItem("vb.wamode3", v==="web"?"web":"app"); }catch(e){} dlog("INFO","WhatsApp-Modus: "+v); };
const waTarget = () => waMode()==="web" ? 'target="_blank" rel="noopener"' : "";
// Einmalige Bereinigung (Tommy, 25.11.): importierte Bestellungen ohne „Bestellt am“ bekommen 01.11.2026, leeres Kürzel wird „TU“. Nichts Vorhandenes wird überschrieben.
const FIX_DATE="2026-11-01", FIX_STAFF="TU";
// Auch unlesbare Daten (z. B. „1.11.2026“ oder Excel-Zahlen aus dem Import), fehlendes Kürzel und fehlender Status werden erkannt.
const isoOk = d => /^\d{4}-\d{2}-\d{2}$/.test(String(d||""));
const isoFix = d => { const t=String(d??"").trim(); if(!t) return FIX_DATE; let m;
  if(m=t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)) return `${m[1]}-${m[2].padStart(2,"0")}-${m[3].padStart(2,"0")}`;
  if(m=t.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})$/)) return `${m[3].length===2?"20"+m[3]:m[3]}-${m[2].padStart(2,"0")}-${m[1].padStart(2,"0")}`;
  if(/^\d{5}(\.\d+)?$/.test(t)){ const x=new Date(Date.UTC(1899,11,30)+Math.floor(+t)*864e5); return x.toISOString().slice(0,10); }
  return FIX_DATE; };
const fixNeed = o => !isoOk(o.date) || !String(o.staff||"").trim() || !STATUSES.includes(o.status);
const fixTargets = () => Object.entries(S.orders).filter(([id,o])=>o&&!o.deleted&&fixNeed(o));
function fixPanel(){ const t=fixTargets(); if(!t.length) return "";
  const nd=t.filter(([,o])=>!isoOk(o.date)).length, ns=t.filter(([,o])=>!String(o.staff||"").trim()).length, nt=t.filter(([,o])=>!STATUSES.includes(o.status)).length;
  return `<div class="panel"><h2>Unvollständige Bestellungen</h2><p>${t.length} Bestellungen sind unvollständig: ${[nd?`${nd} ohne gültiges „Bestellt am“`:"",ns?`${ns} ohne Mitarbeiter-Kürzel`:"",nt?`${nt} ohne Status`:""].filter(Boolean).join(", ")}.</p>
  <div class="row"><button id="fixd" ${S.canWrite?"":"disabled"}>Ergänzen</button><span id="fixc"></span></div>
  <p class="muted">Fehlendes Datum wird ${fmtDate(FIX_DATE)} (ein lesbares Datum wie „1.11.2026“ wird nur umgewandelt), fehlendes Kürzel ${FIX_STAFF}, fehlender Status „Offen“. Vorhandene Angaben bleiben unverändert.</p></div>`; }
function bindFix(){ const b=$("#fixd"); if(!b) return; b.onclick=()=>{ const t=fixTargets();
  $("#fixc").innerHTML=` <button class="sm danger" id="fixok">Ja, ${t.length} Bestellungen ändern</button>`;
  $("#fixok").onclick=()=>{ const ts=now(); let n=0; S.doc.update(d=>{ for(const [id] of t){ const o=d.orders[id]; if(!o||o.deleted||!fixNeed(o)) continue; if(!isoOk(o.date)) o.date=isoFix(o.date); if(!String(o.staff||"").trim()) o.staff=FIX_STAFF; if(!STATUSES.includes(o.status)) o.status="Offen"; o.updatedAt=ts; n++; } });
    dlog("INFO",`Bereinigung: ${n} unvollständige Bestellungen ergänzt`); toast(`${n} Bestellungen ergänzt`); render(); }; }; }
function waPanel(){ return `<div class="panel"><h2>WhatsApp</h2><p class="muted">Gilt für den 📱-Knopf und „WhatsApp nacheinander“ auf diesem PC.</p>
  <div class="row"><label class="row" style="gap:6px"><input type="radio" name="wamode" value="app" ${waMode()==="app"?"checked":""}> WhatsApp-App am PC</label><label class="row" style="gap:6px"><input type="radio" name="wamode" value="web" ${waMode()==="web"?"checked":""}> WhatsApp Web (Browser-Tab)</label></div>
  <p class="muted">Bei der App fragt Chrome beim ersten Mal „WhatsApp öffnen?“. Dort „Immer erlauben“ anhaken, dann geht sie künftig direkt auf.</p></div>`; }
// Web: immer derselbe Tab (Name "vb-whatsapp"), damit nicht für jeden Kunden ein neuer Tab aufgeht
const waWeb = (num, txt) => `https://web.whatsapp.com/send?phone=${num}&text=${encodeURIComponent(txt)}`;
// WhatsApp Web immer im selben Tab „vb-wa“ öffnen, damit nicht pro Kunde ein neuer Tab entsteht (Tommy, 25.11.).
// Klappt das nicht (Pop-up blockiert), läuft der Klick normal weiter über den Link (neuer Tab) mit Prüfung und Hinweis.
function waTab(e, url){ if(waMode()!=="web") return false; let w=null; try{ w=window.open(url,"vb-wa"); }catch(x){ dlog("WARN","WhatsApp-Tab: "+(x.message||x)); }
  if(!w){ dlog("WARN","WhatsApp-Tab blockiert, öffne als neuen Tab"); return false; } e.preventDefault(); try{ w.focus(); }catch(x){} dlog("INFO","WhatsApp Web im selben Tab geöffnet"); return true; }
const waLink = (num, txt) => waMode()==="web" ? waWeb(num,txt) : `whatsapp://send?phone=${num}&text=${encodeURIComponent(txt)}`;
function waqHtml(){ const q=S.waq; if(!q) return ""; const n=q.list.length;
  if(q.i>=n){ return `<div class="panel" id="waq"><div class="row spread"><h2>WhatsApp: fertig</h2><button class="sm" id="waq-x">Schließen</button></div>
    <p>${q.sent} Nachrichten erledigt und als gesendet markiert.${q.skipped.length?` Übersprungen (${q.skipped.length}): ${q.skipped.map(ids=>{ const o=S.orders[ids[0]]; const c=S.customers[o?.customerId]; return c?`<a href="#kunde-${o.customerId}">${esc(c.name)}</a>`:""; }).join(", ")}`:""}</p>
    <p class="muted">Bitte in WhatsApp kurz prüfen, ob alle wirklich gesendet sind. Eine nicht gesendete Nachricht kannst du beim Kunden über „Nachricht“ erneut schicken.</p></div>`; }
  const os=q.list[q.i].map(id=>S.orders[id]).filter(Boolean); const c=S.customers[os[0]?.customerId]||{}; const cp=contactParts(c); const t=os.length?waqTpl(q,os):null;
  const canWa=!!cp.wa&&!c.noWhatsapp&&!!t; if(q.txtI!==q.i||q.txtTag!==q.tag){ q.txt=waqFill(q,t,os); q.txtI=q.i; q.txtTag=q.tag; } const txt=q.txt;
  const needTag=q.rel||!q.rem&&q.list.some(ids=>{ const l=ids.map(id=>S.orders[id]).filter(Boolean); return l.length&&autoTplId(l)==="t-abholbereit"; });
  return `<div class="panel" id="waq"><div class="row spread"><h2>${q.rel?"📢 Release-Info · ":q.rem?"🔔 Abhol-Erinnerung · ":""}${n>1?`WhatsApp nacheinander · ${q.i+1} von ${n}`:"WhatsApp an einen Kunden"}</h2><span class="row" style="gap:6px">
      ${q.rel&&q.i===0?`<label class="row muted" style="gap:4px" title="Auch Kunden auf der Warteliste die Release-Info schicken"><input type="checkbox" id="rel-wl" ${q.wl?"checked":""}> auch Warteliste</label>`:""}
      ${needTag?`<label class="row muted" style="gap:4px">Abholung ab <input type="date" id="waq-tag" value="${esc(q.tag)}"></label>`:""}
      <select id="waq-mode" title="Womit WhatsApp geöffnet wird"><option value="web" ${waMode()==="web"?"selected":""}>WhatsApp Web (Browser-Tab)</option><option value="app" ${waMode()==="app"?"selected":""}>WhatsApp-App am PC</option></select>
      <button class="sm" id="waq-x">Beenden</button></span></div>
    <p><b><a href="#kunde-${os[0]?.customerId||""}">${esc(c.name||"?")}</a></b> <span class="muted">${esc(cp.tel||"keine Telefonnummer")} · Vorlage „${esc(t?.name||"-")}“</span></p>
    ${canWa?"":`<div class="note bad">${!t?"Für diesen Kunden ist keine Nachricht mehr offen.":!cp.wa?"Keine Telefonnummer hinterlegt.":"Bei diesem Kunden ist „kein WhatsApp“ eingetragen."} ${t?"Text kopieren und anders schicken, oder überspringen.":"Bitte überspringen."}</div>`}
    <textarea id="waq-t" rows="6" style="width:100%">${esc(txt)}</textarea>
    <div class="row">${canWa?`<a class="btn pri" id="waq-open" href="${esc(waLink(cp.wa,txt))}" ${waTarget()}>WhatsApp öffnen und weiter</a>`:t?`<button class="pri" id="waq-copy">Text kopieren, als gesendet markieren und weiter</button>`:""}
      <button id="waq-skip">Überspringen</button><span class="muted">In WhatsApp nur noch auf Senden drücken, dann hier weiter.</span></div>
    ${canWa?`<details class="muted"><summary>Geht nichts auf?</summary><p>1. <button type="button" class="sm" id="waq-win">Anders öffnen</button> 2. <button type="button" class="sm" id="waq-cpl">Link kopieren</button> und in einem Chrome-Tab in die Adresszeile einfügen. 3. Oder den Text oben kopieren und in WhatsApp selbst einfügen.</p><p class="mono" style="word-break:break-all;font-size:11px">${esc(waLink(cp.wa,txt).slice(0,160))}…</p></details>`:""}<div id="waq-fb">${waqFb(q,cp)}</div></div>`; }
// Hinweis nach dem Klick: steht in S.waq, damit er ein Neuzeichnen der Seite übersteht.
function waqFb(q,cp){ const u=q.txt!=null?q.txt:""; if(!q.fb) return "";
  if(q.fb==="opened") return `<div class="note">Geöffnet. Nach dem Senden: <button class="sm pri" id="waq-ok">Als gesendet markieren und weiter</button></div>`;
  if(q.fb==="blocked") return `<div class="note bad">Chrome hat das Fenster blockiert. Oben rechts in der Adresszeile auf das Symbol „Pop-up blockiert“ klicken und für diese Seite immer erlauben, dann nochmal „Anders öffnen“.</div>`;
  return `<div class="note bad">WhatsApp scheint sich nicht geöffnet zu haben${q.fbMode==="app"?" (die WhatsApp-App ist auf diesem PC vermutlich nicht installiert oder Chrome darf sie nicht öffnen)":" (vielleicht hat Chrome das neue Fenster blockiert: oben rechts in der Adresszeile erlauben)"}. Die Nachricht ist noch nicht als gesendet markiert. <a class="btn" id="waq-web" href="${esc(waWeb(cp.wa,u))}" target="_blank" rel="noopener">Mit WhatsApp Web öffnen</a> <button class="sm" id="waq-ok">Ist doch offen: als gesendet markieren und weiter</button></div>`; }
function drawWaq(){ const b=$("#waq-box"); if(!b) return; b.innerHTML=waqHtml(); bindWaq(); }
function bindWaq(){ const go=$("#waq-go"); if(go) go.onclick=()=>{ if(needStaff()) return; const list=go.dataset.wag.split(";").map(x=>x.split(",")).filter(r=>r[0]);
    S.waq={list,i:0,tag:today(),sent:0,skipped:[]}; dlog("INFO",`WhatsApp nacheinander gestartet: ${list.length} Nachrichten`); drawWaq(); $("#waq")?.scrollIntoView({block:"start",behavior:"smooth"}); };
  app.querySelectorAll("[data-wa1]").forEach(b=>b.onclick=e=>{ e.stopPropagation(); if(needStaff()){ e.preventDefault(); return; } S.waq={list:[b.dataset.wa1.split(",")],i:0,tag:today(),sent:0,skipped:[]};
    const direct=b.tagName==="A"; dlog("INFO",direct?`WhatsApp einzeln direkt geöffnet (${waMode()})`:"WhatsApp einzeln gestartet"); drawWaq(); if(direct){ if(waTab(e, b.href)) S.waq?.done?.(); else S.waq?.watch?.(); } else $("#waq")?.scrollIntoView({block:"start",behavior:"smooth"}); });
  const rg=$("#rel-go"); if(rg) rg.onclick=()=>{ if(needStaff()) return; const groups=rg.dataset.relg.split(";").map(x=>x.split(",").map(id=>S.orders[id]).filter(Boolean)).filter(r=>r.length), pids=rg.dataset.relp.split(",").filter(Boolean);
    const list=relGroups(groups,false).map(r=>r.map(o=>o.id)); S.waq={rel:true,wl:false,groups:rg.dataset.relg,list,i:0,tag:relDay(pids),sent:0,skipped:[]};
    dlog("INFO",`Release-Info gestartet: ${list.length} Nachrichten`); drawWaq(); $("#waq")?.scrollIntoView({block:"start",behavior:"smooth"}); };
  const rm=$("#rem-go"); if(rm) rm.onclick=()=>{ if(needStaff()) return; const list=rm.dataset.remg.split(";").map(x=>x.split(",")).filter(r=>r[0]);
    S.waq={rem:true,list,i:0,tag:today(),sent:0,skipped:[]}; dlog("INFO",`Abhol-Erinnerung gestartet: ${list.length} Nachrichten`); drawWaq(); $("#waq")?.scrollIntoView({block:"start",behavior:"smooth"}); };
  const q=S.waq; if(!q||!$("#waq")) return;
  const wl=$("#rel-wl"); if(wl) wl.onchange=()=>{ q.wl=wl.checked; const groups=q.groups.split(";").map(x=>x.split(",").map(id=>S.orders[id]).filter(Boolean)).filter(r=>r.length); q.list=relGroups(groups,q.wl).map(r=>r.map(o=>o.id)); q.i=0; q.txtI=-1; drawWaq(); };
  const x=$("#waq-x"); if(x) x.onclick=()=>{ dlog("INFO",`WhatsApp nacheinander beendet: ${q.sent} geöffnet, ${q.skipped.length} übersprungen`); S.waq=null; drawWaq(); };
  const tg=$("#waq-tag"); if(tg) tg.onchange=e=>{ q.tag=e.target.value||today(); drawWaq(); };
  const md=$("#waq-mode"); if(md) md.onchange=e=>{ setWaMode(e.target.value); render(); };
  if(q.i>=q.list.length) return;
  const os=q.list[q.i].map(id=>S.orders[id]).filter(Boolean), c=S.customers[os[0]?.customerId]||{}, cp=contactParts(c), t=os.length?waqTpl(q,os):null;
  const ta=$("#waq-t"), op=$("#waq-open"); if(ta) ta.oninput=()=>{ q.txt=ta.value; if(op) op.href=waLink(cp.wa,ta.value); };
  const next=()=>{ q.i++; q.fb=null; drawWaq(); if(q.i>=q.list.length) dlog("INFO",`WhatsApp nacheinander fertig: ${q.sent} geöffnet, ${q.skipped.length} übersprungen`); };
  const done=()=>{ q.sent++; if(q.rel) markRel(os,q.tag); else if(q.rem) markRem(os); else markSent(os, t); next(); };
  // Prüfen, ob sich WhatsApp wirklich geöffnet hat (Fenster verliert den Fokus). Sonst nicht als gesendet markieren, sondern WhatsApp Web anbieten.
  const win=$("#waq-win"); if(win) win.onclick=()=>{ const u=waLink(cp.wa,ta?.value||""); let w=null; try{ w=window.open(u,waMode()==="web"?"vb-wa":"_blank"); }catch(e){ dlog("ERROR","WhatsApp window.open: "+(e.message||e)); }
    dlog(w?"INFO":"WARN",`WhatsApp anders öffnen (${waMode()}): ${w?"Fenster geöffnet":"vom Browser blockiert"}`);
    q.fb=w?"opened":"blocked"; drawWaq(); };
  const ok=$("#waq-ok"); if(ok) ok.onclick=done;
  const wb=$("#waq-web"); if(wb) wb.onclick=()=>{ dlog("INFO","WhatsApp Web über Hinweis geöffnet"); q.fb="opened"; setTimeout(drawWaq,300); };
  const cpl=$("#waq-cpl"); if(cpl) cpl.onclick=async()=>{ const ok=await copyText(waLink(cp.wa,ta?.value||"")); toast(ok?"Link kopiert: in einem Chrome-Tab in die Adresszeile einfügen":"Kopieren nicht möglich"); };
  // Nach dem Öffnen: hat sich WhatsApp wirklich geöffnet (Fenster verliert den Fokus)? Dann als gesendet markieren, sonst Hinweis zeigen.
  q.watch=()=>{ if(q.busy) return; q.busy=1; const i0=q.i; let left=false; const away=()=>{ left=true; };
    window.addEventListener("blur",away); document.addEventListener("visibilitychange",away);
    setTimeout(()=>{ window.removeEventListener("blur",away); document.removeEventListener("visibilitychange",away); q.busy=0;
      if(S.waq!==q||q.i!==i0) return; if(left) return done();
      dlog("WARN",`WhatsApp (${waMode()}) hat sich nicht geöffnet`);
      q.fb="notopen"; q.fbMode=waMode(); drawWaq(); }, 1500); };
  q.done=done;
  if(op) op.onclick=e=>{ dlog("INFO",`WhatsApp-Link geklickt (${waMode()})`); if(waTab(e, op.href)) return done(); q.watch(); };
  const cpb=$("#waq-copy"); if(cpb) cpb.onclick=async()=>{ if(!await copyText(ta.value)) return toast("Kopieren nicht möglich"); if(q.rel) await markRel(os,q.tag); else if(q.rem) await markRem(os); else await markSent(os,t); q.sent++; toast("Kopiert und als gesendet markiert"); next(); };
  const sk=$("#waq-skip"); if(sk) sk.onclick=()=>{ q.skipped.push(q.list[q.i]); next(); }; }

function msgDialog(ids){
  const os=ids.map(id=>S.orders[id]).filter(Boolean); if(!os.length) return; const cid=os[0].customerId; let c=S.customers[cid]||{};
  const tpls=templates(); const st=autoTplId(os);
  let cur=tpls.find(t=>t.id===st)||tpls[0]; let tag=today();
  const box=document.createElement("div"); box.className="modal"; document.body.appendChild(box);
  let cp, noWa, edited=null;
  const draw=()=>{ c=S.customers[cid]||c; cp=contactParts(c); noWa=!!c.noWhatsapp; const np=nameParts(c), cf=contactFields(c);
    box.innerHTML=`<div class="panel modal-card" role="dialog" aria-modal="true" aria-labelledby="msgh">
    <div class="row spread"><h2 id="msgh">Nachricht an ${esc(c.name||"Kunde")}</h2><a class="back" href="#kunde-${cid}" id="m-cust">Kundenseite</a></div>
    <details class="wiki" id="m-cd" ${(!nameChecked(c)||!cf.tel)?"open":""}><summary>Kundendaten ${nameChecked(c)?"":'<span class="pill" style="background:var(--warn-soft);color:var(--warn)">Name ungeprüft</span>'} ${cf.tel?"":'<span class="pill" style="background:var(--bad-soft);color:var(--bad)">keine Telefonnummer</span>'}</summary>
      <div class="form" style="margin-top:6px">
        <label>Vorname<input id="m-fn" value="${esc(np.first)}"></label><label>Nachname<input id="m-ln" value="${esc(np.last)}"></label>
        <label><span>&nbsp;</span><button type="button" class="sm" id="m-swap">⇄ Vertauschen</button></label>
        <label>Telefon<input id="m-tel" type="tel" value="${esc(cf.tel)}" placeholder="z. B. 0660 1234567"></label>
        <label>E-Mail<input id="m-mail" type="email" value="${esc(cf.mail)}"></label>
        <label style="display:flex;flex-direction:row;align-items:center;gap:8px;align-self:end;padding-bottom:8px"><input type="checkbox" id="m-wa" style="width:20px;height:20px" ${noWa?"":"checked"}> Hat WhatsApp</label>
      </div><p class="muted">Änderungen werden sofort beim Kunden gespeichert.</p></details>
    <label class="form" style="grid-template-columns:1fr"><span class="muted">Vorlage</span><select id="m-t">${tpls.map(t=>`<option value="${t.id}" ${t.id===cur?.id?"selected":""}>${esc(t.name)}</option>`).join("")}<option value="">Eigene Nachricht</option></select></label>
    <label class="form" style="grid-template-columns:1fr"><span class="muted">Abholbar ab {Tag}</span><input type="date" id="m-d" value="${tag}"></label>
    <textarea id="m-x" rows="9" style="width:100%">${esc(edited!=null?edited:cur?fillTemplate(cur.text,os,tag):`Hallo ${nameParts(c).first},\n\n\nLiebe Grüße\nHive Games\n${staffName()}`)}</textarea>
    ${!staff()?`<div class="note">Tipp: oben dein Kürzel eintragen, dann wird {Mitarbeiter} mit deinem Vornamen ausgefüllt.</div>`:staffRec()?"":`<div class="note">Kürzel „${esc(staff())}“ ist noch nicht unter Einstellungen → Mitarbeiter angelegt.</div>`}
    <div class="row"><button class="pri" id="m-c">Kopieren</button>
      ${cp.wa?`<a class="btn" id="m-w" href="#" target="_blank" rel="noopener" ${noWa?"hidden":""}>WhatsApp öffnen</a>`:""}
      ${cp.tel?`<a class="btn" id="m-sms" href="#" ${noWa?"":"hidden"}>SMS öffnen</a>`:""}
      ${cp.mail?`<a class="btn" id="m-e" href="#">E-Mail öffnen</a>`:""}
      <button id="m-s">Als gesendet markieren</button>${os.some(o=>o.notified)?`<button id="m-un" title="Gesendet-Markierung entfernen, die Nachricht gilt dann wieder als offen">Als ungesendet markieren</button>`:""}<button id="m-x2">Schließen</button></div>
    ${(()=>{ const n=os.find(o=>o.notified)?.notified; return n?`<p class="muted">Zuletzt als gesendet markiert: „${esc(n.template||"")}“ am ${esc(fmtDate(n.date))}${n.staff?" von "+esc(n.staff):""}.</p>`:""; })()}
    <p class="muted">Kopieren und z. B. in WhatsApp oder SMS einfügen. „Als gesendet markieren“ merkt sich Datum und Vorlage bei der Bestellung.</p></div>`;
    const ta=box.querySelector("#m-x");
    const links=()=>{ const t=encodeURIComponent(ta.value); const w=box.querySelector("#m-w"); if(w) w.href=`https://wa.me/${cp.wa}?text=${t}`; const sm=box.querySelector("#m-sms"); if(sm) sm.href=`sms:${cp.tel}?&body=${t}`;
      const e=box.querySelector("#m-e"); if(e) e.href=`mailto:${cp.mail}?subject=${encodeURIComponent((cur?.name||"Info")+": "+os.map(x=>orderLabel(x)).join(", "))}&body=${t}`; };
    ta.oninput=()=>{ edited=ta.value; links(); }; links();
    box.querySelector("#m-t").onchange=e=>{ cur=tpls.find(t=>t.id===e.target.value)||null; edited=null; draw(); };
    box.querySelector("#m-cust").onclick=()=>box.remove();
    box.querySelector("#m-d").onchange=e=>{ tag=e.target.value||today(); if(cur) draw(); };
    const mark=()=>markSent(os, cur);
    box.querySelector("#m-c").onclick=async()=>{ if(needStaff()) return; if(await copyText(ta.value)){ await mark(); toast("Kopiert und als gesendet markiert"); } else { ta.select(); toast("Text markiert: mit Strg+C kopieren"); } };
    const keepOpen=()=>{ const d=box.querySelector("#m-cd"); return d&&d.open; };
    const save=async(patch,msg)=>{ const open=keepOpen(); if(await write("customers",cid,patch)){ toast(msg); draw(); const d=box.querySelector("#m-cd"); if(d) d.open=open; } };
    const saveName=(fn,ln)=>{ fn=fn.trim(); ln=ln.trim(); if(!fn) return toast("Vorname darf nicht leer sein."); save({firstName:fn,lastName:ln,name:(fn+" "+ln).trim()},"Name gespeichert"); };
    box.querySelector("#m-fn").onchange=box.querySelector("#m-ln").onchange=()=>saveName(box.querySelector("#m-fn").value,box.querySelector("#m-ln").value);
    box.querySelector("#m-swap").onclick=()=>saveName(box.querySelector("#m-ln").value,box.querySelector("#m-fn").value);
    box.querySelector("#m-tel").onchange=box.querySelector("#m-mail").onchange=async()=>{ await save({contact:joinContact(box.querySelector("#m-tel").value,box.querySelector("#m-mail").value,c)},"Kontakt gespeichert");
      const cid0=cid, tk=telKey(box.querySelector("#m-tel").value); const same=tk?Object.values(S.customers).filter(x=>x.id!==cid0&&telKey(contactFields(x).tel)===tk):[];
      if(same.length) toast(`Achtung: diese Nummer hat auch ${same.map(x=>x.name).join(", ")}. Beim Kunden prüfen.`,7000); else if(tk&&cid0) telCheck(cid0); };
    box.querySelector("#m-wa").onchange=e=>save({noWhatsapp:!e.target.checked}, e.target.checked?"Gespeichert: hat WhatsApp":"Gespeichert: kein WhatsApp");
    for(const sel of ["#m-w","#m-e","#m-sms"]){ const a=box.querySelector(sel); if(a) a.addEventListener("click", e=>{ if(needStaff()){ e.preventDefault(); return; } mark(); }); }
    box.querySelector("#m-s").onclick=async()=>{ if(needStaff()) return; await mark(); toast("Als gesendet markiert"); box.remove(); };
    const un=box.querySelector("#m-un"); if(un) un.onclick=async()=>{ if(needStaff()) return; un.disabled=true; try{ await pool(os.filter(o=>o.notified),o=>S.db.collection("orders").doc(o.id).update({notified:null})); toast("Wieder als ungesendet markiert"); box.remove(); }catch(e){ un.disabled=false; toast("Nicht gespeichert: "+(e.message||e)); } };
    box.querySelector("#m-x2").onclick=()=>box.remove();
    box.onclick=e=>{ if(e.target===box) box.remove(); };
  };
  draw();
}
function drawStaffList(){ let dl=document.getElementById("staff-dl"); if(!dl){ dl=document.createElement("datalist"); dl.id="staff-dl"; document.body.appendChild(dl); staffEl.setAttribute("list","staff-dl"); }
  dl.innerHTML=Object.values(S.staff||{}).map(m=>`<option value="${esc(m.kuerzel)}">${esc(m.name||"")}</option>`).join("");
  markStaff(); }
function etronPanel(){ const t=(S.config?.etron||{}).customerUrl||"";
  return `<div class="panel"><h2>etron-Kundenkonto verlinken</h2>
    <p class="muted">Damit bei Kunden mit etron-Kundennr. ein Link „In etron öffnen“ erscheint: In etron einen Kunden öffnen, die Adresse aus dem Browser kopieren und hier einfügen. An die Stelle der Kundennummer kommt <b>{Nr}</b>. Steht in der Adresse <code>id=123</code>, wird das automatisch ersetzt.</p>
    <div class="row"><input id="et-url" value="${esc(t)}" placeholder="https://…/web#id={Nr}&model=res.partner&view_type=form" style="flex:1 1 360px"><button id="et-save" class="pri">Speichern</button></div>
    ${t&&!t.includes("{Nr}")?`<div class="note bad">Die Vorlage enthält kein {Nr}. Bitte die Kundennummer in der Adresse durch {Nr} ersetzen.</div>`:""}</div>`; }
function bindEtron(){ const b=$("#et-save"); if(!b) return; b.onclick=()=>{ let v=$("#et-url").value.trim();
  if(v && !/^https?:\/\//.test(v)) return toast("Bitte die vollständige Adresse mit https:// einfügen.");
  if(v && !v.includes("{Nr}") && /([?#&])id=\d+/.test(v)) { v=v.replace(/([?#&])id=\d+/, "$1id={Nr}"); toast("id=… wurde durch {Nr} ersetzt."); }
  write("config","etron",{...(S.config?.etron||{}),customerUrl:v},"set").then(ok=>ok&&toast("Gespeichert")); }; }
// ---------- etron-API: Zugang (nur in der Dropbox, nie im Code) und Verbindungstest
const ETRON_API_FILE = "etron-api.json";
async function etronApiLoad(){ try{ const r=await S.provider.read(ETRON_API_FILE); return r ? { ...r.data, _rev:r.rev } : null; }catch(e){ return { _err:e.message||String(e) }; } }
// Schritte und Fehler ins Log des Programms (logs\<PC>.log). Nur IDs, Artikelnummern, Anzahlen, keine Namen/Telefonnummern.
const redactTxt = t => String(t).replace(/[^\s"'<>,;:]+@[^\s"'<>,;:]+\.[A-Za-z]{2,}/g,"[E-Mail]").replace(/\+?\d[\d /().-]{6,}\d/g,"[Nummer]").replace(/[\r\n]+/g," ");
function dlog(level, msg){ msg=String(msg).slice(0,1500);
  if(S.desktop){ try{ desk("/api/clientlog",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({level,msg})}).catch(()=>{}); }catch(e){} return; }
  try{ const k="vb.dlog"; const a=JSON.parse(localStorage.getItem(k)||"[]"); const d=new Date(); a.push(`${d.toLocaleDateString("de-AT")} ${d.toLocaleTimeString("de-AT")}.${String(d.getMilliseconds()).padStart(3,"0")} ${level.padEnd(5)} ${redactTxt(msg)}`); if(a.length>3000) a.splice(0,a.length-3000); localStorage.setItem(k,JSON.stringify(a)); }catch(e){} }
// etron-Anfragen laufen über das Programm (Vorbestellungen.exe) direkt zu etron. Der Zugang liegt in etron-zugang.json im Dropbox-Ordner.
async function etronCall(action, data){
  if(!S.desktop) return etronWeb(action, data||{});
  const r=await desk("/api/etron",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,...(data||{})})});
  let j=null; try{ j=await r.json(); }catch(e){}
  if(!r.ok){ const x=new Error((j&&j.error)||("HTTP "+r.status)); x.http=r.status; x.etron=j&&j.status; throw x; } return j; }
const etronOn = () => !!(S.desktop || S.extOk);
// Verkäufe je Set (js/verkauf.js) bekommt nur diese Helfer
const VK_CTX = { ewCall:(...a)=>ewCall(...a), ewCfg:(...a)=>ewCfg(...a), ewList:v=>ewList(v), esc:v=>esc(v), store:(k,v)=>store(k,v), toast:(...a)=>toast(...a), dlog:(...a)=>dlog(...a), loadXlsx:()=>loadXlsx(), etronOn:()=>etronOn(), extCheck:()=>extCheck(), rerender:()=>{ if(h0()==="verkauf") render(); }, get version(){ return APP_VERSION; } };

// Kosten-Check (js/kosten.js, Tommy 06.12.): nur lesend, warum der Kostenpreis nach Zubuchungen gleich bleibt
const KO_CTX = { ...VK_CTX, rerender:()=>{ if(h0()==="kosten") render(); } };
// Cardmarket (js/cardmarket.js, Tommy 11.12.): Hersteller-Link prüfen, Preisabgleich AT/DE. Cardmarket-API nur lesend; VK setzen nur mit PIN (Tommy).
const CM_CTX = { ...VK_CTX, rerender:()=>{ if(h0()==="cardmarket") render(); }, extSend:m=>extSend(m), extVer:()=>String(S.extOk||""), readFile:f=>S.provider.read(f), isBoss:()=>typeof isAdmin==="function"?!!isAdmin():!!staffRec()?.pin, checkPin:async v=>{ const m=staffRec(); return !!(m&&m.pin&&v&&await pinHash(m.id,v)===m.pin); }, isPage:()=>h0()==="cardmarket", staffName:()=>staffName(), config:()=>S.config, writeConfig:(k,v)=>write("config",k,v,"set") };
// Doppelte etron-Kunden (js/etkunden.js, Tommy 11.12.): Liste + Knopf „Zusammenführen“ (nur Tommy, vb-v342) über den etron-Assistenten.
const EK_CTX = { ...VK_CTX, rerender:()=>{ if(h0()==="etkunden") render(); }, customerUrl:()=>String((S.config?.etron||{}).customerUrl||""), isBoss:()=>!!isAdmin(), staffName:()=>staffName(), relinkApp:async(oldId,newId)=>{ let found=0, done=0; for(const c of Object.values(S.customers||{})) if(c&&String(c.etronId||"").trim()===String(oldId)){ found++; if(await write("customers",c.id,{etronId:String(newId)})) done++; } return {found,done}; }, appByEtron:id=>Object.values(S.customers||{}).filter(c=>c&&String(c.etronId||"").trim()===String(id)).map(c=>({id:c.id,name:c.name||"?"})) };

// Abholungen (js/abholung.js): etron-Aufträge mit bereiter Ware, Erinnerung per WhatsApp / E-Mail über etron (Tommy, 03.12.)
const AB_CTX = { ewCall:(...a)=>ewCall(...a), ewCfg:(...a)=>ewCfg(...a), ewList:v=>ewList(v), esc:v=>esc(v), toast:(...a)=>toast(...a), dlog:(...a)=>dlog(...a), etronOn:()=>etronOn(), extCheck:()=>extCheck(),
  rerender:()=>{ if(h0()==="abholungen") render(); }, isPage:()=>h0()==="abholungen", today:()=>today(), fmtDate:d=>fmtDate(d), staffName:()=>staffName(), needStaff:()=>needStaff(), templates:()=>templates(),
  config:()=>S.config, writeConfig:(k,v)=>write("config",k,v,"set"), waLink:(n,t)=>waLink(n,t), waTarget:()=>waTarget(), waTab:(e,u)=>waTab(e,u) };
// Zähler „Abholungen“ im Menü: einmal kurz nach dem Start und dann alle 30 Minuten im Hintergrund aus etron lesen
// Webshop „vorbestellbar“ (js/webshop.js, Tommy 11.12.): Band + „Verkauf fortsetzen“ abgleichen, einmal täglich automatisch
const WEB_CTX = { ...VK_CTX, config:()=>S.config, writeConfig:(k,v)=>write("config",k,v,"set"), canEdit:()=>betaOk()||isAdmin(), rerender:()=>{ if(h0()==="einstellungen") render(); } };
setTimeout(function wsTick(){ try{ if(S.config) webshopDaily(WEB_CTX); }catch(e){} setTimeout(wsTick,60*60*1000); },15000);
setTimeout(function abTick(){ try{ if(etronOn()&&!S.desktop&&h0()!=="abholungen") loadPickups(AB_CTX,true); else abBadge(AB_CTX); }catch(e){} setTimeout(abTick,30*60*1000); },8000);

// ---------- etron in der Web-Version: über die Chrome-Erweiterung „TCG Vorbestellungen – etron-Verbindung“ (Ordner erweiterung/)
// Die Erweiterung reicht nur Anfragen an https://<instanz>.wawi.onretail.eu/api/… weiter. Zugang (Adresse, Key, Secret) liegt in der Dropbox.
const ETRON_EXT_ID = "fcfmfmnppjflcimfmfeajncklmodkdel";
const ETRON_FILE = "etron-zugang.json";
function extSend(msg){ return new Promise((ok,no)=>{ const rt=globalThis.chrome?.runtime; const miss=()=>no(Object.assign(new Error("Die etron-Erweiterung ist in diesem Browser nicht installiert oder ausgeschaltet (siehe Einstellungen → etron-Schnittstelle)."),{noext:true}));
  if(!rt?.sendMessage) return miss(); try{ rt.sendMessage(ETRON_EXT_ID,msg,r=>{ if(rt.lastError||!r) return miss(); ok(r); }); }catch(e){ miss(); } }); }
// 1.12: Knöpfe auf heo/Cubegolem-Produktseiten legen Links in die Warteschlange der Erweiterung; die App holt sie hier ab (Tommy, 29.11.)
async function extQueuePoll(){ if(!S.extOk||S.extOk===true||typeof betaOn!=="function"||!betaOn()||!/^1\.(1[2-9]|[2-9]\d)/.test(String(S.extOk))) return;
  if(EXTQ.busy) return; EXTQ.busy=true; try{ await extQueuePoll1(); } finally{ EXTQ.busy=false; } }
const EXTQ={busy:false,cfg:null}; window.vbExtKick=()=>extQueuePoll();
async function extQueuePoll1(){ // Schalter „Direkt anlegen“ an die Erweiterung melden (ab 1.15)
  const auto=artAutoOn(); if(EXTQ.cfg!==auto&&/^1\.(1[5-9]|[2-9]\d)/.test(String(S.extOk))){ try{ await extSend({type:"cfg",auto}); EXTQ.cfg=auto; }catch(e){} }
  // 1.25: Webshop-Kategorien für die Auswahl am Knopf auf der Lieferantenseite (Tommy, 30.11.)
  if(/^1\.(2[5-9]|[3-9]\d)/.test(String(S.extOk))&&ART.lists?.pub?.length&&EXTQ.pubs!==ART.lists.pub){ try{ await extSend({type:"cfg",auto,pubs:ART.lists.pub.map(x=>({id:+x.id,name:String(x.name).slice(0,120)})),cats:(ART.lists.cat||[]).map(x=>({id:+x.id,name:String(x.name).slice(0,120)}))}); EXTQ.pubs=ART.lists.pub; }catch(e){} }
  let r; try{ r=await extSend({type:"queue_take"}); }catch(e){ return; }
  let it=(r&&r.items)||[]; if(!it.length) return;
  // Vorschlag Webshop-Kategorie für die Auswahl am Knopf
  for(const x of it.filter(x=>x.mode==="guess")){ try{ if(!ART.lists||ART.lists.err) await artLoadLists(); await extSend({type:"guess_put",url:x.url,pub:artPubGuess(x.url,x.name)||""}); if(EXTQ.pubs!==ART.lists?.pub) EXTQ.pubs=null; }catch(e){} }
  it=it.filter(x=>x.mode!=="guess"); if(!it.length) return;
  // vb-v320: Marktpreise für die Asmodee-Seite (Erweiterung 1.48): heo-UVP und Burst-VK
  for(const x of it.filter(x=>x.mode==="mkt")){ try{ await extSend({type:"mkt_put",url:x.url,...await mktApp(x.ean,x.sku)}); }catch(e){} }
  it=it.filter(x=>x.mode!=="mkt"); if(!it.length) return;
  for(const x of it.filter(x=>x.mode==="auto")) await artAutoRun(x);
  it=it.filter(x=>x.mode!=="auto"); if(!it.length) return;
  // Cubegolem.de (Erweiterung 1.37, Tommy 07.12.): der Knopf schickt den CSV-Export des Artikels mit → in die Cubegolem.de-Liste, dort Abgleich und Vorschau wie bei der Datei
  { const cgIt=it.filter(x=>typeof x.csv==="string"&&x.csv); if(cgIt.length){ const rows=[]; for(const x of cgIt){ const p=cgParse(parseCsv(x.csv)); if(p) rows.push(...cgVkRows(p.rows,x.vk)); } it=it.filter(x=>!cgIt.includes(x));
      if(rows.length){ if(!ART.lists||ART.lists.err) await artLoadLists(); cgLoad(rows,"Cubegolem.de-Seite",true); } else toast("Cubegolem.de: CSV-Export des Artikels nicht lesbar"+(CG_ERR?": "+CG_ERR:" (unbekanntes Format)")+".",8000);
      if(!it.length){ if(location.hash!=="#etartikel") location.hash="#etartikel"; return; } } }
  // Burst (Erweiterung 1.41, Tommy 08.12.): der Knopf schickt die Daten der Produktseite im Format der Burst-Artikelliste → Burst-Liste mit Abgleich
  { const bsIt=it.filter(x=>typeof x.bcsv==="string"&&x.bcsv); if(bsIt.length){ if(!ART.lists||ART.lists.err) await artLoadLists(); const rows=[]; for(const x of bsIt) rows.push(...cgVkRows(bsRowsAll(bsParse(parseCsv(x.bcsv))),x.vk)); it=it.filter(x=>!bsIt.includes(x));
      if(rows.length) bsLoad(rows,"Burst-Seite",true); else toast("Burst: Artikeldaten der Seite nicht lesbar (angemeldet?).",8000);
      if(!it.length){ if(location.hash!=="#etartikel") location.hash="#etartikel"; return; } } }
  const one=it.filter(x=>x.mode==="one").pop(), more=it.filter(x=>x.mode==="list");
  if(more.length){ if(!ART.L||!ART.L.rows) artListSet([],"Von Lieferanten-Seiten gesammelt"); const have=new Set(ART.L.rows.map(r=>r.url)); let n=0;
    for(const x of more){ if(have.has(x.url)){ const r0=ART.L.rows.find(r=>r.url===x.url); if(r0&&x.vk) r0.vk=x.vk; if(r0&&x.pub){ r0.pub=String(x.pub); r0.pubSet=true; } continue; } have.add(x.url); ART.L.rows.push({name:x.name||x.url,url:x.url,on:true,...(x.vk?{vk:x.vk}:{}),...(x.pub?{pub:String(x.pub),pubSet:true}:{}),st:'<span class="muted">gesammelt, Details noch nicht gelesen</span> '}); n++; } ART.L.checked=false; toast(`${n} Artikel zur Liste hinzugefügt. Dann „Details holen“ klicken.`,5000); }
  if(one){ ART.pendUrl=one.url; ART.pendVk=one.vk||null; ART.pendPub=one.pub?String(one.pub):null; }
  if(location.hash!=="#etartikel") location.hash="#etartikel"; else render(); }
setInterval(()=>{ extQueuePoll(); },3000);
async function extCheck(){ try{ const r=await extSend({type:"hello"}); S.extOk=r?.version||true; }catch(e){ S.extOk=false; } return S.extOk; }
const EW = { tok:null, until:0, cfg:null };
// vb-v254: etron baut Sets nicht über mrp.bom (HTTP 500), sondern mit eigenem Modul etron_bundle:
// product.template.bundle_line_ids → etron_bundle.bundle_line. Feldnamen der Zeile per fields_get ermitteln.
async function ewBundle(c){ if(EW.bundle!==undefined) return EW.bundle; let r=null;
  try{ const fg=await ewCall(c,"POST","/call/product.template/fields_get",null,{args:[],kwargs:{attributes:["type","relation","relation_field"]}}); const F=fg?.result??fg;
    if(F?.bundle_line_ids){ const model=F.bundle_line_ids.relation||"etron_bundle.bundle_line"; const g=await ewCall(c,"POST",`/call/${model}/fields_get`,null,{args:[],kwargs:{attributes:["string","type","relation","readonly","required"]}}); const L=Object.entries(g?.result??g??{});
      const m2o=L.filter(([k,x])=>x.type==="many2one"); const inv=F.bundle_line_ids.relation_field||"";
      const parent=inv||(m2o.find(([k,x])=>x.relation==="product.template"&&/bundle|parent|set/i.test(k+" "+(x.string||"")))||[])[0]||"";
      // vb-v291 (Tommy, 07.12.): etron verlangt „Product (product_id)“ – zuerst dieses Feld, dann ein Pflichtfeld, erst dann das erste passende
      const isP=([k,x])=>k!==parent&&["product.product","product.template"].includes(x.relation);
      const comp=(m2o.find(([k,x])=>k==="product_id"&&isP([k,x]))||m2o.find(([k,x])=>isP([k,x])&&x.required&&x.relation==="product.product")||m2o.find(([k,x])=>isP([k,x])&&x.required)||m2o.find(([k,x])=>k!==parent&&x.relation==="product.product")||m2o.find(([k,x])=>k!==parent&&x.relation==="product.template")||[]);
      const qty=(L.find(([k,x])=>["float","integer"].includes(x.type)&&!x.readonly&&/qty|quantity|menge|anzahl/i.test(k+" "+(x.string||"")))||[])[0];
      if(comp[0]&&qty) r={model,parent,comp:comp[0],compRel:comp[1].relation,qty}; } }catch(e){ r=null; }
  EW.bundle=r; return r; }
// Zusätzliche Barcodes (Tommy, 09.12.): etron-Feld „Zusätzliche Barcodes“ am Artikel; Name und Art (Liste oder Text) per fields_get
let EW_XBC; // undefined = noch nicht geprüft, null = nicht vorhanden, sonst {f,type,rel?,sub?,label}
async function ewXbc(c){ if(EW_XBC!==undefined) return EW_XBC; try{ const fg=await ewCall(c,"POST","/call/product.product/fields_get",null,{args:[],kwargs:{attributes:["string","type","relation"]}}); const F=(fg?.result??fg)||{}; EW_XBC=null;
    const ks=Object.keys(F).filter(k=>k!=="barcode"&&/^(char|text|one2many|many2many)$/.test(F[k].type)&&(/zus(ä|ae)tzlich\w*\s*barcode|weitere\s*barcode|additional\s*barcode|multi\w*\s*barcode/i.test(F[k].string||"")||/^(barcode_ids|additional_barcodes?|multi_barcode_ids|barcodes_ids|extra_barcodes?|product_barcode_ids)$/.test(k)));
    const k=ks.find(k=>/zus/i.test(F[k].string||""))||ks[0]; if(!k) return null; const t=F[k].type;
    if(t==="one2many"||t==="many2many"){ const rel=F[k].relation; const g=await ewCall(c,"POST",`/call/${rel}/fields_get`,null,{args:[],kwargs:{attributes:["string","type"]}}); const R=(g?.result??g)||{}; const sub=["barcode","name","code"].find(x=>R[x]&&R[x].type==="char"); if(sub) EW_XBC={f:k,type:t,rel,sub,label:String(F[k].string||k)}; }
    else EW_XBC={f:k,type:t,label:String(F[k].string||k)}; dlog("INFO",`Zusätzliche Barcodes: ${EW_XBC?EW_XBC.label+" ("+EW_XBC.f+(EW_XBC.rel?" → "+EW_XBC.rel+"."+EW_XBC.sub:"")+")":"Feld nicht gefunden"}`); }
  catch(e){ EW_XBC=undefined; return null; } return EW_XBC; }
// Werte je Artikel-ID lesen → {pid:[ean,…]}
async function ewXbcGet(c,X,pids){ const out={}; pids=[...new Set(pids)].filter(x=>x>0); if(!X||!pids.length) return out; const A=["active","in",[true,false]];
  for(let i=0;i<pids.length;i+=200){ const pp=ewList(await ewCall(c,"GET","/search_read/product.product",{domain:["&",A,["id","in",pids.slice(i,i+200)]],fields:["id",X.f],limit:400}));
    if(X.rel){ const ids=[...new Set(pp.flatMap(p=>Array.isArray(p[X.f])?p[X.f]:[]))], R={}; for(let j=0;j<ids.length;j+=300) for(const r of ewList(await ewCall(c,"GET",`/search_read/${X.rel}`,{domain:[["id","in",ids.slice(j,j+300)]],fields:["id",X.sub],limit:600}))) R[r.id]=String(r[X.sub]||"").trim();
      for(const p of pp) out[p.id]=(Array.isArray(p[X.f])?p[X.f]:[]).map(id=>R[id]).filter(Boolean); }
    else for(const p of pp) out[p.id]=String(p[X.f]||"").split(/[\s,;]+/).filter(Boolean); }
  return out; }
// Artikel-IDs, die eine dieser EANs als zusätzlichen Barcode haben
async function ewXbcFind(c,X,eans){ const ids=new Set(); if(!X||!eans.length) return ids; const A=["active","in",[true,false]];
  for(let i=0;i<eans.length;i+=60){ const E=eans.slice(i,i+60); let d; if(X.rel) d=[X.f+"."+X.sub,"in",E]; else { d=[]; for(let k=1;k<E.length;k++) d.push("|"); d.push(...E.map(e=>[X.f,"ilike",e])); }
    for(const p of ewList(await ewCall(c,"GET","/search_read/product.product",{domain:["&",A,...(X.rel?[d]:d)],fields:["id"],limit:600}))) ids.add(p.id); }
  return ids; }
// alte EAN dazuschreiben (Wert für product.product/write)
async function ewXbcAdd(c,X,pid,cur,ean){ if(!X||!ean||(cur||[]).includes(ean)) return null; if(X.type==="one2many") return {[X.f]:[[0,0,{[X.sub]:ean}]]};
  if(X.type==="many2many"){ const r=await ewCall(c,"POST",`/create/${X.rel}`,null,{values:{[X.sub]:ean}}); const id=typeof r==="number"?r:(r?.id??r?.result??(Array.isArray(r)?r[0]:null)); return id?{[X.f]:[[4,id]]}:null; }
  return {[X.f]:[...(cur||[]),ean].join(", ")}; }
async function ewKindOf(c,tid){ const kind={}; try{ const fg=await ewCall(c,"POST","/call/product.template/fields_get",null,{args:[],kwargs:{attributes:["string","type","readonly"]}}); const F=fg?.result??fg;
    const ks=Object.entries(F||{}).filter(([k,x])=>x.type==="selection"&&!x.readonly&&(/produktart|artikelart|product type/i.test(x.string||"")||["detailed_type","type"].includes(k))).map(([k])=>k).slice(0,6);
    if(ks.length){ const tv=ewList(await ewCall(c,"GET","/search_read/product.template",{domain:[["id","=",tid]],fields:ks,limit:1}))[0]||{}; for(const k of ks) if(tv[k]!=null&&tv[k]!==false) kind[k]=tv[k]; } }catch(e){} return kind; }
// Set-Vorlage aus etron_bundle lesen: Vorlage per Nummer, sonst zuletzt angelegtes Set-Display
async function ewBundleRef(c,q,bi){ const A=["active","in",[true,false]], t0=v=>Array.isArray(v)?v[0]:v;
  let t=ewList(await ewCall(c,"GET","/search_read/product.template",{domain:["&",A,"|",["default_code","=",q],["barcode","=",q]],fields:["id","name","bundle_line_ids"],limit:2}))[0];
  if(!t||!(t.bundle_line_ids||[]).length){ const last=ewList(await ewCall(c,"GET","/search_read/product.template",{domain:["&",A,["bundle_line_ids","!=",false]],fields:["id","name","bundle_line_ids"],limit:1,order:"id desc"}))[0]; if(last) t=last; }
  if(!t) throw new Error(`In etron gibt es keinen Artikel mit der Nummer ${q}.`);
  if(!(t.bundle_line_ids||[]).length) return {tmpl:t.id,name:t.name,none:true,kind:await ewKindOf(c,t.id)};
  const lines=ewList(await ewCall(c,"GET",`/search_read/${bi.model}`,{domain:[["id","in",t.bundle_line_ids]],fields:[bi.comp,bi.qty],limit:10}));
  return {tmpl:t.id,name:t.name,bom:"bundle",type:"bundle",qty:1,kind:await ewKindOf(c,t.id),lines:lines.map(l=>({name:Array.isArray(l[bi.comp])?l[bi.comp][1]:String(l[bi.comp]),qty:l[bi.qty]}))}; }
async function ewCfg(force){ if(EW.cfg&&!force) return EW.cfg; const r=await S.provider.read(ETRON_FILE); EW.cfg=r&&r.data&&r.data.key?{...r.data}:null; EW.rev=r?r.rev:null; return EW.cfg; }
const ewBase = c => { let u=String(c.url||"").trim().replace(/\/+$/,""); const i=u.indexOf("/api/"); if(i>0) u=u.slice(0,i); return u+"/api/v2"; };
async function ewFetch(url,opt){ const r=await extSend({type:"fetch",url,...opt}); if(r.error) throw new Error("etron nicht erreichbar: "+r.error); return r; }
function ewShape(t){ let v; try{ v=JSON.parse(t); }catch(e){ return `kein JSON (${String(t).length} Zeichen)`; } const f=(x,d)=>x===null?"null":Array.isArray(x)?`Liste(${x.length})${x.length&&d<2?" von "+f(x[0],d+1):""}`:typeof x==="object"?"{"+Object.keys(x).sort().map(k=>k==="id"?"id="+x[k]:k==="error"?"error="+redactTxt(JSON.stringify(x[k])).slice(0,200):k).join(", ")+"}":typeof x==="number"?"Zahl "+x:typeof x==="string"?`Text(${x.length})`:String(x); return f(v,0); }
// Token nur einmal gleichzeitig holen: parallele Anmeldungen lösen bei etron „500 Internal Server Error“ aus (Tommy, 29.11.); bei 5xx bis zu 3-mal wiederholen
async function ewToken(c,force){ if(!force&&EW.tok&&Date.now()<EW.until) return EW.tok; if(EW.tokP) return EW.tokP;
  EW.tokP=(async()=>{ let last=null; for(let t=0;t<3;t++){ try{ return await ewToken1(c); }catch(e){ last=e; if(!(e.etron>=500)) throw e; await new Promise(r=>setTimeout(r,1500*(t+1))); } } throw last; })();
  try{ return await EW.tokP; } finally{ EW.tokP=null; } }
async function ewToken1(c){
  const r=await ewFetch(ewBase(c)+"/authentication/oauth2/token",{method:"POST",headers:{Authorization:"Basic "+btoa(c.key+":"+c.secret),"Content-Type":"application/x-www-form-urlencoded"},body:"grant_type=client_credentials"});
  dlog("INFO",`ETRON Anmeldung -> HTTP ${r.status}`);
  if(r.status!==200) throw Object.assign(new Error(`etron-Anmeldung abgelehnt (HTTP ${r.status}): ${r.text.slice(0,200)}`),{etron:r.status});
  const j=JSON.parse(r.text); if(!j.access_token) throw new Error("etron-Anmeldung: unerwartete Antwort"); EW.tok=j.access_token; EW.until=Date.now()+Math.max(60,(j.expires_in||3600)-60)*1000; return EW.tok; }
const ewQuery = p => p ? "?"+Object.keys(p).sort().map(k=>k+"="+encodeURIComponent(typeof p[k]==="string"?p[k]:JSON.stringify(p[k]))).join("&") : "";
async function ewCall(c,method,path,params,body){
  // etron liefert gelegentlich sofort „500 Internal Server Error“ (HTML, ~50 ms), bei der nächsten Anfrage klappt es: lesende Aufrufe bis zu 3-mal wiederholen (Log Tommy, 29.11.)
  const ro=method==="GET"||/\/(fields_get|search_read|search_extract|read)$/.test(path); let r5=0;
  for(let a=0;a<2;a++){ const t=await ewToken(c,a>0); const t0=Date.now();
    const r=await ewFetch(ewBase(c)+path+ewQuery(params),{method,headers:{Authorization:"Bearer "+t,...(body?{"Content-Type":"application/json"}:{})},body:body?JSON.stringify(body):undefined});
    dlog("INFO",`ETRON ${method} ${path}${path.includes("product.")&&params?.domain?" Suche "+JSON.stringify(params.domain):""} -> HTTP ${r.status}, ${Date.now()-t0} ms, Antwort: ${ewShape(r.text)}`);
    if(r.status===401&&a===0) continue;
    if(ro&&r.status>=500&&/^\s*</.test(r.text)&&r5<3){ r5++; a--; await new Promise(z=>setTimeout(z,400*r5)); continue; }
    if(r.status>=300){ dlog("WARN","ETRON Fehlertext: "+r.text.slice(0,600)); throw Object.assign(new Error(ewNice(r.status,r.text)),{etron:r.status}); }
    try{ return JSON.parse(r.text); }catch(e){ return r.text; } }
  throw new Error("etron: Anmeldung abgelaufen"); }
// etron-Fehler verständlich machen (Rechte-Fehler aus Odoo)
function ewNice(st, txt){ let m=""; try{ const j=JSON.parse(txt); m=String((j.arguments&&j.arguments[0])||j.message||j.error?.message||j.error||""); }catch(e){} if(!m) m=String(txt||"");
  const ar=m.match(/keinen Zugriff auf Datensätze\s*„([^“]+)“\s*\(([^)]+)\)/)||m.match(/not allowed to access '([^']+)' \(([^)]+)\)/i);
  if(ar) return `etron verweigert den Zugriff auf „${ar[1]}“ (${ar[2]}). Der Benutzer hinter dem API-Zugang hat dafür zu wenig Rechte. In etron unter Einstellungen → Benutzer diesen Benutzer öffnen: Benutzertyp „Interner Benutzer“ und bei Verkauf mindestens „Benutzer: Nur eigene Dokumente“ setzen. Danach erneut versuchen.`;
  return `etron HTTP ${st}: ${m.replace(/\s+/g," ").slice(0,300)}`; }
const ewList = v => Array.isArray(v)?v:(v&&(v.data||v.result||v.records))||[];
const ewStr = (v,n=120) => String(v??"").trim().slice(0,n);
// Steuer (Tommy, 30.11.): richtig ist „UST_022 Normalsteuersatz 20%“ (im Preis inbegriffen, VK = brutto). Die App hatte
// „UST_022 Normalsteuersatz 20% (Sonstige Leistungen) (exkludiert in Preis)“ gewählt → etron schlug 20 % auf den Brutto-VK drauf.
const ewTaxBad = t => t&&(t.price_include===false||/exklud|exkl\.|sonstige leistung/i.test(String(t.name||"")));
// passende inkl. Steuer zum gleichen Satz (gleicher UST-Code bevorzugt)
function ewTaxGood(all,t){ if(!t||!ewTaxBad(t)) return t; const code=(String(t.name||"").match(/UST_\d+/i)||[""])[0].toUpperCase(); const ok=all.filter(x=>!ewTaxBad(x)&&Math.abs((+x.amount||0)-(+t.amount||0))<0.001&&(x.type_tax_use||"sale")==="sale");
  return ok.find(x=>code&&String(x.name).toUpperCase().includes(code))||ok[0]||null; }
async function ewSaleTaxes(c){ return ewList(await ewCall(c,"GET","/search_read/account.tax",{domain:[["type_tax_use","=","sale"]],fields:["id","name","amount","price_include","type_tax_use"],limit:200})); }
const EW_PARTNER_FIELDS = ["id","name","firstname","lastname","ref","phone","mobile","email","type","parent_id","is_company"];
const EW_ACTIONS = {
  async ping(c){ await ewToken(c,true); const r=await ewCall(c,"GET","/search_extract/res.partner",{fields:["id"],limit:1});
    let prod=null, perr=""; try{ prod=ewList(await ewCall(c,"GET","/search_read/product.product",{domain:[],fields:["id"],limit:5})).length; }catch(e){ perr=String(e.message||e).slice(0,200); }
    let diag=""; if(prod===0){ const tries=[["Leserecht Artikel","/access/rights/product.product/read"],["Leserecht Artikel","/access/product.product/read"],["Anzahl Artikel","/search_count/product.product"]];
      const parts=[]; for(const [lbl,pth] of tries){ try{ const v=await ewCall(c,"GET",pth,pth.includes("search_count")?{domain:[]}:null); parts.push(`${lbl}: ${typeof v==="object"?ewShape(JSON.stringify(v)):ewStr(v,40)}`); if(lbl.startsWith("Leserecht")) tries.splice(1,1); }catch(e){ if(e.etron!==404) parts.push(`${lbl}: ${ewStr(e.message,80)}`); } }
      try{ const u=await ewCall(c,"GET","/user"); const uu=Array.isArray(u)?u[0]:u; if(uu&&typeof uu==="object") parts.push(`API-Benutzer: ${ewStr(uu.login||uu.name||uu.id,60)}${uu.company_id?", Firma "+ewStr(Array.isArray(uu.company_id)?uu.company_id[1]:uu.company_id,60):""}`); }catch(e){}
      diag=parts.join(" · "); dlog("INFO","Diagnose Artikel: "+diag); }
    return {ok:true,read:ewList(r).length,prod,perr,diag}; },
  async partner_search(c,b){ const q=ewStr(b.q,60); if(q.length<2) return {items:[]};
    const domain=/^\d+$/.test(q)?["|","|","|",["id","=",+q],["ref","=",q],["phone","ilike",q],["mobile","ilike",q]]:["|","|","|","|",["name","ilike",q],["email","ilike",q],["phone","ilike",q],["mobile","ilike",q],["ref","=ilike",q]];
    return {items:ewList(await ewCall(c,"GET","/search_extract/res.partner",{domain,fields:EW_PARTNER_FIELDS,limit:15,order:"name"}))}; },
  async partner_create(c,b){ const firstname=ewStr(b.firstname), lastname=ewStr(b.lastname); if(!firstname||!lastname) throw new Error("Vor- und Nachname fehlen");
    if(!ewStr(b.phone)&&!ewStr(b.email)) throw new Error("Telefon oder E-Mail ist Pflicht");
    const values={firstname,lastname,type:"contact",customer_rank:1}; if(ewStr(b.phone)) values.phone=ewStr(b.phone,40); /* ins Feld „Telefon“: „Mobil“ sieht man in der etron-Übersicht nicht (Tommy, 25.11.) */ if(ewStr(b.email)) values.email=ewStr(b.email);
    const cc=ewStr(b.country||"AT",2).toUpperCase(); if(/^[A-Z]{2}$/.test(cc)){ const cs=ewList(await ewCall(c,"GET","/search_read/res.country",{domain:[["code","=",cc]],fields:["id","code"],limit:1})); if(cs[0]?.id) values.country_id=cs[0].id; else throw new Error(`Land ${cc} in etron nicht gefunden`); }
    return {result:await ewCall(c,"POST","/create/res.partner",null,{values})}; },
  // vb-v259: Artikel über die Lieferanten-Artikelnummer finden (z. B. aus dem Kopf einer alten Zuteilungs-Excel)
  async product_by_supcode(c,b){ const code=ewStr(b.code,40).trim(); if(!code) return {}; const A=["active","in",[true,false]], t0=v=>Array.isArray(v)?v[0]:v;
    const si=ewList(await ewCall(c,"GET","/search_read/product.supplierinfo",{domain:[["product_code","=",code]],fields:["id","product_tmpl_id","product_id"],limit:5}));
    let tid=si.map(x=>t0(x.product_tmpl_id)).find(Boolean);
    if(!tid){ const t=ewList(await ewCall(c,"GET","/search_read/product.template",{domain:["&",A,"|",["default_code","=",code],["barcode","=",code]],fields:["id"],limit:2}))[0]; tid=t?.id; }
    if(!tid) return {};
    const pp=ewList(await ewCall(c,"GET","/search_read/product.product",{domain:["&",A,["product_tmpl_id","=",tid]],fields:["id","default_code","name","list_price"],limit:2}))[0]; if(!pp) return {};
    return {id:pp.id,default_code:pp.default_code||"",name:ewStr(pp.name,80),price:typeof pp.list_price==="number"?pp.list_price:null,many:si.length>1}; },
  // vb-v261: Lagerbestand + prognostizierte Menge eines Artikels (Tommy, 02.12.)
  async product_stock(c,b){ const id=parseInt(b.id,10); if(!id) return {}; const p=ewList(await ewCall(c,"GET","/search_read/product.product",{domain:[["active","in",[true,false]],["id","=",id]],fields:["id","qty_available","virtual_available","incoming_qty","outgoing_qty"],limit:1}))[0]||{};
    return {onHand:p.qty_available??null,fc:p.virtual_available??null,inc:p.incoming_qty??null,out:p.outgoing_qty??null}; },
  // vb-v262: Zubuchungen eines Artikels (Wareneingang vom Lieferanten + Lager-Korrekturen nach oben), neueste zuerst
  async product_receipts(c,b){ const id=parseInt(b.id,10); if(!id) return {items:[]};
    const r=ewList(await ewCall(c,"GET","/search_read/stock.move",{domain:["&","&","&",["product_id","=",id],["state","=","done"],["location_dest_id.usage","=","internal"],["location_id.usage","in",["supplier","inventory"]]],fields:["id","date","product_qty","quantity_done","reference","location_id"],limit:60,order:"date desc"}));
    return {items:r.map(m=>({id:m.id,date:String(m.date||"").slice(0,16),qty:m.quantity_done||m.product_qty||0,ref:ewStr(m.reference||"",60),from:Array.isArray(m.location_id)?ewStr(m.location_id[1],60):""}))}; },
  async product_find(c,b){ const codes=(b.codes||[]).map(x=>ewStr(x,60)).filter(Boolean).slice(0,50); if(!codes.length) return {items:[]};
    const F=["id","default_code","barcode","name","active"], norm=x=>String(x||"").trim().toUpperCase();
    const items=ewList(await ewCall(c,"GET","/search_read/product.product",{domain:[["default_code","in",codes]],fields:F})); const have=new Set(items.map(p=>norm(p.default_code))); const near={};
    // nicht gefunden: auch archivierte Artikel, ohne Groß/Klein, Barcode und Teiltreffer
    for(const code of codes.filter(x=>!have.has(norm(x)))){
      const hits=ewList(await ewCall(c,"GET","/search_read/product.product",{domain:["&",["active","in",[true,false]],"|","|",["default_code","=ilike",code],["barcode","=",code],["default_code","ilike",code]],fields:F,limit:10}));
      const exact=hits.filter(p=>norm(p.default_code)===norm(code)||norm(p.barcode)===norm(code));
      if(exact.length===1){ items.push({...exact[0],default_code:code}); } else near[code]=hits.map(p=>({id:p.id,code:p.default_code||"",barcode:p.barcode||"",name:ewStr(p.name,80),active:p.active!==false}));
      dlog("INFO",`Artikelsuche erweitert ${code}: ${hits.length} Treffer${hits.length?" ("+hits.map(p=>(p.default_code||"-")+"/"+(p.barcode||"-")+(p.active===false?" archiviert":"")+"→"+p.id).join(", ")+")":""}`); }
    return {items,near}; },
  // Artikel über die interne ID: zuerst als Artikel (product.product), sonst als Produktvorlage (product.template)
  async product_search(c,b){ const q=ewStr(b.q,60); if(q.length<2) return {items:[]};
    const r=ewList(await ewCall(c,"GET","/search_read/product.product",{domain:["&",["active","in",[true,false]],"|","|",["name","ilike",q],["default_code","ilike",q],["barcode","ilike",q]],fields:["id","default_code","barcode","name","active","list_price"],limit:25}));
    dlog("INFO",`Artikelsuche nach Name/Nummer: ${r.length} Treffer`); return {items:r.map(p=>({id:p.id,code:p.default_code||"",barcode:p.barcode||"",name:ewStr(p.name,120),active:p.active!==false,price:typeof p.list_price==="number"?p.list_price:null}))}; },
  async product_by_id(c,b){ const n=parseInt(b.id,10); if(!(n>0)) throw new Error("ungültige etron-Artikel-ID"); const F=["id","default_code","name","active","list_price"];
    const hits=ewList(await ewCall(c,"GET","/search_read/product.product",{domain:["&",["active","in",[true,false]],["id","=",n]],fields:F,limit:2}));
    const p=hits.find(x=>x.id===n); dlog("INFO",`Artikel-ID ${n}: ${p?(p.default_code||"ohne Nr.")+(p.active===false?" archiviert":""):"nicht gefunden"}`);
    if(!p) throw new Error(`etron-Artikel-ID ${n} gibt es in etron nicht. Bitte oben auf der Produktseite mit „Artikel in etron suchen“ den Artikel neu übernehmen.`);
    const code=String(b.code||"").trim().toUpperCase(), pc=String(p.default_code||"").trim().toUpperCase();
    if(code&&pc&&code!==pc) throw new Error(`etron-Artikel-ID ${n} ist „${ewStr(p.name,60)}“ (Art.-Nr. ${p.default_code}), beim Produkt steht aber Art.-Nr. ${b.code}. Sicherheitshalber kein Auftrag. Bitte oben auf der Produktseite den richtigen Artikel neu übernehmen.`);
    return {id:p.id,default_code:p.default_code||"",name:ewStr(p.name,80),active:p.active!==false,price:typeof p.list_price==="number"?p.list_price:null}; },
  async order_confirm(c,b){ const id=parseInt(b.id,10); if(!id) throw new Error("Auftragsnummer fehlt"); await ewCall(c,"POST","/call/sale.order/action_confirm",null,{ids:[id],args:[],kwargs:{}}); return {ok:true}; },
  async order_lines_check(c,b){ const prod=parseInt(b.product_id,10), ids=(b.partner_ids||[]).map(x=>parseInt(x,10)).filter(Boolean).slice(0,80); if(!prod||!ids.length) return {items:[]};
    const r=ewList(await ewCall(c,"GET","/search_read/sale.order.line",{domain:["&","&",["product_id","=",prod],["order_partner_id","in",ids],["state","!=","cancel"]],fields:["order_id","order_partner_id","product_uom_qty","qty_delivered","qty_invoiced","state","product_id"],limit:300}));
    const pidOf=l=>Array.isArray(l.product_id)?l.product_id[0]:l.product_id, rr=r.filter(l=>pidOf(l)===prod); if(rr.length<r.length) dlog("WARN",`etron lieferte ${r.length-rr.length} Auftragszeilen anderer Artikel (ignoriert)`); return {items:rr.map(l=>({order:Array.isArray(l.order_id)?String(l.order_id[1]||l.order_id[0]):String(l.order_id||""),partner:Array.isArray(l.order_partner_id)?l.order_partner_id[0]:l.order_partner_id,qty:l.product_uom_qty||0,dlv:l.qty_delivered||0,inv:l.qty_invoiced||0,state:l.state||""}))}; },
  async order_lines_product(c,b){ const prod=parseInt(b.product_id,10); if(!prod) return {items:[]};
    const r=ewList(await ewCall(c,"GET","/search_read/sale.order.line",{domain:["&",["product_id","=",prod],["state","!=","cancel"]],fields:["order_id","order_partner_id","product_uom_qty","qty_delivered","qty_invoiced","state","create_date","product_id","name"],limit:500,order:"id desc"}));
    const pidOf=l=>Array.isArray(l.product_id)?l.product_id[0]:l.product_id, rr=r.filter(l=>pidOf(l)===prod); if(rr.length<r.length) dlog("WARN",`etron lieferte ${r.length-rr.length} Auftragszeilen anderer Artikel (ignoriert)`); const pn=rr.find(l=>Array.isArray(l.product_id))?.product_id?.[1]||""; return {pname:ewStr(pn,120),other:r.length-rr.length,items:rr.map(l=>({order:Array.isArray(l.order_id)?String(l.order_id[1]||l.order_id[0]):String(l.order_id||""),partner:Array.isArray(l.order_partner_id)?l.order_partner_id[0]:l.order_partner_id,pname:Array.isArray(l.order_partner_id)?ewStr(l.order_partner_id[1],80):"",qty:l.product_uom_qty||0,dlv:l.qty_delivered||0,inv:l.qty_invoiced||0,state:l.state||"",date:String(l.create_date||"").slice(0,10),name:ewStr(l.name,160)}))}; },
  // vb-v287 (Tommy, 03.12.): Kassenverkäufe (pos.order.line) eines Artikels, mit Kunde am Beleg. Zeilen, die nur einen Auftrag an der Kassa abrechnen, zählen nicht (die sind schon Auftrag).
  async pos_lines_product(c,b){ const prod=parseInt(b.product_id,10); if(!prod) return {items:[]};
    let flds=null; try{ const r=await ewCall(c,"POST","/call/pos.order.line/fields_get",null,{ids:[],args:[],kwargs:{attributes:["type"]}}); const v=r?.result??r; flds=v&&typeof v==="object"?new Set(Object.keys(v)):null; }catch(e){}
    const settle=["sale_order_origin_id","sale_order_line_id"].filter(f=>flds?.has(f));
    const L=ewList(await ewCall(c,"GET","/search_read/pos.order.line",{domain:[["product_id","=",prod]],fields:["id","order_id","qty","create_date",...settle],limit:300,order:"id desc"}));
    const idOf=v=>Array.isArray(v)?v[0]:v; const oids=[...new Set(L.map(l=>idOf(l.order_id)).filter(Boolean))]; const O=new Map();
    for(let i=0;i<oids.length;i+=150){ for(const o of ewList(await ewCall(c,"GET","/search_read/pos.order",{domain:[["id","in",oids.slice(i,i+150)]],fields:["id","name","partner_id","date_order","state"],limit:150}))) O.set(+o.id,o); }
    return {items:L.filter(l=>!settle.some(f=>l[f]&&l[f]!==false)).map(l=>{ const o=O.get(+idOf(l.order_id))||{}; return {id:l.id,qty:+l.qty||0,order:ewStr(o.name||String(idOf(l.order_id)||""),60),date:String(o.date_order||l.create_date||"").slice(0,16),partner:Array.isArray(o.partner_id)?o.partner_id[0]:(o.partner_id||null),pname:Array.isArray(o.partner_id)?ewStr(o.partner_id[1],80):"",state:o.state||""}; }).filter(l=>l.state!=="cancel"&&l.qty!==0)}; },
  async order_lines_find(c,b){ const partner=parseInt(b.partner_id,10), ids=(b.product_ids||[]).map(x=>parseInt(x,10)).filter(Boolean); if(!partner||!ids.length) return {items:[]};
    const r=ewList(await ewCall(c,"GET","/search_read/sale.order.line",{domain:["&","&",["order_partner_id","=",partner],["product_id","in",ids],["state","!=","cancel"]],fields:["order_id","product_id","product_uom_qty","state"],limit:50}));
    const idOf=v=>Array.isArray(v)?v[0]:v, nameOf=v=>Array.isArray(v)?String(v[1]||v[0]):String(v);
    return {items:r.map(l=>({order:nameOf(l.order_id),order_id:idOf(l.order_id),product_id:idOf(l.product_id),qty:+l.product_uom_qty||0,state:l.state}))}; },
  async order_create(c,b){ const partner=parseInt(b.partner_id,10); if(!partner) throw new Error("etron-Kundennummer fehlt");
    const lines=(b.lines||[]).slice(0,50).map(l=>({product_id:parseInt(l.product_id,10),product_uom_qty:Math.max(1,Math.min(9999,parseInt(l.qty,10)||0)),...(ewStr(l.name)?{name:ewStr(l.name,200)}:{})})).filter(l=>l.product_id);
    if(!lines.length) throw new Error("Keine Auftragszeilen");
    const values={partner_id:partner,origin:ewStr(b.origin,60)||"Vorbestellung",order_line:lines.map(l=>[0,0,l])}; if(ewStr(b.note)) values.note=ewStr(b.note,500);
    const names=ewStr(b.tag,200).split(",").map(x=>x.trim()).filter(Boolean);
    if(names.length){ const tags=ewList(await ewCall(c,"GET","/search_read/crm.tag",{domain:[["name","in",names]],fields:["id","name"]})); const ids=tags.map(t=>parseInt(t.id,10)).filter(Boolean);
      if(ids.length<names.length) throw new Error(`Stichwort „${names.join(", ")}“ gibt es in etron nicht (genaue Schreibweise prüfen)`); values.tag_ids=[[6,0,ids]]; }
    return {result:await ewCall(c,"POST","/create/sale.order",null,{values})}; },
  // ---- Artikelanlage (Beta)
  async art_lists(c){ const get=async(m,dom,f,ord)=>{ let err=""; // bei Serverfehler (z. B. HTTP 500) noch zweimal versuchen, zuletzt ohne Sortierung (Tommy, 29.11.)
      for(let t=0;t<3;t++){ try{ return {items:ewList(await ewCall(c,"GET","/search_read/"+m,{domain:dom,fields:f,limit:500,...(ord&&t<2?{order:ord}:{})}))}; }catch(e){ err=String(e.message||e).replace(/<[^>]+>/g," ").replace(/\s+/g," "); if(!/HTTP 5\d\d|fetch|network/i.test(err)) break; await new Promise(r=>setTimeout(r,1200*(t+1))); } }
      return {err:`${m}: ${err.slice(0,160)}`}; };
    const sup=await get("res.partner",[["supplier_rank",">",0]],["id","name"],"name"), cat=await get("product.category",[],["id","complete_name","name"],"complete_name"),
      tax=await get("account.tax",[["type_tax_use","=","sale"]],["id","name","amount","price_include"],"sequence"), pos=await get("pos.category",[],["id","name"],"name"), pub=await get("product.public.category",[],["id","display_name"],"sequence");
    const m=(r,fn)=>r.items?r.items.map(fn):null;
    // Felder, die es in etron gibt (Herstellercode aus dem Modul „Hersteller“, Rabatt im Einkauf, Onlineshop-Kategorie)
    const has=async(mo,fi)=>{ try{ await ewCall(c,"GET","/search_read/"+mo,{domain:[],fields:["id",fi],limit:1}); return true; }catch(e){ return false; } };
    const auto={herst:"",disc:false,pub:"",desc:"",resp:"",publ:"",oos:"",labels:{}};
    // Felder samt deutscher Beschriftung von etron holen (fields_get) und nach Beschriftung zuordnen
    const fg=async mo=>{ try{ const r=await ewCall(c,"POST",`/call/${mo}/fields_get`,null,{ids:[],args:[],kwargs:{attributes:["string","type","relation"]}}); const v=r?.result??r; return v&&typeof v==="object"&&!Array.isArray(v)?v:null; }catch(e){ return null; } };
    const T=await fg("product.template"), SI=await fg("product.supplierinfo");
    if(T){ const E=Object.entries(T), pick=(test,pref)=>{ const l=E.filter(([k,d])=>test(k,d||{})); l.sort((a,b)=>(pref?pref(b):0)-(pref?pref(a):0)); return l[0]?l[0][0]:""; };
      auto.herst=pick((k,d)=>/herstellercode|manufacturer.*(code|ref)/i.test(d.string||"")||k==="manufacturer_pref");
      auto.resp=pick((k,d)=>d.type==="many2one"&&d.relation==="res.partner"&&/verantwort|responsib/i.test((d.string||"")+" "+k));
      auto.pub=pick((k,d)=>d.type==="many2many"&&(k==="public_categ_ids"||/(website|webshop|onlineshop|e-?commerce).*kategor/i.test(d.string||"")));
      auto.desc=pick((k,d)=>/^(html|text)$/.test(d.type)&&/(website|webshop|onlineshop|e-?commerce|langtext|lange beschreibung)/i.test((d.string||"")+" "+k)&&!/meta|seo|footer|header/i.test((d.string||"")+" "+k),([k,d])=>(d.type==="html"?2:0)+(/langtext|ecommerce/i.test((d.string||"")+k)?1:0));
      // „Ist veröffentlicht“ (Tommy, 29.11.)
      auto.publ=T.is_published?"is_published":T.website_published?"website_published":pick((k,d)=>d.type==="boolean"&&/ist veröffentlicht|is published/i.test(d.string||""));
      // „Nicht vorrätig: Verkauf fortsetzen“ (Odoo 16 website_sale_stock, Tommy 30.11.)
      auto.oos=T.allow_out_of_stock_order?"allow_out_of_stock_order":pick((k,d)=>d.type==="boolean"&&/verkauf fortsetzen|out.of.stock/i.test((d.string||"")+" "+k));
      for(const k of ["herst","resp","pub","desc"]) if(auto[k]) auto.labels[k]=String(T[auto[k]]?.string||auto[k]);
      // Felder für den deutschen Namen (Tommy, 30.11.): Text-Felder; Vorschlag Suchbegriff/Alias, sonst interne Notiz
      auto.txt=E.filter(([k,d])=>d&&/^(char|text)$/.test(d.type)&&!/^(name|display_name|default_code|barcode|website_|seo_|__|image|message_|activity_|access_|website_meta)/.test(k)&&!/_ids?$/.test(k)).map(([k,d])=>({k,s:String(d.string||k).slice(0,60)})).sort((a,b)=>a.s.localeCompare(b.s,"de")).slice(0,120);
      auto.deName=pick((k,d)=>/^(char|text)$/.test(d.type)&&/such|alias|kurzname|search|keyword|schlagw/i.test((d.string||"")+" "+k))||(T.description?"description":""); }
    else { auto.herst=await has("product.template","manufacturer_pref")?"manufacturer_pref":""; auto.pub=await has("product.template","public_categ_ids")?"public_categ_ids":""; }
    auto.disc=SI?("discount" in SI):await has("product.supplierinfo","discount");
    dlog("INFO",`etron-Felder: Herstellercode=${auto.herst||"?"}, verantwortlich=${auto.resp||"?"}, Onlineshop-Kategorie=${auto.pub||"?"}, Langtext=${auto.desc||"?"}, Rabatt=${auto.disc}`);
    return { auto, sup:m(sup,x=>({id:x.id,name:ewStr(x.name,80)})), cat:m(cat,x=>({id:x.id,name:ewStr(x.complete_name||x.name,120)})), tax:m(tax,x=>({id:x.id,name:ewStr(x.name,80),amount:Number(x.amount),price_include:x.price_include})), pos:m(pos,x=>({id:x.id,name:ewStr(x.name,80)})), pub:(m(pub,x=>({id:x.id,name:ewStr(x.display_name,120)}))||null)?.sort((a,b)=>a.name.localeCompare(b.name,"de"))||null,
      err:[sup,cat,tax,pub].filter(r=>r&&r.err).map(r=>r.err).join(" · ") }; },
  // Lieferant korrigieren (Tommy, 29.11.): Einkaufszeilen des falschen Lieferanten seit Datum auf den richtigen umstellen; nichts löschen
  // Diagnose Artikelnummern (Tommy, 29.11.: per API angelegte Artikel bekommen keine Artikelnummer): Nummernkreise + Beispiele lesen
  async art_seqinfo(c){ const out={}; const tryGet=async(k,m,dom,f,o)=>{ try{ out[k]=ewList(await ewCall(c,"GET","/search_read/"+m,{domain:dom,fields:f,limit:15,...(o?{order:o}:{})})); }catch(e){ out[k]="Fehler: "+String(e.message||e).slice(0,120); } };
    await tryGet("seq","ir.sequence",["|","|",["prefix","=like","2%"],["name","ilike","artikel"],["code","ilike","product"]],["id","name","code","prefix","suffix","padding","number_next_actual"]);
    await tryGet("mit","product.template",[["default_code","!=",false]],["id","default_code","barcode","create_date","create_uid"],"id desc");
    await tryGet("ohne","product.template",[["default_code","=",false]],["id","barcode","create_date","create_uid"],"id desc");
    try{ const F=await ewCall(c,"POST","/call/product.template/fields_get",null,{args:[],kwargs:{attributes:["string","type","readonly"]}}); out.felder=Object.entries(F||{}).filter(([k,d])=>/code|nummer|sku|ref|barcode|ean|sequence/i.test(k+" "+(d.string||""))).map(([k,d])=>k+"("+(d.string||"")+","+d.type+(d.readonly?",ro":"")+")"); }catch(e){ out.felder="Fehler"; }
    return out; },
  // Displays nachträglich als Set (Tommy, 29.11.): Displays ab Datum ohne Stückliste + passender Booster
  // Steuer-Korrektur (Tommy, 30.11.): Artikel mit „exkludiert“-Steuer → gleiche Steuer „im Preis inbegriffen“; VK bleibt (brutto)
  async tax_fix_list(c,b){ const since=/^\d{4}-\d{2}-\d{2}$/.test(String(b.since||""))?b.since:"2026-11-28"; const all=await ewSaleTaxes(c), bad=all.filter(ewTaxBad);
    if(!bad.length) return {rows:[]}; const t0=v=>Array.isArray(v)?v[0]:v;
    const T=ewList(await ewCall(c,"GET","/search_read/product.template",{domain:["&","&",["active","in",[true,false]],["create_date",">=",since+" 00:00:00"],["taxes_id","in",bad.map(x=>x.id)]],fields:["id","name","default_code","list_price","taxes_id","create_uid","create_date","active"],limit:5000,order:"id"}));
    const rows=[]; for(const t of T){ const old=(t.taxes_id||[]).map(t0), nw=old.map(i=>{ const x=all.find(y=>y.id===i); const g=ewTaxGood(all,x); return g?g.id:i; }); if(nw.every((x,i)=>x===old[i])) continue;
      const nm=ids=>ids.map(i=>ewStr(all.find(y=>y.id===i)?.name||("ID "+i),90)).join(", ");
      rows.push({tid:t.id,name:ewStr(t.name,160),code:t.default_code||"",vk:t.list_price||0,old,nw,oldN:nm(old),newN:nm(nw),by:Array.isArray(t.create_uid)?ewStr(t.create_uid[1],60):"",byId:t0(t.create_uid),at:String(t.create_date||"").slice(0,10),active:t.active!==false}); }
    return {rows}; },
  async tax_fix_apply(c,b){ if(!can("fix")) throw new Error("Dafür fehlt das Recht „Korrekturen“ (Einstellungen → Mitarbeiter)."); const its=(b.items||[]).map(x=>({tid:parseInt(x.tid,10),old:(x.old||[]).map(Number),nw:(x.nw||[]).map(Number)})).filter(x=>x.tid>0&&x.nw.length).slice(0,100); const out=[], t0=v=>Array.isArray(v)?v[0]:v;
    const T=ewList(await ewCall(c,"GET","/search_read/product.template",{domain:["&",["active","in",[true,false]],["id","in",its.map(x=>x.tid)]],fields:["id","taxes_id"],limit:200}));
    for(const x of its){ const t=T.find(y=>y.id===x.tid); if(!t){ out.push({tid:x.tid,err:"nicht gefunden"}); continue; } const cur=(t.taxes_id||[]).map(t0).sort().join(",");
      if(cur!==[...x.old].sort().join(",")){ out.push({tid:x.tid,skip:"Steuer inzwischen geändert"}); continue; }
      await ewCall(c,"POST","/call/product.template/write",null,{ids:[x.tid],args:[{taxes_id:[[6,0,x.nw]]}],kwargs:{}}); out.push({tid:x.tid,ok:true}); }
    dlog("INFO",`Steuer-Korrektur: ${out.filter(o=>o.ok).length} Artikel geändert`); return {out}; },
  async art_setfix(c,b){ if(Array.isArray(b.items)&&!can("fix")) throw new Error("Dafür fehlt das Recht „Korrekturen“ (Einstellungen → Mitarbeiter)."); const A=["active","in",[true,false]], t0=v=>Array.isArray(v)?v[0]:v; const since=/^\d{4}-\d{2}-\d{2}$/.test(String(b.since||""))?b.since:new Date().toISOString().slice(0,10);
    const bi=await ewBundle(c); const D=ewList(await ewCall(c,"GET","/search_read/product.template",{domain:["&","&",A,["name","ilike","display"],["create_date",">=",since+" 00:00:00"]],fields:bi?["id","name","bundle_line_ids"]:["id","name"],limit:60,order:"id"}));
    const items=[]; for(const d of D){ const bom=bi?(d.bundle_line_ids||[]).length>0:ewList(await ewCall(c,"GET","/search_read/mrp.bom",{domain:[["product_tmpl_id","=",d.id]],fields:["id"],limit:1}))[0];
      const bn=artBoosterName(d.name), cands=[...new Set([bn,bn.replace(/\bBooster\b(?!\s*Pack)/i,"Booster Pack")])];
      const bs=ewList(await ewCall(c,"GET","/search_read/product.product",{domain:["&",A,["name","in",cands]],fields:["id","name"],limit:3}));
      items.push({tmpl:d.id,name:ewStr(d.name,120),hasBom:!!bom,booster:bs[0]?{id:bs[0].id,name:ewStr(bs[0].name,120)}:null,n:/collector/i.test(d.name)?12:30}); }
    if(b.dry) return {items,since};
    const out=[]; for(const it of (b.items||[])){ const tmpl=parseInt(it.tmpl,10), comp=parseInt(it.comp,10), qty=parseInt(it.n,10); if(!(tmpl>0&&comp>0&&qty>1)) continue;
      try{ const r=await EW_ACTIONS.art_bom(c,{tmpl,comp,qty,type:b.type,kind:b.kind}); out.push({tmpl,ok:true,existed:!!r.existed,kindSet:r.kindSet||""}); }catch(e){ out.push({tmpl,err:String(e.message||e).slice(0,160)}); } }
    return {out}; },
  async art_supfix(c,b){ if(Array.isArray(b.ids)&&!can("fix")) throw new Error("Dafür fehlt das Recht „Korrekturen“ (Einstellungen → Mitarbeiter)."); const id=x=>parseInt(x,10)>0?parseInt(x,10):null, from=id(b.from), to=id(b.to), t0=v=>Array.isArray(v)?v[0]:v, M=b.map||{}, fn=x=>/^[a-z_][a-z0-9_]{1,60}$/.test(String(x||""))?x:"";
    if(!from||!to||from===to) throw new Error("Bitte falschen und richtigen Lieferanten wählen.");
    const since=/^\d{4}-\d{2}-\d{2}$/.test(String(b.since||""))?b.since:new Date().toISOString().slice(0,10);
    const L=ewList(await ewCall(c,"GET","/search_read/product.supplierinfo",{domain:["&",["partner_id","=",from],["create_date",">=",since+" 00:00:00"]],fields:["id","product_tmpl_id","product_code","price"],limit:300,order:"id"}));
    const tids=[...new Set(L.map(x=>t0(x.product_tmpl_id)).filter(Boolean))];
    const have=new Set(tids.length?ewList(await ewCall(c,"GET","/search_read/product.supplierinfo",{domain:["&",["product_tmpl_id","in",tids],["partner_id","=",to]],fields:["product_tmpl_id"],limit:1000})).map(x=>t0(x.product_tmpl_id)):[]);
    const items=L.map(x=>({id:x.id,tid:t0(x.product_tmpl_id),name:ewStr(Array.isArray(x.product_tmpl_id)?x.product_tmpl_id[1]:"",120),code:ewStr(x.product_code,60),price:x.price,skip:have.has(t0(x.product_tmpl_id))}));
    if(b.dry) return {items,since};
    const want=new Set((b.ids||[]).map(id)); let n=0; const rk=fn(M.resp);
    for(const it of items){ if(it.skip||!want.has(it.id)) continue; await ewCall(c,"POST","/call/product.supplierinfo/write",null,{ids:[it.id],args:[{partner_id:to}],kwargs:{}}); n++;
      if(rk){ const t=ewList(await ewCall(c,"GET","/search_read/product.template",{domain:[["id","=",it.tid]],fields:["id",rk],limit:1}))[0]; if(t&&t0(t[rk])===from) await ewCall(c,"POST","/call/product.template/write",null,{ids:[it.tid],args:[{[rk]:to}],kwargs:{}}); } }
    dlog("INFO",`Lieferant korrigiert: ${n} Einkaufszeilen umgestellt`); return {n}; },
  // vb-v319 (Tommy, 10.12.): Hersteller laut Lieferantenseite als Firma anlegen (Adresse, Kontakt-Link unter „Webseite“), nicht als Lieferant; gleicher Name → vorhandene Firma
  async art_resp_create(c,b){ const name=ewStr(b.name,120); if(name.length<3) throw new Error("Herstellername fehlt");
    const ex=ewList(await ewCall(c,"GET","/search_read/res.partner",{domain:["&",["is_company","=",true],["name","=ilike",name]],fields:["id","name"],limit:1})); if(ex[0]) return {id:ex[0].id,name:ewStr(ex[0].name,120),existed:true};
    const values={name,is_company:true}; for(const [k,f,n] of [["street","street",120],["zip","zip",20],["city","city",80],["web","website",200],["email","email",120]]){ const v=ewStr(b[k],n); if(v) values[f]=v; }
    const cc=artCountryCode(b.country); if(cc){ const cs=ewList(await ewCall(c,"GET","/search_read/res.country",{domain:[["code","=",cc]],fields:["id"],limit:1})); if(cs[0]?.id) values.country_id=cs[0].id; }
    else if(ewStr(b.country,40).length>=3){ const cs=ewList(await ewCall(c,"GET","/search_read/res.country",{domain:[["name","ilike",ewStr(b.country,40)]],fields:["id"],limit:2})); if(cs.length===1) values.country_id=cs[0].id; }
    const id=etronIdOf(await ewCall(c,"POST","/create/res.partner",null,{values})); if(!id) throw new Error("etron hat keine Nummer für die neue Firma zurückgegeben"); dlog("INFO",`Hersteller als Firma angelegt: ID ${id}`); return {id,name}; },
  // vb-v355 (Tommy 12.12.: GPSR komplett im Prüffeld): alle Firmen für die Auswahl, ohne reine Kunden (customer_rank>0 und kein Lieferant)
  async art_firms(c,b){ const F={fields:["id","name"],limit:3000,order:"name"};
    try{ return {items:ewList(await ewCall(c,"GET","/search_read/res.partner",{domain:["&",["is_company","=",true],"|",["customer_rank","=",0],["supplier_rank",">",0]],...F})).map(x=>({id:x.id,name:ewStr(x.name,100)}))}; }
    catch(e){ dlog("WARN","Firmenliste nicht ladbar: "+String(e.message||e).slice(0,120)); throw e; } },
  async art_sup_search(c,b){ const q=ewStr(b.q,60); if(q.length<2) return {items:[]};
    return {items:ewList(await ewCall(c,"GET","/search_read/res.partner",{domain:["&",["is_company","=",true],["name","ilike",q]],fields:["id","name"],limit:20,order:"name"})).map(x=>({id:x.id,name:ewStr(x.name,80)}))}; },
  async art_dupes(c,b){ const codes=[...new Set((b.codes||[]).map(x=>ewStr(x,60)).filter(Boolean))].slice(0,600), eans=[...new Set((b.eans||[]).map(x=>ewStr(x,20)).filter(x=>/^\d{8,14}$/.test(x)))].slice(0,300);
    const F=["id","default_code","barcode","name","active","product_tmpl_id"], A=["active","in",[true,false]], items=[], sup=[];
    for(let i=0;i<codes.length;i+=80){ const cc=codes.slice(i,i+80); items.push(...ewList(await ewCall(c,"GET","/search_read/product.product",{domain:["&",A,"|",["default_code","in",cc],["default_code","in",cc.map(x=>x.toLowerCase())]],fields:F,limit:400})));
      try{ const si=ewList(await ewCall(c,"GET","/search_read/product.supplierinfo",{domain:[["product_code","in",cc]],fields:["product_code","product_tmpl_id"],limit:400}));
        const tids=[...new Set(si.map(s=>Array.isArray(s.product_tmpl_id)?s.product_tmpl_id[0]:s.product_tmpl_id).filter(Boolean))];
        const pp=tids.length?ewList(await ewCall(c,"GET","/search_read/product.product",{domain:["&",A,["product_tmpl_id","in",tids]],fields:[...F,"product_tmpl_id"],limit:400})):[];
        for(const s of si){ const t=Array.isArray(s.product_tmpl_id)?s.product_tmpl_id[0]:s.product_tmpl_id; for(const p of pp.filter(p=>(Array.isArray(p.product_tmpl_id)?p.product_tmpl_id[0]:p.product_tmpl_id)===t)) sup.push({supcode:s.product_code,id:p.id,product_tmpl_id:p.product_tmpl_id,name:ewStr(p.name,120),code:p.default_code||"",barcode:p.barcode||"",active:p.active!==false}); } }
      catch(e){ dlog("WARN","Lieferanten-Nummern in etron nicht lesbar: "+String(e.message||e).slice(0,160)); } }
    const hf=/^[a-z_][a-z0-9_]{1,60}$/.test(String(b.herst||""))?b.herst:"";
    if(hf) for(let i=0;i<codes.length;i+=80){ const cc=codes.slice(i,i+80); try{
        const tt=ewList(await ewCall(c,"GET","/search_read/product.template",{domain:["&",A,[hf,"in",cc]],fields:["id",hf],limit:400}));
        const pp=tt.length?ewList(await ewCall(c,"GET","/search_read/product.product",{domain:["&",A,["product_tmpl_id","in",tt.map(t=>t.id)]],fields:[...F,"product_tmpl_id"],limit:400})):[];
        for(const t of tt) for(const p of pp.filter(p=>(Array.isArray(p.product_tmpl_id)?p.product_tmpl_id[0]:p.product_tmpl_id)===t.id)) sup.push({supcode:String(t[hf]||""),herst:true,id:p.id,product_tmpl_id:p.product_tmpl_id,name:ewStr(p.name,120),code:p.default_code||"",barcode:p.barcode||"",active:p.active!==false}); }
      catch(e){ dlog("WARN","Herstellercode in etron nicht lesbar: "+String(e.message||e).slice(0,160)); } }
    for(let i=0;i<eans.length;i+=80) items.push(...ewList(await ewCall(c,"GET","/search_read/product.product",{domain:["&",A,["barcode","in",eans.slice(i,i+80)]],fields:F,limit:400})));
    // Zusätzliche Barcodes (Tommy, 09.12.): alte EAN einer Neuauflage findet den Artikel trotzdem
    let XB={}; try{ const X=await ewXbc(c); if(X&&eans.length){ const ids=[...await ewXbcFind(c,X,eans)], have=new Set(items.map(p=>p.id)), miss=ids.filter(id=>!have.has(id)); if(miss.length) items.push(...ewList(await ewCall(c,"GET","/search_read/product.product",{domain:["&",A,["id","in",miss]],fields:F,limit:600}))); if(ids.length) XB=await ewXbcGet(c,X,ids); } }catch(e){ dlog("WARN","Zusätzliche Barcodes nicht lesbar: "+String(e.message||e).slice(0,160)); }
    dlog("INFO",`Artikel-Abgleich: ${codes.length} Nummern, ${eans.length} EAN → ${items.length} Treffer, ${sup.length} über Lieferanten-Nr.`);
    return {items:items.map(p=>({id:p.id,product_tmpl_id:Array.isArray(p.product_tmpl_id)?p.product_tmpl_id[0]:p.product_tmpl_id||0,code:p.default_code||"",barcode:p.barcode||"",...(XB[p.id]?.length?{xbc:XB[p.id]}:{}),name:ewStr(p.name,120),active:p.active!==false})),sup,base:ewBase(c).replace(/\/api\/v2$/,"")}; },
  async art_names(c,b){ const A=["active","in",[true,false]], out=[];
    for(const w of (b.names||[]).slice(0,150)){ const ws=(w||[]).map(x=>ewStr(x,40)).filter(Boolean).slice(0,4); if(!ws.length){ out.push([]); continue; }
      const dom=[]; for(let i=0;i<ws.length;i++) dom.push("&"); dom.push(A,...ws.map(x=>["name","ilike",x]));
      out.push(ewList(await ewCall(c,"GET","/search_read/product.product",{domain:dom,fields:["id","default_code","barcode","name","active"],limit:3})).map(p=>({id:p.id,code:p.default_code||"",barcode:p.barcode||"",name:ewStr(p.name,120),active:p.active!==false}))); }
    return {items:out}; },
  // Feld-Erkennung: einen fertigen Artikel lesen und herausfinden, wie Herstellercode, Onlineshop-Kategorie, Langtext und verantwortliche Person intern heißen
  async art_ref(c,b){ const q=ewStr(b.q,60); if(!q) throw new Error("Bitte eine etron-Artikel-ID oder Lieferanten-Nr. eintragen"); const A=["active","in",[true,false]]; let tid=null;
    const t0=v=>Array.isArray(v)?v[0]:v;
    if(/^\d+$/.test(q)){ const p=ewList(await ewCall(c,"GET","/search_read/product.product",{domain:["&",A,["id","=",+q]],fields:["id","product_tmpl_id"],limit:1}))[0]; tid=p&&t0(p.product_tmpl_id); }
    if(!tid){ const si=ewList(await ewCall(c,"GET","/search_read/product.supplierinfo",{domain:[["product_code","=",q]],fields:["product_tmpl_id"],limit:1}))[0]; tid=si&&t0(si.product_tmpl_id); }
    if(!tid){ const p=ewList(await ewCall(c,"GET","/search_read/product.product",{domain:["&",A,["default_code","=",q]],fields:["id","product_tmpl_id"],limit:1}))[0]; tid=p&&t0(p.product_tmpl_id); }
    if(!tid) throw new Error(`Keinen etron-Artikel zu „${q}“ gefunden`);
    const t=ewList(await ewCall(c,"GET","/search_read/product.template",{domain:["&",A,["id","=",tid]],limit:1}))[0]; if(!t) throw new Error("Artikel nicht lesbar");
    const sellers=ewList(await ewCall(c,"GET","/search_read/product.supplierinfo",{domain:[["product_tmpl_id","=",tid]],limit:10}));
    const codes=new Set(sellers.map(x=>String(x.product_code||"").trim()).filter(Boolean)), sids=new Set(sellers.map(x=>t0(x.partner_id)).filter(Boolean));
    const skip=/^(default_code|barcode|name|display_name|seller_ids|variant_seller_ids|company_id|create_uid|write_uid|message_|activity_|website_id|__)/;
    const keys=Object.keys(t).filter(k=>!skip.test(k)); const out={tmpl:tid,name:ewStr(t.name,120),fields:[],herst:"",resp:"",pub:"",desc:"",disc:sellers.length&&("discount" in sellers[0])};
    for(const k of keys){ const v=t[k]; if(typeof v==="string"&&codes.has(v.trim())&&!out.herst) out.herst=k;
      if(Array.isArray(v)&&v.length===2&&typeof v[0]==="number"&&typeof v[1]==="string"&&sids.has(v[0])&&!out.resp) out.resp=k; }
    if("public_categ_ids" in t) out.pub="public_categ_ids";
    const txt=keys.filter(k=>typeof t[k]==="string"&&/descr|text|website/i.test(k)&&String(t[k]).replace(/<[^>]*>/g,"").trim().length>40).sort((a,b)=>(/ecommerce|website/.test(b)?1:0)-(/ecommerce|website/.test(a)?1:0)||String(t[b]).length-String(t[a]).length);
    out.desc=txt[0]||"";
    out.fields=keys.filter(k=>t[k]!==false&&t[k]!==null&&!(typeof t[k]==="string"&&t[k].length>300)&&!(Array.isArray(t[k])&&!t[k].length)).map(k=>[k,ewStr(Array.isArray(t[k])?JSON.stringify(t[k]):t[k],80)]).slice(0,200);
    out.sellerKeys=sellers[0]?Object.keys(sellers[0]).filter(k=>!/^(__|create_|write_|display_name)/.test(k)):[];
    dlog("INFO",`Feld-Erkennung an Vorlage ${tid}: Herstellercode=${out.herst||"?"}, Verantwortlich=${out.resp||"?"}, Onlineshop=${out.pub||"?"}, Langtext=${out.desc||"?"}, Rabatt=${out.disc}`);
    return out; },
  // Vorhandenen Artikel ergänzen (Tommy, 28.11.: Artikel werden nie gelöscht).
  // vb-v290 (Tommy, 07.12.): jede Änderung ist eine Option mit Haken. Leere etron-Felder sind vorangehakt (ergänzen), abweichende Werte nie –
  // übernommen wird nur, was angehakt ist (b.pick = Liste der Schlüssel). Ohne b.pick: nur die vorangehakten (wie früher: nur leere Felder).
  async art_update(c,b){ const pid=parseInt(b.id,10); if(!pid) throw new Error("Artikel-ID fehlt"); const A=["active","in",[true,false]], t0=v=>Array.isArray(v)?v[0]:v;
    const id=x=>parseInt(x,10)>0?parseInt(x,10):null, num=x=>typeof x==="number"&&isFinite(x)&&x>=0?x:null, M=b.map||{}, fn=x=>/^[a-z_][a-z0-9_]{1,60}$/.test(String(x||""))?x:"";
    const pp=ewList(await ewCall(c,"GET","/search_read/product.product",{domain:["&",A,["id","=",pid]],fields:["id","product_tmpl_id"],limit:1}))[0]; const tid=pp&&t0(pp.product_tmpl_id); if(!tid) throw new Error("Artikel nicht gefunden");
    const F=["name","barcode","list_price","standard_price","categ_id","description_sale","description","image_128",...["herst","resp","pub","desc","publ","oos"].map(k=>fn(M[k])).filter(Boolean)];
    const t=ewList(await ewCall(c,"GET","/search_read/product.template",{domain:["&",A,["id","=",tid]],fields:[...new Set(F)],limit:1}))[0]; if(!t) throw new Error("Artikel nicht lesbar");
    const empty=v=>v===undefined||v===false||v===null||v===""||(Array.isArray(v)&&!v.length)||(typeof v==="string"&&!v.replace(/<[^>]*>/g,"").replace(/&nbsp;/g," ").trim());
    const ent=x=>String(x).replace(/&([aouAOU])uml;/g,(m,ch)=>({a:"ä",o:"ö",u:"ü",A:"Ä",O:"Ö",U:"Ü"}[ch])).replace(/&szlig;/g,"ß").replace(/&(ndash|mdash);/g,"–").replace(/&(rsquo|lsquo|#39);/g,"'").replace(/&(rdquo|ldquo|bdquo|quot);/g,'"').replace(/&nbsp;/g," ").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&amp;/g,"&").replace(/&[a-z]+;/g,"");
    const txt=v=>ent(String(Array.isArray(v)?v[1]??v[0]:v??"").replace(/<[^>]*>/g," ")).replace(/\s+/g," ").trim();
    const sh=v=>{ const s=txt(v); return s.length>90?s.slice(0,89)+"…":s; }, money=x=>x==null?"":(+x).toFixed(2).replace(".",",")+" €";
    const O=[], skip=[]; const opt=(k,lab,cur,neu,w,def,extra)=>O.push({k,lab,cur:sh(cur),neu:sh(neu),def:!!def,w,...(extra||{})});
    // Feld vergleichen: leer → ergänzen (vorangehakt), anders → fragen (nicht angehakt), gleich → nichts
    const cmp=(k,field,val,lab,same)=>{ if(val==null||val==="") return; const cur=t[field]; if(empty(cur)) return opt(k,lab+" ergänzen","",val,{[field]:val},true);
      if(!(same?same(cur,val):String(cur).trim()===String(val).trim())) opt(k,lab+" abweichend",cur,val,{[field]:val},false); };
    cmp("name","name",ewStr(b.name,200),"Name");
    if(/^\d{8,14}$/.test(ewStr(b.ean))) cmp("ean","barcode",ewStr(b.ean),"Barcode");
    if(num(b.vk)!=null){ if(!t.list_price) opt("vk","Verkaufspreis ergänzen","",money(num(b.vk)),{list_price:num(b.vk)},true); else if(Math.abs(t.list_price-num(b.vk))>=0.005) opt("vk","Verkaufspreis abweichend",money(t.list_price),money(num(b.vk)),{list_price:num(b.vk)},false); }
    // Kosten (Einstandspreis) nur ergänzen, wenn leer: ein abweichender Wert kommt aus den Zubuchungen und wird nicht überschrieben
    const net=num(b.ek)!=null?num(b.ek):(num(b.ekList)!=null?Math.round(num(b.ekList)*(100-(num(b.disc)||0)))/100:null); if(net!=null&&!t.standard_price) opt("cost","Kosten ergänzen","",money(net),{standard_price:net},true);
    if(id(b.categ)&&(empty(t.categ_id)||/^(all|alle)$/i.test(String(Array.isArray(t.categ_id)?t.categ_id[1]:"").trim()))) opt("categ","Produktkategorie ergänzen",empty(t.categ_id)?"":t.categ_id,b.categName||("ID "+id(b.categ)),{categ_id:id(b.categ)},true);
    else if(id(b.categ)&&t0(t.categ_id)!==id(b.categ)) opt("categ","Produktkategorie abweichend",t.categ_id,b.categName||("ID "+id(b.categ)),{categ_id:id(b.categ)},false); /* falsche Kategorie korrigieren (Tommy, 08.12.) */
    if(fn(M.herst)&&ewStr(b.mfr||b.supcode)) cmp("herst",fn(M.herst),ewStr(b.mfr||b.supcode,60),"Herstellercode");
    if(fn(M.resp)&&(id(b.resp)||(!b.respReq&&id(b.supplier)))){ const rv=id(b.resp)||id(b.supplier), rk=fn(M.resp); /* vb-v354: respReq → kein Lieferant als Ersatz */ if(empty(t[rk])) opt("resp","Verantwortliche Person ergänzen","",b.respName||("ID "+rv),{[rk]:rv},true); else if(id(b.resp)&&t0(t[rk])!==rv) opt("resp","Verantwortliche Person abweichend",t[rk],b.respName||("ID "+rv),{[rk]:rv},false); }
    { const P=String(b.pub??"").split(/[,\s]+/).map(id).filter(Boolean).slice(0,6), has=Array.isArray(t[fn(M.pub)])?t[fn(M.pub)].map(x=>Array.isArray(x)?x[0]:x):[], add=P.filter(x=>!has.includes(x));
      if(!fn(M.pub)) skip.push("Onlineshop-Kategorie: Feld in etron nicht erkannt"); else if(!P.length) skip.push("Onlineshop-Kategorie: keine gewählt"); else if(add.length){ opt("pub",has.length?"Onlineshop-Kategorie dazu":"Onlineshop-Kategorie ergänzen",has.length?has.length+" vorhanden":"",(b.pubNames||[]).join(" + ")||add.length+" Kategorie(n)",{[fn(M.pub)]:add.map(x=>[4,x])},!has.length);
        /* vorhandene, aber andere Webshop-Kategorie (Tommy, 08.12.): alternativ ersetzen, nur angehakt */ if(has.length) opt("pubx","Onlineshop-Kategorie ersetzen",has.length+" vorhanden",(b.pubNames||[]).join(" + ")||add.length+" Kategorie(n)",{[fn(M.pub)]:[[6,0,P]]},false); } }
    const d=ewStr(b.desc,4000); if(d){ const html=/<[a-z]/i.test(d)?d:"<p>"+d.replace(/[&<>]/g,x=>({"&":"&amp;","<":"&lt;",">":"&gt;"}[x])).replace(/\n/g,"<br>")+"</p>";
      if(fn(M.desc)) cmp("desc",fn(M.desc),html,"Langtext",(a,x)=>txt(a)===txt(x)); else cmp("desc","description_sale",txt(d).slice(0,2000),"Verkaufsbeschreibung",(a,x)=>txt(a)===txt(x)); }
    // Interne Notiz (z. B. „Release: 09.04.2027“, Tommy 07.12.): Zeile anhängen; steht schon eine andere Zeile mit gleichem Anfang drin → fragen
    const note=ewStr(b.note,300); if(note&&b.deField!=="description"){ const cur=String(t.description||""), esc1=s=>s.replace(/[&<>]/g,x=>({"&":"&amp;","<":"&lt;",">":"&gt;"}[x])), key=(note.match(/^[^:]{2,40}:/)||[""])[0];
      if(!txt(cur).includes(txt(note))){ const old=key?(txt(cur).match(new RegExp(key.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")+"\\s*[^\\s<]+"))||[])[0]:"";
        if(old) opt("note","Notiz abweichend",old.trim(),note,{description:cur.split(old.trim()).join(esc1(note))},false); else opt("note",empty(cur)?"Notiz ergänzen":"Notiz dazu",empty(cur)?"":cur,note,{description:(empty(cur)?"":cur)+"<p>"+esc1(note)+"</p>"},true); } }
    if(b.publish){ if(!fn(M.publ)) skip.push("Veröffentlichen: Feld in etron nicht erkannt"); else if(t[fn(M.publ)]!==true) opt("publ","Im Webshop veröffentlichen","nein","ja",{[fn(M.publ)]:true},true); }
    if(b.oos){ if(!fn(M.oos)) skip.push("Nicht vorrätig verkaufen: Feld in etron nicht erkannt"); else if(t[fn(M.oos)]!==true) opt("oos","Nicht vorrätig: Verkauf fortsetzen","nein","ja",{[fn(M.oos)]:true},true); }
    // Hauptbild: leer → ergänzen; vorhanden → nur auf Wunsch ersetzen
    const hasNew=!!b.hasImg||typeof b.image==="string"; if(!hasNew) skip.push("Bild: beim Lieferanten keins gefunden");
    else if(empty(t.image_128)) opt("img","Hauptbild ergänzen","","Bild vom Lieferanten",{},true,{img:true}); else opt("img","Hauptbild ersetzen","vorhanden","Bild vom Lieferanten",{},!!b.imgReplace,{img:true});
    // Galerie (Tommy, 07.12.): weitere Bilder als Webshop-Zusatzbilder (product.image)
    const galN=Math.max(parseInt(b.galN,10)||0,Array.isArray(b.gallery)?b.gallery.length:0); if(galN>0){ try{ const gi=ewList(await ewCall(c,"GET","/search_read/product.image",{domain:[["product_tmpl_id","=",tid]],fields:["id"],limit:50}));
        /* Tommy, 08.12.: gibt es neue Bilder, kommen die alten Galeriebilder raus */ opt("gal",gi.length?"Galerie ersetzen":"Galerie ergänzen",gi.length?gi.length+" Bilder vorhanden":"",galN+" Bilder vom Lieferanten",{},!gi.length,{gal:true,old:gi.map(x=>x.id)}); }catch(e){ skip.push("Galerie: in etron nicht verfügbar ("+String(e.message||e).slice(0,60)+")"); } }
    // Einkauf: Zeile des Lieferanten fehlt → dazu (vorangehakt); vorhanden mit anderem Preis/Rabatt/Code → fragen
    const sup=id(b.supplier); if(sup){ const si=ewList(await ewCall(c,"GET","/search_read/product.supplierinfo",{domain:["&",["product_tmpl_id","=",tid],["partner_id","=",sup]],fields:["id","price","product_code",...(M.disc?["discount"]:[])],limit:1}))[0];
      const line={...(ewStr(b.supcode)?{product_code:ewStr(b.supcode,60)}:{})}; if(M.disc&&num(b.ekList)!=null){ line.price=num(b.ekList); if(num(b.disc)!=null) line.discount=num(b.disc); } else if(net!=null) line.price=net;
      const lt=[line.product_code?"Nr. "+line.product_code:"",line.price!=null?"Preis "+money(line.price):"",line.discount!=null?"Rabatt "+String(line.discount).replace(".",",")+" %":""].filter(Boolean).join(", "), sn=b.supName||"Lieferant";
      // „Falschen Lieferanten ersetzen“ (Tommy, 29.11.): statt einer zweiten Zeile die vorhandene Einkaufszeile auf den richtigen Lieferanten umstellen (nichts löschen)
      let other=[]; if(!si&&b.supRepl) other=ewList(await ewCall(c,"GET","/search_read/product.supplierinfo",{domain:["&",["product_tmpl_id","=",tid],["partner_id","!=",sup]],fields:["id","partner_id"],limit:5}));
      if(!si&&other.length===1){ const on=ewStr(Array.isArray(other[0].partner_id)?other[0].partner_id[1]:other[0].partner_id,60); const w={}; const rk=fn(M.resp); if(rk&&!id(b.resp)&&t0(t[rk])===t0(other[0].partner_id)) w[rk]=sup;
        opt("suprepl",`Einkauf: Lieferant ersetzen`,on,sn+(lt?" ("+lt+")":""),w,true,{sel:{id:other[0].id,w:{partner_id:sup,...line}}}); }
      else if(!si&&other.length>1) skip.push("Einkauf: mehrere Lieferantenzeilen vorhanden, bitte in etron von Hand korrigieren");
      else if(!si) opt("sup",`Einkauf: Lieferantenzeile ${sn} dazu`,"",lt||sn,{},true,{seller:{partner_id:sup,min_qty:Math.min(999,Math.max(1,parseInt(b.minQty,10)||1)),...line}});
      else { const L={price:"Preis",discount:"Rabatt",product_code:"Produktcode"}; for(const [k,x] of Object.entries(line)){ const cur=si[k]; if(k!=="product_code"?Math.abs((+cur||0)-x)<0.005:String(cur||"")===String(x)) continue;
          const isE=k==="product_code"?empty(cur):!(+cur); opt("sup_"+k,`Einkauf ${sn}: ${L[k]} ${isE?"ergänzen":"abweichend"}`,isE?"":k==="price"?money(+cur):k==="discount"?String(cur).replace(".",",")+" %":String(cur),k==="price"?money(x):k==="discount"?String(x).replace(".",",")+" %":String(x),{},isE,{sel:{id:si.id,w:{[k]:x}}}); } } }
    // Hauptlieferant (Tommy, 08.12., vb-v302): Zeile des gewählten Lieferanten als erste Einkaufszeile (etron bestellt bei der obersten); nicht vorangehakt
    { const sup=id(b.supplier); if(sup){ try{ const ls=ewList(await ewCall(c,"GET","/search_read/product.supplierinfo",{domain:[["product_tmpl_id","=",tid]],fields:["id","partner_id","sequence"],limit:30})).sort((x,y)=>(x.sequence||0)-(y.sequence||0)||x.id-y.id);
        const repId=O.find(o=>o.k==="suprepl")?.sel?.id, mine=l=>t0(l.partner_id)===sup||l.id===repId, oth=ls.filter(l=>!mine(l)), my=ls.filter(mine);
        if(oth.length&&(!my.length||ls.indexOf(my[0])>0||(my[0].sequence||0)>=(oth[0].sequence||0))) opt("main",`Einkauf: ${b.supName||"Lieferant"} als Hauptlieferant (nach oben)`,"oben: "+ewStr(Array.isArray(oth[0].partner_id)?oth[0].partner_id[1]:"",60),b.supName||"Lieferant",{},false,{main:{sup,repId:repId||0}}); }
      catch(e){ skip.push("Hauptlieferant: Einkaufszeilen nicht lesbar ("+String(e.message||e).slice(0,60)+")"); } } }
    // Nachbestellregel (Tommy, 08.12.): zeigt sie noch auf einen anderen Lieferanten → fragen, ob auf den gewählten umstellen
    { const sup=id(b.supplier); if(sup){ try{ const ops=ewList(await ewCall(c,"GET","/search_read/stock.warehouse.orderpoint",{domain:["&",["active","=",true],["product_id","=",pid]],fields:["id","supplier_id"],limit:10}));
        if(ops.length){ const lines=ewList(await ewCall(c,"GET","/search_read/product.supplierinfo",{domain:[["product_tmpl_id","=",tid]],fields:["id","partner_id","sequence"],limit:20})).sort((x,y)=>(x.sequence||0)-(y.sequence||0)||x.id-y.id);
          const rep=O.find(o=>o.k==="suprepl"), repId=rep?.sel?.id, pn=l=>l?ewStr(Array.isArray(l.partner_id)?l.partner_id[1]:"",60):"";
          const bad=ops.filter(op=>{ const lid=t0(op.supplier_id), l=lid?lines.find(x=>x.id===lid):lines[0]; if(!l) return !O.some(o=>o.k==="sup")?false:true; if(t0(l.partner_id)===sup) return false; if(repId&&l.id===repId&&(lid||lines.length===1)) return false; return true; });
          if(bad.length){ const l0=lines.find(x=>x.id===t0(bad[0].supplier_id))||lines[0]; opt("opr","Nachbestellregel: Lieferant ersetzen",pn(l0)||"erste Einkaufszeile",b.supName||"Lieferant",{},false,{opr:{ids:bad.map(x=>x.id),sup}}); } } }
      catch(e){ skip.push("Nachbestellregel nicht lesbar ("+String(e.message||e).slice(0,60)+")"); } } }
    /* vb-v326: Rechte je Mitarbeiter: Preise ändern / Korrekturen nur mit Haken, sonst als „übersprungen“ anzeigen */
    for(let i=O.length-1;i>=0;i--){ const need=artOptRight(O[i]); if(need&&!can(need)){ skip.push(`${O[i].lab}: nur mit Recht „${RIGHTS.find(x=>x[0]===need)[1]}“`); O.splice(i,1); } }
    const outO=O.map(({w,sel,seller,...o})=>o);
    /* vb-v319 (Tommy, 10.12.): aktuelle Kategorien/GPSR fürs Prüffeld (vorausgefüllt statt „keine“) */
    const cur={categ:t0(t.categ_id)||null,categName:Array.isArray(t.categ_id)?ewStr(t.categ_id[1],120):"",pub:fn(M.pub)&&Array.isArray(t[fn(M.pub)])?t[fn(M.pub)].map(x=>Array.isArray(x)?x[0]:x).filter(Boolean).slice(0,6):[],resp:fn(M.resp)&&Array.isArray(t[fn(M.resp)])?{id:t[fn(M.resp)][0],name:ewStr(t[fn(M.resp)][1],120)}:null};
    if(b.dry) return {changes:O.filter(o=>o.def).map(o=>o.lab),opts:outO,skip,name:ewStr(t.name,120),cur};
    const pick=Array.isArray(b.pick)?new Set(b.pick.map(String)):null; const chosen=O.filter(o=>pick?pick.has(o.k):o.def);
    const v={}, sels=new Map(), ch=[]; let gal=null, opR=null, mainO=null;
    for(const o of chosen){ if(o.img){ if(typeof b.image==="string"&&b.image.length<7e6&&/^[A-Za-z0-9+/=]+$/.test(b.image)){ v.image_1920=b.image; ch.push(o.lab); } else skip.push("Bild: nicht ladbar"); continue; }
      if(o.gal){ gal=o; continue; } if(o.opr){ opR={...o.opr,lab:o.lab}; continue; } if(o.main){ mainO={...o.main,lab:o.lab}; continue; } Object.assign(v,o.w); if(o.seller) v.seller_ids=[[0,0,o.seller]]; if(o.sel){ const s=sels.get(o.sel.id)||{}; Object.assign(s,o.sel.w); sels.set(o.sel.id,s); } ch.push(o.lab); }
    if(Object.keys(v).length){ try{ await ewCall(c,"POST","/call/product.template/write",null,{ids:[tid],args:[v],kwargs:{}}); }
      catch(e){ /* vb-v311: Bild unlesbar → ohne Bild nochmal, Rest trotzdem übernehmen */ if(!v.image_1920||!/bild|image/i.test(String(e.message||e))) throw e; delete v.image_1920; const il=ch.findIndex(x=>/Hauptbild/.test(x)); if(il>=0) ch.splice(il,1); skip.push("Hauptbild: von etron nicht lesbar"); if(Object.keys(v).length) await ewCall(c,"POST","/call/product.template/write",null,{ids:[tid],args:[v],kwargs:{}}); } }
    for(const [sid,w] of sels) await ewCall(c,"POST","/call/product.supplierinfo/write",null,{ids:[sid],args:[w],kwargs:{}});
    if(mainO){ try{ const ls=ewList(await ewCall(c,"GET","/search_read/product.supplierinfo",{domain:[["product_tmpl_id","=",tid]],fields:["id","partner_id","sequence"],limit:30})).sort((x,y)=>(x.sequence||0)-(y.sequence||0)||x.id-y.id);
        const mine=l=>t0(l.partner_id)===mainO.sup, ord=[...ls.filter(mine),...ls.filter(l=>!mine(l))];
        if(!ls.some(mine)) skip.push("Hauptlieferant: keine Einkaufszeile des Lieferanten (bitte „Lieferantenzeile dazu“ mit anhaken)");
        else { for(let k=0;k<ord.length;k++){ const sq=k+1; if((ord[k].sequence||0)!==sq||k===0) await ewCall(c,"POST","/call/product.supplierinfo/write",null,{ids:[ord[k].id],args:[{sequence:sq}],kwargs:{}}); } ch.push(mainO.lab); } }
      catch(e){ skip.push("Hauptlieferant: "+String(e.message||e).slice(0,80)); } }
    if(gal){ const r=await EW_ACTIONS.art_gallery(c,{tmpl:tid,images:b.gallery,name:t.name}); if(r.n) ch.push(`Galerie: ${r.n} Bilder`); if(r.err) skip.push("Galerie: "+r.err);
      // alte Galeriebilder erst entfernen, wenn die neuen wirklich angelegt sind
      if(r.n&&gal.old?.length){ try{ await ewCall(c,"POST","/call/product.image/unlink",null,{ids:gal.old,args:[],kwargs:{}}); ch.push(`${gal.old.length} alte Galeriebilder entfernt`); }catch(e){ skip.push("alte Galeriebilder nicht entfernt ("+String(e.message||e).slice(0,80)+")"); } } }
    // Nachbestellregel (Tommy, 08.12.): auf die Einkaufszeile des gewählten Lieferanten stellen
    if(opR){ try{ const sl=ewList(await ewCall(c,"GET","/search_read/product.supplierinfo",{domain:["&",["product_tmpl_id","=",tid],["partner_id","=",opR.sup]],fields:["id"],limit:1}))[0];
        if(sl){ await ewCall(c,"POST","/call/stock.warehouse.orderpoint/write",null,{ids:opR.ids,args:[{supplier_id:sl.id}],kwargs:{}}); ch.push(opR.lab); } else skip.push("Nachbestellregel: keine Einkaufszeile des Lieferanten"); }catch(e){ skip.push("Nachbestellregel: "+String(e.message||e).slice(0,80)); } }
    dlog("INFO",`Artikel ${pid} ergänzt: ${ch.join(", ")||"nichts"}${staff()?" (von "+staff()+")":""}`);
    if(ch.length) await ewArtNote(c,tid,"Ergänzt",ch.join(", "));
    return {changes:ch,skip,link:ewBase(c).replace(/\/api\/v2$/,"")+`/web#id=${tid}&model=product.template&view_type=form`}; },
  // Galerie (Tommy, 07.12.): Zusatzbilder als product.image (Webshop) anlegen; Fehler je Bild melden, nichts löschen
  async art_gallery(c,b){ const tid=parseInt(b.tmpl,10); if(!tid) throw new Error("Artikel fehlt"); const L=(Array.isArray(b.images)?b.images:[]).filter(x=>typeof x==="string"&&x.length<7e6&&/^[A-Za-z0-9+/=]+$/.test(x)).slice(0,12); let n=0, err="";
    for(const [i,img] of L.entries()){ try{ await ewCall(c,"POST","/create/product.image",null,{values:{name:ewStr(b.name,100)+" "+(i+2),image_1920:img,product_tmpl_id:tid}}); n++; }catch(e){ err=String(e.message||e).slice(0,120); if(/model|product\.image|not found|404/i.test(err)) break; } }
    return {n,err:err?(n?`${L.length-n} von ${L.length} nicht angelegt (${err})`:`nicht angelegt (${err})`):""}; },
  // Liste „noch nicht umgestellt“ (Tommy, 08.12.): etron-Artikel derselben Produktkategorien bzw. desselben bisherigen Lieferanten wie die geladenen Artikel, ohne Einkaufszeile des gewählten Lieferanten
  async art_switch_list(c,b){ const sup=parseInt(b.supplier,10); if(!sup) throw new Error("Lieferant fehlt"); const t0=v=>Array.isArray(v)?v[0]:v, nm=v=>Array.isArray(v)?String(v[1]||""):"";
    const pids=(Array.isArray(b.pids)?b.pids:[]).map(x=>parseInt(x,10)).filter(x=>x>0).slice(0,2000); if(!pids.length) throw new Error("Keine vorhandenen Artikel in der Liste");
    const pp=ewList(await ewCall(c,"GET","/search_read/product.product",{domain:[["id","in",pids]],fields:["id","product_tmpl_id","categ_id"],limit:2000}));
    const tids=[...new Set(pp.map(x=>t0(x.product_tmpl_id)))], cats=[...new Set(pp.map(x=>t0(x.categ_id)).filter(Boolean))];
    let dom; if(b.mode==="sup"){ const sl=ewList(await ewCall(c,"GET","/search_read/product.supplierinfo",{domain:["&",["product_tmpl_id","in",tids],["partner_id","!=",sup]],fields:["partner_id"],limit:5000})); const ps=[...new Set(sl.map(x=>t0(x.partner_id)).filter(Boolean))];
      if(!ps.length) return {rows:[],by:[]}; const st=ewList(await ewCall(c,"GET","/search_read/product.supplierinfo",{domain:[["partner_id","in",ps]],fields:["product_tmpl_id"],limit:20000})); dom=[["id","in",[...new Set(st.map(x=>t0(x.product_tmpl_id)))]]];
      b._by=[...new Set(sl.map(x=>nm(x.partner_id)))]; }
    else { if(!cats.length) return {rows:[],by:[]}; dom=[["categ_id","in",cats]]; b._by=[...new Set(pp.map(x=>nm(x.categ_id)))]; }
    const T=ewList(await ewCall(c,"GET","/search_read/product.template",{domain:["&",["active","=",true],...dom],fields:["id","name","default_code","barcode","categ_id","qty_available"],limit:5000}));
    const ids=T.map(x=>x.id), SI=[]; for(let i=0;i<ids.length;i+=500) SI.push(...ewList(await ewCall(c,"GET","/search_read/product.supplierinfo",{domain:[["product_tmpl_id","in",ids.slice(i,i+500)]],fields:["product_tmpl_id","partner_id","product_code","sequence"],limit:5000})));
    const by=new Map(); for(const l of SI){ const k=t0(l.product_tmpl_id); if(!by.has(k)) by.set(k,[]); by.get(k).push(l); }
    const rows=T.filter(x=>!(by.get(x.id)||[]).some(l=>t0(l.partner_id)===sup)).map(x=>{ const L=(by.get(x.id)||[]).sort((p,q)=>(p.sequence||0)-(q.sequence||0));
      return {tid:x.id,name:ewStr(x.name,200),code:x.default_code||"",ean:x.barcode||"",categ:nm(x.categ_id),stock:x.qty_available??"",sups:L.map(l=>nm(l.partner_id)).join(", "),supcodes:L.map(l=>l.product_code||"").filter(Boolean).join(", "),inList:tids.includes(x.id)}; }).sort((p,q)=>p.name.localeCompare(q.name,"de"));
    return {rows,by:b._by,total:T.length}; },
  async art_create(c,b){ const name=ewStr(b.name,200); if(!name) throw new Error("Name fehlt"); const id=x=>parseInt(x,10)>0?parseInt(x,10):null, num=x=>typeof x==="number"&&isFinite(x)&&x>=0?x:null;
    const v={name,sale_ok:true,purchase_ok:true,detailed_type:["product","consu","service"].includes(b.type)?b.type:"product"};
    if(ewStr(b.code)) v.default_code=ewStr(b.code,60); if(/^\d{8,14}$/.test(ewStr(b.ean))) v.barcode=ewStr(b.ean);
    if(num(b.vk)!=null) v.list_price=num(b.vk); if(num(b.ek)!=null) v.standard_price=num(b.ek);
    let taxId=id(b.tax); if(taxId){ try{ const all=await ewSaleTaxes(c), t=all.find(x=>x.id===taxId), g=ewTaxGood(all,t); if(t&&g&&g.id!==t.id){ dlog("WARN",`Steuer ${t.name} ist nicht im Preis inbegriffen, nehme ${g.name}`); taxId=g.id; } }catch(e){} }
    if(id(b.categ)) v.categ_id=id(b.categ); if(taxId) v.taxes_id=[[6,0,[taxId]]]; if(id(b.pos)){ v.pos_categ_id=id(b.pos); v.available_in_pos=true; }
    const M=b.map||{}, fn=x=>/^[a-z_][a-z0-9_]{1,60}$/.test(String(x||""))?x:"";
    const disc=num(b.disc)!=null&&b.disc<100?num(b.disc):null, ekl=num(b.ekList);
    if(id(b.supplier)){ const line={partner_id:id(b.supplier),min_qty:Math.min(999,Math.max(1,parseInt(b.minQty,10)||1)),...(ewStr(b.supcode)?{product_code:ewStr(b.supcode,60)}:{})};
      if(M.disc&&ekl!=null){ line.price=ekl; if(disc!=null) line.discount=disc; } else if(num(b.ek)!=null) line.price=num(b.ek);
      v.seller_ids=[[0,0,line]]; }
    // Verantwortliche Person (GPSR): eigene Auswahl (z. B. Wizards of the Coast), sonst der Lieferant (Tommy, 29.11.)
    // vb-v354: steht auf der Lieferantenseite ein Hersteller mit Adresse (respReq), nie still den Lieferanten nehmen
    if(b.respReq&&!id(b.resp)) throw new Error(`Verantwortliche Person (GPSR) fehlt: Hersteller laut Lieferant „${ewStr(b.respReq,80)}“. Bitte im Prüffeld die Firma wählen oder „Hersteller neu in etron anlegen“ anhaken, in der Liste oben bei „Verantwortliche Person (GPSR)“ die Firma wählen. Nichts angelegt.`);
    if(fn(M.resp)&&(id(b.resp)||id(b.supplier))) v[fn(M.resp)]=id(b.resp)||id(b.supplier);
    // Herstellercode: Herstellernummer, wenn der Lieferant eine angibt (Blackfire, Tommy 29.11.), sonst Lieferanten-Nr.
    if(fn(M.herst)&&!b.noHerst&&ewStr(b.mfr||b.supcode)) v[fn(M.herst)]=ewStr(b.mfr||b.supcode,60);
    { const P=String(b.pub??"").split(/[,\s]+/).map(id).filter(Boolean).slice(0,6); if(P.length&&fn(M.pub)) v[fn(M.pub)]=[[6,0,P]]; }
    if(b.publish&&fn(M.publ)) v[fn(M.publ)]=true;
    if(b.oos&&fn(M.oos)) v[fn(M.oos)]=true;
    if(ewStr(b.deName)&&fn(b.deField)) v[fn(b.deField)]=ewStr(b.deName,200);
    if(ewStr(b.note)&&b.deField!=="description") v.description="<p>"+ewStr(b.note,300).replace(/[&<>]/g,x=>({"&":"&amp;","<":"&lt;",">":"&gt;"}[x]))+"</p>"; /* interne Notiz (Amigo-Verkaufsstart) */
    if(ewStr(b.desc)){ const d=ewStr(b.desc,4000); if(fn(M.desc)) v[fn(M.desc)]=/<[a-z]/i.test(d)?d:d.split(/\n{2,}/).map(x=>"<p>"+x.replace(/[&<>]/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;"}[ch])).replace(/\n/g,"<br>")+"</p>").join(""); else v.description_sale=d.replace(/<[^>]*>/g," ").replace(/\s+/g," ").trim().slice(0,2000); }
    /* vb-v324 (Tommy, 11.12.): Release zusätzlich in den Webshop-Kurztext (Verkaufsbeschreibung, steht im Webshop unter dem Namen) */
    if(ewStr(b.short)){ const st=ewStr(b.short,200); v.description_sale=v.description_sale?st+"\n\n"+v.description_sale:st; }
    if(typeof b.image==="string"&&b.image.length<7e6&&/^[A-Za-z0-9+/=]+$/.test(b.image)) v.image_1920=b.image;
    // Artikel-Attribute (Asmodee, Tommy 30.11.: Spieldauer „30 Minuten“, Spieleranzahl „1-6“, Alter „8+“): nur vorhandene Werte setzen, fehlende nur melden
    const attrMiss=[]; { const AT=(Array.isArray(b.attrs)?b.attrs:[]).map(x=>({a:ewStr(x&&x.a,60),v:ewStr(x&&x.v,60)})).filter(x=>x.a&&x.v).slice(0,10);
      if(AT.length){ const nz=x=>String(x||"").toLowerCase().replace(/[–—]/g,"-").replace(/\s+/g,""); try{
        const PA=ewList(await ewCall(c,"GET","/search_read/product.attribute",{domain:[["name","in",AT.map(x=>x.a)]],fields:["id","name"],limit:20}));
        const PV=PA.length?ewList(await ewCall(c,"GET","/search_read/product.attribute.value",{domain:[["attribute_id","in",PA.map(x=>x.id)]],fields:["id","name","attribute_id"],limit:2000})):[];
        const lines=[]; for(const x of AT){ const a=PA.find(p=>nz(p.name)===nz(x.a)); if(!a){ attrMiss.push(`Attribut „${x.a}“ gibt es in etron nicht`); continue; }
          const val=PV.find(p=>(Array.isArray(p.attribute_id)?p.attribute_id[0]:p.attribute_id)===a.id&&nz(p.name)===nz(x.v)); if(!val){ attrMiss.push(`${x.a}: Wert „${x.v}“ fehlt in etron`); continue; }
          lines.push([0,0,{attribute_id:a.id,value_ids:[[6,0,[val.id]]]}]); }
        if(lines.length) v.attribute_line_ids=lines; }catch(e){ attrMiss.push("Attribute nicht lesbar: "+String(e.message||e).slice(0,80)); } } }
    const tid=etronIdOf(await ewCall(c,"POST","/create/product.template",null,{values:v})); if(!tid) throw new Error("etron hat keine Nummer für den neuen Artikel zurückgegeben");
    const pp=ewList(await ewCall(c,"GET","/search_read/product.product",{domain:["&",["active","in",[true,false]],["product_tmpl_id","=",tid]],fields:["id","default_code"],limit:2}));
    // Galerie (Tommy, 07.12.): weitere Bilder als Webshop-Zusatzbilder
    let gal={n:0,err:""}; if(Array.isArray(b.gallery)&&b.gallery.length){ try{ gal=await EW_ACTIONS.art_gallery(c,{tmpl:tid,images:b.gallery,name}); }catch(e){ gal={n:0,err:String(e.message||e).slice(0,120)}; } }
    await ewArtNote(c,tid,"Angelegt","");
    if(b.oos&&fn(M.oos)) await ribbonForNew(WEB_CTX,c,tid); /* Webshop „vorbestellbar“ (Tommy 11.12.) */
    return {tmpl:tid,id:pp[0]?.id||null,attrMiss,attrSet:(v.attribute_line_ids||[]).length,galN:gal.n,galErr:gal.err,code:pp[0]?.default_code||v.default_code||"",link:ewBase(c).replace(/\/api\/v2$/,"")+`/web#id=${tid}&model=product.template&view_type=form`}; },
  // Preisabgleich (Tommy, 29.11., Games-Workshop-Liste): VK und EK vorhandener Artikel aktualisieren; dry = nur Vorschau
  // GW-Bilder (vb-v203): welche Artikel haben noch kein Bild?
  // GW-Bestellung (Tommy, 30.11.): offene Angebotsanfragen an GW + Rückstandsliste (offene Wareneingänge von GW)
  async gw_order(c,b){ const sup=parseInt(b.supplier,10); if(!(sup>0)) throw new Error("Lieferant Games Workshop fehlt"); const t0=v=>Array.isArray(v)?v[0]:v, nm=v=>Array.isArray(v)?String(v[1]||""):"";
    const po=ewList(await ewCall(c,"GET","/search_read/purchase.order",{domain:["&",["partner_id","=",sup],["state","in",["draft","sent","to approve"]]],fields:["id","name","date_order","state"],limit:200}));
    const pl=po.length?ewList(await ewCall(c,"GET","/search_read/purchase.order.line",{domain:[["order_id","in",po.map(x=>x.id)]],fields:["order_id","product_id","product_qty"],limit:5000})):[];
    const F=["product_id","product_uom_qty","quantity_done","origin","reference","create_date","date"], ST=["state","not in",["done","cancel","draft"]]; let mv=[], mvErr="";
    for(const d of [["&","&",["picking_code","=","incoming"],ST,["picking_id.partner_id","=",sup]],["&","&",["picking_type_id.code","=","incoming"],ST,["picking_id.partner_id","=",sup]]]){ try{ mv=ewList(await ewCall(c,"GET","/search_read/stock.move",{domain:d,fields:F,limit:5000})); mvErr=""; break; }catch(e){ mvErr=String(e.message||e).slice(0,200); } }
    // Offene Kundenaufträge mit GW-Artikeln (Tommy, 30.11.): nur Menge, Auftragsnummer, Status; keine Kundennamen
    const SF=["order_id","product_id","product_uom_qty","qty_delivered","state"], SS=["state","in",["draft","sent","sale","done"]]; let so=[], soErr="";
    try{ so=ewList(await ewCall(c,"GET","/search_read/sale.order.line",{domain:["&",SS,["product_id.seller_ids.partner_id","=",sup]],fields:SF,limit:5000})); }
    catch(e){ soErr=String(e.message||e).slice(0,200); const P=(b.pids||[]).map(x=>parseInt(x,10)).filter(x=>x>0); if(P.length){ try{ so=[]; for(let i=0;i<P.length;i+=300) so.push(...ewList(await ewCall(c,"GET","/search_read/sale.order.line",{domain:["&",SS,["product_id","in",P.slice(i,i+300)]],fields:SF,limit:5000}))); soErr=""; }catch(e2){ soErr=String(e2.message||e2).slice(0,200); } } }
    const cust=so.map(l=>({pid:t0(l.product_id),pname:nm(l.product_id),qty:Math.max(0,(+l.product_uom_qty||0)-(+l.qty_delivered||0)),so:nm(l.order_id),quot:/draft|sent/.test(l.state)})).filter(x=>x.qty>0&&x.pid);
    const sp=[...new Set(cust.map(x=>x.pid))]; let stock={}; for(let i=0;i<sp.length;i+=300){ try{ for(const x of ewList(await ewCall(c,"GET","/search_read/product.product",{domain:[["id","in",sp.slice(i,i+300)]],fields:["id","qty_available"],limit:300}))) stock[x.id]=+x.qty_available||0; }catch(e){} }
    return {cust,stock,soErr,po:po.map(x=>({name:x.name,date:String(x.date_order||"").slice(0,10),state:x.state})), rfq:pl.filter(l=>t0(l.product_id)).map(l=>({pid:t0(l.product_id),pname:nm(l.product_id),qty:+l.product_qty||0,po:nm(l.order_id)})),
      back:mv.map(m=>({pid:t0(m.product_id),pname:nm(m.product_id),qty:Math.max(0,(+m.product_uom_qty||0)-(+m.quantity_done||0)),ref:String(m.reference||""),origin:String(m.origin||""),date:String(m.create_date||m.date||"").slice(0,10)})).filter(x=>x.qty>0&&x.pid),mvErr}; },
  // Asmodee-Preisliste (Tommy, 30.11.): passende etron-Artikel über Lief.-Nr. (Einkaufszeile), Herstellercode oder EAN lesen
  async asm_prices(c,b){ const sup=parseInt(b.supplier,10); if(!(sup>0)) throw new Error("Lieferant Asmodee fehlt"); const t0=v=>Array.isArray(v)?v[0]:v, nm=v=>Array.isArray(v)?String(v[1]||""):"";
    const S=[...new Set((b.skus||[]).map(x=>ewStr(x,40)).filter(Boolean))].slice(0,3000), E=[...new Set((b.eans||[]).map(x=>ewStr(x,20)).filter(x=>/^\d{8,14}$/.test(x)))].slice(0,3000);
    const hf=/^[a-z_][a-z0-9_]{1,60}$/.test(String(b.hf||""))?b.hf:"", siF=["id","product_tmpl_id","product_code","price",...(b.disc?["discount"]:[])];
    const si=ewList(await ewCall(c,"GET","/search_read/product.supplierinfo",{domain:[["partner_id","=",sup]],fields:siF,limit:8000}));
    const T=[...new Set(si.filter(l=>S.includes(String(l.product_code||"").trim())).map(l=>t0(l.product_tmpl_id)))], A=["active","=",true], pp=new Map(), PF=["id","product_tmpl_id","name","barcode","list_price","standard_price","qty_available",...(hf?[hf]:[])];
    const q=async d=>{ for(const x of ewList(await ewCall(c,"GET","/search_read/product.product",{domain:["&",A,d],fields:PF,limit:2000}))) pp.set(x.id,x); };
    for(let i=0;i<T.length;i+=300) await q(["product_tmpl_id","in",T.slice(i,i+300)]);
    for(let i=0;i<E.length;i+=300) await q(["barcode","in",E.slice(i,i+300)]);
    if(hf) for(let i=0;i<S.length;i+=300){ try{ await q([hf,"in",S.slice(i,i+300)]); }catch(e){} }
    let X=null, XB={}; try{ X=await ewXbc(c); if(X){ const xi=[...await ewXbcFind(c,X,E)]; for(let i=0;i<xi.length;i+=300) await q(["id","in",xi.slice(i,i+300)]); XB=await ewXbcGet(c,X,[...pp.keys()]); } }catch(e){}
    const items=[...pp.values()].map(p=>{ const tid=t0(p.product_tmpl_id), l=si.find(x=>t0(x.product_tmpl_id)===tid); return {id:p.id,tid,name:ewStr(p.name,160),ean:String(p.barcode||""),xbc:XB[p.id]||[],herst:hf?String(p[hf]||""):"",vk:+p.list_price||0,ek:+p.standard_price||0,qty:+p.qty_available||0,line:l?{id:l.id,code:String(l.product_code||"").trim(),price:+l.price||0,disc:l.discount!=null?+l.discount:null}:null}; });
    const seen=new Set(items.map(x=>x.tid)); let other=[...new Map(si.filter(l=>!seen.has(t0(l.product_tmpl_id))).map(l=>[t0(l.product_tmpl_id),{tid:t0(l.product_tmpl_id),name:ewStr(nm(l.product_tmpl_id),160),code:String(l.product_code||"").trim()}])).values()];
    // Weggefallen (Tommy, 08.12.): nur aktive Artikel, mit Artikel-ID, EAN und Bestand (für „vermutlich neuer Code“)
    if(b.otherIds&&other.length){ const OT=other.map(o=>o.tid), PM=new Map(); try{ for(let i=0;i<OT.length;i+=300) for(const p of ewList(await ewCall(c,"GET","/search_read/product.product",{domain:["&",A,["product_tmpl_id","in",OT.slice(i,i+300)]],fields:["id","product_tmpl_id","barcode","qty_available"],limit:2000}))) if(!PM.has(t0(p.product_tmpl_id))) PM.set(t0(p.product_tmpl_id),p);
        other=other.filter(o=>PM.has(o.tid)).map(o=>{ const p=PM.get(o.tid); return {...o,id:p.id,ean:String(p.barcode||""),qty:+p.qty_available||0}; }); }catch(e){} }
    return {items,other,xbc:X?X.label:""}; },
  async art_noimg(c,b){ const ids=(b.ids||[]).map(x=>parseInt(x,10)).filter(x=>x>0).slice(0,60); if(!ids.length) return {ids:[]}; const A=["active","in",[true,false]];
    const pp=ewList(await ewCall(c,"GET","/search_read/product.product",{domain:["&",A,["id","in",ids]],fields:["id","image_128"],limit:100})); return {ids:pp.filter(x=>!x.image_128).map(x=>x.id),imgs:b.withImg?pp.filter(x=>x.image_128).map(x=>({id:x.id,img:String(x.image_128)})):undefined}; },
  async art_prices(c,b){ const its=(b.items||[]).slice(0,60).map(x=>({id:parseInt(x.id,10),vk:typeof x.vk==="number"&&x.vk>=0?x.vk:null,ek:typeof x.ek==="number"&&x.ek>=0?x.ek:null,ekList:typeof x.ekList==="number"&&x.ekList>=0?x.ekList:null,disc:typeof x.disc==="number"&&x.disc>=0&&x.disc<100?x.disc:null,code:ewStr(x.code,60),setCode:!!x.setCode,ean:/^\d{8,14}$/.test(String(x.ean||""))?String(x.ean):"",setEan:!!x.setEan,name:ewStr(x.name,200),herst:ewStr(x.herst,60),deName:ewStr(x.deName,200),minq:parseInt(x.minq,10)>=0?Math.min(9999,parseInt(x.minq,10)):null})).filter(x=>x.id>0); if(!its.length) return {rows:[]};
    const A=["active","in",[true,false]], t0=v=>Array.isArray(v)?v[0]:v, sup=parseInt(b.supplier,10)||null;
    if(!can("preis")) for(const x of its){ x.vk=null; x.ek=null; x.ekList=null; x.disc=null; } /* vb-v326: Preise nur mit Recht „Preise ändern“ */
    let route=null; if(its.some(x=>x.minq)){ try{ const R=ewList(await ewCall(c,"GET","/search_read/stock.route",{domain:["|",["name","ilike","einkauf"],["name","ilike","buy"]],fields:["id","name"],limit:5})); route=(R.find(r=>/^einkauf|^buy$/i.test(r.name))||R[0]||{}).id||null; }catch(e){} }
    const pp=ewList(await ewCall(c,"GET","/search_read/product.product",{domain:["&",A,["id","in",its.map(x=>x.id)]],fields:["id","product_tmpl_id","name","barcode","list_price","standard_price","qty_available","active"],limit:200}));
    // Neue EAN (Tommy, 08.12.: neue Verpackung): alte EAN in die interne Notiz, damit sie nachvollziehbar bleibt
    let X=null, XB={}; if(its.some(x=>x.ean)){ try{ X=await ewXbc(c); if(X) XB=await ewXbcGet(c,X,pp.map(p=>p.id)); }catch(e){ X=null; } }
    let NT={}; if(!b.dry&&its.some(x=>x.setEan)){ try{ for(const t of ewList(await ewCall(c,"GET","/search_read/product.template",{domain:[["id","in",pp.map(p=>t0(p.product_tmpl_id))]],fields:["id","description"],limit:200}))) NT[t.id]=String(t.description||""); }catch(e){} }
    // Herstellercode (z. B. GW „98-05 DE“, Tommy 29.11.) nur wenn das Feld bekannt ist
    const hf=/^[a-z_][a-z0-9_]{1,60}$/.test(String(b.hf||""))?b.hf:""; let HT={}; if(hf&&its.some(x=>x.herst)){ try{ for(const t of ewList(await ewCall(c,"GET","/search_read/product.template",{domain:[["id","in",pp.map(p=>t0(p.product_tmpl_id))]],fields:["id",hf],limit:200}))) HT[t.id]=t[hf]||""; }catch(e){} }
    const df=/^[a-z_][a-z0-9_]{1,60}$/.test(String(b.deField||""))?b.deField:""; let DT={}; if(df&&its.some(x=>x.deName)){ try{ for(const t of ewList(await ewCall(c,"GET","/search_read/product.template",{domain:[["id","in",pp.map(p=>t0(p.product_tmpl_id))]],fields:["id",df],limit:200}))) DT[t.id]=t[df]||""; }catch(e){} }
    let si=[]; if(sup){ try{ si=ewList(await ewCall(c,"GET","/search_read/product.supplierinfo",{domain:["&",["partner_id","=",sup],["product_tmpl_id","in",pp.map(p=>t0(p.product_tmpl_id))]],fields:["id","product_tmpl_id","price","product_code",...(b.discF?["discount"]:[])],limit:400})); }catch(e){} }
    const out=[]; for(const x of its){ const p=pp.find(q=>q.id===x.id); if(!p){ out.push({id:x.id,err:"nicht gefunden"}); continue; } const tid=t0(p.product_tmpl_id), w={}, ch=[];
      if(x.vk!=null&&Math.abs((p.list_price||0)-x.vk)>=0.005){ w.list_price=x.vk; ch.push("VK"); } /* Kostenpreis (standard_price) NIE schreiben: etron nutzt Durchschnittskosten (AVCO), eine Änderung bewertet den Bestand um (Tommy, 08.12.) */
      // Name (nur wenn gewünscht) und Mindestbestand = Nachbestellregel „Min.“ (Tommy, 29.11.)
      if(x.name&&x.name!==p.name){ w.name=x.name; ch.push("Name"); }
      if(hf&&x.herst&&(tid in HT)&&String(HT[tid]||"")!==x.herst){ w[hf]=x.herst; ch.push("Herstellercode"); }
      if(df&&x.deName&&(tid in DT)&&String(DT[tid]||"").trim()!==x.deName){ w[df]=x.deName; ch.push("DE-Name"); }
      // Nachbestellregel (Tommy, 29.11.): Module-Artikel → Regel mit Route „Einkaufen“, bevorzugtem Lieferanten und Min.; sonst Regel archivieren (nicht löschen)
      let opCh=""; if(x.minq!=null){ let op=null; try{ op=ewList(await ewCall(c,"GET","/search_read/stock.warehouse.orderpoint",{domain:["&",["active","in",[true,false]],["product_id","=",x.id]],fields:["id","product_min_qty","product_max_qty","active","route_id","supplier_id"],limit:1}))[0]||null; }catch(e){ opCh="Fehler: "+String(e.message||e).slice(0,100); }
        if(!opCh){ const sl=si.find(l=>t0(l.product_tmpl_id)===tid);
          if(x.minq===0){ if(op&&op.active!==false){ opCh="Regel archivieren"; ch.push("Min"); if(!b.dry){ try{ await ewCall(c,"POST","/call/stock.warehouse.orderpoint/write",null,{ids:[op.id],args:[{active:false}],kwargs:{}}); }catch(e){ opCh="Fehler: "+String(e.message||e).slice(0,100); } } } }
          else { const want={product_min_qty:x.minq,...(!op||(op.product_max_qty||0)<x.minq?{product_max_qty:x.minq}:{}),...(op&&op.active===false?{active:true}:{}),...(route&&(!op||t0(op.route_id)!==route)?{route_id:route}:{}),...(sl&&(!op||t0(op.supplier_id)!==sl.id)?{supplier_id:sl.id}:{})};
            const diff=!op||op.active===false||Math.abs((op.product_min_qty||0)-x.minq)>=0.5||want.route_id||want.supplier_id;
            if(diff){ opCh=op?(op.active===false?"Regel wieder aktiv, ":"")+`Min. ${op.product_min_qty} → ${x.minq}`:`neue Regel, Min. ${x.minq}`; if(want.route_id) opCh+=", Route Einkaufen"; if(want.supplier_id) opCh+=", Lieferant"; ch.push("Min");
              if(!b.dry){ try{ if(op) await ewCall(c,"POST","/call/stock.warehouse.orderpoint/write",null,{ids:[op.id],args:[want],kwargs:{}}); else await ewCall(c,"POST","/create/stock.warehouse.orderpoint",null,{values:{product_id:x.id,...want}}); }catch(e){ opCh="Fehler: "+String(e.message||e).slice(0,100); } } } } } }
      // EAN geändert (z. B. neue Verpackung) und Lief.-Nr. geändert (z. B. GW-SS-Code): nur anzeigen, schreiben nur mit Haken (setEan/setCode)
      const xb=XB[p.id]||[], eanCh=!!(x.ean&&String(p.barcode||"")!==x.ean&&!xb.includes(x.ean)); let wp=null; if(eanCh){ ch.push("EAN"); if(x.setEan){ w.barcode=x.ean; if(p.barcode&&X&&!b.dry){ try{ wp=await ewXbcAdd(c,X,p.id,xb,String(p.barcode)); }catch(e){} } if(p.barcode){ const d=new Date(), dd=`${String(d.getDate()).padStart(2,"0")}.${String(d.getMonth()+1).padStart(2,"0")}.${d.getFullYear()}`, old=String(NT[tid]||"").trim(); w.description=(old&&old!=="<p><br></p>"?old:"")+`<p>Alte EAN ${p.barcode} (bis ${dd}, neue EAN ${x.ean})</p>`; } } }
      const line=si.find(l=>t0(l.product_tmpl_id)===tid), lw={}; const codeCh=!!(line&&x.code&&line.product_code&&String(line.product_code).trim().toUpperCase()!==x.code.trim().toUpperCase()); if(codeCh){ ch.push("Lief.-Nr."); if(x.setCode) lw.product_code=x.code; } if(line&&x.ekList!=null){ if(Math.abs((line.price||0)-x.ekList)>=0.005) lw.price=x.ekList; if(b.discF&&x.disc!=null&&Math.abs((line.discount||0)-x.disc)>=0.005) lw.discount=x.disc; } else if(line&&x.ek!=null&&Math.abs((line.price||0)-x.ek)>=0.005) lw.price=x.ek; if(line&&x.code&&!line.product_code) lw.product_code=x.code; if(lw.price!=null||lw.discount!=null) ch.push("EK");
      const lineEk=line?Math.round((line.price||0)*(100-(+line.discount||0)))/100:null, newLineEk=x.ekList!=null?Math.round(x.ekList*(100-(x.disc!=null?x.disc:(+line?.discount||0))))/100:x.ek;
      if(!b.dry){ try{ if(Object.keys(w).length) await ewCall(c,"POST","/call/product.template/write",null,{ids:[tid],args:[w],kwargs:{}}); if(Object.keys(lw).length) await ewCall(c,"POST","/call/product.supplierinfo/write",null,{ids:[line.id],args:[lw],kwargs:{}}); if(wp) await ewCall(c,"POST","/call/product.product/write",null,{ids:[p.id],args:[wp],kwargs:{}}); }
        catch(e){ out.push({id:x.id,err:String(e.message||e).slice(0,200)}); continue; }
        const nt=ch.filter(k=>!(k==="VK"||(k==="EAN"&&w.barcode==null)||(k==="Lief.-Nr."&&lw.product_code==null)||(k==="Min"&&/^Fehler/.test(opCh))));
        if(w.list_price!=null) nt.unshift(`VK ${ewEur(p.list_price)} → ${ewEur(w.list_price)}`);
        if(nt.length&&!b.noNote) await ewArtNote(c,tid,"Geändert",nt.join(", ")); }
      out.push({id:x.id,name:ewStr(p.name,120),active:p.active!==false,oldVk:p.list_price,newVk:x.vk,oldEk:lineEk,newEk:newLineEk,cost:p.standard_price,stock:+p.qty_available||0,oldEan:String(p.barcode||""),newEan:x.ean,xbc:xb,oldCode:line?String(line.product_code||""):"",newCode:x.code,noLine:!line&&(x.ek!=null||x.ekList!=null),newName:x.name||"",oldDe:df&&(tid in DT)?String(DT[tid]||""):"",newDe:x.deName||"",oldHerst:hf&&(tid in HT)?String(HT[tid]||""):"",newHerst:x.herst||"",opCh,ch,line:!!line,lineCh:Object.keys(lw)}); }
    if(!b.dry) dlog("INFO",`Preisabgleich: ${out.filter(o=>o.ch?.length||o.lineCh?.length).length} Artikel geändert`);
    return {rows:out,xbc:X?X.label:""}; },
  // Display = Set-Artikel aus N Boostern (Tommy, 28.11.): Aufbau eines vorhandenen Displays nur lesen
  async art_bom_ref(c,b){ const q=ewStr(b.q,60); if(!q) throw new Error("Bitte die Artikelnummer eines vorhandenen Displays eintragen."); const A=["active","in",[true,false]];
    const bi=await ewBundle(c); if(bi) return await ewBundleRef(c,q,bi);
    let t=ewList(await ewCall(c,"GET","/search_read/product.template",{domain:["&",A,"|",["default_code","=",q],["barcode","=",q]],fields:["id","name","default_code","list_price"],limit:2}))[0];
    let boms; try{ boms=t?ewList(await ewCall(c,"GET","/search_read/mrp.bom",{domain:[["product_tmpl_id","=",t.id]],fields:["id","type","product_qty","code"],limit:3})):[];
      // vb-v252: Vorlage fehlt oder hat keine Stückliste → zuletzt angelegtes Set-Display in etron als Vorlage nehmen
      if(!boms.length){ const lb=ewList(await ewCall(c,"GET","/search_read/mrp.bom",{domain:[["type","=","phantom"]],fields:["id","type","product_qty","code","product_tmpl_id"],limit:1,order:"id desc"}))[0];
        if(lb){ const tid=Array.isArray(lb.product_tmpl_id)?lb.product_tmpl_id[0]:lb.product_tmpl_id; t={id:tid,name:Array.isArray(lb.product_tmpl_id)?lb.product_tmpl_id[1]:"Set-Display "+tid}; boms=[lb]; } } }
    catch(e){ if(!t) throw new Error(`In etron gibt es keinen Artikel mit der Nummer ${q}.`); let set=[]; try{ const fg=await ewCall(c,"POST","/call/product.template/fields_get",null,{args:[],kwargs:{attributes:["string","type","relation"]}}); const F=fg?.result??fg;
        set=Object.entries(F||{}).filter(([k,x])=>/set|pack|kit|bundle|stückliste|bom|komponent/i.test(k+" "+(x.string||""))).map(([k,x])=>`${k} („${x.string}“, ${x.type}${x.relation?" → "+x.relation:""})`).slice(0,15); }catch(x){}
      return {tmpl:t.id,name:t.name,err:String(e.message||e).slice(0,300),set}; }
    // Produktart (Tommy, 29.11.: Displays müssen Produktart „Set“ haben): Auswahlfelder der Vorlage mit „Produktart“/„Typ“ lesen
    if(!t) throw new Error(`In etron gibt es keinen Artikel mit der Nummer ${q} und kein anderes Set-Display.`); const kind={}; try{ const fg=await ewCall(c,"POST","/call/product.template/fields_get",null,{args:[],kwargs:{attributes:["string","type","readonly"]}}); const F=fg?.result??fg;
      const ks=Object.entries(F||{}).filter(([k,x])=>x.type==="selection"&&!x.readonly&&(/produktart|artikelart|product type/i.test(x.string||"")||["detailed_type","type"].includes(k))).map(([k])=>k).slice(0,6);
      if(ks.length){ const tv=ewList(await ewCall(c,"GET","/search_read/product.template",{domain:[["id","=",t.id]],fields:ks,limit:1}))[0]||{}; for(const k of ks) if(tv[k]!=null&&tv[k]!==false) kind[k]=tv[k]; } }catch(e){}
    const bom=boms[0]; if(!bom) return {tmpl:t.id,name:t.name,none:true,kind};
    const lines=ewList(await ewCall(c,"GET","/search_read/mrp.bom.line",{domain:[["bom_id","=",bom.id]],fields:["id","product_id","product_qty"],limit:10}));
    return {tmpl:t.id,name:t.name,bom:bom.id,type:bom.type,qty:bom.product_qty,kind,lines:lines.map(l=>({name:Array.isArray(l.product_id)?l.product_id[1]:String(l.product_id),qty:l.product_qty}))}; },
  // Set anlegen: Display (Vorlage tmpl) besteht aus qty × Booster (Variante comp). Nur wenn das Display noch keine Stückliste hat.
  async art_bom(c,b){ const tmpl=parseInt(b.tmpl,10), comp=parseInt(b.comp,10), qty=parseInt(b.qty,10); if(!(tmpl>0&&comp>0&&qty>0&&qty<1000)) throw new Error("Set: Angaben unvollständig");
    const type=["phantom","normal"].includes(b.type)?b.type:"phantom"; const bi=await ewBundle(c);
    let kindSet=""; const K=Object.fromEntries(Object.entries(b.kind||{}).filter(([k,v])=>/^[a-z_][a-z0-9_]{1,60}$/.test(k)&&typeof v==="string"&&v.length<40));
    if(Object.keys(K).length){ try{ await ewCall(c,"POST","/call/product.template/write",null,{ids:[tmpl],args:[K],kwargs:{}}); kindSet=Object.values(K).join(", "); }catch(e){ kindSet="Fehler: "+String(e.message||e).slice(0,120); } }
    if(bi){ const t=ewList(await ewCall(c,"GET","/search_read/product.template",{domain:[["active","in",[true,false]],["id","=",tmpl]],fields:["id","bundle_line_ids"],limit:1}))[0]; if(!t) throw new Error("Display nicht gefunden");
      if((t.bundle_line_ids||[]).length) return {bom:"bundle",existed:true,kindSet};
      let cid=comp; if(bi.compRel==="product.template"){ const pp=ewList(await ewCall(c,"GET","/search_read/product.product",{domain:[["active","in",[true,false]],["id","=",comp]],fields:["id","product_tmpl_id"],limit:1}))[0]; cid=Array.isArray(pp?.product_tmpl_id)?pp.product_tmpl_id[0]:(pp?.product_tmpl_id||comp); }
      try{ await ewCall(c,"POST","/call/product.template/write",null,{ids:[tmpl],args:[{bundle_line_ids:[[0,0,{[bi.comp]:cid,[bi.qty]:qty}]]}],kwargs:{}}); }
      catch(e){ throw new Error(`${String(e.message||e).slice(0,300)} (Set-Zeile ${bi.model}: Booster-Feld ${bi.comp} → ${bi.compRel}, Menge ${bi.qty}, Display-Feld ${bi.parent||"?"})`); }
      return {bom:"bundle",kindSet}; }
    const ex=ewList(await ewCall(c,"GET","/search_read/mrp.bom",{domain:[["product_tmpl_id","=",tmpl]],fields:["id"],limit:1}))[0]; if(ex) return {bom:ex.id,existed:true,kindSet};
    const bom=etronIdOf(await ewCall(c,"POST","/create/mrp.bom",null,{values:{product_tmpl_id:tmpl,product_qty:1,type}})); if(!bom) throw new Error("etron hat keine Nummer für die Stückliste zurückgegeben");
    await ewCall(c,"POST","/create/mrp.bom.line",null,{values:{bom_id:bom,product_id:comp,product_qty:qty}});
    return {bom,kindSet}; },
};
// vb-v326 (Tommy, 11.12.): etron kennt nur einen Benutzer → wer in der App angemeldet war, steht als interne Notiz (Chatter) am Artikel. Fehler hier brechen nichts ab.
const ewEur = x => (Math.round((+x||0)*100)/100).toFixed(2).replace(".",",")+" €";
function artWho(){ try{ const k=staff(), n=staffName(); return k?(n&&n!==k?`${n} (${k})`:k):"unbekannt"; }catch(e){ return "unbekannt"; } }
async function ewArtNote(c,tid,what,detail){ if(!tid) return; const body=`${what} mit der App von ${artWho()} am ${fmtDate(today())}${detail?": "+String(detail).slice(0,400):""}`; /* reiner Text wie bei der Abholerinnerung (sale.order); Odoo maskiert ihn selbst */
  try{ await ewCall(c,"POST","/call/product.template/message_post",null,{ids:[tid],args:[],kwargs:{body,message_type:"comment",subtype_xmlid:"mail.mt_note"}}); }
  catch(e){ dlog("WARN",`Notiz am Artikel ${tid} nicht gespeichert: ${e.message||e}`); } }
// vb-v326: welches Recht braucht eine Änderung an einem vorhandenen Artikel (null = „Artikel anlegen“ reicht)
function artOptRight(o){ const k=String(o?.k||""), lab=String(o?.lab||"");
  if(k==="vk"&&/abweichend/.test(lab)) return "preis";
  if((k==="sup_price"||k==="sup_discount")&&/abweichend/.test(lab)) return "preis";
  if(["main","suprepl","opr","pubx"].includes(k)) return "fix";
  if((k==="img"||k==="gal")&&/ersetzen/.test(lab)) return "fix";
  return null; }
async function etronWeb(action, data){ const c=await ewCfg(); if(!c||!c.key||!c.secret||!c.url) throw new Error("etron-Zugang ist nicht eingerichtet (Einstellungen → etron-Schnittstelle).");
  const f=EW_ACTIONS[action]; if(!f) throw new Error("unbekannte Aktion"); try{ touch(); }catch(e){} /* vb-v326: lange Listen-Läufe melden nicht mitten drin ab */
  try{ return await f(c,data); }catch(e){ dlog("ERROR",`ETRON ${action} FEHLER: ${e.message||e}`); throw e; } }
// ---------- etron direkt (nur im Programm): Kunden suchen/anlegen, Aufträge anlegen
// Antwort von create: Zahl, [Zahl] oder {id: Zahl}
function etronIdOf(r){ const v=r?.result??r; if(typeof v==="number") return v; if(Array.isArray(v)) return etronIdOf(v[0]); if(v&&typeof v==="object") return etronIdOf(v.id??v.result??v.data); const n=parseInt(v,10); return n>0?n:null; }
const etronTel = p => [p.mobile,p.phone].filter(x=>x&&x!==false).join(" / ");
async function etronFindPartners(fn, ln, tel){ const qs=[]; const d=String(tel||"").replace(/\D/g,""); if(d.length>=6) qs.push(d.slice(-8)); if((ln||"").trim().length>=2) qs.push(ln.trim()); else if((fn||"").trim().length>=2) qs.push(fn.trim());
  const seen=new Map(); for(const q of qs){ const r=await etronCall("partner_search",{q}); for(const p of r.items||[]) if(p&&p.id&&!seen.has(p.id)) seen.set(p.id,p); }
  const f=norm(fn||""); return [...seen.values()].sort((a,b)=>(norm(b.name||"").includes(f)?1:0)-(norm(a.name||"").includes(f)?1:0)).slice(0,10); }
function etronHitsHtml(list){ return list.map(p=>`<button type="button" class="sm" data-epid="${p.id}">Nr. ${p.id}: ${esc(p.name||"")}${etronTel(p)?` <span class="muted">${esc(etronTel(p))}</span>`:""}${p.email?` <span class="muted">${esc(p.email)}</span>`:""}</button>`).join(" "); }
const COUNTRIES = [["AT","Österreich"],["DE","Deutschland"],["CH","Schweiz"],["IT","Italien"],["SI","Slowenien"],["HU","Ungarn"],["CZ","Tschechien"],["SK","Slowakei"],["LI","Liechtenstein"]];
const countrySel = (id, v="AT") => `<select id="${id}">${COUNTRIES.map(([c,n])=>`<option value="${c}" ${c===v?"selected":""}>${n}</option>`).join("")}</select>`;
async function etronCreatePartner(fn, ln, tel, mail, country="AT"){ if(!String(tel||"").trim()&&!String(mail||"").trim()) throw new Error("Für etron bitte Telefon oder E-Mail eintragen (eines ist Pflicht)");
  dlog("INFO",`Kunde in etron anlegen (Land ${country})`); const r=await etronCall("partner_create",{firstname:fn,lastname:ln,phone:tel,email:mail,country}); const id=etronIdOf(r); if(!id){ dlog("ERROR","Kunde in etron anlegen: keine Kundennummer in der Antwort"); throw new Error("etron hat keine Kundennummer zurückgegeben"); } dlog("INFO",`Kunde in etron angelegt: Partner ${id}`); return id; }
// Preis mit etron abgleichen: leerer Preis in der App wird aus etron übernommen, eine Abweichung wird am Produkt angezeigt.
const etNew = x => x ? {etronArtId:String(x.id),...(x.code?{articleNo:x.code}:{}),...(typeof x.price==="number"?{etronPrice:x.price,price:x.price}:{})} : {};
async function priceSync(pid, ep){ const p=S.products[pid]; if(!p||typeof ep!=="number") return;
  const patch={}; if(p.etronPrice!==ep) patch.etronPrice=ep; if(p.price==null||p.price==="") patch.price=ep;
  else if(Math.abs(p.price-ep)>0.004) dlog("WARN",`Preis weicht ab bei Produkt ${pid}: App ${p.price}, etron ${ep}`);
  if(Object.keys(patch).length) await write("products",pid,patch); }
// Vor der Zuteilung prüfen, ob es zu Vorbestellungen schon etron-Aufträge gibt (Tommy, 27.11.), damit nichts doppelt gebucht wird.
S.etChk = S.etChk || {};
const ET_STATE = {draft:"Angebot", sent:"Angebot gesendet", sale:"Auftrag", done:"erledigt"};
async function etChkRun(pid){ const p=S.products[pid]; if(!p) return;
  if(odooCfg().key!=="id") throw new Error("Prüfung geht nur, wenn die etron-Nr. die Partner-ID ist (Einstellungen).");
  let prod=null, pinfo=null; if(artIdOf(p.etronArtId)){ pinfo=await etronCall("product_by_id",{id:artIdOf(p.etronArtId),code:p.articleNo||""}); prod=pinfo.id; }
  else if(p.articleNo){ const r=await etronCall("product_find",{codes:[p.articleNo.trim()]}); pinfo=(r.items||[])[0]||null; prod=pinfo?.id; }
  else if(p.supCode){ pinfo=await etronCall("product_by_supcode",{code:String(p.supCode)}); prod=pinfo?.id; if(prod) await write("products",pid,{etronArtId:String(prod),...(pinfo.default_code?{articleNo:pinfo.default_code}:{})}); else throw new Error(`In etron gibt es keinen Artikel mit der Lieferanten-Nr. ${p.supCode}. Bitte oben „Artikel in etron suchen“.`); }
  if(!prod) throw new Error("Artikel nicht mit etron verknüpft: oben „Artikel in etron suchen“ und übernehmen.");
  { const G=shGroup(p); if(G) return etChkGroup(pid, G, prod, pinfo); }
  // vb-v261 (Tommy, 02.12.): auch schon als Auftrag markierte prüfen, ob etron inzwischen ausgeliefert hat → „Abgeholt“
  const os=ordersOf(pid).filter(o=>!["Storniert","Abgeholt"].includes(o.status)&&(o.qty||0)>0);
  const withEt=os.filter(o=>parseInt(S.customers[o.customerId]?.etronId,10)>0); const ids=[...new Set(withEt.map(o=>parseInt(S.customers[o.customerId].etronId,10)))];
  const lines=[]; for(let i=0;i<ids.length;i+=80){ const r=await etronCall("order_lines_check",{product_id:prod,partner_ids:ids.slice(i,i+80)}); lines.push(...(r.items||[])); }
  const byP=new Map(); for(const l of lines){ if(!byP.has(l.partner)) byP.set(l.partner,[]); byP.get(l.partner).push(l); }
  const dlvd=L=>{ const q=L.reduce((t,l)=>t+(l.qty||0),0), d=L.reduce((t,l)=>t+(l.dlv||0),0); return d>0&&d>=q; }, eoOf=L=>[...new Set(L.map(l=>l.order))].join(", ");
  // ausgelieferte Menge = bekommen (Tommy, 02.12.): ganz geliefert → „Abgeholt“; teilweise → gelieferter Teil „Abgeholt“, Rest bleibt als eigene Vorbestellung
  const applyDlv=async(o,L)=>{ const d=L.reduce((t,l)=>t+(l.dlv||0),0), q=L.reduce((t,l)=>t+(l.qty||0),0); if(!(d>0)) return false; const eo=o.etronOrder||eoOf(L);
    if(d>=o.qty){ await write("orders",o.id,{status:"Abgeholt",etron:true,etronOrder:eo,alloc:o.qty}); return true; }
    await write("orders",o.id,{qty:d,alloc:d,status:"Abgeholt",etron:true,etronOrder:eo,comment:[o.comment,`Teillieferung laut etron: ${d} von ${o.qty}`].filter(Boolean).join(" · ")});
    const rest=o.qty-d, inEt=q-d>0; const {id,...base}=o; await write("orders",newId("o"),{...base,qty:rest,alloc:inEt?Math.min(rest,q-d):(o.alloc!=null?Math.max(0,o.alloc-d):null),status:inEt?"Auftrag angelegt":o.status,etron:inEt,etronOrder:inEt?eo:"",comment:`Rest nach Teillieferung (${d} von ${o.qty} geliefert)`,createdAt:new Date().toISOString()},"set"); return true; };
  let auto=0, autoEt=0; const rows=[]; for(const o of withEt){ const L=byP.get(parseInt(S.customers[o.customerId].etronId,10))||[]; if(!L.length) continue;
    if(await applyDlv(o,L)){ auto++; continue; }
    // vb-v263 (Tommy, 02.12.): etron-Auftrag vorhanden, noch nicht geliefert → automatisch „Auftrag angelegt“ (zählt als zugeteilt)
    if(!isEt(o)){ const q=L.reduce((t,l)=>t+(l.qty||0),0); await write("orders",o.id,{status:o.status==="Warteliste"?"Warteliste":"Auftrag angelegt",etron:true,etronOrder:eoOf(L),alloc:Math.min(o.qty,q||o.qty)}); autoEt++; } }
  // etron-Aufträge für diesen Artikel ohne Vorbestellung in der App (Tommy, 27.11.): zum Aufnehmen anbieten
  const AL=await etronCall("order_lines_product",{product_id:prod}), all=AL.items||[]; const known=new Set(ordersOf(pid).map(o=>parseInt(S.customers[o.customerId]?.etronId,10)).filter(Boolean));
  const missMap=new Map(); for(const l of all){ if(!l.partner||known.has(l.partner)) continue; const k=l.partner; if(!missMap.has(k)) missMap.set(k,{partner:k,pname:l.pname,lines:[]}); missMap.get(k).lines.push(l); }
  // vb-v260: Kunden ohne etron-Nr. (z. B. aus dem Excel-Import) über den Namen zuordnen, damit kein Kunde doppelt angelegt und nichts doppelt zugeteilt wird
  let hid=0; const miss0=[...missMap.values()].map(m=>{ const byId=Object.values(S.customers).find(c=>parseInt(c.etronId,10)===m.partner); const wk=x=>norm(x).split(/\s+/).filter(Boolean).sort().join(" "), bn=byId?null:(custByName(m.pname)||Object.values(S.customers).find(c=>wk(c.name)&&wk(c.name)===wk(m.pname))||dupesOf({id:"_",name:m.pname,etronId:String(m.partner)}).find(c=>!parseInt(c.etronId,10)&&ordersOf(pid).some(o=>o.customerId===c.id))); const byName=bn&&!parseInt(bn.etronId,10)?bn:null; return {...m,cid:byId?.id||byName?.id||null,byName:!!byName}; });
  // ausgeliefert: vorhandene Vorbestellung dieses Kunden auf „Abgeholt“, Zeile ausblenden (Tommy: nur Relevantes sehen)
  const miss=[]; for(const m of miss0){ const o=m.cid?ordersOf(pid).find(x=>x.customerId===m.cid&&!["Storniert","Abgeholt"].includes(x.status)):null, d=m.lines.reduce((t,l)=>t+(l.dlv||0),0);
    if(o&&d>0){ if(m.byName&&!parseInt(S.customers[m.cid]?.etronId,10)) await write("customers",m.cid,{etronId:String(m.partner)}); await applyDlv(o,m.lines); auto++; if(dlvd(m.lines)){ hid++; continue; } }
    else if(o&&!isEt(o)){ if(m.byName&&!parseInt(S.customers[m.cid]?.etronId,10)) await write("customers",m.cid,{etronId:String(m.partner)}); const q=m.lines.reduce((t,l)=>t+(l.qty||0),0); await write("orders",o.id,{status:o.status==="Warteliste"?"Warteliste":"Auftrag angelegt",etron:true,etronOrder:eoOf(m.lines),alloc:Math.min(o.qty,q||o.qty)}); autoEt++; continue; }
    else if(dlvd(m.lines)){ hid++; continue; } miss.push(m); }
  let stock={}; try{ stock=await etronCall("product_stock",{id:prod}); }catch(e){ dlog("WARN","Lagerbestand nicht lesbar: "+(e.message||e)); }
  try{ stock.rec=(await etronCall("product_receipts",{id:prod})).items||[]; }catch(e){ stock.recErr=String(e.message||e).slice(0,160); dlog("WARN","Zubuchungen nicht lesbar: "+stock.recErr); }
  // Kassenverkäufe: Beleg mit Kunde, der den Artikel vorbestellt hat → Vorbestellung „Abgeholt“ (wie ein ausgelieferter Auftrag)
  let pos=null, posErr=""; try{ pos=(await etronCall("pos_lines_product",{product_id:prod})).items||[]; auto+=await posAuto(pid,pos); }catch(e){ posErr=String(e.message||e).slice(0,160); dlog("WARN","Kassenverkäufe nicht lesbar: "+posErr); }
  // Wareneingang noch leer → Zubuchungen aus etron automatisch übernehmen (schon zugeteilte Menge + Zubuchungen); ist er schon eingetragen, nur anzeigen (sonst doppelt)
  { const pp=S.products[pid]; const L=(stock.rec||[]).filter(m=>!(pp.etRec||[]).map(String).includes(String(m.id))&&etRecNew(m)); if(L.length&&num(pp.received)==null){ const fixed=ordersOf(pid).filter(o=>LOCKED.has(o.status)).reduce((t,o)=>t+(o.alloc||0),0), q=L.reduce((t,m)=>t+m.qty,0);
      const tg=etRecvTarget(pid,stock.fc,{stock}); if(tg!=null&&await write("products",pid,{received:tg,etRec:[...(pp.etRec||[]).map(String),...L.map(m=>String(m.id))]})){ stock.autoRec=q; dlog("INFO",`Wareneingang an etron angeglichen Produkt ${pid}: ${tg} (Zubuchung ${q}, schon zugeteilt ${fixed})`); } } }
  S.etChk[pid]={at:Date.now(),etQ:etQOf(all),pos,posErr,rows,miss,auto,autoEt,hid,stock,prod,pname:String(pinfo?.name||AL.pname||""),pcode:String(pinfo?.default_code||""),other:AL.other||0,checked:withEt.length,noEt:os.length-withEt.length};
  dlog("INFO",`etron-Auftragsprüfung Produkt ${pid}: ${withEt.length} geprüft, ${rows.length} mit Auftrag, ${auto} als abgeholt markiert, ${hid} ausgelieferte ausgeblendet, ${os.length-withEt.length} ohne etron-Nr.`); }
// ---------- Gemeinsamer etron-Artikel (Tommy, 03.12.): z. B. Kampfdecks Tag und Nacht unter 47300, weil der Lieferant sie gemischt liefert.
// Beide Produkte werden zusammen geprüft: die etron-Menge eines Kunden wird auf seine Vorbestellungen verteilt (nicht doppelt gezählt).
// Ist nicht klar, welches Deck gemeint ist, kommt der Kunde in die Liste „Welches Deck?“. Der Bestand gilt für alle zusammen, Wareneingang je Deck von Hand.
function shGroup(p){ const a=artIdOf(p?.etronArtId); if(!a) return null; const g=Object.values(S.products).filter(x=>x&&!x.deleted&&artIdOf(x.etronArtId)===a).sort((x,y)=>String(x.name).localeCompare(String(y.name))); return g.length>1?g:null; }
// Welches Deck nennt die Auftragszeile? Wörter, die nur im Namen dieses Produkts vorkommen (z. B. „Nacht“)
function shDeckOf(G, name){ const n=" "+norm(name)+" "; if(!n.trim()) return null; const W=G.map(p=>new Set(norm(p.name).split(" ").filter(w=>w.length>2)));
  const hit=G.filter((p,i)=>{ const own=[...W[i]].filter(w=>W.every((s,j)=>j===i||!s.has(w))); return own.length&&own.some(w=>n.includes(" "+w+" ")); }); return hit.length===1?hit[0].id:null; }
async function etChkGroup(pid, G, prod, pinfo){
  const gid=new Set(G.map(x=>x.id)); const gOrd=cid=>Object.values(S.orders).filter(o=>gid.has(o.productId)&&o.status!=="Storniert"&&(o.qty||0)>0&&(!cid||o.customerId===cid)).sort(sortOrders);
  const AL=await etronCall("order_lines_product",{product_id:prod}), all=AL.items||[];
  const pOf=cid=>parseInt(S.customers[cid]?.etronId,10)||0;
  let known=new Map(); for(const o of gOrd()) { const pt=pOf(o.customerId); if(pt) known.set(pt,o.customerId); }
  // Kunden ohne etron-Nr. (Excel-Import) über den Namen zuordnen
  const wk=x=>norm(x).split(/\s+/).filter(Boolean).sort().join(" ");
  for(const pt of [...new Set(all.map(l=>l.partner).filter(x=>x&&!known.has(x)))]){ if(Object.values(S.customers).some(c=>pOf(c.id)===pt)) continue; const pn=all.find(l=>l.partner===pt)?.pname||"";
    const c=Object.values(S.customers).find(c=>!pOf(c.id)&&gOrd(c.id).length&&wk(c.name)&&wk(c.name)===wk(pn)); if(c){ await write("customers",c.id,{etronId:String(pt)}); known.set(pt,c.id); } }
  const byP=new Map(); for(const l of all){ if(!byP.has(l.partner)) byP.set(l.partner,[]); byP.get(l.partner).push(l); }
  const eoOf=L=>[...new Set(L.map(l=>l.order))].join(", "), linkedQ=o=>(o.etron||o.status==="Auftrag angelegt")?(o.alloc||o.qty||0):0;
  let auto=0, autoEt=0; const pick=[];
  for(const [pt,cid] of known){ const L=byP.get(pt)||[]; if(!L.length) continue; const Q=L.reduce((t,l)=>t+(l.qty||0),0), D=L.reduce((t,l)=>t+(l.dlv||0),0), eo=eoOf(L);
    let os=gOrd(cid); const cover=os.reduce((t,o)=>t+linkedQ(o),0); let rest=Q-cover;
    let U=os.filter(o=>!linkedQ(o)&&o.status!=="Abgeholt");
    // Früher je Produkt geprüft: derselbe etron-Auftrag hängt an mehreren Decks → wählen, zu welchem er gehört
    const LK=os.filter(o=>linkedQ(o)); if(rest<0&&LK.length>1){ pick.push({cid,partner:pt,rest:Q,eo,oids:LK.map(o=>o.id),lines:L,over:true}); continue; }
    if(rest>0&&U.length){ // Zeilen mit Decknamen zuerst passend zuordnen
      const named=new Map(); for(const l of L){ const d=shDeckOf(G,l.name); if(d) named.set(d,(named.get(d)||0)+(l.qty||0)); }
      const link=async(o,q)=>{ await write("orders",o.id,{status:o.status==="Warteliste"?"Warteliste":"Auftrag angelegt",etron:true,etronOrder:eo,alloc:Math.min(o.qty,q)}); autoEt++; rest-=Math.min(o.qty,q); U=U.filter(x=>x!==o); };
      for(const o of [...U]){ const nq=named.get(o.productId)||0; if(nq>0&&rest>0){ const q=Math.min(nq,rest); await link(o,q); named.set(o.productId,nq-Math.min(o.qty,q)); } }
      if(rest>0&&U.length){ const want=U.reduce((t,o)=>t+o.qty,0); if(U.length===1||want<=rest){ for(const o of [...U]) await link(o,rest); } else pick.push({cid,partner:pt,rest,eo,oids:U.map(o=>o.id),lines:L}); } }
    // ausgeliefert: verknüpfte Vorbestellungen der Reihe nach auf „Abgeholt“
    os=gOrd(cid); let dl=D-os.filter(o=>o.status==="Abgeholt"&&o.etron).reduce((t,o)=>t+(o.alloc||o.qty||0),0);
    for(const o of os.filter(o=>o.status!=="Abgeholt"&&linkedQ(o))){ const q=o.alloc||o.qty; if(dl>=q){ await write("orders",o.id,{status:"Abgeholt",etron:true,alloc:q,etronOrder:o.etronOrder||eo}); dl-=q; auto++; } } }
  // etron-Aufträge von Kunden ohne Vorbestellung für eines der Produkte
  let hid=0; const miss=[]; for(const [pt,L] of byP){ if(!pt||known.has(pt)) continue; const dl=L.reduce((t,l)=>t+(l.dlv||0),0), q=L.reduce((t,l)=>t+(l.qty||0),0); if(dl>0&&dl>=q){ hid++; continue; }
    const c=Object.values(S.customers).find(c=>pOf(c.id)===pt); miss.push({partner:pt,pname:L[0].pname,lines:L,cid:c?.id||null,byName:false}); }
  let stock={}; try{ stock=await etronCall("product_stock",{id:prod}); }catch(e){ dlog("WARN","Lagerbestand nicht lesbar: "+(e.message||e)); }
  try{ stock.rec=(await etronCall("product_receipts",{id:prod})).items||[]; }catch(e){ stock.recErr=String(e.message||e).slice(0,160); }
  const r={at:Date.now(),etQ:etQOf(all),rows:[],miss,auto,autoEt,hid,stock,prod,pick,shared:G.map(x=>x.id),pname:String(pinfo?.name||AL.pname||""),pcode:String(pinfo?.default_code||""),other:AL.other||0,checked:known.size,noEt:gOrd().filter(o=>!pOf(o.customerId)&&o.status!=="Abgeholt").length};
  for(const x of G) S.etChk[x.id]=r;
  dlog("INFO",`etron-Prüfung gemeinsamer Artikel ${prod} (${G.length} Produkte): ${auto} abgeholt, ${autoEt} Auftrag, ${pick.length} unklar, ${miss.length} ohne Vorbestellung`); }
function shHtml(pid,r){ if(!r.shared) return ""; const G=r.shared.map(id=>S.products[id]).filter(Boolean); const st=r.stock||{};
  const tg=st.fc==null?null:G.reduce((t,p)=>t+ordersOf(p.id).filter(o=>o.status!=="Storniert"&&etDone(o)).reduce((a,o)=>a+(o.alloc||0),0),0)+Math.max(0,st.fc); const cur=G.reduce((t,p)=>t+(num(p.received)||0),0);
  const lq=o=>o&&o.status!=="Storniert"&&(o.etron||o.status==="Auftrag angelegt");
  const pk=(r.pick||[]).filter(x=>x.over?x.oids.filter(id=>lq(S.orders[id])).length>1:x.oids.some(id=>S.orders[id]&&!lq(S.orders[id])));
  return `<div class="note" style="margin-top:8px"><b>Gemeinsamer etron-Artikel:</b> ${G.map(p=>`<a href="#produkt-${p.id}">${esc(p.name)}</a>`).join(" und ")} laufen in etron unter einem Artikel. Beide werden zusammen geprüft, nichts wird doppelt gezählt. Der etron-Bestand gilt für alle zusammen, den Wareneingang je Produkt bitte selbst eintragen.
    ${tg!=null?`<br><span class="${cur===tg?"ok":"bad"}">Wareneingang zusammen in der App: ${cur}, laut etron ${tg}</span> <span class="muted">(${G.map(p=>`${esc(p.name)} ${p.received??"leer"}`).join(" + ")})</span>`:""}</div>
  ${pk.length?`<div class="note bad" style="margin-top:8px"><b>Welches Deck? ${pk.length} Kunden</b> haben in etron weniger Stück, als sie insgesamt vorbestellt haben, oder ihr etron-Auftrag hängt an mehreren Decks. Bitte das Deck wählen, das zum etron-Auftrag gehört (bei „hängt an mehreren“ wird das andere wieder auf „Offen“ gesetzt):
    <div class="tablebox" style="margin-top:6px"><table><thead><tr><th>Kunde</th><th>In etron</th><th>Gehört zu</th></tr></thead><tbody>${pk.map(x=>`<tr><td><a href="#kunde-${x.cid}">${esc(S.customers[x.cid]?.name||"?")}</a></td><td>${esc(x.eo)}: ${x.over?`${x.rest} Stk., <span class="bad">hängt an mehreren Decks</span>`:`${x.rest} Stk. offen`}${x.lines.some(l=>l.dlv)?", schon ausgeliefert":""}</td>
      <td>${x.oids.map(id=>S.orders[id]).filter(Boolean).map(o=>`<button class="sm" data-shpick="${o.id}" data-shrest="${x.rest}" data-sheo="${esc(x.eo)}" data-shover="${x.over?x.oids.join(","):""}">${esc(S.products[o.productId]?.name||"?")} (${o.qty})</button>`).join(" ")}</td></tr>`).join("")}</tbody></table></div></div>`:""}`; }
function bindSh(pid){ app.querySelectorAll("[data-shpick]").forEach(b=>b.onclick=async()=>{ if(needStaff()) return; b.disabled=true; const o=S.orders[b.dataset.shpick]; if(!o) return; const q=Math.min(o.qty,+b.dataset.shrest||o.qty);
  if(b.dataset.shover){ const others=b.dataset.shover.split(",").filter(id=>id!==o.id&&S.orders[id]);
    await pool(others,id=>{ const x=S.orders[id]; return S.db.collection("orders").doc(id).update({status:"Offen",etron:false,etronOrder:"",alloc:null,comment:[x.comment,`etron-Auftrag ${b.dataset.sheo} gehört zu ${S.products[o.productId]?.name||"anderem Deck"} (${fmtDate(today())})`].filter(Boolean).join(" · ")}); }); }
  else await write("orders",o.id,{status:o.status==="Warteliste"?"Warteliste":"Auftrag angelegt",etron:true,etronOrder:b.dataset.sheo,alloc:q}); dlog("INFO",`Gemeinsamer Artikel: etron-Auftrag ${b.dataset.sheo} zugeordnet zu ${o.productId}`); toast(`Zugeordnet: ${S.products[o.productId]?.name||""}`);
  const r=S.etChk[pid]; if(r){ r.pick=(r.pick||[]).filter(x=>!x.oids.includes(o.id)); } render(); }); }
function etChkHtml(pid){ const r=S.etChk[pid]; if(!r) return ""; const rows=r.rows.filter(x=>S.orders[x.oid]&&!LOCKED.has(S.orders[x.oid].status));
  const lt=l=>`${esc(l.order)}: ${l.qty} Stk. (${esc(ET_STATE[l.state]||l.state)}${l.dlv?`, geliefert ${l.dlv}`:", noch nicht geliefert"}${l.inv?`, verrechnet ${l.inv}`:""}${l.date?", "+fmtDate(l.date):""})`;
  const ow=ordersOf(pid).filter(o=>["Offen","Zugeteilt"].includes(o.status)&&!isEt(o)&&(o.qty||0)>0), owQ=ow.reduce((t,o)=>t+o.qty,0);
  return `${r.auto||r.hid||r.autoEt?`<p class="ok" style="margin:8px 0 0">✓ ${r.auto} laut etron ausgeliefert → „Abgeholt“, ${r.autoEt||0} mit offenem etron-Auftrag → „Auftrag angelegt“.${r.hid?` ${r.hid} ausgelieferte etron-Aufträge ohne offene Vorbestellung ausgeblendet.`:""}</p>`:""}${r.stock?.autoRec?`<p class="ok" style="margin:6px 0 0">✓ Ware eingelangt: ${r.stock.autoRec} Stk. aus etron als Wareneingang übernommen.</p>`:""}<p style="margin:6px 0 0"><b>Warten noch auf Zuteilung: ${ow.length} Kunden, ${owQ} Stk.</b> <span class="muted">(Status Offen/Zugeteilt ohne etron-Auftrag; gesperrte/storniert, abgeholt und mit Auftrag sind nicht dabei)</span></p>${r.stock&&r.stock.onHand!=null?`<p style="margin:8px 0 0"><b>etron: Lagerbestand ${r.stock.onHand} · prognostiziert ${r.stock.fc}</b> <span class="muted">(Zugang erwartet ${r.stock.inc??0}, reserviert/ausgehend ${r.stock.out??0})</span></p>`:""}${r.shared?shHtml(pid,r):etRecHtml(pid,r)}${etCmpHtml(pid,r)}<p class="muted" style="margin:8px 0 0">Geprüfter etron-Artikel: <b>${esc(r.pname||"?")}</b> (ID ${esc(String(r.prod))}${r.pcode?", Art.-Nr. "+esc(r.pcode):""})${artLink(r.prod)}. Falsch? Oben „Artikel in etron suchen“ und den richtigen übernehmen.${r.other?` <span class="bad">etron hat ${r.other} Zeilen anderer Artikel mitgeschickt, die wurden ignoriert.</span>`:""}</p><div class="note${rows.length?" bad":" ok"}" style="margin-top:8px">${rows.length?`<b>${rows.length} Vorbestellungen haben in etron schon einen Auftrag oder ein Angebot.</b> Als „Auftrag angelegt“ markieren, dann bleiben sie bei der Zuteilung unverändert und werden nicht nochmal angelegt.`:r.rows.length?`✓ Alle ${r.rows.length} Treffer sind als „Auftrag angelegt“ markiert.`:`✓ Keine der ${r.checked} Vorbestellungen mit etron-Nr. hat schon einen etron-Auftrag für diesen Artikel.`}${r.noEt?` <span class="muted">${r.noEt} Vorbestellungen ohne etron-Nr. konnten nicht geprüft werden.</span>`:""}
  ${rows.length?`<div class="tablebox" style="margin-top:6px"><table><thead><tr><th>Kunde</th><th class="n">Vorbestellt</th><th>In etron</th><th></th></tr></thead><tbody>${rows.map(x=>{ const o=S.orders[x.oid], c=S.customers[o.customerId]||{};
    return `<tr><td><a href="#kunde-${o.customerId}">${esc(c.name||"?")}</a> <span class="muted">Nr. ${esc(String(c.etronId||""))}</span></td><td class="n">${o.qty}</td><td>${x.lines.map(lt).join("<br>")}</td><td><button class="sm" data-etmk="${x.oid}">Als Auftrag angelegt markieren</button></td></tr>`; }).join("")}</tbody></table></div>
  <div class="row" style="margin-top:6px"><button class="sm" id="etmk-all">Alle ${rows.length} markieren</button></div>`:""}</div>
  ${(r.miss||[]).length?`<div class="note bad" style="margin-top:8px"><b>${r.miss.length} Kunden haben in etron einen Auftrag für diesen Artikel, aber keine Vorbestellung in der App.</b> „Aufnehmen“ legt die Vorbestellung mit Status „Auftrag angelegt“ und dem Datum des etron-Auftrags an.
  <div class="tablebox" style="margin-top:6px"><table><thead><tr><th>Kunde in etron</th><th>In etron</th><th></th></tr></thead><tbody>${r.miss.map((m,i)=>`<tr><td>${m.cid?`<a href="#kunde-${m.cid}">${esc(S.customers[m.cid]?.name||m.pname)}</a>`:esc(m.pname||"?")} <span class="muted">Nr. ${m.partner}${m.cid?"":" · noch nicht in der App"}</span></td>
    <td>${m.lines.map(lt).join("<br>")}</td>
    <td><button class="sm" data-etadd="${i}">${m.cid?(m.byName?"Zuordnen":"Aufnehmen"):"Kunde anlegen und aufnehmen"}</button>${m.byName?`<br><span class="muted">gleicher Name, wird mit etron-Nr. ${m.partner} verknüpft</span>`:""}</td></tr>`).join("")}</tbody></table></div></div>`:""}`; }
// Zubuchungen aus etron: neue (noch nicht übernommene) zum „Wareneingang (verfügbar)“ dazuzählen; übernommene merkt sich das Produkt (etRec), nichts doppelt
// vb-v265: Wareneingang an etron angleichen statt Mengen zu addieren (Tommy, 02.12.: manuell eingetragen + Zubuchung = doppelt).
// Soll = Zuteilungen, die etron schon abgezogen hat (abgeholt / mit etron-Auftrag) + etron-Prognose → „Frei“ = Prognose − Zuteilungen ohne etron-Auftrag
const etDone = o => o.status==="Abgeholt" || isEt(o);
// vb-v281 (Tommy, 03.12.: Nacht 25 + 13 = 38 eingegangen, App wollte 50): Soll = Summe der Zugänge in etron. Nur ohne Zugänge die alte Rechnung (vergeben + Prognose).
const etRecSum = r => { const L=r?.stock?.rec||[]; return L.length ? L.reduce((t,m)=>t+(+m.qty||0),0) : null; };
// vb-v286 (Tommy, 03.12.: etron 1 verfügbar, App 5 frei): Ware, die in etron an Kunden ohne Vorbestellung geht (Laden, Onlineshop), steht der App nicht zur Verfügung
const etRecvTarget = (pid, fc, r) => { r=r||S.etChk[pid]; const rs=etRecSum(r); if(rs!=null) return rs-(r?.etQ?etOutside(pid,r).q:0); return fc==null ? null : ordersOf(pid).filter(o=>o.status!=="Storniert"&&etDone(o)).reduce((t,o)=>t+(o.alloc||0),0) + Math.max(0,fc); };
// etron-Auftragsmenge je Kunde (Partner) für diesen Artikel
function etQOf(lines){ const m={}; for(const l of lines||[]){ if(!l.partner) continue; const x=m[l.partner]||(m[l.partner]={q:0,d:0,orders:[]}); x.q+=l.qty||0; x.d+=l.dlv||0; if(l.state==="sale"||l.state==="done") x.qc=(x.qc||0)+(l.qty||0); if(!x.orders.includes(l.order)) x.orders.push(l.order); } return m; }
// Kassenzeilen, die schon einer Vorbestellung zugeordnet sind (o.posLines)
const posUsed = () => { const s=new Set(); for(const o of Object.values(S.orders)) for(const id of (o?.posLines||[])) s.add(String(id)); return s; };
async function posAssign(o, lines){ const q=lines.reduce((t,l)=>t+l.qty,0); if(!(q>0)) return false; const refs=[...new Set(lines.map(l=>l.order))].join(", ");
  return write("orders",o.id,{status:"Abgeholt",alloc:q,qty:Math.max(o.qty||0,q),posLines:[...(o.posLines||[]),...lines.map(l=>String(l.id))],comment:[o.comment,`an der Kassa bezahlt (${refs}, ${fmtDate(String(lines[0].date).slice(0,10))})`].filter(Boolean).join(" · ")}); }
async function posAuto(pid, pos){ const used=posUsed(); let n=0; const byP=new Map(); for(const l of pos||[]){ if(!l.partner||l.qty<=0||used.has(String(l.id))) continue; if(!byP.has(l.partner)) byP.set(l.partner,[]); byP.get(l.partner).push(l); }
  for(const [pt,L] of byP){ const os=ordersOf(pid).filter(o=>parseInt(S.customers[o.customerId]?.etronId,10)===pt&&!["Storniert","Abgeholt"].includes(o.status)&&!isEt(o)).sort(sortOrders); if(!os.length) continue;
    if(await posAssign(os[0],L)){ n++; dlog("INFO",`Kassenverkauf ${L.map(l=>l.order).join(", ")} → Vorbestellung ${os[0].id} abgeholt`); } } return n; }
const posOpen = (pid, r) => { const used=posUsed(); return (r?.pos||[]).filter(l=>l.qty>0&&!used.has(String(l.id))); };
// Partner mit etron-Auftrag für den Artikel, die in der App keine Vorbestellung dafür haben (nur bestätigte Aufträge zählen, Angebote reservieren nichts)
function etPtsWithOrders(ids){ const s=new Set(); for(const o of Object.values(S.orders)){ if(!o||o.status==="Storniert") continue; if(!(ids.includes(o.productId)||(!o.productId&&(o.choices||[]).some(c=>ids.includes(c))))) continue; const pt=parseInt(S.customers[o.customerId]?.etronId,10); if(pt) s.add(pt); } return s; }
function etOutside(pid, r){ const ids=r?.shared||[pid]; const has=etPtsWithOrders(ids); let q=0, n=0; for(const [pt,x] of Object.entries(r?.etQ||{})){ if(has.has(+pt)) continue; const v=x.qc||0; if(v>0){ q+=v; n++; } }
  const P=r?.shared?[]:posOpen(pid,r); const pq=P.reduce((t,l)=>t+l.qty,0)-(r?.pos||[]).filter(l=>l.qty<0).reduce((t,l)=>t-l.qty,0); return {q:q+Math.max(0,pq),n,pos:Math.max(0,pq),posN:P.length}; }
// Kunden mit Vorbestellung, die in etron MEHR haben, als die App bei ihnen zählt
function etUnder(pid, r){ const ids=r?.shared||[pid]; if(!r?.etQ||r.shared) return []; const by=new Map();
  for(const o of Object.values(S.orders)){ if(!o||o.status==="Storniert"||!ids.includes(o.productId)) continue; const pt=parseInt(S.customers[o.customerId]?.etronId,10); if(!pt) continue; if(!by.has(pt)) by.set(pt,[]); by.get(pt).push(o); }
  const out=[]; for(const [pt,os] of by){ const eq=r.etQ[pt]?.qc||0; const aq=os.filter(o=>o.status!=="Warteliste").reduce((t,o)=>t+(o.alloc||0),0); if(eq>aq) out.push({pt,os,eq,aq}); } return out; }
// Abgleich (vb-v281): was die App als vergeben zählt (abgeholt / mit etron-Auftrag) gegen die etron-Aufträge des Kunden für diesen Artikel
function etCmp(pid, r){ if(!r?.etQ) return null; const ids=r.shared||[pid]; const os=Object.values(S.orders).filter(o=>ids.includes(o.productId)&&o.status!=="Storniert"&&etDone(o)&&(o.alloc||0)>0);
  const by=new Map(); for(const o of os){ const pt=parseInt(S.customers[o.customerId]?.etronId,10)||0; const k=pt?"p"+pt:"c"+o.customerId; if(!by.has(k)) by.set(k,{pt,list:[]}); by.get(k).list.push(o); }
  const over=[], noNr=[]; let app=0, et=0; for(const [,g] of by){ const aq=g.list.reduce((t,o)=>t+o.alloc,0); app+=aq; if(!g.pt){ noNr.push(g); continue; } const eq=r.etQ[g.pt]?.q||0; et+=Math.min(eq,aq); if(aq>eq) over.push({...g,aq,eq}); }
  return {app, et, over, noNr, extra:over.reduce((t,g)=>t+g.aq-g.eq,0)+noNr.reduce((t,g)=>t+g.list.reduce((a,o)=>a+o.alloc,0),0)}; }
function etCmpHtml(pid, r){ return etCmpHtml1(pid,r)+etUnderHtml(pid,r); }
// Obergrenze für „frei“: etron-Prognose minus Zuteilungen der App, die noch keinen etron-Auftrag haben
function etFreeMax(pid, r){ const fc=r?.stock?.fc; if(fc==null||r?.shared) return null; return fc-ordersOf(pid).filter(o=>o.status!=="Storniert"&&o.status!=="Warteliste"&&!etDone(o)).reduce((t,o)=>t+(o.alloc||0),0); }
function posHtml(pid, r){ if(r?.shared) return ""; if(r?.posErr) return `<p class="muted">Kassenverkäufe nicht lesbar: ${esc(r.posErr)}</p>`; const P=posOpen(pid,r); if(!P.length) return "";
  const cand=ordersOf(pid).filter(o=>!["Storniert","Abgeholt"].includes(o.status)).sort((a,b)=>(S.customers[a.customerId]?.name||"").localeCompare(S.customers[b.customerId]?.name||"","de"));
  return `<div class="note" style="margin-top:8px"><b>${P.reduce((t,l)=>t+l.qty,0)} Stk. an der Kassa verkauft, ohne Vorbestellung zugeordnet.</b> Belege mit Kunde, der vorbestellt hat, ordnet die App selbst zu. War einer davon ein Vorbesteller, hier wählen und „Zuordnen“ (Vorbestellung wird „Abgeholt“).
    <div class="tablebox" style="margin-top:6px"><table><thead><tr><th>Datum</th><th>Beleg</th><th class="n">Stk.</th><th>Kunde am Beleg</th><th>Vorbestellung</th></tr></thead><tbody>${P.map(l=>`<tr><td>${esc(fmtDate(l.date.slice(0,10)))} ${esc(l.date.slice(11,16))}</td><td>${esc(l.order)}</td><td class="n">${l.qty}</td><td>${l.pname?esc(l.pname):'<span class="muted">kein Kunde</span>'}</td>
      <td><select data-posel="${l.id}"><option value="">– wählen –</option>${cand.map(o=>`<option value="${o.id}">${esc(S.customers[o.customerId]?.name||"?")} (${o.qty}, ${esc(o.status)})</option>`).join("")}</select> <button class="sm" data-posgo="${l.id}">Zuordnen</button></td></tr>`).join("")}</tbody></table></div></div>`; }
function etUnderHtml(pid, r){ return posHtml(pid,r)+etUnderHtml1(pid,r); }
function etUnderHtml1(pid, r){ if(!r?.etQ||r.shared) return ""; const out=etOutside(pid,r), U=etUnder(pid,r), st=stats(S.products[pid]||{}), y=etFreeMax(pid,r), cap=y!=null&&st.free!=null&&st.free>y; if(!out.q&&!U.length&&!cap) return "";
  return `<div class="note" style="margin-top:8px">${cap?`<div class="bad" style="margin-bottom:6px"><b>Die App zeigt ${st.free} frei, laut etron sind es höchstens ${Math.max(0,y)}</b> (Prognose ${r.stock.fc} minus ${r.stock.fc-y} Stk., die in der App zugeteilt sind, aber noch keinen etron-Auftrag haben). Ursachen stehen hier darunter, oft auch Kunden ohne etron-Nr. in der Liste „keine Vorbestellung“ oben: dort „Zuordnen“.</div>`:""}${out.q?`<b>${out.q} Stk. gingen in etron an Kunden ohne Vorbestellung</b> (${out.n?`${out.q-out.pos} über Aufträge`:""}${out.n&&out.pos?", ":""}${out.pos?`${out.pos} an der Kassa`:""}). Die stehen der App nicht zur Verfügung und sind beim Wareneingang schon abgezogen.`:""}
    ${U.length?`<div${out.q?' style="margin-top:6px"':""}><b class="bad">${U.length} Kunden haben in etron mehr, als die App bei ihnen zählt (${U.reduce((t,x)=>t+x.eq-x.aq,0)} Stk.).</b> Dadurch zeigt die App zu viel frei. „Übernehmen“ setzt die Vorbestellung auf die etron-Menge (Status „Auftrag angelegt“).
    <div class="tablebox" style="margin-top:6px"><table><thead><tr><th>Kunde</th><th class="n">in etron</th><th class="n">in der App</th><th></th></tr></thead><tbody>${U.map(x=>{ const o=x.os.find(o=>o.status!=="Abgeholt")||x.os[0], c=S.customers[o.customerId]||{};
      return `<tr><td><a href="#kunde-${o.customerId}">${esc(c.name||"?")}</a> <span class="muted">Nr. ${x.pt}</span></td><td class="n">${x.eq}</td><td class="n">${x.aq}</td><td>${x.os.length===1||x.os.filter(o=>o.status!=="Abgeholt").length===1?`<button class="sm" data-etund="${o.id}" data-eq="${x.eq-x.aq+(o.status!=="Warteliste"?(o.alloc||0):0)}" data-eo="${esc((r.etQ[x.pt]?.orders||[]).join(", "))}">Übernehmen</button>`:'<span class="muted">mehrere Bestellungen: auf der Kundenseite anpassen</span>'}</td></tr>`; }).join("")}</tbody></table></div></div>`:""}</div>`; }
function etCmpHtml1(pid, r){ const c=etCmp(pid,r); if(!c) return ""; if(!c.over.length&&!c.noNr.length) return `<p class="ok" style="margin:6px 0 0">✓ Alles, was die App als abgeholt oder mit etron-Auftrag zählt (${c.app} Stk.), hat in etron einen passenden Auftrag.</p>`;
  const row=g=>{ const c0=S.customers[g.list[0].customerId]||{}; return `<tr><td><a href="#kunde-${g.list[0].customerId}">${esc(c0.name||"?")}</a>${g.pt?` <span class="muted">Nr. ${g.pt}</span>`:` <span class="muted">keine etron-Nr.</span>`}</td><td class="n">${g.pt?g.eq:"?"}</td>
    <td>${g.list.map(o=>`<div class="row" style="gap:6px">${esc(S.products[o.productId]?.name||"")}: ${o.alloc} Stk. ${esc(o.status)}${o.etronOrder?` (${esc(o.etronOrder)})`:""}${/Excel/.test(o.comment||"")?' <span class="muted">Excel</span>':""} <button class="sm" data-etrst="${o.id}" title="Zuteilung löschen, Status Offen, etron-Haken weg">zurücksetzen</button></div>`).join("")}</td></tr>`; };
  return `<div class="note bad" style="margin-top:8px"><b>Die App zählt ${c.extra} Stk. als vergeben, die in etron keinen passenden Auftrag haben.</b> Das sind z. B. alte Excel-Zuteilungen, Dubletten oder doppelt verknüpfte Aufträge. Deshalb ist „vergeben“ zu hoch. Bitte prüfen: Was der Kunde wirklich bekommen hat, bleibt. Alles andere mit „zurücksetzen“ wieder auf Offen setzen.
    <div class="tablebox" style="margin-top:6px"><table><thead><tr><th>Kunde</th><th class="n">in etron</th><th>In der App als vergeben</th></tr></thead><tbody>${c.over.map(row).join("")}${c.noNr.map(row).join("")}</tbody></table></div></div>`; }
function bindEtCmp(){ app.querySelectorAll("[data-posgo]").forEach(b=>b.onclick=async()=>{ if(needStaff()) return; const id=b.dataset.posgo, sel=app.querySelector(`[data-posel="${id}"]`), o=S.orders[sel?.value]; if(!o) return toast("Bitte zuerst die Vorbestellung wählen.");
    const pid=o.productId, l=(S.etChk[pid]?.pos||[]).find(x=>String(x.id)===id); if(!l) return; b.disabled=true; await posAssign(o,[l]); dlog("INFO",`Kassenverkauf ${l.order} von Hand Vorbestellung ${o.id} zugeordnet`); toast("Zugeordnet: Abgeholt"); render(); });
  app.querySelectorAll("[data-etund]").forEach(b=>b.onclick=async()=>{ if(needStaff()) return; const o=S.orders[b.dataset.etund]; if(!o) return; const q=+b.dataset.eq; if(!(q>0)) return; b.disabled=true;
    const pt={alloc:q,qty:Math.max(o.qty||0,q),etron:true,etronOrder:o.etronOrder||b.dataset.eo,...(o.status==="Abgeholt"?{}:{status:"Auftrag angelegt"})}; await write("orders",o.id,pt); dlog("INFO",`Abgleich: Bestellung ${o.id} auf etron-Menge ${q} gesetzt`); toast(`Auf ${q} Stk. gesetzt`); render(); });
  app.querySelectorAll("[data-etrst]").forEach(b=>b.onclick=async()=>{ if(needStaff()) return; const o=S.orders[b.dataset.etrst]; if(!o) return;
  if(b.dataset.sure!=="1"){ b.dataset.sure="1"; b.textContent="Ja, zurücksetzen"; b.classList.add("danger"); return; } b.disabled=true;
  await write("orders",o.id,{status:"Offen",alloc:null,etron:false,etronOrder:"",comment:[o.comment,`zurückgesetzt am ${fmtDate(today())} (war ${o.status}, ${o.alloc} Stk., kein passender etron-Auftrag)`].filter(Boolean).join(" · ")});
  dlog("INFO",`Abgleich: Bestellung ${o.id} zurückgesetzt (war ${o.status}, ${o.alloc})`); toast("Zurückgesetzt: Status Offen"); render(); }); }
// nur Zubuchungen der letzten 7 Tage gelten als „neu eingelangt“ (ältere Ware steckt meist schon in der alten Zuteilung)
const etRecNew = m => { const d=new Date(String(m.date||"").replace(" ","T")+"Z"); return !isNaN(d)&&Date.now()-d.getTime()<7*864e5; };
function etRecHtml(pid,r){ const st=r.stock||{}; if(st.recErr) return `<p class="muted">Zubuchungen nicht lesbar: ${esc(st.recErr)}</p>`; const L=st.rec||[]; if(!L.length) return `<p class="muted">Keine Zubuchungen in etron gefunden.</p>`;
  const p=S.products[pid]||{}, done=new Set((p.etRec||[]).map(String)), nw=L.filter(m=>!done.has(String(m.id))), sum=nw.reduce((t,m)=>t+m.qty,0);
  return `<details ${nw.length?"open":""} style="margin-top:6px"><summary><b>Zubuchungen in etron</b>: ${nw.length?`<span class="bad">${nw.length} neu (${sum} Stk.)</span>`:"alle übernommen"} · Wareneingang in der App: ${p.received??"leer"}</summary>
    <div class="tablebox"><table><thead><tr><th>Datum</th><th class="n">Menge</th><th>Beleg</th><th>Von</th><th></th></tr></thead><tbody>${L.map(m=>`<tr><td>${esc(fmtDate(m.date.slice(0,10)))} ${esc(m.date.slice(11,16))}</td><td class="n">${m.qty}</td><td>${esc(m.ref)}</td><td class="muted">${esc(m.from)}</td><td>${done.has(String(m.id))?'<span class="ok">übernommen</span>':(etRecNew(m)?'<span class="bad">neu</span>':'<span class="muted">älter</span>')}</td></tr>`).join("")}</tbody></table></div>
    </details>${(()=>{ const tg=etRecvTarget(pid,st.fc,r), cur=num(p.received); if(tg==null) return ""; const ok=cur===tg;
      return `<p style="margin:6px 0 0" class="${ok?"ok":"bad"}">${ok?"✓ Wareneingang passt zu etron":`Wareneingang in der App: ${cur??"leer"}, laut etron sollte er ${tg} sein`} <span class="muted">${etRecSum(r)!=null?`(= ${etRecSum(r)} Zugänge in etron${r.etQ&&etOutside(pid,r).q?` − ${etOutside(pid,r).q} an Kunden ohne Vorbestellung`:""})`:`(= ${tg-Math.max(0,st.fc)} schon abgeholt bzw. mit etron-Auftrag + ${Math.max(0,st.fc)} prognostiziert in etron)`}</span>${ok?"":` <button class="sm pri" id="etrec-fix" data-tg="${tg}">Wareneingang auf ${tg} setzen</button>`}</p>`; })()}`; }
function bindEtRec(pid){ const sel=()=>[...app.querySelectorAll("[data-etrec]")].filter(x=>x.checked).map(x=>x.dataset.etrec), r=S.etChk[pid];
  const fx=$("#etrec-fix"); if(fx) fx.onclick=async()=>{ if(needStaff()) return; const tg=+fx.dataset.tg, p=S.products[pid]; const ids=(r?.stock?.rec||[]).map(m=>String(m.id));
    if(await write("products",pid,{received:tg,etRec:[...new Set([...(p.etRec||[]).map(String),...ids])]})){ dlog("INFO",`Wareneingang an etron angeglichen Produkt ${pid}: ${p.received} → ${tg}`); toast(`Wareneingang jetzt ${tg}`); render(); } };
  const go=async add=>{ if(needStaff()) return; const ids=sel(); if(!ids.length) return toast("Nichts angehakt."); const p=S.products[pid], L=(r?.stock?.rec||[]).filter(m=>ids.includes(String(m.id))), q=L.reduce((t,m)=>t+m.qty,0);
    const pt={etRec:[...new Set([...(p.etRec||[]).map(String),...ids])]}; if(add){ const fixed=ordersOf(pid).filter(o=>LOCKED.has(o.status)).reduce((t,o)=>t+(o.alloc||0),0); const base=num(p.received)??fixed; pt.received=base+q; }
    if(await write("products",pid,pt)){ dlog("INFO",`Zubuchungen übernommen Produkt ${pid}: ${ids.length} Belege, ${q} Stk., ${add?"dazugezählt":"nur gemerkt"}`); toast(add?`Wareneingang jetzt ${pt.received} (+${q})`:"Gemerkt"); render(); } };
  const g=$("#etrec-go"); if(g) g.onclick=()=>go(true); const k=$("#etrec-skip"); if(k) k.onclick=()=>go(false); }
// vb-v268: Doppelte Vorbestellungen eines Produkts finden (gleicher Kunde mehrfach oder ähnlicher Kunde, z. B. Excel + aus etron aufgenommen) und zusammenführen
const ST_RANK = {Abgeholt:6,"Auftrag angelegt":5,Zugeteilt:4,Offen:3,Warteliste:2};
// vb-v276: Ergebnis pro Datenstand merken und nur Kunden dieses Produkts vergleichen (vorher sehr langsam bei vielen Vorbestellungen)
function prodDupes(pid){ const ck=pid+"|"+S.doc?.ver+"|"+(S.doc?.chg||0); if(S.pdC?.k===ck) return S.pdC.v; const v=prodDupes1(pid); S.pdC={k:ck,v}; return v; }
function prodDupes1(pid){ const os=ordersOf(pid).filter(o=>o.status!=="Storniert"&&o.productId===pid&&!/kein Duplikat|Teillieferung/.test(o.comment||"")), out=[], seen=new Set(), pair=new Map();
  const dup=(x,y)=>{ const k=x<y?x+"|"+y:y+"|"+x; if(!pair.has(k)){ const ca=S.customers[x], cb=S.customers[y]; pair.set(k,!!ca&&!!cb&&!notDupe(ca,cb)&&(similar(ca.name,cb.name)||sameEtron(ca,cb)||sameTel(ca,cb)||sameMail(ca,cb))); } return pair.get(k); };
  for(const a of os) for(const b of os){ if(a.id>=b.id) continue; if(!S.customers[a.customerId]||!S.customers[b.customerId]) continue;
    if(a.customerId===b.customerId||dup(a.customerId,b.customerId)){ const k=[a.customerId,b.customerId].sort().join("|")+"|"+[a.id,b.id].sort().join("|"); if(!seen.has(k)){ seen.add(k); out.push([a,b]); } } }
  return out; }
function prodDupesHtml(pid){ const D=prodDupes(pid); if(!D.length) return ""; const st=o=>`${esc(o.status)}${o.alloc?`, ${o.alloc} zugeteilt`:""}${o.etronOrder?`, etron ${esc(o.etronOrder)}`:""}${o.comment?` <span class="muted">(${esc(o.comment.slice(0,60))})</span>`:""}`;
  return `<div class="note bad" style="margin-top:8px"><b>${D.length} mögliche doppelte Vorbestellung(en)</b> (gleicher oder ähnlicher Kunde, z. B. aus der Excel und aus etron aufgenommen). „Zusammenführen“ legt die Kunden zusammen (nichts geht verloren, Kontakt/etron-Nr. werden übernommen) und behält die Vorbestellung mit dem weitesten Stand; die andere wird „Storniert“ mit Vermerk.
  <div class="tablebox" style="margin-top:6px"><table><thead><tr><th>Vorbestellung 1</th><th>Vorbestellung 2</th><th></th></tr></thead><tbody>${D.map(([a,b],i)=>`<tr><td><a href="#kunde-${a.customerId}">${esc(S.customers[a.customerId]?.name||"?")}</a>${S.customers[a.customerId]?.etronId?` <span class="muted">Nr. ${esc(S.customers[a.customerId].etronId)}</span>`:""}<br>${a.qty} Stk. · ${st(a)}</td><td><a href="#kunde-${b.customerId}">${esc(S.customers[b.customerId]?.name||"?")}</a>${S.customers[b.customerId]?.etronId?` <span class="muted">Nr. ${esc(S.customers[b.customerId].etronId)}</span>`:""}<br>${b.qty} Stk. · ${st(b)}</td><td><button class="sm pri" data-pdm="${i}">Zusammenführen</button> <button class="sm" data-pdn="${i}" title="Sind verschiedene Kunden/Bestellungen">Kein Duplikat</button></td></tr>`).join("")}</tbody></table></div>
  ${D.length>1?`<div class="row" style="margin-top:6px"><button class="sm danger" id="pdm-all">Alle ${D.length} zusammenführen</button></div>`:""}</div>`; }
async function prodDupeMerge(a,b){ a=S.orders[a.id]; b=S.orders[b.id]; if(!a||!b||a.status==="Storniert"||b.status==="Storniert") return;
  const [keep,drop]=(ST_RANK[b.status]||0)>(ST_RANK[a.status]||0)||((ST_RANK[b.status]||0)===(ST_RANK[a.status]||0)&&isEt(b)&&!isEt(a))?[b,a]:[a,b];
  if(keep.customerId!==drop.customerId){ const ck=S.customers[keep.customerId], cd=S.customers[drop.customerId]; const [to,from]=(!ck.etronId&&cd.etronId)?[cd,ck]:[ck,cd];
    if(!await mergeCustomers(from.id,to.id)) return; }
  const pt={}; if(!keep.etronOrder&&drop.etronOrder) pt.etronOrder=drop.etronOrder; if(!isEt(keep)&&isEt(drop)) pt.etron=true; if((drop.qty||0)>(keep.qty||0)) pt.qty=drop.qty; if(Object.keys(pt).length) await write("orders",keep.id,pt);
  await write("orders",drop.id,{status:"Storniert",alloc:null,comment:[drop.comment,`doppelt, zusammengeführt mit Vorbestellung ${keep.id} am ${fmtDate(today())}`].filter(Boolean).join(" · ")});
  dlog("INFO",`Doppelte Vorbestellung zusammengeführt: ${drop.id} → ${keep.id}`); }
function bindProdDupes(pid){ const D=prodDupes(pid);
  app.querySelectorAll("[data-pdm]").forEach(b=>b.onclick=async()=>{ if(needStaff()) return; b.disabled=true; const [x,y]=D[+b.dataset.pdm]; await prodDupeMerge(x,y); toast("Zusammengeführt"); render(); });
  app.querySelectorAll("[data-pdn]").forEach(b=>b.onclick=async()=>{ if(needStaff()) return; const [x,y]=D[+b.dataset.pdn]; if(x.customerId===y.customerId){ await write("orders",y.id,{comment:[y.comment,"kein Duplikat"].filter(Boolean).join(" · ")}); } else { const c=S.customers[x.customerId]; await write("customers",c.id,{notDupes:[...new Set([...(c.notDupes||[]),y.customerId])]}); } render(); });
  const all=$("#pdm-all"); if(all) all.onclick=async()=>{ if(needStaff()) return; if(all.dataset.ok!=="1"){ all.dataset.ok="1"; all.textContent=`Wirklich alle ${D.length} zusammenführen? Nochmal klicken`; return; } all.disabled=true; for(const [x,y] of D) await prodDupeMerge(x,y); toast(`${D.length} zusammengeführt`); render(); }; }
function bindEtChk(pid){ bindProdDupes(pid); bindEtRec(pid); bindSh(pid); bindEtCmp(); const run=$("#etchk");
  // vb-v264 (Tommy, 02.12.): beim Öffnen der Produktseite selbst in etron nachsehen (Lieferstatus, Aufträge, Zubuchungen), höchstens alle 10 Min. pro Produkt
  if(run&&!S.etAuto?.[pid]&&(!S.etChk[pid]||Date.now()-S.etChk[pid].at>600000)&&staffRec()){ S.etAuto={...(S.etAuto||{}),[pid]:1}; setTimeout(async()=>{ try{ await etChkRun(pid); }catch(e){ dlog("WARN",`Auto-Prüfung Produkt ${pid}: ${e.message||e}`); } finally{ setTimeout(()=>{ if(S.etAuto) delete S.etAuto[pid]; },600000); } if(location.hash==="#produkt-"+pid) render(); },300); }
  if(run) run.onclick=async()=>{ if(needStaff()) return; run.disabled=true; run.textContent="Prüfe etron …";
    try{ await etChkRun(pid); }catch(e){ toast("Prüfung nicht möglich: "+(e.message||e),7000); } render(); };
  const mark=async ids=>{ const r=S.etChk[pid]; await pool(ids,id=>{ const x=r.rows.find(y=>y.oid===id), o=S.orders[id]; const q=x.lines.reduce((t,l)=>t+(l.qty||0),0);
      return S.db.collection("orders").doc(id).update({status:o.status==="Warteliste"?"Warteliste":"Auftrag angelegt",etron:true,etronOrder:[...new Set(x.lines.map(l=>l.order))].join(", "),alloc:q||o.qty}); });
    dlog("INFO",`${ids.length} Vorbestellungen nach etron-Prüfung als Auftrag angelegt markiert`); toast(`${ids.length} als „Auftrag angelegt“ markiert`); };
  app.querySelectorAll("[data-etadd]").forEach(b=>b.onclick=async()=>{ if(needStaff()) return; const r=S.etChk[pid], m=r.miss[+b.dataset.etadd]; if(!m) return;
    if(!m.cid && b.dataset.sure!=="1"){ b.dataset.sure="1"; b.textContent=`Ja, Kunde „${m.pname}“ anlegen`; b.classList.add("danger"); return; }
    b.disabled=true; try{ let cid=m.cid;
      if(!cid){ let contact=""; try{ const pp=await etronPartner(m.partner); if(pp) contact=joinContact(etronTel(pp).split(" / ")[0]||"",pp.email&&pp.email!==false?pp.email:"",null); }catch(e){}
        const parts=String(m.pname||"").trim().split(/\s+/); const ln=parts.length>1?parts.pop():""; const fn=parts.join(" ")||ln;
        cid=newId("c"); if(!await write("customers",cid,{name:m.pname,firstName:fn,lastName:ln,etronId:String(m.partner),contact,note:"aus etron-Auftrag übernommen"},"set")) throw new Error("Kunde nicht gespeichert"); }
      const q=m.lines.reduce((t,l)=>t+(l.qty||0),0), d=m.lines.map(l=>l.date).filter(Boolean).sort()[0]||today(), eo=[...new Set(m.lines.map(l=>l.order))].join(", ");
      if(m.byName&&!parseInt(S.customers[cid]?.etronId,10)) await write("customers",cid,{etronId:String(m.partner)});
      // schon eine Vorbestellung (z. B. aus der Excel) → diese als Auftrag markieren statt eine zweite anzulegen
      const ex=ordersOf(pid).filter(o=>o.customerId===cid&&o.status!=="Storniert"); const open=ex.find(o=>!["Abgeholt"].includes(o.status)&&!isEt(o));
      if(open){ await write("orders",open.id,{status:open.status==="Warteliste"?"Warteliste":"Auftrag angelegt",etron:true,etronOrder:eo,alloc:q||open.qty}); r.miss=r.miss.filter(x=>x!==m); toast(`Vorhandene Vorbestellung als etron-Auftrag markiert (${q} Stk.)`); return render(); }
      if(ex.length){ r.miss=r.miss.filter(x=>x!==m); toast("Hat dieses Produkt laut App schon (Abgeholt/Auftrag), nichts doppelt angelegt.",6000); return render(); }
      await write("orders",newId("o"),{productId:pid,customerId:cid,qty:q,alloc:q,status:"Auftrag angelegt",etron:true,etronOrder:[...new Set(m.lines.map(l=>l.order))].join(", "),date:d,staff:staff(),comment:"aus etron-Auftrag übernommen",createdAt:new Date().toISOString()},"set");
      r.miss=r.miss.filter(x=>x!==m); dlog("INFO",`Vorbestellung aus etron-Auftrag übernommen (Partner ${m.partner}, ${q} Stk.)`); toast(`Aufgenommen: ${q} Stk., Datum ${fmtDate(d)}`); render();
    }catch(e){ b.disabled=false; toast("Aufnehmen fehlgeschlagen: "+(e.message||e),6000); } });
  app.querySelectorAll("[data-etmk]").forEach(b=>b.onclick=()=>{ if(needStaff()) return; b.disabled=true; mark([b.dataset.etmk]); });
  const all=$("#etmk-all"); if(all) all.onclick=()=>{ if(needStaff()) return; all.disabled=true; mark(S.etChk[pid].rows.filter(x=>S.orders[x.oid]&&!LOCKED.has(S.orders[x.oid].status)).map(x=>x.oid)); }; }
// Auftrag für einen Kunden: zugeteilte Positionen -> etron-Auftrag (Entwurf)
async function etronOrderFor(cid, list){ const c=S.customers[cid]; if(!c?.etronId) throw new Error("keine etron-Nr.");
  const cfg=odooCfg(); let partner=etronNrOf(c.etronId);
  // vb-v308: „12.345“ oder „12 345“ wurde bisher als 12 gelesen → Auftrag beim falschen Kunden. Jetzt nur reine Ziffern, sonst Abbruch.
  if(cfg.key!=="ref"&&!partner) throw new Error(`etron-Nr. „${c.etronId}“ ist keine gültige Nummer (nur Ziffern). Bitte beim Kunden korrigieren.`);
  if(cfg.key==="ref"){ const r=await etronCall("partner_search",{q:String(c.etronId)}); const p=(r.items||[]).find(x=>String(x.ref)===String(c.etronId)); if(!p) throw new Error(`Kunde mit Kundennr. ${c.etronId} in etron nicht gefunden`); partner=p.id; }
  const aidOf=o=>artIdOf(S.products[o.productId]?.etronArtId), artById=new Map();
  for(const o of list.filter(aidOf)){ const pid=o.productId; if(artById.has(pid)) continue; const r=await etronCall("product_by_id",{id:aidOf(o),code:S.products[pid].articleNo||""}); artById.set(pid,r.id); await priceSync(pid, r.price); }
  const byId=list.filter(aidOf); list=list.filter(o=>!aidOf(o)); const allList=[...byId,...list];
  const miss=list.filter(o=>!S.products[o.productId]?.articleNo); if(miss.length){ dlog("WARN",`Auftrag Kunde ${cid}: Artikelnummer fehlt bei Produkt ${miss.map(o=>o.productId).join(", ")}`); } if(miss.length) throw new Error("Artikelnummer fehlt bei: "+[...new Set(miss.map(o=>S.products[o.productId]?.name||"?"))].join(", "));
  const codes=[...new Set(list.map(o=>S.products[o.productId].articleNo.trim()))];
  const pf=codes.length?await etronCall("product_find",{codes}):{items:[]}; const found=pf.items||[]; const byCode=new Map(found.map(p=>[String(p.default_code).trim(),p.id]));
  dlog("INFO",`Artikelsuche ${codes.join(", ")}: gefunden ${found.map(p=>p.default_code+"→"+p.id).join(", ")||"nichts"}`);
  const nf=codes.filter(x=>!byCode.has(x)); if(nf.length) throw new Error("Artikelnummer in etron nicht gefunden: "+nf.map(x=>{ const n=(pf.near||{})[x]||[]; return n.length?`${x} (ähnlich: ${n.slice(0,3).map(p=>(p.code||p.barcode)+(p.active?"":" archiviert")).join(", ")})`:x; }).join(", ")+". In etron beim Artikel das Feld „Interne Referenz“ prüfen.");
  const artOf=o=>artById.get(o.productId)??byCode.get(S.products[o.productId].articleNo.trim());
  // Doppelte vermeiden: gibt es in etron schon eine (nicht stornierte) Auftragszeile für diesen Kunden und Artikel?
  const ex=(await etronCall("order_lines_find",{partner_id:partner,product_ids:[...new Set(allList.map(artOf))]})).items||[]; const linked=[];
  if(ex.length){ const byProd=new Map(); ex.forEach(l=>{ if(!byProd.has(l.product_id)) byProd.set(l.product_id,[]); byProd.get(l.product_id).push(l); });
    for(const o of [...allList]){ const hit=byProd.get(artOf(o)); if(!hit) continue; const qty=hit.reduce((a,l)=>a+(l.qty||0),0), nm=[...new Set(hit.map(l=>l.order))].join(", ");
      const G=shGroup(S.products[o.productId]); if(G){ const gid=new Set(G.map(x=>x.id)); const used=Object.values(S.orders).filter(x=>x.id!==o.id&&x.customerId===cid&&gid.has(x.productId)&&x.status!=="Storniert"&&(x.etron||x.status==="Auftrag angelegt")).reduce((t,x)=>t+(x.alloc||x.qty||0),0)+linked.filter(x=>gid.has(x.o.productId)).reduce((t,x)=>t+(x.o.alloc||x.o.qty||0),0); if(qty-used<(o.alloc||o.qty||1)) continue; }
      linked.push({o,order:nm,qty}); allList.splice(allList.indexOf(o),1); }
    dlog("INFO",`Kunde ${cid}: schon in etron vorhanden: ${linked.map(x=>x.o.id+" in "+x.order+" ("+x.qty+" Stk.)").join(", ")}`);
    await pool(linked,x=>S.db.collection("orders").doc(x.o.id).update({status:"Auftrag angelegt",etron:true,etronOrder:x.order})); }
  if(!allList.length) return {oid:null,linked};
  // Gemeinsamer etron-Artikel (z. B. Kampfdecks Tag/Nacht unter 47300): Deckname in die Auftragszeile, damit man in etron sieht, welches gemeint ist
  const lines=allList.map(o=>{ const pr=S.products[o.productId]; return {product_id:artOf(o),qty:o.alloc,...(shGroup(pr)?{name:`${pr.articleNo?"["+pr.articleNo+"] ":""}${pr.name}`}:{})}; });
  dlog("INFO",`Auftrag anlegen: Kunde ${cid}, etron-Partner ${partner}, Positionen ${allList.map(o=>o.id+"="+(S.products[o.productId].articleNo||"").trim()+"→Artikel "+artOf(o)+" x"+o.alloc).join(", ")}, Stichwort "${cfg.tag||""}"`);
  const r=await etronCall("order_create",{partner_id:partner,origin:`Vorbestellung ${fmtDate(today())}`,tag:cfg.tag||"",note:"",lines});
  const oid=etronIdOf(r); if(!oid){ dlog("ERROR",`Auftrag für Kunde ${cid}: etron hat keine Auftragsnummer zurückgegeben`); throw new Error("etron hat keine Auftragsnummer zurückgegeben. Bitte in etron nachsehen, ob der Auftrag trotzdem angelegt wurde, und das Log schicken."); }
  dlog("INFO",`Auftrag angelegt: Kunde ${cid}, etron-Auftrag ${oid}`);
  let confirmed=false, confErr=""; if(cfg.confirm){ try{ await etronCall("order_confirm",{id:oid}); confirmed=true; dlog("INFO",`Auftrag ${oid} bestätigt`); }catch(e){ confErr=String(e.message||e); dlog("ERROR",`Auftrag ${oid} bestätigen fehlgeschlagen: ${confErr}`); } }
  await pool(allList,o=>S.db.collection("orders").doc(o.id).update({status:"Auftrag angelegt",etron:true,etronOrder:oid})); return {oid,linked,n:allList.length,confirmed,confErr}; }
// etron-Kundennr. als Odoo-Partner-ID: nur reine Ziffern gelten (keine Punkte, Leerzeichen, Buchstaben), sonst 0
function etronNrOf(v){ const t=String(v??"").trim(); return /^\d{1,9}$/.test(t)&&+t>0?+t:0; }
// "47.411", "47411", "#47411" -> 47411
function artIdOf(v){ const t=String(v||"").replace(/[\s.#']/g,""); return /^\d{1,9}$/.test(t)&&+t>0?+t:0; }
function etronApiPanel(){
  if(!S.desktop) return etronWebPanel();
  return `<div class="panel"><h2>etron-Schnittstelle</h2>
    <p class="muted">Zugang aus etron (API &amp; Hooks → Authentication → Client Credentials). Mit dem Firmenkonto anlegen: der Benutzer braucht „Interner Benutzer“ und Verkaufsrechte, sonst können keine Aufträge angelegt werden. Er wird nur im Dropbox-Ordner des Programms gespeichert (<span class="mono">etron-zugang.json</span>), nie im Programmcode. Das Programm spricht direkt mit etron, nichts läuft über fremde Server.</p>
    <div class="form">
      <label class="wide">etron-Adresse<input id="ea-url" placeholder="https://xxxxxx.wawi.onretail.eu" autocomplete="off"></label>
      <label>Client Key<input id="ea-key" autocomplete="off" spellcheck="false"></label>
      <label>Client Secret<input id="ea-sec" type="password" autocomplete="new-password" spellcheck="false"></label>
      <button id="ea-save" class="pri">Speichern</button><button id="ea-test">Verbindung testen</button><button id="ea-del" class="sm danger">Zugang löschen</button>
    </div><div id="ea-st" class="muted">Lade …</div><div id="ea-res"></div></div>`; }
// ---------- heo Retailer-API (vb-v256, Tommy 02.12.): nur LESEN (Katalog, Verfügbarkeit), nie bestellen.
// Zugang (Client ID/Secret, Test- oder Produktiv-Client) liegt in der Dropbox (heo-zugang.json), Anfragen laufen über die Chrome-Erweiterung (ab 1.35).
const HEO_FILE = "heo-zugang.json";
const HEO_DEF = { token:"https://my.heo.com/realms/heo-retailer/protocol/openid-connect/token", api:"https://integrate.heo.com/retailer-api/v1" };
const HEOA = { cfg:null, rev:null, tok:null, until:0, key:"" };
async function heoCfg(force){ if(HEOA.cfg&&!force) return HEOA.cfg; const r=await S.provider.read(HEO_FILE); HEOA.cfg=r&&r.data&&(r.data.test||r.data.live)?{...r.data}:null; HEOA.rev=r?r.rev:null; return HEOA.cfg; }
const heoProf = c => { const u=c&&(c.use==="live"?"live":"test"), x=c&&c[u]; return x&&x.id&&x.secret?{...x,use:u,token:x.token||HEO_DEF.token,api:String(x.api||HEO_DEF.api).replace(/\/+$/,"")}:null; };
const heoOn = () => !!heoProf(HEOA.cfg) && !!S.extOk;
async function heoFetch(url,opt){ let r; try{ r=await extSend({type:"fetch",url,...opt}); }catch(e){ throw new Error("Chrome-Erweiterung nicht gefunden."); }
  if(r.error) throw new Error(r.error==="Adresse nicht erlaubt"?"Die Chrome-Erweiterung ist zu alt für die heo-API. Bitte auf Version 1.35 aktualisieren (Link unter etron-Artikel anlegen).":"heo nicht erreichbar: "+r.error); return r; }
async function heoToken(P,force){ const k=P.use+P.id; if(!force&&HEOA.tok&&HEOA.key===k&&Date.now()<HEOA.until) return HEOA.tok;
  const r=await heoFetch(P.token,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:"grant_type=client_credentials&client_id="+encodeURIComponent(P.id)+"&client_secret="+encodeURIComponent(P.secret)});
  dlog("INFO",`HEO Anmeldung (${P.use==="live"?"Produktiv":"Test"}) -> HTTP ${r.status}`);
  if(r.status!==200){ let m=""; try{ const j=JSON.parse(r.text); m=j.error_description||j.error||""; }catch(e){} throw new Error(`heo-Anmeldung abgelehnt (HTTP ${r.status})${m?": "+String(m).slice(0,160):""}${r.status===401||r.status===400?". Client ID/Secret und Test/Produktiv prüfen.":r.status===403?". Produktiv-Zugang geht nur von der Shop-IP.":""}`); }
  const j=JSON.parse(r.text); if(!j.access_token) throw new Error("heo-Anmeldung: unerwartete Antwort"); HEOA.tok=j.access_token; HEOA.key=k; HEOA.until=Date.now()+Math.max(30,(j.expires_in||900)-60)*1000; return HEOA.tok; }
async function heoGet(P,path){ for(let a=0;a<2;a++){ const t=await heoToken(P,a>0), t0=Date.now(); const r=await heoFetch(P.api+path,{method:"GET",headers:{Authorization:"Bearer "+t}});
    dlog("INFO",`HEO GET ${path} -> HTTP ${r.status}, ${Date.now()-t0} ms, Antwort: ${ewShape(r.text)}`); if(r.status===401&&a===0) continue;
    if(r.status>=300) throw new Error(`heo-API: HTTP ${r.status}${r.status===403?" (kein Zugriff, Produktiv-Zugang nur von der Shop-IP)":""} ${String(r.text).slice(0,160)}`); try{ return JSON.parse(r.text); }catch(e){ throw new Error("heo-API: Antwort ist kein JSON"); } }
  throw new Error("heo-API: Anmeldung abgelaufen"); }
// Werte suchen, ohne das genaue Antwortformat zu kennen: Schlüssel in der Breite suchen (oben zuerst)
function heoFind(o,re,max){ const q=[[o,0]]; while(q.length){ const [x,d]=q.shift(); if(!x||typeof x!=="object"||d>(max??4)) continue; for(const [k,v] of Object.entries(x)){ if(re.test(k)&&v!=null&&v!==""&&!(Array.isArray(v)&&!v.length)) return v; } for(const v of Object.values(x)) if(v&&typeof v==="object") q.push([v,d+1]); } return null; }
function heoTxt(v){ if(v==null) return ""; if(typeof v!=="object") return String(v); if(Array.isArray(v)){ const lg=x=>String(x&&(x.langIso2||x.language||x.lang||x.locale||x.languageCode)||""); const L=v.find(x=>/^de/i.test(lg(x)))||v.find(x=>/^en/i.test(lg(x)))||v[0]; return heoTxt(L); }
  for(const k of ["de","DE","de_DE","de-DE","deu","en","EN","en_GB","en_US","translation","translations","value","text","name","label","title","description"]) if(v[k]!=null&&v[k]!=="") return heoTxt(v[k]); return ""; }
function heoNum(v){ if(v==null) return null; if(typeof v==="number") return v; if(typeof v==="object"){ for(const k of ["amount","value","net","price","gross"]) if(v[k]!=null) return heoNum(v[k]); return null; } return priceOf(String(v)); }
// Aufbau der Antwort (nur Feldnamen und Typen, keine Werte) für die Diagnose
function heoShape(x,d=0){ if(x===null) return "null"; if(Array.isArray(x)) return `[${x.length}]`+(x.length&&d<5?" "+heoShape(x[0],d+1):""); if(typeof x!=="object") return typeof x; if(d>=5) return "{…}"; return "{"+Object.keys(x).slice(0,40).map(k=>k+": "+heoShape(x[k],d+1)).join(", ")+"}"; }
function heoImgs(o){ const out=[]; const walk=(x,d)=>{ if(d>6||out.length>20) return; if(typeof x==="string"){ if(/^https:\/\/\S+\.(jpe?g|png|webp)(\?\S*)?$/i.test(x)) out.push(x); return; } if(x&&typeof x==="object") for(const v of Object.values(x)) walk(v,d+1); }; walk(o,0); return out; }
function heoMap(j,nr){ const A=x=>Array.isArray(x)?x:null; const em=j&&j._embedded&&Object.values(j._embedded).find(Array.isArray);
  const L=A(j)||A(j?.content)||A(j?.items)||A(j?.data)||A(j?.products)||A(j?.results)||A(j?.elements)||em||(j&&typeof j==="object"&&heoFind(j,/^productnumber$/i,0)?[j]:[]);
  const p=L.find(x=>String(heoTxt(heoFind(x,/^productnumber$/i,1))).toUpperCase()===nr)||L[0]; if(!p) return null;
  const g=(re,m)=>heoFind(p,re,m), code=String(heoTxt(g(/^productnumber$/i,1))||nr).toUpperCase();
  const o={pairs:[],src:"api",supcode:code,url:HEO_URL(code)};
  o.name=heoTxt(g(/^(productname|name|title|designation|bezeichnung|artikelbezeichnung)$/i)).trim().slice(0,200);
  // vb-v318 (Tommy, 10.12.): echter heo-Aufbau: name/description [{langIso2,translation}], barcodes [{type,barcode}], prices{basePricePerUnit,suggestedRetailPricePerUnit{amount}}, manufacturers [{translations}]
  const hb=Array.isArray(p.barcodes)?p.barcodes.filter(b=>b&&b.barcode):null, hpr=p.prices&&typeof p.prices==="object"?p.prices:null;
  if(hb&&hb.length){ const b=hb.find(x=>/ean.?13|gtin.?13/i.test(String(x.type||"")))||hb.find(x=>/^\d{13}$/.test(String(x.barcode)))||hb[0]; o.ean=(String(b.barcode).match(/\d{8,14}/)||[""])[0];
    const old=(Array.isArray(p.barcodesArchive)?p.barcodesArchive:[]).map(x=>String(x&&typeof x==="object"?x.barcode||"":x||"").match(/\d{8,14}/)?.[0]).filter(x=>x&&x!==o.ean); if(old.length) o.eanOld=[...new Set(old)]; }
  else { let e=g(/^(eans?|gtins?|ean13|barcodes?)$/i); if(Array.isArray(e)) e=e[0]; if(e&&typeof e==="object"&&e.barcode!=null) e=e.barcode; o.ean=(String(heoTxt(e)).match(/\d{8,14}/)||[""])[0]; }
  o.mfrNo=heoTxt(g(/^(manufacturer(product|article)?(number|no|code)|mpn|herstellernummer|herstellerartikelnummer)$/i)).trim().slice(0,60);
  const ek=heoNum(g(/^(price|purchaseprice|netprice|yourprice|dealerprice|retailerprice|customerprice|discountedprice|netpurchaseprice)$/i)), bl=heoNum(g(/^(baseprice|listprice|regularprice|basepurchaseprice)$/i)), vk=heoNum(g(/^(rrp|srp|uvp|msrp|recommendedretailprice|suggestedretailprice|retailprice|consumerprice|endcustomerprice|recommendedprice)$/i));
  if(hpr){ const be=heoNum(hpr.basePricePerUnit), sr=heoNum(hpr.suggestedRetailPricePerUnit); if(be!=null&&be>0){ o.ek=be; delete o.ekList; delete o.ekNet; } if(sr!=null&&sr>0) o.vk=sr;
    const sd=Array.isArray(hpr.scaledDiscounts)?hpr.scaledDiscounts:[]; if(sd.length) o.staffel=sd.slice(0,6).map(x=>{ const q=x&&(x.quantity??x.minQuantity??x.fromQuantity), a=heoNum(x&&(x.pricePerUnit??x.price??x.amount)), pc=x&&(x.discountPercentage??x.percentage??x.discount); return [q!=null?`ab ${q} Stk.`:"",a!=null?String(a).replace(".",",")+" €":"",pc!=null&&typeof pc!=="object"?pc+" %":""].filter(Boolean).join(" ")||JSON.stringify(x).slice(0,60); }).join(" · "); }
  else if(bl!=null&&bl>0){ o.ekList=bl; if(ek!=null&&ek<bl){ o.ekNet=ek; const d=(1-ek/bl)*100; o.disc=Math.abs(d-Math.round(d))<0.3?Math.round(d):Math.round(d*10)/10; } } else if(ek!=null) o.ek=ek; if(vk!=null&&vk>0) o.vk=vk;
  { const r=heoTxt(g(/^(releasedate|release|firstdeliverydate|firstsalesdate|erstverkaufstag|streetdate|launchdate|availablefrom|expecteddeliverydate|deliverydate|eta)$/i)), m=r.match(/\d{4}-\d{2}-\d{2}/), m2=r.match(/\d{1,2}\.\d{1,2}\.\d{4}/); o.release=m?m[0]:m2?isoFix(m2[0]):""; }
  o.desc=heoTxt(g(/^(longdescription|description|descriptions|descriptiontext|longtext|text|beschreibung)$/i)).trim().slice(0,4000);
  { const mk=(Array.isArray(p.manufacturers)&&p.manufacturers.length?heoTxt(p.manufacturers[0].translations||p.manufacturers[0]):heoTxt(g(/^(manufacturer|manufacturername|brand|brandname|hersteller|label)$/i))).trim(); if(mk&&mk.length<60) o.maker=mk; }
  { const gm=Array.isArray(p.gpsrManufacturers)&&p.gpsrManufacturers[0]; if(gm&&gm.company) o.gpsrName=String(gm.company).trim().slice(0,80); if(gm) o.mfrAddr=artMfrObj(gm); /* EU-Importeur hat Vorrang (Tommy, 10.12.), falls die heo-Schnittstelle einen liefert */ const gi=(Array.isArray(p.gpsrImporters)&&p.gpsrImporters[0])||p.gpsrImporter||(Array.isArray(p.importers)&&p.importers[0])||null; const ia=gi&&artMfrObj(gi); if(ia){ o.mfrAddr=ia; o.gpsrName=ia.name.slice(0,80); } }
  if(p.isEndOfLife===true) o.eol=true; if(p.preorderDeadline) o.preDl=String(p.preorderDeadline).slice(0,10);
  o.pairs=[...(o.staffel?[["Staffel (nur Hinweis)",o.staffel]]:[]),...(o.eol?[["heo","läuft aus (End of Life)"]]:[]),...(o.preDl?[["Vorbestellfrist",o.preDl]]:[]),...(o.eanOld?[["alte EAN (heo-Archiv)",o.eanOld.join(", ")]]:[]),...(o.gpsrName?[["GPSR Hersteller",o.gpsrName]]:[])];
  const im=heoImgs(p); o.img=(im.find(u=>/\/x_/i.test(u))||im[0]||`https://www.heomedia.com/img/nrm/x_${code.toLowerCase()}.jpg`).replace(/(heomedia\.com\/img\/[a-z]+\/)[a-z]_([a-z0-9-]+\.jpg)/i,"$1x_$2"); o.imgCount=im.length;
  return o; }
async function heoProduct(nr){ const P=heoProf(await heoCfg()); if(!P) throw new Error("Kein heo-Zugang gespeichert (Einstellungen → heo-Schnittstelle)."); nr=String(nr||"").trim().toUpperCase(); if(!/^[A-Z0-9][A-Z0-9.\-\/]{2,}$/.test(nr)) throw new Error("Bitte eine heo-Artikelnummer angeben.");
  const j=await heoGet(P,"/catalog/products?query="+encodeURIComponent("productNumber=="+nr)); const o=heoMap(j,nr); if(!o) return {none:true,shape:heoShape(j).slice(0,3000)};
  try{ const a=await heoGet(P,"/catalog/availabilities?query="+encodeURIComponent("productNumber=="+nr)); const st=heoTxt(heoFind(a,/^(status|availabilitystatus|stockstatus|state)$/i)??heoFind(a,/^availability$/i)), qn=heoFind(a,/^(quantity|stock|availablequantity|available|amount)$/i); o.avail=[st,qn!=null&&typeof qn!=="object"?String(qn)+" Stk.":""].filter(Boolean).join(", "); }catch(e){ o.avail=""; }
  o.shape=heoShape(j).slice(0,3000); return o; }
// ===== Preisänderungs-Archiv (Tommy, 08.12.): Änderungslisten GW/Asmodee als Excel, automatisch in der Dropbox (Ordner preisaenderungen) =====
const PA_DIR="preisaenderungen";
async function paExport(kind,head,rows,skipped,extra){ await loadXlsx(); const XL=window.XLSX, wb=XL.utils.book_new(), cols=head.map((h,i)=>({wch:i===0?55:Math.max(10,String(h).length+2)}));
  const s1=XL.utils.aoa_to_sheet([head,...rows]); s1["!cols"]=cols; XL.utils.book_append_sheet(wb,s1,"Geändert");
  if(skipped&&skipped.length){ const s2=XL.utils.aoa_to_sheet([head,...skipped]); s2["!cols"]=cols; XL.utils.book_append_sheet(wb,s2,"nicht übernommen"); }
  for(const x of extra||[]){ if(!x||!x.rows||!x.rows.length) continue; const sx=XL.utils.aoa_to_sheet([x.head,...x.rows]); sx["!cols"]=x.head.map((h,i)=>({wch:i===0?55:Math.max(10,String(h).length+2)})); XL.utils.book_append_sheet(wb,sx,x.name.slice(0,31)); }
  const d=new Date(), p=n=>String(n).padStart(2,"0"), fn=`${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}_${kind}.xlsx`;
  const blob=new Blob([XL.write(wb,{bookType:"xlsx",type:"array"})],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}); const out={fn,blob,saved:"",err:""};
  if(S.provider&&typeof S.provider.writeBin==="function"){ try{ out.saved=String(await S.provider.writeBin(PA_DIR+"/"+fn,blob)).replace(/^\//,""); dlog("INFO",`Preisänderungen archiviert: ${out.saved}`); }catch(e){ out.err=String(e.message||e); } } else out.err="nur mit Dropbox";
  return out; }
// Namensähnlichkeit für „vermutlich neuer Code“ (Tommy, 08.12.): Anteil gemeinsamer Wörter
const paWords = t => new Set(norm(t).split(" ").filter(w=>w.length>=2&&!/^(de|en|fr|it|es)$/.test(w)));
function paSim(a,b){ const A=paWords(a), B=paWords(b); if(!A.size||!B.size) return 0; let n=0; for(const w of A) if(B.has(w)) n++; return n/(A.size+B.size-n); }
// gone: [{name,...}], cand: [{name,alt?}] → gone[i].sug = Index in cand (jedes nur einmal, bestes zuerst, ab 50 % gleiche Wörter)
function paPair(gone,cand){ const P=[]; gone.forEach((o,i)=>{ o.sug=null; o.sim=0; cand.forEach((r,j)=>{ const v=Math.max(paSim(o.name,r.name),r.alt?paSim(o.name,r.alt):0); if(v>=0.5) P.push([v,i,j]); }); });
  P.sort((a,b)=>b[0]-a[0]); const ug=new Set(), uc=new Set(); for(const [v,i,j] of P){ if(ug.has(i)||uc.has(j)) continue; ug.add(i); uc.add(j); gone[i].sug=j; gone[i].sim=v; } }
function paDownload(blob,fn){ const a=document.createElement("a"); a.href=URL.createObjectURL(blob); a.download=fn; document.body.appendChild(a); a.click(); setTimeout(()=>{ URL.revokeObjectURL(a.href); a.remove(); },3000); }
function paStatusHtml(x,id){ if(!x) return ""; return `<p>${x.saved?`<span class="ok">✓ Änderungsliste in der Dropbox archiviert:</span> <span class="mono">${esc(x.saved)}</span>`:`<span class="bad">Änderungsliste nicht archiviert${x.err?" ("+esc(x.err)+")":""}.</span>`} <button type="button" class="sm" id="${id}">Excel herunterladen</button></p>`; }
const n2 = v => v==null||v===""||isNaN(+v)?"":Math.round(+v*100)/100;
function paPanel(){ if(!S.provider||typeof S.provider.readBin!=="function") return "";
  return `<div class="panel"><h2>Archiv Preisänderungen</h2><p class="muted">Jeder GW- und Asmodee-Preisabgleich legt seine Änderungsliste als Excel in der Dropbox ab (<span class="mono">${PA_DIR}</span>).</p><div class="row"><button type="button" id="pa-ls">Archiv anzeigen</button></div><div id="pa-list"></div></div>`; }
function bindPa(){ const b=$("#pa-ls"); if(!b) return; b.onclick=async()=>{ const el=$("#pa-list"); el.innerHTML=`<p class="muted">… lese Dropbox</p>`;
  try{ const ns=(await S.provider.list(PA_DIR)).filter(n=>/\.xlsx$/i.test(n)).sort().reverse(); el.innerHTML=ns.length?`<div class="tablebox scroll" style="max-height:40vh"><table><tbody>${ns.map(n=>`<tr><td class="mono">${esc(n)}</td><td><button type="button" class="sm" data-pafile="${esc(n)}">herunterladen</button></td></tr>`).join("")}</tbody></table></div>`:`<p class="muted">Noch keine archivierten Änderungslisten.</p>`;
    el.querySelectorAll("[data-pafile]").forEach(x=>x.onclick=async()=>{ x.disabled=true; try{ paDownload(await S.provider.readBin(PA_DIR+"/"+x.dataset.pafile),x.dataset.pafile); }catch(e){ toast(String(e.message||e),6000); } x.disabled=false; }); }
  catch(e){ el.innerHTML=`<p class="bad">${esc(e.message||e)}</p>`; } }; }
function heoApiPanel(){
  return `<div class="panel"><h2>heo-Schnittstelle (Retailer-API)</h2>
    <p class="muted">Damit holt die Artikelanlage Name, EAN, Preise, Release, Bilder und Verfügbarkeit direkt über die heo-API statt über die heo-Seite. Nur lesen, es wird nie über die API bestellt. Zugang aus heoGATE (Client ID + Client Secret); gespeichert nur in eurer Dropbox (<span class="mono">${HEO_FILE}</span>). Der Produktiv-Zugang funktioniert nur aus dem Shop-Netz (feste IP). Braucht die Chrome-Erweiterung ab Version 1.35.</p>
    <div class="row" style="gap:12px"><label><input type="radio" name="heo-use" value="test"> Testinstanz (Sandbox)</label><label><input type="radio" name="heo-use" value="live"> Produktiv</label></div>
    <div class="form">
      <label>Client ID<input id="heo-id" autocomplete="off" spellcheck="false"></label>
      <label>Client Secret<input id="heo-sec" type="password" autocomplete="new-password" spellcheck="false"></label>
      <label class="wide">Token-Adresse<input id="heo-tok" placeholder="${HEO_DEF.token}" autocomplete="off" spellcheck="false"></label>
      <label class="wide">API-Adresse<input id="heo-api" placeholder="${HEO_DEF.api}" autocomplete="off" spellcheck="false"></label>
      <button id="heo-save" class="pri">In Dropbox speichern</button><input id="heo-nr" placeholder="heo-Nr. zum Testen, z. B. 3DL49463" style="width:16em"><button id="heo-test">Verbindung testen</button><button id="heo-del" class="sm danger">Zugang löschen</button>
    </div><p class="muted">Token-/API-Adresse leer lassen = Standard (Produktiv). Für die Testinstanz die Adressen eintragen, die heoGATE/developer.heo.com für die Sandbox nennt.</p><div id="heo-st" class="muted">Lade …</div><div id="heo-res"></div></div>`; }
function bindHeoApi(){ const st=$("#heo-st"); if(!st) return; let use="test";
  const fill=()=>{ const c=HEOA.cfg||{}, x=c[use]||{}; $("#heo-id").value=""; $("#heo-sec").value=""; $("#heo-id").placeholder=x.id?"gespeichert (…"+String(x.id).slice(-4)+")":""; $("#heo-sec").placeholder=x.secret?"gespeichert":""; $("#heo-tok").value=x.token||""; $("#heo-api").value=x.api||""; };
  const show=()=>{ const c=HEOA.cfg; use=c?.use==="live"?"live":"test"; document.querySelectorAll('input[name="heo-use"]').forEach(r=>r.checked=r.value===use);
    const P=heoProf(c); st.innerHTML=P?`Aktiv: <b>${P.use==="live"?"Produktiv":"Testinstanz"}</b> (Client …${esc(String(P.id).slice(-4))}${c.savedAt?", gespeichert "+esc(c.savedAt):""}${c.savedBy?" von "+esc(c.savedBy):""}). ID/Secret leer lassen = unverändert.`:"Noch kein heo-Zugang gespeichert."; fill(); };
  heoCfg(true).then(show).catch(e=>{ st.textContent="Dropbox nicht lesbar: "+(e.message||e); });
  document.querySelectorAll('input[name="heo-use"]').forEach(r=>r.onchange=()=>{ use=r.value; fill(); st.innerHTML+=` <span class="bad">Auswahl erst mit „Speichern“ aktiv.</span>`; });
  $("#heo-save").onclick=async()=>{ if(needStaff()) return; const c={...(HEOA.cfg||{})}, x={...(c[use]||{})}; const id=$("#heo-id").value.trim()||x.id||"", secret=$("#heo-sec").value.trim()||x.secret||"", tok=$("#heo-tok").value.trim(), api=$("#heo-api").value.trim();
    if(!id||!secret) return toast("Bitte Client ID und Client Secret eintragen."); for(const u of [tok,api]) if(u&&!/^https:\/\/([a-z0-9-]+\.)*heo\.com\//i.test(u)) return toast("Die Adressen müssen mit https:// beginnen und auf heo.com liegen.");
    c[use]={id,secret,token:tok,api}; c.use=use; c.savedAt=new Date().toLocaleString("de-AT"); c.savedBy=staff();
    try{ await heoCfg(true); const r=await S.provider.write(HEO_FILE,c,HEOA.rev||null); HEOA.cfg=c; HEOA.rev=r.rev; HEOA.tok=null; show(); toast("heo-Zugang in der Dropbox gespeichert"); }catch(e){ toast("Nicht gespeichert: "+(e.message||e)); } };
  $("#heo-del").onclick=async()=>{ const c={...(HEOA.cfg||{})}; if(!c[use]) return toast("Für diese Auswahl ist kein Zugang gespeichert."); if(!confirm(`heo-Zugang „${use==="live"?"Produktiv":"Testinstanz"}“ löschen?`)) return; delete c[use];
    try{ await heoCfg(true); const r=await S.provider.write(HEO_FILE,c.test||c.live?c:{},HEOA.rev); HEOA.cfg=c.test||c.live?c:null; HEOA.rev=r.rev; HEOA.tok=null; show(); toast("Zugang gelöscht"); }catch(e){ toast("Nicht gelöscht: "+(e.message||e)); } };
  $("#heo-test").onclick=async()=>{ const res=$("#heo-res"), b=$("#heo-test"); b.disabled=true; res.innerHTML="… verbinde"; try{ await extCheck(); const P=heoProf(await heoCfg(true)); if(!P) throw new Error("Bitte zuerst einen Zugang speichern."); await heoToken(P,true);
      const nr=$("#heo-nr").value.trim(); if(!nr){ res.innerHTML=`<span class="ok">✓ Anmeldung bei heo klappt (${P.use==="live"?"Produktiv":"Testinstanz"}).</span> Für einen Artikel-Test eine heo-Nr. eintragen.`; return; }
      const o=await heoProduct(nr); if(o.none){ res.innerHTML=`<span class="bad">Anmeldung klappt, aber zu „${esc(nr)}“ kam kein Artikel.</span><pre class="mono" style="white-space:pre-wrap">${esc(o.shape)}</pre>`; return; }
      res.innerHTML=`<span class="ok">✓ ${esc(o.name||"(kein Name erkannt)")}</span><br>EAN ${esc(o.ean||"–")} · EK ${o.ekNet??o.ek??o.ekList??"–"}${o.ekList!=null?" (Liste "+o.ekList+")":""} · UVP ${o.vk??"–"} · Release ${esc(o.release||"–")} · Hersteller ${esc(o.maker||"–")} · Bilder ${o.imgCount}${o.avail?" · Verfügbarkeit "+esc(o.avail):""}
        <details><summary>Aufbau der heo-Antwort (zum Schicken, falls etwas fehlt)</summary><pre class="mono" style="white-space:pre-wrap">${esc(o.shape)}</pre></details>`; }
    catch(e){ res.innerHTML=`<span class="bad">✗ ${esc(e.message||e)}</span>`; } finally{ b.disabled=false; } }; }
function etronWebPanel(){
  return `<div class="panel"><h2>etron-Schnittstelle</h2>
    <p class="muted">Für etron braucht jeder PC einmal die Chrome-Erweiterung „TCG Vorbestellungen – etron-Verbindung“ (Ordner <span class="mono">erweiterung</span>, Anleitung in der Wiki). Sie darf nur mit eurer etron-Adresse sprechen und nur Anfragen von dieser App annehmen. Der Zugang aus etron (API &amp; Hooks → Authentication, Benutzer mit wenig Rechten) liegt in eurer Dropbox (<span class="mono">${ETRON_FILE}</span>), nie im Programmcode.</p>
    <p id="ea-ext" class="muted">Prüfe Erweiterung …</p>
    <div class="form">
      <label class="wide">etron-Adresse<input id="ea-url" placeholder="https://xxxxxx.wawi.onretail.eu" autocomplete="off"></label>
      <label>Client Key<input id="ea-key" autocomplete="off" spellcheck="false"></label>
      <label>Client Secret<input id="ea-sec" type="password" autocomplete="new-password" spellcheck="false"></label>
      <button id="ea-save" class="pri">In Dropbox speichern</button><button id="ea-test">Verbindung testen</button><input id="ea-art" placeholder="Art.-Nr. oder Artikel-ID" style="width:14em"><button id="ea-arts">Artikel suchen</button><button id="ea-del" class="sm danger">Zugang löschen</button>
    </div><div id="ea-st" class="muted">Lade …</div><div id="ea-res"></div>
    <div class="row" style="margin-top:8px"><button class="sm" id="ea-log">Log herunterladen</button><span class="muted">Schritte und Fehler dieses Browsers, ohne Kundennamen/Telefonnummern.</span></div></div>`; }
function bindEtronWeb(){ const st=$("#ea-st"); if(!st) return;
  extCheck().then(v=>{ const e=$("#ea-ext"); if(e) e.innerHTML = v ? `<span class="ok">✓ Erweiterung aktiv (Version ${esc(String(v))}).</span>` : `<span class="bad">✗ Erweiterung nicht gefunden.</span> In Chrome: <span class="mono">chrome://extensions</span> → oben rechts „Entwicklermodus“ ein → „Entpackte Erweiterung laden“ → den Ordner <span class="mono">erweiterung</span> aus dem Dropbox-Ordner wählen. Danach diese Seite neu laden.`; });
  const show=()=>{ const c=EW.cfg; st.innerHTML = c ? `Zugang gespeichert (Key …${esc(String(c.key).slice(-4))}${c.savedAt?", "+esc(c.savedAt):""}${c.savedBy?" von "+esc(c.savedBy):""}). Key/Secret leer lassen = unverändert.` : "Noch kein Zugang gespeichert.";
    if(c?.url) $("#ea-url").value=c.url; $("#ea-key").placeholder=c?"gespeichert":""; $("#ea-sec").placeholder=c?"gespeichert":""; };
  ewCfg(true).then(show).catch(e=>{ st.textContent="Dropbox nicht lesbar: "+(e.message||e); });
  $("#ea-save").onclick=async()=>{ if(needStaff()) return; const c=EW.cfg||{}; const url=$("#ea-url").value.trim()||c.url||"", key=$("#ea-key").value.trim()||c.key||"", secret=$("#ea-sec").value.trim()||c.secret||"";
    if(!/^https:\/\/[^/]+\.wawi\.onretail\.eu/.test(url)) return toast("Bitte die etron-Adresse eintragen: https://xxxxxx.wawi.onretail.eu"); if(!key||!secret) return toast("Bitte Client Key und Client Secret eintragen.");
    const data={url,key,secret,savedAt:new Date().toLocaleString("de-AT"),savedBy:staff()};
    try{ await ewCfg(true); const r=await S.provider.write(ETRON_FILE,data,EW.rev||null); EW.cfg=data; EW.rev=r.rev; EW.tok=null; $("#ea-key").value=""; $("#ea-sec").value=""; show(); toast("etron-Zugang in der Dropbox gespeichert"); }
    catch(e){ toast(e.conflict?"Wurde gerade woanders geändert. Bitte nochmal speichern.":"Nicht gespeichert: "+(e.message||e)); } };
  $("#ea-del").onclick=async()=>{ if(!EW.cfg) return toast("Es ist kein Zugang gespeichert."); try{ await ewCfg(true); const r=await S.provider.write(ETRON_FILE,{},EW.rev); EW.cfg=null; EW.rev=r.rev; EW.tok=null; show(); toast("Zugang gelöscht"); }catch(e){ toast("Nicht gelöscht: "+(e.message||e)); } };
  $("#ea-test").onclick=async()=>{ const res=$("#ea-res"); res.innerHTML=`<ul class="eatest"><li>… teste</li></ul>`;
    try{ const j=await etronCall("ping"); res.innerHTML=`<ul class="eatest"><li class="ok">✓ Erweiterung aktiv.</li><li class="ok">✓ Anmeldung bei etron erfolgreich.</li><li class="ok">✓ Kunden lesen funktioniert (${j.read} Testdatensatz, Inhalt wird nicht angezeigt).</li>${j.prod==null&&!j.perr?"":j.prod?`<li class="ok">✓ Artikel lesen funktioniert.</li>`:`<li class="bad">✗ Artikel lesen: ${j.perr?esc(j.perr):"etron liefert keinen einzigen Artikel. Der API-Zugang darf vermutlich keine Artikel sehen."}${j.diag?`<br><span class="muted">${esc(j.diag)}</span>`:""}</li>`}</ul>`; }
    catch(e){ res.innerHTML=`<ul class="eatest"><li class="bad">✗ ${esc(e.message||e)}</li></ul>`; } };
  $("#ea-arts").onclick=async()=>{ const res=$("#ea-res"), code=$("#ea-art").value.trim(); if(!code) return toast("Bitte eine Artikelnummer eintragen."); res.innerHTML=`<ul class="eatest"><li>… suche ${esc(code)}</li></ul>`;
    try{ let j; if(artIdOf(code)&&!/[a-z]/i.test(code)){ try{ const h=await etronCall("product_by_id",{id:artIdOf(code)}); j={items:[h],near:{}}; }catch(e){ j=await etronCall("product_find",{codes:[code]}); if(!(j.items||[]).length) throw e; } } else j=await etronCall("product_find",{codes:[code]}); const hit=(j.items||[])[0]; let near=(j.near||{})[code]||[];
      if(!hit&&!near.length){ near=((await etronCall("product_search",{q:code})).items||[]); }
      res.innerHTML=`<ul class="eatest">${hit?`<li class="ok">✓ Gefunden: ${esc(hit.name||"")} (etron-Artikel ${esc(String(hit.id))}${hit.active===false?", archiviert":""})</li>`:`<li class="bad">✗ Keine Artikelnummer „${esc(code)}“.${near.length?" Treffer nach Name oder Teilnummer (zum Verknüpfen oben auf der Produktseite „Artikel in etron suchen“ nutzen):":""}</li>${near.map(p=>`<li>Treffer: ${esc(p.name)}${p.active?"":" (archiviert)"} · Art.-Nr. ${esc(p.code||"-")} · ID ${esc(String(p.id))}</li>`).join("")}`}</ul>`; }
    catch(e){ res.innerHTML=`<ul class="eatest"><li class="bad">✗ ${esc(e.message||e)}</li></ul>`; } };
  $("#ea-log").onclick=()=>{ let a=[]; try{ a=JSON.parse(localStorage.getItem("vb.dlog")||"[]"); }catch(e){} saveFile(`vorbestellungen-log-${today()}.txt`, new Blob([a.join("\r\n")||"(leer)"],{type:"text/plain;charset=utf-8"})); }; }
function bindEtronApi(){ if(!S.desktop) return bindEtronWeb(); const st=$("#ea-st"); if(!st) return; let cur={};
  const load=async()=>{ try{ cur=await (await desk("/api/etron/config")).json(); }catch(e){ cur={}; }
    st.innerHTML = cur.set ? `Zugang gespeichert (Key …${esc(cur.keyTail||"")}${cur.savedAt?", "+esc(cur.savedAt):""}${cur.savedBy?" von "+esc(cur.savedBy):""}). Key/Secret leer lassen = unverändert.` : "Noch kein Zugang gespeichert.";
    if(cur.url) $("#ea-url").value=cur.url; $("#ea-key").placeholder=cur.set?"gespeichert":""; $("#ea-sec").placeholder=cur.set?"gespeichert":""; };
  load();
  $("#ea-save").onclick=async()=>{ if(needStaff()) return; const url=$("#ea-url").value.trim(), key=$("#ea-key").value.trim(), secret=$("#ea-sec").value.trim();
    if(!/^(https:\/\/|http:\/\/127\.0\.0\.1:)/.test(url||cur.url||"")) return toast("Bitte die etron-Adresse mit https:// eintragen.");
    if(!cur.set&&(!key||!secret)) return toast("Bitte Client Key und Client Secret eintragen.");
    const r=await desk("/api/etron/config",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({url,key,secret,savedAt:new Date().toLocaleString("de-AT"),savedBy:staff()})});
    if(!r.ok){ let j={}; try{ j=await r.json(); }catch(e){} return toast("Nicht gespeichert: "+(j.error||r.status)); }
    $("#ea-key").value=""; $("#ea-sec").value=""; toast("etron-Zugang gespeichert"); load(); };
  $("#ea-del").onclick=async()=>{ if(!cur.set) return toast("Es ist kein Zugang gespeichert."); await desk("/api/etron/config",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({delete:true})}); toast("Zugang gelöscht"); load(); };
  $("#ea-test").onclick=async()=>{ const res=$("#ea-res"); if(!cur.set) return toast("Bitte zuerst den Zugang speichern.");
    res.innerHTML=`<ul class="eatest"><li>… teste</li></ul>`;
    try{ const j=await etronCall("ping"); res.innerHTML=`<ul class="eatest"><li class="ok">✓ Anmeldung bei etron erfolgreich.</li><li class="ok">✓ Kunden lesen funktioniert (${j.read} Testdatensatz, Inhalt wird nicht angezeigt).</li>${j.prod==null&&!j.perr?"":j.prod?`<li class="ok">✓ Artikel lesen funktioniert.</li>`:`<li class="bad">✗ Artikel lesen: ${j.perr?esc(j.perr):"etron liefert keinen einzigen Artikel. Der API-Zugang darf vermutlich keine Artikel sehen."}${j.diag?`<br><span class="muted">${esc(j.diag)}</span>`:""}</li>`}</ul>`; }
    catch(e){ const auth=e.etron===401||e.etron===400||e.etron===403;
      res.innerHTML=`<ul class="eatest">${!auth&&/HTTP/.test(e.message)&&!/Anmeldung/.test(e.message)?'<li class="ok">✓ Anmeldung bei etron erfolgreich.</li>':""}<li class="bad">✗ ${esc(e.message)}${auth&&/Anmeldung/.test(e.message)?" Client Key/Secret prüfen.":""}</li></ul>`; } }; }

// ---------- Übernahme aus dem alten System (Web-App mit Dropbox-App-Ordner) ins Programm
// Abgleich: gleiche ID = derselbe Eintrag (neuerer Stand gewinnt). Bei paralleler Nutzung können dieselben Dinge
// aber in beiden Systemen getrennt angelegt worden sein (andere ID). Eindeutige Fälle werden zusammengelegt,
// unklare als mögliche Dubletten gemeldet.
const IMPORT_COLS = ["products","customers","orders","templates","staff","config","games"];
function snapshot(o){ const s={}; for(const c of IMPORT_COLS){ s[c]={}; for(const [id,r] of Object.entries(o?.[c]||{})) s[c][id]=stable(r); } return s; }
const digitsOnly = t => String(t||"").replace(/\D/g,"").replace(/^(00|0)?43/,"").replace(/^0/,"");
async function dedupeAfterImport(before, src){
  const st={ cols:{}, newTotal:0, updTotal:0, prodMerged:0, custMerged:0, orderDup:0, dupes:0 };
  const after=S.doc.obj;
  for(const c of IMPORT_COLS){ const x={neu:0,abgeglichen:0,gleich:0};
    for(const id of Object.keys(src?.[c]||{})){ const r=after?.[c]?.[id]; if(!r||r.deleted) continue;
      if(!(id in before[c])) x.neu++; else if(before[c][id]!==stable(r)) x.abgeglichen++; else x.gleich++; }
    st.cols[c]=x; st.newTotal+=x.neu; st.updTotal+=x.abgeglichen; }
  const isNew=(c,id)=>!(id in before[c]);
  // Produkte: gleicher Name und gleiches Spiel -> zusammenlegen
  for(const p of Object.values(S.products).filter(p=>isNew("products",p.id))){
    const x=Object.values(S.products).find(q=>q.id!==p.id && !isNew("products",q.id) && q.name.trim().toLowerCase()===p.name.trim().toLowerCase() && gameOf(q)===gameOf(p)); if(!x) continue;
    for(const o of Object.values(S.orders)){ if(o.productId===p.id) await write("orders",o.id,{productId:x.id});
      else if((o.choices||[]).includes(p.id)) await write("orders",o.id,{choices:[...new Set(o.choices.map(c=>c===p.id?x.id:c))]}); }
    const pt={}; for(const f of ["articleNo","etronArtId","etronUrl","msgName","series","release","unit","packSize","received","supplierOrdered","supplierConfirmed"]) if((x[f]==null||x[f]==="")&&p[f]!=null&&p[f]!=="") pt[f]=p[f];
    if(Object.keys(pt).length) await write("products",x.id,pt);
    await write("products",p.id,null,"delete"); st.prodMerged++; pull(); }
  // Kunden: gleicher Vor-/Nachname (auch vertauscht), Telefon passt (gleich oder eines leer), etron-Nr. widerspricht nicht
  for(const c of Object.values(S.customers).filter(c=>isNew("customers",c.id))){
    const tc=digitsOnly(contactFields(c).tel), np=nameParts(c);
    const x=Object.values(S.customers).find(q=>{ if(q.id===c.id||isNew("customers",q.id)) return false; const a=norm(q.name);
      if(a!==norm(np.first+" "+np.last) && a!==norm(np.last+" "+np.first)) return false;
      const tq=digitsOnly(contactFields(q).tel); if(tc&&tq&&tc!==tq) return false;
      return !(c.etronId&&q.etronId&&String(c.etronId)!==String(q.etronId)); });
    if(x && await mergeCustomers(c.id,x.id)){ st.custMerged++; pull(); } }
  // Bestellungen: gleicher Kunde, gleiches Produkt, gleiche Menge, gleiches Datum -> doppelt
  const key=o=>[o.customerId,o.productId||"",(o.choices||[]).slice().sort().join("+"),o.qty,o.date||""].join("|");
  const old=new Map(Object.values(S.orders).filter(o=>!isNew("orders",o.id)).map(o=>[key(o),o]));
  for(const o of Object.values(S.orders).filter(o=>isNew("orders",o.id))){ if(old.has(key(o))){ await write("orders",o.id,null,"delete"); st.orderDup++; } }
  pull();
  st.dupes=Object.values(S.customers).filter(c=>isNew("customers",c.id) && dupesOf(c).length).length;
  return st; }
function importReport(st){ const L={products:"Produkte",customers:"Kunden",orders:"Bestellungen",templates:"Vorlagen",staff:"Mitarbeiter",config:"Einstellungen",games:"Spiele"};
  const rows=IMPORT_COLS.filter(c=>st.cols[c]&&(st.cols[c].neu+st.cols[c].abgeglichen+st.cols[c].gleich)).map(c=>`<tr><td>${L[c]}</td><td class="n">${st.cols[c].neu}</td><td class="n">${st.cols[c].abgeglichen}</td><td class="n">${st.cols[c].gleich}</td></tr>`).join("");
  return `<div class="tablebox" style="margin-top:6px"><table><thead><tr><th></th><th class="n">neu</th><th class="n">abgeglichen</th><th class="n">schon gleich</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p>${st.prodMerged?`✓ ${st.prodMerged} doppelt angelegte Produkte (gleicher Name) zusammengelegt. `:""}${st.custMerged?`✓ ${st.custMerged} doppelt angelegte Kunden (gleicher Name, Telefon passt) zusammengeführt. `:""}${st.orderDup?`✓ ${st.orderDup} doppelte Bestellungen (gleicher Kunde, Produkt, Menge, Datum) entfernt. `:""}</p>
    ${st.dupes?`<div class="note">${st.dupes} neu übernommene Kunden sehen anderen Kunden ähnlich. Bitte unter <a href="#dubletten">Dubletten</a> prüfen.</div>`:`<p class="ok">Keine weiteren möglichen Dubletten.</p>`}`; }
function migratePanel(){
  return `<div class="panel"><h2>Daten aus dem alten System übernehmen</h2>
    <p class="muted">Übernimmt alle Produkte, Kunden, Bestellungen, Vorlagen, Mitarbeiter, Einstellungen und das Protokoll aus dem bisherigen Dropbox-App-Ordner (<span class="mono">Dropbox\\Apps\\…</span>) in den Ordner dieses Programms. Vorher wird eine Sicherung angelegt. Vorhandene Daten werden nicht gelöscht, sondern abgeglichen: gleiche Einträge werden zusammengeführt (der neuere Stand gewinnt), doppelt angelegte Produkte, Kunden und Bestellungen werden erkannt. Die Übernahme kann beliebig oft wiederholt werden, z. B. solange die Web-Version parallel läuft. Liegt das Programm schon im alten Ordner, ist nichts zu tun.</p>
    <div id="mg-c" class="muted">Suche alten Ordner …</div>
    <div class="row" style="margin-top:8px"><input id="mg-p" placeholder="oder Ordner von Hand: C:\\Users\\…\\Dropbox\\Apps\\…" style="flex:1 1 360px"><button id="mg-go" class="pri">Übernehmen</button></div>
    <div id="mg-r">${S.lastImport?`<p><b>Ergebnis der letzten Übernahme:</b></p>`+importReport(S.lastImport):""}</div></div>`; }
function bindMigrate(){ const c=$("#mg-c"); if(!c) return;
  desk("/api/migrate/candidates").then(r=>r.json()).then(list=>{
    if(!list.length){ c.innerHTML="Kein alter Ordner mit <span class=\"mono\">vorbestellungen.json</span> gefunden. Bitte den Ordner unten von Hand eintragen."; return; }
    c.innerHTML=`Gefunden: ${list.map((x,i)=>`<label class="row" style="gap:6px"><input type="radio" name="mg" value="${esc(x.folder)}" ${i?"":"checked"}> <span class="mono">${esc(x.folder)}</span> <span class="muted">(zuletzt geändert ${esc(x.modified)}, ${x.logs} Protokollmonate)</span></label>`).join("")}`;
  }).catch(()=>{ c.textContent="Suche nicht möglich."; });
  $("#mg-go").onclick=async()=>{ if(needStaff()) return; const src=$("#mg-p").value.trim()||document.querySelector('input[name=mg]:checked')?.value; const out=$("#mg-r");
    if(!src) return toast("Bitte einen Ordner wählen oder eintragen.");
    const b=$("#mg-go"); b.disabled=true; const say=(t,cls="")=>{ out.innerHTML+=`<p class="${cls}">${t}</p>`; };
    out.innerHTML="";
    try{
      const q="src="+encodeURIComponent(src);
      const lr=await desk("/api/migrate/list?"+q); const files=await lr.json(); if(!lr.ok) throw new Error(files.error||lr.status);
      const bk=await (await desk("/api/backup",{method:"POST"})).json(); if(bk.error) throw new Error("Sicherung fehlgeschlagen: "+bk.error);
      say(`✓ Sicherung angelegt: <span class="mono">${esc(bk.folder)}</span> (${bk.files} Dateien)`,"ok");
      let n=0, stats=null;
      for(const f of files){
        const sr=await desk("/api/migrate/read?"+q+"&path="+encodeURIComponent(f)); if(!sr.ok) continue; const srcObj=JSON.parse(await sr.text());
        if(f==="vorbestellungen.json"){ await S.doc.sync(); const before=snapshot(S.doc.obj);
          S.doc.update(o=>{ const m=merge(o,srcObj); for(const k of Object.keys(o)) delete o[k]; Object.assign(o,m); }); pull();
          stats=await dedupeAfterImport(before, srcObj); await S.doc.sync(); }
        else { for(let t=0;t<5;t++){ const cur=await S.provider.read(f); const m=cur?merge(cur.data,srcObj):srcObj; try{ await S.provider.write(f,m,cur?cur.rev:null); break; }catch(e){ if(!e.conflict) throw e; } } }
        n++;
      }
      say(`✓ ${n} Dateien übernommen (Daten und ${n-1} Protokollmonate). Anzahl jetzt: ${Object.keys(S.products).length} Produkte, ${Object.keys(S.customers).length} Kunden, ${Object.keys(S.orders).length} Bestellungen.`,"ok");
      if(stats) say(importReport(stats),"");
      say(`Bitte kurz prüfen. Die Web-Version arbeitet weiter mit dem alten Ordner; neue Einträge dort kann man jederzeit erneut übernehmen.`,"muted");
      dlog("INFO",`Übernahme: ${n} Dateien, Sicherung ${bk.folder}${stats?`, neu ${stats.newTotal}, abgeglichen ${stats.updTotal}, Produkte zusammengelegt ${stats.prodMerged}, Kunden zusammengeführt ${stats.custMerged}, doppelte Bestellungen ${stats.orderDup}, mögliche Dubletten ${stats.dupes}`:""}`);
      S.log=null; S.logP=null; S.lastImport=stats; toast(`Übernahme fertig: ${stats?stats.newTotal+" neu, "+stats.updTotal+" abgeglichen, ":""}${stats?.dupes?stats.dupes+" mögliche Dubletten, ":""}Sicherung in ${bk.folder}`,8000); pull(); render(); }
    catch(e){ dlog("ERROR","Übernahme fehlgeschlagen: "+(e.message||e)); say("✗ "+esc(e.message||e),"bad"); }
    b.disabled=false; }; }

function gamesPanel(){
  const cnt={}; Object.values(S.products).forEach(p=>{ const g=gameOf(p); cnt[g]=(cnt[g]||0)+1; });
  return `<div class="panel"><h2>Spielsysteme</h2>
    <p class="muted">Erscheinen oben im Umschalter und bei der Spiel-Auswahl der Produkte. „${NO_GAME}“ ist immer wählbar, z. B. für Zubehör. Löschen geht nur, wenn kein Produkt mehr dazu gehört.</p>
    <div class="row">${games().map(g=>`<span class="pill" style="background:var(--surface2);padding:4px 6px 4px 10px">${esc(g)} <span class="muted">(${cnt[g]||0})</span> <button class="sm" data-gdel="${esc(g)}" title="Löschen" ${cnt[g]?"disabled":""}>✕</button></span>`).join("")}</div>
    <form class="row" id="gnew"><input id="gnn" placeholder="Neues Spielsystem, z. B. Lorcana" style="flex:1 1 220px" required><button class="pri">Anlegen</button></form></div>`;
}
function bindGames(){
  const f=$("#gnew"); if(f) f.onsubmit=async e=>{ e.preventDefault(); const n=$("#gnn").value.trim().replace(/\s+/g," "); if(!n) return;
    if(n.toLowerCase()===NO_GAME.toLowerCase()||n.toLowerCase()==="alle") return toast("Dieser Name ist reserviert.");
    const ex=games().find(g=>g.toLowerCase()===n.toLowerCase()); if(ex) return toast(`„${ex}“ gibt es schon.`);
    if(await write("games",gameId(n),{id:gameId(n),name:n,hidden:false,createdAt:now()},"set")) toast(`„${n}“ angelegt`); };
  app.querySelectorAll("[data-gdel]").forEach(b=>b.onclick=()=>{ const n=b.dataset.gdel;
    if(Object.values(S.products).some(p=>gameOf(p)===n)) return toast("Es gibt noch Produkte zu diesem Spiel.");
    b.outerHTML=`<button class="sm danger" id="gdok">Wirklich löschen?</button>`;
    $("#gdok").onclick=()=>{ if(BASE_GAMES.includes(n)) write("games",gameId(n),{id:gameId(n),name:n,hidden:true},"set"); else write("games",gameId(n),{},"delete"); if(S.game===n){ S.game="Alle"; store("game","Alle"); } }; });
}
function staffPanel(){
  const list=Object.values(S.staff||{}).sort((a,b)=>a.kuerzel.localeCompare(b.kuerzel));
  return `<div class="panel"><h2>Mitarbeiter</h2>
    <p class="muted">Das Kürzel steht intern (Bestellungen, Protokoll), der Vorname wird in Kundennachrichten für {Mitarbeiter} eingesetzt. Sobald Mitarbeiter angelegt sind, funktionieren nur noch diese Kürzel. Wer eine PIN hat, muss sie beim Anmelden eingeben und bleibt dafür auf diesem PC angemeldet (kein Abmelden nach 30 Minuten), bis er sich abmeldet oder jemand anderer seinen Namen anklickt. Ohne PIN wie bisher: Abmelden nach 30 Minuten ohne Eingabe.</p>
    ${list.length?`<div class="tablebox"><table><thead><tr><th>Kürzel</th><th>Vorname (für Nachrichten)</th><th>PIN</th><th>Rechte</th><th></th></tr></thead><tbody>${list.map(m=>{ const adm=isAdmin(), own=m.kuerzel===staff(), chef=m.kuerzel==="TU";
      return `<tr><td><b>${esc(m.kuerzel)}</b></td><td><input id="sn-${m.id}" value="${esc(m.name||"")}"></td><td class="nowrap">${adm||(own&&chef)?(m.pin?`🔒 gesetzt <button class="sm" data-spin="${m.id}">Ändern</button>`:`<button class="sm" data-spin="${m.id}">PIN festlegen</button>`):(m.pin?"🔒 gesetzt":"–")}</td>
      <td>${chef?`<span class="muted">alle (mit PIN)</span>`:RIGHTS.map(([k,lab,tip])=>`<label class="nowrap" title="${esc(tip)}" style="margin-right:10px"><input type="checkbox" data-sright="${esc(m.id)}|${k}" ${m.rights?.[k]?"checked":""} ${adm?"":"disabled"}> ${esc(lab)}</label>`).join(" ")}</td>
      <td class="nowrap"><button class="sm" data-ssave="${m.id}">Speichern</button>${adm&&!chef?` <button class="sm danger" data-sdel="${m.id}">Löschen</button>`:""}</td></tr>`; }).join("")}</tbody></table></div>${isAdmin()?"":`<p class="muted">Rechte vergeben, PINs festlegen und Mitarbeiter löschen kann nur Tommy (TU, mit PIN angemeldet).</p>`}`:`<p>Noch keine Mitarbeiter angelegt.</p>`}
    <form class="row" id="snew"><input id="snk" maxlength="4" placeholder="Kürzel, z. B. TT" style="width:140px;text-transform:uppercase" required><input id="snn" placeholder="Vorname, z. B. Tommy" style="flex:1 1 200px" required><button class="pri">Mitarbeiter anlegen</button></form></div>`;
}
function bindStaff(){
  const f=$("#snew"); if(f) f.onsubmit=async e=>{ e.preventDefault(); const k=$("#snk").value.toUpperCase().trim(), n=$("#snn").value.trim(); if(!k||!n) return;
    if(staffRec(k)) return toast(`Kürzel „${k}“ gibt es schon.`);
    if(k==="TU"&&Object.keys(S.staff||{}).length&&!isAdmin()) return toast("Das Kürzel TU legt nur Tommy an.");
    if(await write("staff","s-"+k,{id:"s-"+k,kuerzel:k,name:n},"set")){ toast(`${n} (${k}) angelegt`); if(!staff()){ setStaff(k); } } };
  app.querySelectorAll("[data-ssave]").forEach(b=>b.onclick=()=>{ const id=b.dataset.ssave; const n=$("#sn-"+id).value.trim(); if(!n) return toast("Vorname fehlt."); write("staff",id,{name:n}).then(ok=>ok&&toast("Gespeichert")); });
  app.querySelectorAll("[data-spin]").forEach(b=>b.onclick=()=>{ const id=b.dataset.spin, m=S.staff[id]; if(!m) return; if(!isAdmin()&&!(m.kuerzel==="TU"&&staff()==="TU")) return toast("PINs vergibt nur Tommy (TU, mit PIN)."); const cell=b.parentElement;
    cell.innerHTML=`${m.pin?`<input id="sp-old" type="password" inputmode="numeric" autocomplete="off" maxlength="12" placeholder="alte PIN" style="width:90px"> `:""}<input id="sp-new" type="password" inputmode="numeric" autocomplete="new-password" maxlength="12" placeholder="${m.pin?"neue PIN (leer = entfernen)":"neue PIN"}" style="width:${m.pin?170:110}px"> <button class="sm pri" id="sp-ok">OK</button>`;
    $("#sp-ok").onclick=async()=>{ const nv=$("#sp-new").value.trim();
      if(m.pin && await pinHash(m.id,$("#sp-old").value.trim())!==m.pin) return toast("Alte PIN falsch.");
      if(!nv && !m.pin) return toast("Bitte eine PIN eingeben.");
      if(nv && !/^\d{4,12}$/.test(nv)) return toast("PIN: 4 bis 12 Ziffern.");
      if(await write("staff",id,{pin:nv?await pinHash(m.id,nv):null})){ if(!nv && keepK()===m.kuerzel) try{ localStorage.removeItem(KEEP); }catch(e){} if(nv && staff()===m.kuerzel) setStaff(m.kuerzel,true); toast(nv?"PIN gespeichert":"PIN entfernt"); } }; });
  app.querySelectorAll("[data-sright]").forEach(cb=>cb.onchange=async()=>{ if(!isAdmin()){ cb.checked=!cb.checked; return toast("Rechte vergeben kann nur Tommy (TU, mit PIN)."); }
    const [id,k]=cb.dataset.sright.split("|"), m=S.staff?.[id]; if(!m) return; const r={}; app.querySelectorAll(`[data-sright^="${CSS.escape(id)}|"]`).forEach(x=>{ r[x.dataset.sright.split("|")[1]]=x.checked; x.disabled=true; });
    const ok=await write("staff",id,{rights:r}); app.querySelectorAll(`[data-sright^="${CSS.escape(id)}|"]`).forEach(x=>x.disabled=false);
    if(ok){ toast(`${m.name||m.kuerzel}: „${RIGHTS.find(x=>x[0]===k)?.[1]||k}“ ${cb.checked?"freigeschaltet":"entzogen"}`); betaNav(); } else cb.checked=!cb.checked; });
  app.querySelectorAll("[data-sdel]").forEach(b=>b.onclick=()=>{ if(!isAdmin()) return toast("Löschen kann nur Tommy (TU, mit PIN)."); const id=b.dataset.sdel; b.outerHTML=`<button class="sm danger" id="sdok-${id}">Wirklich löschen?</button>`; $("#sdok-"+id).onclick=()=>write("staff",id,{},"delete"); });
}
function templatesPanel(){
  return `<div class="panel"><h2>Nachrichtenvorlagen</h2>
    <p class="muted">Platzhalter: {Vorname} {Nachname} {Name} {Spiel} {Produkt} {Stück} {Bestellt} {Teillieferung} {Releasetag} {Preis} {Gesamtpreis} {Tag} {Mitarbeiter} {Datum}. {Stück} ist die zugeteilte Stückzahl (ohne Zuteilung die bestellte Menge; {Menge} geht weiterhin), {Bestellt} die bestellte Menge, z. B. „{Stück} von {Bestellt} Stück“. {Releasetag} ist das Release-Datum des Produkts (für die Vorlage „Releaseinfo“). {Preis} ist der Stückpreis aus den Produktdaten, {Gesamtpreis} Stückpreis mal {Stück}. {Teillieferung} ergibt nur bei weniger als bestellt den Satz „Leider konnten wir nur 1 von 2 bestellten Stück für dich reservieren.“, sonst bleibt es leer. {Mitarbeiter} ist der Vorname aus der Mitarbeiterliste. {Spiel} kommt automatisch vom Produkt (z. B. Pokémon), {Tag} ist das Abholdatum (Standard heute, im Nachrichtenfenster änderbar). Die Vorlagen gelten für alle Geräte.</p>
    ${templates().map(t=>`<div class="panel" style="gap:8px"><div class="row"><input id="tn-${t.id}" value="${esc(t.name)}" style="flex:1 1 200px"><button class="sm" data-tsave="${t.id}">Speichern</button><button class="sm danger" data-tdel="${t.id}">Löschen</button></div>
      <textarea id="tt-${t.id}" rows="7" style="width:100%">${esc(t.text)}</textarea></div>`).join("")}
    <div class="row"><button id="tnew">Neue Vorlage</button></div></div>`;
}
function bindTemplates(){
  app.querySelectorAll("[data-tsave]").forEach(b=>b.onclick=()=>{ const id=b.dataset.tsave; const name=$("#tn-"+id).value.trim()||"Vorlage";
    write("templates",id,{id,name,text:$("#tt-"+id).value, order:templates().findIndex(t=>t.id===id)},"set").then(ok=>ok&&toast("Vorlage gespeichert")); });
  app.querySelectorAll("[data-tdel]").forEach(b=>b.onclick=()=>{ const id=b.dataset.tdel; b.outerHTML=`<button class="sm danger" id="tdok-${id}">Wirklich löschen?</button>`;
    $("#tdok-"+id).onclick=()=>{ if(DEFAULT_TEMPLATES.some(t=>t.id===id)) write("templates",id,{id,name:"(gelöscht)",text:"",hidden:true},"set"); else write("templates",id,{},"delete"); }; });
  const n=$("#tnew"); if(n) n.onclick=()=>{ const id=newId("t"); write("templates",id,{id,name:"Neue Vorlage",text:"Hallo {Vorname},\n\n\nLiebe Grüße\nHive Games\n{Mitarbeiter}",order:99},"set"); };
}

// ---------- Zuteilung löschen: eine „egal welches“-Bestellung wird wieder frei (nicht an ein Produkt gebunden, Status Offen)
const isResolvedFlex = o => !!(o && o.productId && (o.choices||[]).length>1 && !LOCKED.has(o.status));
const unflex = o => ({ productId:null, alloc:null, comment:(o.comment||"").split(" · ").filter(x=>!x.startsWith("war: ")).join(" · ") });
// Reparatur (vb-v280): „egal welches“ mit Zuteilung, aber ohne Produkt (vor vb-v280 auf der Produktseite eingetragen) → diesem Produkt zuordnen
const flexStuck = pid => flexOf(pid).filter(o=>(o.alloc||0)>0&&o.status!=="Storniert");
function flexFixHtml(pid){ const L=flexStuck(pid); if(!L.length) return ""; return `<div class="note bad" style="margin-top:8px"><b>${L.length} „egal welches“-Bestellungen haben eine Zuteilung (${L.reduce((t,o)=>t+o.alloc,0)} Stk.), sind aber noch keinem Produkt zugeordnet.</b> Darum zählen sie nicht als zugeteilt („frei“ ist zu hoch) und fehlen im etron-Export. Nur klicken, wenn sie auf dieser Seite zugeteilt wurden. <button class="sm pri" id="flexfix" ${S.canWrite?"":"disabled"}>Alle ${esc(S.products[pid]?.name||"")} zuordnen</button></div>`; }
function bindFlexFix(pid){ const b=$("#flexfix"); if(!b) return; b.onclick=async()=>{ if(needStaff()) return; b.disabled=true; const L=flexStuck(pid);
  await pool(L,o=>S.db.collection("orders").doc(o.id).update({productId:pid,comment:[o.comment,`war: ${orderLabel(o)}`].filter(Boolean).join(" · ")})); dlog("INFO",`${L.length} „egal welches“ mit Zuteilung Produkt ${pid} zugeordnet`); toast(`${L.length} Bestellungen zugeordnet`); render(); }; }
function saveAlloc(id, v){ const o=S.orders[id]; if(!o) return;
  if(!(v>0) && isResolvedFlex(o)) return write("orders",id,{...unflex(o), status:(o.status==="Zugeteilt"||o.status==="Warteliste")?"Offen":o.status}).then(ok=>ok&&toast("Zuteilung gelöscht: wieder „egal welches“, Status Offen"));
  const patch={alloc:v}; if(!(v>0) && o.status==="Zugeteilt") patch.status="Offen";
  // „egal welches“ auf der Produktseite zugeteilt (vb-v280): Bestellung gehört ab jetzt zu diesem Produkt, sonst zählt sie weder als zugeteilt noch kommt sie in den etron-Export
  const hp=(location.hash.match(/^#produkt-(.+)$/)||[])[1]; if(v>0 && !o.productId && hp && S.products[hp] && (o.choices||[]).includes(hp)) Object.assign(patch,{productId:hp,comment:[o.comment,`war: ${orderLabel(o)}`].filter(Boolean).join(" · ")});
  return write("orders",id,patch).then(ok=>ok&&toast(patch.status?"Zuteilung gelöscht, Status wieder Offen":"Gespeichert")); }

// ---------- Nach der Zuteilung: alle offenen Bestellungen ohne Zuteilung auf einmal auf Warteliste
function bindRest(getOrders){ const b=$("#rest"); if(!b) return;
  b.onclick=()=>{ const list=getOrders().filter(o=>o.status==="Offen"&&!((o.alloc||0)>0)); if(!list.length) return toast("Keine offene Bestellung ohne Zuteilung.");
    if(needStaff()) return;
    b.outerHTML=`<button id="restok" class="danger">${list.length} Bestellung${list.length===1?"":"en"} auf Warteliste setzen?</button>`;
    $("#restok").onclick=async()=>{ const n=await pool(list,o=>S.db.collection("orders").doc(o.id).update({status:"Warteliste"})); toast(`${n} auf Warteliste gesetzt`); render(); }; }; }

// ---------- Stornieren: frei gewordene Ware einem anderen Kunden geben
async function cancelOrders(ids){
  const before = ids.map(id=>({...S.orders[id]})).filter(o=>o.id);
  await pool(ids, id=>S.db.collection("orders").doc(id).update({status:"Storniert",alloc:null}));
  toast("Storniert");
  const freed = {}; for (const o of before){ const pid=o.productId; if(pid) freed[pid]=(freed[pid]||0)+(o.alloc||0); }
  for (const [pid,n] of Object.entries(freed)) await reassignDialog(pid, n, before.map(o=>o.customerId));
}
function candidates(pid, exclude){
  return [...ordersOf(pid), ...flexOf(pid)].filter(o=>!exclude.includes(o.customerId) && (o.qty||0)>0 &&
    (o.status==="Warteliste" || ((o.status==="Offen"||o.status==="Zugeteilt") && (o.alloc||0)<o.qty))).sort(sortOrders);
}
function reassignDialog(pid, freed, exclude){
  return new Promise(done=>{
    const p=S.products[pid]; if(!p) return done();
    let left=freed;
    const box=document.createElement("div"); box.className="modal"; document.body.appendChild(box);
    const close=()=>{ box.remove(); done(); };
    const draw=()=>{ const cs=candidates(pid, exclude).filter(o=>left>0||o.status==="Warteliste");
      if (!cs.length && left<=0) return close();
      box.innerHTML=`<div class="panel modal-card" role="dialog" aria-modal="true" aria-labelledby="mh">
        <h2 id="mh">${left>0?`${left} Stück ${esc(p.name)} sind jetzt frei`:`${esc(p.name)}: Bestellung storniert`}</h2>
        <p class="muted">${left>0?"Soll die Ware einem anderen Kunden zugeteilt werden? Reihenfolge nach Bestelldatum.":"Es war noch nichts zugeteilt. Soll jemand von der Warteliste nachrücken?"}</p>
        ${cs.length?`<div class="tablebox scroll" style="max-height:50vh"><table><thead><tr><th>Kunde</th><th>Wunsch</th><th class="n">Bestellt</th><th class="n">Zugeteilt</th><th>Status</th><th></th></tr></thead><tbody>
        ${cs.map(o=>{const miss=o.qty-(o.alloc||0); const give=Math.min(left,miss);
          return `<tr><td>${esc(S.customers[o.customerId]?.name||"?")}</td><td>${o.productId?"nur dieses":"egal welches"}</td><td class="n">${o.qty}</td><td class="n">${o.alloc||0}</td><td>${pill(o.status)}</td>
          <td class="n">${left>0?`<button class="sm pri" data-give="${o.id}" data-n="${give}">${give} zuteilen</button>`:`<button class="sm" data-up="${o.id}">Nachrücken</button>`}</td></tr>`}).join("")}
        </tbody></table></div>`:`<p>Kein anderer Kunde wartet auf dieses Produkt.</p>`}
        <div class="row"><button id="m-no">${left>0?"Nicht neu zuteilen (bleibt frei)":"Schließen"}</button></div></div>`;
      box.querySelector("#m-no").onclick=close;
      box.querySelectorAll("[data-give]").forEach(b=>b.onclick=async()=>{ const o=S.orders[b.dataset.give]; const n=+b.dataset.n; b.disabled=true;
        const pt={alloc:(o.alloc||0)+n}; if(!o.productId){ pt.productId=pid; pt.comment=[o.comment,`war: ${orderLabel(o)}`].filter(Boolean).join(" · "); }
        if(o.status==="Warteliste"){ pt.status=isEt(o)?"Auftrag angelegt":"Offen"; if(isEt(o)) pt.comment=[pt.comment||o.comment,`+${n} nachgeteilt: Menge im etron-Auftrag anpassen`].filter(Boolean).join(" · "); }
        await write("orders",o.id,pt); left-=n; toast(`${n} Stück an ${S.customers[o.customerId]?.name||"Kunde"}`); if(left<=0) close(); else draw(); });
      box.querySelectorAll("[data-up]").forEach(b=>b.onclick=async()=>{ await write("orders",b.dataset.up,{status:"Offen"}); toast("Von der Warteliste nachgerückt"); draw(); });
    };
    draw();
  });
}

function orderForm(k, pid, cid, only){
  const prods = Object.values(S.products).filter(p=>!p.archived && (only ? only.includes(p.id) : inGame(p))).sort((a,b)=>gameOf(a).localeCompare(gameOf(b))||a.name.localeCompare(b.name));
  const sib = pid ? siblings(S.products[pid]) : only ? only.map(id=>S.products[id]).filter(Boolean) : [];
  const multi = sib.length>1;
  return `<div class="panel"><h2>Neue Bestellung erfassen</h2>
  <form class="form" id="${k}-f" ${multi?`data-multi="${sib.map(x=>x.id).join(",")}"`:""}>
    ${pid||multi?"":`<label class="wide">Produkt<select id="${k}-p" required><option value="">Produkt wählen</option>${prods.map(p=>`<option value="${p.id}">${S.game==="Alle"?esc(gameOf(p))+" · ":""}${esc(p.name)}</option>`).join("")}</select></label>`}
    ${cid?"":custPicker(k)}
    <label class="wide" id="${k}-ml" hidden>Bei dieser Serie<select id="${k}-m"></select></label>
    ${multi?sib.map(x=>`<label>${esc(x.name)} (Stück)<input type="number" min="0" data-mq="${x.id}" class="mq"></label>`).join("")+`<label title="Kunde will eines davon, egal welches. Die Zuteilung entscheidet.">egal welches (Stück)<input id="${k}-qany" type="number" min="0" class="mq"></label>`
      :`<label>Menge (Stück)<input id="${k}-q" type="number" min="1" required></label>`}
    <label>Bestelldatum<input id="${k}-d" type="date" value="${today()}"></label>
    <label class="wide">Kommentar<input id="${k}-k" placeholder="z. B. 1 Case = 12 Stück"></label>
    <label><span>&nbsp;</span><select id="${k}-s"><option>Offen</option><option>Warteliste</option></select></label>
    <button class="pri" ${S.canWrite?"":"disabled"}>Speichern</button>
  </form><div id="${k}-hint"></div><div id="${k}-ncbox"></div>
  <p class="muted">Nachbestellung = neue Zeile mit der zusätzlichen Menge. Cases vorher in Stück umrechnen.</p></div>`;
}
// mode: one = nur dieses Produkt, any = egal welches der Serie, all = je eine Bestellung pro Produkt der Serie
async function saveOrder(o, mode, sib){
  if (mode==="any") return write("orders",newId("o"),{...o,productId:null,choices:sib},"set");
  if (mode==="all"){ const pair=newId("g"); let ok=true; for(const id of sib) ok = await write("orders",newId("o"),{...o,productId:id,pairId:pair},"set") && ok; return ok; }
  return write("orders",newId("o"),o,"set");
}
// ---------- Kunden: auswählen und gezielt neu anlegen (keine automatischen Neuanlagen mehr)
const digits = t => String(t||"").replace(/\D/g,"").replace(/^(00|0)?43/,"").replace(/^0/,"");
function custLabel(c){ const t=contactFields(c).tel; return `${esc(c.name)}${t?` <span class="muted">${esc(t)}</span>`:""}${c.etronId?` <span class="muted">· Nr. ${esc(c.etronId)}</span>`:""}`; }
function custPicker(k){ const sel=S.pick?.[k] && S.customers[S.pick[k]];
  return `<label class="wide" id="${k}-cpl">Kunde${sel?`<span class="row" style="gap:8px;flex-wrap:nowrap"><span class="picked">${custLabel(sel)}</span><button type="button" class="sm" id="${k}-cx">Anderen wählen</button></span>`
    :`<span class="row" style="gap:6px;flex-wrap:nowrap"><input id="${k}-cq" autocomplete="off" placeholder="Kunde suchen: Vor- oder Nachname, Telefon, etron-Nr." style="flex:1"><button type="button" class="sm" id="${k}-nc">+ Neuer Kunde</button></span>`}</label>`; }
function custFind(q){ q=(q||"").trim(); if(q.length<2) return []; const dq=digits(q);
  return Object.values(S.customers).filter(c=>nameMatch(q,c) || (dq.length>=4 && digits(contactFields(c).tel).includes(dq)) || String(c.etronId||"")===q).sort((a,b)=>a.name.localeCompare(b.name)).slice(0,10); }
function custSimilar(fn, ln, tel){ const n=(fn+" "+ln).trim(); const dt=digits(tel);
  return Object.values(S.customers).filter(c=>(n && similar(c.name,n)) || (ln && fn && norm(nameParts(c).last)===norm(ln) && (()=>{ const a=norm(nameParts(c).first), b=norm(fn); return a===b || (b.length>=4&&a.startsWith(b)) || (a.length>=4&&b.startsWith(a)); })()) || (fn && ln && norm(nameParts(c).first)===norm(ln) && norm(nameParts(c).last)===norm(fn)) || (dt.length>=6 && digits(contactFields(c).tel)===dt)).slice(0,8); }
function custNewForm(k, pre){ const [fn,...rest]=(pre||"").trim().split(/\s+/);
  return `<div class="panel" id="${k}-nf"><h2>Neuen Kunden anlegen</h2><form class="form" id="${k}-nform">
    <label>Vorname<input id="${k}-nfn" required autocomplete="off" value="${esc(rest.length?fn:"")}"></label>
    <label>Nachname<input id="${k}-nln" required autocomplete="off" value="${esc(rest.length?rest.join(" "):fn||"")}"></label>
    <label>Telefon<input id="${k}-ntel" type="tel" autocomplete="off" placeholder="+43 …"></label>
    <label>E-Mail<input id="${k}-nmail" type="email" autocomplete="off"></label>
    <label>etron-Nr.<input id="${k}-net" autocomplete="off" placeholder="falls bekannt"></label>
    <label class="row muted" style="align-self:end"><input type="checkbox" id="${k}-nwa"> kein WhatsApp</label>
    ${etronOn()?`<label class="row muted" style="align-self:end" id="${k}-necl"><input type="checkbox" id="${k}-nec" checked> auch in etron anlegen</label><label id="${k}-ncl">Land (etron)${countrySel(k+"-ncty")}</label>`:""}
    <button class="pri" id="${k}-nok" ${S.canWrite?"":"disabled"}>Kunden anlegen</button><button type="button" id="${k}-nx">Abbrechen</button>
  </form><div id="${k}-nh"></div>${etronOn()?`<div id="${k}-neh" class="muted"></div>`:""}</div>`; }
// onPick(cid, created) wird mit bestehendem oder neu angelegtem Kunden aufgerufen
function openCustNew(k, box, pre, onPick){ box.innerHTML=custNewForm(k, pre); const v=id=>$("#"+k+"-"+id).value.trim(); let okFor=null;
  const ok=$("#"+k+"-nok"), h=$("#"+k+"-nh");
  const check=()=>{ const fn=v("nfn"), ln=v("nln"), tel=v("ntel"); const key=norm(fn+"|"+ln+"|"+digits(tel));
    const ex=fn&&ln?custByParts(fn,ln):null; const d=custSimilar(fn,ln,tel).filter(c=>c!==ex);
    const btns=list=>list.map(c=>`<button type="button" class="sm" data-cid="${c.id}">${custLabel(c)}</button>`).join(" ");
    if(ex){ h.innerHTML=`<div class="note bad">Diesen Kunden gibt es schon: ${btns([ex])} Bitte den vorhandenen verwenden.</div>`; ok.disabled=true; }
    else if(d.length){ h.innerHTML=`<div class="note">Ähnliche Kunden gibt es schon: ${btns(d)}<br>Ist es einer davon, bitte anklicken. Nur wenn es wirklich jemand anderes ist: „Trotzdem neu anlegen“.</div>`; ok.disabled=!S.canWrite; ok.textContent= okFor===key?"Wirklich neu anlegen":"Trotzdem neu anlegen"; }
    else { h.innerHTML=""; ok.disabled=!S.canWrite; ok.textContent="Kunden anlegen"; }
    h.querySelectorAll("[data-cid]").forEach(b=>b.onclick=()=>{ box.innerHTML=""; onPick(b.dataset.cid,false); });
    return {fn,ln,tel,key,ex,d}; };
  // etron: passende Kunden zeigen (Name/Telefon), Klick übernimmt die etron-Nr.
  let etT=null, etSeq=0; const neh=$("#"+k+"-neh");
  const etUi=()=>{ const has=!!v("net"); const l=$("#"+k+"-necl"); if(l) l.hidden=has; const cl=$("#"+k+"-ncl"); if(cl) cl.hidden=has||!$("#"+k+"-nec")?.checked; };
  const nec=$("#"+k+"-nec"); if(nec) nec.onchange=etUi;
  const etSearch=()=>{ if(!neh) return; clearTimeout(etT); etT=setTimeout(async()=>{ if(!$("#"+k+"-nfn")) return; const fn=v("nfn"), ln=v("nln"), tel=v("ntel"); if(ln.length<2 && tel.replace(/\D/g,"").length<6){ neh.innerHTML=""; return; }
      const my=++etSeq; neh.textContent="Suche in etron …"; try{ const list=await etronFindPartners(fn,ln,tel); if(my!==etSeq) return;
        neh.innerHTML=list.length?`In etron gefunden (anklicken übernimmt die etron-Nr.): ${etronHitsHtml(list)}`:"In etron kein passender Kunde gefunden.";
        neh.querySelectorAll("[data-epid]").forEach(b=>b.onclick=()=>{ const p=list.find(x=>String(x.id)===b.dataset.epid); $("#"+k+"-net").value=p.id; if(!v("ntel")&&etronTel(p)) $("#"+k+"-ntel").value=(p.phone||p.mobile); if(!v("nmail")&&p.email) $("#"+k+"-nmail").value=p.email; etUi(); neh.innerHTML=`✓ etron-Nr. ${p.id} übernommen (${esc(p.name||"")}).`; }); }
      catch(e){ if(my===etSeq) neh.textContent="etron-Suche nicht möglich: "+(e.message||e); } },450); };
  ["nfn","nln","ntel"].forEach(id=>$("#"+k+"-"+id).oninput=()=>{ check(); etSearch(); }); $("#"+k+"-net").oninput=etUi; check(); etSearch();
  $("#"+k+"-nx").onclick=()=>{ box.innerHTML=""; };
  $("#"+k+"-nform").onsubmit=async e=>{ e.preventDefault(); if(needStaff()) return; const r=check(); if(!r.fn||!r.ln) return toast("Bitte Vor- und Nachname eintragen."); if(r.ex) return;
    if(r.d.length && okFor!==r.key){ okFor=r.key; check(); return toast("Bitte die ähnlichen Kunden prüfen, dann nochmal klicken."); }
    const cid=newId("c"); const et=v("net"); const rec={name:r.fn+" "+r.ln,firstName:r.fn,lastName:r.ln,contact:joinContact(r.tel,v("nmail"),null),note:""};
    if(!et && etronOn() && $("#"+k+"-nec")?.checked){ if(!r.tel.trim()&&!v("nmail")) return toast("Für etron bitte Telefon oder E-Mail eintragen (eines ist Pflicht). Oder Haken „auch in etron anlegen“ entfernen.");
      ok.disabled=true; try{ const id=await etronCreatePartner(r.fn,r.ln,r.tel,v("nmail"),$("#"+k+"-ncty")?.value||"AT"); rec.etronId=String(id); toast(`In etron angelegt: Nr. ${id}`); }
      catch(e){ ok.disabled=false; return toast("In etron nicht angelegt: "+(e.message||e)+". Haken „auch in etron anlegen“ entfernen, um nur hier anzulegen."); } }
    if(et) rec.etronId=et; if($("#"+k+"-nwa").checked) rec.noWhatsapp=true; if(r.d.length) rec.notDupes=r.d.map(c=>c.id);
    if(await write("customers",cid,rec,"set")){ toast("Kunde angelegt"); box.innerHTML=""; onPick(cid,true); } };
  $("#"+k+"-nfn").focus(); }
function bindOrderForm(k){
  const f=$("#"+k+"-f"); if(!f) return; const hint=$("#"+k+"-hint"), box=$("#"+k+"-ncbox"); S.pick=S.pick||{};
  const redraw=()=>{ $("#"+k+"-cpl").outerHTML=custPicker(k); bindPicker(); };
  const pick=cid=>{ S.pick[k]=cid; hint.innerHTML=""; box.innerHTML=""; redraw(); (f.querySelector("#"+k+"-q, .mq"))?.focus(); };
  const bindPicker=()=>{ const cq=$("#"+k+"-cq");
  if(cq){ const show=()=>{ const q=cq.value.trim(); if(q.length<2){ hint.innerHTML=""; return; } const r=custFind(q);
      hint.innerHTML=`<div class="note">${r.length?`Kunde wählen: ${r.map(c=>`<button type="button" class="sm" data-cid="${c.id}">${custLabel(c)}</button>`).join(" ")}<br>Nicht dabei? `:`Kein Kunde gefunden. `}<button type="button" class="sm" id="${k}-nc2">+ „${esc(q)}“ als neuen Kunden anlegen</button></div>`;
      hint.querySelectorAll("[data-cid]").forEach(b=>b.onclick=()=>pick(b.dataset.cid));
      $("#"+k+"-nc2").onclick=()=>{ hint.innerHTML=""; openCustNew(k, box, q, pick); }; };
    cq.oninput=show; cq.onkeydown=e=>{ if(e.key==="Enter"){ e.preventDefault(); const b=hint.querySelector("[data-cid]"); if(b) b.click(); } }; }
  $("#"+k+"-nc")?.addEventListener("click",()=>{ hint.innerHTML=""; openCustNew(k, box, cq?.value||"", pick); });
  $("#"+k+"-cx")?.addEventListener("click",()=>{ delete S.pick[k]; redraw(); $("#"+k+"-cq")?.focus(); }); };
  if($("#"+k+"-cpl")) bindPicker();
  const curPid=()=>{ const h=(location.hash||"").slice(1); return h.startsWith("produkt-")?h.slice(8):($("#"+k+"-p")?.value||""); };
  const modeUi=()=>{ const p=S.products[curPid()]; const sib=siblings(p); const ml=$("#"+k+"-ml"); if(!ml) return;
    ml.hidden = sib.length<2; if(sib.length<2) return;
    const others=sib.filter(x=>x.id!==p.id).map(x=>x.name).join(", ");
    $("#"+k+"-m").innerHTML=`<option value="one">nur ${esc(p.name)}</option><option value="any">egal welches: ${esc(sib.map(x=>x.name).join(" oder "))}</option><option value="all">alle: ${esc(p.name)} und ${esc(others)}</option>`; };
  const ps=$("#"+k+"-p"); if(ps) ps.onchange=modeUi; if(!f.dataset.multi) modeUi();
  f.onsubmit=async e=>{ e.preventDefault();
    const h=(location.hash||"").slice(1); const multi=f.dataset.multi?f.dataset.multi.split(","):null;
    const pid=multi?multi[0]:h.startsWith("produkt-")?h.slice(8):$("#"+k+"-p").value; if(!pid) return toast("Bitte Produkt wählen.");
    const mq=multi?[...f.querySelectorAll("[data-mq]")].map(i=>[i.dataset.mq,num(i.value)]).filter(([,q])=>q>0):[]; const qany=multi?num($("#"+k+"-qany").value):null;
    if(multi && !mq.length && !(qany>0)) return toast("Bitte bei mindestens einem Produkt eine Menge eintragen.");
    let cid = h.startsWith("kunde-")?h.slice(6):null;
    if(needStaff()) return;
    if(!cid){ cid=S.pick[k]; if(!cid||!S.customers[cid]) { $("#"+k+"-cq")?.focus(); return toast("Bitte zuerst einen Kunden auswählen oder mit „+ Neuer Kunde“ anlegen."); } }
    const o={productId:pid,customerId:cid,qty:multi?null:num($("#"+k+"-q").value),date:$("#"+k+"-d").value,staff:staff(),status:$("#"+k+"-s").value,alloc:null,comment:$("#"+k+"-k").value.trim(),createdAt:new Date().toISOString()};
    if(multi){ const pair=mq.length>1?newId("g"):undefined; let ok=true;
      for(const [id,q] of mq) ok = await write("orders",newId("o"),{...o,productId:id,qty:q,...(pair?{pairId:pair}:{})},"set") && ok;
      if(qany>0) ok = await write("orders",newId("o"),{...o,productId:null,choices:multi,qty:qany},"set") && ok;
      if(ok){ toast("Bestellung gespeichert"); delete S.pick[k]; render(); } return; }
    const mode=$("#"+k+"-ml")?.hidden===false ? $("#"+k+"-m").value : "one";
    if(await saveOrder(o, mode, siblings(S.products[pid]).map(x=>x.id))){ toast("Bestellung gespeichert"); delete S.pick[k]; render(); }
  };
}

// ---------- Serie: alle Produkte einer Serie in einer Liste, gemeinsame Zuteilung
function seriesSuggest(sib, mode){
  const res = {}; const left = {}; const extra = new Set(); const sk = oneSkip(sib[0], extra); const sv = sk ? servedInfo(sib) : null;
  for (const p of sib){ const m = suggest(p, mode, true, sk); Object.assign(res, m);
    const fixedLocked = ordersOf(p.id).filter(o=>LOCKED.has(o.status)||(sk&&o.status!=="Storniert"&&o.status!=="Warteliste"&&(o.qty||0)>0&&sk(o))).reduce((a,o)=>a+(o.alloc||0),0);
    left[p.id] = Math.max(0,(num(p.received)||0) - fixedLocked) - Object.values(m).reduce((a,b)=>a+b,0);
    if (sv) for (const [id,v] of Object.entries(m)) if (v>0 && S.orders[id]) extra.add(sv.key(S.orders[id].customerId)); }
  const flex = {}; const ids = sib.map(p=>p.id);
  const fl = Object.values(S.orders).filter(o=>!o.productId && o.status==="Offen" && (o.qty||0)>0 && (o.choices||[]).some(c=>ids.includes(c))).sort(sortOrders);
  for (const o of fl){ if(sk?.(o)) continue; const opts=(o.choices||[]).filter(c=>ids.includes(c)&&left[c]>0).sort((a,b)=>left[b]-left[a]); if(!opts.length) continue;
    const pid=opts[0]; const g=Math.min(o.qty,left[pid]); flex[o.id]={pid,n:g}; left[pid]-=g; if(sv) extra.add(sv.key(o.customerId)); }
  return { res, flex, left };
}
function renderSeries(anyPid){
  const p0 = S.products[anyPid]; if(!p0){ app.innerHTML=`<a class="back" href="#produkte">← Produkte</a><div class="empty">Diese Serie gibt es nicht mehr.</div>`; return; }
  const sib = siblings(p0); const ids = sib.map(p=>p.id); const key = "serie:"+seriesOf(p0); const sug = S.sugg[key];
  const all = Object.values(S.orders).filter(o=>ids.includes(o.productId) || (!o.productId && (o.choices||[]).some(c=>ids.includes(c))));
  const fstat = S.fstat||"aktiv";
  // Eine Zeile pro Kunde (Tommy, 25.11.): alle Bestellungen des Kunden in dieser Serie, je Produkt Menge und Zuteilung nebeneinander.
  const rowsMap = new Map();
  for (const o of all.sort(sortOrders)){ const k = o.customerId || o.id; if(!rowsMap.has(k)) rowsMap.set(k, []); rowsMap.get(k).push(o); }
  let rows = [...rowsMap.values()]; const waAll = waGroups(rows.filter(r => nameMatch(S.oq, S.customers[r[0]?.customerId])));
  rows = rows.filter(r => nameMatch(S.oq, S.customers[r[0]?.customerId])).filter(r => fstat==="alle" || (fstat===PICK_OPEN ? r.some(pickOpen) : fstat===MSG_OPEN ? msgOpenType(r) : (fstat==="aktiv" && msgOpen(r)) || r.some(o => fstat==="aktiv" ? isActive(o, sug) : o.status===fstat)));
  rows = sortView(rows, r=>r[0]?.customerId);
  const st = sib.map(p=>({p, s:stats(p)}));
  const hasFlex = all.some(o=>!o.productId);
  const shortN = (()=>{ const w=sib.map(p=>String(p.name||"").split(/\s+/)); let k=0; while(sib.length>1 && w.every(x=>x.length>k+1 && x[k].toLowerCase()===w[0][k].toLowerCase())) k++;
    return w.map((x,i)=>{ const t=x.slice(k).join(" ")||sib[i].name; const code=(t.match(/\b[A-Z]{1,4}-?\d{1,3}[A-Z]?\b/)||[])[0]; return code||(t.length>14?t.slice(0,13)+"…":t); }); })();
  const live = r => r.filter(x=>x.status!=="Storniert").length ? r.filter(x=>x.status!=="Storniert") : r;
  // Kompakt (Tommy, 25.11.): pro Produkt eine schmale Spalte, oben bestellt, darunter zugeteilt. Leeres Feld oben = neue Vorbestellung.
  const sv = x => sug && x!=="" && x!=null ? `<div class="sv" title="Vorschlag">→ ${x}</div>` : "";
  const cell = (r, pid) => { const os = live(r).filter(x=>x.productId===pid); const f = live(r).find(x=>!x.productId && (x.choices||[]).includes(pid)); const cid=r[0].customerId;
    let top, bot, sg="";
    if (!os.length) top = `<input type="number" min="0" class="sq" data-newq="${cid}" data-pid="${pid}" id="sn-${cid}-${pid}" placeholder="+" title="Neue Vorbestellung: Menge eintragen">`;
    else if (os.length===1) top = `<input type="number" min="0" class="sq" data-q="${os[0].id}" id="sq-${os[0].id}" value="${os[0].qty??""}" title="Bestellt">`;
    else top = `<div class="sq" title="${os.length} Bestellungen, einzeln auf der Produktseite änderbar">${os.reduce((t,x)=>t+(x.qty||0),0)}</div>`;
    if (os.length===1) { bot = `<input type="number" min="0" class="sa" data-f="alloc" data-oid="${os[0].id}" id="sa-${os[0].id}" value="${os[0].alloc??""}" title="Zugeteilt (bestellt ${os[0].qty??"?"})">`; sg = sug?.res[os[0].id]??""; }
    else if (os.length>1) { bot = `<div class="sa" title="Zugeteilt">${os.reduce((t,x)=>t+(x.alloc||0),0)||"–"}</div>`; sg = os.reduce((t,x)=>t+(sug?.res[x.id]||0),0)||""; }
    else bot = "";
    if (f) { bot += `<input type="number" min="0" class="sa" data-flex="${f.id}" data-pid="${pid}" id="sf-${f.id}-${pid}" placeholder="egal" title="„egal welches“ diesem Produkt zuteilen">`; if(sug?.flex[f.id]?.pid===pid) sg = (Number(sg)||0)+sug.flex[f.id].n; }
    return `<td class="pc">${top}${bot}${sv(sg)}</td>`; };
  const stSel = r => { const ss=[...new Set(r.map(x=>x.status))]; const one=ss.length===1?ss[0]:null;
    return `<select data-rs id="ss-${r[0].id}" title="${one?"":"Gemischt: "+esc(ss.join(", "))+". Eine Auswahl gilt für alle Bestellungen des Kunden in dieser Serie."}">${one?"":`<option selected disabled>gemischt</option>`}${STATUSES.map(x=>`<option ${x===one?"selected":""}>${x}</option>`).join("")}</select>`; };
  const sugSum = sug ? Object.values(sug.res).reduce((a,b)=>a+b,0)+Object.values(sug.flex).reduce((a,b)=>a+b.n,0) : 0;
  app.innerHTML = `<a class="back" href="#produkte">← Produkte</a>
  <div class="row spread"><div><h1>Serie ${esc(seriesOf(p0))}</h1><p class="sub">${esc(gameOf(p0))} · ${sib.map(p=>`<a class="back" href="#produkt-${p.id}">${esc(p.name)}</a>`).join(" · ")}</p></div>${addVarBtn()}</div><div id="addvbox"></div>${healthHtml(ids)}
  <div class="tablebox"><table><thead><tr><th>Produkt</th><th class="n">nur dieses</th><th class="n">+ egal</th><th class="n">Wareneingang</th><th class="n">Zugeteilt</th><th class="n">Frei</th></tr></thead><tbody>
  ${st.map(({p,s})=>`<tr><td><a href="#produkt-${p.id}">${esc(p.name)}</a></td><td class="n">${s.pre}</td><td class="n">${s.flex||""}</td>
    <td class="n"><input type="number" min="0" data-rec="${p.id}" id="sr-${p.id}" value="${p.received??""}" placeholder="fehlt"></td><td class="n">${s.alloc||""}</td>
    <td class="n" style="${s.over?"color:var(--bad);font-weight:700":""}">${s.free??""}</td></tr>`).join("")}
  </tbody></table></div>
  <div class="panel"><div class="row spread"><h2>Zuteilung für die ganze Serie</h2><div class="row">
    <select id="mode"><option value="prop">Proportional (fair verteilt)</option><option value="fifo" ${S.mode==="fifo"?"selected":""}>Nach Bestelldatum</option></select><label class="row muted" style="gap:4px" title="Zuerst bekommt jeder Kunde 1 Stück (nach Bestelldatum, falls nicht genug für alle da ist), der Rest wird wie gewählt verteilt."><input type="checkbox" id="min1" ${S.min1?"checked":""}> Jeder mind. 1 Stück</label>${one1Box()}
    <button id="sug" ${st.some(x=>x.s.rec==null)?"disabled":""}>Vorschlag berechnen</button>
    ${sug?`<button class="pri" id="apply">Vorschlag übernehmen (${sugSum} Stück)</button><button id="dis">Verwerfen</button>`:""}
    <button id="close">Zuteilung abschließen</button><button id="rest" title="Alle offenen Bestellungen ohne Zuteilung auf Warteliste setzen">Rest auf Warteliste</button></div></div>
    <p class="muted">${st.some(x=>x.s.rec==null)?"Für den Vorschlag bei allen Produkten den Wareneingang eintragen.":"Zuerst bekommen die festen Wünsche (nur A, nur B, beide) ihre Ware, dann gehen die Reste an „egal“-Kunden, jeweils an das Produkt mit mehr übrig. Zuteilungen kannst du auch direkt in der Tabelle ändern."}</p>
    ${sug?`<p class="muted">Danach übrig: ${sib.map(p=>`${esc(p.name)} ${sug.left[p.id]}`).join(" · ")}</p>`:""}${servedHtml(sib)}</div>
  ${whoHtml(sib)}
  ${orderForm("se", null, null, ids)}
  <div class="row spread"><h2>Bestellungen (${rows.length})</h2><span class="row" style="gap:6px">${waBtn(waAll)}${relBtn([...rowsMap.values()],[...new Set([...rowsMap.values()].flat().map(o=>o.productId).filter(Boolean))])}${remBtn([...rowsMap.values()])}${oqInput()}${sortSel()}<select id="fstat">${["aktiv","alle",...STATUSES,PICK_OPEN,MSG_OPEN].map(x=>`<option value="${x}" ${x===fstat?"selected":""}>${x==="aktiv"?"aktiv (offen, Warteliste, Nachricht offen)":x}</option>`).join("")}</select>${typeSel(fstat)}</span></div>
  <div id="waq-box">${waqHtml()}</div>
  <p class="muted" style="margin:4px 0">Je Produkt: oben bestellt, darunter <span style="color:var(--accent);font-weight:600">zugeteilt</span>${sug?", „→“ ist der Vorschlag":""}. In ein leeres Feld „+“ eine Menge eintragen legt eine neue Vorbestellung an.</p>
  <div class="tablebox"><table class="sertab"><thead><tr><th>Kunde</th>${sib.map((p,i)=>`<th class="pc" title="${esc(p.name)}">${esc(shortN[i])}</th>`).join("")}${hasFlex?'<th class="pc" title="Kunde will eines davon, egal welches">egal</th>':""}<th>Bestellt am</th><th title="Wer die Vorbestellung aufgenommen hat">MA</th><th>Status</th><th>Auftrag</th><th>Nachricht</th><th>Kommentar</th></tr></thead><tbody>
  ${rows.map(r=>{const o=r[0];const c=S.customers[o.customerId];const fl=live(r).filter(x=>!x.productId);const cm=[...new Set(r.map(x=>x.comment).filter(Boolean))].join(" · ");return `<tr data-row="${r.map(x=>x.id).join(",")}" class="${r.every(x=>x.status==="Storniert")?"dim":""}">
    <td>${custFlags(c)}<a href="#kunde-${o.customerId}">${esc(c?.name||"?")}</a></td>
    ${sib.map(p=>cell(r,p.id)).join("")}${hasFlex?`<td class="pc">${fl.reduce((t,x)=>t+(x.qty||0),0)||'<span class="muted">·</span>'}</td>`:""}
    <td>${fmtDate(o.date)}</td><td class="mono">${esc([...new Set(r.map(x=>x.staff).filter(Boolean))].join(", "))}</td><td>${stSel(r)}</td>
    <td style="text-align:center">${auftragBox(r)}</td><td>${msgBtn(r)}</td><td class="muted">${esc(cm)}</td></tr>`}).join("")||`<tr><td colspan="${8+sib.length}" class="empty">Noch keine Bestellungen für diese Serie.</td></tr>`}
  </tbody></table></div>`;
  app.querySelectorAll("[data-rec]").forEach(el=>el.onchange=()=>write("products",el.dataset.rec,{received:num(el.value)}).then(ok=>ok&&toast("Gespeichert")));
  app.querySelectorAll("input[data-oid]").forEach(el=>el.onchange=()=>saveAlloc(el.dataset.oid, num(el.value)));
  app.querySelectorAll("input[data-newq]").forEach(el=>el.onchange=async()=>{ const v=num(el.value); if(!(v>0)){ el.value=""; return; } if(needStaff()){ el.value=""; return; }
    const ok=await write("orders",newId("o"),{productId:el.dataset.pid,customerId:el.dataset.newq,qty:v,date:today(),staff:staff(),status:"Offen",alloc:null,comment:"",createdAt:new Date().toISOString()},"set");
    if(ok){ dlog("INFO",`Vorbestellung in Serienansicht angelegt: ${v} Stück`); toast(`Vorbestellung angelegt: ${v}× ${S.products[el.dataset.pid]?.name||""}`); } });
  app.querySelectorAll("input[data-q]").forEach(el=>el.onchange=()=>{ const v=num(el.value); if(!(v>0)){ el.value=S.orders[el.dataset.q]?.qty??""; return toast("Menge muss mindestens 1 sein. Zum Entfernen den Status auf Storniert setzen."); } write("orders",el.dataset.q,{qty:v}).then(ok=>ok&&toast("Gespeichert")); });
  app.querySelectorAll("input[data-flex]").forEach(el=>el.onchange=()=>{ const v=num(el.value); if(!v) return; const o=S.orders[el.dataset.flex];
    write("orders",o.id,{productId:el.dataset.pid,alloc:v,comment:[o.comment,`war: ${orderLabel(o)}`].filter(Boolean).join(" · ")}).then(ok=>ok&&toast("Zugeteilt")); });
  app.querySelectorAll("select[data-rs]").forEach(el=>el.onchange=async()=>{ const v=el.value; const all2=el.closest("tr").dataset.row.split(",").filter(id=>S.orders[id]); const act=all2.filter(id=>S.orders[id].status!=="Storniert");
    // Stornierte bleiben storniert, außer der Kunde hat nur stornierte Bestellungen: dann gilt die Auswahl für alle (z. B. Storno → Warteliste).
    const ids2=v==="Storniert"||!act.length?all2:act;
    if (v==="Storniert") return cancelOrders(ids2);
    await pool(ids2, id=>{ const o=S.orders[id]||{}; const pt={status:v}; if(o.served) pt.served=null; if(v==="Auftrag angelegt"||(o.status==="Auftrag angelegt"&&!["Zugeteilt","Offen"].includes(v))) pt.etron=true; return S.db.collection("orders").doc(id).update(pt); }); toast("Gespeichert"); });
  $("#fstat").onchange=e=>{S.fstat=e.target.value;render();}; bindTypeSel(); bindOq(); bindSort(); bindWaq();
  $("#mode").onchange=e=>{S.mode=e.target.value; if(S.sugg[key]){S.sugg[key]=seriesSuggest(sib,S.mode);render();}};
  $("#min1").onchange=e=>{S.min1=e.target.checked; try{localStorage.setItem("vb.min1",S.min1?"1":"");}catch(x){} if(S.sugg[key]){S.sugg[key]=seriesSuggest(sib,$("#mode").value);} render();};
  bindOne1(()=>{ if(S.sugg[key]) S.sugg[key]=seriesSuggest(sib,$("#mode").value); }); bindServed(sib);
  $("#sug").onclick=()=>{ S.sugg[key]=seriesSuggest(sib,$("#mode").value); render(); };
  if (sug){ $("#dis").onclick=()=>{delete S.sugg[key];render();};
    $("#apply").onclick=async()=>{ $("#apply").disabled=true;
      const ch=[...Object.entries(sug.res).filter(([id,v])=>S.orders[id]&&S.orders[id].alloc!==v).map(([id,v])=>[id,{alloc:v}]),
                ...Object.entries(sug.flex).filter(([id])=>S.orders[id]&&!S.orders[id].productId).map(([id,f])=>[id,{productId:f.pid,alloc:f.n,comment:[S.orders[id].comment,`war: ${orderLabel(S.orders[id])}`].filter(Boolean).join(" · ")}])];
      try{ await pool(ch,([id,pt])=>S.db.collection("orders").doc(id).update(pt)); delete S.sugg[key]; toast(`${ch.length} Zuteilungen gespeichert`); render(); }catch(e){ toast("Fehler: "+(e.message||e.code)); } }; }
  bindRest(()=>all);
  $("#close").onclick=async()=>{ const ch=all.filter(o=>o.productId&&o.status==="Offen"&&(o.alloc||0)>0); if(!ch.length) return toast("Keine offene Bestellung mit Zuteilung.");
    await pool(ch,o=>S.db.collection("orders").doc(o.id).update({status:"Zugeteilt"})); toast(`${ch.length} Bestellungen auf Zugeteilt gesetzt.`); };
  bindAuftrag(); bindOrderForm("se"); bindAddVar(p0); bindWho(sib); bindHealth();
}

// ---------- Abgleich: Kunden ohne etron-Nr. in etron suchen. Nichts wird in etron angelegt oder geändert.
// Cardmarket-Konto erkennen: das Konto mit Kundenreferenz (darüber wird der Cardmarket-Account geprüft), nur wenn genau eines eine hat
function cetCm(p, cands){ const withRef=cands.filter(x=>x.p.ref&&x.p.ref!==false&&String(x.p.ref).trim()); return withRef.length===1&&withRef[0].p.id===p.id; }
function cetScore(c, p){ const cf=contactFields(c), tk=telKey(cf.tel), mail=(cf.mail||"").toLowerCase();
  const why=[]; const ptels=[p.mobile,p.phone].filter(x=>x&&x!==false).map(telKey).filter(Boolean);
  const telOk=tk&&ptels.includes(tk), telBad=tk&&ptels.length&&!telOk; if(telOk) why.push("Telefon");
  const mailOk=mail&&p.email&&String(p.email).toLowerCase()===mail; if(mailOk) why.push("E-Mail");
  const a=norm(c.name), b=norm(p.name||""), fl=norm(`${c.firstName||""} ${c.lastName||""}`), lf=norm(`${c.lastName||""} ${c.firstName||""}`);
  const nameOk=b&&(b===a||b===fl||b===lf); if(nameOk) why.push("Name");
  return {score:(telOk?2:0)+(mailOk?2:0)+(nameOk?1:0)-(telBad&&!mailOk?1:0), why}; }
async function cetSearch(c){ const cf=contactFields(c), qs=[]; const tk=telKey(cf.tel); if(tk) qs.push(tk.slice(-7)); if(cf.mail) qs.push(cf.mail);
  const ln=(c.lastName||"").trim()||(c.name||"").trim().split(/\s+/).pop(); if(ln&&ln.length>=2) qs.push(ln);
  const seen=new Map(); for(const q of qs){ const r=await etronCall("partner_search",{q}); for(const p of r.items||[]) if(p&&p.id&&!seen.has(p.id)) seen.set(p.id,p); }
  return [...seen.values()].map(p=>({p,...cetScore(c,p)})).filter(x=>x.why.length).sort((x,y)=>y.score-x.score).slice(0,8); }
async function runCet(){ if(needStaff()) return; const todo=Object.values(S.customers).filter(c=>!String(c.etronId||"").trim());
  S.cet={running:true,done:0,total:todo.length,rows:[]}; dlog("INFO",`etron-Abgleich gestartet: ${todo.length} Kunden ohne etron-Nr.`); drawCet();
  const q=[...todo]; const worker=async()=>{ while(q.length){ const c=q.shift(); let cands=[], err="";
    try{ cands=await cetSearch(c); }catch(e){ err=String(e.message||e); }
    // nur vorauswählen, wenn genau ein Treffer und der über Telefon/E-Mail oder exakt den Namen passt
    const pick=!err&&cands.length===1&&cands[0].score>=1?cands[0].p.id:null;
    S.cet.rows.push({cid:c.id,cands,err,pick}); S.cet.done++; drawCet(); } };
  await Promise.all([worker(),worker(),worker()]); S.cet.running=false;
  const r=S.cet.rows; dlog("INFO",`etron-Abgleich fertig: ${r.filter(x=>x.pick).length} eindeutig, ${r.filter(x=>!x.pick&&x.cands.length).length} zur Auswahl, ${r.filter(x=>!x.cands.length&&!x.err).length} ohne Treffer, ${r.filter(x=>x.err).length} Fehler`); drawCet(); }
function cetHtml(){ const st=S.cet; if(!st) return ""; const rows=[...st.rows].sort((a,b)=>(S.customers[a.cid]?.name||"").localeCompare(S.customers[b.cid]?.name||"","de"));
  const grp=(t,list)=>list.length?`<h3>${t} (${list.length})</h3><div class="tablebox"><table><thead><tr><th>Kunde in der App</th><th>Treffer in etron</th></tr></thead><tbody>${list.map(r=>{ const c=S.customers[r.cid]; if(!c) return "";
    return `<tr><td><a href="#kunde-${r.cid}">${esc(c.name)}</a><br><span class="muted">${esc(c.contact||"")}</span></td><td>${r.err||!r.cands.length?`${r.err?`<span class="bad">✗ ${esc(r.err)}</span>`:`<span class="muted">nicht in etron gefunden</span>`}<br><input data-cetin="${r.cid}" placeholder="etron-Nr. eintragen" style="width:150px" inputmode="numeric"> <span class="muted">Enter oder Tab speichert</span>`:r.cands.map(x=>`<label class="row" style="gap:6px;align-items:flex-start${r.cands.length>1&&cetCm(x.p,r.cands)?";background:var(--okbg,rgba(0,160,80,.08));border-radius:6px":""}"><input type="radio" name="cet-${r.cid}" data-cet="${r.cid}" value="${x.p.id}" ${r.pick===x.p.id?"checked":""}> <span>${r.cands.length>1&&cetCm(x.p,r.cands)?`<b class="ok">★ Empfehlung: Cardmarket-Konto</b><br>`:""}<b>Nr. ${x.p.id}</b>${x.p.ref?` · Referenz <span class="mono">${esc(String(x.p.ref))}</span>`:""}: ${esc(x.p.name||"")}${Array.isArray(x.p.parent_id)?` <span class="muted">(gehört zu ${esc(String(x.p.parent_id[1]||""))})</span>`:""}<br><span class="muted">${esc(etronTel(x.p))}${x.p.email?" · "+esc(x.p.email):""} · passt: ${x.why.join(", ")||"-"}</span></span></label>`).join("")+`<label class="row muted"><input type="radio" name="cet-${r.cid}" data-cet="${r.cid}" value="" ${r.pick?"":"checked"}> keiner davon</label>`+`<div style="margin-top:4px"><input data-cetin="${r.cid}" placeholder="andere etron-Nr." style="width:150px" inputmode="numeric"></div>`+(r.cands.length>1?`<p class="muted" style="margin:4px 0 0">Mehrere Konten: am besten in etron auf das Cardmarket-Konto zusammenführen (geht nur ohne offene Kassensitzung).</p>`:"")}</td></tr>`; }).join("")}</tbody></table></div>`:"";
  const sure=rows.filter(r=>r.cands.length===1&&!r.err), multi=rows.filter(r=>r.cands.length>1&&!r.err), none=rows.filter(r=>!r.cands.length||r.err); const n=rows.filter(r=>r.pick).length;
  return `<div class="panel"><div class="row spread"><h2>Abgleich mit etron</h2><button class="sm" id="cet-x">Schließen</button></div>
    <p class="muted">${st.running?`… suche ${st.done} von ${st.total}`:`${st.total} Kunden ohne etron-Nr. geprüft.`} Ein einzelner passender Treffer ist vorausgewählt. Bei mehreren Konten (z. B. Laden, Webshop, Cardmarket) wird nie automatisch gewählt: bitte das Konto mit der richtigen Kundenreferenz wählen. In etron wird nichts geändert.</p>
    ${grp("Ein Treffer",sure)}${grp("Mehrere mögliche Konten: bitte wählen",multi)}${grp("Nicht gefunden",none)}
    ${st.running?"":`<div class="row"><button class="pri" id="cet-ok" ${n?"":"disabled"}>${n} etron-Nr. übernehmen</button>${multi.length?`<button id="cet-cp">Liste mehrfacher Konten kopieren (${multi.length})</button>`:""}</div><textarea id="cet-ta" hidden rows="8" style="width:100%"></textarea>`}</div>`; }
// Textliste der Kunden mit mehreren etron-Konten (zum Einfügen z. B. in Asana)
function cetMultiText(){ const rows=(S.cet?.rows||[]).filter(r=>r.cands.length>1&&!r.err&&S.customers[r.cid]).sort((a,b)=>S.customers[a.cid].name.localeCompare(S.customers[b.cid].name,"de"));
  return `Doppelte etron-Konten (${rows.length} Kunden), Stand ${fmtDate(today())}\n\n`+rows.map(r=>{ const c=S.customers[r.cid]; const cm=r.cands.find(x=>cetCm(x.p,r.cands));
    return `${c.name}${cm?` → zusammenführen auf Nr. ${cm.p.id} (Cardmarket, Referenz ${cm.p.ref})`:" → Cardmarket-Konto unklar"}\n`+r.cands.map(x=>`  - Nr. ${x.p.id}${x.p.ref?`, Referenz ${x.p.ref}`:", keine Referenz"}: ${x.p.name||""}`).join("\n"); }).join("\n\n"); }
function drawCet(){ const box=$("#cet-box"); if(!box) return; box.innerHTML=cetHtml(); bindCet(); }
function bindCet(){ const x=$("#cet-x"); if(x) x.onclick=()=>{ S.cet=null; drawCet(); };
  app.querySelectorAll("[data-cetin]").forEach(el=>{ el.onkeydown=e=>{ if(e.key==="Enter"){ e.preventDefault(); el.blur(); } };
    el.onchange=async()=>{ const v=el.value.replace(/[\s.#]/g,""); if(!v) return; if(!/^\d+$/.test(v)) return toast("Bitte nur die Zahl eintragen.");
      const cid=el.dataset.cetin; el.disabled=true; await saveEtron(cid,v); if(String(S.customers[cid]?.etronId||"")===v){ S.cet.rows=S.cet.rows.filter(r=>r.cid!==cid); drawCet(); const nx=app.querySelector("[data-cetin]"); if(nx) nx.focus(); } else el.disabled=false; }; });
  app.querySelectorAll("[data-cet]").forEach(el=>el.onchange=()=>{ const r=S.cet.rows.find(r=>r.cid===el.dataset.cet); if(r) r.pick=el.value?+el.value:null; const b=$("#cet-ok"); if(b){ const n=S.cet.rows.filter(r=>r.pick).length; b.textContent=`${n} etron-Nr. übernehmen`; b.disabled=!n; } });
  const cp=$("#cet-cp"); if(cp) cp.onclick=async()=>{ const t=cetMultiText(); try{ await navigator.clipboard.writeText(t); toast("Liste kopiert. Jetzt einfügen, z. B. im Asana-Task."); }catch(e){ const ta=$("#cet-ta"); ta.hidden=false; ta.value=t; ta.focus(); ta.select(); toast("Kopieren nicht möglich: Text unten markieren und kopieren."); } };
  const ok=$("#cet-ok"); if(ok) ok.onclick=async()=>{ if(needStaff()) return; ok.disabled=true; const rows=S.cet.rows.filter(r=>r.pick&&S.customers[r.cid]&&!String(S.customers[r.cid].etronId||"").trim());
    const used=new Map(Object.values(S.customers).filter(c=>c.etronId).map(c=>[String(c.etronId).trim(),c.id])); let n=0, dup=0, nf=0, nd=0;
    for(const r of rows){ const id=String(r.pick); if(used.has(id)&&used.get(id)!==r.cid) dup++; const p=r.cands.find(x=>x.p.id===r.pick)?.p; if(await write("customers",r.cid,{etronId:id,...(p?.ref?{etronRef:String(p.ref)}:{})})){ n++; used.set(id,r.cid); const fr=p?await etronFillContact(r.cid,p):null; if(fr){ nf+=fr.filled.length?1:0; nd+=fr.differ.length?1:0; } } }
    dlog("INFO",`etron-Abgleich übernommen: ${n} Kunden${dup?`, ${dup} mit schon vergebener Nr.`:""}`);
    S.cet.rows=S.cet.rows.filter(r=>!rows.includes(r)); toast(`${n} etron-Nummern gespeichert${nf?`, bei ${nf} Kontakt aus etron ergänzt`:""}${nd?`, bei ${nd} weicht der Kontakt von etron ab (beim Kunden abgleichen)`:""}${dup?`. Achtung: ${dup} Nummern sind schon bei einem anderen Kunden eingetragen (siehe Dubletten).`:""}`, dup?9000:4000); drawCet(); }; }

function renderCustomers(){
  const q=norm(S.cq||""); const onlyD=S.cdup;
  const counts={}; Object.values(S.orders).forEach(o=>{ const c=counts[o.customerId]||(counts[o.customerId]={n:0,open:0}); if(COUNTS(o.status)){c.n++; if(o.status==="Offen"||o.status==="Zugeteilt") c.open+=(o.alloc||o.qty||0);} });
  const eq=String(S.ceq||"").replace(/[\s.#]/g,"");
  const cs=Object.values(S.customers).map(c=>({...c,d:dupesOf(c)})).filter(c=>(!q||nameMatch(q,c)||String(c.etronId||"").includes(S.cq.trim())) && (!eq||String(c.etronId||"").trim()===eq||String(c.etronRef||"").trim().toLowerCase()===eq.toLowerCase()) && (!onlyD||c.d.length) && (!S.cnoe||!c.etronId) && (!S.cunc||!nameChecked(c))).sort((a,b)=>a.name.localeCompare(b.name,"de"));
  const dn=Object.values(S.customers).filter(c=>dupesOf(c).length).length;
  app.innerHTML=`<div class="row spread"><h1>Kunden</h1><div class="row">${etronOn()?`<button id="cet" ${S.cet?.running?"disabled":""}>Mit etron abgleichen</button>`:""}<button class="pri" id="cnew">+ Neuer Kunde</button></div></div><div id="cl-ncbox"></div><div id="cet-box">${cetHtml()}</div><div><p class="sub">${Object.keys(S.customers).length} Kunden, davon ${Object.values(S.customers).filter(c=>!c.etronId).length} ohne etron-Nr. ${dn?`${dn} sehen nach Dublette aus: <a class="back" href="#dubletten">jetzt prüfen</a>.`:""}</p></div>
  <div class="row"><input id="cq" class="search" placeholder="Kunde suchen" value="${esc(S.cq||"")}"><input id="ceq" class="search" style="max-width:190px" placeholder="etron-Nr. oder Referenz" value="${esc(S.ceq||"")}"><label class="row muted"><input type="checkbox" id="cdup" ${onlyD?"checked":""}> Nur mögliche Dubletten</label><label class="row muted"><input type="checkbox" id="cnoe" ${S.cnoe?"checked":""}> Nur ohne etron-Nr.</label><label class="row muted"><input type="checkbox" id="cunc" ${S.cunc?"checked":""}> Vor-/Nachname ungeprüft (${Object.values(S.customers).filter(c=>!nameChecked(c)).length})</label></div>
  ${eq?`<div class="note" id="ceq-info">${cs.length?`${cs.length} Kunde${cs.length>1?"n":""} mit etron-Nr./Referenz ${esc(eq)}${cs.length>1?" (Dublette?)":""}.`:`Kein Kunde in der App hat die etron-Nr. oder Referenz ${esc(eq)}.`}${etronOn()?` <button class="sm" id="ceq-et">In etron nachsehen</button> <span id="ceq-r"></span>`:""}</div>`:""}
  <div class="tablebox"><table><thead><tr><th>Kunde</th><th>etron-Nr.</th><th>Kontakt</th><th class="n">Bestellungen</th><th class="n">Stück offen</th><th>Ähnlich</th></tr></thead><tbody>
  ${cs.map(c=>`<tr class="click" data-go="kunde-${c.id}"><td>${custFlags(c)}<a href="#kunde-${c.id}">${esc(c.name)}</a></td><td><input data-cf="${c.id}" id="e-${c.id}" style="width:110px" value="${esc(c.etronId||"")}" placeholder="fehlt">${etronUrl(c)?` <a href="${esc(etronUrl(c))}" target="_blank" rel="noopener" title="In etron öffnen">↗</a>`:""}</td><td>${esc(c.contact||"")}</td><td class="n">${counts[c.id]?.n||0}</td><td class="n">${counts[c.id]?.open||""}</td><td>${c.d.map(x=>esc(x.name)).join(", ")}</td></tr>`).join("")||`<tr><td colspan="6" class="empty">Kein Kunde gefunden.</td></tr>`}
  </tbody></table></div>`;
  $("#cq").oninput=e=>{S.cq=e.target.value;render();};
  $("#ceq").oninput=e=>{S.ceq=e.target.value;render();};
  const ceb=$("#ceq-et"); if(ceb) ceb.onclick=async()=>{ const out=$("#ceq-r"); out.textContent="… suche"; ceb.disabled=true;
    try{ const r=await etronCall("partner_search",{q:eq}); const hits=(r.items||[]).filter(p=>String(p.id)===eq||String(p.ref||"").toLowerCase()===eq.toLowerCase());
      out.innerHTML=hits.length?hits.map(p=>{ const inApp=Object.values(S.customers).find(c=>String(c.etronId||"")===String(p.id)); return `<b>Nr. ${p.id}</b>${p.ref?` · Ref. ${esc(String(p.ref))}`:""}: ${esc(p.name||"")} <span class="muted">${esc(etronTel(p))}${p.email?" · "+esc(p.email):""}</span>${inApp?` → in der App: <a href="#kunde-${inApp.id}">${esc(inApp.name)}</a>`:" → noch mit keinem Kunden in der App verknüpft"}`; }).join("<br>"):`<span class="bad">In etron gibt es keinen Kunden mit Nr. oder Referenz ${esc(eq)}.</span>`; }
    catch(e){ out.innerHTML=`<span class="bad">✗ ${esc(e.message||e)}</span>`; } ceb.disabled=false; };
  $("#cdup").onchange=e=>{S.cdup=e.target.checked;renderCustomers();};
  $("#cnew").onclick=()=>openCustNew("cl", $("#cl-ncbox"), S.cq||"", cid=>{ location.hash="kunde-"+cid; });
  $("#cnoe").onchange=e=>{S.cnoe=e.target.checked;renderCustomers();};
  const cet=$("#cet"); if(cet) cet.onclick=()=>{ cet.disabled=true; runCet().catch(e=>toast("Abgleich: "+(e.message||e))); }; bindCet();
  $("#cunc").onchange=e=>{S.cunc=e.target.checked;renderCustomers();};
  app.querySelectorAll("[data-cf]").forEach(el=>{ el.onclick=e=>e.stopPropagation(); el.onchange=()=>saveEtron(el.dataset.cf, el.value); });
  app.querySelectorAll("tr[data-go]").forEach(tr=>tr.onclick=e=>{ if(e.target.tagName!=="A"&&e.target.tagName!=="INPUT") location.hash=tr.dataset.go; });
}

function renderCustomer(cid){
  const c=S.customers[cid]; if(!c){ app.innerHTML=`<a class="back" href="#kunden">← Kunden</a><div class="empty">Diesen Kunden gibt es nicht mehr (evtl. zusammengeführt).</div>`; return; }
  const os=Object.values(S.orders).filter(o=>o.customerId===cid).sort((a,b)=>(S.products[a.productId]?.name||"").localeCompare(S.products[b.productId]?.name||"")||sortOrders(a,b));
  const d=dupesOf(c); const others=Object.values(S.customers).filter(x=>x.id!==cid).sort((a,b)=>a.name.localeCompare(b.name,"de"));
  const pickup=os.filter(o=>(o.status==="Zugeteilt"||o.status==="Auftrag angelegt")&&(o.alloc||0)>0);
  app.innerHTML=`<a class="back" href="#kunden">← Kunden</a>
  <div><h1>${esc(c.name)}</h1><p class="sub"><a class="back" href="#protokoll" data-logq="${esc(c.name)}">Verlauf</a> · ${os.length} Bestellungen${pickup.length?` · ${pickup.reduce((s,o)=>s+o.alloc,0)} Stück bereit zur Abholung`:""}</p></div>
  ${d.length?`<div class="note">Ähnliche Schreibweise: ${d.map(x=>`<a href="#kunde-${x.id}">${esc(x.name)}</a>`).join(", ")}. Falls es dieselbe Person ist, unten zusammenführen.</div>`:""}
  <div class="panel"><h2>Kundendaten</h2>${nameChecked(c)?"":`<div class="note">Vor- und Nachname wurden automatisch aufgeteilt. Bitte prüfen und mit „Stimmt so“ bestätigen, oder mit „Vertauschen“ bzw. direkt im Feld korrigieren.</div>`}<div class="form">
    <label>Vorname<input id="cd-fn" value="${esc(nameParts(c).first)}"></label>
    <label>Nachname<input id="cd-ln" value="${esc(nameParts(c).last)}"></label>
    <label><span>&nbsp;</span><span class="row" style="gap:6px"><button type="button" class="sm" id="cd-swap">⇄ Vertauschen</button>${nameChecked(c)?"":`<button type="button" class="sm pri" id="cd-ok">Stimmt so</button>`}</span></label>
    <label>etron-Kundennr.${etronLink(c)?` <span style="float:right">${etronLink(c)}</span>`:""}<input id="cd-etronId" value="${esc(c.etronId||"")}" placeholder="fehlt"></label>
    <label>Kontakt (Telefon/E-Mail)<input id="cd-contact" value="${esc(c.contact||"")}"><span id="cd-telchk" data-cid="${cid}" style="font-size:12px;font-weight:400">${S.telChk[cid]||""}</span></label>
    <label class="row muted" style="gap:6px;align-self:end"><input type="checkbox" id="cd-wa" ${c.noWhatsapp?"":"checked"}> Hat WhatsApp</label>
    ${etronOn()&&c.etronId?`<div class="wide"><button type="button" class="sm" id="cd-etc">Kontakt mit etron abgleichen</button> <span id="cd-etcr" class="muted"></span></div>`:""}
    ${etronOn()&&!c.etronId?`<div class="wide" id="cd-et"><button type="button" class="sm" id="cd-ets">etron-Kunde suchen oder anlegen</button> <span id="cd-eth" class="muted"></span></div>`:""}
    <label class="wide">Notiz<input id="cd-note" value="${esc(c.note||"")}"></label></div></div>
  ${orderForm("cu", null, cid)}
  <div class="tablebox"><table><thead><tr><th>Produkt</th><th>Release</th><th class="n">Menge</th><th>Bestellt am</th><th>Status</th><th class="n">Zuteilung</th><th>Auftrag</th><th>Nachricht</th><th>Kommentar</th></tr></thead><tbody>
  ${os.map(o=>{const p=S.products[o.productId||(o.choices||[])[0]];return `<tr data-o="${o.id}" class="${o.status==="Storniert"?"dim":""}"><td><a href="#produkt-${p?.id||""}">${esc(orderLabel(o))}</a><span class="gtag">${esc(gameOf(p))}</span></td><td>${esc(relTxt(p?.release))}</td>
    <td class="n"><input type="number" min="0" data-f="qty" id="q-${o.id}" value="${o.qty??""}"></td><td>${fmtDate(o.date)}</td>
    <td><select data-f="status" id="s-${o.id}">${STATUSES.map(x=>`<option ${x===o.status?"selected":""}>${x}</option>`).join("")}</select>${o.etron&&o.status!=="Auftrag angelegt"?`<br><span class="pill" title="In etron gibt es einen Auftrag${o.etronOrder?" ("+esc(o.etronOrder)+")":""}">Auftrag ✓</span>`:""}</td>
    <td class="n">${o.alloc??""}</td><td style="text-align:center">${auftragBox([o])}</td><td>${msgBtn([o])}</td><td><input class="c" data-f="comment" id="k-${o.id}" value="${esc(o.comment||"")}"></td></tr>`}).join("")||`<tr><td colspan="8" class="empty">Keine Bestellungen.</td></tr>`}
  </tbody></table></div>
  <div class="panel"><h2>Mit anderem Kunden zusammenführen</h2>
    <p class="muted">Alle Bestellungen von „${esc(c.name)}“ wandern zum gewählten Kunden, danach wird „${esc(c.name)}“ gelöscht.</p>
    <div class="row"><select id="mt"><option value="">Ziel-Kunde wählen</option>${[...d,...others.filter(x=>!d.includes(x))].map(x=>`<option value="${x.id}">${esc(x.name)}</option>`).join("")}</select>
    <button id="mg" class="danger" ${S.canWrite?"":"disabled"}>Zusammenführen</button><span id="mgc"></span></div></div>`;
  ["contact","note"].forEach(f=>{ const el=$("#cd-"+f); el.onchange=()=>{ const v=el.value.trim(); const t0=telKey(contactFields(S.customers[cid]).tel); write("customers",cid,{[f]:v}).then(ok=>{ if(!ok) return; toast("Gespeichert"); if(f==="contact"&&telKey(contactFields(S.customers[cid]).tel)!==t0) telCheck(cid); }); }; });
  const saveName=(fn,ln)=>{ fn=fn.trim(); ln=ln.trim(); if(!fn) return toast("Vorname darf nicht leer sein.");
    const dup=custByParts(fn,ln); if(dup&&dup.id!==cid) toast(`Achtung: „${dup.name}“ gibt es schon. Bitte unten zusammenführen.`);
    write("customers",cid,{firstName:fn,lastName:ln,name:(fn+" "+ln).trim()}).then(ok=>ok&&!(dup&&dup.id!==cid)&&toast("Name gespeichert")); };
  $("#cd-fn").onchange=$("#cd-ln").onchange=()=>saveName($("#cd-fn").value,$("#cd-ln").value);
  $("#cd-swap").onclick=()=>saveName($("#cd-ln").value,$("#cd-fn").value);
  const etc=$("#cd-etc"); if(etc) etc.onclick=async()=>{ const h=$("#cd-etcr"); h.textContent="Lese etron …";
    try{ const p=await etronPartner(c.etronId); if(!p){ h.innerHTML=`<span class="bad">etron-Nr. ${esc(c.etronId)} nicht gefunden.</span>`; return; }
      const r=await etronFillContact(cid,p); const cc=S.customers[cid]; const d=etronContactDiff(cc,p);
      const line=(lbl,x,f)=>x.same?"":`<div>${lbl}: App <b>${esc(x.app||"–")}</b>, etron <b>${esc(x.etron)}</b> <button type="button" class="sm" data-etk="${f}">etron-Wert übernehmen</button></div>`;
      const diffs=line("Telefon",d.tel,"tel")+line("E-Mail",d.mail,"mail");
      h.innerHTML=(r?.filled.length?`<span class="ok">✓ ${r.filled.join(" und ")} aus etron ergänzt.</span> `:"")+(diffs||(r?.filled.length?"":`<span class="ok">✓ Telefon und E-Mail stimmen mit etron überein.</span>`));
      h.querySelectorAll("[data-etk]").forEach(b=>b.onclick=async()=>{ const c2=S.customers[cid], cf=contactFields(c2); const tel=b.dataset.etk==="tel"?d.tel.etron:cf.tel, mail=b.dataset.etk==="mail"?d.mail.etron:cf.mail;
        if(await write("customers",cid,{contact:joinContact(tel||"",mail||"",c2)})) toast("Aus etron übernommen"); }); }
    catch(e){ h.textContent="etron nicht lesbar: "+(e.message||e); } };
  const ets=$("#cd-ets"); if(ets) ets.onclick=async()=>{ const h=$("#cd-eth"); const np=nameParts(c), tel=contactFields(c).tel; h.textContent="Suche in etron …";
    try{ const list=await etronFindPartners(np.first,np.last,tel);
      h.innerHTML=(list.length?`Gefunden (anklicken übernimmt die etron-Nr.): ${etronHitsHtml(list)} `:"In etron kein passender Kunde. ")+`${countrySel("cd-ncty")} <button type="button" class="sm pri" id="cd-etn">Neu in etron anlegen</button>`;
      h.querySelectorAll("[data-epid]").forEach(b=>b.onclick=async()=>{ const p=list.find(x=>String(x.id)===b.dataset.epid); if(await write("customers",cid,{etronId:b.dataset.epid,...(p?.ref?{etronRef:String(p.ref)}:{})})){ const r=await etronFillContact(cid,p); toast("etron-Nr. übernommen."+fillMsg(r),6000); } });
      $("#cd-etn").onclick=async()=>{ if(needStaff()) return; const b=$("#cd-etn"); b.disabled=true; try{ const id=await etronCreatePartner(np.first,np.last,tel,contactFields(c).mail,$("#cd-ncty")?.value||"AT"); await write("customers",cid,{etronId:String(id)}); toast(`In etron angelegt: Nr. ${id}`); }catch(e){ b.disabled=false; toast("Nicht angelegt: "+(e.message||e)); } }; }
    catch(e){ h.textContent="etron-Suche nicht möglich: "+(e.message||e); } };
  if($("#cd-ok")) $("#cd-ok").onclick=()=>saveName($("#cd-fn").value,$("#cd-ln").value);
  $("#cd-wa").onchange=e=>write("customers",cid,{noWhatsapp:!e.target.checked}).then(ok=>ok&&toast("Gespeichert"));
  $("#cd-etronId").onchange=e=>saveEtron(cid,e.target.value);
  bindRows(); bindOrderForm("cu");
  $("#mg").onclick=()=>{ const t=$("#mt").value; if(!t) return toast("Bitte Ziel-Kunde wählen."); const tn=S.customers[t].name;
    $("#mgc").innerHTML=`<span class="muted">${os.length} Bestellungen zu „${esc(tn)}“ verschieben?</span> <button class="sm danger" id="mgok">Ja, zusammenführen</button>`;
    $("#mgok").onclick=async()=>{ if(await mergeCustomers(cid,t)) location.hash="kunde-"+t; }; };
}

// Telefon/E-Mail aus etron: leere Felder in der App füllen, abweichende nur melden (nie still überschreiben)
// Telefonnummer prüfen (Tommy, 27.11.): hat ein anderer Kunde (App oder etron) dieselbe Nummer? Steht beim etron-Kunden eine andere Nummer?
S.telChk = S.telChk || {};
async function telCheck(cid){ const c=S.customers[cid]; if(!c) return; const tel=contactFields(c).tel, tk=telKey(tel); const out=[];
  if(!tk){ S.telChk[cid]=""; return drawTelChk(cid); }
  const same=Object.values(S.customers).filter(x=>x.id!==cid&&telKey(contactFields(x).tel)===tk);
  if(same.length) out.push(`<span class="bad">Gleiche Nummer in der App bei: ${same.map(x=>`<a href="#kunde-${x.id}">${esc(x.name)}</a>`).join(", ")}</span> (Dublette? Dann unten zusammenführen.)`);
  S.telChk[cid]=out.join("<br>")+(etronOn()?`<br><span class="muted">Prüfe etron …</span>`:""); drawTelChk(cid);
  if(etronOn()){ try{
      if(c.etronId){ const p=await etronPartner(c.etronId); const pt=p?[p.phone,p.mobile].filter(x=>x&&x!==false):[];
        if(p&&!pt.length) out.push(`<span class="muted">In etron (Nr. ${esc(c.etronId)}) ist noch keine Telefonnummer hinterlegt.</span>`);
        else if(p&&!pt.map(telKey).includes(tk)) out.push(`<span class="bad">In etron (Nr. ${esc(c.etronId)}) steht eine andere Nummer: ${esc(pt.join(" / "))}</span>`);
        else if(p) out.push(`<span class="ok">✓ Nummer stimmt mit etron überein.</span>`); }
      const r=await etronCall("partner_search",{q:tk.slice(-7)}); const others=(r.items||[]).filter(p=>String(p.id)!==String(c.etronId||"")&&[p.phone,p.mobile].filter(x=>x&&x!==false).map(telKey).includes(tk));
      if(others.length) out.push(`<span class="bad">In etron hat diese Nummer auch: ${others.map(p=>`Nr. ${p.id} ${esc(p.name||"")}${p.ref?` (Referenz ${esc(String(p.ref))})`:""}`).join(", ")}</span>`);
      dlog("INFO",`Telefon-Prüfung: ${same.length} gleich in App, ${others.length} weitere in etron`);
    }catch(e){ out.push(`<span class="muted">etron-Prüfung nicht möglich: ${esc(e.message||String(e))}</span>`); } }
  S.telChk[cid]=out.join("<br>"); drawTelChk(cid); }
function drawTelChk(cid){ const el=$("#cd-telchk"); if(el&&el.dataset.cid===cid) el.innerHTML=S.telChk[cid]||""; }
async function etronPartner(id){ const r=await etronCall("partner_search",{q:String(id)}); return (r.items||[]).find(p=>String(p.id)===String(id))||null; }
function etronContactDiff(c, p){ const cf=contactFields(c), ph=String(p.phone&&p.phone!==false?p.phone:"").trim(), mo=String(p.mobile&&p.mobile!==false?p.mobile:"").trim(), et=ph||mo, em=String(p.email&&p.email!==false?p.email:"").trim();
  return {tel:{app:cf.tel||"",etron:et,same:!et||!!cf.tel&&[ph,mo].filter(Boolean).some(x=>telKey(x)===telKey(cf.tel))},mail:{app:cf.mail||"",etron:em,same:!em||em.toLowerCase()===(cf.mail||"").toLowerCase()}}; }
async function etronFillContact(cid, p){ try{ const c=S.customers[cid]; if(!c||!etronOn()) return null; p=p||await etronPartner(c.etronId); if(!p) return null;
    const d=etronContactDiff(c,p), cf=contactFields(c); const tel=!cf.tel&&d.tel.etron?d.tel.etron:cf.tel, mail=!cf.mail&&d.mail.etron?d.mail.etron:cf.mail; const filled=[];
    if(tel!==cf.tel) filled.push("Telefon"); if(mail!==cf.mail) filled.push("E-Mail");
    if(filled.length) await write("customers",cid,{contact:joinContact(tel||"",mail||"",c)});
    const differ=[]; if(cf.tel&&!d.tel.same) differ.push("Telefon"); if(cf.mail&&!d.mail.same) differ.push("E-Mail");
    dlog("INFO",`Kontakt aus etron für Kunde ${cid}: ergänzt ${filled.join("+")||"nichts"}${differ.length?", abweichend "+differ.join("+"):""}`); return {filled,differ}; }
  catch(e){ dlog("WARN",`Kontakt aus etron für Kunde ${cid}: ${e.message||e}`); return null; } }
const fillMsg = r => r ? (r.filled.length?` ${r.filled.join(" und ")} aus etron ergänzt.`:"")+(r.differ.length?` ${r.differ.join(" und ")} weicht von etron ab: beim Kunden „Kontakt mit etron abgleichen“.`:"") : "";
async function saveEtron(cid,v){
  v=String(v||"").trim(); const c=S.customers[cid]; if(!c) return;
  // vb-v308: Nummer ist die Odoo-Partner-ID → Trennzeichen entfernen ("12.345" → "12345"), alles andere ablehnen
  if(v&&odooCfg().key!=="ref"){ const n=v.replace(/[\s.'#]/g,""); const show=x=>document.querySelectorAll("#cd-etronId,[data-cf],[data-cetin]").forEach(el=>{ if((el.id==="cd-etronId"&&location.hash==="#kunde-"+cid)||el.dataset.cf===cid||el.dataset.cetin===cid) el.value=x; });
    if(!etronNrOf(n)){ toast(`„${v}“ ist keine gültige etron-Nr. (nur Ziffern). Nicht gespeichert.`,6000); show(String(c.etronId||"")); return; } if(n!==v) show(n); v=n; }
  const other=v && Object.values(S.customers).find(x=>x.id!==cid && String(x.etronId||"").trim()===v);
  if(await write("customers",cid,{etronId:v})){ toast(other?`Gespeichert. Achtung: ${other.name} hat dieselbe etron-Nr. und steht jetzt bei den Dubletten.`:"etron-Nr. gespeichert"); if(v&&!other){ const r=await etronFillContact(cid); const m=fillMsg(r); if(m) toast("etron-Nr. gespeichert."+m,7000); } }
}
async function mergeCustomers(fromId,toId){
  const f=S.customers[fromId], t=S.customers[toId]; if(!f||!t) return false;
  const os=Object.values(S.orders).filter(o=>o.customerId===fromId);
  try{
    await pool(os,o=>S.db.collection("orders").doc(o.id).update({customerId:toId}));
    const patch={}; if(!t.contact&&f.contact) patch.contact=f.contact;
    if(!t.etronId&&f.etronId) patch.etronId=f.etronId;
    const notes=[t.note,f.note,(t.etronId&&f.etronId&&t.etronId!==f.etronId)?`Zweite etron-Nr. ${f.etronId} (von ${f.name})`:"",`Zusammengeführt mit „${f.name}“ am ${fmtDate(today())}${staff()?" ("+staff()+")":""}`].filter(Boolean);
    patch.note=notes.join(" · ");
    await S.db.collection("customers").doc(toId).update(patch);
    await S.db.collection("customers").doc(fromId).delete();
    toast(`„${f.name}“ in „${t.name}“ zusammengeführt (${os.length} Bestellungen)`); return true;
  }catch(e){ toast("Fehler beim Zusammenführen: "+(e.message||e.code)); return false; }
}
function renderDupes(){
  const cs=Object.values(S.customers).sort((a,b)=>a.name.localeCompare(b.name,"de")); const pairs=[]; const seen=new Set();
  for(const a of cs) for(const b of dupesOf(a)){ const k=[a.id,b.id].sort().join("|"); if(!seen.has(k)){ seen.add(k); pairs.push([a,b]); } }
  const cnt={}; Object.values(S.orders).forEach(o=>cnt[o.customerId]=(cnt[o.customerId]||0)+1);
  const card=(c,other)=>`<div class="panel" style="gap:6px"><b style="font-size:15px"><a class="back" href="#kunde-${c.id}">${esc(c.name)}</a></b>
    <span class="muted">${cnt[c.id]||0} Bestellungen</span>
    <label class="muted" style="font-size:12px">etron-Nr. <input data-cf="${c.id}" id="de-${c.id}" style="width:120px" value="${esc(c.etronId||"")}" placeholder="fehlt"></label>
    <span class="muted">${esc(c.contact||"kein Kontakt")}</span>
    <button class="sm pri" data-keep="${c.id}" data-drop="${other.id}" ${S.canWrite?"":"disabled"}>Diesen behalten</button></div>`;
  app.innerHTML=`<div><h1>Dubletten</h1><p class="sub">${pairs.length} mögliche doppelte Einträge (ähnlicher Name, gleiche etron-Nr., Telefonnummer oder E-Mail). Die App prüft das automatisch bei jeder Änderung. Gehören zwei Einträge wirklich zu verschiedenen Personen (z. B. Familie mit einer Nummer), „Kein Duplikat“ klicken. Beim Zusammenführen wandern alle Bestellungen zum behaltenen Kunden, Kontakt und etron-Nr. werden übernommen, falls dort leer.</p></div>
  ${pairs.length?pairs.map(([a,b])=>`<div class="panel"><div class="row spread"><h2>${dupeWhy(a,b).map(w=>`<span class="pill ${w==="ähnlicher Name"?"s-Warteliste":"s-Storniert"}" style="text-decoration:none">${w}</span> `).join("")}${esc(a.name)} / ${esc(b.name)}</h2>
    <button class="sm" data-no="${a.id}|${b.id}">Kein Duplikat</button></div>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px">${card(a,b)}${card(b,a)}</div><div data-conf="${a.id}|${b.id}"></div></div>`).join("")
   :`<div class="empty">Keine möglichen Dubletten mehr. Neue Namen werden bei der Eingabe geprüft.</div>`}`;
  app.querySelectorAll("[data-cf]").forEach(el=>el.onchange=()=>saveEtron(el.dataset.cf, el.value));
  app.querySelectorAll("[data-keep]").forEach(b=>b.onclick=()=>{ const keep=S.customers[b.dataset.keep], drop=S.customers[b.dataset.drop];
    const box=b.closest(".panel").parentElement.closest(".panel").querySelector("[data-conf]");
    box.innerHTML=`<div class="note">„${esc(drop.name)}“ wird gelöscht, seine ${cnt[drop.id]||0} Bestellungen gehen an „${esc(keep.name)}“. <button class="sm danger" id="ok-${drop.id}">Zusammenführen</button> <button class="sm" id="no-${drop.id}">Abbrechen</button></div>`;
    $("#ok-"+drop.id).onclick=async e=>{ e.target.disabled=true; await mergeCustomers(drop.id,keep.id); };
    $("#no-"+drop.id).onclick=()=>box.innerHTML=""; });
  app.querySelectorAll("[data-no]").forEach(b=>b.onclick=async()=>{ const [x,y]=b.dataset.no.split("|"); const a=S.customers[x];
    if(await write("customers",x,{notDupes:[...(a.notDupes||[]),y]})) toast("Als verschiedene Kunden markiert"); });
}
function exportRows(){ return Object.values(S.orders).filter(o=>o.status==="Zugeteilt"&&!o.etron&&(o.alloc||0)>0&&inGame(S.products[o.productId])).sort((a,b)=>(S.customers[a.customerId]?.name||"").localeCompare(S.customers[b.customerId]?.name||"","de")||sortOrders(a,b)); }
// ---------- Odoo-Import (etron onRetail = Odoo 16): Verkaufsaufträge, ein Auftrag pro Kunde, Folgezeilen ohne Kopfdaten
const odooCfg = () => ({ key: "id", ...(S.config?.odoo || {}) }); // etron-Kundennr. = Odoo-Partner-ID (Tommy, 23.11.)
function odooCsv(rows){
  const cfg=odooCfg(); const q=v=>{v=String(v??"");return /[,"\n]/.test(v)?`"${v.replace(/"/g,'""')}"`:v};
  const tag=(cfg.tag||"").split(",").map(x=>x.trim()).filter(Boolean).join(",");
  const head=[cfg.key==="id"?"partner_id/.id":"partner_id","client_order_ref",...(tag?["tag_ids"]:[]),"order_line/product_id","order_line/product_uom_qty"];
  const byC={}; rows.forEach(o=>(byC[o.customerId]=byC[o.customerId]||[]).push(o));
  const out=[head];
  for(const [cid,list] of Object.entries(byC)){ const c=S.customers[cid]||{}; if(!c.etronId) continue;
    list.forEach((o,i)=>{ const p=S.products[o.productId]||{};
      out.push([i?"":(c.etronId||""), i?"":`Vorbestellung ${fmtDate(today())}`, ...(tag?[i?"":tag]:[]), p.articleNo||p.name||"", o.alloc]); }); }
  return "\ufeff"+out.map(r=>r.map(q).join(",")).join("\r\n");
}
// Link zum Kundenkonto in etron: Vorlage aus den Einstellungen, {Nr} = etron-Kundennr.
const etronUrl = c => { const t=(S.config?.etron||{}).customerUrl||""; if(!t||!c?.etronId||!/^https?:\/\//.test(t)) return ""; return t.replace(/\{Nr\}/g, encodeURIComponent(String(c.etronId).trim())); };
const etronLink = (c, label="In etron öffnen") => { const u=etronUrl(c); return u?`<a class="back" href="${esc(u)}" target="_blank" rel="noopener" title="Kundenkonto in etron öffnen">${label} ↗</a>`:""; };
function odooPanel(rows){
  const cfg=odooCfg(); const noC=[...new Set(rows.filter(o=>!S.customers[o.customerId]?.etronId).map(o=>S.customers[o.customerId]?.name||"?"))];
  const noA=[...new Set(rows.filter(o=>!S.products[o.productId]?.articleNo).map(o=>S.products[o.productId]?.name||"?"))];
  return `<details class="panel wiki"><summary>Odoo-Import für etron (Aufträge per Datei anlegen)</summary><div>
    <ol><li>„Odoo-Import herunterladen“ klicken.</li><li>In etron: Verkauf → Aufträge → ⚙ bzw. Favoriten → <b>Datensätze importieren</b> → Datei hochladen.</li>
    <li>Oben „Test“ klicken. Meldet Odoo keine Fehler, auf „Importieren“ klicken.</li><li>Danach hier „Alle als ‚Auftrag angelegt‘ markieren“.</li></ol>
    <p>Pro Kunde entsteht ein Auftrag mit allen zugeteilten Positionen. Der Kunde wird über die etron-Kundennr. gefunden, das Produkt über die Artikelnummer (sonst über den Produktnamen).</p>
    <label class="row muted" style="gap:6px">etron-Kundennr. ist in Odoo <select id="odoo-key"><option value="ref" ${cfg.key==="ref"?"selected":""}>die Referenz des Kontakts</option><option value="id" ${cfg.key==="id"?"selected":""}>die interne ID des Kontakts</option></select></label>
    <label class="row muted" style="gap:6px">Stichwörter für die Aufträge <input id="odoo-tag" list="odoo-tags" value="${esc(cfg.tag||"")}" placeholder="z. B. Lager" style="width:220px"><datalist id="odoo-tags"><option value="Lager"><option value="Séparée"><option value="Büro"></datalist></label>
    <p class="muted">Mehrere Stichwörter mit Komma trennen. Sie müssen in etron schon genau so angelegt sein (Verkauf → Konfiguration → Stichwörter), sonst meldet der Test einen Fehler. Leer = keine Stichwörter.</p>
    ${noC.length?`<div class="note bad">Ohne etron-Kundennr., kommen nicht in die Datei (erst unter Kunden nachtragen): ${noC.map(esc).join(", ")}</div>`:""}
    ${noA.length?`<div class="note">Ohne Artikelnummer, es wird der Produktname verwendet: ${noA.map(esc).join(", ")}</div>`:""}
    <div class="row"><button id="odl" class="pri" ${rows.length?"":"disabled"}>Odoo-Import herunterladen</button></div></div></details>`;
}
function bindOdoo(rows){
  const k=$("#odoo-key"); if(k) k.onchange=e=>write("config","odoo",{...odooCfg(),key:e.target.value},"set").then(ok=>ok&&toast("Gespeichert"));
  const t=$("#odoo-tag"); if(t) t.onchange=e=>write("config","odoo",{...odooCfg(),tag:e.target.value.trim()},"set").then(ok=>ok&&toast("Stichwort gespeichert"));
  const b=$("#odl"); if(b) b.onclick=async()=>{ const data=odooCsv(rows); const name=`odoo-auftraege-${today()}.csv`;
    if(S.downloads){ try{ await S.downloads.save({filename:name,data:new Blob([data],{type:"text/csv;charset=utf-8"})}); return; }catch(e){ if(e&&e.code==="dismissed") return; } }
    showText(data); };
}
function csv(rows){ const q=v=>{v=String(v??"");return /[;"\n]/.test(v)?`"${v.replace(/"/g,'""')}"`:v}; const head=["etron-Kundennr.","Kunde","Kontakt","Spiel","Artikelnummer","Produkt","Menge","Bestelldatum","Mitarbeiter","Kommentar","Vorbestell-Nr"];
  return "﻿"+[head,...rows.map(o=>{const c=S.customers[o.customerId]||{},p=S.products[o.productId]||{};return [c.etronId,c.name,c.contact,gameOf(p),p.articleNo,p.name,o.alloc,fmtDate(o.date),o.staff,o.comment,o.id]})].map(r=>r.map(q).join(";")).join("\r\n"); }
async function backup(){
  const strip=m=>Object.values(m).map(x=>({...x}));
  const data=JSON.stringify({format:"vorbestellungen-v1",exportedAt:new Date().toISOString(),products:strip(S.products),customers:strip(S.customers),orders:strip(S.orders)},null,1);
  const name=`vorbestellungen-daten-${today()}.json`;
  if(S.downloads){ try{ await S.downloads.save({filename:name,data:new Blob([data],{type:"application/json"})}); return; }catch(e){ if(e&&e.code==="dismissed") return; } }
  showText(data); toast("Download nicht verfügbar: Text unten markieren, kopieren und als .json speichern.");
}
function renderExport(){
  // Erweiterung beim Start nicht erkannt (z. B. noch nicht bereit)? Hier erneut prüfen und dann die etron-Knöpfe zeigen.
  if(!S.desktop && !S.extOk && Date.now()-(S.extT||0)>3000){ S.extT=Date.now(); extCheck().then(v=>{ dlog(v?"INFO":"WARN",`etron-Erweiterung im Export ${v?"erkannt "+v:"nicht erkannt"}`); if(v && h0()==="export") render(); }); }
  const rows=exportRows(); const byC={};
  const shownRows=[...rows, ...[...S.doneNow].map(id=>S.orders[id]).filter(o=>o&&o.status==="Auftrag angelegt"&&inGame(S.products[o.productId]))];
  shownRows.filter(o=>nameMatch(S.oq, S.customers[o.customerId])).forEach(o=>(byC[o.customerId]=byC[o.customerId]||[]).push(o));
  app.innerHTML=`<div><h1>etron-Export${S.game==="Alle"?"":" · "+esc(S.game)}</h1><p class="sub">Alle Bestellungen mit Status „Zugeteilt“. Daraus werden in etron onRetail die Aufträge angelegt. Danach pro Position den Haken bei „Auftrag angelegt“ setzen. Abgehakte bleiben bis zum Neuladen grau sichtbar, falls du dich verklickt hast.</p></div>
  <div class="tiles"><div class="tile"><b>${new Set(rows.map(o=>o.customerId)).size}</b><span>Kunden offen</span></div><div class="tile"><b>${rows.length}</b><span>Positionen</span></div><div class="tile"><b>${rows.reduce((s,o)=>s+o.alloc,0)}</b><span>Stück</span></div></div>
  ${Object.keys(byC).some(id=>!S.customers[id]?.etronId)?`<div class="note">${Object.keys(byC).filter(id=>!S.customers[id]?.etronId).length} Kunden haben noch keine etron-Nr. Bitte vor dem Anlegen der Aufträge unter Kunden eintragen.</div>`:""}
  ${(()=>{ const pend=Object.values(S.orders).filter(o=>o.status==="Offen"&&(o.alloc||0)>0&&o.productId&&inGame(S.products[o.productId])); if(!pend.length) return "";
    const ps=[...new Set(pend.map(o=>o.productId))]; return `<div class="note">${pend.length} Bestellungen haben schon eine Zuteilung, stehen aber noch auf „Offen“ und erscheinen deshalb hier nicht. Auf der Produktseite „Zuteilung abschließen“ klicken: ${ps.map(id=>`<a href="#produkt-${id}">${esc(S.products[id]?.name||"?")}</a>`).join(", ")}</div>`; })()}
  <div class="row">${oqInput()}</div>
  ${!etronOn()&&rows.length?`<div class="note bad">Die etron-Erweiterung wird in diesem Fenster nicht erkannt, deshalb fehlt „In etron anlegen“. Bitte unter <a href="#einstellungen">Einstellungen → etron-Schnittstelle</a> prüfen, ob die Erweiterung aktiv ist. In Chrome unter chrome://extensions muss „TCG Vorbestellungen – etron-Verbindung“ eingeschaltet sein. Danach die App einmal neu laden.</div>`:""}
  ${etronOn()&&(rows.length||S.etRes?.length)?`<div class="panel"><h2>Aufträge direkt in etron anlegen</h2><p class="muted">Legt pro Kunde einen Auftrag ${odooCfg().confirm?`an und <b>bestätigt ihn sofort</b>`:`als <b>Angebot (Entwurf)</b> an`} (Artikel über die Artikelnummer, Stichwort aus den Einstellungen unten) und setzt die Positionen auf „Auftrag angelegt“.${odooCfg().confirm?"":" In etron prüfen und bestätigen."}</p>
    <label class="row" style="gap:6px"><input type="checkbox" id="et-conf" ${odooCfg().confirm?"checked":""}> Aufträge direkt bestätigen statt Angebot anlegen</label>
    <p class="muted" style="margin-top:0">${odooCfg().confirm?`<span class="bad">An:</span> `:"Aus (empfohlen, bis alles geprüft ist). "}Bestätigte Aufträge reservieren in etron sofort Ware im Lager und erzeugen Lieferungen. Sie lassen sich nur in etron wieder stornieren.</p>
    <label class="row" style="gap:6px"><input type="checkbox" id="et-print" ${store("vb.etprint")==="1"?"checked":""}> Nach dem Anlegen gleich ausdrucken (öffnet die etron-PDF der neuen Aufträge, dann Strg+P)</label>
    <div class="row"><button class="pri" id="eall">Alle ${new Set(rows.filter(o=>S.customers[o.customerId]?.etronId).map(o=>o.customerId)).size} Kunden in etron anlegen</button><span id="eallc"></span></div><div id="eres">${(S.etRes||[]).join("")}</div></div>`:""}
  ${odooPanel(rows)}
  <div class="row"><button class="pri" id="dl" ${rows.length?"":"disabled"}>CSV herunterladen</button><button id="cp" ${rows.length?"":"disabled"}>Als Text kopieren</button><button id="mk" ${rows.length&&S.canWrite?"":"disabled"}>Alle als „Auftrag angelegt“ markieren</button><span id="mkc"></span></div>
  ${shownRows.length?Object.entries(byC).map(([cid,list])=>{const c=S.customers[cid]||{};return `<div class="panel"><div class="row spread"><h2>${custFlags({...c,id:cid})}<a class="back" href="#kunde-${cid}">${esc(c.name||"?")}</a></h2><span class="muted">${etronOn()&&c.etronId&&list.some(o=>o.status==="Zugeteilt")?`<button class="sm" data-eone="${cid}">In etron anlegen</button> `:""}${c.etronId?"etron-Nr. "+esc(c.etronId)+" "+etronLink({...c,id:cid}):`<span style="color:var(--bad);font-weight:600">etron-Nr. fehlt</span>${etronOn()?` <button class="sm" data-exs="${cid}">In etron suchen</button>`:""}`} <span id="exs-${cid}"></span> · ${esc(c.contact||"")}</span></div>
    <div class="tablebox"><table><thead><tr><th>Produkt</th><th class="n">Menge</th><th>Kommentar</th><th>Auftrag angelegt</th><th>Nachricht</th></tr></thead><tbody>${list.map(o=>`<tr class="${o.status==="Auftrag angelegt"?"dim":""}"><td>${esc(S.products[o.productId]?.name||"?")}${S.products[o.productId]?.articleNo?` <span class="muted">Art.-Nr. ${esc(S.products[o.productId].articleNo)}</span>`:""}${/^https?:\/\//.test(S.products[o.productId]?.etronUrl||"")?` <a href="${esc(S.products[o.productId].etronUrl)}" target="_blank" rel="noopener">etron</a>`:""}</td><td class="n">${o.alloc}</td><td>${esc(o.comment||"")}</td><td style="text-align:center">${auftragBox([o])}</td><td>${msgBtn([o])}</td></tr>`).join("")}</tbody></table></div></div>`}).join(""):`<div class="empty">Gerade nichts zu exportieren. Sobald bei einem Produkt die Zuteilung abgeschlossen ist, erscheinen die Kunden hier.</div>`}
  <div class="panel"><h2>Gesamtsicherung</h2><p class="muted">Alle Produkte, Kunden und Bestellungen als eine JSON-Datei, z. B. für den Umzug in die Dropbox.</p><div class="row"><button id="bk">Alle Daten exportieren (JSON)</button></div></div>
  <textarea id="ta" hidden rows="6" style="width:100%"></textarea>`;
  $("#bk").onclick=backup; bindAuftrag();
  if(!rows.length) return;
  bindOq();
  bindOdoo(rows);
  // vb-v266 (Tommy, 02.12.): neu angelegte Aufträge direkt über etron drucken = PDF-Bericht der etron-Instanz (braucht die etron-Anmeldung in diesem Chrome)
  const pdfUrl=ids=>{ const b=String(EW.cfg?.url||"").trim().replace(/\/+$/,"").replace(/\/api\/.*$/,""); return /^https:\/\/[^/]+\.wawi\.onretail\.eu$/.test(b)&&ids.length?`${b}/report/pdf/sale.report_saleorder/${ids.join(",")}`:""; };
  const prW=()=>{ if(store("vb.etprint")!=="1") return null; try{ const w=window.open("about:blank","_blank"); if(w) w.document.write("<p style='font:16px sans-serif'>etron-Aufträge werden angelegt, danach erscheint hier die PDF zum Drucken …</p>"); return w; }catch(e){ return null; } };
  const runEt=async(cids,pw)=>{ if(needStaff()) return; S.etRes=[]; const made=[]; const log=(t,cls)=>{ S.etRes.push(`<p class="${cls||""}">${t}</p>`); const res=$("#eres"); if(res) res.innerHTML=S.etRes.join(""); };
    let ok=0, lk=0, errs=[]; dlog("INFO",`etron-Aufträge anlegen gestartet für Kunden ${cids.join(", ")}`); for(const cid of cids){ const list=rows.filter(o=>o.customerId===cid&&S.orders[o.id]?.status==="Zugeteilt"); if(!list.length){ dlog("WARN",`Kunde ${cid}: keine zugeteilten Positionen mehr`); errs.push("keine zugeteilten Positionen"); continue; } const name=esc(S.customers[cid]?.name||"?");
      try{ const r=await etronOrderFor(cid,list); lk+=r.linked.length; if(r.oid){ ok++; if(parseInt(r.oid,10)>0) made.push(parseInt(r.oid,10)); log(`✓ ${name}: ${r.confirmed?"Auftrag":"Angebot"} ${esc(String(r.oid))} angelegt${r.confirmed?" und bestätigt":""} (${r.n} Positionen)`,"ok"); if(r.confErr) log(`✗ ${name}: Angebot ${esc(String(r.oid))} ist angelegt, aber das Bestätigen hat nicht geklappt: ${esc(r.confErr)}. Bitte in etron bestätigen.`,"bad"); }
        for(const x of r.linked) log(`↺ ${name}: ${esc(S.products[x.o.productId]?.name||"?")} ist in etron schon im Auftrag ${esc(x.order)} (${x.qty} Stk.${x.qty!==x.o.alloc?`, in der App ${x.o.alloc} Stk.: bitte prüfen`:""}). Nicht doppelt angelegt, nur verknüpft.`, x.qty!==x.o.alloc?"bad":"ok"); }catch(e){ dlog("ERROR",`Auftrag Kunde ${cid} fehlgeschlagen: ${e.message||e}`); errs.push(String(e.message||e)); log(`✗ ${name}: ${esc(e.message||e)}`,"bad"); } }
    try{ await ewCfg(); }catch(e){} const pu=pdfUrl(made);
    if(pu){ log(`🖨 <a href="${esc(pu)}" target="_blank" rel="noopener">${made.length} neue Aufträge als PDF aus etron öffnen und drucken</a> <span class="muted">(Strg+P)</span>`,"ok"); if(pw&&!pw.closed) pw.location=pu; dlog("INFO",`Druck-PDF für ${made.length} Aufträge geöffnet`); } else if(pw&&!pw.closed) pw.close();
    const box=$("#eres"); if(box) box.scrollIntoView({behavior:"smooth",block:"center"});
    toast((errs.length?`${ok} Aufträge angelegt. Fehler: ${errs[0]}`:`${ok} Aufträge in etron angelegt`)+(lk?`. ${lk} Positionen waren schon in etron und wurden nur verknüpft.`:""), errs.length?12000:4000); return ok; };
  const ea=$("#eall"); if(ea) ea.onclick=()=>{ const cids=[...new Set(rows.filter(o=>S.customers[o.customerId]?.etronId).map(o=>o.customerId))];
    $("#eallc").innerHTML=` <button class="sm danger" id="eallok">Ja, ${cids.length} Aufträge anlegen</button>`; $("#eallok").onclick=async()=>{ const pw=prW(); $("#eallok").disabled=true; ea.disabled=true; await runEt(cids,pw); }; };
  const epr=$("#et-print"); if(epr) epr.onchange=()=>{ store("vb.etprint",epr.checked?"1":"0"); toast(epr.checked?"Neue Aufträge werden nach dem Anlegen zum Drucken geöffnet.":"Kein automatisches Drucken"); };
  const ecf=$("#et-conf"); if(ecf) ecf.onchange=async()=>{ if(needStaff()){ ecf.checked=!ecf.checked; return; } const on=ecf.checked; if(await write("config","odoo",{...odooCfg(),confirm:on},"set")){ dlog("INFO","Aufträge direkt bestätigen: "+(on?"an":"aus")); toast(on?"Aufträge werden ab jetzt direkt bestätigt.":"Aufträge werden wieder als Angebot angelegt."); } };
  app.querySelectorAll("[data-exs]").forEach(b=>b.onclick=async()=>{ const cid=b.dataset.exs, c=S.customers[cid], out=$("#exs-"+cid); b.disabled=true; out.textContent=" … suche";
    try{ const cands=await cetSearch(c); if(!cands.length){ out.innerHTML=` <span class="muted">In etron nicht gefunden. Auf der Kundenseite kannst du ihn neu anlegen.</span>`; b.disabled=false; return; }
      out.innerHTML=" "+cands.map((x,n)=>`<button class="sm${cands.length>1&&cetCm(x.p,cands)?" pri":""}" data-exp="${n}" title="passt: ${esc(x.why.join(", "))}">${cands.length>1&&cetCm(x.p,cands)?"★ Cardmarket · ":""}Nr. ${x.p.id}${x.p.ref?" · Ref. "+esc(String(x.p.ref)):""}: ${esc(x.p.name||"")} <span class="muted">${esc(etronTel(x.p))}</span></button>`).join(" ")+(cands.length>1?` <span class="muted">Mehrere Konten: richtiges wählen, am besten das Cardmarket-Konto.</span>`:"");
      out.querySelectorAll("[data-exp]").forEach(e=>e.onclick=async()=>{ if(needStaff()) return; const p=cands[+e.dataset.exp].p; const other=Object.values(S.customers).find(x=>x.id!==cid&&String(x.etronId||"").trim()===String(p.id));
        if(await write("customers",cid,{etronId:String(p.id),...(p.ref?{etronRef:String(p.ref)}:{})})){ const r=await etronFillContact(cid,p); toast(`etron-Nr. ${p.id} übernommen.`+fillMsg(r)+(other?` Achtung: ${other.name} hat dieselbe Nr.`:""),7000); } }); }
    catch(e){ out.innerHTML=` <span class="bad">✗ ${esc(e.message||e)}</span>`; b.disabled=false; } });
  app.querySelectorAll("[data-eone]").forEach(b=>b.onclick=async()=>{ const pw=prW(); b.disabled=true; await runEt([b.dataset.eone],pw); });
  $("#dl").onclick=async()=>{ const data=csv(rows); const name=`etron-auftraege-${today()}.csv`;
    if(S.downloads){ try{ await S.downloads.save({filename:name,data:new Blob([data],{type:"text/csv;charset=utf-8"})}); return; }catch(e){ if(e&&e.code==="dismissed") return; } }
    showText(data); toast("Download nicht verfügbar: Text unten markieren und kopieren."); };
  $("#cp").onclick=async()=>{ const data=csv(rows).slice(1); try{ await navigator.clipboard.writeText(data); toast("Kopiert"); }catch(e){ showText(data); } };
  $("#mk").onclick=()=>{ /* vb-v308: nur markieren, was auch in der CSV steht – Kunden ohne etron-Nr. lässt die CSV aus, sie bleiben offen */ const mkRows=rows.filter(o=>S.customers[o.customerId]?.etronId), skip=rows.length-mkRows.length;
    $("#mkc").innerHTML=` <button class="sm danger" id="mkok" ${mkRows.length?"":"disabled"}>${mkRows.length} Positionen markieren</button>${skip?` <span class="bad">${skip} Positionen ohne etron-Nr. bleiben offen (nicht in der CSV).</span>`:""}`; $("#mkok").onclick=async()=>{ try{ await pool(mkRows,o=>S.db.collection("orders").doc(o.id).update({status:"Auftrag angelegt"})); toast("Markiert"); }catch(e){ toast("Fehler: "+(e.message||e.code)); } }; };
  bindAuftrag();
}
function showText(t){ const ta=$("#ta"); ta.hidden=false; ta.value=t; ta.focus(); ta.select(); }

// ---------- Speicher-Anbindung
// Kleine Hülle mit der Form collection(c).doc(id).set/update/delete, damit die Ansichten unabhängig vom Speicher bleiben.
// ---------- Änderungsprotokoll: pro Monat eine Datei protokoll/JJJJ-MM.json in der Dropbox
const LOG_DIR = "protokoll";
const AREA = { games: "Spielsystem", orders: "Bestellung", products: "Produkt", customers: "Kunde", templates: "Vorlage", staff: "Mitarbeiter" };
const FIELD = { noWhatsapp: "Kein WhatsApp", firstName: "Vorname", lastName: "Nachname", status: "Status", qty: "Menge", alloc: "Zuteilung", comment: "Kommentar", productId: "Produkt", customerId: "Kunde", date: "Datum", staff: "Kürzel", choices: "Auswahl",
  name: "Name", contact: "Kontakt", note: "Notiz", etronId: "etron-Nr.", received: "Eingang", supplierOrdered: "Beim Lieferanten bestellt", supplierConfirmed: "Bestätigt", release: "Release",
  price: "Preis", etronPrice: "etron-Preis", archived: "Zuteilung abgeschlossen", restock: "Wartend auf Nachlieferung", series: "Serie", game: "Spiel", kuerzel: "Kürzel", unit: "Einheit", variant: "Variante", group: "Gruppe", text: "Text", msgName: "Name in Nachrichten", articleNo: "Artikelnummer", etronArtId: "etron-Artikel-ID", etronUrl: "etron-Link" };
const LOG_SKIP = new Set(["updatedAt", "_ft", "createdAt", "notDupes", "pairId", "order", "hidden"]);
function logVal(k, v){
  if (v == null || v === "") return "–";
  if (k === "productId") return S.products[v]?.name || v;
  if (k === "customerId") return S.customers[v]?.name || v;
  if (k === "choices") return (v || []).map(id => S.products[id]?.name || id).join(" oder ");
  if (typeof v === "boolean") return v ? "ja" : "nein";
  if (typeof v === "string" && /^\d{4}-\d\d-\d\d$/.test(v)) return fmtDate(v);
  const t = typeof v === "object" ? JSON.stringify(v) : String(v);
  return t.length > 60 ? t.slice(0, 57) + "…" : t;
}
function logChange(c, id, b, a){
  if (!AREA[c]) return;
  const bd = !b || b.deleted, ad = !a || a.deleted || a.hidden; if (bd && ad) return;
  const r = ad ? b : a; let text;
  if (bd) text = c === "orders" ? `Neu angelegt: Menge ${r.qty ?? "–"}, Status ${r.status || "–"}` : "Neu angelegt";
  else if (ad) text = "Gelöscht";
  else {
    const ch = [];
    for (const k of new Set([...Object.keys(b), ...Object.keys(a)])) {
      if (LOG_SKIP.has(k) || stable(b[k] ?? null) === stable(a[k] ?? null)) continue;
      if (k === "notified") { if (a[k]) ch.push(`Nachricht „${a[k].template}“ gesendet`); continue; }
      if (k === "pin") { ch.push(a[k] ? (b[k] ? "PIN geändert" : "PIN festgelegt") : "PIN entfernt"); continue; }
      ch.push(`${FIELD[k] || k}: ${logVal(k, b[k])} → ${logVal(k, a[k])}`);
    }
    if (!ch.length) return; text = ch.join("; ");
  }
  const name = c === "orders" ? `${S.customers[r.customerId]?.name || "?"} – ${orderLabel(r)}` : c === "staff" ? `${r.kuerzel} (${r.name || ""})` : (r.name || "");
  const link = c === "orders" ? (r.customerId ? "#kunde-" + r.customerId : "") : c === "products" ? "#produkt-" + id : c === "customers" ? "#kunde-" + id : "#einstellungen";
  logAdd({ area: AREA[c], ref: id, name, text, link: ad ? "" : link });
}
function openLog(){
  const m = today().slice(0, 7);
  if (S.logP?.m !== m) S.logP = { m, p: openLogMonth(m) };
  return S.logP.p;
}
async function openLogMonth(m){
  try { for (let i = localStorage.length - 1; i >= 0; i--) { const k = localStorage.key(i); if (k && k.startsWith("vb.log:") && k !== "vb.log:" + m) localStorage.removeItem(k); } } catch (e) { }
  const d = new SyncDoc(S.provider, `${LOG_DIR}/${m}.json`, null, "vb.log:" + m);
  if (!(await d.loadCache())) d.obj = { meta: { version: 1, updatedAt: 0 }, log: {} };
  let n = -1; d.on(() => { const c = Object.keys(d.obj?.log || {}).length; if (c !== n) { n = c; if (h0() === "protokoll") render(); } });
  S.log = { m, doc: d }; d.scheduleSync(1500);
  return d;
}
function logAdd(e){
  const t = now(); const entry = { t, staff: staff() || "?", ...e, updatedAt: t };
  openLog().then(d => d.update(o => { (o.log ||= {})[newId("l")] = entry; })).catch(err => console.warn("Protokoll", err));
}
const lnorm = s => (s || "").toLowerCase().replace(/ß/g, "ss").normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
const fmtTime = t => new Date(t).toLocaleString("de-AT", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
S.lg = { m: null, q: "", months: null, data: {} };
document.addEventListener("click", e => { const a = e.target.closest("[data-logq]"); if (a) { S.lg.q = a.dataset.logq; S.lg.m = null; } });
function renderLog(){
  const cur = S.log?.m || today().slice(0, 7); const m = S.lg.m || cur;
  if (!S.lg.months) { S.lg.months = [cur];
    S.provider.list(LOG_DIR).then(ns => { S.lg.months = [...new Set([cur, ...ns.filter(x => /^\d{4}-\d\d\.json$/.test(x)).map(x => x.slice(0, 7))])].sort().reverse(); if (h0() === "protokoll") render(); }).catch(() => {}); }
  let list = m === cur ? Object.values(S.log?.doc.obj?.log || {}) : S.lg.data[m];
  if (list === undefined) { S.lg.data[m] = null;
    S.provider.read(`${LOG_DIR}/${m}.json`).then(r => { S.lg.data[m] = Object.values(r?.data?.log || {}); render(); }).catch(e => { S.lg.data[m] = []; toast("Protokoll nicht lesbar: " + e.message); render(); }); }
  const words = lnorm(S.lg.q).split(/\s+/).filter(Boolean);
  const rows = (list || []).filter(e => e && !e.deleted).filter(e => { const hay = lnorm([fmtTime(e.t), e.staff, e.area, e.name, e.text].join(" ")); return words.every(w => hay.includes(w)); }).sort((a, b) => b.t - a.t);
  const MAX = 500;
  const monthName = k => new Date(k + "-15").toLocaleDateString("de-AT", { month: "long", year: "numeric" });
  app.innerHTML = `<div class="row spread"><div><h1>Protokoll</h1><p class="sub">Alle Änderungen mit Kürzel und Uhrzeit. Gespeichert pro Monat ${S.provider.kind === "local" ? "in diesem Browser" : "in der Dropbox unter Apps › TCG Preorder › protokoll"}.</p></div></div>
  <div class="panel"><div class="row"><input id="lq" type="search" placeholder="Suchen: Kunde, Produkt, Kürzel, Status, Datum …" value="${esc(S.lg.q)}" style="flex:1 1 260px">
    <select id="lm">${S.lg.months.map(k => `<option value="${k}" ${k === m ? "selected" : ""}>${monthName(k)}</option>`).join("")}</select></div>
  <p class="muted">${list === null ? "Wird geladen …" : `${rows.length} ${rows.length === 1 ? "Eintrag" : "Einträge"}${rows.length > MAX ? `, die neuesten ${MAX} werden angezeigt` : ""}`}</p>
  <div class="tablebox"><table><thead><tr><th>Zeit</th><th>Kürzel</th><th>Bereich</th><th>Betrifft</th><th>Änderung</th></tr></thead><tbody>
  ${rows.slice(0, MAX).map(e => `<tr><td class="nowrap">${fmtTime(e.t)}</td><td>${esc(e.staff || "")}</td><td>${esc(e.area || "")}</td><td>${e.link ? `<a href="${esc(e.link)}">${esc(e.name || "")}</a>` : esc(e.name || "")}</td><td>${esc(e.text || "")}</td></tr>`).join("") || `<tr><td colspan="5" class="empty">${list === null ? "" : "Keine Einträge."}</td></tr>`}
  </tbody></table></div></div>`;
  $("#lq").oninput = e => { S.lg.q = e.target.value; render(); };
  $("#lm").onchange = e => { S.lg.m = e.target.value; render(); };
}
function makeDb(doc){
  const logged = (c, id, fn) => { const before = clone(doc.obj?.[c]?.[id]); fn(); try { logChange(c, id, before, doc.obj?.[c]?.[id]); } catch (e) { console.warn("Protokoll", e); } };
  const col = c => ({ doc: id => ({
    set: async d => logged(c, id, () => doc.update(o => { const old=(o[c] ||= {})[id]; const t=Math.max(now(), (old?.updatedAt||0)+1); o[c][id] = { ...d, _ft: {"*": t}, updatedAt: t }; })),
    update: async d => { const cur = doc.obj[c]?.[id]; if (!cur || cur.deleted) throw { code: "not_found", message: "Eintrag gibt es nicht mehr" };
      logged(c, id, () => doc.update(o => { const old=o[c][id]; const t=Math.max(now(), (old.updatedAt||0)+1); const ft=old._ft?{...old._ft}:{"~":old.updatedAt||0}; for(const f of Object.keys(d)) ft[f]=t;
        o[c][id] = { ...old, ...d, _ft: ft, updatedAt: t }; })); },
    delete: async () => logged(c, id, () => doc.update(o => { const old=(o[c] ||= {})[id]; o[c][id] = { deleted: true, updatedAt: Math.max(now(), (old?.updatedAt||0)+1) }; })),
  }) });
  return { collection: col };
}
function saveFile(filename, blob){
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = filename;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
S.downloads = { save: async ({ filename, data }) => saveFile(filename, data) };

const live = m => Object.fromEntries(Object.entries(m || {}).filter(([, v]) => v && !v.deleted).map(([id, v]) => [id, { id, ...v }]));
function pull(){
  const o = S.doc.obj || {};
  S.products = live(o.products); S.customers = live(o.customers); S.orders = live(o.orders); S.templates = live(o.templates); S.staff = live(o.staff); S.config = live(o.config); S.games = live(o.games); drawStaffList();
  S.loaded = { p: true, c: true, o: true };
  drawGames(); relBackfill();
}
// vb-v250: schon gesendete Release-Infos (vor vb-v250 ohne „Nachricht gesendet“) einmalig nachtragen
function relBackfill(){ if(S.relBf) return; const os=Object.values(S.orders||{}).filter(o=>o.relInfo?.date&&(!o.notified||String(o.notified.date||"")<o.relInfo.date)); if(!os.length) return; S.relBf=true;
  setTimeout(()=>{ const t=relTpl(); pool(os,o=>S.db.collection("orders").doc(o.id).update({notified:{date:o.relInfo.date,template:t?.name||"Releaseinfo",tid:t?.id||"t-release",staff:o.relInfo.staff||""}})).then(()=>dlog("INFO",`Release-Info: ${os.length} als Nachricht gesendet nachgetragen`)).catch(()=>{ S.relBf=false; }); },500); }
const SYNC_TXT = { idle: "–", syncing: "Speichert …", ok: "Gespeichert", offline: "Offline, wird nachgeholt", error: "Fehler beim Speichern" };
function drawSync(){
  const el = $("#sync"); if (!el || !S.doc) return;
  el.className = "sync " + S.doc.status;
  el.querySelector("span").textContent = S.provider.kind === "local" ? "Nur dieser Browser" : SYNC_TXT[S.doc.status] || S.doc.status;
  // Einstellungen → Speicher: Status laufend nachführen (war nur beim Öffnen der Seite gesetzt und blieb auf „Speichert …“ stehen)
  const st = $("#sync-st"); if (st) st.textContent = SYNC_TXT[S.doc.status] || S.doc.status;
  const er = $("#sync-err"); if (er) er.textContent = S.doc.error ? "(" + S.doc.error + ")" : "";
  el.title = S.doc.error || (S.doc.lastSync ? "Zuletzt abgeglichen " + new Date(S.doc.lastSync).toLocaleTimeString("de-AT") : "");
}

// ---------- Import / Sicherung
function toMaps(d){
  // vb-v308: eingespielte Einträge gelten als jetzt ersetzt (neuer Zeitstempel, _ft "*"). Mit dem alten Zeitstempel hat der nächste
  // Dropbox-Abgleich den neueren Stand wieder hergestellt und die Sicherung war wirkungslos.
  const t = now(); const map = (arr, cur) => Object.fromEntries((arr || []).map(({ id, _ft, ...r }) => { const t2 = Math.max(t, (cur?.[id]?.updatedAt || 0) + 1); return [id, { ...r, _ft: { "*": t2 }, updatedAt: t2 }]; }));
  const o = S.doc?.obj || {};
  return { products: map(d.products, o.products), customers: map(d.customers, o.customers), orders: map(d.orders, o.orders) };
}
function importObj(d){
  if (!d || !Array.isArray(d.products) || !Array.isArray(d.customers) || !Array.isArray(d.orders)) { toast("Diese Datei ist keine Vorbestellungs-Sicherung."); return false; }
  const m = toMaps(d);
  S.doc.update(o => { for (const k of ["products", "customers", "orders"]) o[k] = { ...(o[k] || {}), ...m[k] }; });
  logAdd({ area: "Import", name: "Sicherung", text: `Sicherung eingespielt: ${d.products.length} Produkte, ${d.customers.length} Kunden, ${d.orders.length} Bestellungen` });
  setGame("Alle");
  toast(`Übernommen: ${d.products.length} Produkte, ${d.customers.length} Kunden, ${d.orders.length} Bestellungen`);
  location.hash = "produkte"; return true;
}
async function importFile(file, st){
  if (!file) return;
  try { const d = JSON.parse(await file.text()); if (importObj(d) && st) st.textContent = ""; }
  catch (e) { if (st) st.textContent = "Datei nicht lesbar: " + e.message; }
}
function backupData(){
  const arr = m => Object.values(m).map(x => ({ ...x }));
  return { format: "vorbestellungen-v1", exportedAt: new Date().toISOString(), products: arr(S.products), customers: arr(S.customers), orders: arr(S.orders) };
}
// Erfundene Beispieldaten nur für „Nur ausprobieren“
function demoData(){
  const d = today();
  return { format: "vorbestellungen-v1",
    products: [ { id: "p-demo-op", name: "OP-Beispielset", group: "OP-Beispielset", variant: "", release: "2027-03-01", game: "One Piece", unit: "Display", received: 5, archived: false },
                { id: "p-demo-pk", name: "Pokémon Beispiel-ETB", group: "Pokémon Beispiel-ETB", variant: "", release: "Q2 2027", game: "Pokémon", unit: "Stück", received: null, archived: false } ],
    customers: [ { id: "c-demo-1", name: "Anna Beispiel", contact: "", note: "Beispielkunde" }, { id: "c-demo-2", name: "Beispiel Anna", contact: "", note: "Beispiel für eine Dublette" }, { id: "c-demo-3", name: "Max Muster", contact: "", note: "" } ],
    orders: [ { id: "o-demo-1", productId: "p-demo-op", customerId: "c-demo-1", qty: 3, date: d, staff: "XX", status: "Offen", alloc: null, comment: "", createdAt: d },
              { id: "o-demo-2", productId: "p-demo-op", customerId: "c-demo-3", qty: 4, date: d, staff: "XX", status: "Offen", alloc: null, comment: "", createdAt: d },
              { id: "o-demo-3", productId: "p-demo-pk", customerId: "c-demo-2", qty: 1, date: d, staff: "XX", status: "Warteliste", alloc: null, comment: "", createdAt: d } ] };
}

// ---------- Einstellungen
const WIKI = [
  ["So funktioniert das Programm", `<p>Die App ersetzt die Excel-Warteliste. Es gibt drei Dinge: <b>Produkte</b> (z. B. ein Display oder eine ETB), <b>Kunden</b> und <b>Bestellungen</b> (Kunde X möchte Y Stück von Produkt Z).</p>
    <p>Alle Daten liegen in unserer Dropbox und gleichen sich automatisch zwischen allen Geräten ab. Oben rechts siehst du, ob gespeichert ist. Jede Änderung wird mit deinem Kürzel im <a href="#protokoll">Protokoll</a> festgehalten.</p>
    <p>Oben kannst du nach Spiel filtern (One Piece, Pokémon, Riftbound, Magic, Yu-Gi-Oh! oder Alle).</p>`],
  ["Bevor du loslegst: Kürzel eintragen", `<p>Jeder Mitarbeiter wird einmal unter Einstellungen → <b>Mitarbeiter</b> mit Kürzel und Vorname angelegt. Der Vorname steht dann unter den Kundennachrichten, das Kürzel intern bei Bestellungen und im Protokoll.</p><p>Die PCs werden geteilt: Klick beim Arbeitsbeginn oben rechts auf <b>„Wer bist du?“</b> und wähle deinen Namen. Spätestens beim Anlegen einer Bestellung oder beim Senden einer Nachricht fragt die App danach. Die Auswahl gilt nur für dieses Fenster und wird nach 30 Minuten ohne Eingabe oder beim Schließen der App gelöscht. Wer übernimmt, klickt auf den Namen oben rechts und wählt sich selbst. Solange das Feld rot ist, kannst du keine Bestellungen anlegen und keine Nachrichten senden.</p>`],
  ["Neuen Artikel (Produkt) anlegen", `<ol><li>Reiter <b>Produkte</b> öffnen und ganz nach unten zu „Neues Produkt anlegen“ scrollen.</li>
    <li>Produktname eintragen, Spiel wählen, Release (Datum, „Q3 2027“ oder leer) und Einheit (Display, Case, Stück).</li>
    <li><b>Anlegen</b> klicken. Die Produktseite öffnet sich.</li></ol>
    <p>Varianten (Decks, Artworks) als eigenes Produkt anlegen, z. B. „ST45 | Rot“. Gehören zwei Produkte zu einem Doppel-Release, auf beiden Produktseiten unter <b>Produktdaten</b> dieselbe <b>Serie</b> eintragen. Dann gibt es eine gemeinsame Liste („Ganze Serie zuteilen“).</p>`],
  ["Vorbestellung aufnehmen (und neuen Kunden anlegen)", `<ol><li>Produkt in der Liste anklicken (oder einen Kunden unter <b>Kunden</b> öffnen).</li>
    <li>Bei „Neue Bestellung erfassen“ im Feld <b>Kunde</b> den Namen (oder Telefon / etron-Nr.) eintippen und den Kunden aus der Liste <b>auswählen</b>. Ohne ausgewählten Kunden kann keine Bestellung gespeichert werden.</li>
    <li>Gibt es den Kunden noch nicht: <b>+ Neuer Kunde</b> anklicken (auch unter <b>Kunden</b> oben rechts) und Vorname, Nachname und Telefon eintragen. Die App zeigt ähnliche Kunden an (Name oder gleiche Telefonnummer). Ist es einer davon, bitte diesen anklicken statt neu anzulegen.</li>
    <li>Menge, Bestelldatum und eventuell einen Kommentar eintragen. Stehen mehrere Produkte in einer gemeinsamen Liste (Serie), gibt es ein Mengenfeld je Produkt, z. B. IB-09: 2 und IB-10: 1, plus „egal welches“ für Kunden, denen es egal ist. Ein weiteres Produkt kommt über <b>+ Weiteres Produkt in diese Liste</b> auf der Produktseite dazu.</li>
    <li><b>Speichern</b>.</li></ol>
    <p>Danach beim Kunden (Reiter <b>Kunden</b>, Name anklicken) <b>Telefon/E-Mail</b> und, wenn bekannt, die <b>etron-Kundennummer</b> eintragen. Die Telefonnummer braucht man für WhatsApp-Nachrichten, die etron-Nr. für den Export.</p>
    <p>Größere Listen können unter Einstellungen → „Excel-Liste importieren“ auf einmal eingelesen werden.</p>`],
  ["etron auf einem PC einrichten (einmalig)", `<ol><li>Die App in <b>Chrome</b> öffnen (https://electronicfallout.github.io/TCG-Preorder/) und mit der Dropbox verbinden (Einladungscode aus Einstellungen → Kollegen einladen).</li>
    <li>Als App installieren: Chrome-Menü ⋮ → „Streamen, speichern und teilen“ → „Seite als App installieren“. Dann gibt es ein eigenes Fenster und ein Symbol auf dem Desktop.</li>
    <li>Erweiterung laden: in Chrome <span class="mono">chrome://extensions</span> öffnen → oben rechts <b>Entwicklermodus</b> einschalten → <b>Entpackte Erweiterung laden</b> → den Ordner <span class="mono">erweiterung</span> aus dem Dropbox-Ordner wählen. Den Ordner danach nicht verschieben.</li>
    <li>App neu laden. Unter Einstellungen → etron-Schnittstelle steht dann „✓ Erweiterung aktiv“. Den Zugang muss nur ein PC einmal speichern (liegt in der Dropbox).</li>
    <li>Zugang anlegen (nur einmal): in etron mit dem <b>Firmenkonto</b> anmelden (Benutzertyp „Interner Benutzer“ mit Verkaufsrechten, nicht das private Konto) → API &amp; Hooks → Authentication → Client Credentials. Adresse, Client Key und Secret unter Einstellungen → etron eintragen und „Verbindung testen“.</li>
    <li>Danach einmal in der Kundenliste <b>„Mit etron abgleichen“</b> und bei den Produkten oben <b>„Artikel in etron suchen“</b> → „Übernehmen“.</li></ol>`],
  ["Kunden per WhatsApp benachrichtigen (nacheinander)", `<ol><li>Auf der Produkt- oder Serienseite oben bei den Bestellungen auf <b>„📱 WhatsApp nacheinander“</b> klicken. Die Zahl sagt, wie viele Nachrichten noch offen sind (Abholung, Storno, Warteliste).</li>
    <li>Die App zeigt den ersten Kunden mit dem fertigen Text (Vorlage mit {Stück}, {Tag} usw.). Der Text kann vorher noch geändert werden. „Abholung ab“ setzt das Datum für alle.</li>
    <li><b>„WhatsApp öffnen und weiter“</b>: WhatsApp öffnet sich mit dem Text, dort nur noch <b>Senden</b> drücken. Die Nachricht wird in der App als gesendet markiert, und der nächste Kunde kommt.</li>
    <li>Ohne Telefonnummer oder mit „kein WhatsApp“: Text kopieren oder überspringen. Übersprungene stehen am Ende in der Liste.</li>
    <li>Oben wählst du, ob die <b>WhatsApp-App am PC</b> (empfohlen) oder <b>WhatsApp Web</b> geöffnet wird. Beim ersten Mal fragt Chrome, ob WhatsApp geöffnet werden darf: „Immer erlauben“ anhaken.</li></ol>`],
  ["Ware ist da: zuteilen", `<ol><li>Auf der Produktseite unter Produktdaten den <b>Wareneingang</b> eintragen. Ist eine <b>Verpackungseinheit</b> hinterlegt (z. B. 8 Displays pro Karton), kann die Menge auch direkt in VE eingetragen werden; die Stückzahl wird dann ausgerechnet.</li>
    <li>Bei „Zuteilung“ wählen: <b>Proportional</b> (fair verteilt) oder <b>Nach Bestelldatum</b>. Mit <b>„Jeder mind. 1 Stück“</b> bekommt zuerst jeder Kunde eins (reicht die Ware nicht für alle, nach Bestelldatum), der Rest wird dann wie gewählt verteilt. Dann <b>Vorschlag berechnen</b>.</li>
    <li>Vorschlag prüfen, eventuell einzelne Zahlen in der Tabelle ändern, dann <b>Vorschlag übernehmen</b>.</li>
    <li><b>Zuteilung abschließen</b> setzt alle Bestellungen mit Zuteilung auf „Zugeteilt“. Wer nichts bekommt, kann auf „Warteliste“ gesetzt werden.</li>
    <li>Wird danach wieder etwas frei (Storno oder Nachlieferung im Wareneingang erhöhen), erscheint <b>„Freie Menge nachzuteilen“</b>. Bestehende Zuteilungen bleiben, nur die freie Menge wird an Warteliste und Teil-Zuteilungen verteilt.</li></ol>`],
  ["Auftrag in etron anlegen", `<p>Reiter <b>etron-Export</b> zeigt alle zugeteilten Bestellungen nach Kunde. Den Auftrag in etron anlegen und danach den <b>Haken</b> in der Spalte „Auftrag“ setzen. Der Haken geht auch direkt auf der Produktseite. Ohne etron-Nr. beim Kunden bitte zuerst die Nummer nachtragen.</p>`],
  ["Kunden benachrichtigen", `<p>In jeder Bestellzeile gibt es zwei Knöpfe:</p>
    <ul><li><b>📋 Abholung / Storno / Warteliste</b>: kopiert mit einem Klick den passenden Text (mit Spiel, Produkt und Abholdatum heute). In WhatsApp oder SMS einfügen. Die Nachricht gilt danach als gesendet.</li>
    <li><b>Nachricht</b>: öffnet das Fenster zum Anpassen (anderes Abholdatum, andere Vorlage, eigener Text) und kann WhatsApp oder E-Mail direkt öffnen.</li></ul>
    <p>Im Filter „aktiv“ stehen neben offenen Bestellungen und der Warteliste auch alle, bei denen die Nachricht (Abholung, Storno, Warteliste) noch nicht gesendet ist. Mit 📱 startest du WhatsApp für einen einzelnen Kunden, im Nachrichtenfenster kannst du eine Nachricht wieder „als ungesendet markieren“.</p>
    <p>Farbe des Nachricht-Knopfs: <span class="pill" style="background:#1d4ed8;color:#fff">blau</span> noch nichts gesendet, <span class="pill" style="background:#17803d;color:#fff">grün</span> Abholnachricht gesendet, <span class="pill" style="background:#f5c518;color:#1f1a00">gelb</span> Warteliste, <span class="pill" style="background:#b42318;color:#fff">rot</span> Storno. Ändert sich der Status (z. B. von Warteliste auf Zugeteilt), wird der Knopf wieder blau. Im Filter über der Bestellliste zeigt „Nachricht noch nicht gesendet“ alle, die noch eine Nachricht brauchen. Die Texte lassen sich unten unter „Nachrichtenvorlagen“ ändern.</p>`],
  ["Abholungen: Erinnerung an etron-Aufträge", `<ol><li>Oben auf <b>„Abholungen“</b>. Die Zahl im Menü zeigt, wie viele Erinnerungen fällig sind (wird alle 30 Minuten aus etron gelesen).</li>
    <li>Die Liste zeigt alle bestätigten etron-Aufträge, deren Ware reserviert ist („Bereit“), aber noch nicht abgeholt wurde, mit Tagen seit der Reservierung.</li>
    <li><b>„🔔 Alle fälligen nacheinander“</b> oder bei einem Auftrag <b>„Erinnern“</b>. Lokale Kunden: WhatsApp öffnet sich mit fertigem Text, senden, dann „Gesendet“. Onlineshop-Kunden: „E-Mail über etron senden“ (geht an die E-Mail im etron-Kunden und steht im Auftrag).</li>
    <li>Jede Erinnerung steht als interne Notiz „Abholerinnerung 1 per WhatsApp am …“ im etron-Auftrag. Nach der letzten Erinnerung steht der Auftrag unter „Nicht abgeholt“.</li></ol>
    <p>Zeitplan (Standard: nach 7 Tagen, dann nach weiteren 7, höchstens 2) unten auf der Seite. Text: Vorlage „Abholerinnerung Auftrag“ unter Nachrichtenvorlagen. Onlineshop-Aufträge mit Versand werden nicht erinnert (Reiter „Versand offen“).</p>`],
  ["Abholung, Storno, Doppelte", `<ul><li>Holt der Kunde ab: Status auf <b>Abgeholt</b> setzen.</li>
    <li>Storniert ein Kunde: Status auf <b>Storniert</b>. Die App fragt dann, ob die frei gewordene Ware an jemand anderen gehen soll.</li>
    <li>Reiter <b>Dubletten</b> zeigt Kunden, die vermutlich doppelt angelegt sind. Dort zusammenführen oder als „Kein Duplikat“ markieren.</li>
    <li>Wer hat was geändert? Reiter <b>Protokoll</b>, oder „Verlauf“ bei Kunde oder Produkt.</li></ul>`],
];
const wikiPanel = () => `<div class="panel"><h2>Kurzanleitung</h2>${WIKI.map(([t,b])=>`<details class="wiki"><summary>${t}</summary><div>${b}</div></details>`).join("")}</div>`;
function renderSettings(){
  const isDb = S.provider.kind === "dropbox", isDisk = S.provider.kind === "disk";
  app.innerHTML = `<div><h1>Einstellungen</h1><p class="sub">Version ${esc(APP_VERSION)} · ${isDisk ? `Programm auf diesem PC · Daten im Ordner <span class="mono">${esc(S.desktop.folder)}</span>` : isDb ? "Daten in der Dropbox (App-Ordner, Datei vorbestellungen.json)" : "Nur ausprobieren: Daten liegen nur in diesem Browser"}</p></div>
  ${wikiPanel()}
  <div class="panel"><h2>Speicher</h2><p>Status: <b id="sync-st">${esc(SYNC_TXT[S.doc.status] || S.doc.status)}</b> <span class="muted" id="sync-err">${S.doc.error ? `(${esc(S.doc.error)})` : ""}</span></p>
    <div class="row"><button id="syncnow">Jetzt abgleichen</button>${isDisk ? `<button id="openlog">Log öffnen</button><button id="openlogdir">Log-Ordner öffnen</button><button id="quit" class="danger">Programm beenden</button>` : `<button id="logout" class="danger">${isDb ? "Dropbox auf diesem Gerät trennen" : "Ausprobieren beenden"}</button>`}</div>
    <p class="muted">${isDisk ? "Der Dropbox-Client gleicht den Ordner zwischen den PCs ab. Speichern zwei PCs gleichzeitig, führt das Programm die Konfliktkopien automatisch zusammen." : "Trennen entfernt nur den Zugang auf diesem Gerät. Die Daten in der Dropbox bleiben."}</p></div>
  ${isDisk ? migratePanel() : ""}
  ${isDb ? `<div class="panel"><h2>Kollegen einladen</h2>
    <p class="muted">Mit diesem Code kann ein weiteres Gerät auf denselben Dropbox-App-Ordner zugreifen (nicht auf den Rest der Dropbox). Nur an Mitarbeiter weitergeben.</p>
    <div class="row"><button id="inv">Einladungscode anzeigen</button></div><textarea id="invt" hidden rows="3" style="width:100%" readonly></textarea></div>` : ""}
  ${etronPanel()}
  ${etronApiPanel()}
  ${etronOn()||S.config?.webshop?webshopPanel(WEB_CTX):""}
  ${heoApiPanel()}
  ${paPanel()}
  ${betaPanel()}
  ${fixPanel()}
  ${waPanel()}
  ${gamesPanel()}
  ${staffPanel()}
  ${templatesPanel()}
  <div class="panel"><h2>Sicherung</h2>
    <div class="row"><button id="bk2">Alle Daten herunterladen (JSON)</button></div>
    <p class="muted">Importieren ergänzt bzw. überschreibt Einträge mit gleicher ID. Dropbox hebt frühere Versionen der Datei 30 Tage auf.</p>
    <div class="row"><input type="file" id="impf2" accept=".json,application/json"><span id="impst2" class="muted"></span></div></div>
  <div class="panel"><h2>Excel-Liste importieren</h2>
    <p class="muted">Liest eine Excel-Liste (z. B. Name, Telefon, E-Mail, Produkt A, Produkt B) nur hier im Browser ein. In den Produktspalten zählt eine Zahl als Menge, jeder andere Eintrag als 1 Stück.</p>
    <div class="row"><input type="file" id="xlf" accept=".xlsx,.xls,.csv"></div><div id="xlui"></div></div>`;
  $("#xlf").onchange = e => xlStart(e.target.files[0]);
  $("#syncnow").onclick = () => S.doc.sync(); bindTemplates(); bindStaff(); bindGames(); bindEtron(); bindEtronApi(); bindWebshop(WEB_CTX); bindHeoApi(); bindPa(); bindFix(); bindBeta(); document.querySelectorAll('input[name="wamode"]').forEach(r=>r.onchange=()=>{ setWaMode(r.value); toast(r.value==="web"?"WhatsApp Web wird verwendet":"WhatsApp-App am PC wird verwendet"); });
  if (isDisk) { bindMigrate();
    $("#openlog").onclick = () => desk("/api/openlog", { method: "POST" }).then(r => r.json()).then(j => toast("Log: " + j.path, 6000));
    $("#openlogdir").onclick = () => desk("/api/openlog?folder=1", { method: "POST" }).then(r => r.json()).then(j => toast("Ordner: " + j.path, 6000)); $("#quit").onclick = async () => { await S.doc.sync(); try { await desk("/api/quit", { method: "POST" }); } catch (e) {}
    app.innerHTML = `<div class="panel setup"><h1>Programm beendet</h1><p class="sub">Alle Änderungen sind gespeichert. Dieses Fenster kann geschlossen werden.</p></div>`; setTimeout(() => window.close(), 800); }; }
  if ($("#logout")) $("#logout").onclick = () => { $("#logout").outerHTML = `<button id="lo2" class="danger">Wirklich trennen?</button>`; $("#lo2").onclick = () => { LS.del("vb.cred"); LS.del("vb.cache"); location.hash = ""; location.reload(); }; };
  const inv = $("#inv"); if (inv) inv.onclick = () => { const t = $("#invt"); t.hidden = false; t.value = makeInvite(S.cred); t.select(); };
  $("#bk2").onclick = () => saveFile(`vorbestellungen-sicherung-${today()}.json`, new Blob([JSON.stringify(backupData(), null, 1)], { type: "application/json" }));
  $("#impf2").onchange = e => importFile(e.target.files[0], $("#impst2"));
}

// ---------- etron-Artikel aus der App anlegen (BETA, Tommy 28.11.): nur sichtbar, wenn TU angemeldet ist und es auf diesem PC eingeschaltet hat.
// Einzeln (auch aus einem heo-Link), aus einer Liste (Excel/CSV) oder aus einer eingefügten heo-Bestellung. Vor dem Anlegen Abgleich mit vorhandenen etron-Artikeln.
// vb-v326 (Tommy, 11.12.): Rechte je Mitarbeiter statt „nur TU + Beta-Schalter“. TU (mit PIN) hat alles und vergibt die Haken unter Einstellungen → Mitarbeiter.
const RIGHTS=[["art","Artikel anlegen","einzeln, aus Liste/Bestellung, direkt von der Händlerseite, fehlende Angaben bei vorhandenen Artikeln ergänzen"],["gw","Games Workshop","Reiter Games Workshop: Order-Pad, Bestellung, Mindestbestand"],["preis","Preise ändern","Preisabgleich GW/Asmodee, Verkaufspreis und EK vorhandener Artikel ändern"],["fix","Korrekturen","Lieferant korrigieren/ersetzen, Hauptlieferant, Displays als Set, Aufräumen, vorhandene Bilder ersetzen"]];
function isAdmin(){ try{ const m=staffRec(); if(!Object.keys(S.staff||{}).length) return staff()==="TU"; return !!m&&m.kuerzel==="TU"&&!!m.pin; }catch(e){ return false; } }
function can(r){ try{ return isAdmin() || !!staffRec()?.rights?.[r]; }catch(e){ return false; } }
function betaOk(){ return can("art"); }
function betaOn(){ return can("art"); }
function betaNav(){ try{ const nav=document.querySelector("#nav"); if(!nav) return; let a=nav.querySelector('a[data-v="etartikel"]');
  const em=nav.querySelector('[data-dd="etron"] .navmenu');
  if(can("art")&&!a){ a=document.createElement("a"); a.href="#etartikel"; a.dataset.v="etartikel"; a.textContent="Artikel anlegen"; em.insertBefore(a, em.firstChild); }
  if(!can("art")&&a){ a.remove(); a=null; if(h0().startsWith("etartikel")) render(); }
  let g=nav.querySelector('a[data-v="gw"]'); if(can("gw")&&!g){ g=document.createElement("a"); g.href="#gw"; g.dataset.v="gw"; g.textContent="Games Workshop"; if(a) a.after(g); else em.insertBefore(g, em.firstChild); }
  if(!can("gw")&&g){ g.remove(); if(h0()==="gw") render(); } }catch(e){} }
document.addEventListener("click", e => { const b=e.target.closest?.("[data-hash]"); if(b){ e.preventDefault(); location.hash=b.dataset.hash; } });
function betaPanel(){ return ""; /* vb-v326: Beta-Schalter entfällt, Freigabe über die Rechte je Mitarbeiter */
  return `<div class="panel"><h2>Beta-Funktionen <span class="pill s-Warteliste">nur TU</span></h2>
    <label class="row" style="gap:8px"><input type="checkbox" id="beta-on" ${store("vb.beta")==="1"?"checked":""}> etron-Artikel aus der App anlegen (einzeln, per heo-Link, aus einer Liste oder einer eingefügten heo-Bestellung)</label>
    <p class="muted">Diesen Bereich sieht nur TU. Eingeschaltet wird nur auf diesem PC, und nur solange TU angemeldet ist. ${betaOn()?`<a href="#etartikel">Zur Artikelanlage</a>`:""}</p></div>`; }
function bindBeta(){ const b=$("#beta-on"); if(b) b.onchange=()=>{ store("vb.beta", b.checked?"1":"0"); betaNav(); render(); toast(b.checked?"Beta eingeschaltet: oben gibt es jetzt „Artikel anlegen“.":"Beta ausgeschaltet"); }; }

const ART = { pid:undefined, f:{}, lists:null, loading:false, supX:[], dup:null, force:false, busy:false, res:"", scrSt:"", L:null };
const artDef = () => { try{ return JSON.parse(store("vb.artdef")||"{}")||{}; }catch(e){ return {}; } };
const artDefSave = o => store("vb.artdef", JSON.stringify({...artDef(),...o}));
const ART_COMMON = ["supplier","categ","tax","pos","type","pub","imgRepl","resp","respName","publish","oos"];
const artMapStored = () => { try{ return JSON.parse(store("vb.artmap")||"{}")||{}; }catch(e){ return {}; } };
// Erkannte Felder; fehlt etwas, gilt was etron von sich aus hat (z. B. Herstellercode = manufacturer_pref)
const artMap = () => { const M=artMapStored(), A=ART.lists?.auto||{}; return {...M, herst:M.herst||A.herst||"", pub:M.pub||A.pub||"", desc:M.desc||A.desc||"", resp:M.resp||A.resp||"", publ:M.publ||A.publ||"", oos:M.oos||A.oos||"", disc:!!(M.disc||A.disc)}; };
// Verkaufspreis: x,95 bis x,99 wird auf den nächsten Euro aufgerundet (Tommy, 28.11.: 19,99 → 20)
const vkRound = x => x==null?null:(Math.round(x*100)%100>=95?Math.ceil(x):x);
const HEO_BASE = location.hostname==="localhost" ? "http://127.0.0.1:8792" : "https://www.heo.com";   // localhost: nur zum Testen mit einer nachgebauten heo-Seite
const HEO_URL = code => `${HEO_BASE}/de/de/product/${encodeURIComponent(code)}`;
const isHeo = u => /^https:\/\/(www\.)?heo\.com\//i.test(String(u||"")) || (location.hostname==="localhost" && String(u||"").startsWith(HEO_BASE));
const r2 = x => x==null?null:Math.round(x*100)/100;
// 1.4: Cubegolem-Artikelseiten und WPN-Produktseiten (Booster-EAN) über die Erweiterung lesen
const isCube = u => /^https:\/\/(www\.)?cubegolem\.si\/([a-z]{2}\/)?product\//i.test(String(u||"")) || (location.hostname==="localhost" && /^http:\/\/127\.0\.0\.1:8792\/cube\//.test(String(u||"")));
// 1.13: Blackfire-Artikelseiten (…/en-gb/<name>-<Item No.>), Lieferant „ADC Blackfire Entertainment“
const isBf = u => /^https:\/\/(www\.)?blackfire\.eu\/[a-z]{2}-[a-z]{2}\/(?:[A-Za-z0-9-]+\/){0,4}(?:[A-Za-z0-9-]+-)?\d{3,8}([?#].*)?$/i.test(String(u||"")) || (location.hostname==="localhost" && /^http:\/\/127\.0\.0\.1:8792\/bf\//.test(String(u||"")));
// 1.22: Asmodee-Produktseiten (retail.asmodee.de/<slug>.html), Lieferant „Asmodee GmbH“, Login nötig
const isAsm = u => /^https:\/\/retail\.asmodee\.de\/[A-Za-z0-9-]+\.html([?#].*)?$/i.test(String(u||"")) || (location.hostname==="localhost" && /^http:\/\/127\.0\.0\.1:8792\/asm\/[A-Za-z0-9-]+\.html/.test(String(u||"")));
// Amigo (Tommy, 30.11.): amigo-webshop.de/de-de/products/<id>
const isAmigo = u => /^https:\/\/(www\.)?amigo-webshop\.de\/[a-z]{2}-[a-z]{2}\/products\/\d+/i.test(String(u||"")) || (location.hostname==="localhost" && /^http:\/\/127\.0\.0\.1:8792\/amigo\//.test(String(u||"")));
// vb-v353 (Tommy, 12.12.): Pegasus B2B-Shop (b2b.pegasus.de/<Name>/<Artikelnummer>, Shopware), Lieferant „Pegasus Spiele GmbH“, Preise nur angemeldet
const isPg = u => /^https:\/\/b2b\.pegasus\.de\/[A-Za-z0-9%_.-]+\/(?=[A-Za-z0-9-]*\d)[A-Za-z0-9][A-Za-z0-9-]{2,19}\/?([?#].*)?$/i.test(String(u||"")) || (location.hostname==="localhost" && /^http:\/\/127\.0\.0\.1:8792\/pg\//.test(String(u||"")));
const supOfUrl = u => isPg(u)?"Pegasus":isBurst(u)?"Burst":isAmigo(u)?"Amigo":isAsm(u)?"Asmodee":isBf(u)?"Blackfire":isCube(u)?"Cubegolem":isCubeDe(u)?"Cubegolem.de":"heo";
// Lieferant passend zur Seite wählen
function artPickFor(url){ if(isPg(url)) return artPickSup(/pegasus/i); if(isBurst(url)) return artPickBs(); if(isAmigo(url)) return artPickSup(/amigo/i); if(isAsm(url)) return artPickSup(/asmodee/i); if(isBf(url)) return artPickSup(/blackfire/i); if(isCubeDe(url)) return artPickCgDe(); if(isCube(url)) return artPickSup(/cube\s*golem(?!.*deutschland)/i); if(!artPickSup(/\bheo\b/i)) artPickHeo(); return !!ART.f.supplier; }
// ---------- Cubegolem.de (Tommy, 07.12.): Artikel-Export als CSV (Datei mit vielen Artikeln oder Reiter „CSV Export“ eines Artikels über den Knopf)
// Eigener Lieferant in etron: „Cube Golem Deutschland GmbH & Co. KG“ (Kontakt 18753), getrennt von cubegolem.si.
// Spalten: SKU;EAN;Name;Ihr Preis (EK netto);Basis-Preis (Listenpreis);Release Date;Order Deadline (wird ignoriert);Sprache;Hersteller;Produkttyp;Edition;Beschreibung (HTML);
// Gewicht/Zolltarif/Ursprungsland/GPSR (nicht nach etron, Tommy 07.12.);Verpackungseinheit 1/2 (Mini-CSV „Booster;divided;30;EAN“, „Case;multiplied;6;EAN“);Shop URL;Bilder (je Zeile eine Adresse)
const CG_DE_ID = 18753, CG_DE_NAME = "Cube Golem Deutschland GmbH & Co. KG";
const isCubeDe = u => /^https:\/\/(www\.)?cubegolem\.de\/product\//i.test(String(u||""));
function artPickCgDe(){ const all=(ART.lists?.sup||[]).concat(ART.supX||[]); let h=all.find(x=>+x.id===CG_DE_ID)||all.find(x=>/cube\s*golem.*deutschland/i.test(x.name));
  if(!h){ h={id:CG_DE_ID,name:CG_DE_NAME}; ART.supX=(ART.supX||[]).concat([h]); } ART.f.supplier=String(h.id); artDefSave({supplier:ART.f.supplier}); return true; }
// vb-v317 (Tommy, 10.12.: Rarity Collection V bekam die Display-EAN auch am Booster): Booster-EAN nur, wenn gültig und anders als die Display-EAN, sonst leer
const artBoosterEan = (b, d) => { b=String(b||"").replace(/\D/g,""); return /^\d{8,14}$/.test(b)&&b!==String(d||"").replace(/\D/g,"")?b:""; };
// Verpackungseinheit: „Name;Calculation;Qty;EAN;SKU\nBooster";"divided";30;"5010996444950";"";“ (Anführungszeichen im Export unvollständig → selbst zerlegen)
function cgVe(t){ const L=String(t||"").split(/\r?\n/).map(l=>l.split(";").map(x=>x.replace(/^\s*"+|"+\s*$/g,"").trim())); if(L.length<2||!/^name$/i.test(L[0][0]||"")) return [];
  const h=L[0].map(x=>x.toLowerCase()), ix=n=>h.indexOf(n); return L.slice(1).map(r=>({name:r[ix("name")]||"",calc:(r[ix("calculation")]||"").toLowerCase(),n:parseInt(r[ix("qty")],10)||0,ean:String(r[ix("ean")]||"").replace(/\D/g,""),sku:ix("sku")>=0?String(r[ix("sku")]||"").trim():""})).filter(x=>x.name&&x.n>0); }
// Spalten (Tommy, 08.12.): cubegolem.de bietet den Export Deutsch, English und zweisprachig („Name (DE)“/„Name (EN)“ …) → alle drei lesen
let CG_ERR="";
// Tommy, 08.12.: „DS - …“ bei beiden Cubegolems immer als „Dragon Shield - …“ anlegen (nur am Namensanfang)
const cgName = n => String(n||"").replace(/^\s*DS\s*-\s*/,"Dragon Shield - ").replace(/^\s*UP\s*-\s*/,"Ultra Pro - ");
const CG_COLS={name:["name"],ek:["ihr preis","your price"],list:["basis-preis","base price"],rel:["release date","erscheinungsdatum"],lang:["sprache","language"],maker:["hersteller","manufacturer"],ptype:["produkttyp","product type"],ed:["edition"],desc:["beschreibung","description"],url:["shop url"],pics:["bilder","pictures"]};
function cgParse(rows){ const H=((rows&&rows[0])||[]).map(x=>String(x??"").trim().toLowerCase()); CG_ERR="";
  const find=(k,l)=>{ for(const n of CG_COLS[k]){ const i=l?H.indexOf(n+" ("+l+")"):-1; if(i>=0) return i; const j=H.indexOf(n); if(j>=0) return j; } return -1; };
  if(H.indexOf("sku")<0||H.indexOf("ean")<0||find("name","de")<0) return null;
  const veI=H.map((h,i)=>/^(verpackungseinheit|packaging unit)/.test(h)?i:-1).filter(i=>i>=0);
  if(find("ek")<0||!(veI.length||find("pics")>=0||find("url")>=0)){ CG_ERR="Spalte „"+(find("ek")<0?"Ihr Preis / Your Price":"Verpackungseinheit")+"“ fehlt (Spalten: "+H.slice(0,8).join(", ")+" …)"; return null; }
  const out=[];
  for(const r of rows.slice(1)){ const at=i=>i<0?"":String(r[i]??"").trim(), sk=at(H.indexOf("sku")); if(!sk&&!at(find("name","de"))) continue;
    const langTx=at(find("lang")), lang=/^(deutsch|german)/i.test(langTx)?"DE":/^(englisch|english)/i.test(langTx)?"EN":"", L=lang==="EN"?"en":"de";
    const g=(r0,n)=>({"sku":at(H.indexOf("sku")),"ean":at(H.indexOf("ean")),"name":at(find("name",L))||at(find("name",L==="en"?"de":"en")),"ihr preis":at(find("ek")),"basis-preis":at(find("list")),"release date":at(find("rel")),"sprache":langTx,"hersteller":at(find("maker")),"edition":at(find("ed",L))||at(find("ed",L==="en"?"de":"en")),"beschreibung":at(find("desc",L))||at(find("desc",L==="en"?"de":"en")),"shop url":at(find("url")),"bilder":at(find("pics"))})[n]??"";
    const name=cgName(g(r,"name").replace(/\s+/g," ")); if(!name) continue;
    const ek=priceOf(g(r,"ihr preis")), ekList=priceOf(g(r,"basis-preis"))??ek, disc=ek!=null&&ekList>ek?Math.round((1-ek/ekList)*10000)/100:(ek!=null?0:null);
    const rel=g(r,"release date"), relOk=/^\d{1,2}\.\d{1,2}\.\d{4}$/.test(rel), imgs=g(r,"bilder").split(/\s*[\r\n]+\s*/).map(x=>x.trim()).filter(u=>/^https:\/\//.test(u)).filter((u,i,a)=>a.indexOf(u)===i).slice(0,12);
    const ve=veI.flatMap(i=>cgVe(r[i])), div=ve.find(x=>x.calc==="divided");
    const base={cg:true,src:"Cubegolem.de",set:g(r,"edition"),url:g(r,"shop url"),release:relOk?relKey(rel):"",note:relOk?"Release: "+rel.replace(/^(\d)\./,"0$1.").replace(/\.(\d)\./,".0$1."):"",maker:g(r,"hersteller"),desc:g(r,"beschreibung"),lang,on:true,st:""};
    const row={...base,name,supcode:g(r,"sku"),ean:g(r,"ean").replace(/\D/g,""),ek,ekList,disc,img:imgs[0]||"",imgs};
    // Booster-Display: Set aus N Boostern, Booster-Zeile mit eigener EAN aus der Verpackungseinheit (EK/Listenpreis ÷ N)
    if(div&&/booster/i.test(div.name)&&div.n>1){ row.dispN=div.n; out.push(row); const bi=imgs.filter(u=>{ const f=u.split("/").pop(); return /bstr|pck|pack/i.test(f)&&!/dspbx|display/i.test(f); });
      /* Nummer (Tommy, 08.12.): eigene SKU aus der Verpackungseinheit, sonst dieselbe wie das Display */ const bEan=artBoosterEan(div.ean,row.ean); out.push({...base,name:artBoosterName(name),supcode:div.sku||g(r,"sku"),ean:bEan,...(div.ean&&!bEan?{st:`<span class="muted">Booster-EAN aus der Verpackungseinheit (${esc(div.ean)}) ${div.ean===row.ean?"ist die Display-EAN":"ist ungültig"}: leer gelassen</span> `}:{}),ek:ek!=null?r2(ek/div.n):null,ekList:ekList!=null?r2(ekList/div.n):null,disc,desc:"",img:bi[0]||"",imgs:bi,boosterOf:name}); continue; } /* Langtext des Displays passt nicht zum Booster → leer lassen */
    // Decks/Scene Boxes (Tommy, 07.12.): immer Einzelstück (EK ÷ N, Mindestmenge N, ohne EAN) – macht die Liste über „(4 Decks)“/„(4 Boxes)“ im Namen
    if(div&&div.n>1&&artPackN(name)!==div.n) row.st=`<span class="bad">Verpackungseinheit ${esc(div.name)} ÷ ${div.n}, im Namen keine Anzahl erkannt: bitte „(${div.n} Decks)“ o. ä. im Namen ergänzen</span> `;
    // Sprache im Namen („- EN“/„- DE“) gegen Spalte „Sprache“ (Tommy, 07.12.: Langtext muss zur Produktsprache passen)
    { const nl=(name.match(/[-–]\s*(EN|DE)\s*$/i)||[])[1]; if(nl&&lang&&nl.toUpperCase()!==lang) row.st+=`<span class="bad">Achtung: Artikel ist ${nl.toUpperCase()}, die CSV-Datei hat Sprache „${esc(g(r,"sprache"))}“ – Langtext prüfen</span> `; }
    out.push(row); }
  return out.length?{rows:out}:null; }
// Liste aus Cubegolem.de-Zeilen (Datei oder Knopf auf der Seite); add = an eine vorhandene Cubegolem.de-Liste anhängen
// Deck-Namen von WPN (Tommy, 07.12.: „von WPN holen, aber davor prüfen“): Vorschlag ins Feld „Varianten“, Haken „Namen geprüft“ ist Pflicht vor dem Anlegen
const cgWpnGuess = r => "https://wpn.wizards.com/en/products/"+String(r?.set||"").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
async function cgWpnVars(L,url){ if(!isWpn(url)) return toast("Bitte einen Link von wpn.wizards.com/…/products/… einfügen."); L.wpnUrl=url; L.busy=true; L.wpnSt=" … WPN-Seite wird im Hintergrund gelesen (bis zu 30 Sekunden)"; drawArtList();
  try{ const TB=await extSend({type:"tabs",url}); if(TB?.error) throw new Error(TB.error); const W=artWpnTabs(TB||{});
    // Kacheln unter einem Reiter (Erweiterung: label „Commander Decks / <Deck>“, sub = Deck-Name); sonst aus den erkannten Produkten
    const fromTabs=re=>[...new Set((TB?.items||[]).filter(x=>typeof x.sub==="string"&&x.sub.trim()&&re.test(String(x.label||"").split(" / ")[0])).map(x=>x.sub.replace(/[™®]/g,"").replace(/\s+/g," ").trim()))];
    const pick=re=>[...new Set(W.rows.map(x=>(String(x.type||"").match(re)||[])[1]).filter(Boolean).map(x=>x.replace(/\s+-\s*$/,"").trim()))];
    const or=(a,b)=>a.length?a:b; const col=or(fromTabs(/collector\s+commander/i),pick(/^collector commander deck\s*-\s*(.+)$/i)), cmd=or(fromTabs(/^(?!.*collector).*commander/i),pick(/^commander deck\s*-\s*(.+)$/i)), sc=or(fromTabs(/scene/i),pick(/^scene box(?:es)?\s*-\s*(.+)$/i)); let n=0;
    for(const r of L.rows){ if(!artNeedVars(r)||r.done||artVarList(r).length) continue; const want=artPackN(r.name), list=/scene\s*box/i.test(r.name)?sc:/collector/i.test(r.name)&&col.length?col:cmd;
      if(list.length===want){ r.vars=list.join("\n"); r.varsWpn=true; r.varsOk=false; r.st=""; n++; } else r.st=`<span class="bad">WPN: ${list.length} statt ${want} Namen gefunden${list.length?" ("+esc(list.join(", "))+")":""}, bitte selbst eintragen</span> `; }
    L.wpnSt=n?` <span class="ok">✓ bei ${n} Displays eingetragen. Bitte prüfen (bei DE-Decks ggf. deutsche Namen) und „Namen geprüft“ anhaken.</span>`:` <span class="bad">Keine passenden Deck-Namen gefunden (${W.rows.length} Produkte auf der Seite). Bitte Link prüfen oder Namen selbst eintragen.</span>`; }
  catch(e){ L.wpnSt=` <span class="bad">✗ ${esc(e.message||e)}</span>`; } L.busy=false; drawArtList(); }
// VK vom Knopf (brutto): einfacher Artikel = VK; Display mit Boostern = VK je Booster; „(4 Decks)“ = VK je Deck (Liste teilt durch 4)
function cgVkRows(rows, vk){ vk=priceOf(vk); if(vk==null) return rows; const disp=rows.some(r=>r.dispN);
  return rows.map(r=>r.boosterOf?{...r,vk}:disp?r:artPackN(r.name)>1?(/\((\d+)\s*(decks?|tins?|bundles?|blister)\)/i.test(r.name)||artStarterDeck(r.name)?{...r,vk:vkRound(vk)}:r):{...r,vk}); }
function cgLoad(rows, src, add){ artPickCgDe();
  if(add&&ART.L?.cg&&ART.L.rows){ const k=r=>(r.ean||"")+"|"+norm(r.name), have=new Set(ART.L.rows.map(k)); const nw=rows.map(r=>r.name?{...r,name:artBrandName(r.name,r.maker)}:r).filter(r=>!have.has(k(r))); ART.L.rows.push(...nw.map(r=>({...r}))); ART.L.checked=false; toast(`${nw.length} Cubegolem.de-Artikel zur Liste hinzugefügt.`,4000); }
  else { artListSet(rows,"Cubegolem.de",src); ART.L.cg=true; toast(`${rows.length} Zeilen von Cubegolem.de gelesen. Lieferant: ${CG_DE_NAME}. Jetzt wird mit etron abgeglichen.`,6000); }
  render(); if(etronOn()) setTimeout(()=>{ const b=$("#artl-chk"); if(b&&!b.disabled) b.click(); },400); }
// ---------- Burst (Tommy, 08.12.): Gesamt-CSV „Artikelliste.csv“ (angemeldet: www.burstspiele.de/burst/files/Artikelliste.csv) und Knopf auf den Produktseiten (Erweiterung 1.41)
// Lieferant in etron „Burst Spiele GmbH“ (Kontakt 15351). Artikelnummer = Lieferanten-Nr. UND Herstellercode (Tommy). „Aktueller Preis“ = HP (Listenpreis), Rabatt normal 1 % (Einstellung);
// der Knopf schickt zusätzlich „Rabatt“ und „Ihr Preis“ von der Seite mit. MwSt „reduziert“/7 % (DE) = Buch → 10 % in AT, sonst 20 % (Tommy). VK-Vorschlag = empfohlener/gebundener VK, auf volle Euro aufgerundet.
// Sprache deutsch/englisch → „- DE“/„- EN“ am Namen. Erscheinungstermin/Erstverkaufstag → interne Notiz. Gewicht, Maße, Zoll, Ursprungsland, Abgabemenge, VE werden ignoriert.
const BS_ID = 15351, BS_NAME = "Burst Spiele GmbH";
const isBurst = u => /^https:\/\/(www\.)?burstspiele\.de\/shop2\/index\.php\?(?=[^#]*\baction=details\b)[^#]*\barticleid=\d+/i.test(String(u||""));
function artPickBs(){ const all=(ART.lists?.sup||[]).concat(ART.supX||[]); let h=all.find(x=>+x.id===BS_ID)||all.find(x=>/\bburst\b/i.test(x.name));
  if(!h){ h={id:BS_ID,name:BS_NAME}; ART.supX=(ART.supX||[]).concat([h]); } ART.f.supplier=String(h.id); artDefSave({supplier:ART.f.supplier}); return true; }
const bsDisc = () => { const v=priceOf(String(store("vb.bsdisc")??"").replace("%","")); return v==null?1:v; };
// 10 % USt (Bücher): nur Steuern „inkl. im Preis“ (vb-v247), UST_029 wie bei GW
const artTax10 = () => { const ok=(ART.lists?.tax||[]).filter(x=>!ewTaxBad(x)); return ok.find(x=>/UST_029/i.test(x.name))||ok.find(x=>+x.amount===10)||ok.find(x=>x.amount==null&&/(^|[^\d,.])10\s*%/.test(x.name))||null; };
// Kopfzeile erkennen; Knopf schickt dasselbe Format plus „Rabatt“, „Ihr Preis“, „Bilder“, „Shop URL“
function bsParse(rows){ const H=((rows&&rows[0])||[]).map(x=>String(x??"").replace(/^﻿/,"").trim().toLowerCase());
  if(H.indexOf("artikelnummer")<0||H.indexOf("ean/isbn")<0||H.indexOf("name")<0||(H.indexOf("aktueller preis")<0&&H.indexOf("ihr preis")<0)) return null;
  return {H,raw:rows.slice(1).filter(r=>r.length>2&&String(r[H.indexOf("artikelnummer")]||"").trim())}; }
const bsGet = (H,r) => n => { const i=H.indexOf(n); return i<0?"":String(r[i]??"").trim(); };
const bsDay = t => { t=String(t||"").trim(); let m=t.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/); if(m) return `${m[3]}-${m[2].padStart(2,"0")}-${m[1].padStart(2,"0")}`; m=t.match(/^(\d{4})-(\d{2})-(\d{2})/); return m&&m[1]!=="0000"?`${m[1]}-${m[2]}-${m[3]}`:""; };
const bsDe = t => { const d=bsDay(t); return d?d.split("-").reverse().join("."):String(t||"").trim(); };
// eine Zeile (CSV oder Seite) → Zeilen für die Artikel-Liste (Booster-Display: zusätzlich der Booster, wie bei Cubegolem.de)
function bsConv(g){ const nm0=g("name").replace(/\s+/g," ").trim(), sc=g("artikelnummer"); if(!nm0||!sc) return [];
  const sp=g("sprache").toLowerCase(), lang=/^(deutsch|german)/.test(sp)?"DE":/^(englisch|english)/.test(sp)?"EN":"";
  const nm1=lang?nm0.replace(/\s*[-–]\s*(englisch|english|deutsch|german)\s*$/i,""):nm0, name=lang&&!/[-–]\s*(DE|EN)\s*$/i.test(nm1)?nm1+" - "+lang:nm1;
  const hp=priceOf(g("aktueller preis")), ihr=priceOf(g("ihr preis")), rb=priceOf(g("rabatt").replace("%",""));
  const ekList=hp??ihr, disc=rb!=null?rb:hp!=null&&ihr!=null?(hp>ihr?Math.round((1-ihr/hp)*10000)/100:0):hp!=null?bsDisc():0;
  const ek=ihr??(ekList!=null?r2(ekList*(1-disc/100)):null), evp=priceOf(g("empfohlener verkaufspreis")), vk=evp!=null&&evp>0?Math.ceil((artPackN(nm0)>1?evp/artPackN(nm0):evp)-1e-9):null; /* vb-v334: UVP eines Deck-/Pack-Displays → pro Stück */
  const red=/^(reduziert|7\s*%)/i.test(g("mehrwertsteuersatz")), t10=red?artTax10():null;
  const rel=g("erscheinungstermin"), evt=g("erstverkaufstag"), relOk=s=>s&&!/^0{2,4}[-.]/.test(s);
  const note=[relOk(rel)?"Erscheinungstermin: "+bsDe(rel):"",relOk(evt)&&bsDe(evt)!==bsDe(rel)?"Erstverkaufstag: "+bsDe(evt):""].filter(Boolean).join(" · ");
  const imgs=(g("bilder")||g("artikelbild url")).split(/\s*[\r\n]+\s*/).map(x=>x.trim()).filter(u=>/^https:\/\//.test(u)).filter((u,i,a)=>a.indexOf(u)===i).slice(0,12);
  const rd=bsDay(evt)||bsDay(rel);
  const row={cg:true,bs:true,src:"Burst",name,supcode:sc,mfrNo:sc,ean:g("ean/isbn").replace(/\D/g,""),ek,ekList,disc,vk,tax:t10?String(t10.id):"",book:red,note,release:rd?relKey(rd.split("-").reverse().join(".")):"",
    maker:g("hersteller name1")||g("hersteller"),mfrAddr:artMfrParse(g("hersteller adresse")||[g("hersteller name1")||g("hersteller"),g("hersteller name2"),g("hersteller strasse")||g("hersteller straße"),(g("hersteller plz")+" "+g("hersteller ort")).trim(),g("hersteller land"),g("hersteller url")||g("hersteller internet")||g("hersteller webseite"),g("hersteller email")||g("hersteller e-mail")].filter(Boolean).join("\n")),desc:g("beschreibung").replace(/\r\n?/g,"\n").trim(),img:imgs[0]||"",imgs,lang,url:g("shop url"),on:true,
    st:red?(t10?'<span class="muted">Buch, 10 % USt</span> ':'<span class="bad">Buch (7 % in DE), aber keine 10-%-Steuer in etron gefunden: bitte Steuer prüfen</span> '):""};
  if(ek==null) row.st+='<span class="bad">kein Preis in der Datei (bei Burst angemeldet?)</span> ';
  // Booster-Display: Set aus N Boostern; Booster-EAN kennt Burst nicht (leer)
  const dn=artIsTcgDisplay(name)&&artDispUnit(name)==="Booster"?artDispN({name}):0;
  if(dn>1){ row.dispN=dn; return [row,{...row,name:artBoosterName(name),supcode:"",mfrNo:"",ean:"",ek:ek!=null?r2(ek/dn):null,ekList:ekList!=null?r2(ekList/dn):null,vk:vk!=null?vkRound(r2(vk/dn)):null,desc:"",img:"",imgs:[],dispN:undefined,boosterOf:name,st:""}]; }
  return [row]; }
const bsRowsAll = P => P?P.raw.flatMap(r=>bsConv(bsGet(P.H,r))):[];
function bsLoad(rows, src, add){ artPickBs();
  if(add&&ART.L?.bs&&ART.L.rows){ const k=r=>(r.ean||"")+"|"+norm(r.name), have=new Set(ART.L.rows.map(k)); const nw=rows.map(r=>r.name?{...r,name:artBrandName(r.name,r.maker)}:r).filter(r=>!have.has(k(r))); ART.L.rows.push(...nw.map(r=>({...r}))); ART.L.checked=false; toast(`${nw.length} Burst-Artikel zur Liste hinzugefügt.`,4000); }
  else { artListSet(rows,"Burst",src); ART.L.bs=true; toast(`${rows.length} Zeilen von Burst übernommen. Lieferant: ${BS_NAME}. Jetzt wird mit etron abgeglichen.`,6000); }
  render(); if(etronOn()) setTimeout(()=>{ const b=$("#artl-chk"); if(b&&!b.disabled) b.click(); },400); }
// Auswahl aus der Gesamt-CSV (ca. 19.500 Artikel): Suche, Kategorie, Sprache, neu seit, EAN-/Nummern-Liste
const BS_MAX = 200, bsN = t => String(t||"").toLowerCase().replace(/ß/g,"ss").normalize("NFKD").replace(/[\u0300-\u036f]/g,"").replace(/\s+/g," ").trim();
function bsFilter(B){ const g=r=>bsGet(B.H,r), nx=B.nx||(B.nx=B.raw.map(r=>{ const x=g(r); return bsN(x("name")+" "+x("erweiterter name")+" "+x("artikelnummer")+" "+x("ean/isbn")+" "+x("artikelgruppe")+" "+x("kategorie")); })), qs=String(B.q||"").trim(), toks=qs.split(/[\s,;]+/).filter(Boolean), codes=toks.length>1&&toks.every(t=>/\d/.test(t)&&/^[A-Z0-9-]{4,}$/i.test(t)), nq=bsN(qs);
  const since=B.since||"", cat=B.cat||"", lang=B.lang||""; const out=[];
  B.raw.forEach((r,i)=>{ if(cat&&!g(r)("kategorie").startsWith(cat)) return; if(lang&&g(r)("sprache")!==lang) return; if(since&&bsDay(g(r)("erstellt am"))<since) return;
    if(qs){ const ean=g(r)("ean/isbn"), nr=g(r)("artikelnummer"); if(codes){ if(!toks.some(t=>t===ean||t.toUpperCase()===nr.toUpperCase())) return; }
      else if(!(ean===qs||nr.toUpperCase()===qs.toUpperCase()||nq.split(/\s+/).every(w=>nx[i].includes(w)))) return; }
    out.push(i); }); return out; }
function artBsHtml(){ const B=ART.BS; if(!B) return ""; const ix=B.H.indexOf("kategorie"), cats=[...new Set(B.raw.map(r=>String(r[ix]||"").split(" / ")[0]).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"de"));
  const sub=B.cat?[...new Set(B.raw.map(r=>String(r[ix]||"")).filter(c=>c.startsWith(B.cat+" / ")).map(c=>c.split(" / ").slice(0,2).join(" / ")))].sort((a,b)=>a.localeCompare(b,"de")):[];
  return `<div class="panel" style="margin-top:10px"><h3 style="margin-top:0">Burst-Artikelliste <span class="muted">(${esc(B.src)}, ${B.raw.length.toLocaleString("de-AT")} Artikel)</span></h3>
    <p class="muted">Suchen oder filtern, Artikel anhaken, dann „Zur Liste“. Mehrere EAN oder Burst-Nummern (durch Leerzeichen oder Zeilen getrennt) findet die Suche auf einmal. Lieferant: ${esc(BS_NAME)}.</p>
    <div class="row" style="gap:6px;flex-wrap:wrap"><textarea id="bs-q" rows="1" placeholder="Name, EAN oder Burst-Nr. (auch mehrere)" style="flex:1;min-width:260px">${esc(B.q||"")}</textarea>
      <select id="bs-cat"><option value="">alle Kategorien</option>${cats.map(c=>`<option ${B.cat===c?"selected":""}>${esc(c)}</option>`).join("")}${B.cat&&!cats.includes(B.cat)?`<option selected>${esc(B.cat)}</option>`:""}</select>
      ${sub.length?`<select id="bs-sub"><option value="${esc(B.cat.split(" / ")[0])}">alle Unterkategorien</option>${sub.map(c=>`<option value="${esc(c)}" ${B.cat===c?"selected":""}>${esc(c.split(" / ")[1])}</option>`).join("")}</select>`:""}
      <select id="bs-lang"><option value="">alle Sprachen</option>${["deutsch","englisch","mehrsprachig","ohne"].map(l=>`<option ${B.lang===l?"selected":""}>${l}</option>`).join("")}</select>
      <label class="row" style="gap:4px">neu seit <input type="date" id="bs-since" value="${esc(B.since||"")}"></label>
      <label class="row" style="gap:4px">Burst-Rabatt <input id="bs-disc" value="${esc(String(bsDisc()).replace(".",","))}" style="width:50px"> %</label></div>
    <div id="bs-res">${bsResHtml()}</div></div>`; }
function bsResHtml(){ const B=ART.BS, hit=bsFilter(B), show=hit.slice(0,BS_MAX), g=r=>bsGet(B.H,r), sel=B.sel||(B.sel=new Set()), eur=x=>x?esc(x.replace(/€/,"").trim())+" €":"–";
  const nSel=sel.size; return `<div class="row" style="gap:6px;margin:6px 0"><span>${hit.length.toLocaleString("de-AT")} Treffer${hit.length>BS_MAX?`, die ersten ${BS_MAX} angezeigt (bitte genauer suchen)`:""}</span>
      <button type="button" class="sm" id="bs-all" ${show.length?"":"disabled"}>Angezeigte anhaken</button><button type="button" class="sm" id="bs-none" ${nSel?"":"disabled"}>Haken entfernen</button>
      <button type="button" class="sm pri" id="bs-add" ${nSel?"":"disabled"}>Angehakte zur Liste (${nSel})</button></div>
    ${show.length?`<div style="max-height:420px;overflow:auto"><table><thead><tr><th></th><th>Name</th><th>Burst-Nr.</th><th>EAN</th><th>HP</th><th>Empf. VK</th><th>MwSt</th><th>Sprache</th><th>Kategorie</th><th>erstellt</th></tr></thead><tbody>
      ${show.map(i=>{ const r=B.raw[i], x=g(r); return `<tr><td><input type="checkbox" data-bsi="${i}" ${sel.has(i)?"checked":""}></td><td>${esc(x("name"))}${x("erweiterter name")?` <span class="muted">${esc(x("erweiterter name"))}</span>`:""}</td><td class="mono">${esc(x("artikelnummer"))}</td><td class="mono">${esc(x("ean/isbn"))}</td><td>${eur(x("aktueller preis"))}</td><td>${eur(x("empfohlener verkaufspreis"))}</td><td>${/^reduziert/i.test(x("mehrwertsteuersatz"))?"Buch 10 %":"20 %"}</td><td>${esc(x("sprache"))}</td><td class="muted">${esc(x("kategorie"))}</td><td class="muted">${esc(x("erstellt am"))}</td></tr>`; }).join("")}</tbody></table></div>`:""}`; }
function bindBs(){ const B=ART.BS; if(!B) return; const res=()=>{ const el=$("#bs-res"); if(el){ el.innerHTML=bsResHtml(); bindBsRes(); } }, all=()=>{ const el=$("#art-bs"); if(el){ el.innerHTML=artBsHtml(); bindBs(); } };
  let t=null; const q=$("#bs-q"); if(q) q.oninput=()=>{ B.q=q.value; clearTimeout(t); t=setTimeout(res,250); };
  const c=$("#bs-cat"); if(c) c.onchange=()=>{ B.cat=c.value; all(); }; const s2=$("#bs-sub"); if(s2) s2.onchange=()=>{ B.cat=s2.value; all(); };
  const l=$("#bs-lang"); if(l) l.onchange=()=>{ B.lang=l.value; res(); }; const d=$("#bs-since"); if(d) d.onchange=()=>{ B.since=d.value; res(); };
  const dc=$("#bs-disc"); if(dc) dc.onchange=()=>{ const v=priceOf(dc.value.replace("%","")); if(v==null||v>=100) return toast("Rabatt bitte als Zahl, z. B. 1."); store("vb.bsdisc",String(v)); toast(`Burst-Rabatt ${String(v).replace(".",",")} % gespeichert (gilt für die Datei; der Knopf nimmt den Rabatt von der Seite).`,5000); };
  bindBsRes(); }
function bindBsRes(){ const B=ART.BS; if(!B) return; const sel=B.sel||(B.sel=new Set()), res=()=>{ const el=$("#bs-res"); if(el){ el.innerHTML=bsResHtml(); bindBsRes(); } };
  document.querySelectorAll("[data-bsi]").forEach(cb=>cb.onchange=()=>{ const i=+cb.dataset.bsi; if(cb.checked) sel.add(i); else sel.delete(i); const b=$("#bs-add"); if(b){ b.disabled=!sel.size; b.textContent=`Angehakte zur Liste (${sel.size})`; } const n=$("#bs-none"); if(n) n.disabled=!sel.size; });
  const a=$("#bs-all"); if(a) a.onclick=()=>{ for(const i of bsFilter(B).slice(0,BS_MAX)) sel.add(i); res(); };
  const n=$("#bs-none"); if(n) n.onclick=()=>{ sel.clear(); res(); };
  const ad=$("#bs-add"); if(ad) ad.onclick=async()=>{ if(!sel.size) return; ad.disabled=true; if(!ART.lists||ART.lists.err) await artLoadLists();
    const rows=[...sel].sort((x,y)=>x-y).flatMap(i=>bsConv(bsGet(B.H,B.raw[i]))); sel.clear(); bsLoad(rows,B.src,!!ART.L?.bs); setTimeout(()=>$("#art-list")?.scrollIntoView({block:"start"}),60); }; }
function bsOpen(P, src){ ART.BS={src,H:P.H,raw:P.raw,q:"",cat:"",lang:"",since:"",sel:new Set()}; artPickBs();
  if(P.raw.length<=30){ (async()=>{ if(!ART.lists||ART.lists.err) await artLoadLists(); bsLoad(bsRowsAll(P),src,!!ART.L?.bs); })(); return; }
  toast(`Burst-Artikelliste mit ${P.raw.length.toLocaleString("de-AT")} Artikeln geladen. Bitte unten suchen und anhaken.`,6000); render(); setTimeout(()=>$("#art-bs")?.scrollIntoView({block:"start"}),60); }
const isWpn = u => /^https:\/\/wpn\.wizards\.com\/[a-z]{2}(-[a-z]{2})?\/products\//i.test(String(u||"")) || (location.hostname==="localhost" && /^http:\/\/127\.0\.0\.1:8792\/wpn\//.test(String(u||"")));
function artPickSup(re){ const h=(ART.lists?.sup||[]).concat(ART.supX||[]).find(x=>re.test(x.name)); if(h){ ART.f.supplier=String(h.id); artDefSave({supplier:ART.f.supplier}); return true; } return false; }
// Display erkennen: „… Booster Display (30 Boosters)“ → 30
function artDispN(o){ const nm=String(o.name||""), all=[nm,String(o.url||""),...(o.pairs||[]).map(p=>p.join(" ")),String(o.desc||"").replace(/<[^>]*>/g," ").slice(0,3000)].join(" \n ");
  if(!/display/i.test(nm+" "+(o.url||""))) return 0; const U="\\s*(?:x\\s*)?(?:-\\s*)?(?:booster|packs?\\b|päckchen|decks?\\b|tins?\\b|bundles?\\b|box(?:es)?\\b|blister)"; /* vb-v331: im Namen keine Setnummer („NT-01 Booster“) als Anzahl lesen */
  const m=nm.match(new RegExp("(?<![A-Za-z]-)(?<![\\dA-Za-z.])(\\d{1,3})"+U,"i"))||all.slice(nm.length).match(new RegExp("(\\d{1,3})"+U,"i")); const n=m?+m[1]:0; return n>=2&&n<=200?n:0; }
// passender Booster zum Display in der Liste: „… Booster - EN“ oder „… Booster Pack - EN“ (WPN)
const artIsBoosterOf = (b, d) => { const bn=artBoosterName(d); return [bn, bn.replace(/\bBooster\b(?!\s*Pack)/i,"Booster Pack")].some(x=>norm(x)===norm(b)); };
// Teiler auch für Decks/Tins (Tommy, 29.11.: „Structure Deck Display (8 Decks)“ → Einzel-Deck)
// TCG-Display ohne erkennbare Booster-Anzahl (Tommy, 30.11.): trotzdem Booster + Display-Set anbieten, Anzahl trägt man selbst ein
const artIsTcgDisplay = n => { const t=String(n||""); return /display/i.test(t)&&!/games\s*workshop|warhammer|citadel/i.test(t)&&(/booster|tcg|\bccg\b|trading card|sammelkarten/i.test(t)||ART_GAMES.some(g=>g.test(artAlias(t)))); };
const artDispUnit = n => { const t=String(n||""); return /prerelease/i.test(t)?"Prerelease Pack":/\d\s*box(es)?\b/i.test(t)?"Box":/\bdecks?\b/i.test(t)?"Deck":/\btins?\b/i.test(t)?"Tin":/\bbundles?\b/i.test(t)?"Bundle":/\bblister\b/i.test(t)?"Blister":"Booster"; };
/* vb-v331: Einheit eines Displays für die Anzeige („Set aus 6 Decks“) */
const artUnitPl = (n,one) => { const U=/\bdouble[\s-]*packs?\b/i.test(String(n||""))?"Double Pack":artDispUnit(n); return one?U:U==="Booster"?"Boostern":U==="Box"?"Boxen":U+"s"; };
const artBoosterName = n => String(n||"").replace(/\s*[-–(,]?\s*(?<![A-Za-z]-)(?<![\dA-Za-z.])\d{1,3}\s*(?:x\s*)?(?:-\s*)?(?:boosters?|packs?|päckchen|decks?|tins?|bundles?|box(?:es)?|blister)\)?/ig,"").replace(/\bbooster[\s-]*display\b/ig,"Booster").replace(/\s*\bdisplay\b/ig,m=>artDispUnit(n)==="Booster"&&!/\bdouble[\s-]*packs?\b/i.test(n)?" Booster":"") /* vb-v331: Double Pack Display → „… Double Pack Set …“ ohne „Booster“ */.replace(/^\s+/,"").replace(/\s{2,}/g," ").trim();
// EAN-Kandidaten auf der WPN-Seite: 12/13-stellige Nummern mit dem Text davor
function artWpnEans(o){ const T=String(o.text||""), out=[]; const re=/\b(\d{12,13})\b/g; let m;
  while((m=re.exec(T))&&out.length<40){ const ctx=T.slice(Math.max(0,m.index-120),m.index).split(/\n/).filter(x=>x.trim()).slice(-3).join(" · ").trim(); if(!out.some(x=>x.ean===m[1])) out.push({ean:m[1],ctx:ctx.slice(-140)}); }
  for(const [k,v] of o.pairs||[]) for(const e of String(v).match(/\b\d{12,13}\b/g)||[]) if(!out.some(x=>x.ean===e)) out.push({ean:e,ctx:k});
  return out; }
// ---- Produktbilder aus den WPN-Marketing-ZIPs (Tommy, 29.11.): ZIP bleibt im Browser, nichts geht über Dritte
// ZIP ohne Fremdbibliothek lesen: Zentralverzeichnis + DecompressionStream (deflate-raw)
async function zipImages(file){ const buf=new Uint8Array(await file.arrayBuffer()), dv=new DataView(buf.buffer); let e=-1;
  for(let i=buf.length-22;i>=Math.max(0,buf.length-70000);i--) if(dv.getUint32(i,true)===0x06054b50){ e=i; break; } if(e<0) throw new Error("keine gültige ZIP-Datei");
  let n=dv.getUint16(e+10,true), off=dv.getUint32(e+16,true); const out=[], dec=new TextDecoder();
  for(let k=0;k<n;k++){ if(dv.getUint32(off,true)!==0x02014b50) break; const meth=dv.getUint16(off+10,true), csz=dv.getUint32(off+20,true), nl=dv.getUint16(off+28,true), xl=dv.getUint16(off+30,true), cl=dv.getUint16(off+32,true), lo=dv.getUint32(off+42,true);
    const name=dec.decode(buf.subarray(off+46,off+46+nl)); off+=46+nl+xl+cl; const base=name.split("/").pop(); if(!/\.(png|jpe?g)$/i.test(base)||/^\._|__MACOSX/.test(name)) continue;
    const ds=lo+30+dv.getUint16(lo+26,true)+dv.getUint16(lo+28,true), raw=buf.subarray(ds,ds+csz); let blob;
    if(meth===0) blob=new Blob([raw]); else if(meth===8) blob=await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).blob(); else continue;
    out.push({name:base,blob:new Blob([blob],{type:/png$/i.test(base)?"image/png":"image/jpeg"})}); }
  return out; }
// Dateiname „nau_pds_cmndr_otrbx_02_01_en.png“ → Typ-Kürzel, Nummer, Ansicht, Sprache
const ZTOK={drft:/draft/i,dft:/draft/i,nght:/night/i,drftnght:/draft night/i,dn:/draft night/i,dspbx:/display/i,bndl:/bundle/i,cmndr:/commander/i,prmm:/premium|collector/i,prrls:/prerelease|pre-release/i,dsply:/display/i,dspl:/display/i,dsp:/display/i,ply:/\bplay\b/i,plybstr:/play booster/i,pb:/play booster/i,clctr:/collector/i,cb:/collector booster/i,cllctr:/collector/i,bstr:/booster/i,bst:/booster/i,jmpstrt:/jumpstart/i,scn:/scene/i,strtr:/starter/i,gft:/gift/i,trnmnt:/tournament/i};
function zipMeta(name){ const b=name.toLowerCase().replace(/\.(png|jpe?g)$/,"").replace(/_v\d+$/,""), parts=b.split("_"); let lang=""; /* vb-v325: „…_EN_v3“ */ if(/^(en|de|fr|it|es|jp|ja|pt)$/.test(parts[parts.length-1])) lang=parts.pop().toUpperCase().replace("JA","JP");
  const nums=[]; while(parts.length&&/^\d+$/.test(parts[parts.length-1])) nums.unshift(parts.pop()); const ty=parts.filter(x=>x!=="pds"&&!/^[a-z]{3}$/.test(x)||ZTOK[x]).filter(x=>x!=="pds");
  return {lang,keys:ty.filter(x=>ZTOK[x]).sort(),nr:nums.length>1?nums[0]:"01",view:nums[nums.length-1]||"01",type:ty.join("_"),rv:zipRvMeta(b)}; }
/* vb-v325 (Tommy, 11.12.): Ravensburger/Disney-Lorcana-Bilder „DLC_S15_Booster-Display_Open_Front-angled_DE.png“, „DLC_S15_Flow-Wrap_Hades_Front_EN_v3.png“, „DLC_S15_Playmat_Angled_Retail_A_Jack-Jack.png“ → Set, Art, Motiv */
function zipRvMeta(b){ const m=b.match(/^dlc_s(\d{1,3})_(.+)$/); if(!m) return null; const t=m[2];
  const kind=/collector/.test(t)?"collector":/prerelease/.test(t)?"prerelease":/family/.test(t)?"family":/booster-display|display/.test(t)?"display":/flow-wrap|booster_sleeve|booster/.test(t)?"booster":/trove|schatzkiste/.test(t)?"trove":/playmat/.test(t)?"playmat":/deck/.test(t)?"deck":/gift/.test(t)?"gift":"other";
  const vm=t.match(/retail_[a-z]_([a-z-]+)/); const rank=/playmat_and_package/.test(t)?0:/flow-wrap/.test(t)?0:/open/.test(t)?0:/playmat_angled/.test(t)?1:/front/.test(t)?2:3;
  return {set:+m[1],kind,motif:vm?vm[1].replace(/-/g,""):"",rank}; }
const zipRowLang = r => (r.lang||((String(r.name).match(/(?:-\s*|\()\s*(DE|EN)\s*\)?\s*$/i)||[])[1]||"")).toUpperCase();
function zipRowRvKind(n){ n=String(n||""); return /display/i.test(n)?"display":/collector/i.test(n)?"collector":/prerelease/i.test(n)?"prerelease":/trove|schatzkiste/i.test(n)?"trove":/playmat|spielmatte/i.test(n)?"playmat":/starter|deck/i.test(n)?"deck":/gift|geschenk/i.test(n)?"gift":/booster/i.test(n)?"booster":""; }
/* Lorcana-Zeile → Hauptbild + Galerie aus den Ravensburger-Bildern (jüngstes Set im ZIP, Sprache passend, Playmat nach Motiv im Namen) */
function zipAssignRv(r,Z){ const kind=zipRowRvKind(r.name); if(!kind) return false; const lang=zipRowLang(r), sets=Z.filter(z=>z.m.rv).map(z=>z.m.rv.set), top=Math.max(...sets), nm=norm(r.name).replace(/[^a-z0-9]/g,"");
  let c=Z.map((z,i)=>({z,i})).filter(({z})=>z.m.rv&&z.m.rv.set===top&&z.m.rv.kind===kind&&(!lang||!z.m.lang||z.m.lang===lang)); if(kind==="playmat") c=c.filter(({z})=>z.m.rv.motif&&nm.includes(z.m.rv.motif));
  if(!c.length) return false; c.sort((a,b)=>a.z.m.rv.rank-b.z.m.rv.rank||a.z.name.localeCompare(b.z.name)); r.zimg=c[0].i; r.zgal=c.slice(1,10).map(x=>x.i); return true; }
function zipRowKeys(name){ const n=String(name||""), k=new Set(); if(/commander/i.test(n)){ k.add("cmndr"); if(/premium|collector/i.test(n)) k.add("prmm"); return [...k].sort(); }
  for(const [t,re] of Object.entries(ZTOK)) if(t!=="prmm"&&re.test(n)) k.add(t); if(/^MTG/i.test(n)&&/booster/i.test(n)&&!/collector|set booster|draft|jumpstart/i.test(n)) k.add("ply"); return [...k]; }
function zipScore(rk, fk){ const fset=new Set(fk); let s=0; const DS=["dsply","dspl","dsp","dspbx"]; if(rk.some(t=>DS.includes(t))&&!fk.some(t=>DS.includes(t))) return -99; for(const t of fk) s+=rk.includes(t)?3:-2; for(const t of rk) if(!fset.has(t)&&!rk.some(x=>x!==t&&ZTOK[x].source===ZTOK[t].source&&fset.has(x))&&!fk.some(x=>rk.includes(x)&&ZTOK[x].source.includes(ZTOK[t].source))) s-=1; return s; }
// Zuordnung: gleiche Sprache, bester Typ, bei mehreren Zeilen gleichen Typs (z. B. 4 Commander-Decks) der Reihe nach Nummer 01, 02 …; Ansicht 01
function zipAssign(L){ const Z=ART.zimgs||[]; if(!Z.length) return; const used=new Map(), rv=Z.some(z=>z.m.rv);
  for(const r of L.rows){ if(r.zimgMan) continue; r.zimg=null; r.zgal=null; if(rv&&/lorcana/i.test(r.name)&&zipAssignRv(r,Z)) continue; const lang=zipRowLang(r); const rk=zipRowKeys(r.name); if(!rk.length) continue;
    const cand=Z.map((z,i)=>({z,i})).filter(({z})=>!lang||!z.m.lang||z.m.lang===lang); let best=-1e9, bt=null; for(const {z} of cand){ const sc=zipScore(rk,z.m.keys); if(sc>best){ best=sc; bt=z.m.type; } } if(best<1) continue;
    const key=lang+"|"+bt, nrs=[...new Set(cand.filter(({z})=>z.m.type===bt).map(({z})=>z.m.nr))].sort(), k=used.get(key)||0; used.set(key,k+1); const nr=nrs[Math.min(k,nrs.length-1)];
    const pick=cand.filter(({z})=>z.m.type===bt&&z.m.nr===nr).sort((a,b)=>a.z.m.view.localeCompare(b.z.m.view))[0]; if(pick) r.zimg=pick.i; } }
// Für etron: höchstens 1920 px, PNG (mit Transparenz); wird es zu groß, JPG auf weißem Grund
async function zipB64(i){ const z=(ART.zimgs||[])[i]; if(!z) return null; try{ const bmp=await createImageBitmap(z.blob); const k=Math.min(1,1920/Math.max(bmp.width,bmp.height)), cv=document.createElement("canvas"); cv.width=Math.round(bmp.width*k); cv.height=Math.round(bmp.height*k);
    const g=cv.getContext("2d"); g.drawImage(bmp,0,0,cv.width,cv.height); let u=cv.toDataURL("image/png"); if(u.length>6.5e6){ g.globalCompositeOperation="destination-over"; g.fillStyle="#fff"; g.fillRect(0,0,cv.width,cv.height); u=cv.toDataURL("image/jpeg",0.9); } return u.split(",")[1]; }
  catch(e){ ART.imgErr="Bild "+z.name+" nicht lesbar"; return null; } }
const zipThumb = i => { const z=(ART.zimgs||[])[i]; if(!z) return ""; if(!z.url) z.url=URL.createObjectURL(z.blob); return z.url; };
// WPN mit Produkt-Reitern (Tommy, 29.11.): je Reiter die Zeilen „EN: 1951…“ / „DE: 5010…“; nur DE und EN
function artWpnTabs(R){ const clean=x=>String(x||"").replace(/[™®]/g,"").replace(/\s+/g," ").trim(); const rows=[], seen=new Set();
  const lab=x=>clean(x).replace(/^\d+\s+/,"");
  let set=clean(R.h1); for(const it of (R.items||[]).filter(x=>x.sub===undefined)){ const h=(it.heads||[]).map(clean).find(h=>h.endsWith(lab(it.label))&&h.length>lab(it.label).length+3); if(h){ const c=h.slice(0,h.length-lab(it.label).length).replace(/[\s:|–-]+$/,"").replace(/^Magic:?\s*The Gathering\s*[|:–-]?\s*/i,""); if(c.length>2){ set=c; break; } } }
  set=set.replace(/[\s:|–-]+$/,"").replace(/^Magic:?\s*The Gathering\s*[|:–-]?\s*/i,"");
  // Setname fehlt (Tommy, 30.11.: Marvel Darkhold Destiny → „MTG - Bundle - EN“): aus dem Link …/products/marvel-darkhold-destiny, Schreibweise aus dem Seitentext
  if(set.length<3||/^(products?|magic)$/i.test(set)){ const slug=(String(R.url||"").match(/\/products\/([a-z0-9-]+)/i)||[])[1]||""; const w=slug.split("-").filter(Boolean);
    if(w.length){ const re=new RegExp("\\b"+w.map(x=>x.replace(/[^a-z0-9]/gi,"")).join("[\\s:'’,.|–-]{1,4}")+"\\b","i"); const txt=[R.h1,...(R.items||[]).flatMap(it=>[...(it.heads||[]),it.text||""])].map(clean).join("\n"); const m=txt.match(re);
      set=m?m[0]:w.map(x=>x[0].toUpperCase()+x.slice(1)).join(" "); } }
  for(const it of R.items||[]){ const label=lab(it.label.split(" / ").pop()), parent=lab(it.label.split(" / ")[0]); const lines=String(it.text||"").split(/\n/).map(x=>x.trim());
    const found=[], sku={}; for(const l of lines){ const re=/\b(EN|DE)\s*:\s*(\d{12,13})\b/g; let m; while((m=re.exec(l))) found.push([m[1].toUpperCase(),m[2]]); const k=l.match(/^(EN|DE)\s*:\s*([A-Z]\d{6,10}[A-Z]?)\s*$/i); if(k&&!sku[k[1].toUpperCase()]) sku[k[1].toUpperCase()]=k[2].toUpperCase(); }
    // ohne „EN:/DE:“ (Tommy, 30.11.: Marvel Darkhold Destiny zeigt nur „UPC: 1951…“ und „Languages: English, French, …“) → eine Nummer, Sprache EN
    if(!found.length){ for(const l of lines){ const m=l.match(/^(?:UPC|EAN|GTIN)\s*[:#]?\s*(\d{12,13})\b/i)||(/^(?:UPC|EAN|GTIN)\s*:?$/i.test(l)?["",(lines[lines.indexOf(l)+1]||"").match(/^\d{12,13}$/)?.[0]]:null); if(m&&m[1]&&!found.some(f=>f[1]===m[1])) found.push([/\/de(-[a-z]{2})?\//i.test(String(R.url||""))?"DE":"EN",m[1]]); /* Sprache aus dem Link (…/de/products/…) */ const k=l.match(/^SKU\s*[:#]?\s*([A-Z]\d{6,10}[A-Z]?)\b/i), lk=/\/de(-[a-z]{2})?\//i.test(String(R.url||""))?"DE":"EN"; if(k&&!sku[lk]) sku[lk]=k[1].toUpperCase(); } }
    const full=clean(it.label.split(" / ").pop()), hd=it.sub&&full.startsWith(set+" ")?full:(it.heads||[]).map(clean).find(h=>h.startsWith(set+" ")&&h.length>set.length+2); const ht=hd?hd.slice(set.length+1).replace(/\s*[–—]\s*/g," - ").trim():"";
    // Display-Reiter ohne UPC/EAN (Tommy, 30.11.: Darkhold-Displays fehlten) → trotzdem als Zeile, EAN leer
    if(!found.length&&/display/i.test(label)&&/\S/.test(String(it.text||""))){ const lk=/\/de(-[a-z]{2})?\//i.test(String(R.url||""))?"DE":"EN"; found.push([lk,""]); }
    if(!found.length) continue; if(it.sub===undefined&&(R.items||[]).some(x=>x.label.startsWith(it.label+" / "))) continue;
    if(ht&&seen.has("T:"+ht)) continue; if(ht) seen.add("T:"+ht);
    const typ=ht||(it.sub?`${parent.replace(/\bDecks\b/,"Deck")} - ${label}`:label.replace(/\bDecks\b/,"Deck")); const tx=String(it.text||""), ci=tx.search(/contents|inhalt/i);
    const n=/display/i.test(typ)&&!artPackN(typ)&&!/prerelease/i.test(typ)?((((ci>=0?tx.slice(ci):tx).match(/\b(\d{1,3})\s+(?:[^\s\n]+\s+){0,7}?(?:play |collector |set |draft )?(?:boosters?|packs?)\b/i)||[])[1])||(/collector/i.test(typ)?"12":"30")):undefined;
    for(const [lg,ean] of found){ const name=`MTG - ${set} ${typ} - ${lg}`; if(seen.has(name)) continue; seen.add(name);
      rows.push({name,ean:artNoEan(name)?"":ean,wotcEan:ean,lang:lg,supcode:sku[lg]||"",type:typ,ctx:`${it.label}: ${lg} ${ean}`,dispN:n,...(/prerelease/i.test(typ)&&+((tx.match(/(\d{1,3})\s+packs?\s+per\s+(?:carton|case|display)/i)||[])[1])>1?{minQty:+tx.match(/(\d{1,3})\s+packs?\s+per\s+(?:carton|case|display)/i)[1]}:{}),on:true,wpn:true}); } }
  return {set,rows}; }
// Ganzes Set von der WPN-Seite (Tommy, 29.11.): jede EAN mit dem Produkt davor; DE und EN vorausgewählt
const WPN_TYPE=/(booster|display|bundle|deck|box|kit|case|starter|collection|commander|prerelease|gift|collector|jumpstart|scene|sleeve|playmat|spindown)/i;
function artWpnSet(o){ const set=String(o.h1||o.title||"").replace(/\s*[|–-]\s*(WPN|Wizards).*$/i,"").trim(); const lines=String(o.text||"").split(/\n/).map(x=>x.trim()).filter(Boolean);
  const out=[], seen=new Set(); let from=0;
  // Produktname aus der Überschrift „Nauctis™: The Sunken Realm Prerelease Pack“ (Set-Name + Produkt), Tommy 29.11.
  const cl=x=>x.replace(/[™®]/g,"").trim(); let head="", setN=set; for(const l of lines){ const b=lines.find(x=>x!==l&&x.length>l.length+3&&x.startsWith(l+" ")&&l.length>6); if(b&&b.length<90){ setN=cl(l); head=cl(b.slice(l.length)); break; } }
  lines.forEach((l,i)=>{ const eans=l.match(/\b\d{12,13}\b/g); if(!eans) return; const blk=lines.slice(Math.max(from,i-8),i+1); from=i+1;
    for(const ean of eans){
      // WPN zeigt „EN: 1951…  DE: 5010…“: Sprache steht direkt vor der Nummer (Tommy, 29.11.)
      const pre=(l.slice(0,l.indexOf(ean)).match(/\b(EN|DE|FR|IT|JP|JA|ES|PT|KO|ZH|RU)\s*[:\-]?\s*$/i)||[])[1]||(i>0&&(lines[i-1].match(/^(EN|DE|FR|IT|JP|JA|ES|PT|KO|ZH|RU)\s*:?$/i)||[])[1])||"";
      const all=blk.join(" · "), lg=pre?pre.toUpperCase().replace("JA","JP"):/\b(german|deutsch|de)\b/i.test(all)?"DE":/\b(english|englisch|en)\b/i.test(all)?"EN":/\b(french|français|fr)\b/i.test(all)?"FR":/\b(italian|italiano|it)\b/i.test(all)?"IT":/\b(spanish|español|es)\b/i.test(all)?"ES":/\b(japanese|jp|ja)\b/i.test(all)?"JP":/\b(portuguese|pt)\b/i.test(all)?"PT":/\b(chinese|korean|russian)\b/i.test(all)?"XX":"";
      const tl=blk.filter(x=>WPN_TYPE.test(x)&&!/^(upc|ean|gtin|sku|language|sprache)\b/i.test(x)&&x.length<90); let type=tl.find(x=>!/^\d+\s/.test(x))||tl[0]||""; type=type.replace(/\b(upc|ean|gtin)\b.*$/i,"").replace(set,"").replace(/^[\s:–-]+|[\s:–-]+$/g,"").trim(); if(head) type=head;
      const nm=String(cl(setN||set)+" "+type).replace(/\s{2,}/g," ").trim(), n=(all.match(/(\d{1,3})\s*(?:play |collector |set |draft |jumpstart )?(?:boosters?|packs?)\b/i)||[])[1];
      const img=(o.imgs||[]).find(x=>type.length>4&&norm(x.alt||"").includes(norm(type).slice(0,20)))?.u||"";
      const nmF=`MTG - ${nm}${lg?" - "+lg:""}`; if(seen.has(ean+"|"+nmF)) continue; seen.add(ean+"|"+nmF); out.push({name:nmF,ean:artNoEan(nmF)?"":ean,wotcEan:ean,lang:lg,type,ctx:all.slice(-160),dispN:/display/i.test(type)&&n?String(n):(/display/i.test(type)?"":undefined),img,on:lg==="DE"||lg==="EN",wpn:true}); } });
  return {set,rows:out}; }
function artWpnBest(list, bname){ const w=norm(bname||"").split(/\s+/).filter(x=>x.length>2&&!/^(mtg|magic|the|gathering)$/.test(x)); const de=/\b(de|deutsch|german)\b/i.test(bname||""), en=/\b(en|englisch|english)\b/i.test(bname||"");
  let best=null, bs=-1; for(const x of list){ const c=norm(x.ctx); let s=w.filter(t=>c.includes(t)).length+(/booster/.test(c)?2:0)-(/display|box|case|bundle/.test(c)?2:0)+(de&&/german|deutsch|\bde\b/.test(c)?2:0)+(en&&/english|\ben\b/.test(c)?2:0); if(s>bs){ bs=s; best=x; } } return best?.ean||""; }

async function artLoadLists(){ ART.loading=true; try{ ART.lists=await etronCall("art_lists",{}); }catch(e){ ART.lists={err:String(e.message||e)}; } ART.loading=false;
  const f=ART.f; if(!f.supplier&&ART.L?.heo) artPickHeo();
  // Steuer standardmäßig „UST_022 Normalsteuersatz 20%“ (Tommy, 29.11.)
  { const TL=ART.lists?.tax||[], good=TL.filter(x=>!ewTaxBad(x)), cur=TL.find(x=>String(x.id)===String(f.tax));
    if(cur&&ewTaxBad(cur)){ const g=ewTaxGood(TL,cur); if(g){ f.tax=String(g.id); artDefSave({tax:f.tax}); toast(`Steuer umgestellt auf „${g.name}“ (die bisherige war nicht im Preis inbegriffen).`,7000); } }
    if(!f.tax){ const t=good.find(x=>/UST_022/i.test(x.name))||good.find(x=>/normalsteuersatz\s*20/i.test(x.name)); if(t){ f.tax=String(t.id); artDefSave({tax:f.tax}); } } }
  render(); }
function artPickHeo(){ const h=(ART.lists?.sup||[]).find(x=>/\bheo\b/i.test(x.name)); if(h) ART.f.supplier=String(h.id); }
const artSel = (key, list, empty) => { const v=ART.f[key]; if(!list) return `<select disabled><option>${ART.loading||!ART.lists?"… lädt aus etron":"in etron nicht verfügbar"}</option></select>`;
  return `<select data-af="${key}"><option value="">${empty}</option>${list.map(x=>`<option value="${x.id}" ${String(x.id)===String(v??"")?"selected":""}>${esc(x.name)}</option>`).join("")}</select>`; };

// Daten einer heo-Seite über die Erweiterung holen (die Seite wird kurz im Hintergrund in Chrome geöffnet, mit deinem heo-Login)
// vb-v322 (Tommy, 10.12.): „TAP“ im Namen immer als „The Army Painter“ ausschreiben (Cubegolem liefert „TAP - …“)
const artNameFix = n => String(n||"").replace(/^\s*TAP\s*[-–:]\s*/i,"The Army Painter - ").replace(/^\s*TAP\s+(?=\S)/,"The Army Painter - ");
// Zubehör-Marken vorne im Namen (Tommy, 12.12.: „Gamegenic - Slide Card Cases“, besser über Google zu finden): feste Liste, für alle Lieferanten
const ART_BRANDS=[["Gamegenic",/\bgame\s*genic\b(?!-)(?:\s*[®™]|'s\b)?/i],["Ultra Pro",/\bultra[\s-]*pro\b(?!-)(?:\s*[®™]|'s\b)?/i],["Dragon Shield",/\bdragon\s*shield\b(?!-)(?:\s*[®™]|'s\b)?/i],["Ultimate Guard",/\bultimate\s*guard\b(?!-)(?:\s*[®™]|'s\b)?/i]];
/* erst der Name, dann der Hersteller (nur wenn er mit der Marke beginnt, z. B. „Gamegenic GmbH“) */
const artBrand = (name,maker) => { for(const [b,re] of ART_BRANDS) if(re.test(String(name||""))) return b; const m=String(maker||"").trim(); for(const [b,re] of ART_BRANDS){ const x=m.match(re); if(x&&x.index===0) return b; } return ""; };
function artBrandName(name,maker){ const n=String(name||"").replace(/\s+/g," ").trim(), b=artBrand(n,maker); if(!b) return n; const re=ART_BRANDS.find(x=>x[0]===b)[1];
  const rest=n.replace(re,"").replace(/\(\s*\)|\[\s*\]/g,"").replace(/\s+(by|von)\s*$/i,"").replace(/\s*[-–:|]\s*[-–:|]\s*/g," - ").replace(/\s{2,}/g," ").trim().replace(/^[-–:|]\s*/,"").replace(/\s*[-–:|]$/,"").trim();
  return rest?`${b} - ${rest}`:n; }
/* Sammelkarten-Erkennung für die Attribut-Sperre (ohne Star Wars/Herr der Ringe, da gibt es auch Brettspiele; Star Wars Unlimited ist TCG) */
const ART_TCG=/\btcg\b|\bccg\b|sammelkart|trading card|booster|starter\s*deck|pok[eé]mon|yu-?gi-?oh|one piece|\bmagic\b|\bmtg\b|lorcana|digimon|flesh (and|&) blood|riftbound|sorcery|dragon ?ball|weiss|union arena|altered|gundam|vanguard|star wars:? unlimited/i;
async function artScrape(url){ const o=await artScrape0(url); if(o&&o.name) o.name=artBrandName(artNameFix(o.name),o.maker);
  /* Attribute (Alter/Spieler/Dauer) nur für Brettspiele (Tommy, 11.12./12.12.): Zubehör und TCG bekommen keine */ if(o&&Array.isArray(o.attrs)&&o.attrs.length&&(o.board===false||artBrand(o.name,o.maker)||ART_TCG.test(artAlias(o.name)))) o.attrs=[];
  return o; }
async function artScrape0(url){ let r;
  // vb-v256: heo-Artikel zuerst über die heo-API (wenn ein Zugang gespeichert ist), sonst wie bisher die heo-Seite lesen
  if(isHeo(url)&&!isAmigo(url)){ const nr=decodeURIComponent((String(url).match(/\/product\/([^/?#]+)/i)||["",""])[1]); let c=null; try{ c=await heoCfg(); }catch(e){}
    if(nr&&heoProf(c)){ try{ const o=await heoProduct(nr); if(!o.none&&o.name){ toast(`Daten über die heo-API geholt${o.avail?" · Verfügbarkeit: "+o.avail:""}`,5000); return o; } dlog("WARN",`HEO ${nr}: API ohne Artikel, lese Seite`); }
      catch(e){ dlog("WARN",`HEO ${nr}: API-Fehler ${e.message||e}, lese Seite`); toast("heo-API: "+(e.message||e)+" – lese stattdessen die heo-Seite.",6000); } } } if(isPg(url)){ const ev=String(S.extOk||""); if(ev&&ev!=="true"&&!/^1\.(5[3-9]|[6-9]\d)/.test(ev)) throw new Error(`Für Pegasus-Seiten braucht die Chrome-Erweiterung Version 1.53 (jetzt: ${ev}). Anleitung oben auf der Seite „Artikel anlegen“.`); }
  try{ r=await extSend({type:"scrape",url}); }catch(e){ throw new Error("Chrome-Erweiterung nicht gefunden."); }
  if(r?.error) throw new Error(/Adresse nicht erlaubt$|^Nur Artikelseiten von heo\.com(, cubegolem\.si und wpn| können)/.test(r.error)?"Die Chrome-Erweiterung ist zu alt. Bitte auf Version 1.35 aktualisieren (Anleitung oben auf dieser Seite).":r.error); return artParse(r); }
// Blackfire-Langtext aus dem Text über „Read full description“ (auch wenn der Beschreibungs-Reiter nichts Brauchbares lieferte, Tommy 30.11.: Riftbound Binder)
function artBfDescTxt(d){ const L=String(d.text||"").split("\n"), i=L.findIndex(l=>/read full description|ganze beschreibung|mehr lesen/i.test(l)); if(i<=0) return ""; const out=[]; for(let j=i-1;j>=0&&out.length<20;j--){ const l=L[j].replace(/[›‹]\s*$/,"").trim(); if(/deadline|release date|erscheinungsdatum|\d{2}\/\d{2}\/\d{4}|item no|product no/i.test(l)) break; if(l) out.unshift(l); } const t=out.join("\n"); if(t.length<=40) return "";
  // Volltext weiter unten auf der Seite (Tommy, 30.11.: oben steht nur die gekürzte Vorschau): gleicher Anfang, länger
  const key=norm(t).slice(0,50); for(let k=i+1;k<L.length;k++){ if(!key||!norm(L[k]).startsWith(key.slice(0,Math.min(key.length,norm(L[k]).length,50)))||norm(L[k]).length<20) continue; const full=[]; for(let j=k;j<L.length&&full.length<40;j++){ const l=L[j].trim(); if(/^(specifications|spezifikationen|technische daten|related products|similar products|you may also like|recently viewed|newsletter|ähnliche (produkte|artikel)|gtin|item no|product no)\b/i.test(l)) break; full.push(l); }
    const f=full.join("\n").replace(/\n{3,}/g,"\n\n").trim(); if(f.length>t.length) return f; }
  return t; }
function artParse(d){ if(d&&isBf(d.url)){ const t=artBfDescTxt(d); const bd=String(d.bfDesc||""); if(t&&(bd.length<=40||(t.length>bd.length&&norm(t).startsWith(norm(bd).slice(0,40))))) d={...d,bfDesc:t}; /* fehlend oder gekürzte Vorschau → Volltext */ }
  // Blackfire: nie den allgemeinen „Beschreibung“-Block nehmen, der stammt oft von einem anderen Artikel weiter unten (Tommy, 29.11.: Arrakis … 5 Piece)
  // ohne Description (Tommy, 29.11.): keine Spezifikations-Tabelle, keine Artikel-Kacheln („… 5 Piece“) als Langtext
  if(d&&d.bfDesc&&(/\b(GTIN|Herstellernummer|Manufacturer Code|Sales Status)\b/i.test(d.bfDesc)||/^\s*\d+\s*\n\s*(Piece|Stück)\b/im.test(d.bfDesc)||/add to basket|in den warenkorb/i.test(d.bfDesc))) d={...d,bfDesc:artBfDescTxt(d)};
  if(d&&isAsm(d.url)) d={...d,desc:d.asm&&String(d.asm.desc||"").length>30?d.asm.desc:""};
  if(d&&isPg(d.url)&&d.pg&&String(d.pg.desc||"").length>30) d={...d,desc:d.pg.desc};
  if(d&&isBf(d.url)) d={...d,desc:d.bfDesc&&String(d.bfDesc).length>40?d.bfDesc:""}; const o={pairs:[]}; const flat=x=>Array.isArray(x)?x.flatMap(flat):x&&x["@graph"]?flat(x["@graph"]):x?[x]:[];
  const prod=flat(d.ld||[]).find(x=>x&&/Product/i.test([].concat(x["@type"]||"").join(" ")));
  if(prod){ o.name=prod.name; o.ean=prod.gtin13||prod.gtin||prod.gtin14||prod.gtin12||prod.gtin8||""; o.supcode=prod.sku||prod.mpn||""; o.desc=prod.description||"";
    const of=[].concat(prod.offers||[])[0]; if(of&&of.price!=null) o.ek=priceOf(String(of.price)); let im=[].concat(prod.image||[])[0]; if(im&&typeof im==="object") im=im.url; o.img=im||""; }
  const m=d.meta||{}; const P=(d.pairs||[]).map(([k,v])=>[String(k||"").toLowerCase().replace(/\s+/g," ").trim(),String(v||"").replace(/\s+/g," ").trim()]).filter(([k,v])=>k&&v&&k.length<50);
  o.pairs=P.slice(0,80); const pv=re=>{ const p=P.find(([k])=>re.test(k)); return p?p[1]:""; };
  const T=String(d.text||"")+(d.hidden?"\n"+d.hidden:""); const tx=re=>{ const x=T.match(re); return x?x[1]:""; };
  const h1=String(d.h1||"").trim(); if(!o.name) o.name=h1&&!/loading|please wait/i.test(h1)?h1:(m["og:title"]||"");
  if(!o.ean){ const v=pv(/\b(ean|gtin|barcode|upc)\b/); o.ean=(v.match(/\d{8,14}/)||[""])[0]||tx(/\b(?:EAN|GTIN|Barcode)\b[^\d\n]{0,20}(\d{8,14})/i); }
  if(!o.supcode) o.supcode=(pv(/^(art(ikel)?\.?\s*-?\s*(nr|nummer)|artikelnr|heo|bestell\s*-?nr|sku|item)/).match(/[A-Z0-9][A-Z0-9-]{3,}/i)||[""])[0]||(String(d.url||"").match(/\/product\/([A-Z0-9-]+)/i)||["",""])[1];
  const uvp=pv(/(uvp|empf|unverbindl|rrp|srp|msrp|verkaufspreis|vk-preis|endkunden)/)||tx(/(?:UVP|empf\.?\s*VK|unverbindliche Preisempfehlung|SRP|RRP|Endkundenpreis|Verkaufspreis)[^\d\n]{0,30}(\d{1,5}(?:[.,]\d{3})*[.,]\d{2})/i); if(uvp) o.vk=priceOf((uvp.match(/\d[\d.,]*/)||[""])[0]);
  if(o.ek==null){ const ek=pv(/(ihr preis|händlerpreis|haendlerpreis|einkaufspreis|^ek\b|netto)/)||tx(/(?:Ihr Preis|Händlerpreis|EK)[^\d\n]{0,25}(\d{1,5}(?:[.,]\d{3})*[.,]\d{2})/i); if(ek) o.ek=priceOf((ek.match(/\d[\d.,]*/)||[""])[0]); }
  // heo (Tommy, 28.11.): Preiszeilen „9,59 €“ (dein Preis) · „Basispreis: 10,66 €“ (Listen-EK) · „19,99 €“ (UVP, ohne Beschriftung)
  const PR=/(\d{1,4}(?:\.\d{3})*,\d{2})\s*€/, pl=(T.match(/[^\n]{0,60}\d{1,4},\d{2}\s*€[^\n]{0,40}/g)||[]), bi=pl.findIndex(l=>/basispreis|base price/i.test(l));
  // Cubegolem (Tommy, 30.11.): „9,82 € Base Price: 13,09 €“ oft in einer Zeile → Preis nach dem Wort = Liste, davor = dein Preis
  if(bi>=0){ const BL=pl[bi], bm=BL.match(/(?:basispreis|base price)\s*:?\s*(\d{1,4}(?:\.\d{3})*,\d{2})\s*€/i), pre=BL.slice(0,BL.search(/basispreis|base price/i)).match(PR); const b=priceOf(bm?bm[1]:(BL.match(PR)||[])[1]); if(b!=null){ o.ekList=b; const net=pre?priceOf(pre[1]):bi>0?priceOf((pl[bi-1].match(PR)||[])[1]):null;
      if(net!=null&&net<b){ o.ekNet=net; const d=(1-net/b)*100; o.disc=Math.abs(d-Math.round(d))<0.3?Math.round(d):Math.round(d*10)/10; }
      if(!uvp){ const nx=pl.slice(bi+1).map(l=>priceOf((l.match(PR)||[])[1])).find(x=>x!=null&&x>b); if(nx!=null) o.vk=nx; } } }
  // Cubegolem ohne „Basis-Preis“ (Vorbestellartikel, Tommy 08.12.): angezeigter Preis vor „Vorbestellung“/„In den Warenkorb“ = Netto-EK, Liste = EK, kein Rabatt
  else if(/cubegolem\.(si|de)\//i.test(String(d.url||""))){ const B=/\n\s*(vorbestellung|vorbestellen|in den warenkorb|pre-?order|add to cart)\s*\n/gi; let b, net=null; while((b=B.exec(T))&&net==null){ const ps=(T.slice(Math.max(0,b.index-160),b.index).match(/\d{1,4}(?:\.\d{3})*,\d{2}\s*€/g)||[]); if(ps.length) net=priceOf(ps[ps.length-1]); } if(net!=null){ o.ek=null; o.ekList=net; o.ekNet=net; o.disc=0; } }
  // heo ohne „Basispreis“ (z. B. Vorbestellartikel, Tommy 29.11.): erster Preis = dein Preis, ein deutlich höherer danach = UVP
  else if(!uvp&&isHeo(d.url)){ const ps=pl.map(l=>priceOf((l.match(PR)||[])[1])).filter(x=>x!=null); if(ps.length>=2){ const net=ps[0], hi=ps.slice(1).find(x=>x>=net*1.3); if(hi!=null) o.vk=hi; if(o.ek==null) o.ek=net; } }
  if(isBf(d.url)) artParseBf(o,T,P,pv,d);
  if(isAsm(d.url)) artParseAsm(o,T,d);
  if(isAmigo(d.url)) artParseAmigo(o,T);
  if(isPg(d.url)) artParsePg(o,T,d);
  const rel=pv(/(erstverkauf|erschein|release|liefertermin|verfügbar ab|vö\b)/)||tx(/(?:Erstverkaufstag|Erscheinungs(?:datum|termin)|Release|Liefertermin)[^\d\n]{0,20}(\d{1,2}\.\d{1,2}\.\d{4})/i);
  if(rel&&!o.release){ const dm=rel.match(/\d{1,2}\.\d{1,2}\.\d{4}/), ds=rel.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/); o.release=dm?isoFix(dm[0]):ds?`${ds[3]}-${ds[2].padStart(2,"0")}-${ds[1].padStart(2,"0")}`:rel.slice(0,30); }
  // Bild: zuerst eines, dessen Adresse die Lieferanten-Nr. enthält, dann eines mit passendem Alt-Text, dann das größte/OG-Bild
  { const code=String(o.supcode||(String(d.url||"").match(/\/product\/([A-Z0-9-]+)/i)||["",""])[1]||"").toLowerCase(), L=(d.imgs||[]).filter(x=>x&&x.u);
    const byCode=code.length>=4?L.find(x=>x.u.toLowerCase().includes(code)):null, nm=String(o.name||h1).toLowerCase().slice(0,25), byAlt=nm.length>5?L.find(x=>String(x.alt).toLowerCase().includes(nm.slice(0,20))):null;
    ART.lastImgs=L.slice(0,15).map(x=>x.u); ART.lastPick={code:byCode?.u||"",alt:byAlt?.u||"",og:m["og:image"]||"",big:d.img||""};
    ART.lastPick.ld=o.img||""; const nmF=norm(o.name||h1), byAltF=nmF.length>8?L.find(x=>norm(x.alt)===nmF||(nmF.length>30&&norm(x.alt).startsWith(nmF.slice(0,60)))):null; ART.lastPick.altF=byAltF?.u||"";
    // Cubegolem (Tommy, 30.11.: bei jedem Artikel dieselbe Figur = Seiten-Standardbild): Bild mit dem ähnlichsten Alt-Text zum Seitentitel, og:image nur zuletzt
    const tk=x=>new Set(norm(x).split(/\s+/).filter(w=>w.length>2&&!/^(the|and|mtg|magic|gathering|display|box|boxes)$/.test(w))), want=tk(h1+" "+(o.name||"")), sim=x=>{ const a=tk(x.alt||""); if(!a.size||!want.size) return 0; let n=0; for(const w of a) if(want.has(w)) n++; return n/Math.min(a.size,want.size); };
    const bySim=isCube(d.url)?L.filter(x=>!/logo|banner|icon|avatar|placeholder|mascot|maskota/i.test(x.u)).map(x=>({x,s:sim(x)})).filter(y=>y.s>=0.6).sort((a,b)=>b.s-a.s)[0]?.x:null; if(ART.lastPick) ART.lastPick.sim=bySim?.u||"";
    o.img=isCube(d.url)?((byAltF&&byAltF.u)||(bySim&&bySim.u)||(byCode&&byCode.u)||o.img||d.img||m["og:image"]||""):(o.img||(byCode&&byCode.u)||(byAlt&&byAlt.u)||m["og:image"]||d.img||""); /* Cubegolem: strukturiertes Bild war ein anderes Produkt (Tommy, 30.11.) */ o.imgCount=L.length;
    // Amigo: Platzhalterbild (Amigo-Logo mit Fragezeichen, vor dem Bild-Embargo) nicht übernehmen (Tommy, 30.11.)
    if(isAmigo(d.url)){ const pk=L.find(x=>x.u===o.img); if(/placeholder|no[-_]?image|nopic|dummy|logo|fragezeichen|questionmark|keinbild/i.test(String(o.img||""))||(pk&&/^\s*amigo\s*$/i.test(pk.alt||""))) o.img="";
      // vb-v316 (Tommy, 10.12.): Produktbilder liegen unter /img/products/variants/<Größe>/<datei>.avif; je Datei die größte Fassung (mindestens M = große Ansicht), erstes = Hauptbild, Rest = Galerie
      const G=artAmigoImgs(L); if(G.length){ o.img=G[0]; o.imgs=G; } }
    // heo-Bilder liegen unter heomedia.com/img/nrm/d_<nr>.jpg (Tommy, 28.11.)
    if(!o.img&&code.length>=4&&isHeo(d.url)&&!isAmigo(d.url)) o.img=`https://www.heomedia.com/img/nrm/x_${code}.jpg`;
    // großes Bild: x_ statt d_ (Mini) (Tommy, 28.11.)
    o.img=String(o.img||"").replace(/(heomedia\.com\/img\/[a-z]+\/)[a-z]_([a-z0-9-]+\.jpg)/i,"$1x_$2"); } if(o.img&&!/^https:\/\//.test(o.img)) o.img="";
  { const mk=pv(/^(manufacturer( code| name)?|hersteller(name)?|brand|marke)$/); if(mk&&mk.length<60) o.maker=mk; } if(o.pgMaker) o.maker=o.pgMaker;
  o.desc=String(d.desc||o.desc||m["og:description"]||"").trim().slice(0,4000); o.name=String(o.name||"").trim().slice(0,200); o.ean=String(o.ean||"").replace(/\D/g,""); o.url=d.url||"";
  o.textHead=(T.match(/[^\n]{0,60}\d{1,4},\d{2}\s*€[^\n]{0,40}/g)||[]).slice(0,12).join("\n");
  o.unavail=/nicht mehr (verfügbar|lieferbar|erhältlich)|ausverkauft|discontinued|no longer available/i.test(T.slice(0,8000));
  o.login=/anmelden|einloggen|login/i.test(h1)||(!o.name&&/anmelden|login/i.test(T.slice(0,2000)));
  if(/cubegolem\.(si|de)\//i.test(String(d.url||""))&&o.name) o.name=cgName(o.name);
  return o; }
// Blackfire (Tommy, 29.11.): „Item No. 151412 | Product No. YGO-HFSA-EN“, Preis „€ 89,51 -15,00% € 76,08 price per Piece excl. tax“, EAN unter „Specifications“, Rabatt teils gestaffelt
function artParseBf(o,T,P,pv,d){ const flat=T.replace(/[ \t\u00a0]+/g," ");
  const it=flat.match(/Item\s*No\.?\s*:?\s*(\d{3,8})/i)||flat.match(/Art(?:ikel)?\.?\s*-?\s*Nr\.?\s*:?\s*(\d{3,8})/i)||String(d.url||"").match(/-(\d{3,8})(?:[?#]|$)/); if(it) o.supcode=it[1];
  const pn=flat.match(/Product\s*No\.?\s*:?\s*([A-Z0-9][A-Z0-9.\-\/]{2,30})/i)||flat.match(/(?:Hersteller|Produkt)\s*-?\s*Nr\.?\s*:?\s*([A-Z0-9][A-Z0-9.\-\/]{2,30})/i); if(pn) o.mfrNo=pn[1]; { const hn=pv(/^(herstellernummer|manufacturer (no|number|part)|mpn)/); if(hn) o.mfrNo=hn; }
  if(!o.ean){ const e=flat.match(/\b(?:EAN|GTIN|Barcode)[^\d\n]{0,25}(\d{8,14})\b/i); if(e) o.ean=e[1]; }
  // Preisblock: von „Price/Preis“ bis „price per“/„excl. tax“; hochgestellte Cent („76,⁰⁸“) können in eigener Zeile stehen
  const i0=flat.search(/\n\s*(?:Price|Preis)\s*\n/i), seg0=i0>=0?flat.slice(i0,i0+400):flat.slice(0,0), j=seg0.search(/price per|preis pro|excl\.?\s*tax|zzgl|exkl/i), seg=(j>0?seg0.slice(0,j):seg0).replace(/(\d)\s*([.,])\s*\n?\s*(\d{2})\b/g,"$1$2$3");
  const ps=[...seg.matchAll(/€\s*(\d{1,5}(?:[.,]\d{3})*[.,]\d{2})|(\d{1,5}(?:[.,]\d{3})*[.,]\d{2})\s*€/g)].map(m=>priceOf(m[1]||m[2])).filter(x=>x!=null), dm=seg.match(/-\s*(\d{1,2}(?:[.,]\d{1,2})?)\s*%/);
  if(ps.length){ o.ek=null; if(ps.length>=2&&ps[0]>ps[1]){ o.ekList=ps[0]; o.ekNet=ps[1]; const dd=dm?priceOf(dm[1]):(1-ps[1]/ps[0])*100; o.disc=Math.round(dd*100)/100; } else { o.ekList=ps[0]; } }
  // UVP/RRP aus „Specifications“
  if(o.vk==null){ const v=pv(/(rrp|srp|msrp|uvp|retail|recommended|empf)/)||(flat.match(/(?:RRP|SRP|MSRP|UVP|Recommended retail price|Retail price|empf\.? VK)[^\d\n]{0,30}(\d{1,5}(?:[.,]\d{3})*[.,]\d{2})/i)||[])[1]||""; if(v) o.vk=priceOf((v.match(/\d[\d.,]*/)||[""])[0]); }
  // Staffel („from 6 pieces -20 %“, „ab 6 Stück …“): nur als Hinweis, EK bleibt der Preis für 1 Stück
  const st=(flat.match(/[^\n]{0,40}\b(?:from|ab)\s+\d{1,4}\s*(?:pieces?|pcs|stück|stk)[^\n]{0,40}/gi)||[]).map(x=>x.trim()).filter((x,i,a)=>a.indexOf(x)===i).slice(0,6); // Popup „View volume discount“ (Tommy, 29.11.): Tabelle Quantity | UOM | Price | Discount, z. B. „1 Piece € 76,08 15,00%“
  const vt=[...flat.matchAll(/(?:^|\n)\s*(\d{1,4})\s+(?:Piece|Pieces|Stück|Stk\.?|pcs|Box|Display|Case)?\s*€\s*(\d{1,5}(?:[.,]\d{3})*[.,]\d{2})\s+(\d{1,2}(?:[.,]\d{1,2})?)\s*%/gi)].map(m=>({n:+m[1],p:priceOf(m[2]),d:priceOf(m[3])})).filter((x,i,a)=>a.findIndex(y=>y.n===x.n)===i);
  if(vt.length>1) st.unshift(...vt.map(x=>`ab ${x.n} Stk. ${x.p!=null?x.p.toFixed(2).replace(".",","):"?"} € (-${String(x.d).replace(".",",")} %)`)); o.volTab=vt;
  if(st.length) o.staffel=st.slice(0,6).join(" · ");
  const rl=flat.match(/Release date\s*:?\s*(\d{1,2})\/(\d{1,2})\/(\d{4})/i); if(rl) o.release=`${rl[3]}-${rl[2].padStart(2,"0")}-${rl[1].padStart(2,"0")}`;
  if(o.mfrNo) o.pairs.unshift(["product no. (hersteller)",o.mfrNo]); if(o.staffel) o.pairs.unshift(["staffel",o.staffel]); if(d.hidden) o.bfSpec=String(d.hidden).slice(0,1500); }
// Asmodee (Tommy, 30.11.): Preis „27,60 € Exkl. 19% MwSt.“ (Listen-EK netto), „Der Rabatt von 11% wird im Warenkorb … abgezogen“ (sonst 0 %),
// volle VE „… 3% Rabatt pro Einheit“ nur als Hinweis; Reiter „Weitere Informationen“ (SKU, EAN, Sprache, Verlag, Spieldauer/Spieleranzahl/Alter → etron-Attribute)
const ASM_MON={januar:1,februar:2,"märz":3,maerz:3,april:4,mai:5,juni:6,juli:7,august:8,september:9,oktober:10,november:11,dezember:12};
function artAsmRelease(t){ t=String(t||""); const dm=t.match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/); if(dm) return `${dm[3]}-${dm[2].padStart(2,"0")}-${dm[1].padStart(2,"0")}`;
  const mm=t.toLowerCase().match(/(januar|februar|märz|maerz|april|mai|juni|juli|august|september|oktober|november|dezember)\s+(\d{4})/); return mm?`${mm[2]}-${String(ASM_MON[mm[1]]).padStart(2,"0")}-01`:""; }
const artAsmLang = s => { s=String(s||"").toLowerCase(); const L=[]; if(/\bde\b|deutsch|german/.test(s)) L.push("DE"); if(/\ben\b|englisch|english/.test(s)) L.push("EN"); if(/\bfr\b|franz|french/.test(s)) L.push("FR"); return L.length===1?L[0]:L.length>1?L.join("/"):""; };
// Attributwerte im etron-Format (Tommy, 30.11.): „30 Minuten“, „1-6“, „8+“
function artAsmAttrs(get){ const n=x=>(String(x||"").match(/\d{1,3}/)||[""])[0], A=[];
  const dur=n(get(/^spieldauer/)), pa=n(get(/^spieleranzahl ab|^spieler(anzahl)? (von|min)/)), pb=n(get(/^spieleranzahl bis|^spieler(anzahl)? (bis|max)/)), age=n(get(/^(spiel)?alter/));
  if(dur) A.push({a:"Spieldauer",v:dur+" Minuten"}); if(pa||pb) A.push({a:"Spieleranzahl",v:pa&&pb&&pa!==pb?`${pa}-${pb}`:(pa||pb)}); if(age) A.push({a:"Alter",v:age+"+"}); return A; }
const AMIGO_SZ=["XXS","XS","S","M","L","XL","XXL"];
function artAmigoImgs(L){ const by=new Map(); for(const x of L||[]){ const m=String(x.u||"").match(/^(https:\/\/(?:www\.)?amigo-webshop\.de\/img\/products\/variants\/)([A-Z]{1,3})\/([^/?#]+\.(?:avif|jpe?g|png|webp))(?:[?#].*)?$/i); if(!m) continue;
    if(/placeholder|no[-_]?image|nopic|dummy|logo|fragezeichen|keinbild/i.test(m[3])||/^\s*amigo\s*$/i.test(x.alt||"")) continue; const sz=Math.max(AMIGO_SZ.indexOf(m[2].toUpperCase()),AMIGO_SZ.indexOf("M")), k=m[3].toLowerCase(), cur=by.get(k);
    if(!cur||sz>cur.sz) by.set(k,{sz,u:m[1]+AMIGO_SZ[sz]+"/"+m[3]}); }
  return [...by.values()].map(x=>x.u).slice(0,12); }
// Amigo-Produktseite: „Artikelnummer: 16163 · EAN: 0196214161634 · Mindestmenge: 3“, „Nettoeinzelpreis 13,49 €“, „HNP 13,49 € / UVP* 24,99 €“, „EVT 13. Februar 2027“
function artParseAmigo(o,T){ const flat=T.replace(/[ \t\u00a0]+/g," "), g=re=>(flat.match(re)||[])[1]||"";
  const an=g(/Artikelnummer\s*:?\s*([A-Z0-9-]{2,20})/i); if(an){ o.supcode=an; o.mfrNo=""; }
  // führende 0 bei Pokémon-EANs (UPC mit 0 davor) nicht übernehmen (Tommy, 30.11.)
  let ean=g(/\bEAN\s*:?\s*(\d{8,14})/i); if(/^0\d{12}$/.test(ean)) ean=ean.slice(1); if(ean) o.ean=ean;
  // Mindestmenge/MBE gilt nur für Bestellungen bei Amigo → nicht nach etron (Tommy, 30.11.)
  // „MBE3“ im Namen = Mindestbestellmenge/VE (Tommy, 30.11.): aus dem Namen entfernen, als Mindestmenge nehmen; „PKM“ bleibt
  if(o.name){ const mb=o.name.match(/\s*\bMBE\s*(\d{1,4})\b/i); if(mb){ o.name=o.name.replace(mb[0]," ").replace(/\s{2,}/g," ").trim(); } }
  const net=priceOf(g(/Nettoeinzelpreis\s*:?\s*(\d{1,5}(?:\.\d{3})*,\d{2})/i)), hnp=priceOf(g(/\bHNP\s*:?\s*(\d{1,5}(?:\.\d{3})*,\d{2})/i)), uvp=priceOf(g(/\bUVP\*?\s*:?\s*(\d{1,5}(?:\.\d{3})*,\d{2})/i));
  o.ek=null; if(hnp!=null&&net!=null&&net<hnp-0.004){ o.ekList=hnp; o.ekNet=net; const d=(1-net/hnp)*100; o.disc=Math.round(d*100)/100; } else if(net!=null||hnp!=null){ o.ekList=net??hnp; o.disc=0; o.ekNet=o.ekList; }
  if(uvp!=null) o.vk=uvp;
  const ev=g(/\bEVT\s*:?\s*([^\n]{4,30})/i); if(ev){ const m=ev.toLowerCase().match(/(\d{1,2})\.\s*(januar|februar|märz|maerz|april|mai|juni|juli|august|september|oktober|november|dezember)\s+(\d{4})/); o.release=m?`${m[3]}-${String(ASM_MON[m[2]]).padStart(2,"0")}-${m[1].padStart(2,"0")}`:artAsmRelease(ev)||o.release; }
  const mk=g(/Marke\s*:\s*([^\n]{2,60}?)(?=\s{2,}|\s+Merkmal|\s+Sprache|\n|$)/i); if(mk) o.maker=mk.trim();
  const sp=g(/Sprache\s*:\s*([A-Za-zäöü\/, ]{2,30}?)(?=\s{2,}|\s+Spielart|\s+Min\.|\n|$)/i), lang=artAsmLang(sp); o.lang=lang; if(o.name&&lang&&!/\s-\s(DE|EN|FR)(\/[A-Z]{2})*$/.test(o.name)) o.name=`${o.name.trim()} - ${lang}`;
  const get=re=>{ const L={"spieldauer":g(/Rundendauer\s*:\s*(\d{1,3})/i),"spieleranzahl ab":g(/Min\.?\s*Spielerzahl\s*:\s*(\d{1,2})/i),"spieleranzahl bis":g(/Max\.?\s*Spielerzahl\s*:\s*(\d{1,2})/i),"alter":g(/Mindestalter\s*:\s*(\d{1,2})/i)}; const k=Object.keys(L).find(k=>re.test(k)); return k?L[k]:""; };
  o.attrs=artAsmAttrs(get);
  // Verkaufsstart für Endkunden als interne Notiz am Artikel (Tommy, 30.11.)
  { const vf=flat.match(/Verkauf an Endverbraucher\s*FREIGEGEBEN\s*ab\s*:?\s*(\d{1,2}\.\d{1,2}\.\d{4})/i); if(vf) o.note=`Verkauf an Endverbraucher ab ${vf[1]}`; }
  // Packungsinhalt als Langtext, ohne Embargo-Hinweise
  const pi=flat.match(/Packungsinhalt\s*:?\s*\n([\s\S]{0,3000}?)(?=\n\s*Abmessungen|\n\s*Gewicht|\n\s*Marke\s*:|\*\s*Preis enthält|$)/i); if(pi){ const t=pi[1].split("\n").map(x=>x.trim()).filter(x=>x&&!/^ACHTUNG\b|EMBARGO|FREIGEGEBEN/i.test(x)).join("\n").trim(); if(t.length>20) o.desc=t; else if(!/amigo/i.test(String(o.desc||""))) o.desc=o.desc&&o.desc.length>40?o.desc:""; }
}
// Pegasus (Tommy, 12.12.): angemeldet „Dein Preis: 14,29 € (-12 %)“ = EK netto, „HNP: 16,24 €“ = Listenpreis, „UVP: 24,99 €“ (Preise exkl. MwSt.);
// abgemeldet nur „Regulärer Preis: 24,99 €“ (Endkundenpreis = UVP). „Artikelnummer: 51281G“ = Lieferanten-Nr. UND Herstellercode (auch bei Partnerverlagen, Tommy 12.12.).
// Rabatt steht auf der Seite (Pegasus-Spiele 12 %, Partnerartikel 2 %); fehlt er, nach Hersteller schätzen und im Prüffeld darauf hinweisen.
// Sprache nur als Flagge (alt="de"), Reiter „Produktsicherheit“: Hersteller mit Adresse (+ ggf. Importeur), Galerie in 1920 px.
const PG_PR="(\\d{1,5}(?:\\.\\d{3})*,\\d{2})";
function artPgAddr(lines){ const L=[]; lines.forEach((x,i)=>{ const k=i===0?x.lastIndexOf(","):-1; /* „Firma, Straße 3“: nur am letzten Komma trennen (Firmennamen mit Komma, z. B. „Foo Games, Inc.“) */ if(k>0&&/\d/.test(x.slice(k+1))) L.push(x.slice(0,k).trim(),x.slice(k+1).trim()); else L.push(x); }); const o={name:"",street:"",zip:"",city:"",country:"",web:"",email:""};
  for(const x of L){ const em=x.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/); if(em){ if(!o.email) o.email=em[0]; continue; } const w=x.match(/\b(https?:\/\/[^\s,;]+|www\.[^\s,;]+)/i); if(w){ if(!o.web) o.web=/^www\./i.test(w[1])?"https://"+w[1]:w[1]; continue; }
    if(/^(tel|telefon|phone|fax)\b/i.test(x)) continue; if(!o.name){ if(x.length>100) return null; o.name=x.replace(/\s+/g," "); continue; }
    const z=x.match(/^(?:[A-Z]{1,2}\s?-\s?)?(\d{4,5})\s+(.+?)(?:\s+([A-Z]{2}))?$/); if(z&&!o.zip){ o.zip=z[1]; o.city=z[2]; if(z[3]) o.country=z[3]; continue; }
    if(!o.street&&!o.zip&&x.length<=80){ o.street=x; continue; } if(o.zip&&!o.country&&x.length<=40&&!/\d/.test(x)) o.country=x; }
  return o.name&&(o.street||o.city||o.web||o.email)?o:null; }
function artPgGpsr(txt){ const L=String(txt||"").split(/\r?\n/).map(x=>x.trim()).filter(Boolean), B={}; let cur=null;
  for(const x of L){ const h=x.match(/^(?:angaben\s+(?:zum\s+|zur\s+|des\s+|der\s+)?)?(eu-?\s?importeur|importeur|einführer|hersteller|inverkehrbringer|(?:eu-?\s?)?verantwortliche\s+person)\s*:?$/i);
    if(h){ cur=/import|einführ/i.test(h[1])?"imp":/verantwort|inverkehr/i.test(h[1])?"resp":"mfr"; B[cur]=B[cur]||[]; continue; } if(/^(wichtige hinweise|achtung|warnhinweise?|sicherheitshinweise?)\b/i.test(x)){ cur=null; continue; } if(cur&&B[cur].length<8) B[cur].push(x); }
  const a=k=>B[k]?artPgAddr(B[k]):null; return {imp:a("imp"),resp:a("resp"),mfr:a("mfr")}; }
function artPgAttrs(R){ const pz=String(R["personenzahl"]||R["spieleranzahl"]||""), sd=String(R["spieldauer"]||""), al=String(R["alter"]||"");
  const pm=pz.match(/(\d{1,2})\s*(?:-|–|bis)\s*(\d{1,2})/)||pz.match(/\b(\d{1,2})\s*(?:spielend|spieler|person)/i), am=(pz+" "+al).match(/ab\s*(\d{1,2})\s*jahr/i)||al.match(/(\d{1,2})/);
  const g={"spieldauer":(sd.match(/\d{1,3}/)||[""])[0],"spieleranzahl ab":pm?pm[1]:"","spieleranzahl bis":pm?(pm[2]||pm[1]):"","alter":am?am[1]:""};
  return artAsmAttrs(re=>{ const k=Object.keys(g).find(k=>re.test(k)); return k?g[k]:""; }); }
function artParsePg(o,T,d){ const p=d.pg||{}, R={}; for(const [k,v] of Object.entries(p.rows||{})) R[String(k).toLowerCase().replace(/:$/,"").trim()]=String(v||"").trim();
  const flat=T.replace(/[ \t ]+/g," "), buy=String(p.buy||"")+"\n"+flat;
  const an=(R["artikelnummer"]||(flat.match(/Artikelnummer\s*:?\s*([A-Z0-9][A-Z0-9-]{2,19})/i)||[])[1]||decodeURIComponent((String(d.url||"").match(/\/([A-Za-z0-9-]{3,20})\/?(?:[?#]|$)/)||["",""])[1])).trim();
  if(an){ o.supcode=an; o.mfrNo=an; }
  const ean=(R["ean"]||(flat.match(/\bEAN\s*:?\s*(\d{8,14})/i)||[])[1]||"").replace(/\D/g,""); if(ean.length>=8) o.ean=ean;
  const P=re=>{ const m=buy.match(re); return m?priceOf(m[1]):null; };
  const net=P(new RegExp("Dein\\s*Preis\\s*:?\\s*"+PG_PR,"i")), hnp=P(new RegExp("\\bHNP\\s*:?\\s*"+PG_PR,"i")), uvp=P(new RegExp("\\bUVP\\*?\\s*:?\\s*"+PG_PR,"i"))??P(new RegExp("Regulärer\\s*Preis\\s*:?\\s*"+PG_PR,"i"));
  const dm=buy.match(/Dein\s*Preis[\s\S]{0,60}?\(\s*-\s*(\d{1,2}(?:[.,]\d{1,2})?)\s*%\s*\)/i), dPage=dm?priceOf(dm[1]):null;
  const G=artPgGpsr(p.gpsr), A=G.imp||G.resp||G.mfr; /* EU-Importeur/Verantwortliche Person vor Hersteller (Tommy, 10.12.) */ if(A){ o.mfrAddr=A; o.gpsrName=A.name.slice(0,80); } const mk=(G.mfr||A||{}).name||R["verlag"]||""; if(mk) o.pgMaker=mk.slice(0,60);
  o.ek=null; o.ekList=null; o.ekNet=null; o.disc=null; o.pgDiscGuess=false;
  if(hnp!=null){ o.ekList=hnp; let disc=dPage; if(disc==null&&net!=null&&net<hnp-0.004){ const dd=(1-net/hnp)*100; disc=Math.abs(dd-Math.round(dd))<0.3?Math.round(dd):Math.round(dd*100)/100; } /* 12,01 % durch Cent-Rundung → 12 % */ if(disc==null){ disc=/pegasus\s*spiele/i.test(mk)?12:2; o.pgDiscGuess=true; } o.disc=disc; o.ekNet=net!=null?net:r2(hnp*(1-disc/100)); }
  else if(net!=null){ o.ekList=net; o.ekNet=net; o.disc=0; }
  o.vk=uvp!=null?vkHalf(uvp):null; /* UVP auf ,50/ganze Euro aufrunden (Tommy, 12.12.) */
  const lang=artAsmLang(R["sprache"]||""); o.lang=lang; if(o.name&&lang&&!/\s-\s(DE|EN|FR)(\/[A-Z]{2})*$/.test(o.name)) o.name=`${o.name.trim()} - ${lang}`;
  const at=artPgAttrs(R); o.board=at.some(x=>x.a==="Spieleranzahl")||/brettspiel|kartenspiel|familienspiel|kennerspiel|expertenspiel|kinderspiel|partyspiel|würfelspiel|legespiel/i.test(R["typ"]||""); o.attrs=o.board?at:[]; /* Attribute nur bei Brettspielen, nie Zubehör/TCG (Tommy, 11.12./12.12.) */
  const G2=(Array.isArray(p.gal)?p.gal:[]).filter(u=>/^https:\/\//.test(u)&&!/placeholder|logo|icon/i.test(u)); if(G2.length){ o.img=G2[0]; o.imgs=G2.slice(0,12); }
  const av=(String(p.buy||"").match(/(Nachbestellt[^\n]{0,100}|Voraussichtlich[^\n]{0,100}|Erscheint[^\n]{0,80}|Vorbestell[^\n]{0,80}|Ausverkauft[^\n]{0,60}|Nicht (?:mehr )?lieferbar[^\n]{0,60})/i)||[])[1]; if(av) o.pgAvail=av.replace(/\s+/g," ").trim().slice(0,120); }
const artPgHints = o => [o.pgDiscGuess?`Rabatt steht nicht auf der Seite, angenommen ${String(o.disc).replace(".",",")} % (${/pegasus\s*spiele/i.test(o.maker||"")?"Pegasus-Spiel":"Partnerartikel"}). Bitte prüfen.`:"",o.pgAvail?`Pegasus: ${o.pgAvail}`:""].filter(Boolean);
function artParseAsm(o,T,d){ const a=d.asm||{}, flat=T.replace(/[ \t ]+/g," "), AP=(a.pairs||[]).map(([k,v])=>[String(k).toLowerCase().replace(/\s+/g," ").trim(),String(v).replace(/\s+/g," ").trim()]);
  const get=re=>{ const p=AP.find(([k])=>re.test(k)); return p?p[1]:""; };
  const sku=get(/^sku/)||(flat.match(/SKU#?\s*:?\s*([A-Z0-9][A-Z0-9-]{3,20})/i)||[])[1]||""; if(sku){ o.supcode=sku; o.mfrNo=sku; }
  const ean=(get(/^(ean|gtin)/).match(/\d{8,14}/)||[])[0]||(flat.match(/\bEAN\b[^\d\n]{0,10}(\d{8,14})/i)||[])[1]; if(ean) o.ean=ean;
  const pm=flat.match(/(\d{1,5}(?:\.\d{3})*,\d{2})\s*€\s*\n?\s*Exkl/i); o.ek=null; if(pm){ o.ekList=priceOf(pm[1]); const dm=flat.match(/Rabatt von\s*(\d{1,2}(?:,\d{1,2})?)\s*%/i); o.disc=dm?priceOf(dm[1]):0; o.ekNet=r2(o.ekList*(1-o.disc/100)); }
  const ve=parseInt(get(/^inhalt pro ve/)||(flat.match(/Inhalt pro VE\s*:?\s*(\d{1,4})/i)||[])[1]||"",10)||0, vd=flat.match(/(\d{1,2}(?:,\d{1,2})?)\s*%\s*Rabatt pro Einheit/i);
  if(ve>1) o.ve=ve; if(vd&&ve>1) o.staffel=`volle VE (${ve} Stück): zusätzlich ${vd[1]} % (EK mit ${String(o.disc??0).replace(".",",")} % übernommen)`;
  const rl=get(/^(release|erscheint|erscheinungs)/)||(flat.match(/Release\s*:?\s*([^\n]{3,30})/i)||[])[1]||""; const rr=artAsmRelease(rl); if(rr) o.release=rr;
  const lang=artAsmLang(get(/^sprache/)); o.lang=lang; if(o.name&&lang&&!/\s-\s(DE|EN|FR)(\/[A-Z]{2})*$/.test(o.name)) o.name=`${o.name.trim()} - ${lang}`;
  const vl=get(/^verlag|^hersteller/); if(vl) o.maker=vl; o.attrs=artAsmAttrs(get); o.board=o.attrs.some(x=>x.a==="Spieleranzahl")||/brettspiel|kartenspiel|familienspiel|kennerspiel|partyspiel/i.test(get(/^produktvariante|^kategorie/)+" "+(a.desc||"").slice(-300));
  if(a.desc&&a.desc.length>30) o.desc=a.desc; o.gpsr=String(a.gpsr||""); { const G=artGpsrPick(o.gpsr); /* EU-Importeur vor Hersteller (Tommy, 10.12.) */ if(G){ o.gpsrName=G.name.slice(0,80); o.mfrAddr=G; } else { o.gpsrName=artAsmGpsrName(o.gpsr); o.mfrAddr=o.gpsrName?artMfrParse(o.gpsr,o.gpsrName):null; } }
  o.pairs=[...(a.pairs||[]).map(([k,v])=>[String(k),String(v)]),...(o.staffel?[["Staffel",o.staffel]]:[]),...(o.gpsrName?[["GPSR",o.gpsrName]]:[])].slice(0,60);
  // Bild: Galerie-Bild mit „/catalog/product/“ bevorzugen
  const im=(d.imgs||[]).find(x=>x&&/\/catalog\/product\//.test(x.u)&&!/placeholder/i.test(x.u)); if(im) o.img=im.u;
  // Galerie (Erweiterung 1.37, Tommy 07.12.): alle Bilder aus der Magento-Galerie, erstes = Hauptbild
  const G=(Array.isArray(d.gal)?d.gal:[]).filter(u=>/^https:\/\//.test(u)&&!/placeholder/i.test(u)); if(G.length){ o.img=G[0]; o.imgs=G.slice(0,12); } }
// GPSR-Reiter: Name des Herstellers/Inverkehrbringers (erste Zeile nach der Beschriftung, sonst erste Textzeile)
function artAsmGpsrName(t){ const L=String(t||"").split("\n").map(x=>x.trim()).filter(x=>x&&!/^gpsr$/i.test(x)&&!/^(produktsicherheit|sicherheitshinweise?|warnhinweise?)$/i.test(x));
  const cut=v=>String(v||"").replace(/\s*(\d|,|\bstr(\.|aße)|\bstreet\b|\broad\b|e-?mail|tel\.?|www\.).*$/i,"").trim();
  for(let i=0;i<L.length;i++){ const m=L[i].match(/^(?:hersteller|herstellerangaben|inverkehrbringer|verantwortliche person|wirtschaftsakteur|name)\s*:?\s*(.*)$/i); if(m){ const v=cut(m[1]||L[i+1]||""); if(v&&v.length<=80&&!/^(adresse|anschrift|e-?mail)/i.test(v)) return v; } }
  const f=cut(L[0]||""); return f.length<=60&&!/[.!?]$/.test(f)&&!/warn|achtung|nicht für/i.test(f)?f:""; }
// etron nimmt kein WebP/AVIF (Tommy, 28.11.): im Browser in PNG (mit Transparenz) bzw. JPG umwandeln, höchstens 1920 px
// vb-v311 (Tommy, 08.12.): Typ-Angabe des Servers nicht trauen (Cubegolem: „JPEG“, war keins → etron HTTP 400) → Dateianfang prüfen, sonst umwandeln
const artImgKind = b64 => { try{ const h=atob(String(b64).slice(0,16)); const c=i=>h.charCodeAt(i); if(c(0)===0xFF&&c(1)===0xD8&&c(2)===0xFF) return "jpeg"; if(c(0)===0x89&&h.slice(1,4)==="PNG") return "png"; return ""; }catch(e){ return ""; } };
// vb-v316 (Tommy, 10.12.): Amigo liefert .avif, etron kann nur JPG/PNG → Bildart am Dateianfang erkennen (auch WebP/GIF/AVIF) und in PNG umwandeln
const artImgSniff = b64 => { try{ const h=atob(String(b64).slice(0,24)); if(h.slice(0,4)==="RIFF"&&h.slice(8,12)==="WEBP") return "image/webp"; if(h.slice(0,4)==="GIF8") return "image/gif"; if(h.slice(4,8)==="ftyp"&&/^avi[fs]$/.test(h.slice(8,12))) return "image/avif"; return ""; }catch(e){ return ""; } };
async function artImgDecode(blob){ try{ return await createImageBitmap(blob); }catch(e){ /* zweiter Weg: über ein Bild-Element */ }
  const u=URL.createObjectURL(blob); try{ const im=new Image(); im.decoding="async"; im.src=u; await im.decode(); if(!im.naturalWidth) throw new Error("leer"); return im; } finally{ setTimeout(()=>URL.revokeObjectURL(u),1000); } }
async function artImgConvert(b64, type){ type=String(type||""); ART.imgType=type; if(artImgKind(b64)) return b64; const typ=artImgSniff(b64)||(/^image\//.test(type)?type:"image/webp"), nm=typ.replace(/^image\//,"");
  try{ const bin=Uint8Array.from(atob(b64),ch=>ch.charCodeAt(0)); const bmp=await artImgDecode(new Blob([bin],{type:typ})); const W=bmp.width||bmp.naturalWidth, H=bmp.height||bmp.naturalHeight;
    const k=Math.min(1,1920/Math.max(W,H)), cv=document.createElement("canvas"); cv.width=Math.round(W*k); cv.height=Math.round(H*k); const g=cv.getContext("2d"); g.fillStyle="#fff"; g.fillRect(0,0,cv.width,cv.height); g.drawImage(bmp,0,0,cv.width,cv.height);
    const out=cv.toDataURL("image/png").split(",")[1]; if(!artImgKind(out)) throw new Error("leer"); ART.imgType=nm+" → png"; return out; }
  catch(e){ ART.imgErr=`Bild (${nm||"?"}) nicht in JPG/PNG umwandelbar`; dlog("WARN",ART.imgErr); return null; } }
async function artImage(url){ ART.imgErr=""; if(!url) return null; { const dm=String(url).match(/^data:(image\/[a-z]+);base64,([A-Za-z0-9+/=]+)$/); if(dm) return await artImgConvert(dm[2],dm[1]); } /* eigenes Bild (Tommy, 30.11.) */ if(/^gwimg:/.test(url)) return artGwImage(url.slice(6)); let host=""; try{ host=new URL(url).host; }catch(e){}
  try{ let r=await extSend({type:"img",url}); if(!r?.b64&&/heomedia\.com\/img\/[a-z]+\/x_/i.test(url)) r=await extSend({type:"img",url:url.replace(/\/x_/,"/d_")}); if(r?.b64) return await artImgConvert(r.b64, r.type); ART.imgErr=`Bild von ${host} nicht ladbar: ${r?.error||"?"}`; }catch(e){ ART.imgErr=`Bild von ${host} nicht ladbar`; } dlog("WARN",ART.imgErr); return null; }

// Bilder-Abgleich fortsetzbar (Tommy, 29.11.): erledigte Artikel (etron-ID) in localStorage vb.gwimgdone, 30 Tage gültig
function artGwImgDone(v){ if(v===null){ try{ localStorage.removeItem("vb.gwimgdone"); }catch(e){} return {}; } try{ const o=JSON.parse(localStorage.getItem("vb.gwimgdone")||"{}"), now=Date.now(); for(const k of Object.keys(o)) if(now-(o[k].t||0)>30*864e5||(o[k].res==="kein GW-Bild"&&!o[k].v)) delete o[k]; /* vb-v207: Fehltreffer aus dem ersten Lauf (falscher Reiter) verwerfen */ return o; }catch(e){ return {}; } }
function artGwImgMark(r,res){ try{ const o=artGwImgDone(); o[r.pid]={ss:r.ssBare,res,t:Date.now(),v:2}; localStorage.setItem("vb.gwimgdone",JSON.stringify(o)); }catch(e){} }
// Bildvergleich (Tommy, 29.11.: veraltete Bilder ersetzen): Differenz-Hash 9×8 auf weißem Grund, Abstand 0–64 (≤ 10 = gleiches Bild)
async function artImgThumb(b64){ const bin=Uint8Array.from(atob(b64),c=>c.charCodeAt(0)); const typ=bin[0]===0x89?"image/png":bin[0]===0x52?"image/webp":"image/jpeg"; const bmp=await createImageBitmap(new Blob([bin],{type:typ}));
  const N=16, cv=document.createElement("canvas"); cv.width=N; cv.height=N; const g=cv.getContext("2d",{willReadFrequently:true}); g.fillStyle="#fff"; g.fillRect(0,0,N,N); g.imageSmoothingQuality="high";
  const k=Math.min(N/bmp.width,N/bmp.height), w=bmp.width*k, h=bmp.height*k; g.drawImage(bmp,(N-w)/2,(N-h)/2,w,h); return g.getImageData(0,0,N,N).data; }
// Abstand zweier Bilder (16×16, nur Bildpunkte, die in einem der Bilder nicht weiß sind): mittlere Farbabweichung 0–255. Gleich = ≤ 12.
async function artImgDiff(a,b){ try{ const [x,y]=await Promise.all([artImgThumb(a),artImgThumb(b)]); const wh=(d,i)=>d[i]>235&&d[i+1]>235&&d[i+2]>235; let c=0, n=0;
    for(let i=0;i<x.length;i+=4){ if(wh(x,i)&&wh(y,i)) continue; n++; c+=(Math.abs(x[i]-y[i])+Math.abs(x[i+1]-y[i+1])+Math.abs(x[i+2]-y[i+2]))/3; }
    const d=n?Math.round(c/n):0; return {c:d,same:d<=12}; }catch(e){ return null; } }
// GW-Bild aus dem Trade-Portal (Ressourcen → Bilder und Logos, Suche nach SS Code, neuestes JPG; Tommy, 29.11.)
async function artGwImage(ss){ { const ext=String(S.extOk||""); if(ext&&ext!=="true"&&!/^1\.(2[1-9]|[3-9]\d)/.test(ext)){ ART.imgErr="GW-Bild: Chrome-Erweiterung 1.21 nötig (Link oben)"; return null; } } try{ const r=await extSend({type:"gwimg",ss:String(ss).replace(/\s+(DE|EN)$/,""),...(location.hostname==="localhost"?{base:"http://127.0.0.1:8792/gw/"}:{})});
    if(r?.b64) return await artImgConvert(r.b64,r.type);
    ART.imgErr=r?.error&&r?.dbg?`GW-Bild ${ss}: ${r.error} (${String(r.dbg.url||r.dbg.dbg?.url||"").slice(0,80)})`:r?.login?"GW-Bild: bitte bei trade.games-workshop.com anmelden":r?.none?`GW-Bild: zu ${ss} nichts gefunden${r.dbg?` (Reiter Bilder: ${r.dbg.tab?"ja":"nein"}, Suchfeld: „${r.dbg.val||""}“, Karten: ${r.dbg.nDl}, Seite: ${String(r.dbg.text||"").slice(0,120)})`:""}`:/Adresse nicht erlaubt|unbekannt/i.test(r?.error||"")?"GW-Bild: Chrome-Erweiterung 1.21 nötig":`GW-Bild ${ss}: ${r?.error||"?"}`; }
  catch(e){ ART.imgErr=`GW-Bild ${ss}: ${e.message||e}`; } dlog("WARN",ART.imgErr); return null; }

function renderArtikel(pid){ pid=pid||null;
  if(!can(ART.tab==="gw"?"gw":"art")){ app.innerHTML=`<div class="panel"><h1>${ART.tab==="gw"?"Games Workshop":"Artikel anlegen"}</h1><p class="muted">${staffRec()?.kuerzel==="TU"&&!staffRec()?.pin?"Bitte zuerst unter Einstellungen → Mitarbeiter für TU eine PIN festlegen.":staffRec()?`Dafür hat ${esc(staffName())} noch kein Recht „${ART.tab==="gw"?"Games Workshop":"Artikel anlegen"}“. Tommy kann es unter Einstellungen → Mitarbeiter freischalten.`:"Bitte zuerst oben rechts anmelden."}</p></div>`; return; }
  if(!etronOn()){ app.innerHTML=`<div class="panel"><h1>Artikel anlegen</h1><p class="bad">Die Chrome-Erweiterung für etron wurde nicht gefunden.</p><p class="muted">Einstellungen → etron-Schnittstelle zeigt, was fehlt.</p></div>`; extCheck().then(v=>v&&render()); return; }
  if(pid!==ART.pid){ ART.pid=pid; ART.f={}; ART.dup=null; ART.force=false; ART.res=""; ART.scrSt=""; const p=S.products[pid];
    if(p) Object.assign(ART.f,{name:p.name,code:p.articleNo||"",vk:p.price!=null?String(p.price).replace(".",","):"",release:p.release||"",game:gameOf(p)}); }
  const f=ART.f, d=artDef(); for(const k of ART_COMMON) if(f[k]==null&&d[k]!=null) f[k]=d[k]; if(f.type==null) f.type="product"; if(!f.categ) f.categ="auto"; f.app=false; /* etron-Artikel und Vorbestellungs-Produkte sind getrennt (Tommy, 28.11.) */ if(f.game==null) f.game=S.game==="Alle"?"One Piece":S.game; if(f.imgOn==null) f.imgOn=true;
  if((!ART.lists||(ART.lists.err&&(ART.listN||0)<3&&Date.now()-(ART.listT||0)>8000))&&!ART.loading){ ART.listT=Date.now(); ART.listN=(ART.listN||0)+1; artLoadLists(); }
  const Ls=ART.lists||{}, sup=Ls.sup?[...Ls.sup,...ART.supX.filter(x=>!Ls.sup.some(y=>y.id===x.id))]:null;
  const v=k=>esc(f[k]??""), p=pid&&S.products[pid];
  const ext=String(S.extOk||""), extOld=ext&&ext!=="true"&&!/^1\.(5[4-9]|[6-9]\d)/.test(ext);
  app.innerHTML=`<div><a class="back" href="#${p?"produkt-"+pid:"produkte"}">← ${p?esc(p.name):"Produkte"}</a><h1>${ART.tab==="gw"?"Games Workshop":"etron-Artikel anlegen"}</h1>
    ${ART.tab==="gw"?`<p class="sub">GW-Order-Pad-Excel laden: Preise abgleichen, fehlende Artikel anlegen, Bilder holen und die wöchentliche Bestellung (Spalte „Order“) ausfüllen.</p>`:""}<p class="sub notgw">${p?`Für das Produkt „${esc(p.name)}“. Nach dem Anlegen wird es automatisch mit dem neuen etron-Artikel verknüpft.`:"Neue Artikel in etron anlegen: einzeln, über einen heo-Link oder für viele Artikel auf einmal aus einer Liste oder Bestellung."} Vor dem Anlegen prüft die App, ob es den Artikel in etron schon gibt.</p></div>
  ${extOld?`<div class="note bad">Für das Auslesen von heo-, Cubegolem-, Blackfire-, Asmodee-, Burst- und Pegasus-Seiten (mit Bild) braucht die Chrome-Erweiterung Version 1.54 (jetzt: ${esc(ext)}; neu in 1.54: Prüffeld zeigt den Haken „Hersteller neu in etron anlegen“, alle etron-Firmen für die Verantwortliche Person und die Galerie-Vorschau; 1.53: Knopf „In etron anlegen“ auf Pegasus-Produktseiten (b2b.pegasus.de) mit Preisen, Rabatt, Galerie und Hersteller; davor: Marktpreise für Asmodee-Spiele von Siren Games und Fantasywelt, nur lesend; Hersteller mit Adresse wird als Verantwortliche Person übernommen bzw. als Firma angelegt; Galerie-Auswahl im Prüffeld wird übernommen). <a href="download/erweiterung-1.54.zip">ZIP herunterladen</a>, den Inhalt in den Dropbox-Ordner <span class="mono">erweiterung</span> kopieren (alte Dateien ersetzen), dann in <span class="mono">chrome://extensions</span> bei der Erweiterung auf ↻ klicken und die App neu laden.</div>`:""}
  ${Ls.err?`<div class="note bad">Nicht alle Auswahllisten aus etron ladbar: ${esc(Ls.err)}</div>`:""}
  ${(()=>{ const nm=(L,id)=>(L||[]).find(x=>String(x.id)===String(id))?.name||""; const sn=nm((ART.lists?.sup||[]).concat(ART.supX||[]),f.supplier), cn=f.categ==="auto"?"Kategorie automatisch":nm(Ls.cat,f.categ)||"Kategorie Standard", tn=nm(Ls.tax,f.tax), ty={product:"Lagerartikel",consu:"Verbrauchsartikel",service:"Dienstleistung"}[f.type||"product"];
    const open=store("vb.artsetopen")!=="0"||!f.supplier||!f.tax; const sum=[sn||"kein Lieferant",cn,tn.replace(/^UST_\d+\s*/,"")||"Steuer Standard",ty,f.publish?"veröffentlichen":""].filter(Boolean).map(esc).join(" · ");
    return `<details class="panel artset" id="art-set" ${open?"open":""}><summary><h2 style="display:inline">Gemeinsame Einstellungen</h2> <span class="muted artsum">${sum}</span> <span class="muted artsum-chg">ändern ▸</span></summary>
    <p class="muted">Gelten für den einzelnen Artikel und für alle Zeilen einer Liste. Die Auswahl merkt sich die App auf diesem PC.</p>
    <h4 class="artgh">Einkauf</h4>
    <div class="artgrid">
      <label>Lieferant${artSel("supplier",sup,"– kein Lieferant –")}<span class="selrow"><input id="art-sq" placeholder="anderen Lieferanten suchen"><button type="button" class="sm" id="art-sqb">Suchen</button></span><span id="art-sqr" class="muted"></span></label>
      <label>Verantwortliche Person (GPSR)<select data-af="resp"><option value="">wie Lieferant</option>${f.resp?`<option value="${esc(f.resp)}" selected>${esc(f.respName||"Firma "+f.resp)}</option>`:""}</select><span class="selrow"><input id="art-rq" placeholder="Hersteller suchen (je Marke gemerkt)"><button type="button" class="sm" id="art-rqb">Suchen</button></span><span id="art-rqr" class="muted"></span></label>
    </div>
    <h4 class="artgh">Artikel</h4>
    <div class="artgrid">
      <label>Kategorie${f.categ==="auto"&&f.name?` <span class="muted">→ ${esc((ART.lists?.cat||[]).find(x=>String(x.id)===artAutoCateg(f.name))?.name||"keine passende gefunden")}</span>`:""}${artSel("categ",Ls.cat?[{id:"auto",name:"automatisch nach Marke (z. B. Zubehör / Ultimate Guard)"},...Ls.cat]:null,"– Standard von etron –")}</label>
      <label>Steuer (Verkauf)${artSel("tax",Ls.tax,"– Standard von etron –")}</label>
      <label>Kassenkategorie${artSel("pos",Ls.pos,"– keine –")}</label>
      <label>Artikeltyp<select data-af="type">${[["product","Lagerartikel"],["consu","Verbrauchsartikel"],["service","Dienstleistung"]].map(([k,n])=>`<option value="${k}" ${f.type===k?"selected":""}>${n}</option>`).join("")}</select></label>
    </div>
    <h4 class="artgh">Optionen</h4>
    <div class="artopts">
      <label><input type="checkbox" data-af="publish" ${f.publish?"checked":""}> Im Webshop veröffentlichen <span class="hint" title="Setzt „Ist veröffentlicht“, auch beim Ergänzen vorhandener Artikel.">?</span>${artMap().publ?"":' <span class="bad">(Feld in etron noch nicht erkannt)</span>'}</label>
      ${can("fix")?`<label><input type="checkbox" data-af="imgRepl" ${f.imgRepl?"checked":""}> Vorhandene Bilder beim Ergänzen ersetzen <span class="hint" title="Z. B. eine Miniansicht durch das große Bild des Lieferanten ersetzen.">?</span></label>`:""}
    </div>
    ${artMapHtml()}</details>`; })()}
  <div class="panel notgw"><h2>Ein Artikel</h2>
    <div class="row" style="gap:6px"><input id="art-url" data-af="url" value="${v("url")}" placeholder="Link (heo, Cubegolem, Blackfire), heo-Nr., EAN oder Blackfire-/Herstellernummer" style="flex:1"><button type="button" class="sm" id="art-scr">Daten holen</button></div>
    <p class="muted" id="art-scrst">${ART.scrSt}</p>
    <label class="row" style="gap:8px"><input type="checkbox" id="art-auto" ${artAutoOn()?"checked":""}> <span><b>Direkt anlegen</b> über den Knopf auf der Lieferantenseite (Test). Die App muss dafür offen sein, auch im Hintergrund. Fehlt etwas Wichtiges, öffnet sich wie bisher die App.</span></label>
    <form class="form" id="art-f" autocomplete="off">
      <label class="wide">Name in etron<input data-af="name" value="${v("name")}" required></label>
      <label>Kategorie${f.categ==="auto"&&f.name?` <span class="muted">→ ${esc((ART.lists?.cat||[]).find(x=>String(x.id)===artAutoCateg(f.name))?.name||"keine passende gefunden")}</span>`:""}${artSel("categ",Ls.cat?[{id:"auto",name:"automatisch nach Marke"},...Ls.cat]:null,"– Standard von etron –")}${f.categ==="auto"&&f.name&&!artAutoCateg(f.name)?'<span class="bad">bitte wählen</span>':""}</label>
      <div class="row" style="gap:14px;flex-wrap:wrap;grid-column:1/-1"><label class="row" style="gap:6px"><input type="checkbox" data-af="publish" ${ART.f.publish?"checked":""}> Im Webshop veröffentlichen</label>${betaOk()?`<label class="row" style="gap:6px"><input type="checkbox" data-af="oos" ${ART.f.oos?"checked":""}> Nicht vorrätig: Verkauf fortsetzen</label>`:""}</div>
      ${artMap().pub?`<label>Onlineshop-Kategorie${artSel("pub",Ls.pub,"– bitte wählen –")}${ART.pubAuto&&ART.f.pub===ART.pubAuto?'<span class="muted">Vorschlag aus dem Namen</span>':""}${ART.f.pub?"":'<span class="bad">noch keine gewählt</span>'}</label><label>2. Onlineshop-Kategorie <span class="muted">(optional)</span>${artSel("pub2",Ls.pub,"– keine –")}</label>`:""}
      <label>EAN / Barcode<input data-af="ean" value="${v("ean")}" inputmode="numeric"></label>
      <label>Lieferanten-Art.-Nr.<input data-af="supcode" value="${v("supcode")}"></label>
      <label>Verkaufspreis (brutto) <span id="art-marge" class="muted">${artMargeTxt(f)}</span><input data-af="vk" value="${v("vk")}" placeholder="z. B. 14,99"></label>
      <div class="wide" id="art-mktbox">${mktFormHtml()}</div>
      <label>Einkaufspreis (Liste)<input data-af="ekList" value="${v("ekList")}" placeholder="z. B. 10,66"></label>
      <label>Rabatt %<input data-af="disc" value="${v("disc")}" placeholder="z. B. 10"></label>
      <label>Einkaufspreis netto<input data-af="ek" value="${v("ek")}" placeholder="wird berechnet"></label>
      <label class="wide">Beschreibung<textarea data-af="desc" rows="2">${v("desc")}</textarea></label>
      ${f.img?`<label class="row wide" style="gap:8px"><input type="checkbox" data-af="imgOn" ${f.imgOn?"checked":""}><img src="${esc(f.img)}" alt="" style="height:64px;border-radius:6px"> ${/^data:/.test(f.img)?"eigenes Bild übernehmen":"Bild übernehmen"}</label>`:""}
      <div class="wide muted" id="art-ownimg" tabindex="0" style="border:1px dashed var(--line,#888);border-radius:6px;padding:6px 8px">Eigenes Bild: hier klicken und Strg+V, Bild hineinziehen oder <input type="file" id="art-ownimg-f" accept="image/*"></div>
    </form>
    ${artDispHtml()}
    <div id="art-dup">${artDupHtml()}</div>
    <div class="row"><button class="pri" id="art-go" ${ART.busy?"disabled":""}>${ART.force?"Trotzdem in etron anlegen":"In etron anlegen"}</button><button type="button" id="art-clr">Formular leeren</button></div>
    <div id="art-res">${ART.res}</div>
    <p><button type="button" class="sm" id="art-diag">Diagnose kopieren</button> <span class="muted">Kopiert Version, Erweiterung, erkannte Felder und Bildadressen (nur Artikeldaten), zum Einfügen in den Chat.</span></p></div>
  ${p||!can("fix")?"":`<div class="notgw">${artCleanHtml()}</div>`}
  ${p?"":`<div class="panel"><h2 class="notgw">Viele Artikel: Liste oder Bestellung</h2><h2 class="gwonly">1. Liste importieren</h2>
    <p class="muted gwonly">Die GW-Order-Pad-Excel wählen (oder die Liste mit den Einzel-EANs der Farben). Einzelne Zeilen aus der GW-Preisliste kannst du auch unten einfügen.</p>
    <p class="muted notgw">Excel/CSV-Datei, eine heo-Rechnung oder eine Blackfire-Auftragsbestätigung/-Rechnung als PDF, den Cubegolem.de-CSV-Export oder die Burst-Artikelliste (<a href="https://www.burstspiele.de/burst/files/Artikelliste.csv" target="_blank" rel="noopener">Artikelliste.csv</a>, bei Burst angemeldet herunterladen) wählen, oder eine Bestellung (z. B. aus der heo-Bestellbestätigung) unten hineinkopieren. Nichts wird angelegt, bevor du die Prüfliste kontrolliert und auf „Ausgewählte anlegen“ geklickt hast.</p>
    <div class="row"><input type="file" id="art-file" accept=".xlsx,.xls,.csv,.txt,.pdf"></div>
    <textarea id="art-paste" rows="5" style="width:100%;margin-top:8px" placeholder="${ART.tab==="gw"?"Zeilen aus der GW-Preisliste hier einfügen (Strg+V)":"Bestellung hier einfügen (Strg+V)"}"></textarea>
    <div class="row"><button type="button" id="art-pok">Eingefügten Text einlesen</button></div>
    <div class="row notgw" style="gap:6px;margin-top:8px"><input id="art-wpnset" placeholder="Ganzes Set: WPN-Link, z. B. https://wpn.wizards.com/en/products/nauctis-the-sunken-realm" style="flex:1"><button type="button" id="art-wpnsb">Set von WPN lesen</button></div>
    <p class="muted notgw" id="art-wpnst">${ART.wpnSt||""}</p>
    <div id="art-gw" class="gwonly">${artGwHtml()}</div>${ART.G&&ART.tab!=="gw"?`<p class="note">Die GW-Liste (${ART.G.rows.length} Artikel) ist geladen: <a href="#gw">zum Reiter Games Workshop</a></p>`:""}
    <div id="art-ap" class="notgw">${ART.AP&&!can("preis")?`<p class="note">Asmodee-Preisliste erkannt. Den Preisabgleich darf nur, wer das Recht „Preise ändern“ hat.</p>`:artApHtml()}</div>
    <div id="art-bs" class="notgw">${artBsHtml()}</div>
    <div id="art-list">${artListHtml()}</div>
    <p class="notgw"><button type="button" class="sm" id="art-diag2">Diagnose kopieren</button></p>
    ${sup&&can("fix")?`<details class="notgw" id="art-fixd" ${ART.fix?"open":""}><summary><b>Lieferant korrigieren</b> <span class="muted">(Artikel mit falschem Lieferanten angelegt)</span></summary>
      <p class="muted">Stellt die Einkaufszeilen des falschen Lieferanten, die ab dem Datum angelegt wurden, auf den richtigen Lieferanten um. Lief.-Nr. und Preis bleiben, nichts wird gelöscht.</p>
      <div class="row" style="gap:6px;flex-wrap:wrap"><label>Falsch: <select id="fix-from"><option value="">– wählen –</option>${sup.map(x=>`<option value="${x.id}" ${String(ART.fix?.from||"")===String(x.id)?"selected":""}>${esc(x.name)}</option>`).join("")}</select></label>
      <label>Richtig: <select id="fix-to"><option value="">– wählen –</option>${sup.map(x=>`<option value="${x.id}" ${String(ART.fix?.to||ART.f.supplier||"")===String(x.id)?"selected":""}>${esc(x.name)}</option>`).join("")}</select></label>
      <label>angelegt ab: <input type="date" id="fix-since" value="${esc(ART.fix?.since||new Date().toISOString().slice(0,10))}"></label><button type="button" id="fix-find">Artikel suchen</button></div>
      ${ART.fix?.err?`<p class="bad">${esc(ART.fix.err)}</p>`:""}${ART.fix?.msg?`<p class="ok">${esc(ART.fix.msg)}</p>`:""}
      ${ART.fix?.items?(ART.fix.items.length?`<div class="tablebox"><table><thead><tr><th></th><th>Artikel</th><th>Lief.-Nr.</th><th>EK</th></tr></thead><tbody>${ART.fix.items.map((x,i)=>`<tr><td><input type="checkbox" data-fixi="${i}" ${x.skip?"disabled":x.off?"":"checked"}></td><td>${esc(x.name)}${x.skip?' <span class="muted">(hat den richtigen Lieferanten schon)</span>':""}</td><td class="mono">${esc(x.code)}</td><td>${x.price!=null?esc(String(x.price).replace(".",",")):""}</td></tr>`).join("")}</tbody></table></div>
      <p><button type="button" class="pri" id="fix-go">${ART.fix.items.filter(x=>!x.skip&&!x.off).length} Artikel umstellen</button></p>`:`<p class="muted">Keine Einkaufszeilen dieses Lieferanten ab ${esc(ART.fix.since)} gefunden.</p>`):""}
    </details>`:""}
    <details id="art-taxfixd" style="display:none" ${ART.taxfix?"open":""}><!-- ausgeblendet: alle Artikel korrigiert (Tommy, 30.11.) --><summary><b>Steuer korrigieren</b> <span class="muted">(Artikel mit „exkludiert in Preis“, angelegt bis vb-v246)</span></summary>
      <p class="muted">Bis vb-v246 hat die App „UST_022 … (Sonstige Leistungen) (exkludiert in Preis)“ als Kundensteuer gesetzt, dadurch schlägt etron 20 % auf den Brutto-VK drauf. Hier werden Artikel ab dem Datum mit einer „exkludiert“-Steuer gezeigt, mit dem Vorschlag, sie gegen die gleiche Steuer „im Preis inbegriffen“ zu tauschen. Der Verkaufspreis bleibt, wie er ist. Bitte nur Artikel anhaken, die mit der App angelegt wurden (Spalte „angelegt von“). Geändert wird erst mit dem Knopf.</p>
      <div class="row" style="gap:6px"><label>angelegt ab: <input type="date" id="taxfix-since" value="${esc(ART.taxfix?.since||"2026-11-28")}"></label><button type="button" id="taxfix-find">Artikel suchen</button></div>
      ${ART.taxfix?.err?`<p class="bad">${esc(ART.taxfix.err)}</p>`:""}${ART.taxfix?.msg?`<p>${ART.taxfix.msg}</p>`:""}
      ${ART.taxfix?.rows?(R=>R.length?`<p><label><input type="checkbox" id="taxfix-all" ${R.every(r=>r.on||r.done)?"checked":""}> alle</label> · ${R.filter(r=>r.on).length} von ${R.length} ausgewählt <button type="button" class="pri" id="taxfix-go" ${R.some(r=>r.on&&!r.done)?"":"disabled"}>${ART.taxfix.ask?`Ja, ${R.filter(r=>r.on&&!r.done).length} Artikel jetzt umstellen`:"Ausgewählte korrigieren"}</button></p>
        <div class="tablebox"><table><thead><tr><th></th><th>Artikel</th><th>angelegt</th><th>angelegt von</th><th class="n">VK</th><th>Steuer jetzt</th><th>Steuer neu</th><th>Status</th></tr></thead><tbody>
        ${R.map((r,i)=>`<tr${r.active?"":' class="dim"'}><td><input type="checkbox" data-taxfix="${i}" ${r.on?"checked":""} ${r.done?"disabled":""}></td><td>${esc(r.name)}${r.code?` <span class="muted">${esc(r.code)}</span>`:""}${r.active?"":' <span class="muted">archiviert</span>'}</td><td>${esc(r.at)}</td><td>${esc(r.by)}</td><td class="n">${fmtPrice(r.vk)}</td><td class="muted">${esc(r.oldN)}</td><td><b>${esc(r.newN)}</b></td><td>${r.st||""}</td></tr>`).join("")}</tbody></table></div>`:`<p class="ok">Keine Artikel mit „exkludiert“-Steuer ab diesem Datum.</p>`)(ART.taxfix.rows):""}
    </details>
    ${can("fix")?`<details class="notgw" id="art-setfixd" ${ART.sfix?"open":""}><summary><b>Displays als Set nachtragen</b> <span class="muted">(Display ohne Stückliste angelegt)</span></summary>
      <p class="muted">Sucht Displays, die ab dem Datum angelegt wurden, und richtet sie wie die Vorlage (${esc(artSetRef()?.name||"Kamigawa-Display 2113000084647")}) als Set aus N Boostern ein, inkl. Produktart. Der Booster muss in etron schon existieren.</p>
      <div class="row" style="gap:6px"><label>angelegt ab: <input type="date" id="sfix-since" value="${esc(ART.sfix?.since||new Date().toISOString().slice(0,10))}"></label><button type="button" id="sfix-find">Displays suchen</button></div>
      ${ART.sfix?.err?`<p class="bad">${esc(ART.sfix.err)}</p>`:""}${ART.sfix?.msg?`<p>${ART.sfix.msg}</p>`:""}
      ${ART.sfix?.items?(ART.sfix.items.length?`<div class="tablebox"><table><thead><tr><th></th><th>Display</th><th>Booster</th><th>Anzahl</th></tr></thead><tbody>${ART.sfix.items.map((x,i)=>{ const dis=x.hasBom||!x.booster; return `<tr><td><input type="checkbox" data-sfixi="${i}" ${dis?"disabled":x.off?"":"checked"}></td><td>${esc(x.name)}${x.hasBom?' <span class="muted">(ist schon ein Set)</span>':""}</td><td>${x.booster?esc(x.booster.name):'<span class="bad">kein passender Booster gefunden</span>'}</td><td><input data-sfixn="${i}" value="${esc(String(x.n))}" style="width:4em" ${dis?"disabled":""}></td></tr>`; }).join("")}</tbody></table></div>
      <p><button type="button" class="pri" id="sfix-go">${ART.sfix.items.filter(x=>!x.hasBom&&x.booster&&!x.off).length} Displays als Set einrichten</button></p>`:`<p class="muted">Keine Displays ab ${esc(ART.sfix.since)} gefunden.</p>`):""}
    </details>`:""}</div>`}`;
  app.classList.toggle("gwtab",ART.tab==="gw"); bindArtikel(); }

// Marge (Tommy, 29.11.): VK brutto ÷ 1,2 (20 % USt) minus EK netto
function artMargeTxt(f){ const v=artVals(f); if(v.vk==null||v.ek==null) return ""; const net=v.vk/1.2, m=net-v.ek; return `<span class="${m<0?"bad":"ok"}">Marge ${String(r2(m)).replace(".",",")} € (${Math.round(m/net*100)} %)</span>`; }
// Display als Set aus N Boostern (Tommy, 28.11.): Booster mit anlegen, EK/VK aus dem Display ÷ N, Booster-EAN von WPN
const artSetRef = () => { try{ return JSON.parse(store("vb.artset")||"null"); }catch(e){ return null; } };
// Sortierte Displays mit verschiedenen Decks (Tommy, 30.11.: Riftbound Legacy Champion Deck Assorted Display (4 Decks)): je Variante ein Artikel
const artVarList = f => String(f.vars||"").split(/\n/).map(x=>x.trim()).filter(Boolean).slice(0,24);
const artIsAssorted = n => /\b(assorted|sortiert|mixed|gemischt)\b/i.test(String(n||""));
// Display aus N verschiedenen Boxen/Decks (Tommy, 30.11.: „Scene Box Display (4 Boxes)“) → Varianten statt Booster-Set
// Prerelease Packs kommen in 15er-Paketen („Prerelease Pack Display (15 Packs)“, Tommy 30.11.) → nur das einzelne Pack, kein Booster-Set
const artPackN = n => { const t=String(n||""), m=t.match(/\((\d{1,3})\s*(boxes|box|decks?|tins?|bundles?|kits?|sets?|kisten|packs?)\)/i); return m&&(!/^packs?$/i.test(m[2])||/prerelease/i.test(t)||artStarterDeck(t))?+m[1]:0; };
const artStarterDeck = t => /\b(start(?:er)?|beginner'?s?|advanced)[\s-]*decks?\b/i.test(String(t||""))&&!/\bbooster\b/i.test(String(t||"")); /* vb-v332 (Tommy 11.12., Naruto): Starter-/Beginners-Deck-Display (6 Packs) = 6 gleiche Decks → nur Einzeldeck, EK ÷ N, Mindestmenge N, kein Display/Set */
const artDeckNoN = t => artStarterDeck(t)&&/\bdisplay\b/i.test(String(t||""))&&!artPackN(t); /* vb-v335 (Tommy 11.12., Naruto ST-01): „Beginners Deck Display“ ohne „(6 Packs)“ wurde still als ein Artikel zum Display-Preis angelegt → Anzahl muss im Namen stehen */
const ART_DECKNON_MSG = "Anzahl Decks fehlt: in der Artikelliste hinter „Display“ z. B. „(6 Packs)“ im Namen ergänzen (dann wird ein Einzeldeck angelegt) oder „Display“ entfernen, wenn es ein einzelnes Deck ist";
// Decks aus einem Display (Commander, Scene Box) immer je Deck ein eigener Artikel, Namen Pflicht (Tommy, 07.12.)
const artNeedVars = r => artPackN(r.name)>1&&/commander|scene\s*box/i.test(String(r.name||""));
const artVarsBad = r => { if(!artNeedVars(r)) return ""; const n=artPackN(r.name), c=artVarList(r).length; if(c!==n) return `bitte ${n} Deck-Namen im Feld „Varianten“ eintragen (jetzt ${c})`; if(r.varsWpn&&!r.varsOk) return "Deck-Namen von WPN bitte prüfen und „Namen geprüft“ anhaken"; return ""; };
const artVarBase = n => String(n||"").replace(/\s*\b(assorted|sortiert|mixed|gemischt)\b/ig,"").replace(/\s*\bDisplay\s*\(\d{1,3}\s*[^)]{2,12}\)/i,"").replace(/\s*\(\d{1,3}\s*(boxes|box|decks?|tins?|bundles?|kits?|sets?|packs?)\)/i,"").replace(artPackN(n)>1?/\s*\bDisplay\b/i:/$^/,"").replace(/\s{2,}/g," ").trim(); /* vb-v335: „Starter Deck Display - EN (6 Packs)“ → ohne „Display“ (sonst blockt artDeckNoN) */
function artVarName(base,v){ const b=String(base||"").replace(/\s*\b(assorted|sortiert|mixed|gemischt)\b/ig,"").replace(/\s{2,}/g," ").trim(), m=b.match(/^(.*?)(\s+-\s+(?:EN|DE|FR|IT|ES|JP)\s*)$/i); return m?`${m[1]} – ${v}${m[2]}`:`${b} – ${v}`; }
function artDispHtml(){ const f=ART.f; if(!f.dispN&&!f.dispAsk) return ""; const v=k=>esc(f[k]??""), n=parseInt(f.dispN,10)||0, vals=artVals(f), R=artSetRef(), W=ART.wpn;
  const bek=vals.ek!=null&&n?r2(vals.ek/n):null, U=artDispUnit(f.name), Us=U==="Booster"?"Boostern":U+"s";
  if(U!=="Booster") return `<div class="note" style="margin:10px 0"><b>Verpackungseinheit erkannt</b> <label class="row" style="gap:8px;display:inline-flex"><input type="checkbox" data-af="bOn" ${f.bOn?"checked":""}> Nur das einzelne ${U} anlegen, Einkauf in Einheiten zu</label> <input data-af="dispN" value="${v("dispN")}" inputmode="numeric" style="width:4em"> ${Us}
    ${f.bOn?`<div class="form" style="margin-top:8px">
      <label class="wide">Name ${U}<input data-af="bName" value="${v("bName")}"></label>
      <label>EAN ${U}<input data-af="bEan" value="${v("bEan")}" inputmode="numeric" placeholder="leer: etron vergibt selbst"></label>
      <label>Verkaufspreis ${U}<input data-af="bVk" value="${v("bVk")}" placeholder="${vals.vk!=null&&n?esc(String(vkRound(r2(vals.vk/n))).replace(".",",")):"bitte eintragen"}"></label>
      <label>Einkaufspreis ${U}<input value="${bek!=null?esc(String(bek).replace(".",",")):""}" disabled placeholder="EK ÷ ${n}"></label>
      ${bek!=null&&priceOf(f.bVk)!=null?`<p class="muted">Marge je ${U}: ${(()=>{ const net=priceOf(f.bVk)/1.2, m=net-bek; return `<span class="${m<0?"bad":"ok"}">${String(r2(m)).replace(".",",")} € (${Math.round(m/net*100)} %)</span>`; })()}</p>`:""}</div>
      <label class="wide">Varianten <span class="muted">(optional, eine pro Zeile, z. B. die ${n||""} Deck-Namen eines sortierten Displays)</span><textarea data-af="vars" rows="${Math.min(8,Math.max(2,n||2))}" placeholder="leer: ein Artikel für alle">${v("vars")}</textarea></label>
      ${artVarList(f).length?`<p class="muted">Es werden ${artVarList(f).length} Artikel angelegt: ${artVarList(f).map(x=>"„"+esc(artVarName(f.bName,x))+"“").join(", ")}. Jeder mit derselben Lieferanten-Nr., ohne EAN (etron vergibt sie), Mindestmenge im Einkauf ${n}.</p>`:""}
      <p class="muted">Angelegt wird nur „${esc(f.bName||"")}“: Listenpreis und EK ÷ ${n}, Rabatt bleibt, Lieferanten-Nr. und Herstellercode wie beim Display, Mindestmenge im Einkauf ${n}. Die EAN des Displays wird nicht übernommen.</p>`:""}</div>`;
  return `<div class="note" style="margin:10px 0"><b>Display erkannt</b> <label class="row" style="gap:8px;display:inline-flex"><input type="checkbox" data-af="bOn" ${f.bOn?"checked":""}> ${U} als eigenen Artikel mit anlegen und das Display als Set aus</label> <input data-af="dispN" value="${v("dispN")}" inputmode="numeric" style="width:4em"> ${Us}
    ${f.bOn?`<div class="form" style="margin-top:8px">
      <label class="wide">Name ${U}<input data-af="bName" value="${v("bName")}"></label>
      <label>EAN ${U}<input data-af="bEan" value="${v("bEan")}" inputmode="numeric" placeholder="von WPN, falls vorhanden"></label>
      <label>Verkaufspreis ${U}<input data-af="bVk" value="${v("bVk")}" placeholder="${vals.vk!=null&&n?esc(String(vkRound(r2(vals.vk/n))).replace(".",",")):"Display-VK ÷ "+n}"></label>
      <label>Einkaufspreis ${U}<input value="${bek!=null?esc(String(bek).replace(".",",")):""}" disabled placeholder="Display-EK ÷ ${n}"></label>
      <label class="wide">WPN-Seite für die Booster-EAN<span class="row" style="gap:6px;flex-wrap:nowrap"><input data-af="wpn" value="${v("wpn")}" placeholder="https://wpn.wizards.com/en/products/…" style="flex:1"><button type="button" class="sm" id="art-wpn">EAN suchen</button></span></label>
      </div>${W?`<div class="muted" id="art-wpnr">${W.err?`<span class="bad">${esc(W.err)}</span>`:W.list.length?`Gefundene Nummern (bitte die richtige anklicken): ${W.list.map(x=>`<button type="button" class="sm${x.ean===W.best?" pri":""}" data-wean="${x.ean}" title="${esc(x.ctx)}">${x.ean}</button> <span>${esc(x.ctx.slice(-60))}</span>`).join("<br>")}`:"Auf der WPN-Seite wurde keine EAN gefunden."}</div>`:""}
      <p class="muted">Set-Aufbau wie bei: ${R?.type?`${esc(R.name)} (Stückliste Typ „${["phantom","bundle"].includes(R.type)?"Set":esc(R.type)}“)`:`<span class="bad">noch nicht gelesen</span>`} <input id="art-setq" value="${esc(R?.q||"2113000084647")}" style="width:12em" placeholder="Art.-Nr. eines Displays"> <button type="button" class="sm" id="art-setr">Aufbau aus etron lesen</button></p>
      ${ART.setRef?`<div class="muted">${ART.setRef}</div>`:""}`:""}</div>`; }
// vb-v306 (Tommy, 08.12.): mit Produktvorlage öffnen (dort Galerie + Einkaufszeilen), sonst Variante
const artLink = (id,tmpl) => { const t=Array.isArray(tmpl)?tmpl[0]:tmpl; return ART.ebase&&id?` <a href="${esc(ART.ebase)}/web#id=${t>0?+t:+id}&model=product.${t>0?"template":"product"}&view_type=form" target="_blank" rel="noopener">in etron öffnen</a>`:""; };
const artHard = d => (d||[]).filter(x=>!x.hint), artHint = d => (d||[]).filter(x=>x.hint);
// Nur Name ähnlich (Tommy, 28.11.: „Sidewinder … Gondor“ ≠ „Art Sleeves … Gondor“): bloß Hinweis, sperrt nichts
const artHintHtml = d => { const A=artHint(d).filter(x=>x.arch), H=artHint(d).filter(x=>!x.arch); return (H.length?`<span class="muted">ähnlicher Name, bitte selbst prüfen: ${H.map(x=>`${esc(x.name)} (ID ${x.id})`).join("; ")}</span>`:"")+(A.length?`${H.length?"<br>":""}<span class="muted">archiviert, zählt nicht (wird neu angelegt): ${A.map(x=>`${esc(x.name)} (ID ${x.id}, ${esc(x.why.replace(/, aber archiviert$/,""))})`).join("; ")}</span>`:""); };
// Aufräumen (Tommy, 28.11.): Produkte, die die Artikelanlage in der Vorbestellungs-App mit angelegt hat (etron verknüpft, ohne eine einzige Bestellung, heute angelegt)
function artCleanList(){ const since=Date.now()-3*864e5; const used=new Set(Object.values(S.orders).map(o=>o.productId));
  return Object.values(S.products).filter(p=>p.etronArtId&&!p.cleanKeep&&!used.has(p.id)&&(p.updatedAt||0)>=since&&!/^p\d/.test(p.id)).sort((a,b)=>a.name.localeCompare(b.name,"de")); }
function artCleanHtml(){ const L=artCleanList(); if(!L.length) return "";
  return `<div class="panel"><h2>Aufräumen: mitangelegte Produkte in der Vorbestellungs-App</h2><p class="muted">Diese ${L.length} Produkte sind in den letzten Tagen in der Vorbestellungs-App entstanden, sind mit etron verknüpft und haben keine einzige Vorbestellung. Vermutlich hat die Artikelanlage sie mit angelegt (das passiert nicht mehr). Bitte nur die anhaken, die weg sollen; neue Vorbestellungs-Produkte ohne Bestellungen können auch dabei sein. Entfernen löscht sie nur aus der Vorbestellungs-App, in etron bleibt alles.</p>
    <div class="tablebox"><table><thead><tr><th><input type="checkbox" id="artc-all"></th><th>Produkt in der App</th><th>etron-ID</th><th></th></tr></thead><tbody>${L.map(p=>`<tr><td><input type="checkbox" data-artc2="${esc(p.id)}"></td><td><a href="#produkt-${esc(p.id)}">${esc(p.name)}</a></td><td class="mono">${esc(p.etronArtId)}</td><td><button type="button" class="sm" data-artkeep="${esc(p.id)}">Behalten</button></td></tr>`).join("")}</tbody></table></div>
    <div class="row"><button type="button" class="danger" id="artc-go">${ART.cleanSure?"Wirklich aus der App entfernen?":"Ausgewählte aus der App entfernen"}</button></div></div>`; }
// „Preorder einrichten“ (Tommy, 28.11.): einen etron-Artikel bewusst als Produkt in die Vorbestellungs-App übernehmen
const artPreBtn = (id, code, name, vk, release) => ` <button type="button" class="sm" data-artpre="${esc(JSON.stringify({id,code:code||"",name,vk:vk??null,release:release||""}))}">Preorder einrichten</button>`;
document.addEventListener("click", e => { const b=e.target.closest?.("[data-artpre]"); if(!b) return; let d; try{ d=JSON.parse(b.dataset.artpre); }catch(x){ return; }
  const ex=Object.values(S.products).find(p=>String(p.etronArtId)===String(d.id)); if(ex){ location.hash="produkt-"+ex.id; return toast("Dafür gibt es schon ein Vorbestellungs-Produkt."); }
  const box=document.createElement("div"); box.className="modal"; document.body.appendChild(box);
  box.innerHTML=`<div class="panel modal-card" style="max-width:520px"><h2>Preorder einrichten</h2><p class="muted">Legt in der Vorbestellungs-App ein Produkt an, verknüpft mit dem etron-Artikel ${esc(String(d.id))}.</p>
    <form class="form" id="ap-f"><label class="wide">Name in der App<input id="ap-n" value="${esc(d.name)}" required></label><label>Spiel<select id="ap-g">${gameOptions(S.game==="Alle"?"One Piece":S.game)}</select></label>
    <label>Release<input id="ap-r" value="${esc(d.release)}" placeholder="2027-05-15 oder leer"></label><button class="pri">Anlegen</button><button type="button" id="ap-x">Abbrechen</button></form></div>`;
  box.querySelector("#ap-x").onclick=()=>box.remove(); box.onclick=ev=>{ if(ev.target===box) box.remove(); };
  box.querySelector("#ap-f").onsubmit=async ev=>{ ev.preventDefault(); const name=box.querySelector("#ap-n").value.trim(); if(!name) return;
    const a=await artAppProduct(name,{id:d.id,code:d.code},d.vk,{release:box.querySelector("#ap-r").value.trim(),game:box.querySelector("#ap-g").value}); box.remove(); toast(a.note); location.hash="produkt-"+a.id; }; });
function artDupHtml(){ const all=ART.dup; if(!all) return ""; const d=artHard(all);
  if(!d.length) return `<p class="ok">✓ In etron gibt es keinen Artikel mit dieser Lieferanten-Nr., diesem Herstellercode oder dieser EAN.</p>${artHint(all).length?`<p>${artHintHtml(all)}</p>`:""}`;
  return `<div class="note bad"><b>Diesen Artikel gibt es in etron schon:</b><ul>${d.map(x=>`<li>${esc(x.name)} <span class="muted">(ID ${x.id}${x.code?", Art.-Nr. "+esc(x.code):""}${x.barcode?", EAN "+esc(x.barcode):""}${x.why?", gleich: "+esc(x.why):""}${x.active===false?", archiviert":""})</span>${artLink(x.id,x.product_tmpl_id)}${ART.pid?` <button type="button" class="sm" data-artlink="${x.id}" data-code="${esc(x.code||"")}">Stattdessen diesen verknüpfen</button>`:""} <button type="button" class="sm" data-artupd="${x.id}">Mit diesen Daten ergänzen</button>${ART.upd?.id===x.id?artUpdHtml():""}</li>`).join("")}</ul>Fehlt beim vorhandenen Artikel etwas oder weicht ab, „Mit diesen Daten ergänzen“: die App zeigt je Feld einen Haken (leere Felder vorangehakt, Abweichungen nicht), übernommen wird nur Angehaktes, nichts gelöscht. Nur wenn es wirklich ein anderer Artikel ist, noch einmal auf „Trotzdem in etron anlegen“ klicken.</div>`; }
function artUpdHtml(){ const u=ART.upd; if(!u) return ""; const sk=u.skip?.length?`<br><span class="muted">Nicht ergänzt: ${esc(u.skip.join(" · "))}</span>`:""; if(u.err) return `<p class="bad">✗ ${esc(u.err)}</p>`; if(u.busy) return `<p class="muted">… ${esc(u.busy)}</p>`;
  if(u.done) return `<p class="ok">✓ Ergänzt: ${esc(u.done.join(", ")||"nichts")}. <a href="${esc(u.link||"")}" target="_blank" rel="noopener">In etron öffnen</a>${sk}</p>`;
  if(u.opts) return u.opts.length?`<div>${artOptHtml(u.opts,u.pick,"artupk","s")}<button type="button" class="sm pri" id="art-updgo" ${u.pick?.size?"":"disabled"}>Angehakte übernehmen</button>${sk}</div>`:`<p class="ok">Nichts zu ergänzen, alles gleich.${sk}</p>`; return ""; }
// Werte für „Mit diesen Daten ergänzen“ (Einzelformular) inkl. Namen für die Vorschau
const artUpdVals = f => { const v=artPackVals(artVals(f)); return {...v,...artUpdNames(v),...(f.respName?{respName:f.respName}:{})}; };

// Abgleich: interne Referenz, EAN und Lieferanten-Art.-Nr. (Lieferanten-Preisliste in etron)
async function artDupes(rows, opt){ const up=x=>String(x||"").trim().toUpperCase(); const codes=new Set(), eans=new Set();
  for(const r of rows){ if(r.code) codes.add(up(r.code)); if(r.supcode) codes.add(up(r.supcode)); if(r.ean) eans.add(String(r.ean)); }
  // vb-v301: etron prüft je Aufruf höchstens 600 Nummern / 300 EANs → lange Listen (640+ Zeilen) in Teilen abfragen, sonst fehlen Dubletten
  const C=[...codes], E=[...eans], items=[], sup=[], seenI=new Set(), seenS=new Set(); for(let k=0;k<Math.max(C.length,E.length);k+=250){ const res=await etronCall("art_dupes",{codes:C.slice(k,k+250),eans:E.slice(k,k+250),herst:artMap().herst||""}); if(res.base) ART.ebase=res.base;
    for(const x of res.items||[]){ if(!seenI.has(x.id)){ seenI.add(x.id); items.push(x); } } for(const x of res.sup||[]){ const key=x.id+"|"+x.supcode+"|"+(x.herst?1:0); if(!seenS.has(key)){ seenS.add(key); sup.push(x); } } }
  const out=rows.map(r=>{ const hit=new Map(); const add=(x,why)=>{ const h=hit.get(x.id)||{...x,why:""}; h.why=h.why?h.why+", "+why:why; hit.set(x.id,h); };
    for(const x of items){ if(r.code&&up(x.code)===up(r.code)) add(x,"Art.-Nr."); else if(r.supcode&&up(x.code)===up(r.supcode)) add(x,"Art.-Nr. = Lief.-Nr."); if(r.ean&&String(x.barcode)===String(r.ean)) add(x,"EAN"); else if(r.ean&&(x.xbc||[]).includes(String(r.ean))) add(x,"EAN (zusätzlicher Barcode)"); }
    for(const s of sup) if(r.supcode&&up(s.supcode)===up(r.supcode)) add({id:s.id,product_tmpl_id:s.product_tmpl_id,name:s.name,code:s.code||"",barcode:s.barcode||"",active:s.active},s.herst?"Herstellercode":"Lieferanten-Nr.");
    // Magic (Tommy, 29.11.): Display und Booster haben dieselbe Art.-Nr., die Commander-Decks eines Sets dieselbe SKU → nur Hinweis, keine Dublette
    return [...hit.values()].map(x=>{ if(x.active===false&&!opt?.keepArch&&!/EAN/.test(x.why)) return {...x,hint:true,arch:true,why:x.why+", aber archiviert"}; /* vb-v333 (Tommy 11.12., Naruto): archivierte Artikel (Treffer nur über Nummer, nicht EAN) nur als Hinweis, sonst blockieren sie die Neuanlage. GW-Abgleich behält sie (keepArch) */
      if(/EAN/.test(x.why)) return x;
      // gleiche Nummer, aber andere EAN (z. B. GW: DE- und EN-Ausgabe mit gleichem SS Code, Tommy 29.11.) → nur Hinweis
      if(r.ean&&x.barcode&&String(x.barcode)!==String(r.ean)&&!(r.ssBare!=null&&!r.lang)) return {...x,hint:true,why:x.why+", aber andere EAN (z. B. andere Sprache)"};
      return artSameKind(r.name,x.name)?x:{...x,hint:true,why:x.why+", aber anderes Produkt (Display/Booster bzw. anderes Commander-Deck)"}; }); });
  // Keine Nummer gefunden: nach ähnlichem Namen suchen (die wichtigsten Wörter müssen alle im etron-Namen vorkommen)
  const idx=[];
  // Namensabgleich aus (Tommy, 28.11.: zu viele ähnliche Artikel). Geprüft wird nur EAN, Lieferanten-Art.-Nr. und Herstellercode.
  if(false&&idx.length){ const nr=await etronCall("art_names",{names:idx.map(i=>artWords(rows[i].name))}); (nr.items||[]).forEach((list,j)=>{ for(const x of list||[]) out[idx[j]].push({...x,why:"ähnlicher Name",hint:true}); }); }
  return out; }
function artSameKind(a,b){ a=String(a||""); b=String(b||""); if(!b) return true; if(/display/i.test(a)!==/display/i.test(b)) return false; if(/commander/i.test(a)||/commander/i.test(b)) return norm(a)===norm(b); return true; }
// Magic-Commander-Decks haben alle dieselbe WotC-EAN: keine EAN übernehmen, etron vergibt eine eigene (Tommy, 29.11.)
const artNoEan = name => /commander/i.test(name||"")&&/\b(mtg|magic)\b/i.test(name||"");
const ART_STOP = new Set("ultimate guard pokemon pokémon magic gathering the of and und der die das mit for von deutsche deutsch version englisch english german edition standard size sleeves tcg".split(" "));
function artWords(name){ const w=[...new Set(String(name).toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g,"").split(/[^a-z0-9+]+/).filter(x=>x.length>=3&&!ART_STOP.has(x)))];
  return w.sort((a,b)=>b.length-a.length).slice(0,4); }
// Kategorie nach Marke: die Kategorie, deren letzter Teil (z. B. „Ultimate Guard“) im Artikelnamen vorkommt; bei mehreren die längste, bei Gleichstand „Zubehör“ bevorzugt
// Kürzel im Namen auch ausgeschrieben suchen (Tommy, 29.11.: „MTG - Secret Lair“ landete bei Yu-Gi-Oh!)
const artAlias = name => { const t=String(name||""); return t+(/\bMTG\b/i.test(t)?" Magic Magic: The Gathering":"")+(/\bYGO\b/i.test(t)?" Yu-Gi-Oh! Yugioh":"")+(/pok[eé]mon|\bPKM\b/i.test(t)?" Pokemon Pokémon":"") /* Amigo: „PKM“ = Pokémon (Tommy, 30.11.) */+(/\bOP\d|\bOne Piece/i.test(t)?" One Piece":""); };
// Produktkategorie je Hersteller (Tommy, 08.12.): gemerkte Auswahl → Kategorie, die nach dem Hersteller heißt (Ultra Pro → Zubehör / Ultra Pro) → Name
const artCatMap = () => { try{ return JSON.parse(store("vb.catmap")||"{}")||{}; }catch(e){ return {}; } };
const artMakerKey = m => String(m||"").toLowerCase().replace(/\s+/g," ").trim();
function artCatRemember(maker, id){ const k=artMakerKey(maker); if(!k||!id) return; const M=artCatMap(); M[k]=String(id); store("vb.catmap",JSON.stringify(M)); }
function artCategFor(name, maker){ const k=artMakerKey(maker); if(k){ const m=artCatMap()[k]; if(m&&(ART.lists?.cat||[]).some(x=>String(x.id)===m)) return m; const c=artAutoCateg(maker,true); if(c) return c; } return artAutoCateg(name); }
function artAutoCateg(name,strict){ const n=" "+artAlias(name).toLowerCase()+" "; let best=null, bl=0;
  for(const x of ART.lists?.cat||[]){ const seg=String(x.name).split("/").pop().trim().toLowerCase(); if(seg.length<4) continue;
    // ganzer Name (z. B. „ultimate guard“) oder erstes Wort (z. B. „Magic“ aus „Magic Neuware“, Tommy 29.11.)
    const w0=(seg.match(/^[a-zäöü0-9!-]{4,}/)||[""])[0]; let sc=0; if(n.includes(seg)) sc=seg.length*10; else if(!strict&&w0&&new RegExp("[^a-z]"+w0.replace(/[.*+?^${}()|[\]\\!-]/g,"\\$&")+"[^a-z]").test(n)) sc=w0.length*5+(/neuware/i.test(seg)?3:0); if(!sc) continue;
    sc+=(/zubeh/i.test(x.name)?5:0); if(sc>bl){ bl=sc; best=x; } }
  return best?String(best.id):""; }
// Onlineshop-Kategorie aus dem Namen vorschlagen (Tommy, 29.11.): „Sleeves“ → Standard Sleeves, „Playmat/Play-Mat“ → Playmats usw.
const artSing = w => w.replace(/(ies)$/,"y").replace(/(?<!s)s$/,"");
// Produkttyp hat Vorrang vor Spiel/Marke (Tommy, 29.11.: Sidewinder „Middle-earth“ landete bei Games Workshop, Play-Mats bei Magic)
const ART_TYPES=[/* TCG-Produkte (Tommy, 29.11.: Prerelease vor Booster); weich = sonst normale Wortwertung */[/prerelease|pre-release/i,/prerelease|pre-release/i,1],[/display/i,/display/i,1],[/commander/i,/commander/i,1],[/bundle/i,/bundle/i,1],[/booster/i,/booster/i,1],[/sleeve|hüllen/i,/sleeve|hüllen/i],[/play-?\s?mat|spielmatte|playmat/i,/play-?\s?mat|spielmatte/i],[/deck\s?-?box|deck\s?case|sidewinder|boulder|flip.?n.?tray|arkhive|deckbox|commander's deck case/i,/deck\s?-?box|deck\s?case|aufbewahrung/i],
  [/zipfolio|binder|album|portfolio|sammelmappe|ordner/i,/binder|album|portfolio|mappe|ordner/i],[/\bdice\b|würfel|spindown/i,/dice|würfel/i],[/toploader|one-?touch|magnetic|card case/i,/toploader|one.?touch|magnet|card case|kartenschutz/i],[/\btokens?\b/i,/token/i],[/storage|case|tray/i,/aufbewahrung|storage|case/i]];
const ART_GAMES=[/yu-?gi-?oh/i,/pok[eé]mon/i,/one piece/i,/\bmagic\b|\bmtg\b/i,/lorcana/i,/digimon/i,/flesh (and|&) blood/i,/star wars/i,/riftbound|league of legends/i,/sorcery/i,/dragon ?ball/i,/games workshop|warhammer|middle-earth|herr der ringe/i,/weiss|schwarz/i,/union arena/i,/altered/i,/final fantasy/i,/gundam/i,/vanguard/i];
function artAutoPub(name,only,maker){ const acc=!!maker&&(()=>{ const c=artAutoCateg(maker,true); return !!c&&/zubeh/i.test((ART.lists?.cat||[]).find(x=>String(x.id)===c)?.name||""); })(); const L=(ART.lists?.pub||[]).filter(x=>!only||only.test(x.name)); if(!L.length||!name) return ""; const nm=artAlias(name);
  const n=" "+nm.toLowerCase().replace(/[-‐]/g,"").replace(/[^a-z0-9äöüß]+/g," ").split(" ").map(artSing).join(" ")+" ";
  // Spiel-Kategorien nur, wenn das Spiel auch im Namen steht (Tommy, 29.11.: Magic-Art-Sleeves landeten bei Yu-Gi-Oh!)
  const okGame=x=>ART_GAMES.every(g=>!g.test(x.name)||(g.test(nm)&&!acc)); /* Zubehör-Hersteller (Ultra Pro …): keine Spiel-Kategorie wegen Lizenzmotiv im Namen */
  const score=x=>{ const seg=String(x.name).toLowerCase().replace(/[-‐]/g,"").replace(/[^a-z0-9äöüß]+/g," ").trim(); const ws=[...new Set(seg.split(" ").filter(w=>w.length>=4).map(artSing))]; const hit=ws.filter(w=>n.includes(" "+w+" ")).length;
    return hit*10-(ws.length-hit)+(/standard/.test(seg)&&!/small|japan|mini/i.test(nm)?3:0)+(!acc&&ART_GAMES.some(g=>g.test(x.name)&&g.test(nm))?4:0); };
  /* vb-v311 (Tommy, 08.12.): Brettspiel-Kategorien (Brettspiele / <Spiel>) nur, wenn der ganze Spielname im Namen steht („Hidden Wonders“ ≠ „7 Wonders“) */
  const okBoard=x=>{ const P=String(x.name).split("/").map(z=>z.trim()); if(P.length<2||!/^brettspiel/i.test(P[0])) return true; const leaf=P[P.length-1]; if(/sleeve|abverkauf|zubeh/i.test(leaf)) return true; const ws=leaf.toLowerCase().replace(/[-‐]/g,"").replace(/[^a-z0-9äöüß]+/g," ").trim().split(" ").filter(Boolean).map(artSing); return ws.every(w=>n.includes(" "+w+" ")); };
  const T=only?null:ART_TYPES.find(([re])=>re.test(nm)); const L2=(only?L:L.filter(okGame)).filter(okBoard);
  let C=T?L2.filter(x=>T[1].test(String(x.name).split("/").pop())):L2; if(T&&!C.length) C=L2.filter(x=>T[1].test(String(x.name))); if(T&&!C.length){ if(!T[2]) return ""; C=L2; }
  let best=null, bs=T?-1e9:0; for(const x of C){ const sc=score(x); if(sc>bs){ bs=sc; best=x; } } return best?String(best.id):""; }
// Auswahllisten mit Suchfeld: Teilwort genügt („sleeves“ findet alle mit Sleeves), Enter wählt den ersten Treffer
function artFilterSel(sel, onEnter, keepQ){ if(!sel||sel.dataset.filt) return; sel.dataset.filt="1"; const inp=document.createElement("input"); inp.placeholder="suchen …"; inp.style.cssText="width:7.5em;flex:0 0 auto"; const wrap=document.createElement("span"); wrap.className="selrow"; sel.parentNode.insertBefore(wrap,sel); wrap.appendChild(inp); wrap.appendChild(sel); sel.style.flex="1"; sel.style.minWidth="0";
  // Suche: filtert sofort; übernommen wird erst nach kurzer Tipp-Pause (bei genau einem Treffer bzw. ohne onEnter der erste Treffer) oder mit Enter/Anklicken.
  // Nach dem Übernehmen wird neu gezeichnet: Fokus und Suchtext im neuen Feld wiederherstellen (Tommy, 29.11.)
  const key=sel.id?"#"+sel.id:(sel.dataset.af?`select[data-af="${sel.dataset.af}"]`:""); let firstHit=null, n=0, tmr=null;
  const filt=()=>{ const q=inp.value.trim().toLowerCase(); let first=null; n=0; for(const o of sel.options){ const ok=!q||!o.value||o.text.toLowerCase().includes(q); o.hidden=!ok; if(ok&&o.value){ n++; if(!first) first=o; } } firstHit=first; return q; };
  const apply=(o)=>{ if(!o) return; const q=inp.value, had=document.activeElement===inp; sel.value=o.value; sel.dispatchEvent(new Event("change",{bubbles:true}));
    if(had&&key) setTimeout(()=>{ const s2=document.querySelector(key), i2=s2&&s2.previousElementSibling; if(i2&&i2.tagName==="INPUT"&&i2!==inp){ i2.value=q; i2.focus(); i2.dispatchEvent(new CustomEvent("refilter")); } },0); };
  inp.addEventListener("refilter",()=>{ filt(); });
  for(const t of ["input","keydown","keyup","change"]) inp.addEventListener(t,e=>e.stopPropagation());
  if(keepQ){ inp.value=keepQ; filt(); }
  inp.oninput=()=>{ const q=filt(); clearTimeout(tmr); if(onEnter&&!(q&&n===1)) sel.value=""; if(!q) return;
    tmr=setTimeout(()=>{ if(document.activeElement!==inp) return; if(onEnter){ if(n===1) apply(firstHit); } else if(firstHit&&firstHit.value!==sel.value) apply(firstHit); }, 900); };
  inp.onkeydown=e=>{ if(e.key==="Enter"){ e.preventDefault(); clearTimeout(tmr); if(firstHit&&inp.value.trim()) apply(firstHit); } }; }
// Verantwortliche Person (GPSR) nach Marke/Hersteller (Tommy, 29.11.: YGO = Konami Digital Entertainment B.V. Germany).
// Gemerkt in vb.respmap; unbekannte Marken werden einmal in etron gesucht; manuelle Auswahl wird für die Marke gemerkt.
const RESP_Q=[[/games workshop|warhammer|citadel|black library|age of sigmar|kill team|necromunda|blood bowl|horus heresy|middle-earth strategy/i,"GW","Games Workshop"],[/\bYGO\b|yu-?gi-?oh/i,"YGO","Konami"],[/\bMTG\b|magic:? the gathering/i,"MTG","Wizards"],[/pok[eé]mon/i,"Pokémon","Pokémon"],[/one piece|dragon ?ball|digimon|gundam|union arena/i,"Bandai","Bandai"],[/riftbound/i,"Riftbound","Riot"],[/lorcana/i,"Lorcana","Ravensburger"],[/star wars:? unlimited/i,"SWU","Fantasy Flight"],[/dragon shield/i,"Dragon Shield","Arcane Tinmen"],[/ultimate guard/i,"Ultimate Guard","Ultimate Guard"],[/gamegenic/i,"Gamegenic","Gamegenic"]];
const artRespKey = (name, maker) => { const h=RESP_Q.find(([re])=>re.test(String(name||""))); return h?{key:h[1],q:h[2]}:maker?{key:"M:"+String(maker).toLowerCase().trim(),q:String(maker).trim()}:null; };
const artRespMap = () => { try{ return JSON.parse(store("vb.respmap")||"{}")||{}; }catch(e){ return {}; } };
// Hersteller zuerst (Tommy, 08.12.: Ultra-Pro-Deckbox „Warhammer …“ bekam Games Workshop): steht ein Hersteller auf der Seite/in der CSV, zählt er vor dem Stichwort im Namen
async function artRespFor(name, maker){ if(String(maker||"").trim()){ const v=await artRespFor1("",maker); if(v) return v; } return artRespFor1(name,maker); }
async function artRespFor1(name, maker){ const k=artRespKey(name,maker); if(!k) return null; const M=artRespMap(); if(M[k.key]&&!(String(maker||"").trim()&&artRespIsSup(M[k.key].id,maker))) return M[k.key]; if(M[k.key]===null) return null;
  let items=[]; try{ items=(await etronCall("art_sup_search",{q:k.q})).items||[]; }catch(e){ return null; }
  const q=norm(k.q), hit=items.find(x=>norm(x.name).startsWith(q))||items.find(x=>norm(x.name).includes(q))||null; const v=hit?{id:hit.id,name:hit.name}:null;
  if(v){ M[k.key]=v; store("vb.respmap",JSON.stringify(M)); } return v; }
// vb-v319 (Tommy, 10.12.): Hersteller mit Adresse von der Lieferantenseite → Verantwortliche Person; fehlt die Firma in etron, wird sie angelegt
const ART_CC={deutschland:"DE",germany:"DE",österreich:"AT",oesterreich:"AT",austria:"AT",schweiz:"CH",switzerland:"CH",niederlande:"NL",netherlands:"NL",belgien:"BE",belgium:"BE",frankreich:"FR",france:"FR",italien:"IT",italy:"IT",spanien:"ES",spain:"ES",polen:"PL",poland:"PL",tschechien:"CZ",czechia:"CZ","czech republic":"CZ",dänemark:"DK",denmark:"DK",schweden:"SE",sweden:"SE",luxemburg:"LU",luxembourg:"LU",irland:"IE",ireland:"IE",finnland:"FI",finland:"FI",portugal:"PT",ungarn:"HU",hungary:"HU",slowenien:"SI",slovenia:"SI",slowakei:"SK",slovakia:"SK",kroatien:"HR",croatia:"HR",griechenland:"GR",greece:"GR",litauen:"LT",lithuania:"LT",lettland:"LV",estland:"EE",rumänien:"RO",bulgarien:"BG",norwegen:"NO",norway:"NO","vereinigtes königreich":"GB","united kingdom":"GB",uk:"GB",großbritannien:"GB",england:"GB",usa:"US","united states":"US","vereinigte staaten":"US",kanada:"CA",canada:"CA",japan:"JP",china:"CN"};
function artCountryCode(s){ const t=String(s||"").trim(); if(/^[A-Z]{2}$/.test(t)) return t; return ART_CC[t.toLowerCase().replace(/\s+/g," ")]||""; }
const artCoreName = n => String(n||"").replace(/\b(gmbh|ag|kg|ohg|ug|e\.?\s?k|ltd|limited|inc|llc|corp|s\.?\s?a\.?\s?s?|s\.?\s?r\.?\s?l|b\.?\s?v|co|& co|haftungsbeschränkt)\b\.?/gi," ").replace(/[,.()]/g," ").replace(/\s+/g," ").replace(/(\s*&)+\s*$/,"").trim();
// Adressblock (Zeilen) lesen: Name, Straße, PLZ Ort, Land, Webseite/E-Mail
function artMfrParse(txt, nameHint){ let L=String(txt||"").split(/\r?\n/).map(x=>x.trim().replace(/^(hersteller(angaben)?|inverkehrbringer|verantwortliche person|wirtschaftsakteur|manufacturer|name|adresse|anschrift|address)\s*:\s*/i,"").trim()).filter(Boolean);
  if(nameHint){ const h=norm(nameHint).slice(0,12), i=L.findIndex(x=>norm(x).includes(h)); if(i<0) return null; L=L.slice(i,i+8); } else L=L.slice(0,8);
  if(L.length<=2&&/,/.test(L[0]||"")) L=L.flatMap(x=>x.split(/\s*,\s*/));
  const o={name:"",street:"",zip:"",city:"",country:"",web:"",email:""};
  for(const x of L){ const em=x.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/); if(em){ if(!o.email) o.email=em[0]; if(o.name) continue; }
    const w=x.match(/\b(https?:\/\/[^\s,;]+|www\.[^\s,;]+)/i); if(w){ if(!o.web) o.web=/^www\./i.test(w[1])?"https://"+w[1]:w[1]; if(o.name) continue; }
    if(/^(tel|telefon|phone|fax|mobil)\b/i.test(x)) continue;
    if(!o.name){ if(x.length>100||em||w) return null; o.name=x.replace(/\s+/g," "); continue; }
    const z=x.match(/^(?:[A-Z]{1,2}\s?-\s?)?(\d{4,5})\s+(.{2,60})$/); if(z&&!o.zip){ o.zip=z[1]; o.city=z[2]; continue; }
    if(!o.zip&&!o.street&&/\d/.test(x)&&x.length<=80){ o.street=x; continue; }
    if(o.zip&&!o.country&&!/\d/.test(x)&&x.length<=40){ o.country=x; continue; } }
  return o.name&&(o.street||o.city||o.web||o.email)?o:null; }
// GPSR-Tabelle mit Blöcken „Angaben Hersteller“ / „Angaben EU-Importeur“ (Asmodee): Feld je Zeile („Name<Tab>…“, „Name: …“ oder Wert in der nächsten Zeile).
// Regel (Tommy, 10.12.): gibt es einen EU-Importeur, ist IMMER er die Verantwortliche Person, sonst der Hersteller
const ART_GK=[["name",/^(name|firma|firmenname|company)$/i],["street",/^(stra(ß|ss)e(\/postfach)?|postfach|adresse|anschrift|street|address)$/i],["zip",/^(postleitzahl|plz|zip|postal ?code)$/i],["city",/^(ort|stadt|city|town)$/i],["country",/^(land|country)$/i],["web",/^(homepage|website|webseite|internet|url|web)$/i],["email",/^(e-?mail|email)$/i]];
function artGpsrBlocks(txt){ const L=String(txt||"").split(/\r?\n/).map(x=>x.replace(/\[([^\]]*)\]\([^)]*\)/g,"$1").trim()).filter(Boolean), B={}; let cur=null;
  for(let i=0;i<L.length;i++){ const x=L[i]; const h=x.match(/^(?:angaben\s+(?:zum\s+|zur\s+|des\s+|der\s+)?)?(eu-?\s?importeur|importeur|einführer|hersteller|inverkehrbringer|verantwortliche person)\s*:?$/i)||x.match(/^angaben\s+(eu-?\s?importeur|importeur|hersteller)/i);
    if(h){ cur=/import|einführ/i.test(h[1])?"imp":/verantwort|inverkehr/i.test(h[1])?"resp":"mfr"; B[cur]=B[cur]||{}; continue; } if(!cur) continue;
    const m=x.match(/^([^\t:]{2,30})(?:\t+|:\s*)(.*)$/), key=(m?m[1]:x).trim(), K=ART_GK.find(([,re])=>re.test(key)); if(!K) continue;
    let v=m?m[2].trim():""; if(!m&&L[i+1]&&!ART_GK.some(([,re])=>re.test(L[i+1]))&&!/^angaben\b/i.test(L[i+1])){ v=L[i+1]; i++; } if(v&&!B[cur][K[0]]) B[cur][K[0]]=v.slice(0,150); }
  const fix=o=>{ if(!o||!o.name) return null; const r={name:o.name,street:o.street||"",zip:o.zip||"",city:o.city||"",country:o.country||"",web:o.web||"",email:o.email||""}; if(r.web&&!/^https?:\/\//i.test(r.web)) r.web="https://"+r.web.replace(/^\/+/,""); if(!/@/.test(r.email)) r.email=""; return r; };
  return {imp:fix(B.imp),resp:fix(B.resp),mfr:fix(B.mfr)}; }
const artGpsrPick = txt => { const G=artGpsrBlocks(txt); return G.imp||G.resp||G.mfr||null; };
// heo: gpsrManufacturers[0] als Objekt (Feldnamen unbekannt → nach üblichen Namen suchen, auch in address)
function artMfrObj(gm){ if(!gm||typeof gm!=="object") return null; const E=[...Object.entries(gm),...(gm.address&&typeof gm.address==="object"?Object.entries(gm.address):[])];
  const S=re=>{ for(const [k,v] of E) if(re.test(k)&&v!=null&&typeof v!=="object") return String(v).trim(); return ""; };
  const o={name:S(/^(company|companyname|name)$/i),street:[S(/^(street|streetname|address(line)?1?|strasse|straße)$/i),S(/^(housenumber|houseno|streetnumber|number)$/i)].filter(Boolean).join(" "),zip:S(/^(zip|zipcode|postalcode|postcode|plz)$/i),city:S(/^(city|town|ort|place)$/i),country:S(/^(country|countrycode|countryiso|countryisocode|land)$/i),web:S(/^(url|website|homepage|web|contacturl|contact)$/i),email:S(/^(e?mail|emailaddress)$/i)};
  if(o.web&&!/^https?:\/\//i.test(o.web)) o.web=/^www\./i.test(o.web)?"https://"+o.web:/@/.test(o.web)?"":o.web; return o.name&&(o.street||o.city||o.web||o.email)?o:null; }
const artMfrLine = a => a?[a.name,a.street,[a.zip,a.city].filter(Boolean).join(" "),a.country,a.web||a.email].filter(Boolean).join(", "):"";
// vb-v354 (Tommy 12.12.: US80133 „Ulisses Medien & Spiel Distribution GmbH“ bekam Burst): der Lieferant des Artikels ist nur dann GPSR-Person, wenn er wie der Hersteller heißt
// (Ravensburger, Asmodee, Kosmos …); sonst wird er weder gemerkt noch aus dem Gedächtnis vorgeschlagen
const ART_RESP_STOP=new Set(["spiel","spiele","games","game","distribution","vertrieb","verlag","medien","media","group","gruppe","international","europe","deutschland","germany","austria","handel","trading","entertainment","verlags","digital","toys","cards","publishing","studios","studio","company","spielwaren","products"]);
const artNameWords = s => norm(artCoreName(s)).split(" ").filter(x=>x.length>=3&&!ART_RESP_STOP.has(x));
const artNameShare = (a,b) => { if(norm(artCoreName(a))&&norm(artCoreName(a))===norm(artCoreName(b))) return true; const B=artNameWords(b); return artNameWords(a).some(x=>B.includes(x)); };
const artRespSupName = id => String(((ART.lists?.sup||[]).concat(ART.supX||[])).find(x=>+x.id===+id)?.name||"");
// Liste: Hersteller mit Adresse → Pflicht; oben gewählte Firma bleibt, außer es ist der Lieferant
const artRespReqRow = (vals,r) => { if(!r.mfrAddr||!r.mfrAddr.name) return; vals.respReq=r.mfrAddr.name; if(vals.resp&&artRespIsSup(vals.resp,r.mfrAddr.name,vals.supplier)){ vals.resp=""; vals.respName=""; } };
const artRespIsSup = (id, maker, sup) => { const s=+(sup||ART.f?.supplier)||0, sn=s?artRespSupName(s):""; return !!(+id&&s&&+id===s&&sn&&String(maker||"").trim()&&!artNameShare(maker,sn)); };
// Firma zum Hersteller: gemerkt → gleicher Name in etron → sonst {neu, similar}
async function artRespPlan(name, maker, addr){ if(!addr||!addr.name) return {resp:await artRespFor(name,maker).catch(()=>null)};
  const k=artRespKey("",addr.name), M=artRespMap(); if(M[k.key]&&M[k.key].id){ if(!artRespIsSup(M[k.key].id,addr.name)) return {resp:M[k.key]};
    dlog("INFO",`GPSR: gemerkte Zuordnung „${addr.name}“ → Lieferant „${M[k.key].name||M[k.key].id}“ verworfen`); delete M[k.key]; store("vb.respmap",JSON.stringify(M)); }
  if(String(maker||"").trim()&&norm(maker)!==norm(addr.name)){ const k2=artRespKey("",maker); if(k2&&M[k2.key]&&M[k2.key].id&&artRespIsSup(M[k2.key].id,maker)){ delete M[k2.key]; store("vb.respmap",JSON.stringify(M)); } }
  const core=artCoreName(addr.name), w=(core.split(" ").find(x=>x.length>=4)||core.split(" ")[0]||"").slice(0,40); let items=[];
  try{ items=(await etronCall("art_sup_search",{q:w})).items||[]; }catch(e){ return {resp:null,neu:addr,similar:[]}; /* vb-v354: art_resp_create nimmt eine gleichnamige Firma, statt doppelt anzulegen */ }
  const hit=items.find(x=>norm(x.name)===norm(addr.name))||items.find(x=>norm(artCoreName(x.name))===norm(core));
  if(hit){ const v={id:hit.id,name:hit.name}; M[k.key]=v; store("vb.respmap",JSON.stringify(M)); return {resp:v}; }
  return {resp:null,neu:addr,similar:items.slice(0,8).map(x=>({id:x.id,name:x.name}))}; }
// Firmenliste fürs Prüffeld (10 Min. gemerkt; neu angelegte Hersteller kommen sofort dazu)
const artExt154 = () => /^1\.(5[4-9]|[6-9]\d)/.test(String(S.extOk||""));
async function artFirmsLoad(){ if(!artExt154()) return []; if(ART.firms&&Date.now()-ART.firms.t<600e3) return ART.firms.items; try{ const r=await etronCall("art_firms",{}); ART.firms={t:Date.now(),items:(r&&r.items)||[]}; }catch(e){ ART.firms={t:Date.now()-540e3,items:ART.firms?.items||[]}; } return ART.firms.items; }
async function artRespMake(addr){ const r=await etronCall("art_resp_create",addr); if(!r||!r.id) throw new Error("keine ID"); artRespRemember("",addr.name,r.id,r.name||addr.name); if(ART.firms&&!ART.firms.items.some(x=>+x.id===+r.id)) ART.firms.items.push({id:+r.id,name:String(r.name||addr.name)}); return {id:+r.id,name:String(r.name||addr.name),existed:!!r.existed}; }
// Liste (ohne Prüffeld): fehlt die Firma und gibt es keine ähnliche, wird sie angelegt; bei ähnlichen bleibt es beim bisherigen Vorschlag
async function artRespAuto(name, maker, addr){ const q=await artRespPlan(name,maker,addr); if(q.resp) return q.resp; if(!q.neu) return null;
  if(q.similar?.length){ dlog("INFO",`GPSR: Hersteller nicht genau gefunden, ähnliche Firmen vorhanden (${q.similar.length}), nichts angelegt`); return artRespFor(name,maker).catch(()=>null); }
  try{ return await artRespMake(q.neu); }catch(e){ dlog("WARN","Hersteller anlegen fehlgeschlagen: "+String(e.message||e).slice(0,120)); return null; } }
function artRespRemember(name, maker, id, n, sup){ const k=artRespKey(String(maker||"").trim()?"":name,maker); if(!k||!id) return; if(artRespIsSup(id,maker,sup)) return; /* vb-v354 */ const M=artRespMap(); M[k.key]={id:+id,name:n||""}; store("vb.respmap",JSON.stringify(M)); }
// Direkt von der Lieferantenseite anlegen (Tommy, 29.11.): Schalter in „Artikel anlegen“, Erweiterung 1.15. Die App (Tab im Hintergrund) liest die Seite,
// prüft Dubletten und legt an; fehlt etwas Wichtiges oder ist es ein Magic-Display (Set aus Boostern), wird stattdessen die App mit allen Daten geöffnet.
const artAutoOn = () => store("vb.autocreate")==="1";
async function artAutoRun(it){ const url=String(it.url||""), put=o=>extSend({type:"result_put",url,...o}).catch(()=>{});
  const open=async msg=>{ ART.pendUrl=url; ART.pendVk=it.vk||null; await put({ok:false,msg,open:true}); if(location.hash!=="#etartikel") location.hash="#etartikel"; else render(); };
  if(!etronOn()) return put({ok:false,msg:"etron-Verbindung in der App nicht bereit (Erweiterung/Zugang prüfen)."});
  if(it.confirm){ const P=ART.autoPend?.[url]; if(P&&Date.now()-P.t<3600e3){ artAutoApply(P,it);
      /* vb-v313 (Tommy, 10.12.): neu anlegen erst, wenn Produktkategorie und Webshop-Kategorie gewählt sind */ if(!P.exist){ const km=[...artCatMiss(P.vals),...artRespMiss(P,it)]; if(km.length) return put({ok:false,msg:`Es fehlt: ${km.join(", ")}. Bitte im Prüffeld wählen und nochmal „In etron anlegen“ klicken.`}); }
      if(it.respNew&&P.respNew){ try{ await put({ok:false,done:false,msg:"lege Hersteller an"}); const r=await artRespMake(P.respNew); P.vals.resp=String(r.id); P.vals.respName=r.name; P.respNew=null; P.respMade=r; }catch(e){ return put({ok:false,msg:"Hersteller konnte nicht als Firma angelegt werden: "+String(e.message||e).slice(0,160)+". Bitte im Prüffeld eine Firma wählen."}); } }
      delete ART.autoPend[url]; return P.exist?artAutoUpdate(url,P,it,put):artAutoCreate(url,P,put); } }
  // Cubegolem.de: Daten aus dem CSV-Export statt von der Seite. Displays und Artikel, die es schon gibt, gehen in die Liste der App (Abgleich mit Haken)
  // Burst (Erweiterung 1.41): Daten der Produktseite im Format der Burst-Artikelliste, gleiche Behandlung
  let cg=null; const bsx=typeof it.bcsv==="string"&&it.bcsv; if((typeof it.csv==="string"&&it.csv)||bsx){ if(bsx&&(!ART.lists||ART.lists.err)) await artLoadLists();
    const rows=bsx?cgVkRows(bsRowsAll(bsParse(parseCsv(it.bcsv))),it.vk):cgVkRows(cgParse(parseCsv(it.csv))?.rows||[],it.vk); if(!rows.length) return put({ok:false,msg:bsx?"Burst: Artikeldaten der Seite nicht lesbar (angemeldet?).":"CSV-Export des Artikels nicht lesbar"+(CG_ERR?": "+CG_ERR:" (unbekanntes Format, kein Artikel in der Datei)")+"."});
    const toList=async msg=>{ if(!ART.lists||ART.lists.err) await artLoadLists(); if(bsx) bsLoad(rows,"Burst-Seite",true); else cgLoad(rows,"Cubegolem.de-Seite",true); if(location.hash!=="#etartikel") location.hash="#etartikel"; return put({ok:false,msg,open:true}); };
    if(rows.length!==1||rows[0].dispN||artPackN(rows[0].name)>1||artDeckNoN(rows[0].name)) return toList("Display/Mehrfachpackung: bitte in der App prüfen und anlegen (Liste geöffnet).");
    cg={r:rows[0],toList}; }
  const saved=ART.f; try{
    await put({ok:false,done:false,msg:"lese Seite"}); if(!ART.lists||ART.lists.err) await artLoadLists(); if(ART.lists?.err) return put({ok:false,msg:"etron-Auswahllisten nicht ladbar: "+ART.lists.err});
    const d=artDef(), f={}; for(const k of ART_COMMON) if(d[k]!=null) f[k]=d[k]; if(!f.type) f.type="product"; if(!f.categ) f.categ="auto"; f.imgOn=true; ART.f=f; const firmsP=artFirmsLoad(); /* parallel zum Auslesen, vor dem Prüffeld abgewartet */
    const o=cg?{...cg.r,name:artBrandName(cg.r.name,cg.r.maker),mfrNo:cg.r.mfrNo||"",img:cg.r.img,ekNet:cg.r.ek}:await artScrape(url); if(!o.name) return open("Auf der Seite wurden keine Artikeldaten gefunden"+(o.login?" (angemeldet?)":"")+". App geöffnet.");
    for(const k of ["name","ean","supcode","desc","img","release","imgs"]) if(o[k]) f[k]=o[k]; f.mfrNo=o.mfrNo||""; f.maker=o.maker||""; f.minQty=o.minQty||""; f.note=o.note||""; f.hints=isPg(url)?artPgHints(o):[];
    if(o.vk!=null) f.vk=String(vkRound(o.vk)).replace(".",","); if(o.ekList!=null){ f.ekList=String(o.ekList).replace(".",","); f.disc=o.disc!=null?String(o.disc).replace(".",","):""; } else if(o.ek!=null) f.ekList=String(o.ek).replace(".",",");
    artPickFor(url); f.attrs=o.attrs||[];
    { const ap=artAutoPub(f.name,null,f.maker); if(ap) f.pub=ap; } { const ac0=artCategFor(f.name,f.maker); if(ac0) f.categ=ac0; /* Name passt zu einer Kategorie (z. B. Riftbound): vor der Vorgabe (Tommy, 30.11.) */ } if(isAsm(url)){ f.pub=artAsmPubFix(f.pub); const ac=artAsmCateg(f.name,o.board); if(ac){ if(ac.categ){ f.categ=ac.categ; ART.f.categ=ac.categ; } if(ac.pub) f.pub=ac.pub; } f.resp=""; /* GPSR-Adresse vorhanden: erst genau suchen, sonst im Prüffeld neu anlegen (vb-v319) */ const q=o.mfrAddr?await artRespPlan(f.name,f.maker,o.mfrAddr):null; const rp=q?.resp||(q?.neu?null:await artAsmResp(o,f.name)); if(rp){ f.resp=String(rp.id); f.respName=rp.name; } else if(q?.neu){ f.respNew=q.neu; f.respSim=q.similar; } } else { const q=await artRespPlan(f.name,f.maker,o.mfrAddr); if(q.resp){ f.resp=String(q.resp.id); f.respName=q.resp.name; } else if(q.neu){ f.respNew=q.neu; f.respSim=q.similar; } if(o.mfrAddr&&!q.resp){ f.resp=""; f.respName=""; } }
    /* vb-v354: Hersteller mit Adresse auf der Seite → nie stillschweigend der Lieferant (Standardwert/Gedächtnis) */ if(o.mfrAddr&&artExt154()){ f.respReq=o.mfrAddr.name; /* vb-v355: erst ab 1.54 (vorher kam der Haken nicht im Prüffeld an) */ if(f.resp&&artRespIsSup(f.resp,o.mfrAddr.name)){ f.resp=""; f.respName=""; } }
    const dn=artDispN({...o,url}), U=artDispUnit(f.name);
    if(dn&&U==="Booster") return open(`Display mit ${dn} Boostern: bitte in der App anlegen (Booster + Display-Set). App geöffnet.`);
    if(dn&&U!=="Booster"&&(artIsAssorted(f.name)||/scene\s*box/i.test(f.name))) return open(`Sortiertes Display (${dn} ${U}s): bitte in der App die Varianten (z. B. Deck-Namen) eintragen. App geöffnet.`);
    if(!dn&&artDeckNoN(f.name)) return open(ART_DECKNON_MSG+". App geöffnet.");
    if(!dn&&artIsTcgDisplay(f.name)) return open("Display erkannt: Booster und Display-Set bitte in der App anlegen (Booster-Anzahl eintragen). App geöffnet.");
    if(it.vk){ const v0=String(it.vk).replace(".",","); if(dn) f.bVk=v0; else f.vk=v0; } if(it.pub) f.pub=String(it.pub); if(it.publish!=null) f.publish=!!it.publish; if(it.oos!=null) f.oos=!!it.oos; f.pub2=it.pub2!=null?String(it.pub2||""):artAutoPub2(f.name,f.pub);
    const vals=artVals(f); if(f.respReq) vals.respReq=f.respReq; if(cg?.r?.tax) vals.tax=cg.r.tax; /* Burst: Buch → 10 % */
    if(dn){ const n=dn; Object.assign(vals,{name:artBoosterName(vals.name), ean:"", ekList:vals.ekList!=null?r2(vals.ekList/n):null, ek:vals.ek!=null?r2(vals.ek/n):null, vk:priceOf(f.bVk)??(vals.vk!=null?vkRound(r2(vals.vk/n)):null), minQty:n}); }
    const miss=artMissing(vals,!!f.img).filter(m=>!(dn&&m==="EAN")); const hard=miss.filter(m=>["Name","Verkaufspreis","Einkaufspreis","Produktkategorie","Lieferant","Lieferanten-Nr.","Steuer"].includes(m));
    /* vb-v313 (Tommy, 10.12.): fehlt nur die Produktkategorie, wird sie im Prüffeld auf der Lieferantenseite gewählt (Erweiterung ab 1.25), statt in die App/Liste zu springen */
    const pvOk=/^1\.(2[5-9]|[3-9]\d)/.test(String(S.extOk||"")), hard2=pvOk?hard.filter(m=>m!=="Produktkategorie"):hard;
    if(hard2.length) return cg?cg.toList(`Es fehlt: ${hard.join(", ")}. Bitte in der App ergänzen (Liste geöffnet).`):open(`Es fehlt: ${hard.join(", ")}. App mit den gelesenen Daten geöffnet.`);
    if(vals.vk!=null&&vals.ek!=null&&vals.vk/1.2<vals.ek) return (cg?cg.toList:open)(`VK ${String(vals.vk).replace(".",",")} € liegt unter dem EK ${String(vals.ek).replace(".",",")} € (netto). Bitte in der App prüfen, App geöffnet.`);
    await put({ok:false,done:false,msg:"prüfe Dubletten"}); const [dp]=await artDupes([vals]); const h=artHard(dp);
    // Gibt es schon (Tommy, 08.12.): auf der Händlerseite zeigen, was fehlt/abweicht (Haken), Kategorie/Webshop/GPSR änderbar, „Übernehmen“ – ohne in die App zu springen
    if(h.length){ const link=ART.ebase?`${ART.ebase}/web#id=${+h[0].id}&model=product.product&view_type=form`:"";
      if(!/^1\.(4[2-9]|[5-9]\d)/.test(String(S.extOk||""))) return cg?cg.toList(`Gibt es in etron schon: „${h[0].name}“. Was fehlt oder abweicht, zeigt die App mit Haken (Liste geöffnet).`):put({ok:false,msg:`Gibt es in etron schon: „${h[0].name}“ (ID ${h[0].id}, ${h[0].why||"gleiche Nummer/EAN"}). Nichts angelegt.`,link});
      await put({ok:false,done:false,msg:"vergleiche mit etron"}); const uv={...vals,...artUpdNames(vals)}; const d=await etronCall("art_update",{...uv,id:h[0].id,dry:true,hasImg:!!f.img,galN:artGalN(uv)});
      const P={exist:{id:+h[0].id,name:h[0].name},vals,img:f.img||"",miss:[],t:Date.now(),respNew:f.respNew||null}; (ART.autoPend=ART.autoPend||{})[url]=P;
      /* vb-v319 (Tommy, 10.12.): Kategorien/GPSR mit den etron-Werten vorausfüllen; nur leere Felder bekommen den Vorschlag. Abweichungs-Haken dafür entfallen (Änderung über die Auswahl) */
      const C=d.cur||{}, hasC=!!C.categ, hasP=(C.pub||[]).length>0, hasR=!!(C.resp&&C.resp.id);
      /* vb-v355: steht der Lieferant als GPSR, die Seite nennt aber einen anderen Hersteller → ändern bzw. neu anlegen anbieten (vorangehakt) */ const badR=hasR&&!!f.respReq&&artRespIsSup(C.resp.id,f.respReq);
      if(hasR&&!badR){ P.respNew=null; f.respNew=null; f.respSim=[]; } await firmsP; const pv0=artAutoPv(vals,f); if(hasR&&!pv0.resps.some(x=>+x.id===+C.resp.id)) pv0.resps=[{id:+C.resp.id,name:C.resp.name||"ID "+C.resp.id},...pv0.resps];
      if(hasC) pv0.categ=String(C.categ); if(hasP){ pv0.pub=String(C.pub[0]); pv0.pub2=C.pub[1]?String(C.pub[1]):""; } if(hasR&&!badR) pv0.resp=String(C.resp.id);
      const dropK=k=>(k==="categ"&&hasC)||((k==="pub"||k==="pubx")&&hasP)||(k==="resp"&&hasR&&!badR);
      return put({ok:false,done:true,preview:{...pv0,exists:{id:+h[0].id,name:String(h[0].name||""),why:h[0].why||"",link},opts:(d.opts||[]).filter(o=>!dropK(o.k)).map(o=>({k:o.k,lab:o.lab,cur:o.cur,neu:o.neu,def:!!o.def||(o.k==="resp"&&badR)})),skip:(d.skip||[]).filter(x=>!/keine gewählt/.test(x)).slice(0,4)},msg:"Gibt es schon: bitte Abweichungen anhaken und „Übernehmen“ klicken."}); }
    // Prüfung vor dem Anlegen (Tommy, 30.11.): Kategorien auf der Lieferantenseite zeigen, dort korrigieren, dann „Jetzt anlegen“
    const P={vals,img:f.img||"",miss,t:Date.now(),respNew:f.respNew||null}; if(it.confirm||!pvOk){ /* Erweiterung vor 1.25 kann das Prüffeld nicht zeigen: direkt anlegen */ artAutoApply(P,it);
      /* vb-v355: Prüffeld von vorher (App neu geladen) mit Haken „Hersteller neu anlegen“ → trotzdem anlegen */ if(it.respNew&&P.respNew&&!P.vals.resp&&!artCatMiss(P.vals).length){ try{ await put({ok:false,done:false,msg:"lege Hersteller an"}); const r=await artRespMake(P.respNew); P.vals.resp=String(r.id); P.vals.respName=r.name; P.respNew=null; }catch(e){ return put({ok:false,msg:"Hersteller konnte nicht als Firma angelegt werden: "+String(e.message||e).slice(0,160)+". Bitte im Prüffeld eine Firma wählen."}); } } const km=pvOk?[...artCatMiss(P.vals),...artRespMiss(P,it)]:[]; if(km.length){ (ART.autoPend=ART.autoPend||{})[url]=P; return put({ok:false,msg:`Es fehlt: ${km.join(", ")}. Bitte im Prüffeld wählen und nochmal „In etron anlegen“ klicken.`}); } return await artAutoCreate(url,P,put); }
    (ART.autoPend=ART.autoPend||{})[url]=P; await firmsP;
    return put({ok:false,done:true,preview:{...artAutoPv(vals,f),miss:miss.slice(0,8)},msg:"Bitte Kategorien prüfen und dann „Jetzt anlegen“ klicken."}); }
  catch(e){ return put({ok:false,msg:"Fehler: "+String(e.message||e).slice(0,200)+" Bitte in etron prüfen, ob der Artikel trotzdem angelegt wurde."}); }
  finally{ ART.f=saved; } }
// Pflicht-Kategorien beim Neuanlegen von der Lieferantenseite (vb-v313): Produktkategorie, Webshop-Kategorie (wenn das Feld in etron zugeordnet ist)
const artCatMiss = v => [!v.categ&&"Produktkategorie",artMap().pub&&!v.pub&&"Webshop-Kategorie"].filter(Boolean);
// Daten fürs Prüffeld; GPSR-Auswahl (Tommy, 08.12.): bisher verwendete Verantwortliche (vb.respmap) + Vorschlag
const artAutoPv = (vals,f) => { const R=new Map(); for(const v of Object.values(artRespMap())) if(v&&v.id) R.set(+v.id,String(v.name||"ID "+v.id)); for(const v of f.respSim||[]) if(v&&v.id) R.set(+v.id,String(v.name||"ID "+v.id)); if(artExt154()) for(const v of ART.firms?.items||[]) if(v&&v.id&&(!R.has(+v.id)||/^(ID \d+)?$/.test(R.get(+v.id)))) R.set(+v.id,String(v.name)); if(vals.resp) R.set(+vals.resp,String(vals.respName||f.respName||R.get(+vals.resp)||"ID "+vals.resp));
  return {name:vals.name,categ:String(vals.categ||""),pub:String(f.pub||""),pub2:String(f.pub2||""),publish:!!vals.publish,oos:!!vals.oos,oosOk:betaOk()&&!!artMap().oos,vk:vals.vk,ek:vals.ek,img:!!f.img,imgUrl:/^https:\/\//.test(String(f.img||""))?f.img:"",resp:String(vals.resp||""),maker:String(f.maker||""),resps:[...R].map(([id,name])=>({id,name})).sort((a,b)=>a.name.localeCompare(b.name,"de")).slice(0,3000),
  /* vb-v315 (Tommy, 10.12.): Galerie-Bilder im Prüffeld zeigen, falsche mit ✕ herausnehmen (wie artGalleryB64: höchstens 9) */ respNew:f.respNew?artMfrLine(f.respNew).slice(0,300):"",respSim:(f.respSim||[]).map(x=>+x.id),hints:(f.hints||[]).slice(0,4).map(String),gal:(Array.isArray(vals.imgs)?vals.imgs.slice(1,10):[]).filter(u=>/^https:\/\//.test(String(u))).map(String)}; };
// vb-v354: Hersteller mit Adresse auf der Seite, aber keine Firma gewählt und kein Haken „neu anlegen“ → nicht anlegen (vorher wurde still der Lieferant eingetragen)
const artRespMiss = (P,it) => P.vals.respReq&&!P.vals.resp&&!(it.respNew&&P.respNew)?[`Verantwortliche Person (GPSR) für „${P.vals.respReq}“ (Firma wählen oder Haken „Hersteller neu in etron anlegen“ setzen)`]:[];
const artAutoApply = (P,it) => { if(typeof it.imgData==="string"&&/^data:image\//.test(it.imgData)) P.img=it.imgData; else if(it.noImg){ P.img=""; P.vals={...P.vals,imgs:null}; } if(Array.isArray(it.galKeep)&&Array.isArray(P.vals.imgs)&&P.vals.imgs.length>1){ const keep=new Set(it.galKeep.map(String)), g=P.vals.imgs.slice(1).filter(u=>keep.has(String(u))); P.vals={...P.vals,imgs:g.length?[P.vals.imgs[0],...g]:null}; }
  if(typeof it.nameFix==="string"&&it.nameFix.trim()) P.vals.name=it.nameFix.trim().slice(0,200); if(it.publish!=null) P.vals.publish=!!it.publish; if(it.oos!=null) P.vals.oos=!!it.oos&&betaOk(); if(it.categ!=null) P.vals.categ=it.categ?String(it.categ):""; if(it.resp!=null){ P.vals.resp=it.resp?String(it.resp):""; P.vals.respName=String(Object.values(artRespMap()).find(v=>v&&+v.id===+it.resp&&v.name)?.name||(ART.firms?.items||[]).find(v=>+v.id===+it.resp)?.name||""); }
  /* Auswahl je Hersteller merken (Tommy, 08.12.) */ const mk=P.vals.maker; if(mk){ if(P.vals.categ) artCatRemember(mk,P.vals.categ); if(P.vals.resp) artRespRemember("",mk,P.vals.resp,P.vals.respName,P.vals.supplier); } if(it.pub!=null||it.pub2!=null){ const c=String(P.vals.pub||"").split(","), p1=it.pub!=null?String(it.pub||""):c[0]||"", p2=it.pub2!=null?String(it.pub2||""):c[1]||""; P.vals.pub=[p1,p2].filter(Boolean).filter((x,i,a)=>a.indexOf(x)===i).join(","); } };
// Vorhandenen Artikel von der Händlerseite aus ergänzen: nur die angehakten Punkte (it.pick); geänderte Kategorie/Webshop/GPSR gelten als angehakt
async function artAutoUpdate(url,P,it,put){ const v=P.vals; try{ await put({ok:false,done:false,msg:"übernehme"});
    const pick=new Set((Array.isArray(it.pick)?it.pick:[]).map(String)); if(artGalN(v)<1) pick.delete("gal"); /* alle Galerie-Bilder abgewählt: Galerie in etron nicht anfassen */ const uv={...v,...artUpdNames(v)};
    const img=pick.has("img")&&P.img?await artImage(P.img):null, gallery=pick.has("gal")?await artGalleryB64(v.imgs):[];
    const d=await etronCall("art_update",{...uv,id:P.exist.id,pick:[...pick],hasImg:!!P.img,...(img?{image:img}:{}),...(gallery.length?{gallery}:{})});
    /* vb-v316: Grund nennen statt nur „Bild: nicht ladbar“ */ const sk=(d.skip||[]).map(x=>/^Bild: nicht ladbar$/.test(x)&&ART.imgErr?"Bild: "+ART.imgErr:x);
    return put({ok:true,msg:`✓ „${P.exist.name}“ ergänzt: ${d.changes?.join(", ")||"nichts geändert"}${sk.length?` (nicht: ${sk.join(" · ")})`:""}.`,link:d.link||""}); }
  catch(e){ return put({ok:false,msg:"Fehler beim Ergänzen: "+String(e.message||e).slice(0,200)}); } }
async function artAutoCreate(url,P,put){ const {vals,miss}=P; try{
    await put({ok:false,done:false,msg:"lege an"}); const img=P.img?await artImage(P.img):null; const res=await artCreate(vals,img);
    if(!res.id) return put({ok:false,msg:"etron hat keine Artikel-ID zurückgegeben. Bitte in etron prüfen, nicht nochmal klicken."});
    dlog("INFO",`Direkt angelegt: ID ${res.id}`);
    const vt=vals.vk!=null&&vals.ek!=null?(()=>{ const net=vals.vk/1.2, m=net-vals.ek; return `, Marge ${String(r2(m)).replace(".",",")} € (${Math.round(m/net*100)} %)`; })():"";
    const cn=(ART.lists?.cat||[]).find(x=>String(x.id)===String(vals.categ))?.name||"", pn=String(vals.pub||"").split(",").map(id=>(ART.lists?.pub||[]).find(x=>String(x.id)===id)?.name).filter(Boolean).join(" + ");
    return put({ok:true,msg:`✓ In etron angelegt: „${vals.name}“ (ID ${res.id}${res.code?", Art.-Nr. "+res.code:""}), VK ${String(vals.vk).replace(".",",")} €${vt}${img?`, mit Bild${res.galN?` + ${res.galN} Galeriebilder`:""}`:P.img?`, ohne Bild (${ART.imgErr||"nicht ladbar"})`:", ohne Bild (keins auf der Seite gefunden)"}${cn?", Kategorie "+cn:""}${P.respMade?`, Verantwortliche Person „${P.respMade.name}“${P.respMade.existed?"":" (als Firma neu angelegt)"}`:""}${pn?", Webshop "+pn:", ohne Webshop-Kategorie"}${vals.publish?", veröffentlicht":", nicht veröffentlicht"}${vals.oos?", Verkauf auch wenn nicht vorrätig":""}${miss.length?". Ohne: "+miss.join(", "):""}.${artAttrNote(res)}`,link:res.link||""}); }
  catch(e){ return put({ok:false,msg:"Fehler: "+String(e.message||e).slice(0,200)+" Bitte in etron prüfen, ob der Artikel trotzdem angelegt wurde."}); } }
// Blackfire-Suche (Erweiterung 1.13): erst EAN, dann Lieferanten-Nr.; Treffer mit passender EAN/Nr. bevorzugen
async function artBfFind(r){ const ext=String(S.extOk||""); if(ext&&ext!=="true"&&!/^1\.(1[3-9]|[2-9]\d)/.test(ext)) throw new Error("Für die Blackfire-Suche braucht es Erweiterung 1.13.");
  const cache=(ART.bfQ=ART.bfQ||{}), base=location.hostname==="localhost"?"http://127.0.0.1:8792/bf/":"";
  const ask=async q=>{ if(cache[q]) return cache[q]; const o=await extSend({type:"bffind",q,base}); if(o?.error) throw new Error(o.error); if(o?.login) throw new Error("Bei Blackfire nicht angemeldet. Bitte in Chrome bei blackfire.eu einloggen und nochmal klicken."); return cache[q]=o; };
  for(const q of [r.ean,r.supcode].filter(Boolean)){ const o=await ask(String(q)); const H=o.hits||[]; if(!H.length) continue;
    const hit=H.find(h=>h.no===String(q)||new RegExp("\\b"+String(q).replace(/[^A-Za-z0-9-]/g,"")+"\\b","i").test(h.info))||(H.length===1?H[0]:null); if(hit) return hit.url; }
  return ""; }
// Attribute nach dem Anlegen: gesetzt / fehlende Werte (nur Hinweis, Tommy 30.11.)
const artAttrNote = r => (r&&r.attrSet?` Attribute gesetzt: ${r.attrSet}.`:"")+(r&&r.attrMiss&&r.attrMiss.length?` Nicht gesetzt (bitte in etron ergänzen): ${r.attrMiss.join("; ")}.`:"");
// Hinweis-Text nach dem Lesen einer Asmodee-Seite
function artAsmNote(o,f){ const A=o.attrs||[]; return ` ${A.length?`<b>Attribute:</b> ${A.map(x=>esc(x.a+" "+x.v)).join(", ")} (werden nur beim Neuanlegen gesetzt).`:"Keine Spieldauer/Spieleranzahl/Alter gefunden."}${o.disc===0?" <b>Kein Rabatt</b> auf der Seite angegeben (0 %).":""}${!f.resp?" Verantwortliche Person: keine gefunden, es wird der Lieferant eingetragen.":""}${o.gpsrName&&!f.resp?` (GPSR: ${esc(o.gpsrName)})`:""}`; }
// Asmodee-Suche (Erweiterung 1.22): erst EAN, dann Artikelnummer (SKU)
async function artAsmFind(r){ const ext=String(S.extOk||""); if(ext&&ext!=="true"&&!/^1\.(2[2-9]|[3-9]\d)/.test(ext)) throw new Error("Für die Asmodee-Suche braucht es Erweiterung 1.22.");
  const cache=(ART.asmQ=ART.asmQ||{}), base=location.hostname==="localhost"?"http://127.0.0.1:8792/asm/":"";
  const ask=async q=>{ if(cache[q]) return cache[q]; const o=await extSend({type:"asmfind",q,base}); if(o?.error) throw new Error(o.error); if(o?.login) throw new Error("Bei Asmodee nicht angemeldet. Bitte in Chrome bei retail.asmodee.de einloggen und nochmal klicken."); return cache[q]=o; };
  for(const q of [r.ean,r.supcode].filter(Boolean)){ const o=await ask(String(q)); const H=o.hits||[]; if(!H.length) continue; if(o.direct) return H[0].url;
    const hit=H.find(h=>new RegExp("\\b"+String(q).replace(/[^A-Za-z0-9-]/g,"")+"\\b","i").test(h.info))||(H.length===1?H[0]:null); if(hit) return hit.url; }
  return ""; }
// Asmodee-Vorgaben (Tommy, 30.11.): Produktkategorie „Brettspiele LCG“, Webshop „Brettspiele“; nur für Spiele (Spieleranzahl o. ä. angegeben), Zubehör (z. B. Gamegenic) und TCG behalten die normale Zuordnung
// Games-Workshop-Kategorien nie für Asmodee (Tommy, 30.11.: „Der Herr der Ringe: Duell um Mittelerde“ landete bei GW Middle-earth)
const ASM_NOGW = /games\s*workshop|warhammer|middle-?earth|tabletop/i, artAsmPubFix = id => { const x=(ART.lists?.pub||[]).find(p=>String(p.id)===String(id)); return x&&ASM_NOGW.test(x.name)?"":id; };
// Zweite Webshop-Kategorie (Tommy, 30.11.): z. B. Riftbound-Sleeves → „Standard Sleeves“ + „Riftbound“. Nur wenn die erste kein Spiel nennt, das Spiel aber im Namen steht.
function artAutoPub2(name, p1){ const L=ART.lists?.pub||[], nm=artAlias(String(name||"")); if(!L.length||!p1) return ""; const x1=L.find(x=>String(x.id)===String(p1)); if(!x1) return "";
  const G=ART_GAMES.filter(g=>g.test(nm)&&!/workshop/.test(g.source)); if(!G.length||G.some(g=>g.test(x1.name))) return "";
  const C=L.filter(x=>G.some(g=>g.test(x.name))&&String(x.id)!==String(p1)); if(!C.length) return ""; C.sort((a,b)=>String(a.name).split("/").length-String(b.name).split("/").length||String(a.name).length-String(b.name).length); return String(C[0].id); }
// Vorschlag für die Auswahl am Knopf (nur nach Name/Seite); was dort gewählt ist, wird beim Anlegen verwendet
function artPubGuess(url,name){ name=String(name||""); let p=artAutoPub(name); if(isAsm(url)){ p=artAsmPubFix(p); if(!ART_TYPES.some(([re])=>re.test(name))){ const a=artAsmCateg(name,true); if(a&&a.pub) p=a.pub; } } return p; }
function artAsmCateg(name,board){ if(!board||ART_GAMES.some(g=>!g.test("games workshop")&&g.test(String(name||"")))) return null; const c=(ART.lists?.cat||[]).find(x=>/brettspiele\s*lcg/i.test(x.name)), p=(ART.lists?.pub||[]).find(x=>/^\s*brettspiele\s*$/i.test(String(x.name).split("/").pop()))||(ART.lists?.pub||[]).find(x=>/brettspiel/i.test(x.name));
  return {categ:c?String(c.id):"",pub:p?String(p.id):""}; }
// Verantwortliche Person: GPSR-Reiter, sonst gemerkt je Verlag, sonst (leer =) Lieferant
async function artAsmResp(o,name){ if(o.gpsrName){ try{ const q=o.gpsrName.replace(/\b(gmbh|ag|ltd|inc|s\.?a\.?s?|b\.?v\.?|kg|co\.?|& co)\b\.?/gi,"").replace(/[,.]/g," ").trim().split(/\s+/).slice(0,3).join(" "); const it=(await etronCall("art_sup_search",{q})).items||[];
      const h=it.find(x=>norm(x.name).startsWith(norm(q)))||it[0]; if(h) return {id:h.id,name:h.name,via:"GPSR"}; }catch(e){} }
  const rp=await artRespFor(name,o.maker); return rp?{...rp,via:o.maker?"Verlag":"Marke"}:null; }
// Cubegolem-Suche über die Erweiterung (1.9): erst EAN, dann Name; bester Treffer nach Namens-Wörtern
async function artCubeFind(r){ const ext=String(S.extOk||""); if(ext&&ext!=="true"&&!/^1\.(1[1-9]|[2-9]\d)/.test(ext)) throw new Error("Für die Cubegolem-Suche braucht es Erweiterung 1.11.");
  const words=x=>norm(String(x||"").replace(/^MTG\s*-\s*/i,"").replace(/\s-\s(DE|EN)$/i,"")).split(/[^a-z0-9äöüß]+/).filter(w=>w.length>2);
  const want=words(r.name), lang=(r.lang||"").toLowerCase(), cache=(ART.cubeQ=ART.cubeQ||{});
  const ask=async q=>{ if(cache[q]) return cache[q]; const o=await extSend({type:"cubefind",q,url:localStorage.getItem("vb.cubesearch")||""}); if(o?.error) throw new Error(o.error); if(o?.login) throw new Error("Bei Cubegolem nicht angemeldet. Bitte in Chrome bei cubegolem.si einloggen und nochmal klicken."); return cache[q]=o; };
  const pick=o=>{ if(!o?.hits?.length) return ""; if(o.direct) return o.hits[0].url;
  // Treffer nach Namens-Wörtern bewerten; die Such-Seite enthält auch Empfehlungen (base), die echten Treffer können aber auch dort stehen (neue Produkte)
  const setW=words(ART.L?.setName||"").filter(w=>w.length>3), need=Math.max(2,Math.ceil(want.length*0.6));
  let best=null, bs=-1; for(const h of o.hits){ const hw=new Set(words(decodeURIComponent(h.url.split("/product/")[1]||"").replace(/-/g," ")+" "+h.title)); let sc=want.filter(w=>hw.has(w)).length; if(setW.length&&!setW.some(w=>hw.has(w))) sc-=5; const tw=want.filter(w=>!setW.includes(w)&&w!=="the"); if(tw.length&&tw.filter(w=>hw.has(w)).length<Math.max(1,Math.ceil(tw.length*0.5))) sc-=5; for(const x of ["collector","prerelease","commander","premium","bundle","draft","display","secret","jumpstart"]) if(hw.has(x)&&!want.includes(x)) sc-=3; if(!h.base) sc+=0.7; if(lang&&hw.has(lang)) sc+=0.5; h.sc=sc; if(sc>bs){ bs=sc; best=h; } }
  return best&&bs>=need?best.url:""; };
  // erst per EAN; passt dort nichts (nur Empfehlungen), noch per Name suchen (Tommy, 29.11.)
  return pick(await ask(r.wotcEan||r.ean)) || pick(await ask(words(r.name).filter(w=>w!=="the").join(" "))); }
// Was beim Anlegen fehlen würde (Tommy, 28.11.: bei allen fehlenden Daten warnen)
function artMissing(v, hasImg){ return [!v.name&&"Name",!v.categ&&"Produktkategorie",artMap().pub&&!v.pub&&"Onlineshop-Kategorie",!v.ean&&!artNoEan(v.name)&&"EAN",!v.supplier&&"Lieferant",!v.supcode&&"Lieferanten-Nr.",
  v.vk==null&&"Verkaufspreis",v.ek==null&&v.ekList==null&&"Einkaufspreis",!v.tax&&"Steuer",!hasImg&&"Bild",!v.desc&&"Langtext",String(v.name||"").length>100&&`Name zu lang (${String(v.name).length}/100 Zeichen, Anybill)`].filter(Boolean); }
function artVals(f){ const vk=priceOf(f.vk), ekList=priceOf(f.ekList), disc=priceOf(f.disc); let ek=priceOf(f.ek); if(ek==null&&ekList!=null) ek=r2(ekList*(1-(disc||0)/100));
  return { ...(parseInt(f.minQty,10)>1?{minQty:parseInt(f.minQty,10)}:{}), ...(f.note?{note:String(f.note).slice(0,300)}:{}), ...(f.imgOn!==false&&Array.isArray(f.imgs)&&f.imgs.length>1?{imgs:f.imgs.slice(0,12)}:{}), name:String(f.name||"").trim(), code:String(f.code||"").trim(), ean:String(f.ean||"").replace(/\D/g,""), supcode:String(f.supcode||"").trim(), mfr:String(f.mfrNo||"").trim(), vk, ek, ekList, disc, desc:String(f.desc||"").trim(),
  imgReplace:!!ART.f.imgRepl&&can("fix"), supRepl:!!ART.supRepl&&can("fix"), publish:!!ART.f.publish, oos:!!ART.f.oos&&betaOk(), supplier:ART.f.supplier||"", resp:ART.f.resp||"", respName:ART.f.respName||"", maker:String(f.maker||"").trim(), categ:ART.f.categ==="auto"?artCategFor(f.name||"",f.maker):(ART.f.categ||""), tax:ART.f.tax||"", pos:ART.f.pos||"", pub:[ART.f.pub,ART.f.pub2].filter(Boolean).filter((x,i,a)=>a.indexOf(x)===i).join(","), type:ART.f.type||"product", attrs:Array.isArray(f.attrs)?f.attrs:[], map:artMap() }; }
function artMapHtml(){ const M=artMap(), R=ART.ref;
  return `<details class="fold" ${M.herst&&M.pub&&M.desc&&M.resp?"":"open"} style="margin-top:10px"><summary><b>Feld-Erkennung</b> <span class="muted">${["herst","pub","desc","resp"].filter(k=>M[k]).length} von 4 Feldern zugeordnet</span></summary>
    <p class="muted">Einmalig: die etron-Artikel-ID oder Lieferanten-Nr. eines fertig angelegten heo-Artikels eintragen (z. B. PCI14745). Die App liest diesen Artikel und erkennt, in welchen etron-Feldern Herstellercode, Onlineshop-Kategorie, Langtext, verantwortliche Person und Rabatt stehen.</p>
    <div class="row" style="gap:6px"><input id="art-refq" placeholder="z. B. PCI14745" style="max-width:220px"><button type="button" class="sm" id="art-ref">Erkennen</button></div>
    ${R?`<p class="${R.err?"bad":"ok"}">${esc(R.err||`Gelesen: „${R.name}“`)}</p>`:""}
    <div class="form">${[["herst","Herstellercode (= Lieferanten-Art.-Nr.)"],["pub","Onlineshop-Kategorie"],["desc","Langtext"],["resp","Verantwortliche Person (= Lieferant)"]].map(([k,l])=>`<label>${l}<input data-amap="${k}" value="${esc(M[k]||"")}" placeholder="nicht erkannt" class="mono">${ART.lists?.auto?.labels?.[k]&&M[k]===ART.lists.auto[k]?`<span class="muted">in etron: „${esc(ART.lists.auto.labels[k])}“</span>`:""}</label>`).join("")}
      <label class="row" style="gap:8px"><input type="checkbox" data-amap="disc" ${M.disc?"checked":""}> Einkauf mit Listenpreis + Rabatt % (sonst nur Nettopreis)</label></div>
    ${R?.fields?.length?`<details><summary>Alle gelesenen Felder</summary><table>${R.fields.map(([k,x])=>`<tr><td class="mono">${esc(k)}</td><td>${esc(x)}</td></tr>`).join("")}</table></details>`:""}</details>`; }
// Neues App-Produkt (oder vorhandenes gleichen Namens ohne etron-Verknüpfung) mit dem etron-Artikel verknüpfen
async function artAppProduct(name, r, vk, extra={}){ const ex=Object.values(S.products).find(x=>x.name.toLowerCase()===name.toLowerCase());
  const link={etronArtId:String(r.id),cleanKeep:true,...(r.code?{articleNo:r.code}:{}),...(vk!=null?{etronPrice:vk}:{})};
  if(ex){ if(ex.etronArtId&&String(ex.etronArtId)!==String(r.id)) return {id:ex.id,note:"App-Produkt gleichen Namens ist schon mit einem anderen etron-Artikel verknüpft, nicht geändert"};
    await write("products",ex.id,{...link,...(ex.price==null&&vk!=null?{price:vk}:{}),...(extra.supplierOrdered!=null&&ex.supplierOrdered==null?{supplierOrdered:extra.supplierOrdered}:{})}); return {id:ex.id,note:"mit vorhandenem App-Produkt verknüpft"}; }
  const id="p-"+name.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,50)+"-"+Date.now().toString(36).slice(-4);
  await write("products",id,{name,group:name.split("|")[0].trim(),variant:(name.split("|")[1]||"").trim(),release:extra.release||"",unit:"",game:extra.game||ART.f.game||NO_GAME,...link,...(vk!=null?{price:vk}:{}),received:null,supplierOrdered:extra.supplierOrdered??null,supplierConfirmed:null,archived:false},"set");
  return {id,note:"App-Produkt angelegt"}; }
async function artSetRead(q){ try{ const r=await etronCall("art_bom_ref",{q}); const base=ART.ebase||"";
    if(r.bom){ store("vb.artset",JSON.stringify({q,type:r.type,name:r.name,qty:r.qty,lines:r.lines,kind:r.kind||{}})); return `<span class="ok">✓ ${esc(r.name)}: Stückliste Typ „${["phantom","bundle"].includes(r.type)?"Set":esc(r.type)}“, ${r.lines.map(l=>`${l.qty} × ${esc(l.name)}`).join(", ")||"ohne Bestandteile"}.</span> So werden neue Displays angelegt.`; }
    if(r.none) return `<span class="bad">${esc(r.name)} hat in etron keine Stückliste.</span> Dann ist das Set dort anders aufgebaut. Bitte „Diagnose kopieren“ und mir schicken.`;
    return `<span class="bad">Stücklisten nicht lesbar: ${esc(r.err)}</span>${r.set?.length?` Mögliche Set-Felder: ${esc(r.set.join("; "))}`:""} Bitte „Diagnose kopieren“ und mir schicken.`; }
  catch(e){ return `<span class="bad">✗ ${esc(e.message||e)}</span>`; } }
// Booster zum Display anlegen (oder vorhandenen per EAN nehmen) und das Display als Set daraus aufbauen
async function artBoosterSet(vals, disp, img, o){ const f=ART.f; o=o||{n:f.dispN,name:f.bName,ean:f.bEan,vk:f.bVk}; const n=parseInt(o.n,10); if(!(n>1)) return " Booster nicht angelegt: Anzahl Booster fehlt.";
  const bv={...vals, imgs:null, zgal:null, name:String(o.name||"").trim()||artBoosterName(vals.name), ean:artBoosterEan(o.ean,vals.ean), code:"", mfr:"",
    /* vb-v332 (Tommy 11.12., Naruto: „Einkauf nicht ausgefüllt“): Einheit bekommt die Einkaufszeile des Displays (gleicher Lieferant + Lieferanten-Nr., Listenpreis ÷ N, gleicher Rabatt, Mindestmenge N); vorher ohne Lieferant und mit dem Herstellercode des Displays */
    supcode:vals.supcode||"", ekList:vals.ekList!=null?r2(vals.ekList/n):null, disc:vals.disc??null, minQty:n, noHerst:true,
    ek:vals.ek!=null?r2(vals.ek/n):null, vk:priceOf(o.vk)??(vals.vk!=null?vkRound(r2(vals.vk/n)):null), supplier:vals.supplier||"" };
  let bid=o.id||null, msg=o.id?` Booster: ${esc(bv.name)} (ID ${o.id}).`:"";
  try{ if(!bid&&bv.ean){ const [d]=await artDupes([{...bv,supcode:""}]); /* vb-v332: nur über EAN, sonst träfe die Lieferanten-Nr. das eben angelegte Display */ const h=artHard(d)[0]; if(h){ bid=h.id; msg=` Booster gab es schon (${esc(h.name)}, ID ${h.id}${artLink(h.id)}).`; } }
    if(!bid){ const b=await artCreate(bv,null); bid=b.id; msg=` Booster angelegt: <a href="${esc(b.link||"")}" target="_blank" rel="noopener">„${esc(bv.name)}“</a> (ID ${b.id}, EK ${bv.ek??"-"}, VK ${bv.vk??"-"}${bv.ean?", EAN "+bv.ean:", ohne EAN"}).`; } }
  catch(e){ return ` <span class="bad">Booster nicht angelegt: ${esc(e.message||e)}</span>`; }
  let R=artSetRef(), why=""; if(!R?.type||!R.kind){ why=await artSetRead(String(R?.q||"2113000084647")); R=artSetRef(); }
  if(!R?.type) return msg+` <span class="bad">Set nicht angelegt: Der Set-Aufbau konnte nicht aus etron gelesen werden (${String(why).replace(/<[^>]+>/g,"").slice(0,200)}). Bitte das Display in etron von Hand als Set aus ${n} Boostern einrichten und mir „Diagnose kopieren“ schicken.</span>`;
  try{ const s=await etronCall("art_bom",{tmpl:disp.tmpl,comp:bid,qty:n,type:R.type,kind:R.kind||{}}); return msg+(s.existed?` Das Display hatte schon eine Stückliste.`:` ✓ Display ist jetzt ein Set aus ${n} × Booster.`)+(s.kindSet?` Produktart: ${esc(s.kindSet)}.`:""); }
  catch(e){ return msg+` <span class="bad">Set nicht angelegt: ${esc(e.message||e)}</span>`; } }
// Galerie (Tommy, 07.12.): vals.imgs = alle Bildadressen des Lieferanten, [0] ist das Hauptbild, der Rest kommt als Zusatzbilder in die Webshop-Galerie
async function artCreate(vals, img){ if(!vals.name) throw new Error("Name fehlt"); if(artDeckNoN(vals.name)) throw new Error(ART_DECKNON_MSG); if(artNoEan(vals.name)) vals={...vals,ean:""}; const {imgs,zgal,...v}=vals; let gallery=img?await artGalleryB64(imgs):[];
  if(img&&Array.isArray(zgal)&&zgal.length){ gallery=[]; for(const i of zgal.slice(0,9)){ const b=await zipB64(i); if(b) gallery.push(b); } } /* vb-v325: Galerie aus dem Bilder-ZIP (Ravensburger) */
  return await etronCall("art_create",{...v,...(img?{image:img}:{}),...(gallery.length?{gallery}:{})}); }
async function artGalleryB64(urls){ const L=(Array.isArray(urls)?urls:[]).slice(1,10), out=[], e0=ART.imgErr, t0=ART.imgType; for(const u of L){ try{ const b=await artImage(u); if(b) out.push(b); }catch(e){} } ART.imgErr=e0; ART.imgType=t0; return out; }
const artGalN = v => Math.max(0,(Array.isArray(v?.imgs)?v.imgs.length:0)-1);
// Werte einer Listenzeile für etron (Anlegen und Ergänzen)
const artRowVals = r => ({...artVals({}),pub:[r.pub,r.pub2].filter(Boolean).join(","),deName:r.deName||"",deField:r.deField||"",categ:r.categ||"",name:r.name,code:r.code||"",ean:r.ean||"",supcode:r.supcode||"",mfr:r.mfrNo||"",vk:r.vk??null,ek:r.ek??null,ekList:r.ekList??null,disc:r.disc??null,desc:r.desc||"",
  ...(r.tax?{tax:r.tax}:{}),...(r.minQty>1?{minQty:r.minQty}:{}),...(r.note?{note:String(r.note).slice(0,300)}:{}),...(r.relShort?{short:String(r.relShort).slice(0,200)}:{}),...(r.zimg==null&&ART.f.imgOn!==false&&Array.isArray(r.imgs)&&r.imgs.length>1?{imgs:r.imgs.slice(0,12)}:{})});
// Displays mit Decks/Boxen ohne Varianten = Einzelstück (Name ohne „Display (4 Decks)“, ohne EAN, EK/VK ÷ N, Mindestmenge N) – gleich wie beim Anlegen
const artPackVals = (v,unitVk) => { const pn=artPackN(v.name); return pn>1?{...v,name:artVarBase(v.name),ean:"",ek:v.ek!=null?r2(v.ek/pn):null,ekList:v.ekList!=null?r2(v.ekList/pn):null,vk:unitVk?v.vk??null:v.vk!=null?vkRound(r2(v.vk/pn)):null,minQty:pn}:v; }; /* vb-v334: Liste (unitVk) = VK pro Stück wie eingetragen; Formular = Display-UVP ÷ N wie bisher */
// Namen für die Vorschau beim Ergänzen (etron kennt nur IDs)
const artUpdNames = v => { const nm=(l,x)=>String(((ART.lists?.[l]||[]).concat(l==="sup"?ART.supX||[]:[])).find(y=>String(y.id)===String(x))?.name||""); return {supName:nm("sup",v.supplier),categName:nm("cat",v.categ),pubNames:String(v.pub||"").split(",").filter(Boolean).map(x=>nm("pub",x)).filter(Boolean)}; };
// Optionen beim Ergänzen: je Feld ein Haken; leere Felder vorangehakt, Abweichungen nicht (Tommy, 07.12.: bei Abweichungen immer fragen)
// Liste „noch nicht auf den Lieferanten umgestellt“ + Excel (Tommy, 08.12.: alles auf Cubegolem.de umstellen)
const artSupName = () => { const id=+ART.f.supplier; const h=(ART.lists?.sup||[]).concat(ART.supX||[]).find(x=>+x.id===id); return h?.name||"Lieferant"; };
function artSwitchHtml(L){ const W=L.sw||{}, sn=artSupName(), R=W.rows||[];
  return `<details ${L.sw?"open":""} style="margin-top:8px"><summary><b>Noch nicht auf ${esc(sn)} umgestellt</b> <span class="muted">(etron-Artikel ohne Einkaufszeile ${esc(sn)})</span></summary>
    <div class="row" style="gap:8px;flex-wrap:wrap;align-items:center;margin:6px 0"><label>Abgrenzen nach <select id="artl-swmode"><option value="categ" ${W.mode!=="sup"?"selected":""}>Produktkategorie (Marke) der Artikel in der Liste</option><option value="sup" ${W.mode==="sup"?"selected":""}>bisherigem Lieferanten der Artikel in der Liste</option></select></label>
      <button type="button" id="artl-swgo" ${W.busy?"disabled":""}>${W.busy?"… lese etron":"Liste erstellen"}</button>${R.length?`<button type="button" id="artl-swxl">Als Excel</button>`:""}</div>
    ${W.err?`<div class="note bad">${esc(W.err)}</div>`:""}${W.rows?`<p class="muted">${R.length} von ${W.total} Artikeln ohne ${esc(sn)} · ${W.mode==="sup"?"Lieferant":"Kategorie"}: ${esc((W.by||[]).join(", ")||"–")} · davon in der geladenen Liste: ${R.filter(r=>r.inList).length}, nicht im Sortiment (nicht in der Liste): ${R.filter(r=>!r.inList).length}</p>
    ${R.length?`<div style="max-height:360px;overflow:auto"><table><tr><th>Name</th><th>Art.-Nr.</th><th>EAN</th><th>Kategorie</th><th>Lager</th><th>Lieferant(en)</th><th>Lief.-Nr.</th><th>In der Liste</th></tr>${R.map(r=>`<tr><td>${esc(r.name)}</td><td>${esc(r.code)}</td><td>${esc(r.ean)}</td><td>${esc(r.categ)}</td><td>${esc(String(r.stock))}</td><td>${esc(r.sups||"–")}</td><td>${esc(r.supcodes)}</td><td>${r.inList?"ja":`<span class="bad">nein</span>`}</td></tr>`).join("")}</table></div>`:""}`:""}</details>`; }
async function artSwitchRun(L){ const pids=[...new Set(L.rows.map(r=>artHard(r.dup)[0]?.id).filter(Boolean))]; L.sw={...(L.sw||{}),busy:true,err:"",rows:null}; drawArtList();
  try{ const r=await etronCall("art_switch_list",{supplier:ART.f.supplier,pids,mode:L.sw.mode||"categ"}); L.sw={...L.sw,busy:false,rows:r.rows||[],by:r.by||[],total:r.total||0}; }
  catch(e){ L.sw={...L.sw,busy:false,err:"Liste nicht lesbar: "+(e.message||e)}; } drawArtList(); }
async function artSwitchXlsx(L){ await loadXlsx(); const sn=artSupName(), R=L.sw?.rows||[];
  const A=[["Name","Art.-Nr.","EAN","Produktkategorie","Lager","Lieferant(en)","Lief.-Nr.",`In der ${sn}-Liste`]].concat(R.map(r=>[r.name,r.code,r.ean,r.categ,r.stock===""?"":+r.stock,r.sups,r.supcodes,r.inList?"ja":"nein"]));
  const ws=XLSX.utils.aoa_to_sheet(A); ws["!cols"]=[{wch:60},{wch:14},{wch:15},{wch:30},{wch:8},{wch:40},{wch:16},{wch:12}]; const wb=XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb,ws,"Nicht umgestellt");
  XLSX.writeFile(wb,`Nicht-umgestellt-${sn.replace(/[^A-Za-z0-9]+/g,"-").slice(0,30)}-${new Date().toISOString().slice(0,10)}.xlsx`); }
// „Bei allen anhaken“ (Tommy, 08.12.: ganze Marke auf einen Lieferanten umstellen, inkl. Texte und Bilder)
const ART_PICK_ALL=[["Name",k=>k==="name"],["Barcode",k=>k==="ean"],["Herstellercode",k=>k==="herst"],["Produktkategorie",k=>k==="categ"],["Onlineshop-Kat. dazu",k=>k==="pub"],["Onlineshop-Kat. ersetzen",k=>k==="pubx"],["GPSR-Person",k=>k==="resp"],["Verkaufspreis",k=>k==="vk"],["Kosten",k=>k==="cost"],["Notiz",k=>k==="note"],["Veröffentlichen",k=>k==="publ"],["Verkauf fortsetzen",k=>k==="oos"],["Lieferant",k=>k==="suprepl"||k==="sup"||/^sup_/.test(k)],["Hauptlieferant",k=>k==="main"],["Langtext",k=>k==="desc"],["Hauptbild",k=>k==="img"],["Galerie",k=>k==="gal"],["Nachbestellregel",k=>k==="opr"]];
function artPickAllHtml(rows){ /* vb-v306 (Tommy, 08.12.): Knopf zeigt den Zustand: grün ✓ = bei allen angehakt, rot ✗ = bei keinem, gelb = teilweise; Klick schaltet um */
  const B=ART_PICK_ALL.map(([lab,f],j)=>{ const R=rows.filter(r=>!r.upDone&&r.upd?.some(o=>f(o.k))); if(!R.length) return ""; const c=R.filter(r=>r.upd.filter(o=>f(o.k)).every(o=>r.pick?.has(o.k))).length, all=c===R.length, none=!R.some(r=>r.upd.some(o=>f(o.k)&&r.pick?.has(o.k)));
    const st=all?"background:#1a7f37;color:#fff;border-color:#1a7f37":none?"background:#b42318;color:#fff;border-color:#b42318":"background:#d4a017;color:#000;border-color:#d4a017";
    return `<button type="button" data-artpall="${j}|${all?0:1}" style="${st}" title="${all?"wird bei allen übernommen – Klick: bei keinem":none?"wird bei keinem übernommen – Klick: bei allen":"nur teilweise angehakt – Klick: bei allen"}">${all?"✓ ":none?"✗ ":""}${esc(lab)} ${c}/${R.length}</button>`; }).join("");
  return B?`<span class="row" style="gap:4px;flex-wrap:wrap;align-items:center"><span class="muted">Bei allen (grün = wird übernommen, rot = nicht):</span>${B}</span>`:""; }
function artOptHtml(O,pick,attr,i){ if(!O?.length) return ""; return `<div style="margin-top:4px">${O.map(o=>`<label style="display:block;font-size:13px;margin:2px 0"><input type="checkbox" data-${attr}="${esc(String(i))}|${esc(o.k)}" ${pick?.has(o.k)?"checked":""}> <b${/abweichend|ersetzen/.test(o.lab)?' class="bad"':""}>${esc(o.lab)}</b>${o.cur||o.neu?`: ${o.cur?`<span class="muted">${esc(o.cur)}</span> → `:""}${esc(o.neu)}`:""}</label>`).join("")}</div>`; }

function bindSupFix(){ const g=k=>$("#fix-"+k)?.value||""; const rd=()=>{ ART.fix={...(ART.fix||{}),from:g("from"),to:g("to"),since:g("since")}; };
  ["from","to","since"].forEach(k=>{ const e=$("#fix-"+k); if(e) e.onchange=()=>{ rd(); ART.fix.items=null; ART.fix.msg=""; }; });
  const fd=$("#fix-find"); if(fd) fd.onclick=async()=>{ rd(); ART.fix.err=""; ART.fix.msg=""; fd.disabled=true; try{ const r=await etronCall("art_supfix",{from:ART.fix.from,to:ART.fix.to,since:ART.fix.since,dry:true}); ART.fix.items=r.items; }catch(e){ ART.fix.err=String(e.message||e); ART.fix.items=null; } render(); };
  app.querySelectorAll("[data-fixi]").forEach(cb=>cb.onchange=()=>{ ART.fix.items[+cb.dataset.fixi].off=!cb.checked; render(); });
  const go=$("#fix-go"); if(go) go.onclick=async()=>{ const ids=ART.fix.items.filter(x=>!x.skip&&!x.off).map(x=>x.id); if(!ids.length) return; if(go.dataset.ok!=="1"){ go.dataset.ok="1"; go.textContent=`Wirklich ${ids.length} Artikel auf den richtigen Lieferanten umstellen? Nochmal klicken`; return; }
    go.disabled=true; try{ const r=await etronCall("art_supfix",{from:ART.fix.from,to:ART.fix.to,since:ART.fix.since,ids,map:artMap()}); ART.fix.msg=`✓ ${r.n} Artikel umgestellt.`; ART.fix.items=null; }catch(e){ ART.fix.err=String(e.message||e); } render(); }; }
function bindTaxFix(){ const sd=$("#taxfix-since"); if(sd) sd.onchange=()=>{ ART.taxfix={since:sd.value}; };
  const fd=$("#taxfix-find"); if(fd) fd.onclick=async()=>{ ART.taxfix={since:$("#taxfix-since").value}; fd.disabled=true; fd.textContent="… sucht";
    try{ const r=await etronCall("tax_fix_list",{since:ART.taxfix.since}); const R=r.rows||[]; const cnt={}; for(const x of R) cnt[x.byId]=(cnt[x.byId]||0)+1; const top=Object.entries(cnt).sort((a,b)=>b[1]-a[1])[0]?.[0];
      // vorausgewählt: wer die meisten dieser Artikel angelegt hat (vermutlich der App-Zugang); andere bitte selbst prüfen
      ART.taxfix.rows=R.map(x=>({...x,on:String(x.byId)===String(top)})); ART.taxfix.msg=R.length?`${R.length} Artikel gefunden. Vorausgewählt sind die von „${esc(R.find(x=>String(x.byId)===String(top))?.by||"?")}“ angelegten.`:""; }
    catch(e){ ART.taxfix.err=String(e.message||e); } render(); };
  app.querySelectorAll("[data-taxfix]").forEach(cb=>cb.onchange=()=>{ ART.taxfix.rows[+cb.dataset.taxfix].on=cb.checked; ART.taxfix.ask=false; render(); });
  const all=$("#taxfix-all"); if(all) all.onchange=()=>{ ART.taxfix.rows.forEach(r=>{ if(!r.done) r.on=all.checked; }); render(); };
  const go=$("#taxfix-go"); if(go) go.onclick=async()=>{ const sel=ART.taxfix.rows.filter(r=>r.on&&!r.done); if(!sel.length) return; if(!ART.taxfix.ask){ ART.taxfix.ask=true; render(); return toast(`Bei ${sel.length} Artikeln die Kundensteuer umstellen: bitte zum Bestätigen noch einmal klicken.`,6000); } ART.taxfix.ask=false; go.disabled=true; let ok=0, sk=0;
    try{ for(let i=0;i<sel.length;i+=50){ const part=sel.slice(i,i+50); go.textContent=`… ${i} von ${sel.length}`; const r=await etronCall("tax_fix_apply",{items:part.map(x=>({tid:x.tid,old:x.old,nw:x.nw}))});
        for(const o of r.out||[]){ const x=part.find(y=>y.tid===o.tid); if(!x) continue; x.on=false; if(o.ok){ x.done=true; x.st='<span class="ok">✓ umgestellt</span>'; ok++; } else { x.st=`<span class="muted">${esc(o.skip||o.err||"")}</span>`; sk++; } } } }
    catch(e){ ART.taxfix.err=String(e.message||e); }
    ART.taxfix.msg=`✓ ${ok} Artikel umgestellt${sk?`, ${sk} übersprungen`:""}.`; dlog("INFO",`Steuer-Korrektur: ${ok} umgestellt, ${sk} übersprungen`); render(); }; }
function bindSetFix(){ const sd=$("#sfix-since"); if(sd) sd.onchange=()=>{ ART.sfix={...(ART.sfix||{}),since:sd.value,items:null,msg:""}; };
  const fd=$("#sfix-find"); if(fd) fd.onclick=async()=>{ ART.sfix={...(ART.sfix||{}),since:$("#sfix-since").value,err:"",msg:""}; fd.disabled=true; try{ const r=await etronCall("art_setfix",{since:ART.sfix.since,dry:true}); ART.sfix.items=r.items; }catch(e){ ART.sfix.err=String(e.message||e); ART.sfix.items=null; } render(); };
  app.querySelectorAll("[data-sfixi]").forEach(cb=>cb.onchange=()=>{ ART.sfix.items[+cb.dataset.sfixi].off=!cb.checked; render(); });
  app.querySelectorAll("[data-sfixn]").forEach(inp=>inp.onchange=()=>{ ART.sfix.items[+inp.dataset.sfixn].n=parseInt(inp.value,10)||0; });
  const go=$("#sfix-go"); if(go) go.onclick=async()=>{ const sel=ART.sfix.items.filter(x=>!x.hasBom&&x.booster&&!x.off); if(!sel.length) return; go.disabled=true; go.textContent="… richte ein";
    let R=artSetRef(); if(!R?.type||!R.kind){ await artSetRead(String(R?.q||"2113000084647")); R=artSetRef(); } if(!R?.type){ ART.sfix.err="Set-Aufbau der Vorlage konnte nicht gelesen werden (Diagnose kopieren und mir schicken)."; return render(); }
    try{ const r=await etronCall("art_setfix",{items:sel.map(x=>({tmpl:x.tmpl,comp:x.booster.id,n:x.n})),type:R.type,kind:R.kind||{}}); const ok=r.out.filter(x=>x.ok).length, bad=r.out.filter(x=>x.err);
      ART.sfix.msg=`<span class="ok">✓ ${ok} Displays als Set eingerichtet${r.out.find(x=>x.kindSet)?` (Produktart: ${esc(r.out.find(x=>x.kindSet).kindSet)})`:""}.</span>${bad.length?` <span class="bad">${bad.length} Fehler: ${esc(bad.map(x=>x.err).join("; "))}</span>`:""}`; ART.sfix.items=null; }catch(e){ ART.sfix.err=String(e.message||e); } render(); }; }
function bindArtikel(){ const f=ART.f; bindSupFix(); bindSetFix(); bindTaxFix();
  if(ART.pendUrl&&$("#art-scr")){ f.url=ART.pendUrl; ART.pendUrl=null; const u=$("#art-url"); if(u) u.value=f.url; setTimeout(()=>{ $("#art-scr")?.click(); $("#art-url")?.scrollIntoView({block:"center"}); },50); } app.querySelectorAll('select[data-af="categ"],select[data-af="pub"]').forEach(x=>artFilterSel(x)); { const asd=$("#art-set"); if(asd) asd.ontoggle=()=>store("vb.artsetopen",asd.open?"1":"0"); }
  { const z=$("#art-ownimg"), fi=$("#art-ownimg-f"); const take=async file=>{ if(!file||!/^image\//.test(file.type)) return; try{ const bmp=await createImageBitmap(file), k=Math.min(1,1600/Math.max(bmp.width,bmp.height)), cv=document.createElement("canvas"); cv.width=Math.round(bmp.width*k); cv.height=Math.round(bmp.height*k); const g=cv.getContext("2d"); g.fillStyle="#fff"; g.fillRect(0,0,cv.width,cv.height); g.drawImage(bmp,0,0,cv.width,cv.height); f.img=cv.toDataURL("image/jpeg",0.9); f.imgOn=true; render(); }catch(e){ toast("Bild konnte nicht gelesen werden."); } };
    if(fi) fi.onchange=()=>take(fi.files&&fi.files[0]); if(z){ z.addEventListener("paste",e=>{ const it=[...(e.clipboardData?.items||[])].find(x=>/^image\//.test(x.type)); if(it){ e.preventDefault(); take(it.getAsFile()); } }); z.addEventListener("dragover",e=>e.preventDefault()); z.addEventListener("drop",e=>{ e.preventDefault(); take(e.dataTransfer?.files?.[0]); }); } }
  app.querySelectorAll("[data-af]").forEach(el=>{ const k=el.dataset.af; const set=()=>{ f[k]=el.type==="checkbox"?el.checked:el.value; if(ART_COMMON.includes(k)) artDefSave({[k]:f[k]}); if(k==="bOn") return render(); if(k==="vars"&&el.dataset.vr!=="1"){ el.dataset.vr="1"; el.addEventListener("change",()=>render()); } if(["code","ean","supcode"].includes(k)){ ART.dup=null; ART.force=false; const d=$("#art-dup"); if(d) d.innerHTML=""; const g=$("#art-go"); if(g) g.textContent="In etron anlegen"; } };
    el.addEventListener(el.tagName==="SELECT"||el.type==="checkbox"?"change":"input", set); if(["vk","ekList","disc","ek"].includes(k)) el.addEventListener("input",()=>{ const m=$("#art-marge"); if(m) m.innerHTML=artMargeTxt(f); }); });
  app.querySelectorAll("[data-amap]").forEach(el=>el.onchange=()=>{ const M=artMap(); M[el.dataset.amap]=el.type==="checkbox"?el.checked:el.value.trim(); const MS=artMapStored(); MS[el.dataset.amap]=M[el.dataset.amap]; store("vb.artmap",JSON.stringify(MS)); if(el.dataset.amap==="pub") render(); });
  $("#art-ref").onclick=async()=>{ const q=$("#art-refq").value.trim(); if(!q) return toast("Bitte eine Artikel-ID oder Lieferanten-Nr. eintragen."); const b=$("#art-ref"); b.disabled=true; b.textContent="… lese";
    try{ const r=await etronCall("art_ref",{q}); ART.ref=r; const M=artMapStored(); for(const k of ["herst","pub","desc","resp"]) if(r[k]) M[k]=r[k]; M.disc=!!r.disc; M.from=r.name; store("vb.artmap",JSON.stringify(M));
      toast(`Erkannt: ${["herst","pub","desc","resp"].filter(k=>r[k]).length} von 4 Feldern${r.disc?", Rabatt":""}.`); ART.lists=null; }
    catch(e){ ART.ref={err:String(e.message||e)}; } render(); };
  const sq=$("#art-sq"), sqb=$("#art-sqb"); sq.onkeydown=e=>{ if(e.key==="Enter"){ e.preventDefault(); sqb.click(); } };
  sqb.onclick=async()=>{ const q=sq.value.trim(); if(q.length<2) return toast("Bitte mindestens 2 Zeichen eingeben."); const out=$("#art-sqr"); out.textContent="… suche";
    try{ const r=await etronCall("art_sup_search",{q}); out.innerHTML=(r.items||[]).length?r.items.map(x=>`<button type="button" class="sm" data-sup="${x.id}" data-n="${esc(x.name)}">${esc(x.name)}</button>`).join(" "):"Keine Firma mit diesem Namen gefunden.";
      out.querySelectorAll("[data-sup]").forEach(b=>b.onclick=()=>{ const x={id:+b.dataset.sup,name:b.dataset.n}; if(!ART.supX.some(y=>y.id===x.id)) ART.supX.push(x); f.supplier=String(x.id); artDefSave({supplier:f.supplier}); render(); }); }
    catch(e){ out.innerHTML=`<span class="bad">${esc(e.message||e)}</span>`; } };
  const rq=$("#art-rq"), rqb=$("#art-rqb"); rq.onkeydown=e=>{ if(e.key==="Enter"){ e.preventDefault(); rqb.click(); } };
  rqb.onclick=async()=>{ const q=rq.value.trim(); if(q.length<2) return toast("Bitte mindestens 2 Zeichen eingeben."); const out=$("#art-rqr"); out.textContent="… suche";
    try{ const r=await etronCall("art_sup_search",{q}); out.innerHTML=(r.items||[]).length?r.items.map(x=>`<button type="button" class="sm" data-resp="${x.id}" data-n="${esc(x.name)}">${esc(x.name)}</button>`).join(" "):"Keine Firma mit diesem Namen gefunden.";
      out.querySelectorAll("[data-resp]").forEach(b=>b.onclick=()=>{ f.resp=String(b.dataset.resp); f.respName=b.dataset.n; artDefSave({resp:f.resp,respName:f.respName}); if(artRespKey(f.name,f.maker)){ artRespRemember(f.name,f.maker,f.resp,f.respName); toast(`Gemerkt: ${artRespKey(f.name,f.maker).key.replace(/^M:/,"")} → ${f.respName}`); } render(); }); }
    catch(e){ out.innerHTML=`<span class="bad">${esc(e.message||e)}</span>`; } };
  $("#art-clr").onclick=()=>{ const keep={}; for(const k of [...ART_COMMON,"app","game"]) keep[k]=f[k]; ART.f=keep; ART.dup=null; ART.force=false; ART.res=""; ART.scrSt=""; ART.wpn=null; ART.setRef=""; const p=S.products[ART.pid]; if(p) Object.assign(ART.f,{name:p.name,code:p.articleNo||""}); render(); };
  $("#art-url").onkeydown=e=>{ if(e.key==="Enter"){ e.preventDefault(); $("#art-scr").click(); } };
  { const au=$("#art-auto"); if(au) au.onchange=async()=>{ store("vb.autocreate",au.checked?"1":"0"); EXTQ.cfg=null; const ext=String(S.extOk||""); if(au.checked&&!/^1\.(1[5-9]|[2-9]\d)/.test(ext)) toast("Dafür braucht es Erweiterung 1.15 (Link oben).",6000); else { await extQueuePoll(); toast(au.checked?"Direkt anlegen ist an.":"Direkt anlegen ist aus, der Knopf öffnet wieder die App."); } }; }
  $("#art-scr").onclick=async()=>{ let url=String(f.url||"").trim();
    // Nummer statt Link (Tommy, 29.11.): EAN/Blackfire-Nr. (nur Ziffern) oder Lieferant Blackfire gewählt → Blackfire-Suche, sonst heo-Nummer
    if(/^[A-Z0-9][A-Z0-9.\-\/]{3,}$/i.test(url)){ const supN=((ART.lists?.sup||[]).concat(ART.supX||[]).find(x=>String(x.id)===String(ART.f.supplier))||{}).name||"";
      if(/asmodee/i.test(supN)){ $("#art-scrst").textContent=ART.scrSt=`… suche ${url} bei Asmodee`; const sb=$("#art-scr"); sb.disabled=true;
        try{ const h=await artAsmFind(/^\d{8,14}$/.test(url)?{ean:url}:{supcode:url.toUpperCase()}); if(!h){ ART.scrSt=`<span class="bad">Bei Asmodee nichts zu „${esc(url)}“ gefunden.</span> Bitte den Link der Produktseite einfügen.`; sb.disabled=false; return render(); } url=h; f.url=h; }
        catch(e){ ART.scrSt=`<span class="bad">✗ ${esc(e.message||e)}</span>`; sb.disabled=false; return render(); } sb.disabled=false; }
      else if(/^\d{3,14}$/.test(url)||/blackfire/i.test(supN)){ $("#art-scrst").textContent=ART.scrSt=`… suche ${url} bei Blackfire`; const sb=$("#art-scr"); sb.disabled=true;
        try{ const h=await artBfFind(/^\d{8,14}$/.test(url)?{ean:url}:{supcode:url}); if(!h){ ART.scrSt=`<span class="bad">Bei Blackfire nichts zu „${esc(url)}“ gefunden.</span> Bitte den Link der Produktseite einfügen.`; sb.disabled=false; return render(); } url=h; f.url=h; }
        catch(e){ ART.scrSt=`<span class="bad">✗ ${esc(e.message||e)}</span>`; sb.disabled=false; return render(); } sb.disabled=false; }
      else url=HEO_URL(url.toUpperCase()); } const cube=isCube(url), bf=isBf(url), asm=isAsm(url), amigo=isAmigo(url), pg=isPg(url), sn=supOfUrl(url); if(!isHeo(url)&&!cube&&!bf&&!asm&&!amigo&&!pg) return toast("Bitte eine heo-Nummer (z. B. UGD011897) oder einen Link von heo.com, cubegolem.si, blackfire.eu, retail.asmodee.de, amigo-webshop.de bzw. b2b.pegasus.de einfügen.");
    const b=$("#art-scr"); b.disabled=true; ART.scrSt=`… ${sn}-Seite wird im Hintergrund geöffnet und gelesen (bis zu 30 Sekunden)`; $("#art-scrst").textContent=ART.scrSt;
    try{ const o=await artScrape(url); const got=[];
      f.imgs=null; for(const k of ["name","ean","supcode","desc","img","release","imgs"]) if(o[k]){ f[k]=o[k]; got.push(k); } f.mfrNo=o.mfrNo||""; if(o.mfrNo) got.push("mfrNo"); f.minQty=o.minQty||""; f.note=o.note||"";
      if(o.vk!=null){ f.vk=String(vkRound(o.vk)).replace(".",","); got.push("vk"); } if(o.ekList!=null){ f.ekList=String(o.ekList).replace(".",","); f.disc=o.disc!=null?String(o.disc).replace(".",","):""; f.ek=""; got.push("ek"); } else if(o.ek!=null){ f.ekList=String(o.ek).replace(".",","); f.ek=""; got.push("ek"); }
      if(pg){ if(!artPickSup(/pegasus/i)) toast("Lieferant „Pegasus Spiele GmbH“ nicht in der Auswahl gefunden, bitte oben suchen.",6000); } else if(bf) artPickSup(/blackfire/i); else if(cube) artPickSup(/cube\s*golem(?!.*deutschland)/i); else if(asm){ if(!artPickSup(/asmodee/i)) toast("Lieferant „Asmodee GmbH“ nicht in der Auswahl gefunden, bitte oben suchen.",6000); } else if(!artPickSup(/\bheo\b/i)&&!ART.f.supplier){ artPickHeo(); if(ART.f.supplier) artDefSave({supplier:ART.f.supplier}); }
      { const ap=artAutoPub(f.name); f.pub=ap||""; ART.pubAuto=ap||""; f.categ=artAutoCateg(f.name)?"auto":""; }
      f.attrs=o.attrs||[]; f.maker=o.maker||""; let rpVia="";
      if(asm){ f.pub=artAsmPubFix(f.pub); ART.pubAuto=f.pub; const ac=artAsmCateg(f.name,o.board); if(ac){ if(ac.categ) f.categ=ac.categ; if(ac.pub){ f.pub=ac.pub; ART.pubAuto=ac.pub; } } f.resp=""; f.respName=""; const rp=await artAsmResp(o,f.name); if(rp){ f.resp=String(rp.id); f.respName=rp.name; rpVia=rp.via; got.push("resp"); } }
      else { const q=pg&&o.mfrAddr?await artRespPlan(f.name,f.maker,o.mfrAddr).catch(()=>null):null; /* Pegasus: Hersteller aus „Produktsicherheit“ genau suchen */ const rp=q?.resp||await artRespFor(f.name,f.maker); if(rp){ f.resp=String(rp.id); f.respName=rp.name; got.push("resp"); } else if(q?.neu) rpVia="fehlt"; }
      const dn=artDispN({...o,url}); f.dispN=dn?String(dn):""; f.dispAsk=!dn&&artIsTcgDisplay(f.name); f.bOn=!!dn||f.dispAsk; /* TCG-Display ohne erkannte Anzahl: Booster + Set vorausgewählt, die App verlangt die Anzahl (Tommy, 30.11.: Riftbound Legacy Booster Display wurde ohne Set angelegt) */ f.bName=dn||f.dispAsk?artBoosterName(f.name):""; f.bEan=""; f.bVk=""; ART.wpn=null; ART.setRef="";
      // VK vom Knopf auf der Lieferantenseite (Tommy, 29.11.); bei Decks usw. ist er je Stück
      if(ART.pendPub){ f.pub=ART.pendPub; ART.pubAuto=""; ART.pendPub=null; } f.pub2=artAutoPub2(f.name,f.pub); ART.pub2Auto=f.pub2;
      if(ART.pendVk){ const pv0=String(ART.pendVk).replace(".",","); if(dn&&artDispUnit(f.name)!=="Booster") f.bVk=pv0; else { f.vk=pv0; const i=got.indexOf("vk"); if(i>=0) got.splice(i,1); got.push("vkBtn"); } ART.pendVk=null; }
      const nm={name:"Name",ean:"EAN",supcode:bf?"Blackfire-Nr.":cube?"Cubegolem-Nr.":asm?"Asmodee-Nr. (SKU)":amigo?"Amigo-Artikelnummer":pg?"Pegasus-Artikelnummer":"heo-Nr.",desc:"Langtext",img:"Bild",release:"Release",resp:`Verantwortliche Person ${esc(f.respName||"")}${rpVia?` (aus ${rpVia})`:""}`,mfrNo:asm?"Herstellercode = SKU":pg?"Herstellercode = Pegasus-Nummer":`Herstellernummer ${esc(o.mfrNo||"")} (wird Herstellercode)`,vk:"Verkaufspreis (UVP, aufgerundet)",vkBtn:"Verkaufspreis (von dir eingetragen)",ek:"Einkaufspreis"};
      ART.scrSt = got.length ? `<span class="ok">✓ Übernommen: ${got.map(k=>nm[k]).join(", ")}.</span> Bitte alles prüfen.${dn?` Display mit ${dn} Boostern erkannt (siehe unten).`:""}${o.ek==null&&o.ekList==null?` Kein Einkaufspreis gefunden (bei ${sn} angemeldet?).`:""}${o.vk==null&&!got.includes("vkBtn")?" Keine UVP gefunden, Verkaufspreis bitte selbst eintragen.":""}${o.staffel?` <b>Staffelrabatt:</b> ${esc(o.staffel)} (übernommen ist der Preis für 1 Stück).`:""}${bf&&!o.ean?" Keine EAN gefunden (Reiter „Specifications“), bitte prüfen.":""}${asm?artAsmNote(o,f):""}${o.minQty?` Mindestmenge im Einkauf: <b>${o.minQty}</b>.`:""}${o.note?` Notiz am Artikel: „${esc(o.note)}“.`:""}${amigo&&!o.desc?" Kein Langtext unter „Packungsinhalt“ (nur Embargo-Hinweise).":""}${amigo&&o.attrs?.length?` <b>Attribute:</b> ${o.attrs.map(x=>esc(x.a+" "+x.v)).join(", ")}.`:""}${pg?`${o.attrs?.length?` <b>Attribute:</b> ${o.attrs.map(x=>esc(x.a+" "+x.v)).join(", ")}.`:""}${o.disc!=null&&!o.pgDiscGuess?` Rabatt laut Seite: <b>${esc(String(o.disc).replace(".",","))} %</b>.`:""}${artPgHints(o).map(h=>` <b class="bad">${esc(h)}</b>`).join("")}${rpVia==="fehlt"&&o.mfrAddr?` Hersteller „${esc(o.mfrAddr.name)}“ gibt es in etron noch nicht als Firma (Knopf auf der Pegasus-Seite legt ihn an, oder oben suchen).`:""}`:""}`
        : `<span class="bad">Auf der Seite wurden keine Artikeldaten gefunden.</span>${o.login?` Bitte in Chrome bei ${sn} anmelden und noch einmal versuchen.`:""}`;
      if(o.pairs.length) ART.scrSt+=` <details><summary>Gelesene Angaben anzeigen</summary><table>${o.pairs.map(([k,x])=>`<tr><td>${esc(k)}</td><td>${esc(x.slice(0,120))}</td></tr>`).join("")}</table></details>`;
      if(bf) ART.bfDiag={url,supcode:o.supcode||"",mfrNo:o.mfrNo||"",ean:o.ean||"",ekList:o.ekList,ekNet:o.ekNet,disc:o.disc,vk:o.vk,staffel:o.staffel||"",release:o.release||"",img:o.img||"",imgs:(ART.lastImgs||[]).slice(0,6),prices:o.textHead||"",spec:o.bfSpec||""};
      ART.dup=null; ART.force=false; }
    catch(e){ ART.scrSt=`<span class="bad">✗ ${esc(e.message||e)}</span>`; }
    render(); };
  const wb=$("#art-wpn"); if(wb) wb.onclick=async()=>{ const url=String(f.wpn||"").trim(); if(!isWpn(url)) return toast("Bitte einen Link von wpn.wizards.com/…/products/… einfügen.");
    wb.disabled=true; wb.textContent="… lese WPN"; try{ const o=await extSend({type:"scrape",url}); if(o?.error) throw new Error(o.error); const list=artWpnEans(o); ART.wpn={list,best:artWpnBest(list,f.bName),url}; if(ART.wpn.best&&!f.bEan) f.bEan=ART.wpn.best; }catch(e){ ART.wpn={err:String(e.message||e),list:[]}; } render(); };
  app.querySelectorAll("[data-wean]").forEach(b=>b.onclick=()=>{ f.bEan=b.dataset.wean; render(); });
  const sr=$("#art-setr"); if(sr) sr.onclick=async()=>{ const q=$("#art-setq").value.trim(); sr.disabled=true; sr.textContent="… lese"; ART.setRef=await artSetRead(q); render(); };
  // „Behalten“ (Tommy, 29.11.): Produkt dauerhaft aus der Aufräumliste nehmen
  app.querySelectorAll("[data-artkeep]").forEach(b=>b.onclick=async()=>{ if(await write("products",b.dataset.artkeep,{cleanKeep:true})){ toast("Bleibt, steht nicht mehr in der Aufräumliste."); render(); } });
  const ca=$("#artc-all"); if(ca) ca.onchange=()=>app.querySelectorAll("[data-artc2]").forEach(c=>c.checked=ca.checked);
  const cg=$("#artc-go"); if(cg) cg.onclick=async()=>{ const ids=[...app.querySelectorAll("[data-artc2]:checked")].map(c=>c.dataset.artc2); if(!ids.length) return toast("Nichts ausgewählt.");
    if(!ART.cleanSure){ ART.cleanSure=true; cg.textContent="Wirklich aus der App entfernen?"; return; } ART.cleanSure=false; let n=0;
    for(const id of ids){ if(Object.values(S.orders).some(o=>o.productId===id)) continue; if(await write("products",id,null,"delete")) n++; }
    toast(`${n} Produkte aus der Vorbestellungs-App entfernt (in etron unverändert).`,5000); render(); };
  if($("#art-diag2")) $("#art-diag2").onclick=()=>$("#art-diag").click();
  $("#art-diag").onclick=async()=>{ const M=artMap(), A=ART.lists?.auto||{}; let SQ="-"; try{ SQ=JSON.stringify(await etronCall("art_seqinfo",{})).slice(0,3000); }catch(e){ SQ="Fehler: "+(e.message||e); }
    const t=[`App ${APP_VERSION}, Erweiterung ${S.extOk}`, `Felder: ${["herst","pub","desc","resp","publ"].map(k=>k+"="+(M[k]||"-")+(A.labels?.[k]?" („"+A.labels[k]+"“)":"")).join(", ")}, Rabatt=${M.disc}`,
      `Auswahl: Onlineshop-Kategorie=${ART.f.pub||"-"} (${(ART.lists?.pub||[]).length} in etron), Kategorie=${ART.f.categ||"-"}, Bild-Haken=${ART.f.imgOn}`,
      `Bild gewählt: ${ART.f.img||"-"}`, `Bild-Fehler: ${ART.imgErr||"-"}, Format: ${ART.imgType||"-"}`, `Bildkandidaten: ${JSON.stringify(ART.lastPick||{})} / ${(ART.lastImgs||[]).join(" | ")||"keine"}`,
      `Display: ${f.dispN||"-"}, Set-Vorlage: ${JSON.stringify(artSetRef())}, Set-Lesen: ${String(ART.setRef||"-").replace(/<[^>]+>/g,"")}, WPN: ${ART.wpn?JSON.stringify({u:ART.wpn.url,e:ART.wpn.err,n:ART.wpn.list.length,c:ART.wpn.list.slice(0,8)}):"-"}`,
      `Onlineshop-Kategorien: ${(ART.lists?.pub||[]).map(x=>x.id+"="+x.name).join(" | ").slice(0,4000)||"-"}`, `Vorschlag für „${ART.f.name||""}“: ${artAutoPub(ART.f.name)||"-"}`,
      `WPN-Reiter: ${JSON.stringify(ART.wpnTabs||null)}`, `Artikelnummern: ${SQ}`,
      `Cubegolem-Suche: ${JSON.stringify(Object.fromEntries(Object.entries(ART.cubeQ||{}).slice(0,12).map(([q,o])=>[q,{n:o.hits?.length||0,via:o.via,tab:o.tab,err:o.err,h:(o.hits||[]).slice(0,4).map(h=>h.url.split("/product/")[1]||h.url)}])))}`,
      `WPN-Set: ${ART.wpnRaw?JSON.stringify(ART.wpnRaw):"-"}`,
      `Letztes Ergänzen: ${ART.upd?JSON.stringify({c:ART.upd.changes||ART.upd.done,s:ART.upd.skip,e:ART.upd.err}):"-"}`, `Listen-Fehler: ${ART.lists?.err||"-"}`].join("\n");
    try{ await navigator.clipboard.writeText(t); toast("Diagnose kopiert. Bitte im Chat einfügen."); }catch(e){ ART.res=`<pre style="white-space:pre-wrap">${esc(t)}</pre>`; render(); } };
  app.querySelectorAll("[data-artupd]").forEach(b=>b.onclick=async()=>{ const id=+b.dataset.artupd; ART.upd={id,busy:"prüfe, was fehlt"}; render();
    try{ const vv=artUpdVals(f); const r=await etronCall("art_update",{...vv,id,dry:true,hasImg:!!(f.img&&f.imgOn),galN:artGalN(vv)}); ART.upd={id,opts:r.opts||[],pick:new Set((r.opts||[]).filter(o=>o.def).map(o=>o.k)),skip:r.skip}; }catch(e){ ART.upd={id,err:String(e.message||e)}; } render(); });
  app.querySelectorAll("[data-artupk]").forEach(c=>c.onchange=()=>{ const k=c.dataset.artupk.split("|")[1]; if(!ART.upd?.pick) return; if(c.checked) ART.upd.pick.add(k); else ART.upd.pick.delete(k); render(); });
  const ug=$("#art-updgo"); if(ug) ug.onclick=async()=>{ const id=ART.upd.id, pick=[...(ART.upd.pick||[])]; ART.upd={id,busy:"übernehme in etron"}; render();
    try{ const vv=artUpdVals(f); const img=pick.includes("img")&&f.img&&f.imgOn?await artImage(f.img):null, gallery=pick.includes("gal")?await artGalleryB64(vv.imgs):[]; const r=await etronCall("art_update",{...vv,id,pick,hasImg:!!(f.img&&f.imgOn),...(img?{image:img}:{}),...(gallery.length?{gallery}:{})}); ART.upd={id,done:r.changes,skip:(r.skip||[]).concat(f.img&&f.imgOn&&!img&&ART.imgErr?["Bild: "+ART.imgErr]:[]),link:r.link}; }
    catch(e){ ART.upd={id,err:String(e.message||e)}; } render(); };
  app.querySelectorAll("[data-artlink]").forEach(b=>b.onclick=async()=>{ const p=S.products[ART.pid]; if(!p) return; const id=b.dataset.artlink;
    if(await write("products",p.id,{etronArtId:String(id),...(b.dataset.code?{articleNo:b.dataset.code}:{})})){ toast("Mit dem vorhandenen etron-Artikel verknüpft"); ART.pid=undefined; location.hash="produkt-"+p.id; } });
  $("#art-go").onclick=async()=>{ if(ART.busy) return; const vals=artVals(f);
    const split=!!(f.dispN&&f.bOn&&artDispUnit(f.name)!=="Booster"), sn=parseInt(f.dispN,10)||0; if(f.bOn&&sn<2) return toast("Bitte eintragen, aus wie vielen Boostern das Display besteht (mindestens 2).",6000);
    if(split&&sn>1) Object.assign(vals,{name:String(f.bName||"").trim()||artBoosterName(vals.name), ean:String(f.bEan||"").replace(/\D/g,""), ekList:vals.ekList!=null?r2(vals.ekList/sn):null, ek:vals.ek!=null?r2(vals.ek/sn):null, vk:priceOf(f.bVk)??(vals.vk!=null?vkRound(r2(vals.vk/sn)):null), minQty:sn}); if(!vals.name) return toast("Bitte einen Namen eintragen.");
    if(vals.ean&&!/^\d{8,14}$/.test(vals.ean)) return toast("Die EAN muss 8 bis 14 Ziffern haben.");
    if(String(f.vk||"").trim()&&vals.vk==null) return toast("Verkaufspreis bitte als Zahl, z. B. 14,99."); if(String(f.ek||"").trim()&&vals.ek==null) return toast("Einkaufspreis bitte als Zahl, z. B. 9,59.");
    // Warnung ohne Produkt- bzw. Onlineshop-Kategorie (Tommy, 28.11.)
    const miss=artMissing(vals, !!(f.img&&f.imgOn));
    if(miss.length&&ART.catWarn!==miss.join()){ ART.catWarn=miss.join(); ART.res=`<div class="note bad"><b>Achtung, es fehlt:</b> ${esc(miss.join(", "))}${!vals.categ&&ART.f.categ==="auto"?" (zur Marke wurde keine Kategorie gefunden)":""}.<br>Bitte ergänzen oder noch einmal auf „In etron anlegen“ klicken, um trotzdem anzulegen.</div>`; return render(); }
    ART.busy=true; const go=$("#art-go"); go.disabled=true; const out=$("#art-res"); out.textContent="… prüfe, ob es den Artikel in etron schon gibt";
    try{
      if(!ART.force){ const [d]=await artDupes([vals]); ART.dup=d; ART.upd=null; if(artHard(d).length){ ART.force=true; ART.res=""; ART.busy=false; return render(); } }
      out.textContent="… lege in etron an"; const img=f.img&&f.imgOn?await artImage(f.img):null;
      const VL=split?artVarList(f):[]; if(VL.length){ const made=[]; for(const [i,x] of VL.entries()){ out.textContent=`… lege Variante ${i+1} von ${VL.length} an`; const rv=await artCreate({...vals,name:artVarName(vals.name,x),ean:""},img); if(!rv.id) throw new Error(`Variante „${x}“: keine Artikel-ID von etron. Bitte in etron prüfen.`); made.push({...rv,name:artVarName(vals.name,x)}); }
        ART.res=`<p class="ok">✓ ${made.length} Varianten in etron angelegt: ${made.map(m=>`<a href="${esc(m.link||"")}" target="_blank" rel="noopener">${esc(m.name)}</a> (ID ${m.id}${m.code?", "+esc(m.code):""})`).join(" · ")}${img?", mit Bild":""}.</p>`; dlog("INFO",`${made.length} Varianten in etron angelegt`);
        const keep={}; for(const k of [...ART_COMMON,"app","game"]) keep[k]=f[k]; ART.f=keep; ART.dup=null; ART.force=false; ART.catWarn=null; ART.busy=false; return render(); }
      const r=await artCreate(vals,img); if(!r.id) throw new Error("etron hat den Artikel angelegt (Vorlage "+r.tmpl+"), aber keine Artikel-ID zurückgegeben. Bitte in etron prüfen.");
      let note=""; const p=S.products[ART.pid];
      if(p){ await write("products",p.id,{etronArtId:String(r.id),...(r.code?{articleNo:r.code}:{}),...(vals.vk!=null?{etronPrice:vals.vk,...(p.price==null?{price:vals.vk}:{})}:{})}); note=` Das Produkt „${esc(p.name)}“ ist jetzt damit verknüpft.`; }
      else if(f.app){ const a=await artAppProduct(vals.name,r,vals.vk,{release:String(f.release||"").trim()}); note=` <a href="#produkt-${esc(a.id)}">${esc(a.note)}</a>.`; }
      if(f.dispN&&f.bOn&&!split){ out.textContent="… lege Booster und Set an"; note+=await artBoosterSet(vals,r,img); }
      ART.res=`<p class="ok">✓ In etron angelegt: <a href="${esc(r.link||"")}" target="_blank" rel="noopener">„${esc(vals.name)}“ in etron öffnen</a> (Artikel-ID ${r.id}${r.code?", Art.-Nr. "+esc(r.code):""}${img?", mit Bild":f.img&&f.imgOn?", "+esc(ART.imgErr||"Bild nicht ladbar"):", kein Bild auf der Lieferanten-Seite gefunden"}).${esc(artAttrNote(r))}${note}${artPreBtn(r.id,r.code,vals.name,vals.vk,f.release)}</p>`;
      dlog("INFO",`Artikel in etron angelegt: ID ${r.id}, Vorlage ${r.tmpl}`);
      const keep={}; for(const k of [...ART_COMMON,"app","game"]) keep[k]=f[k]; ART.f=keep; ART.dup=null; ART.force=false; ART.catWarn=null; }
    catch(e){ ART.res=`<p class="bad">✗ ${esc(e.message||e)}</p>`; }
    ART.busy=false; render(); };
  const fl=$("#art-file"); if(fl) fl.onchange=async e=>{ const file=e.target.files[0]; if(!file) return; try{ let rows;
      if(/\.pdf$/i.test(file.name)){ const t=artTextRows((await pdfLines(await file.arrayBuffer())).join("\n")); if(!t) return toast("In diesem PDF wurden keine Rechnungs- oder Bestellzeilen erkannt."); return artListSet(t.rows,t.kind,file.name); }
      if(/\.(csv|txt)$/i.test(file.name)) rows=parseCsv(await file.text()); else { await loadXlsx(); const wb=XLSX.read(await file.arrayBuffer(),{type:"array",cellDates:true});
        // GW-Liste mit Einzel-EANs für Farben/Sprays/Pinsel (Tommy, 29.11.): wird auf diesem PC gemerkt und bei jeder GW-Liste verwendet
        const em=artGwEanMapRead(wb); if(em){ store("vb.gwean",JSON.stringify(em.map)); let n=0; if(ART.G) for(const r of ART.G.rows){ const e=artGwEanFor(r,em.map); if(e&&r.ean!==e){ r.ean=e; r.checked=false; n++; } } if(ART.G&&n){ ART.G.checked=false; ART.G.compared=false; }
          toast(`${em.n} Einzel-EANs gespeichert${ART.G?`, ${n} Artikel der GW-Liste damit ergänzt. Bitte nochmal „Mit etron abgleichen“.`:". Sie werden bei der nächsten GW-Liste verwendet."}`,8000); render(); return; }
        rows=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{header:1,defval:"",raw:true}); const ws0=wb.Sheets[wb.SheetNames[0]]; if(ws0&&ws0["!ref"]){ const R0=XLSX.utils.decode_range(ws0["!ref"]).s; rows.xlsx={buf:await file.arrayBuffer(),r0:R0.r,c0:R0.c}; } }
      { const cg=cgParse(rows); if(cg) return cgLoad(cg.rows,file.name,!!ART.L?.cg); }
      { const bs=bsParse(rows); if(bs) return bsOpen(bs,file.name); } /* Burst-Artikelliste (Tommy, 08.12.) */
      const ap=artApParse(rows); if(ap){ ART.AP={src:file.name,...ap,all:false}; if(!artPickSup(/asmodee/i)) toast("Bitte oben den Lieferanten Asmodee wählen."); render(); setTimeout(()=>$("#art-ap")?.scrollIntoView({block:"start"}),50); return; }
      const gw=artGwParse(rows); if(gw&&gw.rows.length){ ART.G={src:file.name,xlsx:rows.xlsx||null,ordCol:gw.ordCol,rows:gw.rows,prices:gw.prices,names:false,minMode:"mod1",paintMin:parseInt(store("vb.gwpaintmin")||"1",10)||1,vkCol:gw.prices.includes("GMR")?"GMR":gw.prices[0],ekCol:gw.prices.includes("EUD")?"EUD":gw.prices[1]||gw.prices[0]}; artGwApply(); if(!artPickSup(/games\s*workshop/i)) toast("Bitte oben den Lieferanten Games Workshop wählen (für die Einkaufszeile)."); if(location.hash!=="#gw") location.hash="#gw"; else render(); return; }
      artListLoad(rows, file.name); }catch(err){ toast("Datei nicht lesbar: "+(err.message||err)); } };
  const ws=$("#art-wpnsb"); if(ws) ws.onclick=async()=>{ const url=$("#art-wpnset").value.trim(); if(!isWpn(url)) return toast("Bitte einen Link von wpn.wizards.com/…/products/… einfügen.");
    ws.disabled=true; ART.wpnSt="… WPN-Seite wird im Hintergrund gelesen (bis zu 30 Sekunden)"; $("#art-wpnst").textContent=ART.wpnSt;
    try{ let TB=null, tbErr=""; try{ TB=await extSend({type:"tabs",url}); if(TB?.error) tbErr=TB.error; }catch(e){ tbErr=String(e.message||e); } ART.wpnTabs={err:tbErr||TB?.err||"",mode:TB?.mode||"",tiles:TB?.tiles||[],n:TB?.items?.length||0}; if(TB?.items?.length){ const W=artWpnTabs(TB); ART.wpnRaw={tabs:TB.items.map(x=>({l:x.label,h:x.heads,d:x.dbg,e:(String(x.text).match(/\b[A-Z]{2}\s*:\s*\d{12,13}/g)||[]).slice(0,8)})),h1:TB.h1};
        if(W.rows.length){ ART.wpnSt=`<span class="ok">✓ ${W.rows.length} Produkte (DE/EN) aus ${TB.items.length} Reitern gelesen (${esc(W.set)}).</span> Bitte Namen, EK und VK prüfen, dann „Mit etron abgleichen“.`; artPickSup(/cube\s*golem(?!.*deutschland)/i);
          if(ART.L?.wpn&&ART.L.rows){ const have=new Set(ART.L.rows.map(r=>norm(r.name))); ART.L.rows.push(...W.rows.filter(r=>!have.has(norm(r.name))).map(r=>({...r,st:""}))); ART.L.checked=false; } else { artListSet(W.rows,"WPN-Set",W.set); ART.L.wpn=true; } if(ART.zimgs?.length) zipAssign(ART.L); return render(); } }
      const o=await extSend({type:"scrape",url}); if(o?.error) throw new Error(o.error); ART.wpnRaw={h1:o.h1,url:o.url,n:String(o.text||"").length,head:String(o.text||"").slice(0,6000),links:(o.links||[]).slice(0,60),imgs:(o.imgs||[]).slice(0,10).map(x=>x.alt+" "+x.u)};
      const W=artWpnSet(o); ART.wpnSt=W.rows.length?`<span class="ok">✓ ${W.rows.length} Produkte mit EAN gefunden (${esc(W.set)}).</span> DE und EN sind vorausgewählt. Bitte Namen, EK und VK prüfen, dann „Mit etron abgleichen“.`:`<span class="bad">Auf der WPN-Seite wurden keine EAN gefunden.</span> Bitte „Diagnose kopieren“ und mir schicken.`;
      W.rows=W.rows.filter(r=>r.lang==="DE"||r.lang==="EN"); if(ART.wpnTabs) ART.wpnSt+=` <span class="bad">Die Produkt-Reiter wurden nicht durchgeklickt (${esc(ART.wpnTabs.err||("gefundene Reiter: "+ART.wpnTabs.tiles.length))}). Ist die Erweiterung 1.5 installiert?</span>`;
      if(W.rows.length){ if(!artPickSup(/cube\s*golem(?!.*deutschland)/i)) {}
        // zweiter WPN-Link (z. B. deutsche Seite): neue Zeilen an die vorhandene Liste anhängen statt sie zu ersetzen
        if(ART.L?.wpn&&ART.L.rows){ const have=new Set(ART.L.rows.map(r=>(r.wotcEan||r.ean)+"|"+norm(r.name))); const add=W.rows.filter(r=>!have.has((r.wotcEan||r.ean)+"|"+norm(r.name))); ART.L.rows.push(...add.map(r=>({...r,st:""}))); ART.L.checked=false; ART.wpnSt+=` ${add.length} davon neu zur Liste hinzugefügt.`; if(ART.zimgs?.length) zipAssign(ART.L); return render(); }
        artListSet(W.rows,"WPN-Set",W.set); ART.L.wpn=true; return render(); } }
    catch(e){ ART.wpnSt=`<span class="bad">✗ ${esc(e.message||e)}</span>`; } render(); };
  const pk=$("#art-pok"); if(pk) pk.onclick=()=>{ const t=$("#art-paste").value; if(!t.trim()) return toast("Bitte zuerst die Bestellung in das Feld einfügen.");
    const gw=artGwPaste(t); if(gw&&gw.rows.length){ const P={}; for(const h of gw.prices) P[h]=1; const G0={rows:gw.rows,prices:gw.prices,vkCol:P.GMR?"GMR":gw.prices[0],ekCol:P.EUD?"EUD":gw.prices[1]||gw.prices[0]}; const keep=ART.G; ART.G=G0; artGwApply(); ART.G=keep;
      const bad=gw.rows.filter(r=>r.vk==null||r.ek==null); artPickSup(/games\s*workshop/i); artListSet(artGwListRows(gw.rows),"Games Workshop","eingefügte Zeilen"); $("#art-paste").value="";
      toast(`${gw.rows.length} GW-Zeile(n) übernommen${bad.length?`, bei ${bad.length} fehlt EK oder VK`:""}. Jetzt „Mit etron abgleichen“, dann „Ausgewählte anlegen“.`,7000); return; }
    const x=artTextRows(t); const cg=x?null:cgParse(parseCsv(t)), bs=x||cg?null:bsParse(parseCsv(t)); if(x) artListSet(x.rows,x.kind,"eingefügter Text"); else if(bs) bsOpen(bs,"eingefügter Text"); else if(cg) cgLoad(cg.rows,"eingefügter Text",!!ART.L?.cg); else artListLoad(parseCsv(t),"eingefügter Text"); $("#art-paste").value=""; };
  bindArtList(); bindGw(); bindAp(); bindBs(); bindMkt(); }

// ---- Liste / Bestellung
const ART_COLS = [["url","Link (Lieferanten-Seite)"],["name","Name"],["supcode","Lieferanten-Art.-Nr."],["ean","EAN"],["ek","Einkaufspreis"],["vk","Verkaufspreis"],["qty","Menge"],["release","Release"],["desc","Langtext"]];
const ART_GUESS = { url:/^(link|url|shop.?url|produktseite|lieferanten.?link)/i, name:/bezeichnung|artikelname|^name|produkt|titel|description/i, supcode:/lief|heo|bestell.?nr|artikel.?nr|art\.?.?nr|^sku|item/i, code:/intern|referenz/i, ean:/ean|gtin|barcode|upc/i,
  desc:/langtext|beschreibung|^text$/i, ek:/ek|einkauf|netto|händler|ihr preis|einzelpreis|preis/i, vk:/vk|uvp|verkauf|empf/i, qty:/menge|anzahl|stück|qty|bestellt/i, release:/release|erschein|liefertermin|datum/i };
// heo-Bestellung: „10 von 10  UGD011897  Name…  10,66 €  10,00 %  95,94 €“ (Namen sind gekürzt → Details von der heo-Seite holen)
function artHeoParse(t){ const out=[]; const re=/^\s*(\d+)\s+von\s+(\d+)\s+([A-Z]{2,6}\d{3,}[A-Z0-9-]*)\s+(.+?)\s+(\d{1,3}(?:\.\d{3})*,\d{2})\s*€?\s+(\d{1,3},\d{1,2})\s*%\s+(\d{1,3}(?:\.\d{3})*,\d{2})\s*€?\s*$/;
  for(const line of String(t).split(/\r?\n/)){ const m=line.replace(/\t/g," ").match(re); if(!m) continue; const qty=+m[2]||+m[1], tot=priceOf(m[7]), unit=priceOf(m[5]);
    out.push({supcode:m[3],name:m[4].replace(/\s*[?"“]+$/,"").trim(),short:true,qty,ek:tot!=null&&qty?r2(tot/qty):unit,ekList:unit,disc:priceOf(m[6]),url:HEO_URL(m[3])}); }
  return out; }
// heo-Vorbestellliste (Kundenkonto): „2 / 2  UGD012146  Name  12,00 €“ bzw. „1  BNG032003  Name  (Mitte/Ende März 2027)  36,58 €“; gleiche Art.-Nr. mit mehreren Lieferterminen wird zusammengefasst
function artHeoPreParse(t){ const re=/^\s*(\d{1,4})(?:\s*\/\s*(\d{1,4}))?\s+((?=[A-Z0-9-]*\d)[A-Z]{2,}[A-Z0-9-]{3,})\s+(.+?)\s+(?:\(([^)]*)\)\s+)?(\d{1,3}(?:\.\d{3})*,\d{2})\s*€?\s*$/; const by=new Map();
  for(const line of String(t).split(/\r?\n/)){ const m=line.replace(/\t/g," ").replace(/&amp;/g,"&").match(re); if(!m||/%|€/.test(m[4])) continue; const qty=+(m[2]||m[1])||0, code=m[3];
    const o=by.get(code); if(o){ o.qty+=qty; if(m[5]&&!o.termin.includes(m[5])) o.termin.push(m[5]); continue; }
    by.set(code,{supcode:code,name:m[4].trim(),qty,ek:priceOf(m[6]),termin:m[5]?[m[5]]:[],url:HEO_URL(code)}); }
  return [...by.values()].map(r=>({...r,termin:r.termin.join(", ")})); }
// heo-Rechnung (PDF oder kopierter Text): „1  PCI14745  Name…  2  31,00 €  0,00 %  31,00 €  62,00 €“, Name läuft oft in der nächsten Zeile weiter
function artInvParse(lines){ const P="(\\d{1,3}(?:\\.\\d{3})*,\\d{2})\\s*€";
  const re=new RegExp("^\\s*(\\d{1,3})\\s+([A-Z0-9][A-Z0-9.\\-/]{3,})\\s+(.+?)\\s+(\\d{1,5})\\s+"+P+"\\s+(\\d{1,3},\\d{1,2})\\s*%\\s+"+P+"\\s+"+P+"\\s*$");
  const out=[]; let cur=null;
  for(const raw of lines){ const l=String(raw).replace(/\t/g," "), m=l.match(re);
    if(m){ cur={supcode:m[2],name:m[3].trim(),qty:+m[4],ekList:priceOf(m[5]),disc:priceOf(m[6]),ek:priceOf(m[7]),url:HEO_URL(m[2])}; out.push(cur); continue; }
    const t=l.trim(); if(!cur||!t) continue;
    if(/Herkunftsland|HS-Code|Zwischensumme|Seite \d|Übertrag|€|%|^Pos\.|Rechnung/i.test(t)){ cur=null; continue; }
    if(t.length<80) cur.name=(cur.name+" "+t).replace(/\s+/g," ").trim(); }
  return out; }
// Blackfire Auftragsbestätigung / Rechnung (PDF, Tommy 29.11.): „117578   Warmachine: Dusk House   1   Stück   80.59701   -20%   0   64.48“,
// Name läuft in den nächsten Zeilen weiter; in der Rechnung steht darunter die EAN („810155278410   TCG - Gift …“). Zahlen mit Dezimalpunkt.
const bfNum = v => { const x=parseFloat(String(v||"").replace(/,/g,"")); return isNaN(x)?null:x; };
function artBfParse(lines){ const N="(\\d{1,3}(?:,\\d{3})*(?:\\.\\d{1,6})?)";
  /* vb-v331: Name in der Nummernzeile optional (Naruto-Angebot 11.12.: „118933   5   Stück   7.99   -16%   0   33.56“, Name steht darüber und darunter) */
  const re=new RegExp("^\\s*([A-Z0-9][A-Z0-9.\\-\\/]{1,30})(?:\\s+(.+?))?\\s+(\\d{1,5})\\s+(?:Stück|Stk\\.?|pcs|Piece|PCS|EA)\\s+"+N+"(?:\\s+-\\s*(\\d{1,2}(?:[.,]\\d{1,2})?)\\s*%)?\\s+(\\d{1,2})\\s+"+N+"\\s*$","i");
  const STOP=/^(Subtotal|Total|VAT|Page\s|Order Confirmation|Sales Quote|Invoice|IBAN|COMMERZBANK|Ship-to|Bank\b)/i, HEAD=l=>/\b(Description|Beschreibung)\b/i.test(l)&&/\b(Quantity|Qty|Menge)\b/i.test(l);
  const join=(a,b)=>(/[A-Za-zäöü]-$/.test(a)?a+b:a+" "+b).replace(/\s+/g," ").trim();
  const mk=m=>{ const qty=+m[3], unit=bfNum(m[4]), tot=bfNum(m[7]), disc=m[5]?priceOf(m[5]):null; const r={supcode:m[1],name:String(m[2]||"").trim(),qty,ekList:unit!=null?r2(unit):null,disc,ek:tot!=null&&qty?r2(tot/qty):null,url:"",bf:true}; if(!unit){ r.ekList=null; r.ek=null; } return r; };
  const L=lines.map(raw=>String(raw).replace(/\t/g,"   ")), out=[];
  /* vb-v331: Blackfire-Angebot (Sales Quote) setzt mehrzeilige Namen senkrecht mittig zur Nummernzeile: gleich viele Zeilen darüber wie darunter.
     Erkannt an „Sales Quote“ im Kopf oder an einer Nummernzeile ohne Namensteil. Sonst wie bisher: Name läuft nur nach unten weiter. */
  const mid=L.some(HEAD)&&(L.slice(0,15).some(l=>/^\s*Sales Quote\b/i.test(l))||L.some(l=>{ const m=l.match(re); return m&&!m[2]; }));
  if(mid){ let prev=null, buf=[], on=false; const flush=()=>{ if(prev){ for(const t of buf.slice(0,prev.above)) prev.name=join(prev.name,t); } buf=[]; prev=null; };
    for(const l of L){ const t=l.trim(); if(!t) continue; if(HEAD(t)){ flush(); on=true; continue; } if(!on) continue; const m=l.match(re);
      if(m){ const r=mk(m), head=prev?buf.slice(prev.above):buf; if(prev) for(const x of buf.slice(0,prev.above)) prev.name=join(prev.name,x); r.name=[...head,r.name].filter(Boolean).reduce((a,b)=>a?join(a,b):b,""); r.above=head.length; out.push(r); prev=r; buf=[]; continue; }
      const ean=t.match(/^(\d{8,14})$/); if(ean&&prev&&!prev.ean){ prev.ean=ean[1]; continue; }
      if(/^(Page\s+\d|Seite\s+\d|Sales Quote\b|SR-\d)/i.test(t)) continue; /* Seitenkopf/-fuß zwischen den Positionen */
      if(/\s{3}/.test(t)&&!/\d[.,]\d{2}\b/.test(t)&&!STOP.test(t)&&t.length<=80){ buf.push(t.replace(/\s{3,}/g," ")); continue; } /* von pdf.js geteilte Namenszeile */
      if(/\s{3}/.test(t)||t.length>60){ flush(); if(/^(Subtotal|Total)\b/i.test(t)) on=false; continue; } buf.push(t); }
    flush(); for(const r of out){ delete r.above; if(!r.name){ r.name=""; r.st='<span class="bad">Name nicht erkannt, bitte eintragen</span> '; } } }
  else { let cur=null;
  for(const l of L){ const m=l.match(re);
    if(m){ cur=mk(m); out.push(cur); continue; }
    const t=l.trim(); if(!cur||!t) continue;
    const ean=t.match(/^(\d{8,14})(?:\s{2,}(.*))?$/); if(ean&&!cur.ean){ cur.ean=ean[1]; if(!ean[2]) continue; }
    const rest=ean?String(ean[2]||"").trim():t;
    if(/\s{3}/.test(rest)||STOP.test(rest)||rest.length>60){ cur=null; continue; }
    cur.name=join(cur.name,rest); } }
  return out.filter(r=>r.name||mid).map(r=>({...r,name:cgName(r.name.replace(/\s+-\s*$/,""))})); }
/* vb-v331 (Tommy 11.12.): Bestellliste aus dem Blackfire-Händlerportal kopiert, je Position eigene Zeilen:
   „135792“ / „UP - Frank Frazetta …“ / „€ 13,25“ / „25,00 %“ / „2“ / „Piece“ / „€ 19,87“; Zwischenüberschriften (z. B. „Pre-Order Items“) dazwischen. */
function artBfPortalParse(lines){ const L=lines.map(x=>String(x).replace(/\s+/g," ").trim()).filter(Boolean), out=[], EUR=/^(?:€\s*\d{1,3}(?:\.\d{3})*,\d{2}|\d{1,3}(?:\.\d{3})*,\d{2}\s*€)$/;
  for(let i=0;i+4<L.length;i++){ if(!/^\d{5,8}$/.test(L[i])||!/[A-Za-zäöü]{3}/.test(L[i+1])||!EUR.test(L[i+2])) continue; let j=i+3, disc=null;
    const dm=L[j].match(/^(\d{1,2}(?:,\d{1,2})?)\s*%$/); if(dm){ disc=priceOf(dm[1]); j++; }
    if(!/^\d{1,5}$/.test(L[j]||"")) continue; const qty=+L[j]; j++; if(/^(Piece|Pieces|Stück|Stk\.?|pcs)$/i.test(L[j]||"")) j++;
    const tot=EUR.test(L[j]||"")?priceOf(L[j]):null; if(tot==null) continue; const list=priceOf(L[i+2]);
    out.push({supcode:L[i],name:cgName(L[i+1]),qty,ekList:list,disc,ek:qty?r2(tot/qty):null,url:"",bf:true}); i=j; }
  return out; }
function loadPdfjs(){ return window.pdfjsLib?Promise.resolve():new Promise((ok,no)=>{ const sc=document.createElement("script"); sc.src="vendor/pdfjs/pdf.min.js"; sc.onload=()=>{ window.pdfjsLib.GlobalWorkerOptions.workerSrc="vendor/pdfjs/pdf.worker.min.js"; ok(); }; sc.onerror=()=>no(new Error("PDF-Bibliothek nicht ladbar")); document.head.appendChild(sc); }); }
// PDF nur hier im Browser lesen: Textstücke nach Zeilen (y) und Spalten (x) zusammensetzen
async function pdfLines(buf){ await loadPdfjs(); const doc=await window.pdfjsLib.getDocument({data:buf}).promise; const out=[];
  for(let i=1;i<=doc.numPages;i++){ const tc=await (await doc.getPage(i)).getTextContent(); const rows=[];
    for(const it of tc.items){ if(!it.str||!it.str.trim()) continue; const x=it.transform[4], y=it.transform[5]; let row=rows.find(q=>Math.abs(q.y-y)<2.5); if(!row){ row={y,items:[]}; rows.push(row); } row.items.push({x,s:it.str.trim()}); }
    rows.sort((a,b)=>b.y-a.y); for(const row of rows){ row.items.sort((a,b)=>a.x-b.x); out.push(row.items.map(q=>q.s).join("   ")); } }
  return out; }
function artTextRows(t){ const lines=String(t).split(/\r?\n/);
  // nur heo-Nummern (eine oder mehrere, durch Zeilen, Leerzeichen oder Kommas getrennt)
  const toks=String(t).split(/[\s,;]+/).filter(Boolean); if(toks.length&&toks.length<=300&&toks.every(x=>/^[A-Z]{2,6}[A-Z0-9-]*\d{3,}[A-Z0-9-]*$/i.test(x))) return {rows:[...new Set(toks.map(x=>x.toUpperCase()))].map(c=>({supcode:c,name:"",short:true,url:HEO_URL(c)})),kind:"heo-Nummern"}; { const a=artAsmParse(lines,t); if(a&&a.rows.length) return a; }   if(/blackfire/i.test(t)){ const b=artBfParse(lines); if(b.length) return {rows:b,kind:/Invoice|Rechnung/i.test(t.slice(0,400))?"Blackfire-Rechnung":/Sales Quote|Angebot/i.test(t.slice(0,400))?"Blackfire-Angebot":"Blackfire-Bestellung"}; }
  let rows=artHeoParse(t); if(rows.length) return {rows,kind:"heo-Bestellung"}; rows=artHeoPreParse(t); if(rows.length>=1) return {rows,kind:"heo-Vorbestellung"}; rows=artInvParse(lines); if(rows.length) return {rows,kind:"heo-Rechnung"}; rows=artBfPortalParse(lines); if(rows.length) return {rows,kind:"Blackfire-Bestellung (Portal)"}; return null; }
// Asmodee (Tommy, 30.11.): Sammelrechnung „1 CMYD0003 Turbo-Flitzpiepen 2000 10.09.2026 1 Stk 20,10 20,10 10“ + „abzgl. 11,00 % -2,21“ + „EAN: … VE: 6“;
// Bestellmail: Name, Status, „Artikelnummer: GGS20237“, „6  84,00 €“. EK mit 11 %: 14 % auf der Rechnung = 11 % + 3 % VE-Rabatt (nur Hinweis)
const ASM_CODE=/^[A-Z]{2,6}\d{3,6}[A-Z0-9]*$/;
function artAsmParse(lines,t){ const L=lines.map(l=>String(l).replace(/[\t ]+/g," ").replace(/ {2,}/g," ").trim()), out=[];
  if(/asmodee/i.test(t)&&/Artikelnr/i.test(t)){ const P=/^(\d{1,3}) ([A-Z]{2,6}\d{3,6}[A-Z0-9]*) (.+?) (\d{2}\.\d{2}\.\d{4}) (\d{1,5}) ?Stk\.? (\d{1,5}(?:\.\d{3})*,\d{2})(?: (-?\d{1,6}(?:\.\d{3})*,\d{2}))?/;
    let cur=null; const done=()=>{ if(!cur) return; const d=cur.disc||0; let disc=d, hint=""; if(d>11.001&&d-3>=0){ disc=r2(d-3); hint=`Rechnung ${String(d).replace(".",",")} % (inkl. 3 % VE-Rabatt), EK mit ${String(disc).replace(".",",")} %`; }
      out.push({supcode:cur.code,mfrNo:cur.code,name:cur.name.trim(),ean:cur.ean||"",qty:cur.qty,ekList:cur.p,disc,ek:cur.p!=null?r2(cur.p*(1-disc/100)):null,...(cur.ve>1?{ve:cur.ve}:{}),...(hint?{staffel:hint}:{}),...(cur.p===0?{on:false,st:'<span class="muted">0 € (Promo?), nicht ausgewählt</span> '}:{})}); cur=null; };
    for(const l of L){ const m=l.match(P); if(m){ done(); cur={code:m[2],name:m[3],qty:+m[5],p:priceOf(m[6]),disc:0,ean:"",ve:0}; continue; } if(!cur) continue;
      const dm=l.match(/abzgl\.?\s*(\d{1,2}(?:,\d{1,2})?)\s*%/i); if(dm){ cur.disc=priceOf(dm[1]); const pre=l.slice(0,l.search(/abzgl/i)).trim(); if(/^\(.{2,60}\)$/.test(pre)) cur.name+=" "+pre; continue; }
      const em=l.match(/EAN:?\s*(\d{8,14})/i); if(em){ cur.ean=em[1]; const vm=l.match(/VE:?\s*(\d{1,4})/i); if(vm) cur.ve=+vm[1]; continue; }
      if(/^\(.{2,60}\)$/.test(l)) cur.name+=" "+l; else if(/^(Summe|Gesamtbetrag|Nettobetrag|Zwischensumme|Warenwert)\b/i.test(l)) done(); }
    done(); if(out.length) return {rows:out,kind:"Asmodee-Rechnung"}; }
  // Bestellbestätigung (Mail-Text)
  for(let i=0;i<L.length;i++){ const m=L[i].match(/^Artikelnummer:?\s*([A-Z0-9][A-Z0-9-]{3,20})\b/i); if(!m||!ASM_CODE.test(m[1].toUpperCase())) continue; let name="";
    for(let j=i-1;j>=0&&j>=i-4;j--){ const x=L[j]; if(!x||/verfügbar|vorbestellbar|lieferbar|auf lager|ausverkauft|^status|^\d+\s+\d/i.test(x)) continue; if(/Artikelnummer/i.test(x)) break; name=x; break; }
    let qty=null, tot=null; for(let j=i+1;j<L.length&&j<=i+3;j++){ const q=L[j].match(/^(\d{1,5})\s+(\d{1,6}(?:\.\d{3})*,\d{2})\s*€/); if(q){ qty=+q[1]; tot=priceOf(q[2]); break; } if(/Artikelnummer/i.test(L[j])) break; }
    out.push({supcode:m[1].toUpperCase(),mfrNo:m[1].toUpperCase(),name,qty:qty||1,...(tot!=null&&qty?{ek:r2(tot/qty)}:{}),...(tot===0?{on:false}:{})}); }
  return out.length?{rows:out,kind:"Asmodee-Bestellung"}:null; }
// Games-Workshop-Preisliste (Tommy, 29.11.): Kopfzeile mit „Product Code“, „Qty in Pack“, „GMR“/„EUD“. EK = Händlerpreis ÷ Packungsmenge, VK pro Stück.
function artGwParse(rows){ const hi=rows.slice(0,15).findIndex(r=>r.some(c=>/^ss code$/i.test(String(c||"").trim()))&&r.some(c=>/^qty in pack$/i.test(String(c||"").trim()))); if(hi<0) return null;
  const H=rows[hi].map(c=>String(c||"").trim()), col=re=>H.findIndex(h=>re.test(h)); const C={code:col(/^product code$/i),ss:col(/^ss code$/i),name:col(/^description$/i),qty:col(/^qty in pack$/i),ean:col(/^barcode$/i),sys:col(/^system$/i),race:col(/^race$/i),rel:col(/^release date/i),mod:col(/^module$/i),hs:col(/^commodity code$/i)};
  const prices=H.map((h,i)=>({h,i})).filter(x=>/^[A-Z]{3}$/.test(x.h)&&x.h!=="RSL"); const out=[];
  for(const r of rows.slice(hi+1)){ const ss=String(r[C.ss]??"").trim(), nm=String(r[C.name]??"").trim(); if(!ss||!nm) continue; const qty=Math.max(1,parseInt(r[C.qty],10)||1);
    const pr={}; for(const {h,i} of prices){ const v=typeof r[i]==="number"?r[i]:priceOf(String(r[i]??"")); if(v!=null) pr[h]=v; }
    let rel=r[C.rel]; rel=rel instanceof Date?rel.toISOString().slice(0,10):/^\d{4}-\d{2}-\d{2}/.test(String(rel||""))?String(rel).slice(0,10):"";
    const mod=String(r[C.mod]??"").trim();
    // Farben/Sprays (Qty in Pack > 1): Barcode gehört zur Verpackungseinheit, nicht zum Einzelartikel (Tommy, 29.11.) → nicht verwenden, Abgleich über SS Code
    const ean0=String(r[C.ean]??"").replace(/\D/g,"");
    // Sprache an den SS Code hängen (Tommy, 29.11.: „98-05 DE“ / „98-05 EN“): aus dem Namen, sonst aus dem Product Code (04… DE, 60… EN)
    const pc=String(r[C.code]??"").trim(), lg=/\((deutsch|deu|german|ger)\)|\bdeutsch\b/i.test(nm)?"DE":/\((english|eng)\)|\benglish\b/i.test(nm)?"EN":/^04/.test(pc)?"DE":/^60/.test(pc)?"EN":"", ssL=lg?ss+" "+lg:ss;
    out.push({ri:rows.indexOf(r),ss:ssL,ssBare:ss,lang:lg,pcode:pc,supcode:ssL,nameRaw:nm,name:artGwPaintName(nm,String(r[C.race]??""))||(lg==="EN"?artTitleCase(nm):artGwUmlaut(artTitleCase(nm))),qty,ean:qty>1?"":ean0,eanVE:qty>1?ean0:"",sys:String(r[C.sys]??"").trim(),race:String(r[C.race]??"").trim(),mod:/^(none|null|-)?$/i.test(mod)?"":mod,hs:String(r[C.hs]??"").trim(),release:rel,pr}); }
  const em=artGwEanStored(); if(em) for(const r of out){ const e=artGwEanFor(r,em); if(e){ r.ean=e; r.eanSrc="Einzel-EAN-Liste"; } }
  return {rows:out,prices:prices.map(x=>x.h),ordCol:H.findIndex(h=>/^order$/i.test(h))}; }
// Einzel-EAN-Liste (WH Colour Codes and Barcodes): Pack-SKU / Pack-Code / Pack-Barcode → Einzel-Barcode
/* Farben (Tommy, 29.11.): Farbart bleibt im Namen („B: AVERLAND SUNSET 12ML ROW X6“ → „Base: Averland Sunset“), Größe/Packung fällt weg. Art aus Race („Paint - WH Colour - Base“). */
function artGwPaintName(nm,race){ if(!/^paint\b/i.test(race||"")) return ""; const typ=String(race).split(/\s+-\s+/).pop().trim(); if(!typ||/paint/i.test(typ)) return "";
  let n=String(nm).replace(/^\s*[A-Z]{1,10}\s*:\s*/,"");
  n=n.replace(/\(?\s*\d+\s*-?\s*(pack|pck|pk)\s*\)?/ig,"").replace(/\brow\s*x\s*\d+\b/ig,"").replace(/\(?\s*\d+\s*(ml|g)\s*\)?/ig,"").replace(/\(\s*\)/g,"").replace(/\s{2,}/g," ").trim();
  return n?typ.charAt(0).toUpperCase()+typ.slice(1).toLowerCase()+": "+artTitleCase(n):""; }
function artGwEanMapRead(wb){ const map={}; let n=0, any=false; const dg=v=>String(v??"").replace(/\D/g,"");
  for(const nm of wb.SheetNames){ const R=XLSX.utils.sheet_to_json(wb.Sheets[nm],{header:1,defval:"",raw:false}); const hi=R.slice(0,5).findIndex(r=>r.some(c=>/individual (barcode|code)/i.test(String(c)))); if(hi<0) continue; any=true;
    const H=R[hi].map(c=>String(c).trim()); const ind=H.findIndex(h=>/individual barcode/i.test(h))>=0?H.findIndex(h=>/individual barcode/i.test(h)):H.findIndex(h=>/^barcode$/i.test(h)); if(ind<0) continue;
    const keys=H.map((h,i)=>/pack (sku|code|barcode)/i.test(h)?i:-1).filter(i=>i>=0);
    for(const r of R.slice(hi+1)){ const e=dg(r[ind]); if(!/^\d{8,14}$/.test(e)) continue; let k=0; for(const i of keys){ const v=dg(r[i]); if(v.length>=8){ map[v]=e; k++; } } if(k) n++; } }
  return any?{map,n}:null; }
const artGwEanFor = (r, map) => { if(!map||!(r.qty>1||r.eanVE)) return ""; const dg=v=>String(v??"").replace(/\D/g,""); return map[dg(r.pcode)]||map[dg(r.eanVE)]||""; };
const artGwEanStored = () => { try{ return JSON.parse(store("vb.gwean")||"null"); }catch(e){ return null; } };
// GROSSSCHRIFT der GW-Liste in normale Schreibweise (Tommy, 29.11.); bleibt bearbeitbar
const GW_KEEP=/^(AOS|WH40K|40K|HH|GW|TOW|MESBG|LOTR|NPC|XL|XXL|II|III|IV|VI|VII|VIII|IX|XI|XII|UK|US|EU|DE|EN|FR|IT|ES|PL|RU|CN|JP|D6|D3|MDF|HD|LED|USB)$/;
const GW_SMALL=new Set("of the and in on to a an for with at by from or vs der die das des dem den und von mit für im in auf zu zum zur ein eine einer eines oder".split(" "));
function artTitleCase(t){ let first=true; return String(t||"").toLowerCase().replace(/[A-Za-zÀ-ÿ0-9'’.-]+/g,(w,off,all)=>{ const up=w.toUpperCase(); const prev=all.slice(0,off).trimEnd(); const start=first||/[:(\-–]$/.test(prev); first=false;
    if(/^\d+(ml|g|kg|mm|cm|m)$/i.test(w)) return w.toLowerCase(); if(/^x\d+$/i.test(w)) return w.toLowerCase(); if(GW_KEEP.test(up.replace(/[.]/g,""))||/\d/.test(w)&&/[a-z]/i.test(w)&&w.length<=5) return up; if(!start&&GW_SMALL.has(w)) return w; return w.split("-").map(p=>p?p[0].toUpperCase()+p.slice(1):p).join("-"); }); }
// GW-Liste schreibt deutsche Namen in GROSSSCHRIFT ohne Umlaute („TERMINATORRUSTUNG“, Tommy 30.11.): häufige Wortteile zurückverwandeln (nur eindeutige)
const GW_UML=[["rustung","rüstung"],["trager","träger"],["fuhrer","führer"],["kampfer","kämpfer"],["schutzen","schützen"],["jager","jäger"],["konig","könig"],["lowen","löwen"],["damon","dämon"],["gefahrt","gefährt"],["hauptling","häuptling"],["zerstorer","zerstörer"],["furst","fürst"],["hollen","höllen"],["schadel","schädel"],["flugel","flügel"],["geschutz","geschütz"],["wachter","wächter"],["huter","hüter"],["wurger","würger"],["racher","rächer"],["schlachter","schlächter"],["morder","mörder"],["sturmer","stürmer"],["schwerttrager","schwertträger"],["laufer","läufer"],["reiter",null],["plunder","plünder"],["verwuster","verwüster"],["kampf",null],["schlachtenbruder","schlachtenbrüder"],["vernichtungsfahig","vernichtungsfähig"],["bucher","bücher"],["ubel","übel"],["uber","über"],["kafer","käfer"],["fahig","fähig"],["machtig","mächtig"],["prachtig","prächtig"],["gotter","götter"],["gottlich","göttlich"],["grosse","große"],["gross","groß"],["schlussel","schlüssel"],["dusterer","düsterer"],["duster","düster"],["hohle","höhle"],["schwarzer",null]].filter(x=>x[1]);
function artGwUmlaut(t){ let o=String(t||""); for(const [a,b] of GW_UML) o=o.replace(new RegExp(a,"gi"),m=>m[0]===m[0].toUpperCase()?b[0].toUpperCase()+b.slice(1):b); return o; }
// Buch mit 10 % USt: Zollcode 4901 (gedruckte Bücher) oder die Marge passt mit 10 % viel besser zu ~34 % als mit 20 % (Tommy, 29.11.)
function artGwBook(r){ if(/^4901/.test(r.hs)) return true; if(r.vk==null||r.ek==null||!r.vk) return false; const m=t=>1-r.ek/(r.vk/(1+t)); return Math.abs(m(0.1)-0.34)+0.03<Math.abs(m(0.2)-0.34); }
const artGwMarge = r => r.vk&&r.ek!=null?1-r.ek/(r.vk/(r.book?1.1:1.2)):null;
function artGwApply(){ const G=ART.G; if(!G) return; for(const r of G.rows){ const vk=r.pr[G.vkCol], ekp=r.pr[G.ekCol]; r.vk=vk?r2(vk):null; r.ek=ekp?r2(ekp/r.qty):null; r.book=artGwBook(r); } }
function artGwHtml(){ const G=ART.G; if(!G) return ""; const busy=!!G.busy, hits=G.rows.filter(r=>r.pid), ch=hits.filter(r=>r.pv&&(r.pv.ch.length||r.pv.lineCh.length||r.nmKeep)), sel=ch.filter(r=>r.on!==false&&!r.done&&gwWork(r));
  const f2=x=>x==null?"–":esc(fmtPrice(x));
  return `<div class="panel" style="margin-top:10px"><h3>2. Daten abgleichen <span class="muted" style="font-weight:normal">(${G.rows.length} Artikel aus ${esc(G.src||"der Liste")})</span></h3>
    <p class="muted">„Mit etron abgleichen“ klicken. Danach kannst du Preise übernehmen, fehlende Artikel anlegen und Bilder holen.</p>${can("preis")?"":`<p class="note">Verkaufs- und Einkaufspreise vorhandener Artikel werden hier nicht geändert: dafür fehlt das Recht „Preise ändern“. Namen, Codes, EAN und Mindestbestand gehen.</p>`}
    <details class="gwsec"><summary>Einstellungen für Preise, Module und Mindestbestand</summary>
    <div class="form"><label>Verkaufspreis pro Stück aus Spalte<select id="gw-vk">${G.prices.map(h=>`<option ${h===G.vkCol?"selected":""}>${h}</option>`).join("")}</select></label>
      <label>Einkaufspreis pro Packung aus Spalte<select id="gw-ek">${G.prices.map(h=>`<option ${h===G.ekCol?"selected":""}>${h}</option>`).join("")}</select></label></div>
    <p class="muted">EK pro Stück = Spalte ${esc(G.ekCol)} ÷ „Qty in Pack“ (z. B. Farben ×6). Beispiel: ${(()=>{ const r=G.rows.find(x=>x.qty>1)||G.rows[0]; return r?`${esc(r.name)}: ${G.ekCol} ${f2(r.pr[G.ekCol])} ÷ ${r.qty} = EK ${f2(r.ek)}, VK ${f2(r.vk)}`:""; })()}. Lieferant für die Einkaufszeile: der oben gewählte (${esc((ART.lists?.sup||[]).concat(ART.supX||[]).find(x=>String(x.id)===String(ART.f.supplier))?.name||"keiner")}).</p>
    ${(()=>{ const cnt={}; for(const r of G.rows) if(r.mod) cnt[r.mod]=(cnt[r.mod]||0)+1; const ks=Object.keys(cnt).sort(); if(!ks.length) return ""; const sel=artGwModSel();
      return `<div class="row" style="gap:10px;flex-wrap:wrap;align-items:center"><b>Immer lagernd (Module):</b>${ks.map(k=>`<label class="row" style="gap:4px"><input type="checkbox" data-gwmod="${esc(k)}" ${!sel||sel.includes(k)?"checked":""}> ${esc(k)} <span class="muted">(${cnt[k]})</span></label>`).join("")}<span class="muted">Nur diese gelten als Module-Artikel (Vorauswahl, Nachbestellregel, Mindestbestand). Wird gemerkt.</span></div>`; })()}
    ${artGwEnHtml()}
    <div class="row" style="gap:14px;flex-wrap:wrap"><label class="row" style="gap:6px"><input type="checkbox" id="gw-names" ${G.names?"checked":""}> Namen aus der Liste übernehmen</label>
      <label>Mindestbestand <select id="gw-minm"><option value="mod1" ${G.minMode==="mod1"?"selected":""}>Module-Artikel = 1, ohne Modul: Regel archivieren</option><option value="mod" ${G.minMode==="mod"?"selected":""}>Module-Artikel = Qty in Pack, ohne Modul: archivieren</option><option value="all" ${G.minMode==="all"?"selected":""}>alle = Qty in Pack</option><option value="" ${!G.minMode?"selected":""}>nicht ändern</option></select></label>
      ${G.minMode?`<label class="row" style="gap:6px"><input type="checkbox" id="gw-air" ${artGwAirOn()?"checked":""}> Air-Farben einbeziehen <span class="muted">(aus: Air bekommt keinen Mindestbestand, Regel wird archiviert)</span></label>`:""}
      ${(()=>{ const M=artGwNoMinMap(), ks=Object.keys(M); return `<details class="gwsec" style="flex-basis:100%"><summary>Nie Mindestbestand: <b>${ks.length}</b> Artikel <span class="muted">(für diese legt die App nie eine Nachbestellregel an, gilt auf allen PCs)</span></summary>${ks.length?`<div class="tablebox scroll" style="max-height:40vh"><table><thead><tr><th>SS Code</th><th>Artikel</th><th></th></tr></thead><tbody>${ks.sort((a,b)=>String(M[a].ss).localeCompare(String(M[b].ss))).map(k=>`<tr><td class="mono">${esc(M[k].ss||"")}</td><td>${esc(M[k].name||"")}${artLink(+k)}</td><td><button type="button" class="sm" data-gwnmdel="${esc(k)}">entfernen</button></td></tr>`).join("")}</tbody></table></div>`:`<p class="muted">Noch leer. Nach „Preise vergleichen“ kannst du Artikel ohne Regel hier eintragen.</p>`}</details>`; })()}
      ${G.minMode==="mod1"?`<label>Farben (Paint) Mindestbestand <input id="gw-pmin" value="${esc(String(G.paintMin||1))}" inputmode="numeric" style="width:4em"></label>`:""}
      <span class="muted">Nachbestellregel mit Route „Einkaufen“ und bevorzugtem Lieferanten (oben gewählt).</span></div></details>
    <div class="row"><button type="button" id="gw-chk" ${busy?"disabled":""}>Mit etron abgleichen</button><button type="button" id="gw-pv" ${busy||!G.checked||!hits.length?"disabled":""}>Preise vergleichen (${hits.length})</button><button type="button" class="pri" id="gw-go" ${busy||!G.compared||!sel.length?"disabled":""}>Preise übernehmen (${sel.length})</button><button type="button" id="gw-img" ${busy||!G.checked||!hits.length?"disabled":""} title="Holt das neueste JPG aus dem GW-Trade-Portal (Ressourcen → Bilder und Logos). Fehlende Bilder werden ergänzt; vorhandene nur ersetzt, wenn sie anders aussehen als das neueste GW-Bild.">Bilder abgleichen</button>${(()=>{ const n=Object.keys(artGwImgDone()).length; return n?`<button type="button" class="sm" id="gw-imgreset" ${busy?"disabled":""} title="Bilder-Abgleich merkt sich erledigte Artikel und macht beim nächsten Klick dort weiter. Hiermit wieder alle prüfen.">Bilder von vorne (${n} erledigt)</button>`:""; })()}<select id="gw-imgm" title="Veraltet = das Bild in etron sieht anders aus als das neueste GW-Bild"><option value="all" ${G.imgMode!=="miss"?"selected":""}>fehlende ergänzen + veraltete ersetzen</option><option value="miss" ${G.imgMode==="miss"?"selected":""}>nur fehlende ergänzen</option></select>${busy?`<button type="button" id="gw-stop">Anhalten</button>`:""}<button type="button" id="gw-x" ${busy?"disabled":""}>Verwerfen</button></div>
    <p>${G.st||""}</p>
    ${paStatusHtml(G.xl,"gw-xl")}${G.checked&&!busy?`<p><button type="button" class="sm" id="gw-xlnow" title="Speichert den aktuellen Stand (geänderte Preise, Code/EAN geändert, weggefallen, neu im Sortiment) als Excel in der Dropbox, ohne etwas in etron zu ändern">Änderungsliste jetzt als Excel archivieren</button></p>`:""}${G.checked?`<p class="muted">In etron gefunden: <b>${hits.length}</b> · nicht gefunden: ${G.rows.filter(r=>r.checked&&!r.pid&&!r.amb).length} · mehrdeutig (übersprungen): ${G.rows.filter(r=>r.amb).length}${G.compared?` · mit geänderten Preisen: <b>${ch.length}</b>`:""}</p>`:""}
    ${(()=>{ if(!G.compared) return ""; const nr=hits.filter(r=>r.pv&&/^neue Regel/.test(r.pv.opCh||"")&&!artGwNoMin(r)); return nr.length?`<div class="note" style="margin:8px 0"><b>${nr.length} Artikel haben in etron keine Nachbestellregel</b> (z. B. von Hand gelöscht). Beim Übernehmen würde die App für sie eine neue Regel anlegen. Willst du das nicht, setze sie auf „nie Mindestbestand“, entweder alle auf einmal oder einzeln in der Tabelle (Knopf „nie Min.“). <button type="button" class="sm" id="gw-nmall">Alle ${nr.length} auf „nie Mindestbestand“</button></div>`:""; })()}
    ${G.compared&&ch.length?`<details class="gwsec" data-gwsec="up" ${G.secUp===false?"":"open"}><summary>Vorhandene Artikel aktualisieren (${ch.length} mit Änderungen, ${sel.length} ausgewählt)</summary><div class="tablebox scroll" style="max-height:60vh"><table><thead><tr><th><input type="checkbox" id="gw-all" ${sel.length===ch.filter(r=>!r.done).length?"checked":""}></th><th>Artikel in etron</th><th>GW-Code</th><th>Menge</th><th>VK alt → neu</th><th>EK alt → neu</th><th>Marge</th><th>Status</th></tr></thead><tbody>
      ${ch.map(r=>{ const i=G.rows.indexOf(r), p=r.pv; return `<tr${r.done?' class="dim"':""}><td><input type="checkbox" data-gw="${i}" ${r.on!==false&&!r.done?"checked":""} ${r.done?"disabled":""}></td><td>${p.ch.includes("Name")?`${esc(p.name)} → <b>${esc(p.newName)}</b>`:esc(p.name)}${p.opCh?` <span class="muted">Mindestbestand ${esc(p.opCh)}</span>`:""}${artGwNoMin(r)?` <span class="muted">· nie Mindestbestand</span>`:p.opCh&&!r.done&&!/archivieren/.test(p.opCh)?` <button type="button" class="sm" data-gwnm="${i}" title="Für diesen Artikel nie eine Nachbestellregel anlegen (gilt auf allen PCs)">nie Min.</button>`:""}${p.ch.includes("DE-Name")?` <span class="muted">deutscher Name ${esc(p.oldDe||"–")} → ${esc(p.newDe)}</span>`:""}${p.ch.includes("Herstellercode")?` <span class="muted">Herstellercode ${esc(p.oldHerst||"–")} → ${esc(p.newHerst)}</span>`:""}${p.active?"":' <span class="bad">archiviert</span>'}${artLink(r.pid)}${r.linked?' <span class="muted">(über ähnlichen Namen verknüpft)</span>':""}${p.ch.includes("Lief.-Nr.")?`<br><label class="row" style="gap:4px;display:inline-flex"><input type="checkbox" data-gwcode="${i}" ${r.codeOn?"checked":""} ${r.done?"disabled":""}> Lief.-Nr. <span class="mono">${esc(p.oldCode||"–")}</span> → <b class="mono">${esc(p.newCode)}</b> übernehmen</label>`:""}${p.ch.includes("EAN")?`<br><label class="row" style="gap:4px;display:inline-flex"><input type="checkbox" data-gwean="${i}" ${r.eanOn?"checked":""} ${r.done?"disabled":""}> EAN <span class="mono">${esc(p.oldEan||"–")}</span> → <b class="mono">${esc(p.newEan)}</b> übernehmen <span class="muted">${G.xbc?`(alte EAN bleibt unter „${esc(G.xbc)}“, Altware scannt weiter; Notiz mit Datum)`:"(alte EAN kommt in die interne Notiz; Altware scannt danach nicht mehr)"}</span></label>`:""}</td><td class="mono">${esc(r.supcode)}</td><td>${r.qty}</td>
        <td>${p.ch.includes("VK")?`${f2(p.oldVk)} → <b>${f2(p.newVk)}</b>`:f2(p.oldVk)}</td><td>${p.noLine?'<span class="bad">keine GW-Einkaufszeile, EK bleibt</span>':p.ch.includes("EK")?`${f2(p.oldEk)} → <b>${f2(p.newEk)}</b>`:f2(p.oldEk)}${p.cost!=null?` <span class="muted" title="Kostenpreis (Durchschnitt) in etron, wird nicht geändert">Mischpreis ${f2(p.cost)}</span>`:""}</td><td>${artGwMargeHtml(r)}</td><td>${r.done?'<span class="ok">✓ übernommen</span>':r.err?`<span class="bad">${esc(r.err)}</span>`:""}</td></tr>`; }).join("")}</tbody></table></div></details>`:""}
    ${gwGoneHtml()}
    ${G.checked?(()=>{ const nw=artGwNew(), sel=nw.filter(r=>r.nOn); return `<details class="gwsec" data-gwsec="new" ${G.secNew?"open":""}><summary>Neu anlegen (${nw.length} nicht in etron, ${sel.length} ausgewählt)</summary>
      <p class="muted">Artikel aus den oben gewählten Modulen müssen immer angelegt sein und sind vorausgewählt. Namen sind aus der GROSSSCHRIFT umgewandelt, in der Anlage-Liste kannst du sie noch ändern. Herstellercode und Lief.-Nr. = SS Code, EK = ${esc(G.ekCol)} ÷ Qty in Pack (Mindestmenge im Einkauf), VK = ${esc(G.vkCol)}, Webshop-Kategorie aus System/Race, Bücher mit 10 % USt.</p>
      <div class="row" style="gap:6px"><button type="button" class="sm" id="gw-nmod">nur gewählte Module (${nw.filter(artGwModOn).length})</button><button type="button" class="sm" id="gw-nall">alle</button><button type="button" class="sm" id="gw-nnone">keine</button><button type="button" class="pri" id="gw-nadd" ${sel.length?"":"disabled"}>${sel.length} in die Anlage-Liste übernehmen</button></div>
      <div class="tablebox scroll" style="max-height:60vh"><table><thead><tr><th></th><th>Name</th><th>Module</th><th>System / Race</th><th>SS Code</th><th>Barcode</th><th>Qty</th><th>EK</th><th>VK</th><th>Marge</th></tr></thead><tbody>
      ${nw.slice(0,600).map(r=>{ const i=G.rows.indexOf(r); return `<tr><td><input type="checkbox" data-gwn="${i}" ${r.nOn?"checked":""}></td><td>${esc(r.name)}${r.eanCand?.length?`<br><span class="muted">Gleicher SS-Code in etron mit anderer EAN: ${r.eanCand.map((c,k)=>`${esc(c.name)} (EAN <span class="mono">${esc(c.barcode)}</span>)${artLink(c.id)} <button type="button" class="sm" data-gwcand="${i}:${k}" title="Neue Verpackung derselben Ware: diese Zeile dem vorhandenen Artikel zuordnen statt neu anlegen">ist derselbe Artikel</button>`).join(" · ")}</span>`:""}${(()=>{ const o=(G.gone||[]).find(o=>!o.linked&&o.sug!=null&&G.goneCand?.[o.sug]===r); return o?`<br><span class="muted">Vermutlich neuer SS-Code für ${esc(o.name)} (${esc(o.code)}), siehe „Weggefallen“</span>`:""; })()}</td><td>${esc(r.mod)}</td><td class="muted">${esc(r.sys)} / ${esc(r.race)}</td><td class="mono">${esc(r.ss)}</td><td class="mono">${esc(r.ean)}</td><td>${r.qty}</td><td>${f2(r.ek)}</td><td>${f2(r.vk)}</td><td>${artGwMargeHtml(r)}</td></tr>`; }).join("")}</tbody></table></div>${nw.length>600?`<p class="muted">… nur die ersten 600 angezeigt.</p>`:""}</details>`; })():""}</div>
  <div class="panel" style="margin-top:10px"><h3>3. Bestellung aus etron holen</h3>${G.checked?artGwOrdHtml():`<p class="muted">Zuerst Schritt 2 „Mit etron abgleichen“, damit die etron-Artikel den Zeilen der Liste zugeordnet sind.</p>`}</div>`; }
// ---------- GW-Bestellung (Tommy, 30.11.): GW will wöchentlich die Order-Pad-Excel mit Spalte „Order“ (Packungen) zurück.
// Basis: offene Angebotsanfragen an GW + Rückstandsliste (offene GW-Wareneingänge, erst ab X Tagen, weil die Lieferung der Vorwoche meist noch unterwegs ist).
const gwDays = d => { const t=Date.parse(d); return isFinite(t)?Math.floor((Date.now()-t)/864e5):null; };
function artGwOrdCalc(){ const G=ART.G, O=G&&G.ord; if(!O) return null; const minD=G.ordDays??10, byPid=new Map(); for(const r of G.rows) if(r.pid&&!byPid.has(String(r.pid))) byPid.set(String(r.pid),r);
  const M=new Map(), miss=new Map(), add=(pid,pname,k,x)=>{ const r=byPid.get(String(pid)); if(!r){ const m=miss.get(pid)||{pname,rfq:0,back:0,cust:0}; m[k]+=x.qty; miss.set(pid,m); return; } const e=M.get(r)||{r,pid,rfq:0,back:0,backAll:0,cust:0,sos:new Set(),refs:[],pos:new Set(),age:null}; M.set(r,e);
    if(k==="cust"){ e.cust+=x.qty; e.sos.add(x.so+(x.quot?" (Angebot)":"")); } else if(k==="rfq"){ e.rfq+=x.qty; e.pos.add(x.po); } else { const a=gwDays(x.date); e.backAll+=x.qty; e.refs.push({qty:x.qty,ref:x.origin||x.ref,age:a}); if(a==null||a>=minD) e.back+=x.qty; if(a!=null&&(e.age==null||a>e.age)) e.age=a; } };
  for(const x of O.rfq) add(x.pid,x.pname,"rfq",x); for(const x of O.back) add(x.pid,x.pname,"back",x); if(G.ordCust!==false) for(const x of O.cust||[]) if(!x.quot||G.ordQuot) add(x.pid,x.pname,"cust",x);
  // Für Kunden fehlt: Kundenbedarf − Lager − schon angefragt − alles im Rückstand (auch die frische Lieferung)
  for(const e of M.values()){ e.stock=O.stock?.[e.pid]??null; e.custNeed=e.cust>0?Math.max(0,e.cust-Math.max(0,e.stock||0)-e.rfq-e.backAll):0; if(G.ordBack===false) e.back=0; }
  const L=[...M.values()].map(e=>{ const q=Math.max(1,e.r.packQty??e.r.qty??1), st=e.rfq+e.back+e.custNeed, auto=st>0?Math.ceil(st/q):0, man=G.ordMan?.[e.r.ri]; return {...e,q,st,auto,ord:man!=null?man:auto}; }).sort((a,b)=>String(a.r.ss).localeCompare(String(b.r.ss)));
  return {L,miss:[...miss.entries()].map(([pid,m])=>({pid,...m}))}; }
function artGwOrdHtml(){ const G=ART.G, C=artGwOrdCalc(), busy=!!G.busy, n=C?C.L.filter(e=>e.ord>0).length:0;
  return `<div>${C?`<p><b>${n} Artikel, ${C.L.reduce((s,e)=>s+(e.ord||0),0)} Packungen</b> in der Spalte „Order“.</p>`:""}
    <p class="muted">Holt alle offenen <b>Angebotsanfragen</b> an Games Workshop und die <b>Rückstandsliste</b> (offene Wareneingänge von GW) aus etron. Order = Stück ÷ „Qty in Pack“, aufgerundet (z. B. 4 Farben bei Qty 6 → 1). Rückstände zählen erst, wenn sie älter sind als die eingestellten Tage, die Lieferung der Vorwoche ist meist noch unterwegs. <b>Kunden fehlt</b> = offene Kundenaufträge − Lager − Angebotsanfrage − gesamter Rückstand; das kommt zur Order dazu.</p>
    <div class="row" style="gap:12px;flex-wrap:wrap;align-items:center"><button type="button" class="pri" id="gwo-get" ${busy?"disabled":""}>Bestellung aus etron holen</button>
      <label class="row" style="gap:6px"><input type="checkbox" id="gwo-back" ${G.ordBack!==false?"checked":""}> Rückstände mitnehmen, älter als <input id="gwo-days" value="${G.ordDays??10}" inputmode="numeric" style="width:3.5em"> Tage</label>
      <label class="row" style="gap:6px"><input type="checkbox" id="gwo-cust" ${G.ordCust!==false?"checked":""}> Offene Kundenaufträge abgleichen</label><label class="row" style="gap:6px"><input type="checkbox" id="gwo-quot" ${G.ordQuot?"checked":""} ${G.ordCust===false?"disabled":""}> auch Angebote</label>
      <button type="button" id="gwo-dl" ${!C||!n||!G.xlsx||G.ordCol<0?"disabled":""}>Excel mit Order-Spalte herunterladen</button></div>
    ${G.ordSt?`<p>${G.ordSt}</p>`:""}${!G.xlsx?`<p class="muted">Zum Herunterladen die GW-Liste als Excel-Datei laden (nicht eingefügt).</p>`:G.ordCol<0?`<p class="bad">In der Liste gibt es keine Spalte „Order“.</p>`:""}
    ${C?`<div class="tablebox scroll" style="max-height:60vh"><table><thead><tr><th>SS Code</th><th>Artikel</th><th>Qty in Pack</th><th>Angebotsanfrage (Stk.)</th><th>Rückstand (Stk.)</th><th>Kundenaufträge (Stk.)</th><th>Order (Packungen)</th></tr></thead><tbody>
      ${C.L.map(e=>`<tr${e.ord>0?"":' class="dim"'}><td class="mono">${esc(e.r.ss)}</td><td>${esc(e.r.name)}${artLink(e.r.pid)}</td><td>${e.q}</td><td>${e.rfq||"–"}${e.pos.size?` <span class="muted">${esc([...e.pos].join(", "))}</span>`:""}</td>
        <td>${e.backAll?`${e.back}${e.back!==e.backAll?` <span class="muted">von ${e.backAll}</span>`:""}${e.refs.map(x=>` <span class="${x.age!=null&&x.age>=21?"bad":"muted"}">${x.qty}× ${esc(x.ref)} seit ${x.age??"?"} Tagen</span>`).join("")}`:"–"}</td>
        <td>${e.cust?`${e.cust} <span class="muted">${esc([...e.sos].join(", "))}${e.stock!=null?`, Lager ${e.stock}`:""}</span>${e.custNeed?` <b class="bad">fehlt ${e.custNeed}</b>`:' <span class="ok">gedeckt</span>'}`:"–"}</td>
        <td><input data-gwo="${e.r.ri}" value="${e.ord||""}" inputmode="numeric" style="width:4em">${G.ordMan?.[e.r.ri]!=null?' <span class="muted">(von Hand)</span>':""}</td></tr>`).join("")}</tbody></table></div>
      ${C.miss.length?`<p class="bad">Nicht in der GW-Liste gefunden (bitte selbst eintragen): ${C.miss.map(m=>`${esc(m.pname)} (${[m.rfq?m.rfq+" Stk. Anfrage":"",m.back?m.back+" Stk. Rückstand":"",m.cust?m.cust+" Stk. Kundenauftrag":""].filter(Boolean).join(", ")})`).join(" · ")}</p>`:""}`:""}</div>`; }
function artGwOrdBind(draw){ const G=ART.G; if(!G) return; const g=$("#gwo-get"), b=$("#gwo-back"), d=$("#gwo-days"), dl=$("#gwo-dl");
  if(g) g.onclick=async()=>{ const sup=(ART.lists?.sup||[]).concat(ART.supX||[]).find(x=>/games\s*workshop/i.test(x.name)); if(!sup) return toast("Lieferant „Games Workshop“ in etron nicht gefunden (oben bei Lieferant suchen).",6000);
    G.busy=true; G.ordSt="… lese Angebotsanfragen und Rückstandsliste"; G.secOrd=true; draw();
    try{ const r=await etronCall("gw_order",{supplier:sup.id,pids:[...new Set(G.rows.map(x=>x.pid).filter(Boolean))].slice(0,6000)}); G.ord=r; G.ordMan={}; G.ordSt=`<span class="ok">✓ ${r.po.length} offene Angebotsanfrage(n)${r.po.length?" ("+esc(r.po.map(x=>x.name).join(", "))+")":""}, ${r.back.length} offene Rückstands-Positionen, ${(r.cust||[]).filter(x=>!x.quot).length} offene Kundenauftrags-Positionen.</span>${r.soErr?` <span class="bad">Kundenaufträge nicht lesbar: ${esc(r.soErr)}</span>`:""}${r.mvErr?` <span class="bad">Rückstandsliste nicht lesbar: ${esc(r.mvErr)}</span>`:""}`; }
    catch(e){ G.ordSt=`<span class="bad">✗ ${esc(e.message||e)}</span>`; } G.busy=false; draw(); };
  if(b) b.onchange=()=>{ G.ordBack=b.checked; draw(); }; { const c=$("#gwo-cust"), q=$("#gwo-quot"); if(c) c.onchange=()=>{ G.ordCust=c.checked; draw(); }; if(q) q.onchange=()=>{ G.ordQuot=q.checked; draw(); }; } if(d) d.onchange=()=>{ G.ordDays=Math.max(0,parseInt(d.value,10)||0); draw(); };
  app.querySelectorAll("[data-gwo]").forEach(i=>i.onchange=()=>{ (G.ordMan=G.ordMan||{})[i.dataset.gwo]=Math.max(0,parseInt(i.value,10)||0); draw(); });
  if(dl) dl.onclick=async()=>{ try{ const C=artGwOrdCalc(), X=G.xlsx; const col=XLSX.utils.encode_col(X.c0+G.ordCol), set={}; for(const e of C.L) if(e.ord>0) set[X.r0+e.r.ri+1]=e.ord;
      const blob=await xlsxSetCol(X.buf,col,set); const a=document.createElement("a"); a.href=URL.createObjectURL(blob); { const d=new Date(), z=n=>String(n).padStart(2,"0"); a.download=`HiveGames_C0001071_Bestellung_${z(d.getDate())}-${z(d.getMonth()+1)}-${d.getFullYear()}.xlsx`; } // Dateiname (Tommy, 07.12.): HiveGames_C0001071_Bestellung_TT-MM-JJJJ document.body.appendChild(a); a.click(); setTimeout(()=>{ URL.revokeObjectURL(a.href); a.remove(); },2000);
      toast(`Excel mit ${Object.keys(set).length} Zeilen in Spalte „Order“ gespeichert. Formatierung und Filter der Original-Datei bleiben.`,6000); }
    catch(e){ toast("Excel nicht erstellbar: "+(e.message||e),8000); } }; }
// Eine Spalte in der Original-xlsx setzen, ohne Formatierung zu verlieren: Tabellen-XML im ZIP ändern, übrige Dateien unverändert übernehmen
const CRC_T=(()=>{ const t=new Uint32Array(256); for(let n=0;n<256;n++){ let c=n; for(let k=0;k<8;k++) c=c&1?0xEDB88320^(c>>>1):c>>>1; t[n]=c>>>0; } return t; })();
const crc32 = b => { let c=0xFFFFFFFF; for(let i=0;i<b.length;i++) c=CRC_T[(c^b[i])&255]^(c>>>8); return (c^0xFFFFFFFF)>>>0; };
async function zipEntries(buf){ const u=new Uint8Array(buf), dv=new DataView(u.buffer,u.byteOffset,u.byteLength); let e=-1; for(let i=u.length-22;i>=Math.max(0,u.length-70000);i--) if(dv.getUint32(i,true)===0x06054b50){ e=i; break; } if(e<0) throw new Error("keine gültige xlsx-Datei");
  const n=dv.getUint16(e+10,true); let off=dv.getUint32(e+16,true); const out=[], dec=new TextDecoder();
  for(let k=0;k<n;k++){ if(dv.getUint32(off,true)!==0x02014b50) throw new Error("xlsx-Verzeichnis defekt"); const flag=dv.getUint16(off+8,true), meth=dv.getUint16(off+10,true), time=dv.getUint16(off+12,true), date=dv.getUint16(off+14,true), crc=dv.getUint32(off+16,true), csz=dv.getUint32(off+20,true), usz=dv.getUint32(off+24,true), nl=dv.getUint16(off+28,true), xl=dv.getUint16(off+30,true), cl=dv.getUint16(off+32,true), lo=dv.getUint32(off+42,true);
    const nameB=u.slice(off+46,off+46+nl), name=dec.decode(nameB); off+=46+nl+xl+cl; const ds=lo+30+dv.getUint16(lo+26,true)+dv.getUint16(lo+28,true); out.push({name,nameB,flag:flag&0x0800,meth,time,date,crc,csz,usz,data:u.slice(ds,ds+csz)}); }
  return out; }
const zipText = async E => E.meth===0?new TextDecoder().decode(E.data):await new Response(new Blob([E.data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
async function zipBuild(E){ const parts=[], cen=[]; let off=0; const le=(n,b)=>{ const a=new Uint8Array(b); for(let i=0;i<b;i++) a[i]=(n>>>(8*i))&255; return a; };
  for(const x of E){ const h=[le(0x04034b50,4),le(20,2),le(x.flag,2),le(x.meth,2),le(x.time,2),le(x.date,2),le(x.crc,4),le(x.csz,4),le(x.usz,4),le(x.nameB.length,2),le(0,2),x.nameB];
    const c=[le(0x02014b50,4),le(20,2),le(20,2),le(x.flag,2),le(x.meth,2),le(x.time,2),le(x.date,2),le(x.crc,4),le(x.csz,4),le(x.usz,4),le(x.nameB.length,2),le(0,2),le(0,2),le(0,2),le(0,2),le(0,4),le(off,4),x.nameB];
    for(const p of h) { parts.push(p); off+=p.length; } parts.push(x.data); off+=x.data.length; cen.push(...c); }
  const cs=cen.reduce((s,p)=>s+p.length,0); return new Blob([...parts,...cen,le(0x06054b50,4),le(0,2),le(0,2),le(E.length,2),le(E.length,2),le(cs,4),le(off,4),le(0,2)],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}); }
async function xlsxSetCol(buf,col,set){ const E=await zipEntries(buf), get=n=>E.find(x=>x.name===n);
  // erstes Tabellenblatt über workbook.xml + Beziehungen finden
  let path="xl/worksheets/sheet1.xml"; try{ const wb=await zipText(get("xl/workbook.xml")), rid=(wb.match(/<sheet\b[^>]*\br:id="([^"]+)"/)||[])[1], rels=await zipText(get("xl/_rels/workbook.xml.rels"));
    const t=(rels.match(new RegExp(`<Relationship\\b[^>]*Id="${rid}"[^>]*Target="([^"]+)"`))||rels.match(new RegExp(`<Relationship\\b[^>]*Target="([^"]+)"[^>]*Id="${rid}"`))||[])[1]; if(t) path=t.startsWith("/")?t.slice(1):"xl/"+t.replace(/^\.\//,""); }catch(e){}
  const S=get(path); if(!S) throw new Error("Tabellenblatt nicht gefunden"); let xml=await zipText(S), miss=0; const ci=XLSX.utils.decode_col(col);
  for(const [rn,v] of Object.entries(set)){ const ref=col+rn, rowRe=new RegExp(`<row\\b[^>]*\\br="${rn}"[^>]*?(?:/>|>([\\s\\S]*?)</row>)`); const m=xml.match(rowRe); if(!m){ miss++; continue; }
    let row=m[0]; const cRe=new RegExp(`<c\\b[^>]*\\br="${ref}"[^>]*?(?:/>|>[\\s\\S]*?</c>)`), cm=row.match(cRe), st=cm?((cm[0].match(/\bs="(\d+)"/)||[])[1]):null, cell=`<c r="${ref}"${st?` s="${st}"`:""}><v>${+v}</v></c>`;
    if(cm) row=row.replace(cm[0],cell); else if(/\/>$/.test(row)&&!/<\/row>$/.test(row)) row=row.replace(/\/>$/,">"+cell+"</row>"); else { const cells=[...row.matchAll(/<c\b[^>]*\br="([A-Z]+)\d+"/g)], nx=cells.find(x=>XLSX.utils.decode_col(x[1])>ci); row=nx?row.slice(0,nx.index)+cell+row.slice(nx.index):row.replace(/<\/row>$/,cell+"</row>"); }
    xml=xml.replace(m[0],row); }
  const data=new TextEncoder().encode(xml), comp=new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());
  Object.assign(S,{meth:8,crc:crc32(data),usz:data.length,csz:comp.length,data:comp}); if(miss) dlog("WARN",`GW-Excel: ${miss} Zeilen nicht gefunden`);
  return zipBuild(E); }
function artGwMargeHtml(r){ const m=artGwMarge(r); if(m==null) return "–"; return `<span class="${m<0.30?"bad":"ok"}">${Math.round(m*100)} %</span>${r.book?' <span class="muted">Buch 10 %</span>':""}`; }
// Module, die immer lagernd sein müssen (Tommy, 29.11.): Auswahl in localStorage vb.gwmods; nichts gespeichert = alle Module
function artGwModSel(){ try{ const v=JSON.parse(localStorage.getItem("vb.gwmods")||"null"); return Array.isArray(v)?v:null; }catch(e){ return null; } }
function artGwModSave(v){ try{ localStorage.setItem("vb.gwmods",JSON.stringify(v)); }catch(e){} }
const artGwModOn = r => { if(!r.mod) return false; const s=artGwModSel(); return !s||s.includes(r.mod); };
// Mindestbestand je nach Auswahl (Tommy, 29.11.)
const artGwPaint = r => /\bpaint\b|farbe/i.test(r.race+" "+r.sys);
// Air-Farben nicht automatisch nachbestellen, auch wenn ihr Modul angehakt ist (Tommy, 30.11.); Haken „Air-Farben einbeziehen“, Standard aus
const artGwAir = r => /\bair\b/i.test(String(r.race||""))||/^\s*air\s*:/i.test(String(r.name||"")), artGwAirOn = () => store("vb.gwair")==="1";
// vb-v310 (Tommy, 07.12.): Liste „nie Mindestbestand“ – Artikel, bei denen die Nachbestellregel in etron von Hand gelöscht wurde.
// Liegt in der Dropbox (config/gwnomin, für alle PCs gleich), Schlüssel = etron-Artikel-ID. Die App legt dort nie eine Regel an (eine aktive wird archiviert).
const artGwNoMinMap = () => S.config?.gwnomin?.ids||{}, artGwNoMin = r => !!(r&&r.pid&&artGwNoMinMap()[String(r.pid)]);
async function artGwNoMinSet(rows,on){ const ids={...artGwNoMinMap()}; for(const r of rows){ if(!r.pid) continue; if(on) ids[String(r.pid)]={ss:r.ss||"",name:r.pv?.name||r.name||"",at:Date.now()}; else delete ids[String(r.pid)]; }
  return write("config","gwnomin",{ids},"set"); }
const artGwMinQ = r => { if(artGwNoMin(r)&&(ART.G?.minMode??"mod1")) return 0; if(artGwAir(r)&&!artGwAirOn()&&(ART.G?.minMode??"mod1")) return 0; const G=ART.G||{}, m=ART.G?G.minMode:"mod1", pm=Math.max(1,parseInt(ART.G?G.paintMin:store("vb.gwpaintmin"),10)||1); return m==="mod1"?(artGwModOn(r)?(artGwPaint(r)?pm:1):0):m==="mod"?(artGwModOn(r)?(r.packQty??r.qty):0):m==="all"?(r.packQty??r.qty):null; };
/* GW-Kategorien (Tommy, 29.11.): Bücher → „Tabletops / GW Bücher 10%MwSt“, alles andere → „Tabletops / Games Workshop“ */
function artGwCateg(book){ const cs=ART.lists?.cat||[], f=re=>cs.find(x=>re.test(x.name)); const c=book?(f(/gw\s*b(ü|ue)cher/i)):(f(/tabletop.*\/\s*games\s*workshop\s*$/i)||f(/\/\s*games\s*workshop\s*$/i)); return c?String(c.id):""; }
// GW-Zeilen → Anlage-Liste (auch für eingefügte Zeilen aus der Preisliste, Tommy 30.11.)
function artGwListRows(sel){ const tl=ART.lists?.tax||[], t10=tl.filter(x=>!ewTaxBad(x)).find(x=>/UST_029/i.test(x.name))||tl.filter(x=>!ewTaxBad(x)).find(x=>x.amount===10)||tl.find(x=>/UST_029/i.test(x.name))||tl.find(x=>x.amount===10)||tl.find(x=>x.amount==null&&/(^|[^\d,.])10\s*%/.test(x.name)); /* Bücher: UST_029 ermäßigter Steuersatz 10 % (Tommy, 29.11.) */ if(sel.some(r=>r.book)&&!t10) toast("Keine Steuer mit 10 % in etron gefunden, Bücher bekommen die Standard-Steuer.",7000);
  return sel.map(r=>({name:artGwUseEn(r)?r.en:r.name,...(artGwUseEn(r)?{deName:r.name,deField:artGwDeField()}:{}),ean:r.ean,supcode:r.ss,mfrNo:r.ss,ekList:r.ek,ek:r.ek,vk:r.vk,minQty:r.qty,release:r.release,maker:"Games Workshop",pubHint:[r.sys,r.race].filter(Boolean).join(" "),tax:r.book&&t10?String(t10.id):"",gw:true,book:!!r.book,img:"gwimg:"+r.ssBare,ssBare:r.ssBare,mod:r.mod,race:r.race,sys:r.sys,packQty:r.qty,st:r.book?'<span class="muted">Buch, 10 % USt</span> ':""})); }
// Eingefügte Zeilen aus der GW-Preisliste (Strg+C in Excel → Tabulator-getrennt), mit oder ohne Überschrift
const GW_HEAD=["Release Date (Last 3 Months)","Module","System","Race","SS Code","Product Code","Order","Description","RSL","Qty in Pack","Barcode","Commodity Code","Country of Origin","Weight (kg)","Cube (cm)","GMR","EUD","CHR","CHD"];
function artGwPaste(t){ const rows=String(t).split(/\r?\n/).filter(l=>l.trim()).map(l=>l.split("\t")); if(!rows.length||!rows.some(r=>r.length>=16)) return null;
  const withHead=artGwParse(rows); if(withHead&&withHead.rows.length) return withHead;
  const ok=r=>r.length>=16&&/^[A-Z]{0,4}\d{1,5}(-\d{1,4})?$/i.test(String(r[4]||"").trim())&&String(r[7]||"").trim(); const data=rows.filter(ok); if(!data.length) return null;
  const n=Math.max(...data.map(r=>r.length)); const H=n>=19?GW_HEAD:GW_HEAD.slice(0,n); return artGwParse([H,...data]); }
// ===== Englische GW-Namen (Tommy, 30.11.): englischer Name aus dem GW-Trade-Portal (Treffer-Titel/Dateiname per SS Code), deutscher Name in ein eigenes etron-Feld =====
const artGwEnMap = () => { try{ return JSON.parse(store("vb.gwen")||"{}")||{}; }catch(e){ return {}; } };
const artGwDeField = () => { const v=store("vb.gwdefield"); return v!=null?v:(ART.lists?.auto?.deName||""); };
const artGwUseEn = r => !!(ART.G&&ART.G.useEn&&r.en&&artGwDeField());
function artGwEnFrom(o,r){ const ss=String(r.ssBare||"").replace(/\s+/g,""), bc=String(r.ean||"");
  // Portal-Titel z. B. „BS:F-21-01-99189950265-AVERLAND SUNSET 12ML ROW“: alles bis einschließlich Barcode weg, Mengenangaben weg, Großschreibung → normale Schreibweise
  const tc=w=>/\d/.test(w)||/^\([A-Z]{2,3}\)$/.test(w)?w.toUpperCase():/^(of|the|and|in|on|for|to|a|an|with|vs)$/i.test(w)?w.toLowerCase():w.toLowerCase().replace(/[a-zäöü]/,c=>c.toUpperCase());
  const clean=t=>{ let x=String(t||"").replace(/\.(jpe?g|png|zip|pdf)$/i,"").replace(/%20/g," ").replace(/_/g," "); const m=x.match(/^.*\b\d{8,14}\b\s*-?\s*/); if(m&&m[0].length<x.length) x=x.slice(m[0].length); else { x=x.split(ss).join(" ").replace(/^[A-Z:]{1,8}-/,""); }
    x=x.replace(/\(?\s*\d+\s*-?\s*(pack|pck|pk)\s*\)?/ig,"").replace(/\(?\b\d+\s*ml\b\)?/ig,"").replace(/\brow\b(\s*x?\s*\d+)?/ig,"").replace(/([a-z])([A-Z])/g,"$1 $2").replace(/\s{2,}/g," ").replace(/^[\s-]+|[\s-]+$/g,"").trim();
    if(x===x.toUpperCase()) x=x.split(/(\s+|-|:)/).map((w,k)=>/^\s+$|^[-:]$/.test(w)?w:k===0?w.toLowerCase().replace(/[a-zäöü]/,c=>c.toUpperCase()):tc(w)).join("");
    return x; };
  const t=clean(o.title), f=clean(decodeURIComponent(String((o.files||[])[0]||"")).replace(/-/g," "));
  const ok=x=>x&&/[a-z]{3}/i.test(x)&&x.length>=4; return ok(t)?t:ok(f)?f:""; }
function artGwEnHtml(){ const G=ART.G; if(!G) return ""; const M=artGwEnMap(), L=ART.lists?.auto?.txt||[], df=artGwDeField(), hits=G.rows.filter(r=>r.pid||(r.checked&&r.nOn)), withEn=G.rows.filter(r=>r.en).length;
  for(const r of G.rows) if(!r.en&&M[r.ssBare]) r.en=M[r.ssBare];
  return `<details class="gwsec" ${G.secEn?"open":""} data-gwsec="en"><summary><b>Englische Namen</b> <span class="muted">(${withEn} von ${G.rows.length} bekannt)</span></summary>
    <p class="muted">Holt zu jedem Artikel per SS Code den englischen Namen aus dem GW-Trade-Portal (Bilder und Logos). Der englische Name wird der etron-Name, der deutsche Name aus der Liste kommt in das gewählte Feld. Gemerkt auf diesem PC, ein Abbruch macht beim nächsten Mal weiter.</p>
    <div class="row" style="gap:10px;flex-wrap:wrap;align-items:center">
      <label>Deutscher Name in Feld <select id="gw-defield"><option value="">– wählen –</option>${L.map(x=>`<option value="${esc(x.k)}" ${x.k===df?"selected":""}>${esc(x.s)} (${esc(x.k)})</option>`).join("")}${df&&!L.some(x=>x.k===df)?`<option value="${esc(df)}" selected>${esc(df)}</option>`:""}</select></label>
      <button type="button" id="gw-enget" ${G.busy?"disabled":""}>Englische Namen holen (${hits.filter(r=>!r.en).length} offen)</button>
      <label class="row" style="gap:6px"><input type="checkbox" id="gw-useen" ${G.useEn?"checked":""} ${df?"":"disabled"}> Englische Namen verwenden (Vergleichen/Anlegen)</label></div>
    ${!df?`<p class="bad">Bitte zuerst das Feld für den deutschen Namen wählen.</p>`:""}
    ${withEn?`<div class="tablebox scroll" style="max-height:40vh"><table><thead><tr><th>SS Code</th><th>Deutsch (Liste)</th><th>Englisch (GW-Portal, änderbar)</th></tr></thead><tbody>${G.rows.filter(r=>r.en).slice(0,400).map(r=>`<tr><td class="mono">${esc(r.ss)}</td><td>${esc(r.name)}</td><td><input data-gwen="${G.rows.indexOf(r)}" value="${esc(r.en)}" style="min-width:280px"></td></tr>`).join("")}</tbody></table></div>`:""}</details>`; }
function artGwEnBind(G,draw){ const sel=$("#gw-defield"); if(sel) sel.onchange=()=>{ store("vb.gwdefield",sel.value); G.compared=false; draw(); };
  const u=$("#gw-useen"); if(u) u.onchange=()=>{ G.useEn=u.checked; G.compared=false; draw(); };
  app.querySelectorAll("[data-gwen]").forEach(i=>i.onchange=()=>{ const r=G.rows[+i.dataset.gwen]; r.en=i.value.trim(); const M=artGwEnMap(); if(r.en) M[r.ssBare]=r.en; else delete M[r.ssBare]; store("vb.gwen",JSON.stringify(M)); G.compared=false; });
  const d=document.querySelector('[data-gwsec="en"]'); if(d) d.ontoggle=()=>{ G.secEn=d.open; };
  const g=$("#gw-enget"); if(g) g.onclick=async()=>{ const ext=String(S.extOk||""); if(ext&&ext!=="true"&&!/^1\.(3[5-9]|[4-9]\d)/.test(ext)) return toast("Dafür braucht es die Chrome-Erweiterung 1.30 (Link oben).",6000);
    const todo=G.rows.filter(r=>(r.pid||(r.checked&&r.nOn))&&!r.en&&r.ssBare) /* vorhandene + zum Anlegen ausgewählte */, M=artGwEnMap(); if(!todo.length) return toast("Alle englischen Namen sind schon da. Erst „Mit etron abgleichen“, dann holen.");
    G.busy=true; G.stop=false; G.secEn=true; let ok=0, none=0, err="";
    for(let i=0;i<todo.length&&!G.stop;i++){ const r=todo[i]; G.st=`… englischer Name ${i+1} von ${todo.length}: ${esc(r.ssBare)} (gefunden ${ok}, ohne ${none}) <button type="button" class="sm" id="gw-enstop">Anhalten</button>`; draw(); const st=$("#gw-enstop"); if(st) st.onclick=()=>{ G.stop=true; };
      try{ const o=await extSend({type:"gwimg",ss:String(r.ssBare).replace(/\s+(DE|EN)$/,""),nameOnly:true,...(location.hostname==="localhost"?{base:"http://127.0.0.1:8792/gw/"}:{})});
        if(o?.login){ err="Bitte bei trade.games-workshop.com anmelden."; break; } const en=o&&!o.error?artGwEnFrom(o,r):""; if(en){ r.en=en; M[r.ssBare]=en; ok++; store("vb.gwen",JSON.stringify(M)); } else { none++; if(!err&&o?.error) err=o.error; } }
      catch(e){ err=String(e.message||e); if(/Erweiterung|unbekannt/i.test(err)) break; } }
    G.busy=false; G.compared=false; G.st=`<span class="ok">✓ Englische Namen: ${ok} gefunden</span>${none?` · ${none} ohne Treffer`:""}${err?` · <span class="bad">${esc(err)}</span>`:""}${G.stop?" (angehalten)":""}. Bitte in der Tabelle „Englische Namen“ prüfen, dann „Englische Namen verwenden“ anhaken und „Preise vergleichen“.`; draw(); };
}
// Weggefallen (Tommy, 08.12.): GW-Einkaufszeilen in etron ohne Zeile in der neuen Liste; Vorschlag „vermutlich neuer SS-Code“ über ähnlichen Namen
async function gwGone(draw){ const G=ART.G; G.gone=null; G.goneErr=""; const sup=ART.f.supplier; if(!sup) return; G.st="… suche GW-Artikel aus etron, die in der Liste fehlen"; draw();
  try{ const rr=await etronCall("asm_prices",{supplier:sup,skus:G.rows.map(r=>r.supcode).filter(Boolean).slice(0,3000),eans:G.rows.map(r=>r.ean).filter(Boolean).slice(0,3000),hf:artMap().herst||"",otherIds:true}); const got=new Set(G.rows.filter(r=>r.pid).map(r=>r.pid));
    G.gone=(rr.other||[]).filter(o=>o.id&&!got.has(o.id)); gwPairNow(); }catch(e){ G.goneErr=String(e.message||e); } }
function gwPairNow(){ const G=ART.G; if(!G?.gone) return; const nw=artGwNew(); G.goneCand=nw; paPair(G.gone.filter(o=>!o.linked),nw.map(r=>({name:r.name,alt:r.en||""}))); }
// Was wird bei „Preise übernehmen“ wirklich geschrieben? EAN und Lief.-Nr. nur mit eigenem Haken
const gwWork = r => { const p=r.pv; if(!p) return false; return p.ch.some(c=>c!=="EAN"&&c!=="Lief.-Nr.")||p.lineCh.length>0||(p.ch.includes("EAN")&&!!r.eanOn)||(p.ch.includes("Lief.-Nr.")&&!!r.codeOn); };
function gwCodeTxt(r){ const p=r.pv; if(!p) return ""; return [p.ch.includes("Lief.-Nr.")?`Lief.-Nr. ${p.oldCode||"–"} → ${p.newCode}${r.codeOn?"":" (nicht übernommen)"}`:"",p.ch.includes("EAN")?`EAN ${p.oldEan||"–"} → ${p.newEan}${r.eanOn?"":" (nicht übernommen)"}`:""].filter(Boolean).join("; "); }
async function gwExport(todo,stop){ const G=ART.G; todo=todo||[]; const all=G.rows.filter(r=>r.pid&&r.pv&&(r.pv.ch.length||r.pv.lineCh.length)), H=["Artikel","etron-ID","GW-Code (SS)","EAN","Bestand","Packung","EK alt","EK neu","Mischpreis","VK alt","VK neu","Marge %","Mindestbestand","Weitere Änderungen","Status"];
  const row=r=>{ const p=r.pv, m=artGwMarge(r); return [p.name,r.pid,r.ss||r.supcode||"",r.ean||r.eanVE||"",p.stock??"",r.qty||"",n2(p.oldEk),p.ch.includes("EK")?n2(p.newEk):"",n2(p.cost),n2(p.oldVk),p.ch.includes("VK")?n2(p.newVk):"",m==null?"":Math.round(m*100),p.opCh||"",[p.ch.includes("Name")?`Name → ${p.newName}`:"",p.ch.includes("DE-Name")?`DE-Name → ${p.newDe}`:"",p.ch.includes("Herstellercode")?`Herstellercode ${p.oldHerst||"–"} → ${p.newHerst}`:"",gwCodeTxt(r),r.linked?"über ähnlichen Namen verknüpft":"",p.noLine?"keine GW-Einkaufszeile":""].filter(Boolean).join("; "),r.done?"übernommen":r.err?"Fehler: "+r.err:stop?"angehalten":todo.includes(r)?"nicht übernommen":"nur angezeigt"]; };
  const cc=all.filter(r=>r.pv.ch.some(c=>c==="EAN"||c==="Lief.-Nr."||c==="Herstellercode")||r.linked);
  const extra=[{name:"Code-EAN geändert",head:["Artikel","etron-ID","Lief.-Nr. alt","Lief.-Nr. neu","Herstellercode alt","Herstellercode neu","EAN alt","EAN neu","Verknüpft über Namen","Status"],rows:cc.map(r=>{ const p=r.pv; return [p.name,r.pid,p.oldCode||"",p.ch.includes("Lief.-Nr.")?p.newCode:"",p.oldHerst||"",p.ch.includes("Herstellercode")?p.newHerst:"",p.oldEan||"",p.ch.includes("EAN")?p.newEan:"",r.linked?"ja":"",r.done?"übernommen":r.err?"Fehler: "+r.err:"nicht übernommen"]; })},
    {name:"Weggefallen",head:["Artikel in etron","etron-ID","Lief.-Nr.","EAN","Bestand","Vorschlag: vermutlich neu als"],rows:(G.gone||[]).filter(o=>!o.linked).map(o=>{ const c=o.sug!=null?G.goneCand?.[o.sug]:null; return [o.name,o.id,o.code,o.ean||"",o.qty??"",c?`${c.name} (${c.ss})`:""]; })},
    {name:"Neu im Sortiment",head:["Name","SS Code","EAN","Modul","System / Race","Packung","EK","VK"],rows:artGwNew().map(r=>[r.name,r.ss,r.ean||r.eanVE||"",r.mod,[r.sys,r.race].filter(Boolean).join(" / "),r.qty,n2(r.ek),n2(r.vk)])}];
  return await paExport("GW",H,todo.map(row),all.filter(r=>!todo.includes(r)).map(row),extra); }
function gwGoneHtml(){ const G=ART.G; if(!G?.checked) return ""; if(G.goneErr) return `<p class="bad">Weggefallene GW-Artikel nicht lesbar: ${esc(G.goneErr)}</p>`; const L=(G.gone||[]).filter(o=>!o.linked); if(!L.length) return "";
  return `<details class="gwsec"><summary>Weggefallen: ${L.length} GW-Artikel aus etron stehen nicht in der Liste${L.some(o=>o.sug!=null)?`, davon ${L.filter(o=>o.sug!=null).length} vermutlich mit neuem SS-Code`:""}</summary>
    <p class="muted">Diese Artikel haben in etron eine GW-Einkaufszeile, kommen in der neuen Liste aber nicht vor. Wo ein neuer Listen-Artikel einen sehr ähnlichen Namen hat, steht ein Vorschlag. „Verknüpfen“ ordnet die neue Zeile dem vorhandenen etron-Artikel zu (statt ihn neu anzulegen); bei „Preise vergleichen“ werden dann Lief.-Nr. und Herstellercode auf den neuen SS-Code gesetzt (vorab angehakt).</p>
    <div class="tablebox scroll" style="max-height:50vh"><table><thead><tr><th>Artikel in etron</th><th>Lief.-Nr.</th><th>EAN</th><th>Bestand</th><th>Vorschlag: neuer SS-Code</th></tr></thead><tbody>
    ${L.slice(0,800).map(o=>{ const i=G.gone.indexOf(o), c=o.sug!=null?G.goneCand?.[o.sug]:null; return `<tr><td>${esc(o.name)}${artLink(o.id)}</td><td class="mono">${esc(o.code)}</td><td class="mono">${esc(o.ean||"")}</td><td>${o.qty??""}</td><td>${c?`${esc(c.name)} <span class="mono">${esc(c.ss)}</span>${c.ean?` <span class="mono muted">${esc(c.ean)}</span>`:""} <span class="muted">(${Math.round(o.sim*100)} % gleiche Wörter)</span> <button type="button" class="sm" data-gwlink="${i}">verknüpfen</button>`:'<span class="muted">kein ähnlicher neuer Artikel</span>'}</td></tr>`; }).join("")}</tbody></table></div></details>`; }
function artGwNew(){ const G=ART.G; return G?G.rows.filter(r=>r.checked&&!r.pid&&!r.amb&&r.vk):[]; }
function bindGw(){ const G=ART.G; if(!G) return; const draw=()=>{ const el=$("#art-gw"); if(el){ el.innerHTML=artGwHtml(); bindGw(); } };
  const sv=$("#gw-vk"), se=$("#gw-ek"); if(sv) sv.onchange=()=>{ G.vkCol=sv.value; artGwApply(); G.compared=false; draw(); }; if(se) se.onchange=()=>{ G.ekCol=se.value; artGwApply(); G.compared=false; draw(); };
  const x=$("#gw-x"); if(x) x.onclick=()=>{ ART.G=null; draw(); };
  artGwEnBind(G,draw);
  { const ga=$("#gw-air"); if(ga) ga.onchange=()=>{ store("vb.gwair",ga.checked?"1":"0"); if(G.compared){ G.compared=false; G.st=`<span class="muted">Air-Einstellung geändert: bitte „Preise vergleichen“ noch einmal.</span>`; } draw(); }; }
  const gn=$("#gw-names"), gm=$("#gw-minm"); if(gn) gn.onchange=()=>{ G.names=gn.checked; G.compared=false; draw(); }; if(gm) gm.onchange=()=>{ G.minMode=gm.value; G.compared=false; draw(); }; const gp=$("#gw-pmin"); if(gp) gp.onchange=()=>{ G.paintMin=Math.max(1,parseInt(gp.value,10)||1); store("vb.gwpaintmin",String(G.paintMin)); G.compared=false; draw(); }; const st=$("#gw-stop"); if(st) st.onclick=()=>{ G.stop=true; };
  // Liste „nie Mindestbestand“ (vb-v310): eintragen passt die Vorschau gleich an (keine Regel → nichts zu tun, aktive Regel → archivieren)
  const nmApply = rows => { for(const r of rows){ const p=r.pv; if(!p||!p.opCh) continue; if(/^neue Regel|^Regel wieder aktiv/.test(p.opCh)){ p.opCh=""; p.ch=p.ch.filter(x=>x!=="Min"); r.nmKeep=true; } else p.opCh="Regel archivieren"; } };
  const nmAdd = async rows => { if(!rows.length) return; if(await artGwNoMinSet(rows,true)){ nmApply(rows); toast(`${rows.length} Artikel auf „nie Mindestbestand“ gesetzt.`); } draw(); };
  { const b=$("#gw-nmall"); if(b) b.onclick=()=>nmAdd(G.rows.filter(r=>r.pid&&r.pv&&/^neue Regel/.test(r.pv.opCh||"")&&!artGwNoMin(r))); }
  app.querySelectorAll("[data-gwnm]").forEach(b=>b.onclick=()=>nmAdd([G.rows[+b.dataset.gwnm]]));
  app.querySelectorAll("[data-gwnmdel]").forEach(b=>b.onclick=async()=>{ const k=b.dataset.gwnmdel; const r=G.rows.find(x=>String(x.pid)===k)||{pid:k}; if(await artGwNoMinSet([r],false)){ if(G.compared){ G.compared=false; G.st=`<span class="muted">„Nie Mindestbestand“ geändert: bitte „Preise vergleichen“ noch einmal.</span>`; } toast("Aus „nie Mindestbestand“ entfernt."); } draw(); });
  const all=$("#gw-all"); if(all) all.onchange=()=>{ G.rows.forEach(r=>{ if(r.pv&&!r.done) r.on=all.checked; }); draw(); };
  app.querySelectorAll("[data-gw]").forEach(c=>c.onchange=()=>{ G.rows[+c.dataset.gw].on=c.checked; });
  app.querySelectorAll("[data-gwn]").forEach(c=>c.onchange=()=>{ G.rows[+c.dataset.gwn].nOn=c.checked; draw(); });
  document.querySelectorAll("[data-gwsec]").forEach(d=>d.ontoggle=()=>{ if(ART.G) ART.G[{up:"secUp",new:"secNew",ord:"secOrd"}[d.dataset.gwsec]]=d.open; });
  artGwOrdBind(draw);
  const nm=$("#gw-nmod"), na=$("#gw-nall"), nn=$("#gw-nnone"); if(nm) nm.onclick=()=>{ artGwNew().forEach(r=>r.nOn=artGwModOn(r)); draw(); }; if(na) na.onclick=()=>{ artGwNew().forEach(r=>r.nOn=true); draw(); }; if(nn) nn.onclick=()=>{ artGwNew().forEach(r=>r.nOn=false); draw(); };
  const nad=$("#gw-nadd"); if(nad) nad.onclick=()=>{ const sel=artGwNew().filter(r=>r.nOn); if(!sel.length) return;
    artListSet(artGwListRows(sel),"Games Workshop",G.src);
    artPickSup(/games\s*workshop/i); toast(`${sel.length} Artikel in die Anlage-Liste übernommen (unten). Jetzt „Mit etron abgleichen“, dann anlegen.`,6000); };
  const ck=$("#gw-chk"); if(ck) ck.onclick=async()=>{ G.busy=true; G.stop=false; G.compared=false; draw(); let n=0;
    try{ for(let i=0;i<G.rows.length&&!G.stop;i+=120){ const part=G.rows.slice(i,i+120); G.st=`… gleiche ab: ${i} von ${G.rows.length}`; draw(); const d=await artDupes(part,{keepArch:true});
        part.forEach((r,j)=>{ const H=artHard(d[j]), he=H.filter(x=>/EAN/.test(x.why)); let h=[...new Set((he.length?he:H).map(x=>x.id))];
          // gleicher SS Code mit Sprache (DE/EN), aber andere EAN: kein Treffer. Ohne Sprache (z. B. Farben 21-01) zählt der SS Code (Tommy, 29.11.)
          r.eanCand=null; r.linked=false; r.eanOn=false; r.codeOn=false; if(!he.length&&r.lang&&r.ean&&H.length&&H.every(x=>x.barcode&&String(x.barcode)!==r.ean)){ r.eanCand=H.map(x=>({id:x.id,name:x.name,barcode:String(x.barcode||"")})); h=[]; }
          r.checked=true; r.pid=h.length===1?h[0]:null; r.amb=h.length>1; r.viaEan=!!he.length; r.pv=null; r.done=false; if(r.pid) n++; }); }
      // zwei Zeilen (z. B. DE und EN mit gleichem SS Code) treffen ohne EAN denselben etron-Artikel → nicht raten, beide überspringen
      { const by={}; for(const r of G.rows) if(r.pid) (by[r.pid]=by[r.pid]||[]).push(r); for(const L of Object.values(by)) if(L.length>1){ const e=L.filter(r=>r.viaEan); for(const r of L) if(!(e.length===1&&r===e[0])){ r.pid=null; r.amb=true; n--; } } }
      G.checked=true; artGwNew().forEach(r=>{ if(r.nOn==null) r.nOn=artGwModOn(r); }); await gwGone(draw); G.st=`<span class="ok">✓ Abgleich fertig: ${n} Artikel in etron gefunden, ${artGwNew().length} nicht.</span> Vorhandene: „Preise vergleichen“. Fehlende: unten auswählen und übernehmen.${G.gone?.length?` ${G.gone.length} GW-Artikel aus etron fehlen in der Liste (weggefallen${G.gone.some(o=>o.sug!=null)?", teils vermutlich mit neuem SS-Code":""}).`:""}`; }
    catch(e){ G.st=`<span class="bad">✗ ${esc(e.message||e)}</span>`; } G.busy=false; draw(); };
  document.querySelectorAll("[data-gwmod]").forEach(c=>c.onchange=()=>{ const all=[...document.querySelectorAll("[data-gwmod]")]; artGwModSave(all.filter(x=>x.checked).map(x=>x.dataset.gwmod)); if(G.checked) artGwNew().forEach(r=>r.nOn=artGwModOn(r)); if(G.compared){ G.compared=false; G.st=`<span class="muted">Module geändert: bitte „Preise vergleichen“ noch einmal, damit Mindestbestand und Regeln neu berechnet werden.</span>`; } draw(); });
  const gim=$("#gw-imgm"); if(gim) gim.onchange=()=>{ G.imgMode=gim.value; };
  const gr=$("#gw-imgreset"); if(gr) gr.onclick=()=>{ artGwImgDone(null); G.st="Bilder-Abgleich startet beim nächsten Mal von vorne."; draw(); };
  const gi=$("#gw-img"); if(gi) gi.onclick=async()=>{ const DN=artGwImgDone(), hitsAll=G.rows.filter(r=>r.pid), hits=hitsAll.filter(r=>!DN[r.pid]), skipped=hitsAll.length-hits.length, all=G.imgMode!=="miss"; G.busy=true; G.stop=false; draw(); let add=0, repl=0, same=0, bad=0, firstErr=""; const miss=[], todo=[];
    try{ for(let i=0;i<hits.length&&!G.stop;i+=60){ G.st=`… lese Bilder aus etron: ${i} von ${hits.length}`; draw(); const part=hits.slice(i,i+60); const r=await etronCall("art_noimg",{ids:part.map(x=>x.pid),withImg:all}); const s=new Set(r.ids||[]), im={}; for(const x of r.imgs||[]) im[x.id]=x.img;
        for(const x of part){ if(s.has(x.pid)) todo.push({r:x,old:null}); else if(all&&im[x.pid]) todo.push({r:x,old:im[x.pid]}); } }
      for(let i=0;i<todo.length&&!G.stop;i++){ const {r,old}=todo[i]; G.st=`… GW-Bild ${i+1} von ${todo.length}: ${esc(r.ssBare)} ${esc(r.name)} (neu ${add}, ersetzt ${repl}, aktuell ${same}, ohne Treffer ${bad})`; draw();
        const img=await artGwImage(r.ssBare); if(!img){ if(/anmelden|1\.21|Zeitüberschreitung|nicht ladbar/.test(ART.imgErr)){ bad++; miss.push(r.ssBare); if(/anmelden|1\.21/.test(ART.imgErr)) throw new Error(ART.imgErr); continue; } bad++; miss.push(r.ssBare); if(!firstErr) firstErr=ART.imgErr; if(add+repl+same>0) artGwImgMark(r,"kein GW-Bild"); else if(bad>=5) throw new Error("Die ersten 5 Artikel ergaben kein GW-Bild, abgebrochen. "+firstErr); continue; }
        if(old){ const d=await artImgDiff(old,img); if(d&&d.same){ same++; artGwImgMark(r,"aktuell"); continue; } }
        try{ const u=await etronCall("art_update",{id:r.pid,image:img,imgReplace:!!old,map:artMap()}); if((u.changes||[]).some(x=>/Bild/.test(x))){ old?repl++:add++; artGwImgMark(r,old?"ersetzt":"ergänzt"); } else { bad++; miss.push(r.ssBare); } }catch(e){ bad++; miss.push(r.ssBare+" ("+(e.message||e)+")"); } }
      G.st=`<span class="ok">✓ Bilder: ${add} ergänzt, ${repl} veraltete ersetzt, ${same} schon aktuell</span>${skipped?` · ${skipped} schon früher erledigt (übersprungen)`:""}${bad?` · <span class="bad">${bad} ohne GW-Bild</span>${miss.length?`: ${esc(miss.slice(0,30).join(", "))}${miss.length>30?" …":""}`:""}`:""}${G.stop?" (angehalten)":""}`; }
    catch(e){ G.st=`<span class="bad">✗ ${esc(e.message||e)}</span> (bis dahin ${add} ergänzt, ${repl} ersetzt)`; } G.busy=false; draw(); };
  const pv=$("#gw-pv"); if(pv) pv.onclick=async()=>{ const hits=G.rows.filter(r=>r.pid); G.busy=true; G.stop=false; draw();
    try{ for(let i=0;i<hits.length&&!G.stop;i+=50){ const part=hits.slice(i,i+50); G.st=`… lese Preise aus etron: ${i} von ${hits.length}`; draw();
        const res=await etronCall("art_prices",{dry:true,supplier:ART.f.supplier||"",hf:artMap().herst||"",deField:artGwDeField(),items:part.map(r=>({id:r.pid,vk:r.vk,ek:r.ek,code:r.supcode,ean:r.ean||"",name:artGwUseEn(r)?r.en:G.names?r.name:"",deName:artGwUseEn(r)?r.name:"",herst:r.ss,minq:artGwMinQ(r)}))}); G.xbc=res.xbc||""; for(const o of res.rows||[]){ const r=part.find(x=>x.pid===o.id); if(r){ r.pv=o.err?null:o; r.on=o.active!==false; if(o.ch?.includes("EAN")) r.eanOn=!!G.xbc; } } }
      G.compared=true; const ch=hits.filter(r=>r.pv&&(r.pv.ch.length||r.pv.lineCh.length)).length; G.st=`<span class="ok">✓ Verglichen: ${ch} von ${hits.length} Artikeln haben andere Preise.</span> Bitte prüfen, dann „Preise übernehmen“.`; }
    catch(e){ G.st=`<span class="bad">✗ ${esc(e.message||e)}</span>`; } G.busy=false; draw(); };
  { const xb=$("#gw-xl"); if(xb) xb.onclick=()=>{ if(G.xl?.blob) paDownload(G.xl.blob,G.xl.fn); }; }
  { const xn=$("#gw-xlnow"); if(xn) xn.onclick=async()=>{ xn.disabled=true; try{ G.xl=await gwExport([],false); }catch(e){ G.xl={err:String(e.message||e)}; } draw(); }; }
  document.querySelectorAll("[data-gwean]").forEach(c=>c.onchange=()=>{ const r=G.rows[+c.dataset.gwean]; if(r) r.eanOn=c.checked; G.sure=false; draw(); });
  document.querySelectorAll("[data-gwcode]").forEach(c=>c.onchange=()=>{ const r=G.rows[+c.dataset.gwcode]; if(r) r.codeOn=c.checked; G.sure=false; draw(); });
  // Verknüpfen (Tommy, 08.12.): neue Listenzeile = vorhandener etron-Artikel mit altem SS-Code bzw. alter EAN
  const gwLink=(r,id,why)=>{ r.pid=id; r.linked=true; r.amb=false; r.nOn=false; r.pv=null; r.done=false; r.codeOn=true; r.eanOn=false; G.compared=false; G.st=`<span class="ok">✓ ${esc(r.name)} mit vorhandenem etron-Artikel verknüpft (${why}).</span> Bitte „Preise vergleichen“: Lief.-Nr. und Herstellercode werden auf ${esc(r.ss)} gesetzt (abwählbar), die EAN nur mit eigenem Haken.`; draw(); };
  document.querySelectorAll("[data-gwlink]").forEach(b=>b.onclick=()=>{ const o=G.gone?.[+b.dataset.gwlink], r=o&&o.sug!=null?G.goneCand?.[o.sug]:null; if(!o||!r) return; o.linked=true; gwLink(r,o.id,"vermutlich neuer SS-Code"); gwPairNow(); });
  document.querySelectorAll("[data-gwcand]").forEach(b=>b.onclick=()=>{ const [i,k]=b.dataset.gwcand.split(":").map(Number), r=G.rows[i], c=r?.eanCand?.[k]; if(!c) return; if(G.rows.some(x=>x!==r&&x.pid===c.id)) return toast("Dieser etron-Artikel ist schon einer anderen Zeile der Liste zugeordnet.",6000); r.eanCand=null; gwLink(r,c.id,"neue EAN, gleicher SS-Code"); gwPairNow(); });
  const go=$("#gw-go"); if(go) go.onclick=async()=>{ const todo=G.rows.filter(r=>r.pv&&(r.pv.ch.length||r.pv.lineCh.length)&&r.on!==false&&!r.done&&gwWork(r)); if(!todo.length) return;
    if(!G.sure){ G.sure=true; go.textContent=`Wirklich ${todo.length} Artikel in etron ändern?`; return; } G.sure=false; G.busy=true; G.stop=false; draw(); let ok=0;
    for(let i=0;i<todo.length&&!G.stop;i+=20){ const part=todo.slice(i,i+20); G.st=`… übernehme: ${i} von ${todo.length}`; draw();
      try{ const res=await etronCall("art_prices",{supplier:ART.f.supplier||"",hf:artMap().herst||"",deField:artGwDeField(),items:part.map(r=>({id:r.pid,vk:r.pv.ch.includes("VK")?r.vk:null,ek:r.pv.ch.includes("EK")||r.pv.lineCh.length?r.ek:null,code:r.supcode,setCode:r.pv.ch.includes("Lief.-Nr.")&&!!r.codeOn,ean:r.pv.ch.includes("EAN")&&r.eanOn?r.ean:"",setEan:r.pv.ch.includes("EAN")&&!!r.eanOn,name:r.pv.ch.includes("Name")?(artGwUseEn(r)?r.en:r.name):"",deName:r.pv.ch.includes("DE-Name")?r.name:"",herst:r.pv.ch.includes("Herstellercode")?r.ss:"",minq:r.pv.ch.includes("Min")?artGwMinQ(r):null}))}); for(const o of res.rows||[]){ const r=part.find(x=>x.pid===o.id); if(r){ if(o.err) r.err=o.err; else { r.done=true; ok++; } } } }
      catch(e){ part.forEach(r=>r.err=String(e.message||e)); } }
    G.busy=false; G.st=`<span class="ok">✓ ${ok} Artikel in etron aktualisiert.</span>`; dlog("INFO",`GW-Preisabgleich: ${ok} Artikel aktualisiert`); draw();
    try{ G.xl=await gwExport(todo,G.stop); }catch(e){ G.xl={err:String(e.message||e)}; } draw(); };
}
// ===== Marktpreise (Tommy, 10.12., vb-v320): Asmodee nennt keine UVP → Vergleich heo-UVP, Burst-VK, Siren Games, Fantasywelt (Erweiterung 1.48, nur lesend). VK wählt Tommy per Klick, aufgerundet auf ,50 / ganze Euro =====
const MKT = { res:{}, busy:false };
const mktExtOk = () => /^1\.(4[8-9]|[5-9]\d)/.test(String(S.extOk||""));
// heo: Suche per EAN (Feldname der Abfrage unbekannt → nacheinander versuchen, funktionierende Form merken)
const MK_HEOQ = ["barcodes.barcode==","barcode==","ean==","barcodes=="];
async function mktHeo(ean){ if(!ean) return {note:"keine EAN"}; let P=null; try{ P=heoProf(await heoCfg()); }catch(e){} if(!P||!S.extOk) return {note:"heo nicht eingerichtet"};
  const qs=[store("vb.heoeanq"),...MK_HEOQ].filter((x,i,a)=>x&&a.indexOf(x)===i); let err="";
  for(const q of qs){ let j; try{ j=await heoGet(P,"/catalog/products?query="+encodeURIComponent(q+ean)); }catch(e){ err=String(e.message||e); if(/Shop-IP|403|Anmeldung/i.test(err)) return {note:/403|Shop-IP/.test(err)?"nur im Shop":"heo-Fehler"}; continue; }
    const L=Array.isArray(j)?j:Array.isArray(j?.content)?j.content:[]; const ok=L.map(x=>heoMap({content:[x]},"")).filter(Boolean).find(o=>o.ean===ean||(o.eanOld||[]).includes(ean));
    /* Abfrage wirkt, wenn sie den Artikel findet oder nichts liefert (ohne Filter käme der ganze Katalog) */ if(ok||!L.length) store("vb.heoeanq",q); if(ok) return ok.vk>0?{price:ok.vk,nr:ok.supcode,url:ok.url}:{note:"ohne UVP"}; if(!L.length) return {note:"nicht bei heo"}; }
  return {note:err?"heo-Fehler":"nicht bei heo"}; }
// Burst: aus der geladenen Artikelliste (empfohlener/gebundener VK, deutscher Preis)
function mktBurst(ean, sku){ const B=ART.BS; if(!B) return {note:"Liste nicht geladen"}; const ie=B.H.indexOf("ean/isbn"), ia=B.H.indexOf("artikelnummer"), iv=B.H.indexOf("empfohlener verkaufspreis");
  const r=B.raw.find(r=>ean&&String(r[ie]||"").replace(/\D/g,"")===ean)||B.raw.find(r=>sku&&String(r[ia]||"").trim().toUpperCase()===String(sku).toUpperCase()); if(!r) return {note:"nicht bei Burst"};
  const v=priceOf(String(r[iv]??"")); return v>0?{price:v,nr:String(r[ia]||"")}:{note:"ohne VK"}; }
async function mktApp(ean, sku){ ean=String(ean||"").replace(/\D/g,""); const h=await mktHeo(ean).catch(()=>({note:"heo-Fehler"})), b=mktBurst(ean,sku);
  return {heo:h.price?h:null, burst:b.price?b:null, heoNote:h.note||"", bsNote:b.note||""}; }
async function mktAll(ean, sku, force){ ean=String(ean||"").replace(/\D/g,""); sku=String(sku||"").trim(); const k=ean+"|"+sku.toUpperCase();
  const [a,sh]=await Promise.all([mktApp(ean,sku), mktExtOk()?extSend({type:"mktfind",ean,sku,force:!!force}).catch(e=>({error:String(e.message||e)})):Promise.resolve({error:"Erweiterung 1.48 nötig"})]);
  return MKT.res[k]={...a,shops:sh,t:Date.now()}; }
const mktKey = (ean, sku) => String(ean||"").replace(/\D/g,"")+"|"+String(sku||"").trim().toUpperCase();
// Anzeige: Preise als Knöpfe (data-mkp = Preis, data-mkt = Ziel), reduzierte Preise mit altem Preis daneben
function mktHtml(R, tgt){ if(!R) return ""; const eur=x=>x.toFixed(2).replace(".",","), sh=R.shops||{};
  const chip=(lab,x,txt,link)=>`<span style="margin-right:10px;white-space:nowrap"><span class="muted">${lab}</span> ${x&&x.price?`<button type="button" class="sm" data-mkp="${x.price}" data-mkt="${esc(tgt)}" title="Als VK übernehmen: ${eur(vkHalfUp(x.price))} €">${eur(x.price)} €</button>${x.old?` <s class="muted">${eur(x.old)} €</s>`:""}${x.url?` <a href="${esc(x.url)}" target="_blank" rel="noopener" title="Seite öffnen">↗</a>`:""}`:link?`<a href="${esc(link)}" target="_blank" rel="noopener" class="muted">${esc(txt)}</a>`:`<span class="muted">${esc(txt||"–")}</span>`}</span>`;
  const st=x=>!x?"–":x.wall?"Bot-Prüfung, selbst ansehen":x.err?"Fehler":"nicht gefunden";
  return `<span>${chip("heo-UVP",R.heo,R.heoNote||"keine")}${chip("Burst",R.burst,R.bsNote||"keine")}${sh.error?`<span class="bad">${esc(sh.error)}</span>`:chip("Siren",sh.siren?.price?sh.siren:null,st(sh.siren),sh.siren?.search)+chip("Fantasywelt",sh.fw?.price?sh.fw:null,st(sh.fw),sh.fw?.search)}</span>`; }
// Formular „Ein Artikel“: Knopf neben dem VK
function mktFormHtml(){ const f=ART.f||{}, R=MKT.res[mktKey(f.ean,f.supcode)]; return `<div class="wide row" style="gap:8px;flex-wrap:wrap;align-items:center"><button type="button" class="sm" id="art-mkt" ${MKT.busy?"disabled":""} title="heo-UVP, Burst, Siren Games und Fantasywelt per EAN/Art.-Nr. nachschauen (nur lesend); Klick auf einen Preis übernimmt ihn als VK, aufgerundet auf ,50 €">${MKT.busy?"… suche Marktpreise":"Marktpreise"}</button>${R?mktHtml(R,"form"):'<span class="muted">Vergleichspreise (heo-UVP, Burst, Siren Games, Fantasywelt)</span>'}</div>`; }
function bindMkt(){ const b=$("#art-mkt"); if(b) b.onclick=async()=>{ const f=ART.f||{}; if(!f.ean&&!f.supcode) return toast("Bitte zuerst EAN oder Lieferanten-Art.-Nr. eintragen."); MKT.busy=true; const box=$("#art-mktbox"); if(box) box.innerHTML=mktFormHtml();
    try{ await mktAll(f.ean,f.supcode,MKT.res[mktKey(f.ean,f.supcode)]!=null); }catch(e){ toast(String(e.message||e),6000); } MKT.busy=false; const b2=$("#art-mktbox"); if(b2){ b2.innerHTML=mktFormHtml(); bindMkt(); } };
  app.querySelectorAll('[data-mkt="form"]').forEach(x=>x.onclick=()=>{ const v=vkHalfUp(+x.dataset.mkp), t=String(v.toFixed(2)).replace(".",","); ART.f.vk=t; const i=app.querySelector('#art-f [data-af="vk"]'); if(i){ i.value=t; i.dispatchEvent(new Event("input",{bubbles:true})); } toast(`VK ${t} € übernommen.`); }); }
// ===== Asmodee-Preisliste (Tommy, 30.11.): lagernde Artikel abgleichen, EK = Listenpreis − Rabatt, VK um dieselben % erhöhen, auf 0,50 € aufrunden, nie senken =====
function artApParse(rows){ for(let h=0;h<Math.min(rows.length,15);h++){ const H=(rows[h]||[]).map(x=>String(x??"").trim()), f=re=>H.findIndex(x=>re.test(x));
    const iS=f(/^artikel-?nr/i), iE=f(/^ean$/i), iOld=f(/^bis\s/i), iNew=f(/^ab\s/i); if(iS<0||iE<0||iOld<0||iNew<0) continue; const iN=f(/artikelname|bezeichnung/i), iV=f(/^verlag/i);
    const num=v=>{ if(typeof v==="number") return v; const t=String(v??"").trim().replace(/[€\s]/g,""); if(!t) return null; const n=parseFloat(/,\d{1,2}$/.test(t)?t.replace(/\./g,"").replace(",","."):t.replace(/,/g,"")); return isFinite(n)?n:null; };
    const out=[]; for(const r of rows.slice(h+1)){ const sku=String(r[iS]??"").trim(); if(!sku) continue; const o=num(r[iOld]), n=num(r[iNew]); if(n==null) continue;
      out.push({sku,name:iN>=0?String(r[iN]??"").trim():"",ean:String(r[iE]??"").replace(/\D/g,""),verlag:iV>=0?String(r[iV]??"").trim():"",old:o,neu:n}); }
    return out.length?{rows:out,colOld:H[iOld],colNew:H[iNew]}:null; } return null; }
const vkHalfUp = x => Math.ceil(Math.round(x*100)/50-1e-9)/2;
function artApCalc(){ const P=ART.AP; if(!P||!P.items) return []; const bySku=new Map(), byEan=new Map(); for(const r of P.rows){ bySku.set(r.sku.toUpperCase(),r); if(r.ean) byEan.set(r.ean,r); }
  return P.items.map(it=>{ const r=(it.line&&bySku.get(it.line.code.toUpperCase()))||(it.herst&&bySku.get(it.herst.toUpperCase()))||(it.ean&&byEan.get(it.ean))||(it.xbc||[]).map(e=>byEan.get(e)).find(Boolean)||null; if(!r) return null;
    const disc=it.line&&it.line.disc!=null?it.line.disc:11, ek=Math.round(r.neu*(1-disc/100)*100)/100, done=it.line?Math.abs(it.line.price-r.neu)<0.005:true; /* ohne Asmodee-Einkaufszeile nichts ändern (Tommy 08.12.: nur die Einkaufszeile des bearbeiteten Lieferanten; Kostenpreis nie) */ const oldEk=it.line?Math.round(it.line.price*(100-disc))/100:null;
    const f=r.old>0?r.neu/r.old:1, vk0=done||f<=1||!(it.vk>0)?it.vk:Math.max(it.vk,vkHalfUp(it.vk*f)), ov=P.vkOv?.[String(it.id)], vk=ov!=null?ov:vk0; /* vb-v320: per Klick auf einen Marktpreis gewählter VK (Tommy) */
    const ch=ov!=null?Math.abs(ov-(it.vk||0))>=0.005||(!done&&Math.abs(it.line.price-r.neu)>=0.005):!done&&(Math.abs(vk-it.vk)>=0.005||Math.abs(it.line.price-r.neu)>=0.005);
    const net=vk/1.2, m=net-ek, key=String(it.id);
    // Neue EAN (neue Verpackung) bzw. neue Asmodee-Artikelnummer (Tommy, 08.12.): nur mit eigenem Haken übernehmen
    const eanChg=!!(it.ean&&r.ean&&it.ean!==r.ean&&!(it.xbc||[]).includes(r.ean)), codeChg=!!(it.line&&it.line.code&&r.sku&&it.line.code.toUpperCase()!==r.sku.toUpperCase()), fix=(eanChg&&!!P.eanOn?.[key])||(codeChg&&!!P.codeOn?.[key]);
    return {it,r,disc,ek,oldEk,vk,vk0,ov,f,done,ch,eanChg,codeChg,fix,marge:net>0?Math.round(m/net*100):null,key}; }).filter(Boolean).sort((a,b)=>a.it.name.localeCompare(b.it.name,"de")); }
const apTodo = () => { const P=ART.AP; return artApCalc().filter(e=>(P.all||e.it.qty>0)&&((e.ch&&P.off?.[e.key]!==true)||e.fix)); };
// Blätter vorab bauen (vor dem Nachführen der Werte), Speichern danach mit paExport
function apSheets(todo,okSet,errs,stop){ const P=ART.AP; todo=todo||[]; okSet=okSet||new Set(); errs=errs||{}; const C=artApCalc();
  const H=["Artikel","etron-ID","SKU","EAN","Bestand","Listenpreis alt","Listenpreis neu","Rabatt %","EK alt","EK neu","Mischpreis","VK alt","VK neu","Marge %","Code/EAN","Status"], st=e=>okSet.has(String(e.it.id))?"übernommen":errs[e.it.id]?"Fehler: "+errs[e.it.id]:stop?"angehalten":todo.some(t=>t.key===e.key)?"nicht übernommen":"nur angezeigt";
  const cTxt=e=>[e.codeChg?`SKU ${e.it.line.code} → ${e.r.sku}${P.codeOn?.[e.key]?"":" (nicht übernommen)"}`:"",e.eanChg?`EAN ${e.it.ean} → ${e.r.ean}${P.eanOn?.[e.key]?"":" (nicht übernommen)"}`:""].filter(Boolean).join("; ");
  const row=e=>[e.it.name,e.it.id,e.r.sku,e.it.ean||e.r.ean||"",e.it.qty,n2(e.r.old),n2(e.r.neu),e.disc,n2(e.oldEk),n2(e.ek),n2(e.it.ek),n2(e.it.vk),n2(e.vk),e.marge??"",cTxt(e),st(e)];
  const skip=C.filter(e=>(P.all||e.it.qty>0)&&(e.ch||e.eanChg||e.codeChg)&&!todo.some(t=>t.key===e.key)).map(e=>{ const x=row(e); if(x[15]==="nur angezeigt"&&e.ch) x[15]="abgewählt"; return x; });
  const cc=C.filter(e=>e.eanChg||e.codeChg), mv=(P.other||[]).filter(o=>o.moved), gone=(P.other||[]).filter(o=>!o.moved);
  const extra=[{name:"Code-EAN geändert",head:["Artikel","etron-ID","SKU alt","SKU neu","EAN alt","EAN neu","Status"],rows:[...cc.map(e=>[e.it.name,e.it.id,e.it.line?.code||"",e.codeChg?e.r.sku:"",e.it.ean||"",e.eanChg?e.r.ean:"",st(e)]),...mv.map(o=>[o.name,o.id,o.code,o.moved,o.ean||"","","SKU umgestellt (ähnlicher Name)"])]},
    {name:"Weggefallen",head:["Artikel in etron","etron-ID","SKU","EAN","Bestand","Vorschlag: vermutlich neu als"],rows:gone.map(o=>{ const c=o.sug!=null?P.newRows?.[o.sug]:null; return [o.name,o.id,o.code,o.ean||"",o.qty??"",c?`${c.name} (${c.sku})`:""]; })},
    {name:"Neu im Sortiment",head:["Name","SKU","EAN","Verlag","Listenpreis neu"],rows:(P.newRows||[]).filter(r=>!mv.some(o=>o.moved===r.sku)).map(r=>[r.name,r.sku,r.ean||"",r.verlag||"",n2(r.neu)])}];
  return ["Asmodee",H,todo.map(row),skip,extra]; }
const apExport = async (...a) => paExport(...apSheets(...a));
function apGoneHtml(){ const P=ART.AP; const L=(P.other||[]).filter(o=>o.id); if(!L.length) return "";
  return `<details><summary>${L.length} Asmodee-Artikel in etron stehen nicht in der Preisliste${L.some(o=>!o.moved&&o.sug!=null)?`, davon ${L.filter(o=>!o.moved&&o.sug!=null).length} vermutlich mit neuer Artikelnummer`:""}</summary>
    <p class="muted">„SKU umstellen“ setzt Lief.-Nr. und Herstellercode des vorhandenen Artikels auf die neue Asmodee-Nummer (z. B. Neuauflage). Danach noch einmal „Mit etron abgleichen“, dann erscheinen Preis und eine evtl. neue EAN.</p>
    <div class="tablebox scroll" style="max-height:45vh"><table><thead><tr><th>Artikel in etron</th><th>SKU</th><th>EAN</th><th>Bestand</th><th>Vorschlag aus der Preisliste</th></tr></thead><tbody>
    ${L.slice(0,600).map(o=>{ const i=P.other.indexOf(o), c=o.sug!=null?P.newRows?.[o.sug]:null; return `<tr><td>${esc(o.name)}${artLink(o.id)}</td><td class="mono">${esc(o.code)}</td><td class="mono">${esc(o.ean||"")}</td><td>${o.qty??""}</td><td>${o.moved?`<span class="ok">✓ SKU auf ${esc(o.moved)} umgestellt</span>`:o.err?`<span class="bad">${esc(o.err)}</span>`:c?`${esc(c.name)} <span class="mono">${esc(c.sku)}</span>${c.ean?` <span class="mono muted">${esc(c.ean)}</span>`:""} <span class="muted">(${Math.round(o.sim*100)} % gleiche Wörter)</span> <button type="button" class="sm" data-apmove="${i}">SKU umstellen</button>`:'<span class="muted">kein ähnlicher neuer Artikel</span>'}</td></tr>`; }).join("")}</tbody></table></div></details>`; }
function artApHtml(){ const P=ART.AP; if(!P) return ""; const busy=!!P.busy, C=artApCalc(), V=C.filter(e=>P.all||e.it.qty>0), todo=apTodo(), eur=x=>x==null?"–":x.toFixed(2).replace(".",",");
  return `<div class="card"><h2>Asmodee-Preisliste</h2><p class="muted">${esc(P.src)}: ${P.rows.length} Artikel (${esc(P.colOld)} → ${esc(P.colNew)}). EK = neuer Listenpreis − Rabatt der Einkaufszeile (sonst 11 %), geändert wird nur die Asmodee-Einkaufszeile; der Kostenpreis (Mischpreis) bleibt unverändert. VK steigt um dieselben % wie der Listenpreis, aufgerundet auf 0,50 €, wird nie gesenkt. Schon angepasste Artikel (Listenpreis in etron = neuer Preis) bleiben unverändert.</p>
    <div class="row" style="gap:10px;flex-wrap:wrap;align-items:center"><button type="button" class="pri" id="ap-chk" ${busy?"disabled":""}>Mit etron abgleichen</button><label class="row" style="gap:6px"><input type="checkbox" id="ap-all" ${P.all?"checked":""}> auch Artikel ohne Bestand</label>
      ${P.items?`<button type="button" id="ap-go" ${busy||!todo.length?"disabled":""}>${todo.length} Artikel in etron ändern</button>`:""}${busy?`<button type="button" id="ap-stop">Anhalten</button>`:""}${P.items?(P.mkBusy?`<button type="button" id="ap-mkstop">Marktpreise anhalten</button>`:`<button type="button" id="ap-mk" ${busy?"disabled":""} title="heo-UVP, Burst, Siren Games und Fantasywelt für die angezeigten Artikel nachschauen, nacheinander (nur lesend). Klick auf einen Preis setzt ihn als neuen VK, aufgerundet auf ,50 €.">Marktpreise holen (${V.filter(e=>!MKT.res[mktKey(e.it.ean||e.r.ean,e.r.sku)]).length})</button>`):""}<button type="button" class="sm" id="ap-x" ${busy?"disabled":""}>Liste schließen</button></div>${P.mkSt?`<p>${P.mkSt}</p>`:""}
    ${P.st?`<p>${P.st}</p>`:""}${paStatusHtml(P.xl,"ap-xl")}${P.items&&!busy?`<p><button type="button" class="sm" id="ap-xlnow" title="Speichert den aktuellen Stand als Excel in der Dropbox, ohne etwas in etron zu ändern">Änderungsliste jetzt als Excel archivieren</button></p>`:""}
    ${P.items?`<p class="muted">${V.length} Artikel${P.all?"":" mit Bestand"} gefunden, davon ${V.filter(e=>e.done).length} schon aktuell${C.length-V.length?`, ${C.length-V.length} ohne Bestand ausgeblendet`:""}.</p>
    <div class="tablebox scroll" style="max-height:65vh"><table><thead><tr><th></th><th>Artikel</th><th>SKU</th><th>Bestand</th><th>Listenpreis</th><th>EK alt → neu</th><th>VK alt → neu</th><th>Marge</th><th>Marktpreise <span class="muted">(Klick = neuer VK)</span></th></tr></thead><tbody>
      ${V.map(e=>`<tr${e.ch||e.eanChg||e.codeChg?"":' class="dim"'}><td>${e.ch&&!e.ok?`<input type="checkbox" data-apon="${e.key}" ${P.off?.[e.key]?"":"checked"}>`:e.ok?'<span class="ok">✓</span>':""}</td><td>${esc(e.it.name)}${artLink(e.it.id)}${e.err?` <span class="bad">${esc(e.err)}</span>`:""}${e.codeChg?`<br><label class="row" style="gap:4px;display:inline-flex"><input type="checkbox" data-apcode="${e.key}" ${P.codeOn?.[e.key]?"checked":""}> SKU <span class="mono">${esc(e.it.line.code)}</span> → <b class="mono">${esc(e.r.sku)}</b> übernehmen</label>`:""}${e.eanChg?`<br><label class="row" style="gap:4px;display:inline-flex"><input type="checkbox" data-apean="${e.key}" ${P.eanOn?.[e.key]?"checked":""}> EAN <span class="mono">${esc(e.it.ean)}</span> → <b class="mono">${esc(e.r.ean)}</b> übernehmen <span class="muted">${P.xbc?`(alte EAN bleibt unter „${esc(P.xbc)}“)`:"(alte EAN kommt in die interne Notiz)"}</span></label>`:""}</td><td class="mono">${esc(e.r.sku)}</td><td>${e.it.qty}</td>
        <td>${eur(e.r.old)} → ${eur(e.r.neu)} <span class="muted">${e.f!==1?(e.f>1?"+":"")+String(Math.round((e.f-1)*1000)/10).replace(".",",")+" %":""}</span>${e.done?' <span class="ok">schon aktuell</span>':""}</td>
        <td>${e.it.line?`${eur(e.oldEk)} → <b>${eur(e.ek)}</b> <span class="muted">(−${String(e.disc).replace(".",",")} %)</span>`:'<span class="bad">keine Asmodee-Einkaufszeile (nur über EAN gefunden): wird nicht geändert</span>'} <span class="muted" title="Kostenpreis (Durchschnitt) in etron, wird nicht geändert">Mischpreis ${eur(e.it.ek)}</span></td><td>${eur(e.it.vk)} → <b>${eur(e.vk)}</b>${e.ov!=null?` <span class="muted" title="per Klick auf einen Marktpreis gewählt">(Markt)</span> <button type="button" class="sm" data-apov="${e.key}" title="eigene Wahl zurücknehmen">↺</button>`:""}</td><td>${e.marge!=null?`<span class="${e.marge<20?"bad":""}">${e.marge} %</span>`:"–"}</td><td style="font-size:12px">${(()=>{ const R=MKT.res[mktKey(e.it.ean||e.r.ean,e.r.sku)]; return R?mktHtml(R,"ap:"+e.key):'<span class="muted">–</span>'; })()}</td></tr>`).join("")}</tbody></table></div>
    ${apGoneHtml()}
    ${P.newRows?.length?`<details><summary>Neu im Sortiment: ${P.newRows.length} Zeilen der Preisliste haben in etron keinen Artikel</summary><p class="muted">${P.newRows.slice(0,400).map(r=>esc(r.name)+` (<span class="mono">${esc(r.sku)}</span>)`).join(" · ")}${P.newRows.length>400?" …":""}</p></details>`:P.unmatched?`<p class="muted">${P.unmatched} Zeilen der Preisliste haben in etron keinen Artikel (nicht angelegt).</p>`:""}`:""}</div>`; }
function bindAp(){ const P=ART.AP; if(!P) return; const draw=()=>{ const el=$("#art-ap"); if(el){ el.innerHTML=artApHtml(); bindAp(); } };
  const x=$("#ap-x"); if(x) x.onclick=()=>{ ART.AP=null; draw(); };
  /* vb-v320: Marktpreise (Tommy, 10.12.): nacheinander für die angezeigten Artikel; Klick auf einen Preis = neuer VK (aufgerundet auf ,50 €) */
  app.querySelectorAll('[data-mkt^="ap:"]').forEach(b=>b.onclick=()=>{ const k=b.dataset.mkt.slice(3); (P.vkOv=P.vkOv||{})[k]=vkHalfUp(+b.dataset.mkp); if(P.off) P.off[k]=false; P.sure=false; draw(); });
  app.querySelectorAll("[data-apov]").forEach(b=>b.onclick=()=>{ if(P.vkOv) delete P.vkOv[b.dataset.apov]; P.sure=false; draw(); });
  { const ms=$("#ap-mkstop"); if(ms) ms.onclick=()=>{ P.mkStop=true; ms.disabled=true; }; }
  { const mb=$("#ap-mk"); if(mb) mb.onclick=async()=>{ if(!mktExtOk()) toast("Für Siren Games und Fantasywelt braucht es Erweiterung 1.48 (Link oben bei etron-Artikel anlegen). heo und Burst kommen trotzdem.",8000);
      const L=artApCalc().filter(e=>(P.all||e.it.qty>0)&&!MKT.res[mktKey(e.it.ean||e.r.ean,e.r.sku)]); P.mkBusy=true; P.mkStop=false; let n=0;
      for(const e of L){ if(P.mkStop) break; P.mkSt=`… Marktpreise ${n+1} von ${L.length}: ${esc(e.it.name)}`; draw(); try{ await mktAll(e.it.ean||e.r.ean,e.r.sku); }catch(err){} n++; }
      P.mkBusy=false; P.mkSt=`<span class="ok">✓ Marktpreise für ${n} Artikel geholt${P.mkStop?" (angehalten)":""}.</span> Siren/Fantasywelt werden 7 Tage gemerkt.`; draw(); }; } { const xb=$("#ap-xl"); if(xb) xb.onclick=()=>{ if(P.xl?.blob) paDownload(P.xl.blob,P.xl.fn); }; } const a=$("#ap-all"); if(a) a.onchange=()=>{ P.all=a.checked; draw(); }; const st=$("#ap-stop"); if(st) st.onclick=()=>{ P.stop=true; };
  app.querySelectorAll("[data-apon]").forEach(c=>c.onchange=()=>{ (P.off=P.off||{})[c.dataset.apon]=!c.checked; P.sure=false; const g=$("#ap-go"); if(g) g.textContent=`${apTodo().length} Artikel in etron ändern`; });
  app.querySelectorAll("[data-apean]").forEach(c=>c.onchange=()=>{ (P.eanOn=P.eanOn||{})[c.dataset.apean]=c.checked; P.sure=false; draw(); });
  app.querySelectorAll("[data-apcode]").forEach(c=>c.onchange=()=>{ (P.codeOn=P.codeOn||{})[c.dataset.apcode]=c.checked; P.sure=false; draw(); });
  { const xn=$("#ap-xlnow"); if(xn) xn.onclick=async()=>{ xn.disabled=true; try{ P.xl=await apExport([],null,null,false); }catch(e){ P.xl={err:String(e.message||e)}; } draw(); }; }
  app.querySelectorAll("[data-apmove]").forEach(b=>b.onclick=async()=>{ const o=P.other?.[+b.dataset.apmove], r=o&&o.sug!=null?P.newRows?.[o.sug]:null; if(!o||!r) return; b.disabled=true;
    try{ const res=await etronCall("art_prices",{supplier:P.sup,hf:artMap().herst||"",items:[{id:o.id,code:r.sku,setCode:true,herst:artMap().herst?r.sku:""}]}); const x=(res.rows||[])[0]; if(x?.err) o.err=x.err; else { o.moved=r.sku; dlog("INFO",`Asmodee: ${o.name} SKU ${o.code} → ${r.sku}`); P.st=`<span class="ok">✓ ${esc(o.name)}: SKU auf ${esc(r.sku)} umgestellt.</span> Für Preis und EAN bitte noch einmal „Mit etron abgleichen“.`; } }catch(e){ o.err=String(e.message||e); } draw(); });
  const ck=$("#ap-chk"); if(ck) ck.onclick=async()=>{ const sup=(ART.lists?.sup||[]).concat(ART.supX||[]).find(s=>/asmodee/i.test(s.name)); if(!sup) return toast("Lieferant „Asmodee“ in etron nicht gefunden (oben bei Lieferant suchen).",6000);
    P.busy=true; P.st="… lese Asmodee-Artikel aus etron"; draw();
    try{ const r=await etronCall("asm_prices",{supplier:sup.id,skus:P.rows.map(x=>x.sku),eans:P.rows.map(x=>x.ean),hf:artMap().herst||"",disc:!!artMap().disc,otherIds:true}); P.eanOn={}; P.codeOn={}; P.items=r.items||[]; P.other=r.other||[]; P.sup=sup.id; P.xbc=r.xbc||""; P.off={}; for(const it of P.items) if(!it.line) P.off[String(it.id)]=true; /* nur über EAN gefunden, anderer Lieferant: nicht vorausgewählt */
      const C=artApCalc(); if(P.xbc) for(const e of C) if(e.eanChg) P.eanOn[e.key]=true; const hit=new Set(C.map(e=>e.r.sku)); P.newRows=P.rows.filter(x=>!hit.has(x.sku)); P.unmatched=P.newRows.length; paPair(P.other.filter(o=>o.id),P.newRows); P.st=`<span class="ok">✓ ${C.length} Artikel der Preisliste in etron gefunden.</span> Bitte prüfen, dann „in etron ändern“.`; }
    catch(e){ P.st=`<span class="bad">✗ ${esc(e.message||e)}</span>`; } P.busy=false; draw(); };
  const go=$("#ap-go"); if(go) go.onclick=async()=>{ const todo=apTodo(); if(!todo.length) return;
    if(!P.sure){ P.sure=true; go.textContent=`Wirklich ${todo.length} Artikel in etron ändern?`; return; } P.sure=false; P.busy=true; P.stop=false; draw(); let ok=0, bad=0; const okSet=new Set(), errs={};
    for(let i=0;i<todo.length&&!P.stop;i+=20){ const part=todo.slice(i,i+20); P.st=`… ändere Preise: ${i} von ${todo.length}`; draw();
      try{ const res=await etronCall("art_prices",{supplier:P.sup,discF:!!artMap().disc,hf:artMap().herst||"",items:part.map(e=>{ const pr=e.ch&&P.off?.[e.key]!==true, sc=e.codeChg&&!!P.codeOn?.[e.key], se=e.eanChg&&!!P.eanOn?.[e.key]; return {id:e.it.id,vk:pr?e.vk:null,ek:pr?e.ek:null,ekList:pr?e.r.neu:null,disc:pr?e.disc:null,code:e.r.sku,setCode:sc,herst:sc&&artMap().herst?e.r.sku:"",ean:se?e.r.ean:"",setEan:se}; })}); for(const o of res.rows||[]){ if(o.err){ errs[o.id]=o.err; bad++; } else { okSet.add(String(o.id)); ok++; } } }
      catch(e){ part.forEach(x=>errs[x.it.id]=String(e.message||e)); bad+=part.length; } }
    const xlS=apSheets(todo,okSet,errs,P.stop); for(const it of P.items){ if(okSet.has(String(it.id))){ const e=todo.find(t=>t.it.id===it.id); const pr=e.ch&&P.off?.[e.key]!==true; if(pr){ it.vk=e.vk; if(it.line){ it.line.price=e.r.neu; it.line.disc=e.disc; } } if(e.codeChg&&P.codeOn?.[e.key]&&it.line) it.line.code=e.r.sku; if(e.eanChg&&P.eanOn?.[e.key]) it.ean=e.r.ean; } }

    P.busy=false; P.st=`<span class="ok">✓ ${ok} Artikel in etron aktualisiert.</span>${bad?` <span class="bad">${bad} Fehler: ${esc(Object.values(errs)[0]||"")}</span>`:""}${P.stop?" (angehalten)":""}`; dlog("INFO",`Asmodee-Preisabgleich: ${ok} Artikel aktualisiert`); draw();
    try{ P.xl=await paExport(...xlS); }catch(e){ P.xl={err:String(e.message||e)}; } draw(); };
}
function artListLoad(rows, src){ rows=(rows||[]).map(r=>r.map(x=>x instanceof Date?x.toISOString().slice(0,10):String(x??"").trim())).filter(r=>r.some(Boolean)); if(!rows.length) return toast("Keine Zeilen gefunden.");
  const head=rows[0], hits=ART_COLS.filter(([k])=>head.some(h=>ART_GUESS[k].test(h))).length, hasHead=hits>=2;
  let map={}; const used=new Set(); if(hasHead) for(const [k] of ART_COLS){ const i=head.findIndex((h,j)=>!used.has(j)&&ART_GUESS[k].test(h)); if(i>=0){ map[k]=i; used.add(i); } }
  if(!hasHead) map=artGuessCols(rows); /* vb-v324: Liste ohne Kopfzeile (z. B. Ravensburger-Vorbestellliste) → Spalten am Inhalt erkennen */
  ART.L={src,raw:rows,hasHead,map,heo:false,rows:null,checked:false}; artListApply(); render(); }
/* vb-v324 (Tommy, 11.12., Lorcana Set 15): Spalten einer Liste ohne Kopfzeile am Inhalt erkennen: EAN (8/12/13/14 Ziffern), Name (längster Text), Lief.-Nr. (Nummer/Code), EK + VK (erste/zweite Preisspalte), Release (Datum/Monat). Menge wird nicht geraten. */
function artGuessCols(rows){ const R=rows.slice(0,40), nc=Math.max(0,...R.map(r=>r.length)), map={}, used=new Set(), share=(i,re)=>{ const v=R.map(r=>String(r[i]??"").trim()).filter(x=>x&&x!=="-"); return v.length?v.filter(x=>re.test(x)).length/v.length:0; }, filled=i=>R.filter(r=>String(r[i]??"").trim()).length/R.length;
  const take=(k,test)=>{ for(let i=0;i<nc;i++){ if(used.has(i)||filled(i)<0.5) continue; if(test(i)){ map[k]=i; used.add(i); return; } } };
  take("url",i=>share(i,/^https?:\/\//i)>=0.8); take("ean",i=>share(i,/^(\d{8}|\d{12,14})$/)>=0.8);
  take("release",i=>share(i,new RegExp("^(\\d{1,2}\\.\\d{1,2}\\.\\d{2,4}|\\d{4}-\\d{2}-\\d{2}|(\\d{1,2}\\.\\s*)?("+ART_MONTHS.map(m=>m[0]).join("|")+")\\w*\\.?(\\s+\\d{4})?|q[1-4]\\s*\\d{2,4})$","i"))>=0.8);
  { const P=[]; for(let i=0;i<nc;i++) if(!used.has(i)&&filled(i)>=0.5&&share(i,/^€?\s*\d{1,3}(?:[.\s]\d{3})*[,.]\d{2}\s*€?$/)>=0.8) P.push(i); if(P.length>=2){ map.ek=P[0]; map.vk=P[1]; used.add(P[0]); used.add(P[1]); } else if(P.length===1){ map.ek=P[0]; used.add(P[0]); } }
  { const avg=i=>{ const v=R.map(r=>String(r[i]??"").trim()).filter(Boolean); return v.length?v.reduce((a,x)=>a+x.length,0)/v.length:0; }; /* vb-v325: sehr lange Texte (Ø ≥ 150 Zeichen) = Langtext, sonst längster Text = Name */
    for(let i=0;i<nc;i++) if(!used.has(i)&&filled(i)>=0.5&&avg(i)>=150&&map.desc==null){ map.desc=i; used.add(i); }
    let best=-1, bl=0; for(let i=0;i<nc;i++){ if(used.has(i)) continue; if(share(i,/[a-zäöü]{3}/i)<0.8) continue; const l=avg(i); if(l>bl){ bl=l; best=i; } } if(best>=0){ map.name=best; used.add(best); } }
  take("supcode",i=>share(i,/^(?=.*\d)[A-Z0-9][A-Z0-9.\/-]{3,19}$/i)>=0.8&&share(i,/^\d{1,3}$/)<0.5);
  return map; }
const ART_MONTHS=[["jan",1],["feb",2],["mär",3],["maer",3],["mar",3],["apr",4],["mai",5],["may",5],["jun",6],["jul",7],["aug",8],["sep",9],["okt",10],["oct",10],["nov",11],["dez",12],["dec",12]];
const ART_MONTH_DE=["Januar","Februar","März","April","Mai","Juni","Juli","August","September","Oktober","November","Dezember"];
/* vb-v324: Release-Angabe der Liste → {iso (nur bei vollem Datum), txt für Notiz/Kurztext}. „Februar“ ohne Jahr = nächster Februar */
function artRelParse(t){ t=String(t||"").trim(); if(!t||t==="-") return {iso:"",txt:""}; let m;
  if((m=t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))||(m=t.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})$/))){ const iso=isoFix(t); return {iso,txt:iso.split("-").reverse().join(".")}; }
  if(/^\d{5}(\.\d+)?$/.test(t)){ const iso=isoFix(t); return {iso,txt:iso.split("-").reverse().join(".")}; }
  if(m=t.match(/^(?:(\d{1,2})\.\s*)?([a-zäöü]{3,})\.?\s*(\d{4})?$/i)){ const k=m[2].toLowerCase(), mo=(ART_MONTHS.find(([p])=>k.startsWith(p))||[])[1]; if(mo){ const now=new Date(), y=m[3]?+m[3]:(mo<now.getMonth()+1?now.getFullYear()+1:now.getFullYear()); if(m[1]){ const iso=`${y}-${String(mo).padStart(2,"0")}-${m[1].padStart(2,"0")}`; return {iso,txt:iso.split("-").reverse().join(".")}; } return {iso:"",txt:`${ART_MONTH_DE[mo-1]} ${y}`}; } }
  return {iso:"",txt:t.slice(0,40)}; }
/* vb-v324 (Tommy 09.12./11.12.): VK aus Listen immer auf ,50 bzw. ganze Euro aufrunden (143,76 → 144; 5,99 → 6; 19,20 → 19,50) */
const vkHalf = x => x==null?null:Math.ceil(Math.round(x*100)/50-1e-9)/2;
/* vb-v324: Display aus Liste ohne Link: „Disp 24“, „Display 24“, „Display (24 Booster)“ → Anzahl Booster */
function artListDispN(name){ const t=String(name||""); if(!/\bdisp(lay)?\b/i.test(t)||artPackN(t)>1||/prerelease/i.test(t)) return 0; const m=t.match(/\bdisp(?:lay)?\.?\s*(?:\(\s*)?(\d{1,3})\b/i); const n=m?+m[1]:artDispN({name:t.replace(/\bdisp\b\.?/i,"Display")}); return n>=2&&n<=200?n:0; }
/* vb-v324: Booster zum Display in der Liste finden: erst wie bisher (artIsBoosterOf), sonst Namen ohne „VKK/Display/Disp N/Booster/(N Booster)“ vergleichen, Sprache muss passen */
const artPairKey = n => norm(String(n||"").replace(/\bVKK\b/ig," ").replace(/\bdisp(?:lay)?\b\.?\s*(?:\(\s*)?(?:\d{1,3}\b)?\s*(?:x\s*)?(?:boosters?|packs?)?\s*\)?/ig," ").replace(/\(\s*\d{1,3}\s*(?:x\s*)?(?:boosters?|packs?)\s*\)/ig," ").replace(/\bbooster(?:\s*packs?)?\b/ig," ")).replace(/\s+/g," ").trim();
function artListBoosterOf(rows, d){ return rows.find(x=>x!==d&&!(parseInt(x.dispN,10)>1)&&artIsBoosterOf(x.name,d.name))||rows.find(x=>x!==d&&!(parseInt(x.dispN,10)>1)&&/booster/i.test(x.name)&&!/\bdisp(lay)?\b/i.test(x.name)&&artPairKey(x.name)===artPairKey(d.name)); }
function artListApply(){ const L=ART.L; const body=L.hasHead?L.raw.slice(1):L.raw; const g=(r,k)=>L.map[k]!=null?String(r[L.map[k]]||"").trim():"";
  L.rows=body.slice(0,300).map(r=>({url:(u=>isCube(u)||isCubeDe(u)||isBurst(u)||isHeo(u)||isBf(u)||isAsm(u)||isAmigo(u)||isPg(u)?u:"")(g(r,"url")),name:g(r,"name"),supcode:g(r,"supcode"),code:g(r,"code"),ean:g(r,"ean").replace(/\D/g,""),ek:priceOf(g(r,"ek")),vk:vkHalf(priceOf(g(r,"vk"))),qty:parseInt(g(r,"qty"),10)||null,...(g(r,"desc")?{desc:g(r,"desc")}:{}),...(rl=>({release:rl.iso,...(rl.txt?{note:"Release: "+rl.txt,relShort:"Release: "+rl.txt}:{})}))(artRelParse(g(r,"release"))),on:true,st:""})).filter(r=>r.name||r.supcode||r.code||r.ean);
  for(const r of L.rows){ const n=artListDispN(r.name); if(n>1){ r.dispN=n; r.name=r.name.replace(/^VKK\s+/i,"").replace(/\bdisp(?:lay)?\.?\s*(\d{1,3})\b/i,"Display").replace(/\s{2,}/g," ").trim(); } } /* vb-v324: Display als Set aus N Boostern (Lorcana „Disp 24“ → Name „… Display“, VKK = Verkaufskarton weg) */
  L.checked=false; L.more=Math.max(0,body.length-300);
  /* vb-v323: Lieferant kommt aus den Links der Liste, nicht aus dem Formular (Fehler 10.12.: Army-Painter-Links von cubegolem.si landeten bei Asmodee) */
  { const u=L.rows.map(r=>r.url).filter(Boolean); const ids=[...new Set(u.map(artSupIdFor).map(String))]; if(u.length&&ids.length===1&&ids[0]!=="null"&&ids[0]!=="undefined"){ if(String(ART.f.supplier)!==ids[0]){ ART.f.supplier=ids[0]; artDefSave({supplier:ART.f.supplier}); } toast(`Lieferant aus den Links übernommen: ${artSupName()}`,6000); } } }
/* vb-v323: Lieferant (etron-ID) zu einem Lieferanten-Link; null = unbekannt/Liste nicht geladen */
function artSupIdFor(u){ if(!u) return null; const all=(ART.lists?.sup||[]).concat(ART.supX||[]); const f=re=>all.find(x=>re.test(x.name))?.id??null;
  if(isPg(u)) return f(/pegasus/i); if(isBurst(u)) return all.find(x=>+x.id===BS_ID)?.id??f(/\bburst\b/i); if(isAmigo(u)) return f(/amigo/i); if(isAsm(u)) return f(/asmodee/i); if(isBf(u)) return f(/blackfire/i);
  if(isCubeDe(u)) return all.find(x=>+x.id===CG_DE_ID)?.id??f(/cube\s*golem.*deutschland/i); if(isCube(u)) return f(/cube\s*golem(?!.*deutschland)/i); if(isHeo(u)) return f(/\bheo\b/i); return null; }
function artSupReFor(u){ return isPg(u)?/pegasus/i:isBurst(u)?/\bburst\b/i:isAmigo(u)?/amigo/i:isAsm(u)?/asmodee/i:isBf(u)?/blackfire/i:isCubeDe(u)?/cube\s*golem.*deutschland/i:isCube(u)?/cube\s*golem(?!.*deutschland)/i:isHeo(u)?/\bheo\b/i:null; }
/* vb-v323: Zeilen, deren Link zu einem anderen Lieferanten gehört als oben gewählt → Anlegen/Übernehmen sperren */
function artSupClash(rows){ const sel=String(ART.f.supplier||""); const bad=[]; for(const r of rows){ if(!r.url) continue; const id=artSupIdFor(r.url); if(id==null){ if(!(ART.lists?.sup||[]).length) bad.push({r,why:"Lieferantenliste noch nicht geladen"}); continue; } if(String(id)!==sel&&!artSupReFor(r.url)?.test(artSupName())) bad.push({r,id}); } return bad; }
function artSupClashMsg(bad){ if(!bad.length) return ""; const nm=id=>((ART.lists?.sup||[]).concat(ART.supX||[]).find(x=>String(x.id)===String(id))?.name)||"?"; const ex=bad.find(b=>b.id!=null); return `Achtung: ${bad.length} Zeile(n) gehören laut Link ${ex?`zu „${nm(ex.id)}“`:"zu einem anderen Lieferanten"}, oben gewählt ist „${artSupName()}“. Bitte oben den richtigen Lieferanten wählen (bei gemischten Links die Liste je Lieferant aufteilen).`; }
function artListSet(rows, kind, from){ ART.L={src:kind+(from?" ("+from+")":""),setName:from||"",heo:/^heo/.test(kind),bf:/^Blackfire/.test(kind),asm:/^Asmodee/.test(kind),rows:rows.map(r=>({...r,...(r.name?{name:artBrandName(r.name,r.maker)}:{}),on:r.on!==false,st:r.st||""})),checked:false}; /* Zubehör-Marke vorne (Tommy, 12.12.) */
  if(ART.L.bf) for(const r of ART.L.rows){ const n=artListDispN(r.name); if(n>1&&r.dispN==null) r.dispN=n; } /* vb-v331 (Tommy 11.12., Naruto): Blackfire-Displays „(24 Packs)“ als Set aus N Einheiten (Booster/Deck/Double Pack), vorher Einzelartikel */ if(/^Blackfire/.test(kind)) artPickSup(/blackfire/i); if(/^Asmodee/.test(kind)) artPickSup(/asmodee/i); if(/^heo/.test(kind)&&!ART.f.supplier){ artPickHeo(); if(ART.f.supplier) artDefSave({supplier:ART.f.supplier}); } render();
  // heo: gekürzte Namen und fehlende EAN gleich von den heo-Seiten holen (Tommy, 28.11.)
  if(/^heo/.test(kind)) setTimeout(()=>$("#artl-det")?.click(),300); }
function artListHtml(){ const L=ART.L; if(!L||!L.rows) return ""; if(!ART.lists?.cat&&!ART.loading&&(ART.listN||0)<3&&Date.now()-(ART.listT||0)>8000){ ART.listT=Date.now(); ART.listN=(ART.listN||0)+1; setTimeout(()=>artLoadLists(),0); } for(const r of L.rows){ if(r.done) continue; { /* vb-v301: Vorschläge je Zeile merken (640+ Zeilen) */ const sk=[r.name,r.maker,r.pubHint,r.book,r.gw,r.asm,L.asm,ART.f.categ,r.pub,r.pub2,r.categ].join("\u0001"); if(r._sugK===sk&&r._sugL===ART.lists) continue; r._sugL=ART.lists; } if(!r.pub||r.pub===r.pubAuto){ const ap=artAutoPub(r.pubHint?r.name+" "+r.pubHint.replace(/\bAOS\b/g,"Age of Sigmar").replace(/\b40K\b/gi,"Warhammer 40000").replace(/\bPaint\b/gi,"Paint Paints Farben Farbe"):r.name, r.gw?/games\s*workshop|warhammer/i:null, r.gw?"":r.maker); /* GW nur in GW-Kategorien (Tommy, 29.11.) */ const ap2=L.asm||r.asm?artAsmPubFix(ap):ap; if(ap2){ r.pub=ap2; r.pubAuto=ap2; } else if(ap&&r.pub===ap) r.pub=""; }
    if(!r.gw&&(r.pub2==null||r.pub2===r.pub2Auto)){ const q2=artAutoPub2(r.name,r.pub); r.pub2=q2; r.pub2Auto=q2; }
    if(!r.categ||r.categ===r.categAuto){ const ac=r.gw?artGwCateg(r.book):ART.f.categ==="auto"?(r.maker&&!r.gw?artCategFor(r.name,r.maker):artAutoCateg(r.pubHint?r.name+" "+r.pubHint:r.name)):(ART.f.categ||""); r.categ=ac; r.categAuto=ac; } r._sugK=[r.name,r.maker,r.pubHint,r.book,r.gw,r.asm,L.asm,ART.f.categ,r.pub,r.pub2,r.categ].join("\u0001"); } const rows=L.rows, n=rows.filter(r=>r.on).length, busy=!!L.busy, vis=artListVis(L), shown=vis.slice(0,L.show||100);
  const mapUi=L.raw?`<details ${L.checked?"":"open"}><summary>Spalten zuordnen (${esc(L.src)})</summary><div class="form"><label class="row" style="gap:8px"><input type="checkbox" id="artl-head" ${L.hasHead?"checked":""}> Erste Zeile sind Überschriften</label>
    ${ART_COLS.map(([k,lab])=>`<label>${lab}<select data-artmap="${k}"><option value="">– nicht vorhanden –</option>${L.raw[0].map((h,i)=>`<option value="${i}" ${L.map[k]===i?"selected":""}>${esc(L.hasHead?h||"Spalte "+(i+1):"Spalte "+(i+1)+": "+String(h).slice(0,25))}</option>`).join("")}</select></label>`).join("")}</div></details>`:"";
  return `${mapUi}<p><b>${rows.length} Zeilen</b> aus ${esc(L.src)}${L.more?`, ${L.more} weitere nicht übernommen (höchstens 300 auf einmal)`:""}. ${L.heo?"Die Namen in der heo-Bestellung sind gekürzt. „Details von heo holen“ liest für jede Zeile die heo-Seite (voller Name, EAN, UVP, Bild).":""}</p>
    <div class="row">${L.heo||L.wpn||L.bf||L.asm||rows.some(r=>r.url&&!r.cg)?`<button type="button" id="artl-det" ${busy?"disabled":""}>${L.wpn?"EK und Details von Cubegolem holen":L.heo?"Details von heo holen":L.bf?"Details von Blackfire holen":L.asm?"Details von Asmodee holen":"Details holen (heo/Cubegolem/Blackfire/Asmodee)"}</button>`:""}<button type="button" id="artl-chk" ${busy?"disabled":""}>Mit etron abgleichen</button>
      ${(()=>{ const m=artSupClashMsg(artSupClash(rows.filter(r=>r.on||artHard(r.dup).length))); return m?`<p class="bad" id="artl-supw" style="flex-basis:100%">${esc(m)}</p>`:""; })()}<button type="button" class="pri" id="artl-go" ${!L.checked||!n||busy?"disabled":""} title="${L.checked?"":"Bitte zuerst mit etron abgleichen"}">Ausgewählte anlegen (${n})</button>${busy?`<button type="button" id="artl-stop">Anhalten</button>`:""}${L.checked&&rows.some(r=>artHard(r.dup).length&&!r.upDone)?`<button type="button" id="artl-upd" ${busy?"disabled":""}>${L.updReady?`Angehakte übernehmen (${rows.filter(r=>r.pick?.size&&!r.upDone).length} Artikel)`:`Vorhandene prüfen (${rows.filter(r=>artHard(r.dup).length&&!r.upDone).length}): was fehlt, was weicht ab`}</button>${can("fix")?`<label class="muted" title="Für Artikel mit genau einer Lieferantenzeile eines anderen Lieferanten: diese auf den oben gewählten Lieferanten umstellen, statt eine zweite Zeile anzulegen."><input type="checkbox" id="artl-suprepl" ${ART.supRepl?"checked":""}> falschen Lieferanten ersetzen</label>`:""}`:""}${L.updReady?artPickAllHtml(rows):""}<button type="button" id="artl-x" ${busy?"disabled":""}>Liste verwerfen</button></div>${L.checked&&ART.f.supplier&&rows.some(r=>artHard(r.dup).length)?artSwitchHtml(L):""}
    <p class="muted">${L.checked?"Abgeglichen. Zeilen, die es in etron schon gibt, sind abgewählt.":"Noch nicht abgeglichen."} Neue Verkaufspreise ohne UVP bitte in der Tabelle eintragen. Lieferant, Kategorie, Steuer und Typ kommen aus „Gemeinsame Einstellungen“ oben.</p>
    ${artMap().pub&&ART.lists?.pub?`<p class="row" style="gap:6px">Produktkategorie für alle ausgewählten Zeilen: <select id="artl-catall"><option value="">– wählen –</option>${(ART.lists?.cat||[]).map(x=>`<option value="${x.id}">${esc(x.name)}</option>`).join("")}</select></p><p class="row" style="gap:6px">Onlineshop-Kategorie für alle ausgewählten Zeilen: <select id="artl-puball"><option value="">– wählen –</option>${ART.lists.pub.map(x=>`<option value="${x.id}">${esc(x.name)}</option>`).join("")}</select></p>`:""}
    ${(L.cg||L.bs)&&rows.some(r=>artNeedVars(r)&&!r.done)?`<p class="row" style="gap:6px">Deck-Namen für Commander/Scene Box von WPN: <input id="artl-wpnurl" value="${esc(L.wpnUrl||cgWpnGuess(rows.find(r=>artNeedVars(r))))}" style="width:420px"> <button type="button" id="artl-wpnvars" ${busy?"disabled":""}>Deck-Namen von WPN holen</button><span>${L.wpnSt||""}</span></p>`:""}
    <p class="row" style="gap:6px">Produktbilder (WPN-ZIP oder PNG/JPG, auch mehrere): <input type="file" id="artl-zip" accept=".zip,.png,.jpg,.jpeg" multiple> <span class="muted">${ART.zimgs?.length?`${ART.zimgs.length} Bilder geladen (${["DE","EN"].map(l=>l+" "+ART.zimgs.filter(z=>z.m.lang===l).length).join(", ")}), ${rows.filter(r=>r.zimg!=null).length} Zeilen zugeordnet`:""}${ART.zipSt||""}</span></p>
    ${artFltHtml(L)}
    <div class="tablebox"><table><thead><tr><th><input type="checkbox" id="artl-all" title="alle Zeilen ${L.flt&&L.flt!=="all"?"dieses Filters ":""}an-/abwählen" ${vis.length&&vis.every(i=>rows[i].on||rows[i].done)?"checked":""}></th><th>Name</th>${ART.zimgs?.length?"<th>Bild</th>":""}<th>Produktkategorie</th>${artMap().pub?`<th>Onlineshop-Kategorie</th>`:""}<th>Lief.-Nr.</th><th>EAN</th><th>EK</th><th>VK</th><th>Menge</th><th>Status</th></tr></thead><tbody>
    ${shown.map(i=>{ const r=rows[i]; return `<tr${artHard(r.dup).length?' class="dim"':""}><td><input type="checkbox" data-artr="${i}" ${r.on?"checked":""} ${r.done?"disabled":""}></td>
      <td><input data-artc="${i}" data-k="name" value="${esc(r.name)}" style="min-width:260px">${r.short&&!r.full?' <span class="muted" title="In der Bestellung gekürzt">gekürzt</span>':""}${r.dispN!==undefined?`<br><span class="muted">Set aus <input data-artc="${i}" data-k="dispN" value="${esc(r.dispN||"")}" style="width:3.5em" inputmode="numeric"> ${esc(artUnitPl(r.name))} (${esc(artUnitPl(r.name,1))} wird mit angelegt bzw. aus der Liste genommen)</span>`:""}${artPackN(r.name)>1||artIsAssorted(r.name)?`<br><span class="${artNeedVars(r)?"bad":"muted"}">${artNeedVars(r)?`Pflicht: die ${artPackN(r.name)} Deck-Namen (je eine Zeile, jedes Deck wird ein eigener Artikel)${r.varsWpn?", Vorschlag von WPN":""}:`:"Verschiedene Varianten (je eine Zeile, z. B. Box-/Deck-Namen; leer = ein Artikel):"}</span><br><textarea data-artc="${i}" data-k="vars" rows="${artNeedVars(r)?Math.max(3,artPackN(r.name)):3}" style="min-width:260px">${esc(r.vars||"")}</textarea>${r.varsWpn?`<br><label><input type="checkbox" data-artvok="${i}" ${r.varsOk?"checked":""}> Namen geprüft</label>`:""}${artVarList(r).length?`<br><span class="muted">→ ${artVarList(r).length} Artikel: ${artVarList(r).map(x=>"„"+esc(artVarName(artVarBase(r.name),x))+"“").join(", ")}; ohne EAN, gleiche Lief.-Nr.${artPackN(r.name)>1?`, EK der Zeile ÷ ${artPackN(r.name)}, VK wie eingetragen (pro Stück), Mindestmenge ${artPackN(r.name)}`:""}</span>`:artNeedVars(r)?`<br><span class="bad">→ ${esc(artVarsBad(r))}</span>`:artPackN(r.name)>1?`<br><span class="muted">→ angelegt wird nur „${esc(artVarBase(r.name))}“ (Einzelstück, ohne EAN), EK der Zeile ÷ ${artPackN(r.name)}, VK wie eingetragen (pro Stück), Mindestmenge ${artPackN(r.name)}</span>`:""}`:""}${r.ctx?`<br><span class="muted" title="${esc(r.ctx)}">WPN: ${esc(r.ctx.slice(-70))}</span>`:""}</td>${ART.zimgs?.length?`<td style="min-width:200px">${r.zimg!=null?`<img src="${zipThumb(r.zimg)}" alt="" style="height:56px;max-width:90px;object-fit:contain;display:block">${r.zgal?.length?`<span class="muted">+ ${r.zgal.length} Galeriebild(er)</span><br>`:""}`:""}<select data-artzimg="${i}" style="max-width:200px"><option value="">${r.img?"– Bild vom Lieferanten –":"– kein Bild –"}</option>${ART.zimgs.map((z,j)=>({z,j})).filter(({z})=>{ const l=zipRowLang(r); return !l||!z.m.lang||z.m.lang===l; }).map(({z,j})=>`<option value="${j}" ${r.zimg===j?"selected":""}>${esc(z.name)}</option>`).join("")}</select></td>`:""}<td>${artLazySel("artcat",i,ART.lists?.cat,r.categ,"– bitte wählen –","min-width:230px")}</td>${artMap().pub?`<td>${artLazySel("artpub",i,ART.lists?.pub,r.pub,"– bitte wählen –","min-width:230px")}<div style="margin-top:3px">${artLazySel("artpub2",i,ART.lists?.pub,r.pub2,"– 2. Kategorie: keine –","min-width:230px","2. Webshop-Kategorie (optional)")}</div></td>`:""}
      <td class="mono">${L.wpn?`<input data-artc="${i}" data-k="url" value="${esc(r.url||"")}" placeholder="Cubegolem-Link" style="width:150px">${r.supcode?`<br>${esc(r.supcode)}`:""}`:r.url?`<a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.supcode)}</a>`:esc(r.supcode)}</td><td><input data-artc="${i}" data-k="ean" value="${esc(r.ean)}" style="width:130px" placeholder="${artNoEan(r.name)?"vergibt etron":L.heo?"kommt von heo":""}"></td>
      <td>${r.ekList!=null?esc(fmtPrice(r.ekList))+(r.disc?` <span class="muted">− ${esc(String(r.disc).replace(".",","))} %</span><br><span class="muted">= ${esc(fmtPrice(r.ek))}</span>`:""):L.wpn?`<input data-artc="${i}" data-k="ek" value="${r.ek!=null?esc(String(r.ek).replace(".",",")):""}" style="width:80px" placeholder="netto">`:r.ek!=null?esc(fmtPrice(r.ek)):"–"}</td><td><input data-artc="${i}" data-k="vk" value="${r.vk!=null?esc(String(r.vk).replace(".",",")):""}" style="width:80px"></td><td>${r.qty??""}</td>
      <td id="artst-${i}">${artStHtml(r,i)}</td></tr>`; }).join("")}</tbody></table></div>${artMoreHtml(L,vis,shown)}`; }
function artStHtml(r,i){ const L=ART.L; return `${artDeckNoN(r.name)&&!r.done?`<span class="bad">${esc(ART_DECKNON_MSG)}</span><br>`:""}${r.miss?.length&&!r.done?`<span class="bad">fehlt: ${esc(r.miss.join(", "))}</span><br>`:""}${r.st||""}${r.pairs?`<details><summary class="muted">Gelesene Angaben</summary><table>${r.pairs.map(([k,x])=>`<tr><td>${esc(k)}</td><td>${esc(String(x).slice(0,80))}</td></tr>`).join("")}</table>${r.textHead?`<p class="muted" style="white-space:pre-wrap;max-width:420px">${esc(r.textHead)}</p>`:""}</details>`:""}${artHard(r.dup).length?`<span class="bad">gibt es schon:</span> ${artHard(r.dup).map(x=>`${esc(x.name)} <span class="muted">(ID ${x.id}, ${esc(x.why)})</span>${artLink(x.id,x.product_tmpl_id)}${artPreBtn(x.id,x.code,r.name,r.vk,r.release)}`).join("; ")}${r.upd?.length&&!r.upDone?artOptHtml(r.upd,r.pick,"artpk",i):""}${r.upMsg?`<br>${r.upMsg}`:""}`:L.checked&&!r.done?'<span class="ok">neu</span> '+artHintHtml(r.dup):""}`; }
// vb-v301 (Tommy, 08.12., 640+ Zeilen): Filter + 100 Zeilen je Seite, Auswahllisten erst beim Anklicken füllen, Haken ohne Neuzeichnen
const ART_FLT=[["all","alle",r=>true],["new","neu",r=>ART.L?.checked&&!r.done&&!artHard(r.dup).length],["dup","gibt es schon",r=>artHard(r.dup).length>0],["diff","mit Abweichungen",r=>!r.upDone&&r.upd?.length>0]];
function artListVis(L){ const f=(ART_FLT.find(x=>x[0]===L.flt)||ART_FLT[0])[2], v=[]; L.rows.forEach((r,i)=>{ if(f(r)) v.push(i); }); return v; }
function artFltHtml(L){ if(L.rows.length<=20&&(!L.flt||L.flt==="all")) return ""; return `<p class="row" style="gap:6px;flex-wrap:wrap;align-items:center"><span class="muted">Anzeigen:</span>${ART_FLT.map(([k,lab,f])=>{ const c=L.rows.filter(f).length; return `<button type="button" data-artflt="${k}" ${(L.flt||"all")===k?'class="pri"':""} ${k!=="all"&&!c?"disabled":""}>${esc(lab)} (${c})</button>`; }).join("")}</p>`; }
function artMoreHtml(L,vis,shown){ const rest=vis.length-shown.length; return `<p class="row" style="gap:6px;align-items:center"><span class="muted">${shown.length} von ${vis.length} Zeilen angezeigt.</span>${rest>0?`<button type="button" id="artl-more">weitere ${Math.min(100,rest)} anzeigen</button>${rest>100?`<button type="button" id="artl-moreall">alle ${vis.length} anzeigen (langsamer)</button>`:""}`:""}</p>`; }
function artLazySel(attr,i,list,val,empty,style,title){ const cur=(list||[]).find(x=>String(x.id)===String(val||"")); return `<span class="selrow" style="gap:3px"><input data-artq="${i}" placeholder="suchen …" style="width:6em;flex:0 0 auto"><select data-${attr}="${i}" data-lazy="${attr==="artcat"?"cat":"pub"}" style="${style};flex:1" title="${esc(title||cur?.name||"")}"><option value="">${esc(empty)}</option>${cur?`<option value="${esc(String(cur.id))}" selected>${esc(cur.name)}</option>`:""}</select></span>`; }
function artLazyFill(sl){ if(!sl||sl.dataset.full) return; const list=ART.lists?.[sl.dataset.lazy]; if(!list) return; sl.dataset.full="1"; const v=sl.value, first=sl.options[0]; sl.innerHTML=""; sl.appendChild(first); const fr=document.createDocumentFragment(); for(const x of list){ const o=document.createElement("option"); o.value=String(x.id); o.textContent=x.name; fr.appendChild(o); } sl.appendChild(fr); sl.value=v; }
function artLazyBind(root){ root.querySelectorAll("select[data-lazy]").forEach(sl=>{ const f=()=>artLazyFill(sl); sl.addEventListener("pointerdown",f); sl.addEventListener("mousedown",f); sl.addEventListener("focus",f); sl.addEventListener("keydown",f); });
  root.querySelectorAll("input[data-artq]").forEach(inp=>{ const sl=inp.nextElementSibling; let t=null; const hits=()=>{ const q=inp.value.trim().toLowerCase(); let first=null, n=0; for(const o of sl.options){ const ok=!q||!o.value||o.text.toLowerCase().includes(q); o.hidden=!ok; if(ok&&o.value){ n++; if(!first) first=o; } } return {first,n,q}; };
    const take=o=>{ if(!o||sl.value===o.value) return; sl.value=o.value; sl.title=o.text; sl.dispatchEvent(new Event("change",{bubbles:true})); };
    inp.addEventListener("input",()=>{ artLazyFill(sl); const h=hits(); clearTimeout(t); if(h.q&&h.n===1) t=setTimeout(()=>take(h.first),600); });
    inp.addEventListener("keydown",e=>{ if(e.key==="Enter"){ e.preventDefault(); artLazyFill(sl); take(hits().first); } }); }); }
function artListCounts(){ const L=ART.L; if(!L||!L.rows) return; const n=L.rows.filter(r=>r.on).length; const go=$("#artl-go"); if(go){ go.textContent=`Ausgewählte anlegen (${n})`; go.disabled=!L.checked||!n||!!L.busy; }
  const up=$("#artl-upd"); if(up&&L.updReady&&!L.busy) up.textContent=`Angehakte übernehmen (${L.rows.filter(r=>r.pick?.size&&!r.upDone).length} Artikel)`;
  const all=$("#artl-all"); if(all){ const v=artListVis(L); all.checked=v.length>0&&v.every(i=>L.rows[i].on||L.rows[i].done); } }
function artStCell(i){ const L=ART.L, el=document.getElementById("artst-"+i); if(!L||!el) return; el.innerHTML=artStHtml(L.rows[i],i); artPkBind(el); }
function artPkBind(root){ const L=ART.L; root.querySelectorAll("[data-artpk]").forEach(c=>c.onchange=()=>{ const [i,k]=c.dataset.artpk.split("|"); const r=L.rows[+i]; if(!r) return; if(!r.pick) r.pick=new Set(); if(c.checked) r.pick.add(k); else r.pick.delete(k); artListCounts(); }); }
function drawArtList(){ const el=$("#art-list"); if(!el) return; el.innerHTML=artListHtml(); bindArtList(); }
function bindArtList(){ const L=ART.L; if(!L||!L.rows) return; artFilterSel($("#artl-puball"),true);
  const hd=$("#artl-head"); if(hd) hd.onchange=()=>{ L.hasHead=hd.checked; artListApply(); drawArtList(); };
  app.querySelectorAll("[data-artmap]").forEach(s=>s.onchange=()=>{ const k=s.dataset.artmap; if(s.value==="") delete L.map[k]; else L.map[k]=+s.value; artListApply(); drawArtList(); });
  app.querySelectorAll("[data-artr]").forEach(c=>c.onchange=()=>{ L.rows[+c.dataset.artr].on=c.checked; artListCounts(); });
  const all=$("#artl-all"); if(all) all.onchange=()=>{ for(const i of artListVis(L)){ const r=L.rows[i]; if(!r.done) r.on=all.checked; } app.querySelectorAll("[data-artr]").forEach(c=>{ const r=L.rows[+c.dataset.artr]; if(r) c.checked=!!r.on; }); artListCounts(); };
  app.querySelectorAll("[data-artflt]").forEach(b=>b.onclick=()=>{ L.flt=b.dataset.artflt; L.show=100; drawArtList(); });
  { const m=$("#artl-more"); if(m) m.onclick=()=>{ L.show=(L.show||100)+100; drawArtList(); }; const ma=$("#artl-moreall"); if(ma) ma.onclick=()=>{ L.show=1e6; drawArtList(); }; }
  artLazyBind(app.querySelector("#art-list")||app);
  app.querySelectorAll("[data-artc]").forEach(inp=>inp.addEventListener("change",()=>{ const r=L.rows[+inp.dataset.artc], k=inp.dataset.k; let v=inp.value.trim();
    if(k==="vk"||k==="ek"){ v=priceOf(v); if(inp.value.trim()&&v==null) toast("Preis bitte als Zahl, z. B. 14,99."); } if(k==="ean") v=v.replace(/\D/g,""); r[k]=v; if(k==="url"&&v&&!isCube(v)&&!isHeo(v)&&!isBf(v)&&!isAsm(v)&&!isAmigo(v)&&!isPg(v)){ toast("Bitte einen Link von cubegolem.si, blackfire.eu, retail.asmodee.de, b2b.pegasus.de oder heo.com einfügen."); r.url=""; inp.value=""; return; } if(k==="url") return drawArtList(); if(k==="vars"){ if(r.varsWpn) r.varsOk=false; return drawArtList(); } if(!["vk","ek","name","dispN"].includes(k)){ L.checked=false; r.dup=null; drawArtList(); } }));
  const x=$("#artl-x"); if(x) x.onclick=()=>{ ART.L=null; drawArtList(); };
  // Vorhandene Artikel aus der Liste ergänzen (Tommy, 28.11.): erst Vorschau, dann übernehmen; nur leere Felder
  const sr=$("#artl-suprepl"); if(sr) sr.onchange=()=>{ ART.supRepl=sr.checked; L.updReady=false; L.rows.forEach(r=>{ if(!r.upDone){ r.upd=null; r.upMsg=""; } }); drawArtList(); };
  // vb-v290 (Tommy, 07.12.): erst Vorschau je Feld mit Haken (leere Felder vorangehakt, Abweichungen nie), dann nur Angehaktes übernehmen
  const up=$("#artl-upd"); if(up) up.onclick=async()=>{ const ex=L.rows.filter(r=>artHard(r.dup).length&&!r.upDone); { const m=artSupClashMsg(artSupClash(ex)); if(m) return toast(m,10000); } L.busy=true; L.stop=false; drawArtList();
    for(const r of ex){ if(L.stop) break; const id=artHard(r.dup)[0].id; const vals=artPackVals(artRowVals(r),true); { const rp=await artRespAuto(r.name,r.maker,r.mfrAddr).catch(()=>null); if(rp&&!(r.mfrAddr&&artRespIsSup(rp.id,r.mfrAddr.name))){ vals.resp=String(rp.id); vals.respName=rp.name||""; } artRespReqRow(vals,r); } Object.assign(vals,artUpdNames(vals));
      try{ if(!L.updReady){ r.upMsg="… prüfe"; r.upd=null; artStCell(L.rows.indexOf(r)); const p=await etronCall("art_update",{...vals,id,dry:true,hasImg:!!r.img||r.zimg!=null,galN:artGalN(vals)}); r.upd=p.opts||[]; r.pick=new Set(r.upd.filter(o=>o.def).map(o=>o.k));
          r.upMsg=(r.upd.length?"":`<span class="ok">nichts zu ergänzen, alles gleich</span>`)+(p.skip?.length?` <span class="muted">(nicht: ${esc(p.skip.join(" · "))})</span>`:""); }
        else if(r.pick?.size){ r.upMsg="… übernehme"; artStCell(L.rows.indexOf(r)); const pick=[...r.pick]; const img=pick.includes("img")?(r.zimg!=null?await zipB64(r.zimg):r.img?await artImage(r.img):null):null, gallery=pick.includes("gal")?await artGalleryB64(vals.imgs):[];
          const d=await etronCall("art_update",{...vals,id,pick,hasImg:!!r.img||r.zimg!=null,...(img?{image:img}:{}),...(gallery.length?{gallery}:{})}); r.upDone=true;
          const nop=(r.upd||[]).filter(o=>!pick.includes(o.k)).map(o=>o.lab); r.upMsg=`<span class="ok">✓ übernommen: ${esc(d.changes.join(", ")||"nichts")}</span>${nop.length?`<br><span class="muted">nicht angehakt: ${esc(nop.join(", "))}</span>`:""}${d.skip?.length||pick.includes("img")&&!img?` <span class="muted">(nicht: ${esc((d.skip||[]).concat(pick.includes("img")&&!img&&ART.imgErr?[ART.imgErr]:[]).join(" · "))})</span>`:""}`; } }
      catch(e){ r.upMsg=`<span class="bad">✗ ${esc(e.message||e)}</span>`; }
      artStCell(L.rows.indexOf(r)); { const pg=$("#artl-upd"); if(pg) pg.textContent=`… ${ex.indexOf(r)+1} von ${ex.length}`; } }
    L.updReady=!L.updReady&&ex.some(r=>r.upd?.length); L.busy=false; drawArtList(); };
  app.querySelectorAll("[data-artvok]").forEach(c=>c.onchange=()=>{ const r=L.rows[+c.dataset.artvok]; if(r){ r.varsOk=c.checked; drawArtList(); } });
  { const wb=$("#artl-wpnvars"); if(wb) wb.onclick=()=>cgWpnVars(L,$("#artl-wpnurl").value.trim()); }
  { const m=$("#artl-swmode"); if(m) m.onchange=()=>{ L.sw={...(L.sw||{}),mode:m.value,rows:null}; drawArtList(); }; const g=$("#artl-swgo"); if(g) g.onclick=()=>artSwitchRun(L); const x=$("#artl-swxl"); if(x) x.onclick=()=>artSwitchXlsx(L).catch(e=>toast("Excel nicht erstellt: "+(e.message||e))); }
  app.querySelectorAll("[data-artpall]").forEach(bt=>bt.onclick=()=>{ const [j,on]=bt.dataset.artpall.split("|").map(Number), f=ART_PICK_ALL[j]?.[1]; if(!f) return; for(const r of L.rows){ if(r.upDone||!r.upd) continue; if(!r.pick) r.pick=new Set(); for(const o of r.upd) if(f(o.k)) on?r.pick.add(o.k):r.pick.delete(o.k); } drawArtList(); });
  artPkBind(app);
  app.querySelectorAll("select[data-artpub]").forEach(sl=>sl.onchange=()=>{ L.rows[+sl.dataset.artpub].pub=sl.value; sl.title=sl.selectedOptions[0]?.text||""; L.catOk=false; });
  app.querySelectorAll("[data-artpub2]").forEach(sl=>sl.onchange=()=>{ L.rows[+sl.dataset.artpub2].pub2=sl.value; });
  app.querySelectorAll("[data-artzimg]").forEach(sl=>sl.onchange=()=>{ const r=L.rows[+sl.dataset.artzimg]; r.zimg=sl.value===""?null:+sl.value; r.zgal=null; r.zimgMan=true; drawArtList(); });
  const zf=$("#artl-zip"); if(zf) zf.onchange=async()=>{ const files=[...zf.files]; if(!files.length) return; ART.zipSt=" … lese Bilder"; drawArtList(); const all=(ART.zimgs||[]).slice();
    try{ for(const f of files){ const list=/\.zip$/i.test(f.name)?await zipImages(f):[{name:f.name,blob:f}]; for(const x of list) if(!all.some(y=>y.name===x.name)) all.push({...x,m:zipMeta(x.name)}); }
      all.sort((a,b)=>a.name.localeCompare(b.name)); ART.zimgs=all; L.rows.forEach(r=>{ r.zimgMan=false; }); zipAssign(L); ART.zipSt=""; }
    catch(e){ ART.zipSt=` <span class="bad">✗ ${esc(e.message||e)}</span>`; } drawArtList(); };
  app.querySelectorAll("select[data-artcat]").forEach(sl=>sl.onchange=()=>{ L.rows[+sl.dataset.artcat].categ=sl.value; sl.title=sl.selectedOptions[0]?.text||""; L.catOk=false; });
  artFilterSel($("#artl-catall"),true); const ca2=$("#artl-catall"); if(ca2) ca2.onchange=()=>{ if(!ca2.value) return; L.rows.forEach(r=>{ if(r.on&&!r.done) r.categ=ca2.value; }); drawArtList(); };
  const pa=$("#artl-puball"); if(pa) pa.onchange=()=>{ if(!pa.value) return; L.rows.forEach(r=>{ if(r.on&&!r.done) r.pub=pa.value; }); drawArtList(); };
  const stop=$("#artl-stop"); if(stop) stop.onclick=()=>{ L.stop=true; stop.disabled=true; };
  const det=$("#artl-det"); if(det) det.onclick=async()=>{ L.busy=true; L.stop=false; drawArtList(); let ok=0;
    for(const r of L.rows){ if(L.stop) break; if(!r.on||r.done||r.cg) continue; /* Cubegolem.de: alles steht schon im CSV */
      // WPN-Liste ohne Link: Cubegolem per EAN suchen (Tommy, 29.11.); Commander-Decks haben alle dieselbe EAN -> Treffer nach Deck-Namen wählen
      if(L.wpn&&r.url&&/banpresto/i.test(r.url)){ r.url=""; r.supcode=""; r.desc=""; r.img=""; r.pairs=null; r.textHead=""; } if(L.bf&&!r.url&&(r.ean||r.supcode)){ r.st="… suche bei Blackfire"; drawArtList(); try{ const h=await artBfFind(r); if(h){ r.url=h; r.urlAuto=true; } else r.st='<span class="bad">bei Blackfire nicht gefunden, bitte Link selbst einfügen</span> '; }catch(e){ r.st=`<span class="bad">✗ ${esc(e.message||e)}</span> `; if(/Erweiterung|nicht angemeldet/.test(e.message||"")){ L.stop=true; toast(e.message,8000); } } drawArtList(); }
      if(L.asm&&!r.url&&(r.ean||r.supcode)){ r.st="… suche bei Asmodee"; drawArtList(); try{ const h=await artAsmFind(r); if(h){ r.url=h; r.urlAuto=true; } else r.st='<span class="bad">bei Asmodee nicht gefunden, bitte Link selbst einfügen</span> '; }catch(e){ r.st=`<span class="bad">✗ ${esc(e.message||e)}</span> `; if(/Erweiterung|nicht angemeldet/.test(e.message||"")){ L.stop=true; toast(e.message,8000); } } drawArtList(); }
      if(L.wpn&&!r.url&&(r.wotcEan||r.ean)){ r.st="… suche bei Cubegolem"; drawArtList(); try{ const h=await artCubeFind(r); if(h){ r.url=h; r.urlAuto=true; } else r.st='<span class="bad">bei Cubegolem nicht gefunden, bitte Link selbst einfügen</span> '; }catch(e){ r.st=`<span class="bad">✗ ${esc(e.message||e)}</span> `; if(/Erweiterung|nicht angemeldet/.test(e.message||"")){ L.stop=true; toast(e.message,8000); } } drawArtList(); }
      const url=r.url||(!L.wpn&&!L.asm&&!L.bf&&r.supcode?HEO_URL(r.supcode):""); if(!url){ continue; } r.st=`… lese ${supOfUrl(url)}-Seite`; drawArtList();
      try{ const o=await artScrape(url); if(r.wpn){ if(o.supcode&&!r.supcode) r.supcode=o.supcode; if(r.ek==null&&o.ekList==null&&o.ek!=null) r.ek=o.ek; if(!r.ean&&o.ean) r.ean=o.ean; } else { if(o.name&&!/loading/i.test(o.name)){ r.name=o.name; r.full=true; } if(o.ean) r.ean=o.ean; } if(o.vk!=null&&r.vk==null) r.vk=vkRound(artPackN(r.name)>1?r2(o.vk/artPackN(r.name)):o.vk); /* vb-v334: Listen-VK ist pro Stück */ if(o.release&&!r.release) r.release=o.release; if(r.ekList==null&&o.ekList!=null){ r.ekList=o.ekList; if(o.disc!=null) r.disc=o.disc; r.ek=o.ekNet??r.ek; } if(o.staffel) r.staffel=o.staffel; if(o.maker) r.maker=o.maker; if(o.mfrAddr) r.mfrAddr=o.mfrAddr; if(isBf(url)&&o.supcode){ if(r.supcode&&r.supcode!==o.supcode&&!r.mfrNo) r.mfrNo=r.supcode; r.supcode=o.supcode; if(o.mfrNo) r.mfrNo=o.mfrNo; } if(isAsm(url)){ if(o.supcode) r.supcode=o.supcode; r.mfrNo=o.mfrNo||r.supcode||""; r.attrs=o.attrs||[]; r.gpsrName=o.gpsrName||""; r.mfrAddr=o.mfrAddr||null; if(o.ekList!=null){ r.ekList=o.ekList; r.disc=o.disc; r.ek=o.ekNet; } if(o.staffel) r.staffel=o.staffel; else if(/VE-Rabatt/.test(r.staffel||"")) r.staffel=""; r.asm=true; if(!r.pubSet) r.pub=artAsmPubFix(r.pub); if(r.pubAuto) r.pubAuto=artAsmPubFix(r.pubAuto); const ac=artAsmCateg(r.name,o.board); if(ac){ if(ac.categ) r.categ=ac.categ; if(ac.pub&&!r.pubSet) r.pub=ac.pub; } }
        if(o.img) r.img=o.img; if(o.desc) r.desc=o.desc; r.pairs=o.pairs; r.textHead=o.textHead;
        r.st=o.unavail?`<span class="bad">beim Lieferanten nicht mehr verfügbar${o.vk==null?", VK bitte selbst eintragen":""}</span> `:o.name||o.ean?'<span class="ok">✓ Details</span> ':(o.login?'<span class="bad">bei heo nicht angemeldet?</span> ':'<span class="bad">keine Daten gefunden</span> '); if(o.name||o.ean) ok++; }
      catch(e){ r.st=`<span class="bad">✗ ${esc(e.message||e)}</span> `; if(/Erweiterung/.test(e.message||"")){ L.stop=true; } }
      L.checked=false; r.dup=null; drawArtList(); }
    L.busy=false; drawArtList(); toast(`Details für ${ok} Zeilen geholt. Bitte jetzt „Mit etron abgleichen“.`); };
  const chk=$("#artl-chk"); if(chk) chk.onclick=async()=>{ L.busy=true; L.updReady=false; L.rows.forEach(r=>{ if(!r.upDone){ r.upd=null; r.upMsg=""; } }); drawArtList();
    try{ const d=await artDupes(L.rows,{keepArch:/^Games Workshop/.test(L.src||"")}); L.rows.forEach((r,i)=>{ if(r.done) return; r.dup=d[i]; if(artHard(d[i]).length) r.on=false; if(/lese|Details|bad/.test(r.st||"")&&!/✓ angelegt/.test(r.st)) r.st=r.st.includes("✓ Details")?r.st:""; }); L.checked=true;
      // gleiche Lief.-Nr./EAN doppelt in der Liste
      const seen=new Map(); L.rows.forEach((r,i)=>{ const k0=r.supcode||r.ean||r.code; if(!k0) return; const k=k0+"|"+norm(r.name).replace(/display/g,"§"); if(seen.has(k)){ r.on=false; r.st='<span class="bad">doppelt in der Liste</span> '; } else seen.set(k,i); });
      if((L.cg||L.bs)&&L.rows.some(r=>artHard(r.dup).length&&!r.upDone&&!r.upd)) setTimeout(()=>{ const b=$("#artl-upd"); if(b&&!b.disabled&&!L.updReady) b.click(); },300);
      toast(`Abgleich fertig: ${L.rows.filter(r=>artHard(r.dup).length).length} gibt es schon, ${L.rows.filter(r=>!artHard(r.dup).length&&!r.done).length} neu${L.rows.some(r=>artHint(r.dup).length)?" (bei manchen ein ähnlicher Name als Hinweis)":""}.`); }
    catch(e){ toast("Abgleich fehlgeschlagen: "+(e.message||e),6000); }
    L.busy=false; drawArtList(); };
  const go=$("#artl-go"); if(go) go.onclick=async()=>{ const todo=L.rows.filter(r=>r.on&&!r.done); if(!todo.length) return; { const m=artSupClashMsg(artSupClash(todo)); if(m) return toast(m,10000); }
    { const dn=todo.filter(r=>artDeckNoN(r.name)); if(dn.length){ drawArtList(); return toast(`Nichts angelegt: bei ${dn.length} Deck-Display(s) fehlt die Anzahl im Namen, z. B. „(6 Packs)“ (siehe Status, rot).`,9000); } }
    { const vb=todo.filter(r=>artVarsBad(r)); if(vb.length){ vb.forEach(r=>{ r.st=`<span class="bad">${esc(artVarsBad(r))}</span> `; }); drawArtList(); return toast(`Bei ${vb.length} Display(s) fehlen geprüfte Deck-Namen (Feld „Varianten“). Jedes Deck wird ein eigener Artikel.`,8000); } }
    const cnt={}; for(const r of todo){ const v={...artVals({}),pub:[r.pub,r.pub2].filter(Boolean).join(","),deName:r.deName||"",deField:r.deField||"",categ:r.categ||"",name:r.name,ean:r.ean||"",supcode:r.supcode||"",mfr:r.mfrNo||"",vk:r.vk??null,ek:r.ek??null,ekList:r.ekList??null,desc:r.desc||""}; 
      r.miss=artMissing(v,!!r.img||r.zimg!=null); if(r.cg&&r.boosterOf) r.miss=r.miss.filter(m=>m!=="Bild"&&m!=="Langtext"&&m!=="EAN"); /* Cubegolem-Booster (Tommy, 08.12.): Bild/Langtext bewusst leer, EAN vergibt etron */ for(const m of r.miss) cnt[m]=(cnt[m]||0)+1; }
    if(Object.keys(cnt).length&&!L.catOk){ L.catOk=true; drawArtList(); return toast(`Achtung, es fehlt: ${Object.entries(cnt).map(([k,n])=>`${k} (${n}×)`).join(", ")}. Details in der Spalte Status. Bitte ergänzen oder noch einmal klicken, um trotzdem anzulegen.`,9000); }
    // vb-v317: Booster mit der EAN seines Displays → EAN leeren; dieselbe EAN in zwei angehakten Zeilen → nichts anlegen
    for(const b of todo){ const d=L.rows.find(x=>x!==b&&parseInt(x.dispN,10)>1&&(b.boosterOf===x.name||artListBoosterOf(L.rows,x)===b)); if(d&&b.ean&&b.ean===String(d.ean||"")){ b.ean=""; b.st=`<span class="muted">Booster hatte die Display-EAN ${esc(d.ean)}: leer gelassen</span> `; } }
    { const effEan=r=>!r.ean||artNoEan(r.name)||artVarList(r).length||artPackN(r.name)>1?"":String(r.ean), by={}; for(const r of todo){ const e=effEan(r); if(e) (by[e]=by[e]||[]).push(r); }
      const dd=Object.entries(by).filter(([,a])=>a.length>1); if(dd.length){ for(const [e,a] of dd) for(const r of a) r.st=`<span class="bad">EAN ${esc(e)} steht in ${a.length} angehakten Zeilen (${a.map(x=>"„"+esc(x.name)+"“").join(", ")}). Bitte bei der falschen Zeile die EAN leeren.</span> `; drawArtList(); return toast(`Nichts angelegt: ${dd.length} EAN(s) stehen in mehreren angehakten Zeilen (siehe Status, rot).`,9000); } }
    L.busy=true; L.stop=false; drawArtList(); let ok=0, bad=0; const isD=r=>parseInt(r.dispN,10)>1; todo.sort((a,b)=>isD(a)-isD(b));
    // Booster-EK/VK aus dem Display ÷ N, wenn beim Booster nichts eingetragen ist (Tommy, 28.11.)
    for(const d of todo.filter(isD)){ const n=parseInt(d.dispN,10), b=artListBoosterOf(L.rows,d); if(!b) continue; if(b.ek==null&&d.ek!=null) b.ek=r2(d.ek/n); if(b.vk==null&&d.vk!=null) b.vk=vkRound(r2(d.vk/n)); }
    for(const r of todo){ if(L.stop) break; r.st="… lege an"; drawArtList();
      try{ if(!r.name) throw new Error("Name fehlt"); const vals=artRowVals(r);
        const img=r.zimg!=null?await zipB64(r.zimg):r.img&&ART.f.imgOn!==false?await artImage(r.img):null; if(r.zimg!=null&&r.zgal?.length) vals.zgal=r.zgal; if(r.attrs?.length) vals.attrs=r.attrs; { const rp=r.mfrAddr?await artRespAuto(r.name,r.maker,r.mfrAddr):r.attrs||r.gpsrName?await artAsmResp(r,r.name):await artRespFor(r.name,r.maker); if(rp&&!(r.mfrAddr&&artRespIsSup(rp.id,r.mfrAddr.name))) vals.resp=String(rp.id); artRespReqRow(vals,r); } const VL=artVarList(r); if(VL.length){ const pn=artPackN(r.name), dv=x=>x!=null&&pn>1?r2(x/pn):x, made=[];
          for(const [vi,x] of VL.entries()){ if(L.stop) break; r.st=`… Variante ${vi+1} von ${VL.length}`; drawArtList(); const rv=await artCreate({...vals,name:artVarName(artVarBase(r.name),x),ean:"",ek:dv(vals.ek),ekList:dv(vals.ekList),vk:vals.vk,...(pn>1?{minQty:pn}:{})},img); if(!rv.id) throw new Error(`Variante „${x}“: keine Artikel-ID zurück`); made.push(`<a href="${esc(rv.link||"")}" target="_blank" rel="noopener">${esc(x)}${rv.code?" ("+esc(rv.code)+")":""}</a>`); }
          r.done=true; r.on=false; r.st=`<span class="ok">✓ ${made.length} Varianten angelegt:</span> ${made.join(", ")} `; ok++; drawArtList(); continue; }
        { const pn=artPackN(r.name); if(pn>1){ Object.assign(vals,{name:artVarBase(r.name),ean:"",ek:vals.ek!=null?r2(vals.ek/pn):null,ekList:vals.ekList!=null?r2(vals.ekList/pn):null,vk:vals.vk??null,minQty:pn}); /* vb-v334 (Tommy 11.12.): VK der Zeile = VK des Einzelstücks, nicht ÷ N */ r.dispN=undefined; } }
        const res=await artCreate(vals,img); if(!res.id) throw new Error("keine Artikel-ID zurück (Vorlage "+res.tmpl+")");
        let note=""; if(ART.f.app){ const pn=artPackN(r.name), a=await artAppProduct(vals.name,res,vals.vk,{release:r.release||"",supplierOrdered:r.qty!=null&&pn>1?r.qty*pn:r.qty}); /* vb-v335 (Naruto ST-01): App-Produkt bekommt den angelegten Namen/VK (Einzeldeck), nicht „… Deck Display (6 Packs)“; bestellte Menge in Decks */ note=`, <a href="#produkt-${esc(a.id)}">${esc(a.note)}</a>`; }
        r.resId=res.id; if(res.attrSet||res.attrMiss?.length) note+=" ·"+esc(artAttrNote(res));
        if(r.gw){ const mq=artGwMinQ(r); if(mq!=null&&mq>0){ try{ const pr=await etronCall("art_prices",{supplier:ART.f.supplier||"",noNote:true,items:[{id:res.id,minq:mq}]}); const o=(pr.rows||[])[0]; if(o?.opCh) note+=` · ${esc(o.opCh)}`; }catch(e){ note+=` · <span class="bad">Nachbestellregel: ${esc(e.message||e)}</span>`; } } }
        if(isD(r)){ const b=artListBoosterOf(L.rows,r); const bid=b?(b.resId||artHard(b.dup)[0]?.id||null):null;
          note+=await artBoosterSet(vals,res,null,{n:r.dispN,name:b?b.name:"",ean:b?b.ean:"",vk:b?b.vk:null,id:bid}); if(b&&!bid&&b.on){ b.on=false; b.st='<span class="muted">mit dem Display angelegt</span> '; } }
        r.done=true; r.on=false; r.st=`<span class="ok">✓ angelegt${res.code?" als "+esc(res.code):""}</span>${img?"":` <span class="muted">${r.img?esc(ART.imgErr):"kein Bild gefunden"}</span>`} <a href="${esc(res.link||"")}" target="_blank" rel="noopener">in etron öffnen</a>${note}${artPreBtn(res.id,res.code,vals.name,vals.vk,r.release)} `; ok++; }
      catch(e){ r.st=`<span class="bad">✗ ${esc(e.message||e)}</span> `; bad++;
        // vb-v317: etron hat trotz Fehlermeldung schon angelegt? Dann nicht als „neu“ stehen lassen (sonst entsteht beim nächsten Versuch eine Dublette)
        if(!r.done&&(r.ean||r.supcode)){ try{ const old=new Set(artHard(r.dup).map(x=>x.id)), [d]=await artDupes([{...r,code:""}]); const h=artHard(d).find(x=>!old.has(x.id)&&norm(x.name)===norm(r.name));
          if(h){ r.done=true; r.on=false; r.resId=h.id; r.st+=`<span class="bad">etron hat den Artikel trotzdem angelegt: ${esc(h.name)} (ID ${h.id}${h.code?", "+esc(h.code):""})${artLink(h.id,h.product_tmpl_id)}. Bitte in etron prüfen (EAN, Lieferant)${isD(r)?", Set über „Displays als Set nachtragen“ einrichten":""}.</span> `; } }catch(e2){} } }
      drawArtList(); }
    dlog("INFO",`Artikel-Liste: ${ok} in etron angelegt, ${bad} Fehler`); L.busy=false; L.vkOk=false; L.catOk=false; drawArtList(); toast(`${ok} Artikel angelegt${bad?`, ${bad} mit Fehler (siehe Status)`:""}.`,6000); };
}

// ---------- Excel-Import (läuft nur im Browser, nichts verlässt das Gerät außer in die Dropbox)
function loadXlsx(){ return window.XLSX ? Promise.resolve() : new Promise((ok, no) => { const sc = document.createElement("script"); sc.src = "vendor/xlsx.full.min.js"; sc.onload = ok; sc.onerror = () => no(new Error("Excel-Bibliothek nicht ladbar")); document.head.appendChild(sc); }); }
// CSV selbst zerlegen (Trennzeichen ; , oder Tab, Anführungszeichen erlaubt)
function parseCsv(text){
  text = text.replace(/^\uFEFF/, ""); const first = text.split(/\r?\n/)[0] || "";
  const sep = [";", "\t", ","].sort((x, y) => first.split(y).length - first.split(x).length)[0];
  const rows = []; let row = [], cur = "", q = false;
  for (let i = 0; i < text.length; i++) { const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true; else if (ch === sep) { row.push(cur); cur = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(cur); rows.push(row); row = []; cur = ""; }
    else cur += ch; }
  if (cur !== "" || row.length) { row.push(cur); rows.push(row); }
  return rows;
}
async function xlStart(file, sheetName){
  if (!file) return; const ui = $("#xlui");
  let sheets = {};
  try {
    if (/\.csv$|\.txt$/i.test(file.name)) sheets = { CSV: parseCsv(await file.text()) };
    else { await loadXlsx(); const wb = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true, cellStyles: true });
      // vb-v259: Zellfarben mitlesen (alte Zuteilung: grün = bekommen, ganze Zeile rot = nicht abgeholt)
      for (const n of wb.SheetNames) { const ws = wb.Sheets[n]; if (!ws["!ref"]) { sheets[n] = []; continue; } const rg = XLSX.utils.decode_range(ws["!ref"]); const rows = [];
        for (let r = rg.s.r; r <= rg.e.r; r++) { const row = [], col = []; for (let c = 0; c <= rg.e.c; c++) { const cell = ws[XLSX.utils.encode_cell({ r, c })]; row.push(cell && cell.v != null ? cell.v : ""); col.push(xlColor(cell)); } row.col = col; rows.push(row); }
        sheets[n] = rows; } }
  } catch (e) { ui.innerHTML = `<div class="note bad">Datei nicht lesbar: ${esc(e.message)}</div>`; return; }
  const names = Object.keys(sheets).filter(n => sheets[n].some(r => r.some(v => String(v).trim() !== "")));
  if (!names.length) { ui.innerHTML = `<div class="note bad">In der Datei steht nichts.</div>`; return; }
  const sn = sheetName && names.includes(sheetName) ? sheetName : names[0];
  let rows = sheets[sn].filter(r => r.some(v => String(v).trim() !== ""));
  // Eine Excel-Zeile mit Semikolons in einer Zelle (z. B. "Name;Telefon;…") aufteilen
  if (rows.length && rows[0].filter(v => String(v).trim() !== "").length === 1 && String(rows[0][0]).includes(";")) rows = rows.map(r => String(r[0] ?? "").split(";"));
  // Zeilen, die nur farbig sind (z. B. rot markierter Kunde ohne Werte), bleiben drin, wenn ein Name dasteht – leere Zeilen fallen weg (oben)
  // Kopfzeile = erste Zeile, in der „Name“ vorkommt (Titelzeilen darüber werden übersprungen)
  let hi = rows.slice(0, 15).findIndex(r => r.some(v => /name/i.test(String(v)))); if (hi < 0) hi = 0;
  const head = rows[hi].map(h => String(h).trim()); const X = { file, sheet: sn, sheets: names, head, rows: rows.slice(hi + 1) };
  if (!X.rows.length) { ui.innerHTML = `<div class="note bad">Unter der Kopfzeile stehen keine Einträge.</div>`; return; }
  const find = re => head.findIndex(h => re.test(h));
  X.cName = find(/name/i); X.cTel = find(/^(tel|handy|phone|nummer|telefon)/i); if (X.cTel === X.cName) X.cTel = -1; X.cMail = find(/mail/i); X.cStat = find(/^(erledigt|status|abgeholt|bemerkung|notiz)/i);
  X.prodCols = head.map((h, i) => i).filter(i => ![X.cName, X.cTel, X.cMail, X.cStat].includes(i) && (head[i] || X.rows.some(r => String(r[i] ?? "").trim() !== "")));
  X.colored = X.rows.some(r => (r.col || []).some(c => c === "red" || c === "green")); X.old = X.colored;
  S.xl = X; xlDraw();
}
// Zellfarbe für den Import: rot (nicht abgeholt) / grün (bekommen) / sonst
function xlColor(cell){ const s = cell && cell.s; if (!s || !s.patternType || s.patternType === "none") return ""; const fg = s.fgColor || {}; const h = String(fg.rgb || "").slice(-6);
  if (/^[0-9a-f]{6}$/i.test(h)) { const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
    if (r > 180 && g < 110 && b < 110) return "red"; if (g > 120 && g >= r + 25 && g >= b + 25) return "green"; if (r > 240 && g > 240 && b > 240) return ""; return "other"; }
  return fg.theme != null ? "other" : ""; }
// Name und Telefon in einer Zelle („Max Muster 0664 1234567“) trennen
function xlNameTel(v){ const t = String(v ?? "").replace(/\s+/g, " ").trim(); const m = t.match(/(\+?\d[\d\s\/().-]{5,}\d)/); if (!m) return { name: t, tel: "" };
  return { name: (t.slice(0, m.index) + " " + t.slice(m.index + m[0].length)).replace(/[,;:|·\/-]+\s*$/,"").replace(/^\s*[,;:|·\/-]+/,"").replace(/\s+/g, " ").trim(), tel: m[1].trim() }; }
// Lieferanten-Artikelnummer aus dem Spaltenkopf („Tin Tag 14698“, „14524 Booster Bundles“)
const xlSupCode = h => (String(h || "").match(/(?:^|\s)(\d{4,7})(?=\s|$)/) || ["", ""])[1];

function xlDraw(){
  const X = S.xl, ui = $("#xlui"); if (!X) return;
  const colSel = (id, cur) => `<select id="${id}"><option value="-1">–</option>${X.head.map((h, i) => `<option value="${i}" ${i === cur ? "selected" : ""}>${esc(h || "Spalte " + (i + 1))}</option>`).join("")}</select>`;
  const prods = Object.values(S.products).filter(p => !p.archived).sort((a, b) => a.name.localeCompare(b.name));
  ui.innerHTML = `${X.sheets.length > 1 ? `<div class="row"><label class="row">Tabellenblatt <select id="xl-sh">${X.sheets.map(n => `<option ${n === X.sheet ? "selected" : ""}>${esc(n)}</option>`).join("")}</select></label></div>` : ""}
    <p class="muted">Gefunden: ${X.rows.length} Zeilen, Spalten: ${X.head.map(h => esc(h || "?")).join(" · ")}</p>
    <div class="form">
      <label>Spalte Name${colSel("xl-n", X.cName)}</label><label>Spalte Telefon${colSel("xl-t", X.cTel)}</label><label>Spalte E-Mail${colSel("xl-m", X.cMail)}</label>
      <label>Serie<input id="xl-s" placeholder="z. B. Mega Evolution" value="${esc(X.series || "")}"></label>
      <label>Spiel<select id="xl-g">${gameOptions(X.game || "Pokémon")}</select></label>
      ${X.colored ? `<label class="wide"><span><input type="checkbox" id="xl-old" ${X.old ? "checked" : ""}> <b>Alte Zuteilung übernehmen:</b> grüne Zellen = hat bekommen (Status „Abgeholt“), rot markierte Zeilen / „nicht abgeholt“ = gesperrt (Status „Storniert“, bekommt keine neue Zuteilung). Alles andere bleibt offen für deine neue Zuteilung.</span></label>` : ""}
      <label class="wide">Mehrere Produkte angekreuzt bedeutet<select id="xl-r"><option value="any" ${X.rule !== "all" ? "selected" : ""}>egal welches (Kunde bekommt eines davon)</option><option value="all" ${X.rule === "all" ? "selected" : ""}>beide (Kunde bekommt alle angekreuzten)</option></select></label>
    </div>
    <h2 style="margin-top:12px">Produktspalten</h2>
    <div class="form">${X.prodCols.map(i => `<label>${esc(X.head[i] || "Spalte " + (i + 1))}<select data-pc="${i}"><option value="">nicht importieren</option><option value="new" ${(X.map?.[i] ?? "new") === "new" ? "selected" : ""}>neu anlegen: ${esc(X.head[i])}</option>${prods.map(p => `<option value="${p.id}" ${X.map?.[i] === p.id ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select></label>`).join("")}</div>
    <p class="muted" id="xl-sum"></p><div id="xl-err"></div>
    <div class="row"><button class="pri" id="xl-go">Importieren</button><button id="xl-x">Abbrechen</button></div>`;
  const read = () => { X.cName = +$("#xl-n").value; X.cTel = +$("#xl-t").value; X.cMail = +$("#xl-m").value; X.series = $("#xl-s").value.trim(); X.game = $("#xl-g").value; X.rule = $("#xl-r").value; X.old = !!$("#xl-old")?.checked;
    X.map = {}; ui.querySelectorAll("[data-pc]").forEach(el => X.map[el.dataset.pc] = el.value); };
  const plan = () => { read(); const cols = Object.entries(X.map).filter(([, v]) => v).map(([i]) => +i);
    const items = []; let skip = 0;
    for (const r of X.rows) { const raw = String(r[X.cName] ?? "").trim(); if (!raw) { skip++; continue; }
      const nt = X.cTel < 0 ? xlNameTel(raw) : { name: raw, tel: String(r[X.cTel] ?? "").trim() }; const name = nt.name || raw;
      const hit = cols.map(i => ({ i, v: r[i] })).filter(x => String(x.v ?? "").trim() !== "" && !/^(0|nein|-)$/i.test(String(x.v).trim()));
      if (!hit.length) { skip++; continue; }
      const col = r.col || [], filled = col.filter(c => c).length, stat = X.cStat >= 0 ? String(r[X.cStat] ?? "") : "";
      const red = /nicht\s*abgeholt/i.test(stat) || col[X.cName] === "red" || (filled >= 2 && col.filter(c => c === "red").length * 2 >= filled);
      items.push({ name, red, tel: nt.tel, mail: X.cMail >= 0 ? String(r[X.cMail] ?? "").trim() : "", hit: hit.map(x => ({ i: x.i, got: col[x.i] === "green" || (col[x.i] === "other" && !red), eo: /^(entweder|oder)$/i.test(String(x.v).trim()), q: typeof x.v === "number" && x.v > 0 ? Math.round(x.v) : (parseInt(x.v, 10) > 0 ? parseInt(x.v, 10) : 1) })) }); }
    return { cols, items, skip }; };
  const sum = () => { const { items, skip } = plan(); const multi = items.filter(x => x.hit.length > 1).length; const nw = items.filter(x => !custByName(x.name)).length;
    $("#xl-sum").textContent = `${items.length} Zeilen werden übernommen (${multi} mit mehreren Produkten, ${nw} neue Kunden). ${skip} Zeilen ohne Name oder Produkt werden übersprungen.`
      + (X.old ? ` Alte Zuteilung: ${items.reduce((n, x) => n + (x.red ? 0 : x.hit.filter(h => h.got).length), 0)} Positionen bekommen (grün), ${items.filter(x => x.red).length} Kunden gesperrt (rot / nicht abgeholt), ${items.reduce((n, x) => n + (x.red ? 0 : x.hit.filter(h => !h.got).length), 0)} Positionen offen.` : ""); };
  ui.querySelectorAll("select,input").forEach(el => el.onchange = sum); sum();
  const sh = $("#xl-sh"); if (sh) sh.onchange = () => xlStart(X.file, sh.value);
  const err = m => { $("#xl-err").innerHTML = `<div class="note bad">${esc(m)}</div>`; };
  $("#xl-x").onclick = () => { S.xl = null; ui.innerHTML = ""; $("#xlf").value = ""; };
  $("#xl-go").onclick = async () => {
    const { cols, items } = plan();
    if (X.cName < 0) return err("Bitte die Spalte mit dem Namen auswählen.");
    if (!cols.length) return err("Bitte mindestens eine Produktspalte auf „neu anlegen“ oder ein Produkt stellen.");
    if (!items.length) return err("Keine Zeile hat einen Namen und einen Eintrag in einer Produktspalte.");
    if (cols.length > 1 && !X.series) { $("#xl-s").focus(); return err("Bitte einen Serien-Namen eintragen, z. B. „Mega Evolution“."); }
    if (needStaff()) return err("Bitte oben rechts ein gültiges Kürzel eintragen, dann noch einmal auf Importieren klicken.");
    $("#xl-go").disabled = true;
    const pid = {};
    for (const i of cols) { const v = X.map[i];
      if (v === "new") { const name = X.head[i] || "Produkt " + (i + 1); const ex = Object.values(S.products).find(p => p.name.toLowerCase() === name.toLowerCase());
        if (ex) { pid[i] = ex.id; const pt = {}; if (X.series && !ex.series) pt.series = X.series; if (ex.archived) pt.archived = false; if (Object.keys(pt).length) await write("products", ex.id, pt); }
        else { pid[i] = newId("p"); await write("products", pid[i], { name, group: X.series || name, variant: "", series: X.series, game: X.game, release: "", unit: "", received: null, supplierOrdered: null, supplierConfirmed: null, archived: false, ...(xlSupCode(name) ? { supCode: xlSupCode(name) } : {}) }, "set"); }
        if (ex && xlSupCode(name) && !ex.supCode) await write("products", ex.id, { supCode: xlSupCode(name) }); }
      else { pid[i] = v; const pt = {}; if (xlSupCode(X.head[i]) && !S.products[v]?.supCode) pt.supCode = xlSupCode(X.head[i]); if (X.series && seriesOf(S.products[v]) !== X.series) pt.series = X.series; if (S.products[v]?.archived) pt.archived = false; if (Object.keys(pt).length) await write("products", v, pt); } }
    let n = 0;
    for (const it of items) {
      let c = custByName(it.name); let cid = c?.id;
      const contact = [it.tel, it.mail].filter(Boolean).join(" · ");
      if (!cid) { cid = newId("c"); await write("customers", cid, { name: it.name, contact, note: "" }, "set"); }
      else if (!c.contact && contact) await write("customers", cid, { contact });
      const base = { customerId: cid, date: today(), staff: staff(), status: "Offen", alloc: null, comment: "Excel-Import", createdAt: new Date().toISOString() };
      // vb-v259: alte Zuteilung (Tommy, 02.12.): grün = bekommen → Abgeholt, rot = nicht abgeholt → gesperrt, Rest offen; „entweder/oder“ = nur eines davon
      if (X.old) { const put = async (h, st, cm) => { await write("orders", newId("o"), { ...base, productId: pid[h.i], qty: h.q, status: st, alloc: st === "Abgeholt" ? h.q : null, comment: cm }, "set"); n++; };
        if (it.red) { for (const h of it.hit) await put(h, "Storniert", "Alte Zuteilung nicht abgeholt: keine neue Zuteilung (Excel-Import)"); if (c?.note == null || !/nicht abgeholt/i.test(c?.note || "")) await write("customers", cid, { note: [c?.note, "Alte Zuteilung nicht abgeholt (Excel-Import " + fmtDate(today()) + ")"].filter(Boolean).join(" · ") }); continue; }
        const eo = it.hit.filter(h => h.eo), one = it.hit.filter(h => !h.eo);
        for (const h of one) { if (h.got) await put(h, "Abgeholt", "Alte Zuteilung bekommen (Excel-Import)"); else { await saveOrder({ ...base, productId: pid[h.i], qty: h.q }, "one"); n++; } }
        if (eo.length) { const g = eo.find(h => h.got); if (g) await put(g, "Abgeholt", "Alte Zuteilung bekommen, entweder/oder (Excel-Import)"); else if (eo.length === 1) { await saveOrder({ ...base, productId: pid[eo[0].i], qty: eo[0].q }, "one"); n++; } else { await saveOrder({ ...base, productId: null, qty: Math.max(...eo.map(h => h.q)), comment: "Excel-Import: entweder/oder" }, "any", eo.map(h => pid[h.i])); n++; } }
        continue; }
      if (it.hit.length === 1) { await saveOrder({ ...base, productId: pid[it.hit[0].i], qty: it.hit[0].q }, "one"); n++; }
      else if (X.rule === "any") { await saveOrder({ ...base, productId: null, qty: Math.max(...it.hit.map(h => h.q)) }, "any", it.hit.map(h => pid[h.i])); n++; }
      else { const g = newId("g"); for (const h of it.hit) { await write("orders", newId("o"), { ...base, productId: pid[h.i], qty: h.q, pairId: g }, "set"); n++; } }
    }
    S.xl = null; setGame("Alle"); toast(`${n} Bestellungen importiert`); location.hash = cols.length > 1 ? "serie-" + pid[cols[0]] : "produkt-" + pid[cols[0]];
  };
}

// ---------- Start: Verbinden
function renderConnect(msg){
  document.querySelector("#nav").hidden = true;
  app.innerHTML = `<div class="setup" style="display:grid;gap:18px">
  <div><h1>Vorbestellungen einrichten</h1><p class="sub">Die Daten liegen in eurer Dropbox, nicht in dieser App und nicht auf GitHub.</p></div>
  ${msg ? `<div class="note bad">${esc(msg)}</div>` : ""}
  <div class="panel"><h2>Erstes Gerät: mit Dropbox verbinden</h2>
    <p class="muted">App key der Dropbox-App eintragen (Einrichtung siehe README). Redirect-URI in der Dropbox-App: <span class="mono">${esc(redirectUri())}</span></p>
    <div class="row"><input id="ak" placeholder="App key" style="flex:1 1 200px" value="${esc(LS.get("vb.appkey") || "")}"><button class="pri" id="con">Mit Dropbox verbinden</button></div></div>
  <div class="panel"><h2>Weiteres Gerät: Einladungscode</h2>
    <div class="row"><input id="ic" placeholder="VB1.…" style="flex:1 1 200px"><button id="join">Verbinden</button></div></div>
  <div class="panel"><h2>Nur ausprobieren</h2><p class="muted">Speichert nur in diesem Browser, mit Beispieldaten. Nichts geht in die Dropbox.</p>
    <div class="row"><button id="try">Ausprobieren</button></div></div></div>`;
  $("#con").onclick = () => { const k = $("#ak").value.trim(); if (!k) return toast("Bitte App key eintragen."); LS.set("vb.appkey", k); startDropboxLogin(k); };
  $("#join").onclick = () => { const c = parseInvite($("#ic").value); if (!c) return toast("Code ungültig."); LS.set("vb.cred", JSON.stringify({ kind: "dropbox", ...c })); location.reload(); };
  $("#try").onclick = () => { LS.set("vb.cred", JSON.stringify({ kind: "local" })); location.reload(); };
}

async function boot(){
  let cred = null;
  try { const back = await finishDropboxLogin(); if (back) { cred = { kind: "dropbox", ...back }; LS.set("vb.cred", JSON.stringify(cred)); } }
  catch (e) { return renderConnect(e.message); }
  S.desktop = await desktopInfo();
  if (S.desktop) cred = { kind: "disk" };
  if (!cred) { try { cred = JSON.parse(LS.get("vb.cred") || "null"); } catch { cred = null; } }
  if (!cred) return renderConnect();
  S.cred = cred;
  S.provider = cred.kind === "disk" ? new DiskProvider() : cred.kind === "dropbox" ? new DropboxProvider(cred) : new LocalProvider();
  addEventListener("error", e => dlog("ERROR", `${e.message} (${(e.filename||"").split("/").pop()}:${e.lineno})`));
  addEventListener("unhandledrejection", e => dlog("ERROR", "Unbehandelt: " + (e.reason?.message || e.reason)));
  dlog("INFO", `Fenster geöffnet, Version ${APP_VERSION}, ${S.desktop ? "Programm" : "Web"}, Kürzel ${staff() || "-"}`);
  if (!S.desktop) extCheck().then(v => { if (v) { dlog("INFO", "etron-Erweiterung aktiv " + v); if (S.loaded?.p) render(); } });
  if (S.desktop) { document.title = "TCG Vorbestellungen";
    // beim Programm an- und abmelden, damit es sich beendet, sobald kein Fenster mehr offen ist
    const wid = Math.random().toString(36).slice(2, 12); const ping = () => desk("/api/ping?id=" + wid).catch(() => {});
    ping(); setInterval(ping, 20000); document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") ping(); });
    // Links nach außen (etron, WhatsApp, E-Mail) im Standardbrowser von Windows öffnen statt im App-Fenster
    document.addEventListener("click", e => { const a = e.target.closest && e.target.closest("a[href]"); if (!a) return; const href = a.getAttribute("href") || "";
      if (!/^(https?:|mailto:|sms:|tel:|whatsapp:)/i.test(href) || href.startsWith(location.origin)) return;
      e.preventDefault(); desk("/api/open", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: a.href }) }).then(r => { if (!r.ok) toast("Link konnte nicht geöffnet werden."); }).catch(() => toast("Link konnte nicht geöffnet werden.")); }, true);
    addEventListener("pagehide", () => { try { navigator.sendBeacon("/api/bye?id=" + wid); } catch (e) {} }); }
  S.doc = new SyncDoc(S.provider, DATA_PATH, null, "vb.cache");
  const cached = await S.doc.loadCache();
  S.db = makeDb(S.doc);
  let seen = "", seenObj = null;
  let lastSt = "";
  S.doc.on(() => {
    drawSync();
    if (S.doc.status !== lastSt && S.doc.status !== "syncing") { if (S.doc.status === "error" || S.doc.status === "offline" || lastSt === "error" || lastSt === "offline") dlog(S.doc.status === "ok" ? "INFO" : "WARN", `Abgleich: ${S.doc.status}${S.doc.error ? " (" + S.doc.error + ")" : ""}`); lastSt = S.doc.status; }
    if (!S.doc.obj) return;
    // Nur neu zeichnen, wenn sich die Daten wirklich geändert haben (nicht nach jedem erfolgreichen Speichern in die Dropbox).
    // vb-v276: statt die ganze Datei zu vergleichen (JSON.stringify bei jeder Änderung, sehr langsam bei vielen Einträgen) Objekt + Änderungszähler prüfen
    // vb-v282: nur bei echter Änderung (eigene Änderung = ver, Abgleich mit anderem Inhalt = chg), nicht bei jedem Abgleich
    const key = S.doc.ver + "|" + (S.doc.chg || 0);
    // Erst nach dem aktuellen Ereignis zeichnen: sonst verschwindet z. B. bei Tab das nächste Feld, bevor es den Fokus bekommt.
    if (key === seen) return; seen = key; seenObj = S.doc.obj; pull(); clearTimeout(S.rt); S.rt = setTimeout(route, 0);
  });
  if (cached) { pull(); route(); }
  await openLog();
  await S.doc.sync();
  if (!S.doc.obj) {
    if (S.doc.status === "ok") { S.doc.obj = emptyData(); S.doc.dirty = true; await S.doc.sync(); }
    else { app.innerHTML = `<div class="note bad">Dropbox nicht erreichbar: ${esc(S.doc.error || "unbekannter Fehler")}. <button id="rt">Erneut versuchen</button> <a class="back" href="#einstellungen">Einstellungen</a></div>`; $("#rt").onclick = () => location.reload(); return; }
  }
  if (cred.kind === "local" && !Object.keys(S.doc.obj.products || {}).length && !LS.get("vb.demo")) { LS.set("vb.demo", "1"); importObj(demoData()); }
  // Änderungen von anderen PCs schneller holen (Tommy, 27.11.): alle 15 s und sofort, wenn das Fenster wieder in den Vordergrund kommt.
  setInterval(() => { if (document.visibilityState === "visible" && !S.doc.dirty) S.doc.sync(); if (document.visibilityState === "visible") openLog().then(d => d.sync()); }, S.desktop ? 10000 : 15000);
  let lastFocusSync = 0; const focusSync = () => { if (document.visibilityState !== "visible" || S.doc.dirty || Date.now() - lastFocusSync < 3000) return; lastFocusSync = Date.now(); S.doc.sync(); };
  addEventListener("focus", focusSync); document.addEventListener("visibilitychange", focusSync);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { S.doc.sync(); S.log?.doc.sync(); } });
}
window.addEventListener("hashchange", () => { S.oq = ""; S.osort = ""; route(); }); // Standard: chronologisch
// Höhe der Kopfleiste für fixierte Tabellenköpfe
const setHdr=()=>document.documentElement.style.setProperty("--hdr", (document.querySelector(".bar")?.offsetHeight||100)+"px");
window.addEventListener("resize", setHdr); setHdr();
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
boot();
