// TCG Vorbestellungen: Oberfläche und Logik.
// Daten liegen ausschließlich in der Dropbox (App-Ordner) oder beim Ausprobieren im Browser.
import { LS, LocalProvider, DropboxProvider, DiskProvider, desktopInfo, desk, startDropboxLogin, finishDropboxLogin, makeInvite, parseInvite, redirectUri } from './storage.js';
import { SyncDoc, DATA_PATH, emptyData, now, stable, clone, merge } from './store.js';
import { APP_VERSION } from './version.js';
import { renderVerkauf } from './verkauf.js';
import { renderKosten } from './kosten.js';
import { renderMonat, lockMonat } from './monat.js';
import { renderCardmarket } from './cardmarket.js';
import { renderStockana, stockTick } from './stockana.js';
import { renderTcgpreise } from './tcgpreise.js';
import { norm, lev, similar, telKey } from './namen.js';
import { renderEtKunden } from './etkunden.js';
import { renderEtAlt } from './etalt.js';
import { renderAsmkorb } from './asmkorb.js';
import { bestellBar } from './bestell.js';
import { renderCgkorb, renderBskorb, renderBfkorb, renderPgkorb } from './cgkorb.js';
import { renderAbholungen, loadPickups, updateBadge as abBadge } from './abholung.js';
import { ausPanel, bindAus, ausDaily, ausHtml, bindAusAsk } from './webshopaus.js';
import { tcgPanel, bindTcg, tcgDaily, tcgForNew, tcgWordsWrite } from './tcg.js';
import { webCatPath } from './webkat.js';
import { renderSuchwort, swDaily, swForNew } from './suchwort.js';
import { webshopPanel, bindWebshop, webshopDaily, ribbonForNew, stuckHtml, checkStuck } from './webshop.js';
import { ART, HEO_URL, CG_ERR, cgParse, cgVkRows, cgLoad, bsParse, bsRowsAll, bsLoad, artBoosterName, artLoadLists, renderArtikel, artLink, artCountryCode, artMfrObj, artAutoOn, artAutoRun, artPubGuess, mktApp, artListSet } from './artikel.js';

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
  gateStaff(); betaNav(); if(v!==markStaff.last){ markStaff.last=v; monatStaffChanged(); }
  staffEl.classList.toggle("need", !v || (known.length>0 && !rec)); staffEl.title = rec ? `Angemeldet als ${rec.name}` : (v && known.length ? "Kürzel nicht angelegt" : ""); }
staffEl.addEventListener("change", () => { const k=staffEl.value.toUpperCase().trim(); if(staffRec(k)?.pin && k!==keepK()){ staffEl.value=""; sess("vb.staff", null); markStaff(); return askPin(k); } staffEl.value = k; sess("vb.staff", k); markStaff(); });
staffEl.addEventListener("input", markStaff); $("#staffbtn").onclick=()=>pickStaff(); markStaff();
const staff = () => staffEl.value.toUpperCase().trim();
function setStaff(k, keep){ staffEl.value=k||""; sess("vb.staff", k||null); try{ if(keep&&k) localStorage.setItem(KEEP,k); else localStorage.removeItem(KEEP); }catch(e){} touch(); markStaff(); }
/* Mitarbeiterwechsel/Abmelden: Monatsabschluss sofort sperren (Fable 18.12.) */
function monatStaffChanged(){ lockMonat(); try{ if(h0()==="monat"&&S.loaded?.o) renderNow(); }catch(e){ /* beim Start ist h0 noch nicht definiert */ } }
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
// Knopf in etron auf GW-Bestellungen: #gw-<Bestellung>.<Zeit>
function gwWish(){ const m=/^#gw-(\d{1,9})\.(\d+)$/.exec(location.hash||""); if(!m) return; ART.gwWish={po:+m[1],key:m[2]}; history.replaceState(null,"",location.pathname+location.search+"#gw"); }
function route(){ gwWish(); const h=(location.hash||"#produkte").slice(1); if(h!=="gw"&&typeof app!=="undefined"&&app) app.classList.remove("gwtab"); document.querySelectorAll("#nav a").forEach(a=>{const v=a.dataset.v; a.classList.toggle("on", h===v || (v==="produkte"&&(h.startsWith("produkt-")||h.startsWith("serie-"))) || (v==="kunden"&&h.startsWith("kunde-")) || (v==="etartikel"&&h.startsWith("etartikel")) || (v==="asmkorb"&&h.startsWith("asmkorb")) || (v==="cgkorb"&&h.startsWith("cgkorb")) || (v==="bskorb"&&h.startsWith("bskorb")) || (v==="bfkorb"&&h.startsWith("bfkorb")) || (v==="pgkorb"&&h.startsWith("pgkorb")));}); document.querySelectorAll("#nav .navdd").forEach(d=>{ d.classList.remove("open"); d.querySelector(".navbtn").classList.toggle("on",!!d.querySelector("a.on")); }); navGrp(); render(); }
// Untergruppen im etron-Menü (Tommy, 1.1.2027): offen ist beim Öffnen nur die Gruppe der aktuellen Seite
function navGrp(){ document.querySelectorAll("#nav .navgrp").forEach(g=>navGrpSet(g, !!g.querySelector("a.on"))); }
function navGrpSet(g, on){ g.classList.toggle("open",on); g.querySelector(".navgbtn").setAttribute("aria-expanded",on); }
// Dropdown-Menüs oben (Tommy, 30.11.): „etron ▾“ und „Mehr ▾“
document.addEventListener("click",e=>{ const gb=e.target.closest&&e.target.closest("#nav .navgbtn"); if(gb){ const g=gb.parentElement; navGrpSet(g, !g.classList.contains("open")); return; }
  const b=e.target.closest&&e.target.closest("#nav .navbtn"); if(b) navGrp(); document.querySelectorAll("#nav .navdd").forEach(d=>{ if(b&&d.contains(b)) d.classList.toggle("open"); else d.classList.remove("open"); }); });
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
  if(h0()!=="monat") lockMonat(); /* Monatsabschluss beim Verlassen sperren, auch bei frühem return */
  if (S.err) { app.innerHTML = `<div class="note bad">${esc(S.err)}</div>`; return; }
  if (!(S.loaded.p&&S.loaded.c&&S.loaded.o)) return;
  if (!S.skipImport && !Object.keys(S.products).length && !Object.keys(S.orders).length && h0()!=="einstellungen") return renderImport();
  const h=h0();
  const keepFocus = document.activeElement && document.activeElement.id; const sel = keepFocus && document.activeElement.selectionStart;
  S.waqPage = h.startsWith("produkt-") || h.startsWith("serie-"); betaNav();
  try{ const nk=document.querySelector('#nav a[data-v="kunden"]'); if(nk){ const nd=Object.values(S.customers).filter(c=>dupesOf(c).length).length; nk.innerHTML=`Kunden${nd?` <span class="pill s-Warteliste" title="${nd} Kunden sehen nach Dublette aus (Name, etron-Nr., Telefon oder E-Mail)" style="font-size:11px;padding:0 6px">${nd}</span>`:""}`; } }catch(e){}
  app.classList.toggle("grau",/^[a-z]+korb(-|$)/.test(h)); // Lieferanten-Listen ohne bunte Kästen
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
  else if (h==="monat") renderMonat(app, MO_CTX);
  else if (h==="cardmarket") renderCardmarket(app, CM_CTX);
  else if (h==="cmstock") renderStockana(app, SA_CTX);
  else if (h==="tcgpreise") renderTcgpreise(app, TP_CTX);
  else if (h==="suchbegriffe") renderSuchwort(app, SW_CTX);
  else if (h==="etkunden") renderEtKunden(app, EK_CTX);
  else if (h==="etalt") renderEtAlt(app, EA_CTX);
  else if (h==="abholungen") renderAbholungen(app, AB_CTX);
  else if (h==="asmkorb"||h.startsWith("asmkorb-")) renderAsmkorb(app, AK_CTX, h.slice(8));
  else if (h==="cgkorb"||h.startsWith("cgkorb-")) renderCgkorb(app, CG_CTX, h.slice(7));
  else if (h==="bskorb"||h.startsWith("bskorb-")) renderBskorb(app, BS_CTX, h.slice(7));
  else if (h==="bfkorb"||h.startsWith("bfkorb-")) renderBfkorb(app, BF_CTX, h.slice(7));
  else if (h==="pgkorb"||h.startsWith("pgkorb-")) renderPgkorb(app, PG_CTX, h.slice(7));
  else if (h==="gw") { ART.tab="gw"; renderArtikel(""); }
  else if (h==="etartikel"||h.startsWith("etartikel-")) { ART.tab=""; renderArtikel(h.slice(10)); }
  // Seite aus einem etron-Knopf, die diese (alte) App noch nicht kennt: einmal neu laden (Tommy landete am 29.12. nach einem Update woanders)
  else if (/^[a-z]+korb-\d/.test(h) && sessionStorage.getItem("vb.neu")!==h) { sessionStorage.setItem("vb.neu",h); location.reload(); }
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
  ${stuckHtml(WEB_CTX)}${ausHtml(WEB_CTX)}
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
  { const sb=$("#ws-stuck"); if(sb) sb.onclick=()=>{ if(!etronOn()) return toast("etron ist nicht verbunden (Erweiterung)."); checkStuck(WEB_CTX); }; bindAusAsk(WEB_CTX); }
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
// Für den Event-Planer (planer.html): nur Kürzel, Namen und ob es eine PIN gibt (nicht die PIN selbst), damit er die Datei mit den Kundendaten nicht lesen muss
function leuteMerken(){ const l=JSON.stringify(Object.values(S.staff||{}).map(m=>({k:m.kuerzel,n:m.name||"",p:m.pin?1:0}))); if(LS.get("vb.leute")!==l) LS.set("vb.leute",l); }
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
// Monatsabschluss (js/monat.js, Tommy 18.12.): nur lesend, gleiche Helfer
const MO_CTX = { ...VK_CTX, rerender:()=>{ if(h0()==="monat") render(); }, isBoss:()=>isAdmin(), isPage:()=>h0()==="monat", checkPin:async v=>{ const m=staffRec(); return !!(isAdmin()&&m&&m.pin&&v&&await pinHash(m.id,v)===m.pin); } };
// Cardmarket (js/cardmarket.js, Tommy 11.12.): Hersteller-Link prüfen, Preisabgleich AT/DE. Cardmarket-API nur lesend; VK setzen nur mit PIN (Tommy).
const CM_CTX = { ...VK_CTX, provider:()=>S.provider, saveFile:(n,b)=>saveFile(n,b), rerender:()=>{ if(h0()==="cardmarket") render(); }, extSend:m=>extSend(m), extVer:()=>String(S.extOk||""), readFile:f=>S.provider.read(f), writeFile:(f,d,rev)=>S.provider.write(f,d,rev), isBoss:()=>typeof isAdmin==="function"?!!isAdmin():!!staffRec()?.pin, checkPin:async v=>{ const m=staffRec(); return !!(m&&m.pin&&v&&await pinHash(m.id,v)===m.pin); }, isPage:()=>h0()==="cardmarket", staffName:()=>staffName(), config:()=>S.config, writeConfig:(k,v)=>write("config",k,v,"set") };
// TCG-Preise (js/tcgpreise.js, Tommy 29.12.): Vergleich mit Händlern aus Österreich je Set und für Ladenhüter; appOpen = in der App zugeteilt, noch ohne etron-Auftrag
const TP_CTX = { ...CM_CTX, rerender:()=>{ if(h0()==="tcgpreise") render(); }, isPage:()=>h0()==="tcgpreise", appOpen:id=>{ let n=0; for(const p of Object.values(S.products||{})) if(+artIdOf(p.etronArtId)===+id) for(const o of ordersOf(p.id)) if(o.status!=="Storniert"&&o.status!=="Warteliste"&&!etDone(o)) n+=+o.alloc||0; return n; } };
// Stock-Analyse (js/stockana.js, Tommy 24.12.): Cardmarket-Bestand und Verkäufe auswerten; lädt einmal täglich automatisch, solange die App offen ist
const SA_CTX = { ...VK_CTX, rerender:()=>{ if(h0()==="cmstock") render(); }, isPage:()=>true, isBoss:()=>!!isAdmin(), extSend:m=>extSend(m), extVer:()=>String(S.extOk||""), readFile:f=>S.provider.read(f), provider:()=>S.provider, saveFile:(n,b)=>saveFile(n,b), onAuto:warn=>{ S.stockWarn=warn; betaNav(); } };
setTimeout(function saTick(){ try{ if(S.provider&&S.config&&!S.desktop) stockTick(SA_CTX).catch(()=>{}); }catch(e){} setTimeout(saTick,60*1000); },40000);
// Doppelte etron-Kunden (js/etkunden.js, Tommy 11.12.): Liste + Knopf „Zusammenführen“ (nur Tommy, vb-v342) über den etron-Assistenten.
const EK_CTX = { ...VK_CTX, rerender:()=>{ if(h0()==="etkunden") render(); }, customerUrl:()=>String((S.config?.etron||{}).customerUrl||""), isBoss:()=>!!isAdmin(), staffName:()=>staffName(), relinkApp:async(oldId,newId)=>{ let found=0, done=0; for(const c of Object.values(S.customers||{})) if(c&&String(c.etronId||"").trim()===String(oldId)){ found++; if(await write("customers",c.id,{etronId:String(newId)})) done++; } return {found,done}; }, appByEtron:id=>Object.values(S.customers||{}).filter(c=>c&&String(c.etronId||"").trim()===String(id)).map(c=>({id:c.id,name:c.name||"?"})) };
// Alte Kunden archivieren (js/etalt.js, Tommy 2.1.2027): nur Tommy mit PIN
const EA_CTX = { ...VK_CTX, rerender:()=>{ if(h0()==="etalt") render(); }, customerUrl:()=>String((S.config?.etron||{}).customerUrl||""), isBoss:()=>!!isAdmin(), appCustomers:()=>Object.values(S.customers||{}).filter(Boolean).map(c=>{ const k=contactFields(c); return {etronId:c.etronId,name:c.name,phone:k.tel,email:k.mail}; }) };

// Abholungen (js/abholung.js): etron-Aufträge mit bereiter Ware, Erinnerung per WhatsApp / E-Mail über etron (Tommy, 03.12.)
const AB_CTX = { ewCall:(...a)=>ewCall(...a), ewCfg:(...a)=>ewCfg(...a), ewList:v=>ewList(v), esc:v=>esc(v), toast:(...a)=>toast(...a), dlog:(...a)=>dlog(...a), etronOn:()=>etronOn(), extCheck:()=>extCheck(),
  rerender:()=>{ if(h0()==="abholungen") render(); }, isPage:()=>h0()==="abholungen", today:()=>today(), fmtDate:d=>fmtDate(d), staffName:()=>staffName(), needStaff:()=>needStaff(), templates:()=>templates(),
  config:()=>S.config, writeConfig:(k,v)=>write("config",k,v,"set"), waLink:(n,t)=>waLink(n,t), waTarget:()=>waTarget(), waTab:(e,u)=>waTab(e,u),
  // vb-v362: Cardmarket-Status für „Stornierte CM-Aufträge“ (gleiche Helfer wie die Cardmarket-Seite)
  extSend:m=>extSend(m), extVer:()=>String(S.extOk||""), readFile:f=>S.provider.read(f) };
// Asmodee-Warenkorb (js/asmkorb.js, Tommy 23.12.): etron-Bestellung mit VE-Vorschlag über die Erweiterung in den Asmodee-Shop legen
const AK_CTX = { ...VK_CTX, admin:()=>isAdmin(), rerender:()=>{ if(h0().startsWith("asmkorb")) render(); }, extSend:m=>extSend(m), extVer:()=>String(S.extOk||""), config:()=>S.config, patchConfig:(k,v)=>WEB_CTX.patchConfig(k,v), freshConfig:()=>WEB_CTX.freshConfig(), readFile:f=>S.provider.read(f), writeFile:(f,d,rev)=>S.provider.write(f,d,rev) };
// Cubegolem-Warenkorb (js/cgkorb.js, Tommy 29.12.): dasselbe für cubegolem.de und cubegolem.si
const CG_CTX = { ...AK_CTX, rerender:()=>{ if(h0().startsWith("cgkorb")) render(); } };
// Burst-Warenkorb (Tommy 29.12.): dieselbe Seite für burstspiele.de
const BS_CTX = { ...AK_CTX, rerender:()=>{ if(h0().startsWith("bskorb")) render(); } };
const BF_CTX = { ...AK_CTX, rerender:()=>{ if(h0().startsWith("bfkorb")) render(); } }; // Blackfire (Tommy 29.12.)
// Pegasus-Warenkorb (Tommy 29.12.): dieselbe Seite für b2b.pegasus.de
const PG_CTX = { ...AK_CTX, rerender:()=>{ if(h0().startsWith("pgkorb")) render(); } };
// Zähler „Abholungen“ im Menü: einmal kurz nach dem Start und dann alle 30 Minuten im Hintergrund aus etron lesen
// Webshop „vorbestellbar“ (js/webshop.js, Tommy 11.12.): Band + „Verkauf fortsetzen“ abgleichen, einmal täglich automatisch
const WEB_CTX = { ...VK_CTX, config:()=>S.config,
  // vb-v381: nur einzelne Felder ändern (andere PCs) / vorher den aktuellen Dropbox-Stand holen
  patchConfig:(k,v)=>{ const o=S.doc?.obj?.config?.[k]; return write("config",k,v,o&&!o.deleted?"update":"set"); }, freshConfig:async()=>{ if(!S.doc) return false; await S.doc.sync(); return S.doc.status==="ok"||(S.doc.status==="syncing"&&Date.now()-S.doc.lastSync<60000); },
  writeConfig:(k,v)=>write("config",k,v,"set"), canEdit:()=>betaOk()||isAdmin(), rerender:()=>{ if(h0()==="einstellungen"||h0()==="produkte") render(); } };
// Suchbegriffe je Webshop-Kategorie (js/suchwort.js, Tommy 28.12.)
const SW_CTX = { ...WEB_CTX, provider:()=>S.provider, staffName:()=>staffName(), parseCsv:t=>parseCsv(t), rerender:()=>{ if(h0()==="suchbegriffe") render(); } };
setTimeout(function wsTick(){ try{ if(S.config) webshopDaily(WEB_CTX); if(S.config) swDaily(SW_CTX); if(S.config) tcgDaily(WEB_CTX); if(S.config) ausDaily(WEB_CTX); }catch(e){} setTimeout(wsTick,10*60*1000); },15000);
setTimeout(function abTick(){ try{ if(etronOn()&&!S.desktop&&h0()!=="abholungen") loadPickups(AB_CTX,true); else abBadge(AB_CTX); }catch(e){} setTimeout(abTick,30*60*1000); },8000);

// ---------- etron in der Web-Version: über die Chrome-Erweiterung „TCG Vorbestellungen – etron-Verbindung“ (Ordner erweiterung/)
// Die Erweiterung reicht nur Anfragen an https://<instanz>.wawi.onretail.eu/api/… weiter. Zugang (Adresse, Key, Secret) liegt in der Dropbox.
const ETRON_EXT_ID = "fcfmfmnppjflcimfmfeajncklmodkdel";
const ETRON_FILE = "etron-zugang.json";
function extSend(msg){ return new Promise((ok,no)=>{ const rt=globalThis.chrome?.runtime; const miss=()=>no(Object.assign(new Error("Die etron-Erweiterung ist in diesem Browser nicht installiert oder ausgeschaltet (siehe Einstellungen → etron-Schnittstelle)."),{noext:true}));
  if(!rt?.sendMessage) return miss(); try{ rt.sendMessage(ETRON_EXT_ID,msg,r=>{ if(rt.lastError||!r) return miss(); ok(r); }); }catch(e){ miss(); } }); }
// 1.12: Knöpfe auf heo/Cubegolem-Produktseiten legen Links in die Warteschlange der Erweiterung; die App holt sie hier ab (Tommy, 29.11.)
async function extQueuePoll(){ if(!S.extOk||S.extOk===true||typeof betaOn!=="function"||!/^1\.(1[2-9]|[2-9]\d)/.test(String(S.extOk))) return;
  if(!betaOn()) return extAutoOff();
  if(EXTQ.busy) return; EXTQ.busy=true; try{ await extQueuePoll1(); } finally{ EXTQ.busy=false; } }
const EXTQ={busy:false,cfg:null,cfgT:0,front:false}; window.vbExtKick=()=>extQueuePoll();
// vb-v377: Niemand mit Recht „Artikel anlegen“ angemeldet (z. B. nach 30 Min.) → der Knopf holt die App nach vorne, statt auf der Lieferantenseite ins Leere zu warten. Erst wenn die Mitarbeiter geladen sind.
async function extAutoOff(){ if(EXTQ.cfg===false||!Object.keys(S.staff||{}).length||!/^1\.(1[5-9]|[2-9]\d)/.test(String(S.extOk))) return; EXTQ.cfg=false; try{ await extSend({type:"cfg",auto:false}); }catch(e){ EXTQ.cfg=null; }
  // Chrome ganz beendet (pagehide kam nicht mehr an): der Knopf hat die App nur im Hintergrund geöffnet → einmal nach vorne holen, damit man sich anmelden kann; danach läuft der Artikel weiter.
  // „open“ der Erweiterung braucht eine gültige Produktadresse, diese hier gibt es nicht (kein echtes Ergebnis wird überschrieben).
  if(!EXTQ.front){ EXTQ.front=true; if(document.hidden&&location.hash==="#etartikel"&&performance.getEntriesByType("navigation")[0]?.type==="navigate") extSend({type:"result_put",url:"https://heo.com/de/de/product/vb-anmelden",ok:false,done:false,msg:"Bitte in der App anmelden",open:true}).catch(()=>{}); } }
// Ohne PIN ist man nach dem Schließen der App abgemeldet: Knopf soll sie dann sichtbar öffnen
window.addEventListener("pagehide",()=>{ if(EXTQ.cfg===true&&!staffRec()?.pin){ EXTQ.cfg=null; extSend({type:"cfg",auto:false}).catch(()=>{}); } });
async function extQueuePoll1(){ // Schalter „Direkt anlegen“ an die Erweiterung melden (ab 1.15)
  const auto=artAutoOn(); if((EXTQ.cfg!==auto||Date.now()-EXTQ.cfgT>60e3 /* zweites App-Fenster kann es umgestellt haben */)&&/^1\.(1[5-9]|[2-9]\d)/.test(String(S.extOk))){ try{ await extSend({type:"cfg",auto}); EXTQ.cfg=auto; EXTQ.cfgT=Date.now(); }catch(e){} }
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
// vb-v376 (Tommy, 18.12.): US-EAN mit führender 0 (13-stellig, z. B. Exploding Kittens, Fantasy Flight 0841333) → Barcode 12-stellig (der Scanner liest beim Zubuchen nur 12 Stellen),
// die 0-Form zusätzlich unter „Zusätzliche Barcodes“. Gilt nur für Neuanlagen und leere Barcodes; vorhandene Barcodes bleiben unverändert.
const ewEan12 = e => { const s=ewStr(e,20); return /^0\d{12}$/.test(s)?{bc:s.slice(1),zero:s}:{bc:s,zero:""}; };
const ewGtinEq = (a,b) => { const z=x=>{ const t=String(x||"").trim(); return /^\d+$/.test(t)?t.replace(/^0+/,""):""; }; return !!z(a)&&z(a)===z(b); };
async function ewXbcZero(c,pid,zero){ if(!pid||!zero) return ""; try{ const X=await ewXbc(c); if(!X) return `Zusatz-Barcode ${zero} nicht gesetzt (Feld in etron nicht erkannt oder nicht lesbar)`; const cur=(await ewXbcGet(c,X,[pid]))[pid]||[]; if(cur.includes(zero)) return "";
    const w=await ewXbcAdd(c,X,pid,cur,zero); if(!w) return `Zusatz-Barcode ${zero} nicht gesetzt`; await ewCall(c,"POST","/call/product.product/write",null,{ids:[pid],args:[w],kwargs:{}}); return `Barcode 12-stellig, ${zero} als zusätzlicher Barcode`; }
  catch(e){ return `Zusatz-Barcode ${zero} nicht gesetzt: `+String(e.message||e).slice(0,80); } }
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
    return { auto, sup:m(sup,x=>({id:x.id,name:ewStr(x.name,80)})), cat:m(cat,x=>({id:x.id,name:ewStr(x.complete_name||x.name,120)})), tax:m(tax,x=>({id:x.id,name:ewStr(x.name,80),amount:Number(x.amount),price_include:x.price_include})), pos:m(pos,x=>({id:x.id,name:ewStr(x.name,80)})), pub:(m(pub,x=>({id:x.id,name:webCatPath(ewStr(x.display_name,120))}))||null)?.filter(x=>x.name).sort((a,b)=>a.name.localeCompare(b.name,"de"))||null,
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
    const F=["id","default_code","barcode","name","active","product_tmpl_id","list_price","standard_price"], A=["active","in",[true,false]], items=[], sup=[]; /* vb-v372: VK/EK für die Liste (Tommy 18.12.) */ const pr=p=>({vk:typeof p.list_price==="number"?p.list_price:null,ekEt:typeof p.standard_price==="number"&&p.standard_price>0?p.standard_price:null});
    for(let i=0;i<codes.length;i+=80){ const cc=codes.slice(i,i+80); items.push(...ewList(await ewCall(c,"GET","/search_read/product.product",{domain:["&",A,"|",["default_code","in",cc],["default_code","in",cc.map(x=>x.toLowerCase())]],fields:F,limit:400})));
      try{ const si=ewList(await ewCall(c,"GET","/search_read/product.supplierinfo",{domain:[["product_code","in",cc]],fields:["product_code","product_tmpl_id"],limit:400}));
        const tids=[...new Set(si.map(s=>Array.isArray(s.product_tmpl_id)?s.product_tmpl_id[0]:s.product_tmpl_id).filter(Boolean))];
        const pp=tids.length?ewList(await ewCall(c,"GET","/search_read/product.product",{domain:["&",A,["product_tmpl_id","in",tids]],fields:[...F,"product_tmpl_id"],limit:400})):[];
        for(const s of si){ const t=Array.isArray(s.product_tmpl_id)?s.product_tmpl_id[0]:s.product_tmpl_id; for(const p of pp.filter(p=>(Array.isArray(p.product_tmpl_id)?p.product_tmpl_id[0]:p.product_tmpl_id)===t)) sup.push({supcode:s.product_code,id:p.id,product_tmpl_id:p.product_tmpl_id,name:ewStr(p.name,120),code:p.default_code||"",barcode:p.barcode||"",active:p.active!==false,...pr(p)}); } }
      catch(e){ dlog("WARN","Lieferanten-Nummern in etron nicht lesbar: "+String(e.message||e).slice(0,160)); } }
    const hf=/^[a-z_][a-z0-9_]{1,60}$/.test(String(b.herst||""))?b.herst:"";
    if(hf) for(let i=0;i<codes.length;i+=80){ const cc=codes.slice(i,i+80); try{
        const tt=ewList(await ewCall(c,"GET","/search_read/product.template",{domain:["&",A,[hf,"in",cc]],fields:["id",hf],limit:400}));
        const pp=tt.length?ewList(await ewCall(c,"GET","/search_read/product.product",{domain:["&",A,["product_tmpl_id","in",tt.map(t=>t.id)]],fields:[...F,"product_tmpl_id"],limit:400})):[];
        for(const t of tt) for(const p of pp.filter(p=>(Array.isArray(p.product_tmpl_id)?p.product_tmpl_id[0]:p.product_tmpl_id)===t.id)) sup.push({supcode:String(t[hf]||""),herst:true,id:p.id,product_tmpl_id:p.product_tmpl_id,name:ewStr(p.name,120),code:p.default_code||"",barcode:p.barcode||"",active:p.active!==false,...pr(p)}); }
      catch(e){ dlog("WARN","Herstellercode in etron nicht lesbar: "+String(e.message||e).slice(0,160)); } }
    for(let i=0;i<eans.length;i+=80) items.push(...ewList(await ewCall(c,"GET","/search_read/product.product",{domain:["&",A,["barcode","in",eans.slice(i,i+80)]],fields:F,limit:400})));
    // Zusätzliche Barcodes (Tommy, 09.12.): alte EAN einer Neuauflage findet den Artikel trotzdem
    let XB={}; try{ const X=await ewXbc(c); if(X&&eans.length){ const ids=[...await ewXbcFind(c,X,eans)], have=new Set(items.map(p=>p.id)), miss=ids.filter(id=>!have.has(id)); if(miss.length) items.push(...ewList(await ewCall(c,"GET","/search_read/product.product",{domain:["&",A,["id","in",miss]],fields:F,limit:600}))); if(ids.length) XB=await ewXbcGet(c,X,ids); } }catch(e){ dlog("WARN","Zusätzliche Barcodes nicht lesbar: "+String(e.message||e).slice(0,160)); }
    dlog("INFO",`Artikel-Abgleich: ${codes.length} Nummern, ${eans.length} EAN → ${items.length} Treffer, ${sup.length} über Lieferanten-Nr.`);
    return {items:items.map(p=>({id:p.id,product_tmpl_id:Array.isArray(p.product_tmpl_id)?p.product_tmpl_id[0]:p.product_tmpl_id||0,code:p.default_code||"",barcode:p.barcode||"",...(XB[p.id]?.length?{xbc:XB[p.id]}:{}),name:ewStr(p.name,120),active:p.active!==false,...pr(p)})),sup,base:ewBase(c).replace(/\/api\/v2$/,"")}; },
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
    const E12=ewEan12(b.ean); if(/^\d{8,14}$/.test(E12.bc)) cmp("ean","barcode",E12.bc,"Barcode",ewGtinEq); /* vb-v376: mit/ohne führende 0 = gleich, vorhandener Barcode bleibt */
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
    /* vb-v363 (Tommy, 17.12.): im Prüffeld der Händlerseite (pubOffer) Webshop-Freigabe auch ohne Gemeinsame Einstellung anbieten, dann nicht vorangehakt */
    if(b.publish||b.pubOffer){ if(!fn(M.publ)){ if(b.publish) skip.push("Veröffentlichen: Feld in etron nicht erkannt"); } else if(t[fn(M.publ)]!==true) opt("publ","Im Webshop veröffentlichen","nein","ja",{[fn(M.publ)]:true},!!b.publish); }
    if(b.oos||(b.oosOffer&&betaOk())){ if(!fn(M.oos)){ if(b.oos) skip.push("Nicht vorrätig verkaufen: Feld in etron nicht erkannt"); } else if(t[fn(M.oos)]!==true) opt("oos","Nicht vorrätig: Verkauf fortsetzen","nein","ja",{[fn(M.oos)]:true},!!b.oos); } /* vb-v374: im Prüffeld (oosOffer) immer anbieten, nicht vorangehakt */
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
    /* vb-v363 (Tommy, 17.12.): vorhandene Nachbestellregel fürs Prüffeld (nur Tommy) */
    if(b.dry&&b.opOffer&&isAdmin()){ try{ const ops=ewList(await ewCall(c,"GET","/search_read/stock.warehouse.orderpoint",{domain:["&",["active","in",[true,false]],["product_id","=",pid]],fields:["id","product_min_qty","product_max_qty","active"],limit:5})); const op=ops.find(o=>o.active!==false)||ops[0]; cur.op=op?{min:+op.product_min_qty||0,max:+op.product_max_qty||0,active:op.active!==false}:null; }catch(e){ cur.opErr=String(e.message||e).slice(0,80); } }
    if(b.dry) return {changes:O.filter(o=>o.def).map(o=>o.lab),opts:outO,skip,name:ewStr(t.name,120),cur};
    const pick=Array.isArray(b.pick)?new Set(b.pick.map(String)):null; const chosen=O.filter(o=>pick?pick.has(o.k):o.def);
    const v={}, sels=new Map(), ch=[]; let gal=null, opR=null, mainO=null;
    for(const o of chosen){ if(o.img){ if(typeof b.image==="string"&&b.image.length<7e6&&/^[A-Za-z0-9+/=]+$/.test(b.image)){ v.image_1920=b.image; ch.push(o.lab); } else skip.push("Bild: nicht ladbar"); continue; }
      if(o.gal){ gal=o; continue; } if(o.opr){ opR={...o.opr,lab:o.lab}; continue; } if(o.main){ mainO={...o.main,lab:o.lab}; continue; } Object.assign(v,o.w); if(o.seller) v.seller_ids=[[0,0,o.seller]]; if(o.sel){ const s=sels.get(o.sel.id)||{}; Object.assign(s,o.sel.w); sels.set(o.sel.id,s); } ch.push(o.lab); }
    if(Object.keys(v).length){ try{ await ewCall(c,"POST","/call/product.template/write",null,{ids:[tid],args:[v],kwargs:{}}); }
      catch(e){ /* vb-v311: Bild unlesbar → ohne Bild nochmal, Rest trotzdem übernehmen */ if(!v.image_1920||!/bild|image/i.test(String(e.message||e))) throw e; delete v.image_1920; const il=ch.findIndex(x=>/Hauptbild/.test(x)); if(il>=0) ch.splice(il,1); skip.push("Hauptbild: von etron nicht lesbar"); if(Object.keys(v).length) await ewCall(c,"POST","/call/product.template/write",null,{ids:[tid],args:[v],kwargs:{}}); } }
    for(const [sid,w] of sels) await ewCall(c,"POST","/call/product.supplierinfo/write",null,{ids:[sid],args:[w],kwargs:{}});
    if(E12.zero&&chosen.some(o=>o.k==="ean")){ const m=await ewXbcZero(c,pid,E12.zero); if(/^Barcode 12/.test(m)) ch.push(m); else if(m) skip.push(m); } /* vb-v376 */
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
    /* vb-v363 (Tommy, 17.12.): Nachbestellregel anlegen/ändern, nur Tommy (TU mit PIN) */
    if(pick&&pick.has("op")&&!b.op) skip.push("Nachbestellregel: Min fehlt");
    if(pick&&pick.has("op")&&b.op){ if(!isAdmin()) skip.push("Nachbestellregel: nur Tommy"); else { try{ const r=await ewOpSet(c,pid,tid,id(b.supplier),b.op.min,b.op.max); if(r.ch) ch.push(r.txt); else skip.push(r.txt); }catch(e){ skip.push("Nachbestellregel: "+String(e.message||e).slice(0,80)); } } }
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
    const E12=ewEan12(b.ean); if(ewStr(b.code)) v.default_code=ewStr(b.code,60); if(/^\d{8,14}$/.test(E12.bc)) v.barcode=E12.bc;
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
    /* vb-v378 (Tommy 23.12.): Sammelkartenspiele bekommen Hauptkategorie, Unterkategorie und Suchbegriffe gleich mit (js/tcg.js) */
    let tcgMsg="", tcgW=""; { let P=String(b.pub??"").split(/[,\s]+/).map(id).filter(Boolean).slice(0,6); const T=await tcgForNew(WEB_CTX,c,name,P); if(fn(M.pub)&&T.pubs.length) v[fn(M.pub)]=[[6,0,T.pubs]]; tcgW=T.words; tcgMsg=fn(M.pub)?T.msg:"";
      /* vb-v388 (Tommy 28.12.): dazu die bestätigten Suchbegriffe der Webshop-Kategorie (js/suchwort.js) */ const W=await swForNew(WEB_CTX,c,name,T.pubs,tcgW); tcgW=W.words; if(W.add.length) tcgMsg=(/Suchbegriffe: /.test(tcgMsg)?tcgMsg+", ":(tcgMsg?tcgMsg+" · ":"")+"Suchbegriffe: ")+W.add.join(", "); }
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
    /* vb-v363 (Tommy, 17.12.): Nachbestellregel gleich mit anlegen, nur Tommy (TU mit PIN); Fehler bricht die Anlage nicht ab */
    let opMsg=""; if(b.op&&typeof b.op==="object"&&pp[0]?.id){ if((v.detailed_type||v.type)&&(v.detailed_type||v.type)!=="product") opMsg="Nachbestellregel nur bei Lagerartikeln"; else if(!isAdmin()) opMsg="Nachbestellregel nicht angelegt (nur Tommy)"; else { try{ opMsg=(await ewOpSet(c,pp[0].id,tid,id(b.supplier),b.op.min,b.op.max)).txt; }catch(e){ opMsg="Nachbestellregel nicht angelegt: "+String(e.message||e).slice(0,100); } } }
    const bcMsg=v.barcode&&E12.zero?(pp[0]?.id?await ewXbcZero(c,pp[0].id,E12.zero):`Zusatz-Barcode ${E12.zero} nicht gesetzt (Artikel-ID fehlt)`):""; /* vb-v376: 0-Form als Zusatz-Barcode */
    if(tcgW){ const e=await tcgWordsWrite(WEB_CTX,c,tid,tcgW); if(e) tcgMsg=(tcgMsg?tcgMsg.replace(/( · )?Suchbegriffe: .*$/,"")+" · ":"").replace(/^ · /,"")+e; }
    await ewArtNote(c,tid,"Angelegt",/^Nachbestellregel angelegt/.test(opMsg)?opMsg:"");
    if(b.oos&&fn(M.oos)) await ribbonForNew(WEB_CTX,c,tid); /* Webshop „vorbestellbar“ (Tommy 11.12.) */
    return {tmpl:tid,id:pp[0]?.id||null,opMsg,bcMsg,tcgMsg,attrMiss,attrSet:(v.attribute_line_ids||[]).length,galN:gal.n,galErr:gal.err,code:pp[0]?.default_code||v.default_code||"",link:ewBase(c).replace(/\/api\/v2$/,"")+`/web#id=${tid}&model=product.template&view_type=form`}; },
  // Preisabgleich (Tommy, 29.11., Games-Workshop-Liste): VK und EK vorhandener Artikel aktualisieren; dry = nur Vorschau
  // GW-Bilder (vb-v203): welche Artikel haben noch kein Bild?
  // GW-Bestellung (Tommy, 30.11.): offene Angebotsanfragen an GW + Rückstandsliste (offene Wareneingänge von GW)
  // GW-Woche (Tommy, 29.12.): „Nicht mehr nachbestellen“ archiviert die aktiven Nachbestellregeln sofort, „zurücknehmen“ macht genau diese wieder aktiv. Nie löschen.
  async gw_stop(c,b){ if(!can("gw")) throw new Error("Dafür fehlt das Recht „Games Workshop“."); const pid=parseInt(b.pid,10); if(!(pid>0)) throw new Error("Artikel fehlt"); const on=b.on!==false, want=(b.ops||[]).map(x=>parseInt(x,10)).filter(x=>x>0);
    const ops=ewList(await ewCall(c,"GET","/search_read/stock.warehouse.orderpoint",{domain:["&",["active","in",[true,false]],["product_id","=",pid]],fields:["id","active"],limit:20})), ids=(on?ops.filter(o=>o.active!==false):ops.filter(o=>o.active===false&&want.includes(o.id))).map(o=>o.id);
    if(ids.length) await ewCall(c,"POST","/call/stock.warehouse.orderpoint/write",null,{ids,args:[{active:!on}],kwargs:{}});
    const t=ewList(await ewCall(c,"GET","/search_read/product.product",{domain:["&",["active","in",[true,false]],["id","=",pid]],fields:["id","product_tmpl_id"],limit:1}))[0], tid=t&&(Array.isArray(t.product_tmpl_id)?t.product_tmpl_id[0]:t.product_tmpl_id);
    try{ await ewArtNote(c,tid,on?"Nicht mehr nachbestellen gesetzt":"Nicht mehr nachbestellen zurückgenommen",ids.length?`${ids.length} Nachbestellregel ${on?"archiviert":"wieder aktiv"}`:""); }catch(e){} return {ops:ids}; },
  // GW-Woche: was fehlt neu angelegten Artikeln noch für den Webshop? Nur lesen; b.pub = Artikel-IDs, die freigegeben werden (nur wenn wirklich alles da ist)
  async gw_web(c,b){ if(!can("art")) throw new Error("Dafür fehlt das Recht „Artikel anlegen“."); const ids=(b.ids||[]).map(x=>parseInt(x,10)).filter(x=>x>0).slice(0,200), M=b.map||{}, fn=k=>/^[a-z_][a-z0-9_]{1,60}$/.test(String(k||""))?k:""; if(!ids.length) return {rows:[]};
    if(!fn(M.publ)||!fn(M.desc)||!fn(M.pub)||!fn(M.resp)) throw new Error("Die Webshop-Felder von etron sind auf diesem PC noch nicht erkannt.");
    const pp=ewList(await ewCall(c,"GET","/search_read/product.product",{domain:["&",["active","in",[true,false]],["id","in",ids]],fields:["id","name","active","product_tmpl_id","list_price","image_128"],limit:300})), t0=v=>Array.isArray(v)?v[0]:v;
    const tt=ewList(await ewCall(c,"GET","/search_read/product.template",{domain:["&",["active","in",[true,false]],["id","in",pp.map(p=>t0(p.product_tmpl_id))]],fields:["id",M.publ,M.desc,M.pub,M.resp],limit:300})), rows=[], want=new Set((b.pub||[]).map(Number));
    for(const p of pp){ const t=tt.find(x=>x.id===t0(p.product_tmpl_id)); if(!t) continue; const txt=String(t[M.desc]||"").replace(/<[^>]*>|&nbsp;/g," ").trim(), v=t[M.pub], r={id:p.id,name:ewStr(p.name,160),pub:t[M.publ]===true,gone:p.active===false,miss:[!p.image_128&&"Bild",!txt&&"Text",!(Array.isArray(v)?v.length:v)&&"Kategorie",!(p.list_price>0)&&"Preis",!t[M.resp]&&"Herstellerangaben (GPSR)"].filter(Boolean)};
      if(want.has(p.id)&&!r.pub&&!r.miss.length&&!r.gone){ await ewCall(c,"POST","/call/product.template/write",null,{ids:[t.id],args:[{[M.publ]:true}],kwargs:{}}); r.pub=true; r.now=true; try{ await ewArtNote(c,t.id,"Im Webshop freigegeben",""); }catch(e){} } rows.push(r); }
    return {rows}; },
  async gw_order(c,b){ const sup=parseInt(b.supplier,10); if(!(sup>0)) throw new Error("Lieferant Games Workshop fehlt"); const t0=v=>Array.isArray(v)?v[0]:v, nm=v=>Array.isArray(v)?String(v[1]||""):"";
    const po=ewList(await ewCall(c,"GET","/search_read/purchase.order",{domain:["&",["partner_id","=",sup],["state","in",["draft","sent","to approve"]]],fields:["id","name","date_order","state"],limit:200}));
    const pl=po.length?ewList(await ewCall(c,"GET","/search_read/purchase.order.line",{domain:[["order_id","in",po.map(x=>x.id)]],fields:["id","order_id","product_id","product_qty"],limit:5000})):[];
    const F=["product_id","product_uom_qty","quantity_done","origin","reference","create_date","date"], ST=["state","not in",["done","cancel","draft"]]; let mv=[], mvErr="";
    for(const d of [["&","&",["picking_code","=","incoming"],ST,["picking_id.partner_id","=",sup]],["&","&",["picking_type_id.code","=","incoming"],ST,["picking_id.partner_id","=",sup]]]){ try{ mv=ewList(await ewCall(c,"GET","/search_read/stock.move",{domain:d,fields:F,limit:5000})); mvErr=""; break; }catch(e){ mvErr=String(e.message||e).slice(0,200); } }
    // Offene Kundenaufträge mit GW-Artikeln (Tommy, 30.11.): nur Menge, Auftragsnummer, Status; keine Kundennamen
    const SF=["order_id","product_id","product_uom_qty","qty_delivered","state"], SS=["state","in",["draft","sent","sale","done"]]; let so=[], soErr="";
    try{ so=ewList(await ewCall(c,"GET","/search_read/sale.order.line",{domain:["&",SS,["product_id.seller_ids.partner_id","=",sup]],fields:SF,limit:5000})); }
    catch(e){ soErr=String(e.message||e).slice(0,200); const P=(b.pids||[]).map(x=>parseInt(x,10)).filter(x=>x>0); if(P.length){ try{ so=[]; for(let i=0;i<P.length;i+=300) so.push(...ewList(await ewCall(c,"GET","/search_read/sale.order.line",{domain:["&",SS,["product_id","in",P.slice(i,i+300)]],fields:SF,limit:5000}))); soErr=""; }catch(e2){ soErr=String(e2.message||e2).slice(0,200); } } }
    const cust=so.map(l=>({pid:t0(l.product_id),pname:nm(l.product_id),qty:Math.max(0,(+l.product_uom_qty||0)-(+l.qty_delivered||0)),so:nm(l.order_id),quot:/draft|sent/.test(l.state)})).filter(x=>x.qty>0&&x.pid);
    const sp=[...new Set(cust.map(x=>x.pid))]; let stock={}; for(let i=0;i<sp.length;i+=300){ try{ for(const x of ewList(await ewCall(c,"GET","/search_read/product.product",{domain:[["id","in",sp.slice(i,i+300)]],fields:["id","qty_available"],limit:300}))) stock[x.id]=+x.qty_available||0; }catch(e){} }
    return {cust,stock,soErr,po:po.map(x=>({id:x.id,name:x.name,date:String(x.date_order||"").slice(0,10),state:x.state})), rfq:pl.filter(l=>t0(l.product_id)).map(l=>({pid:t0(l.product_id),pname:nm(l.product_id),qty:+l.product_qty||0,po:nm(l.order_id),poId:t0(l.order_id),lid:l.id})),
      back:mv.map(m=>({pid:t0(m.product_id),pname:nm(m.product_id),qty:Math.max(0,(+m.product_uom_qty||0)-(+m.quantity_done||0)),ref:String(m.reference||""),origin:String(m.origin||""),date:String(m.create_date||m.date||"").slice(0,10)})).filter(x=>x.qty>0&&x.pid),mvErr}; },
  // vb-v358 (Tommy, 16.12.): Order-Spalte der GW-Liste in die offene GW-Angebotsanfrage eintragen (nur nach Vorschau + Klick).
  // add: [{pid,qty}] Stück dazu (gleicher Artikel in der Ziel-Anfrage → Zeile erhöhen); set: [{lid,qty}] Zeile kürzen; del: [lid] Zeile löschen.
  // Nur Anfragen im Entwurf/gesendet werden angefasst, nie bestätigt. Neue Anfrage ohne Einkäufer (user_id leer), damit der etron-Planer (14:00) dieselbe weiter füllt.
  async gw_po_apply(c,b){ const sup=parseInt(b.supplier,10); if(!(sup>0)) throw new Error("Lieferant Games Workshop fehlt"); const t0=v=>Array.isArray(v)?v[0]:v, OPEN=["draft","sent"];
    const add=(b.add||[]).map(x=>({pid:parseInt(x.pid,10),qty:Math.round(+x.qty||0)})).filter(x=>x.pid>0&&x.qty>0), set=(b.set||[]).map(x=>({lid:parseInt(x.lid,10),qty:Math.round(+x.qty||0)})).filter(x=>x.lid>0&&x.qty>0), del=(b.del||[]).map(x=>parseInt(x,10)).filter(x=>x>0);
    const chkLines=async ids=>{ if(!ids.length) return; const L=ewList(await ewCall(c,"GET","/search_read/purchase.order.line",{domain:[["id","in",ids]],fields:["id","order_id"],limit:ids.length+5})); const po=[...new Set(L.map(l=>t0(l.order_id)))];
      const P=po.length?ewList(await ewCall(c,"GET","/search_read/purchase.order",{domain:[["id","in",po]],fields:["id","partner_id","state"],limit:po.length+5})):[];
      for(const id of ids){ const l=L.find(x=>x.id===id), o=l&&P.find(x=>x.id===t0(l.order_id)); if(!o||t0(o.partner_id)!==sup||!OPEN.includes(o.state)) throw new Error("Eine Zeile gehört nicht (mehr) zu einer offenen GW-Angebotsanfrage. Bitte „Bestellung aus etron holen“ und nochmal."); } };
    await chkLines([...set.map(x=>x.lid),...del]);
    let poId=parseInt(b.po,10)||0, poName="", created=false; const out={po:null,poName:"",created:false,added:0,raised:0,set:0,del:0,err:[],okP:[],okL:[]};
    if(add.length){ const pids=[...new Set(add.map(x=>x.pid))];
      // erst alles lesen, dann anlegen (sonst bleibt bei einem Lesefehler eine leere Anfrage übrig)
      const pp=ewList(await ewCall(c,"GET","/search_read/product.product",{domain:[["id","in",pids]],fields:["id","product_tmpl_id","uom_id","uom_po_id","display_name"],limit:pids.length+5}));
      const si=ewList(await ewCall(c,"GET","/search_read/product.supplierinfo",{domain:["&",["partner_id","=",sup],["product_tmpl_id","in",[...new Set(pp.map(x=>t0(x.product_tmpl_id)))]]],fields:["id","product_tmpl_id","product_id","price","sequence"],limit:pids.length*3+5}));
      if(poId){ const o=ewList(await ewCall(c,"GET","/search_read/purchase.order",{domain:[["id","=",poId]],fields:["id","name","partner_id","state"],limit:1}))[0]; if(!o||t0(o.partner_id)!==sup||!OPEN.includes(o.state)) throw new Error("Die gewählte Angebotsanfrage ist nicht mehr offen. Bitte „Bestellung aus etron holen“ und nochmal."); poName=o.name; }
      const have=poId?ewList(await ewCall(c,"GET","/search_read/purchase.order.line",{domain:["&",["order_id","=",poId],["product_id","in",pids]],fields:["id","product_id","product_qty"],limit:pids.length*3+5})):[];
      if(!poId){ poId=etronIdOf(await ewCall(c,"POST","/create/purchase.order",null,{values:{partner_id:sup,user_id:false}})); if(!poId) throw new Error("etron hat keine Nummer für die neue Angebotsanfrage zurückgegeben"); created=true;
        try{ poName=String(ewList(await ewCall(c,"GET","/search_read/purchase.order",{domain:[["id","=",poId]],fields:["id","name"],limit:1}))[0]?.name||poId); }catch(e){ poName=String(poId); } }
      const d=new Date(), z=n=>String(n).padStart(2,"0"), dp=`${d.getUTCFullYear()}-${z(d.getUTCMonth()+1)}-${z(d.getUTCDate())} ${z(d.getUTCHours())}:${z(d.getUTCMinutes())}:${z(d.getUTCSeconds())}`;
      for(const x of add){ try{ const h=have.find(l=>t0(l.product_id)===x.pid);
          if(h){ await ewCall(c,"POST","/call/purchase.order.line/write",null,{ids:[h.id],args:[{product_qty:(+h.product_qty||0)+x.qty}],kwargs:{}}); out.raised++; out.okP.push(x.pid); continue; }
          const p=pp.find(y=>y.id===x.pid); if(!p) throw new Error("Artikel in etron nicht gefunden");
          // Menge ist in Stück: Artikel mit eigener Einkaufseinheit (z. B. Packung) nicht anfassen
          if(t0(p.uom_po_id)&&t0(p.uom_id)&&t0(p.uom_po_id)!==t0(p.uom_id)) throw new Error("Einkaufseinheit ist nicht Stück, bitte von Hand eintragen");
          const v={order_id:poId,product_id:x.pid,product_qty:x.qty,name:String(p.display_name||x.pid),date_planned:dp}; if(t0(p.uom_po_id)) v.product_uom=t0(p.uom_po_id);
          const s=si.filter(y=>t0(y.product_tmpl_id)===t0(p.product_tmpl_id)&&(!t0(y.product_id)||t0(y.product_id)===x.pid)).sort((a,b)=>(a.sequence||0)-(b.sequence||0))[0]; if(s&&+s.price>0) v.price_unit=+s.price;
          await ewCall(c,"POST","/create/purchase.order.line",null,{values:v}); out.added++; out.okP.push(x.pid); }
        catch(e){ out.err.push(`${String(pp.find(y=>y.id===x.pid)?.display_name||"Artikel "+x.pid).slice(0,60)}: ${String(e.message||e).slice(0,160)}`); } }
      // nichts angelegt → frisch angelegte leere Anfrage wieder entfernen
      if(created&&!out.added&&!out.raised){ try{ await ewCall(c,"POST","/call/purchase.order/unlink",null,{ids:[poId],args:[],kwargs:{}}); poId=0; poName=""; created=false; }catch(e){ out.err.push(`leere Anfrage ${poName} bitte in etron löschen`); } } }
    Object.assign(out,{po:poId||null,poName,created});
    for(const x of set){ try{ await ewCall(c,"POST","/call/purchase.order.line/write",null,{ids:[x.lid],args:[{product_qty:x.qty}],kwargs:{}}); out.set++; out.okL.push(x.lid); }catch(e){ out.err.push(`Zeile ${x.lid}: ${String(e.message||e).slice(0,160)}`); } }
    if(del.length){ try{ await ewCall(c,"POST","/call/purchase.order.line/unlink",null,{ids:del,args:[],kwargs:{}}); out.del=del.length; out.okL.push(...del); }catch(e){ out.err.push(`Löschen: ${String(e.message||e).slice(0,160)}`); } }
    return out; },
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
  async art_prices(c,b){ const its=(b.items||[]).slice(0,60).map(x=>({id:parseInt(x.id,10),vk:typeof x.vk==="number"&&x.vk>=0?x.vk:null,ek:typeof x.ek==="number"&&x.ek>=0?x.ek:null,ekList:typeof x.ekList==="number"&&x.ekList>=0?x.ekList:null,disc:typeof x.disc==="number"&&x.disc>=0&&x.disc<100?x.disc:null,code:ewStr(x.code,60),setCode:!!x.setCode,ean:/^\d{8,14}$/.test(String(x.ean||""))?String(x.ean):"",setEan:!!x.setEan,name:ewStr(x.name,200),herst:ewStr(x.herst,60),deName:ewStr(x.deName,200),minq:parseInt(x.minq,10)>=0?Math.min(9999,parseInt(x.minq,10)):null,pack:parseInt(x.pack,10)>0?Math.min(999,parseInt(x.pack,10)):null})).filter(x=>x.id>0); if(!its.length) return {rows:[]};
    const A=["active","in",[true,false]], t0=v=>Array.isArray(v)?v[0]:v, sup=parseInt(b.supplier,10)||null;
    if(!can("preis")&&!(b.dry&&b.show)) for(const x of its){ x.vk=null; x.ek=null; x.ekList=null; x.disc=null; } /* vb-v326: Preise nur mit Recht „Preise ändern“ */
    let route=null; if(its.some(x=>x.minq)){ try{ const R=ewList(await ewCall(c,"GET","/search_read/stock.route",{domain:["|",["name","ilike","einkauf"],["name","ilike","buy"]],fields:["id","name"],limit:5})); route=(R.find(r=>/^einkauf|^buy$/i.test(r.name))||R[0]||{}).id||null; }catch(e){} }
    const pp=ewList(await ewCall(c,"GET","/search_read/product.product",{domain:["&",A,["id","in",its.map(x=>x.id)]],fields:["id","product_tmpl_id","name","barcode","list_price","standard_price","qty_available","active"],limit:200}));
    // Neue EAN (Tommy, 08.12.: neue Verpackung): alte EAN in die interne Notiz, damit sie nachvollziehbar bleibt
    let X=null, XB={}; if(its.some(x=>x.ean)){ try{ X=await ewXbc(c); if(X) XB=await ewXbcGet(c,X,pp.map(p=>p.id)); }catch(e){ X=null; } }
    let NT={}; if(!b.dry&&its.some(x=>x.setEan)){ try{ for(const t of ewList(await ewCall(c,"GET","/search_read/product.template",{domain:[["id","in",pp.map(p=>t0(p.product_tmpl_id))]],fields:["id","description"],limit:200}))) NT[t.id]=String(t.description||""); }catch(e){} }
    // Herstellercode (z. B. GW „98-05 DE“, Tommy 29.11.) nur wenn das Feld bekannt ist
    const hf=/^[a-z_][a-z0-9_]{1,60}$/.test(String(b.hf||""))?b.hf:""; let HT={}; if(hf&&its.some(x=>x.herst)){ try{ for(const t of ewList(await ewCall(c,"GET","/search_read/product.template",{domain:[["id","in",pp.map(p=>t0(p.product_tmpl_id))]],fields:["id",hf],limit:200}))) HT[t.id]=t[hf]||""; }catch(e){} }
    const df=/^[a-z_][a-z0-9_]{1,60}$/.test(String(b.deField||""))?b.deField:""; let DT={}; if(df&&its.some(x=>x.deName)){ try{ for(const t of ewList(await ewCall(c,"GET","/search_read/product.template",{domain:[["id","in",pp.map(p=>t0(p.product_tmpl_id))]],fields:["id",df],limit:200}))) DT[t.id]=t[df]||""; }catch(e){} }
    let si=[]; if(sup){ try{ si=ewList(await ewCall(c,"GET","/search_read/product.supplierinfo",{domain:["&",["partner_id","=",sup],["product_tmpl_id","in",pp.map(p=>t0(p.product_tmpl_id))]],fields:["id","product_tmpl_id","price","product_code",...(b.discF?["discount"]:[]),...(its.some(x=>x.pack)?["min_qty"]:[])],limit:400})); }catch(e){} }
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
      const z0=ewEan12(x.ean).zero; if(x.ean) x.ean=ewEan12(x.ean).bc; /* vb-v376: nie mit führender 0 schreiben, 0-Form als Zusatz-Barcode */ const xb=XB[p.id]||[], eanCh=!!(x.ean&&!ewGtinEq(p.barcode,x.ean)&&!xb.some(e=>ewGtinEq(e,x.ean))); let wp=null; if(eanCh){ ch.push("EAN"); if(x.setEan){ w.barcode=x.ean; if(p.barcode&&X&&!b.dry){ try{ wp=await ewXbcAdd(c,X,p.id,xb,String(p.barcode)); }catch(e){} } if(p.barcode){ const d=new Date(), dd=`${String(d.getDate()).padStart(2,"0")}.${String(d.getMonth()+1).padStart(2,"0")}.${d.getFullYear()}`, old=String(NT[tid]||"").trim(); w.description=(old&&old!=="<p><br></p>"?old:"")+`<p>Alte EAN ${p.barcode} (bis ${dd}, neue EAN ${x.ean})</p>`; } } }
      const line=si.find(l=>t0(l.product_tmpl_id)===tid), lw={}; const codeCh=!!(line&&x.code&&line.product_code&&String(line.product_code).trim().toUpperCase()!==x.code.trim().toUpperCase()); if(codeCh){ ch.push("Lief.-Nr."); if(x.setCode) lw.product_code=x.code; } if(line&&x.ekList!=null){ if(Math.abs((line.price||0)-x.ekList)>=0.005) lw.price=x.ekList; if(b.discF&&x.disc!=null&&Math.abs((line.discount||0)-x.disc)>=0.005) lw.discount=x.disc; } else if(line&&x.ek!=null&&Math.abs((line.price||0)-x.ek)>=0.005) lw.price=x.ek; if(line&&x.code&&!line.product_code) lw.product_code=x.code; if(lw.price!=null||lw.discount!=null) ch.push("EK"); /* GW-Woche: Packungsgröße = Mindestmenge der Einkaufszeile */ if(line&&x.pack&&Math.max(1,+line.min_qty||1)!==x.pack){ lw.min_qty=x.pack; ch.push("Packung"); }
      const lineEk=line?Math.round((line.price||0)*(100-(+line.discount||0)))/100:null, newLineEk=x.ekList!=null?Math.round(x.ekList*(100-(x.disc!=null?x.disc:(+line?.discount||0))))/100:x.ek;
      if(!b.dry){ try{ if(Object.keys(w).length) await ewCall(c,"POST","/call/product.template/write",null,{ids:[tid],args:[w],kwargs:{}}); if(Object.keys(lw).length) await ewCall(c,"POST","/call/product.supplierinfo/write",null,{ids:[line.id],args:[lw],kwargs:{}}); if(wp) await ewCall(c,"POST","/call/product.product/write",null,{ids:[p.id],args:[wp],kwargs:{}}); if(w.barcode!=null&&z0) await ewXbcZero(c,p.id,z0); }
        catch(e){ out.push({id:x.id,err:String(e.message||e).slice(0,200)}); continue; }
        const nt=ch.filter(k=>!(k==="VK"||(k==="EAN"&&w.barcode==null)||(k==="Lief.-Nr."&&lw.product_code==null)||(k==="Min"&&/^Fehler/.test(opCh))));
        if(w.list_price!=null) nt.unshift(`VK ${ewEur(p.list_price)} → ${ewEur(w.list_price)}`);
        if(nt.length&&!b.noNote) await ewArtNote(c,tid,"Geändert",nt.join(", ")); }
      out.push({id:x.id,name:ewStr(p.name,120),active:p.active!==false,oldVk:p.list_price,newVk:x.vk,oldEk:lineEk,newEk:newLineEk,cost:p.standard_price,stock:+p.qty_available||0,oldEan:String(p.barcode||""),newEan:x.ean,xbc:xb,oldCode:line?String(line.product_code||""):"",newCode:x.code,noLine:!line&&(x.ek!=null||x.ekList!=null),newName:x.name||"",oldDe:df&&(tid in DT)?String(DT[tid]||""):"",newDe:x.deName||"",oldHerst:hf&&(tid in HT)?String(HT[tid]||""):"",newHerst:x.herst||"",...(x.pack?{oldPack:line?Math.max(1,+line.min_qty||1):null,newPack:x.pack}:{}),opCh,ch,line:!!line,lineCh:Object.keys(lw)}); }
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
// vb-v363 (Tommy, 17.12.): Nachbestellregel für einen Artikel setzen (wie im GW-Preisabgleich: Route „Einkaufen“, Lieferant = dessen Einkaufszeile; archivierte Regel wird wieder aktiv, nie gelöscht)
async function ewOpSet(c,pid,tid,sup,min,max){ const t0=v=>Array.isArray(v)?v[0]:v, q=x=>{ if(x==null||String(x).trim()==="") return null; const n=Math.round(Number(String(x).replace(",","."))); return Number.isFinite(n)?Math.max(0,Math.min(9999,n)):null; };
  min=q(min); max=q(max); if(min==null) throw new Error("Min fehlt"); if(max==null||max<min) max=min;
  const ops=ewList(await ewCall(c,"GET","/search_read/stock.warehouse.orderpoint",{domain:["&",["active","in",[true,false]],["product_id","=",pid]],fields:["id","product_min_qty","product_max_qty","active","route_id","supplier_id"],limit:5}));
  const op=ops.find(o=>o.active!==false)||ops[0]||null;
  let route=null; try{ const R=ewList(await ewCall(c,"GET","/search_read/stock.route",{domain:["|",["name","ilike","einkauf"],["name","ilike","buy"]],fields:["id","name"],limit:5})); route=(R.find(r=>/^einkauf|^buy$/i.test(r.name))||{}).id||null; }catch(e){} /* lieber keine Route als eine geratene */
  let sl=null; if(sup&&tid){ try{ sl=ewList(await ewCall(c,"GET","/search_read/product.supplierinfo",{domain:["&",["partner_id","=",sup],["product_tmpl_id","=",tid]],fields:["id"],limit:1}))[0]||null; }catch(e){} }
  const want={product_min_qty:min,product_max_qty:max,...(op&&op.active===false?{active:true}:{}),...(route&&(!op||!t0(op.route_id))?{route_id:route}:{}),...(sl&&(!op||!t0(op.supplier_id))?{supplier_id:sl.id}:{})}; /* vorhandene Regel: Route/Lieferant nur ergänzen, wenn leer (Lieferant ersetzen bleibt eigener Haken) */
  if(op){ const same=op.active!==false&&Math.abs((+op.product_min_qty||0)-min)<0.5&&Math.abs((+op.product_max_qty||0)-max)<0.5;
    if(same&&!want.route_id&&!want.supplier_id) return {ch:false,txt:`Nachbestellregel unverändert (Min ${min} / Max ${max})`};
    await ewCall(c,"POST","/call/stock.warehouse.orderpoint/write",null,{ids:[op.id],args:[want],kwargs:{}});
    const ex=[want.route_id&&"Route Einkaufen",want.supplier_id&&"Lieferant"].filter(Boolean).join(", ");
    return {ch:true,txt:op.active===false?`Nachbestellregel wieder aktiv (Min ${min} / Max ${max}${ex?", "+ex:""})`:`Nachbestellregel Min ${+op.product_min_qty||0} / Max ${+op.product_max_qty||0} → Min ${min} / Max ${max}${ex?" (+ "+ex+")":""}`}; }
  await ewCall(c,"POST","/create/stock.warehouse.orderpoint",null,{values:{product_id:pid,...want}});
  return {ch:true,txt:`Nachbestellregel angelegt (Min ${min} / Max ${max}${sl?"":", ohne Lieferant"})`}; }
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
  S.products = live(o.products); S.customers = live(o.customers); S.orders = live(o.orders); S.templates = live(o.templates); S.staff = live(o.staff); S.config = live(o.config); S.games = live(o.games); drawStaffList(); leuteMerken();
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
  ${etronOn()||S.config?.webshop?webshopPanel(WEB_CTX)+ausPanel(WEB_CTX)+tcgPanel(WEB_CTX):""}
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
  $("#syncnow").onclick = () => S.doc.sync(); bindTemplates(); bindStaff(); bindGames(); bindEtron(); bindEtronApi(); bindWebshop(WEB_CTX); bindAus(WEB_CTX); bindTcg(WEB_CTX); bindHeoApi(); bindPa(); bindFix(); bindBeta(); document.querySelectorAll('input[name="wamode"]').forEach(r=>r.onchange=()=>{ setWaMode(r.value); toast(r.value==="web"?"WhatsApp Web wird verwendet":"WhatsApp-App am PC wird verwendet"); });
  if (isDisk) { bindMigrate();
    $("#openlog").onclick = () => desk("/api/openlog", { method: "POST" }).then(r => r.json()).then(j => toast("Log: " + j.path, 6000));
    $("#openlogdir").onclick = () => desk("/api/openlog?folder=1", { method: "POST" }).then(r => r.json()).then(j => toast("Ordner: " + j.path, 6000)); $("#quit").onclick = async () => { await S.doc.sync(); try { await desk("/api/quit", { method: "POST" }); } catch (e) {}
    app.innerHTML = `<div class="panel setup"><h1>Programm beendet</h1><p class="sub">Alle Änderungen sind gespeichert. Dieses Fenster kann geschlossen werden.</p></div>`; setTimeout(() => window.close(), 800); }; }
  if ($("#logout")) $("#logout").onclick = () => { $("#logout").outerHTML = `<button id="lo2" class="danger">Wirklich trennen?</button>`; $("#lo2").onclick = () => { LS.del("vb.cred"); LS.del("vb.cache"); LS.del("vb.leute"); LS.del("ep.cache"); location.hash = ""; location.reload(); }; };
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
  if(can("art")&&!a){ a=document.createElement("a"); a.href="#etartikel"; a.dataset.v="etartikel"; a.textContent="Artikel anlegen"; em.insertBefore(a, em.querySelector('[data-grp="auswertungen"]')); }
  if(!can("art")&&a){ a.remove(); a=null; if(h0().startsWith("etartikel")) render(); }
  let g=nav.querySelector('a[data-v="gw"]'); if(can("gw")&&!g){ g=document.createElement("a"); g.href="#gw"; g.dataset.v="gw"; g.textContent="Games Workshop"; em.insertBefore(g, em.querySelector('a[data-v="suchbegriffe"]')); }
  if(!can("gw")&&g){ g.remove(); if(h0()==="gw") render(); }
  /* Monatsabschluss nur für Tommy mit PIN (18.12.) */ const mo=nav.querySelector('a[data-v="monat"]'); if(mo) mo.hidden=!isAdmin(); const ea=nav.querySelector('a[data-v="etalt"]'); if(ea) ea.hidden=!isAdmin(); const sa=nav.querySelector('a[data-v="cmstock"]'); if(sa){ sa.hidden=!isAdmin(); sa.textContent="Stock-Analyse"+(S.stockWarn?" ⚠":""); sa.title=S.stockWarn||""; const gb=sa.closest(".navgrp").querySelector(".navgbtn"); gb.textContent="Cardmarket"+(S.stockWarn&&!sa.hidden?" ⚠":""); gb.title=sa.hidden?"":S.stockWarn||""; } }catch(e){} }
document.addEventListener("click", e => { const b=e.target.closest?.("[data-hash]"); if(b){ e.preventDefault(); location.hash=b.dataset.hash; } });
function betaPanel(){ return ""; /* vb-v326: Beta-Schalter entfällt, Freigabe über die Rechte je Mitarbeiter */
  return `<div class="panel"><h2>Beta-Funktionen <span class="pill s-Warteliste">nur TU</span></h2>
    <label class="row" style="gap:8px"><input type="checkbox" id="beta-on" ${store("vb.beta")==="1"?"checked":""}> etron-Artikel aus der App anlegen (einzeln, per heo-Link, aus einer Liste oder einer eingefügten heo-Bestellung)</label>
    <p class="muted">Diesen Bereich sieht nur TU. Eingeschaltet wird nur auf diesem PC, und nur solange TU angemeldet ist. ${betaOn()?`<a href="#etartikel">Zur Artikelanlage</a>`:""}</p></div>`; }
function bindBeta(){ const b=$("#beta-on"); if(b) b.onchange=()=>{ store("vb.beta", b.checked?"1":"0"); betaNav(); render(); toast(b.checked?"Beta eingeschaltet: oben gibt es jetzt „Artikel anlegen“.":"Beta ausgeschaltet"); }; }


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
  // vb-v403: Was die Quellenliste in index.html nicht erlaubt, steht im Protokoll (je Adresse einmal; "eval" ist nur eine Probe der PDF-Bibliothek)
  const cspSeen = new Set(); document.addEventListener("securitypolicyviolation", e => { const u = String(e.blockedURI || "").split("?")[0].slice(0, 200), k = e.effectiveDirective + " " + u; if (u === "eval" || cspSeen.has(k) || cspSeen.size > 30) return; cspSeen.add(k); dlog("WARN", `Nicht erlaubte Quelle blockiert: ${k}`); });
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
  { const el=document.createElement("div"); el.className="wrap grau noprint"; el.id="bestellbar"; el.hidden=true; app.before(el); const chk=bestellBar(el,AK_CTX); setTimeout(chk,4000); addEventListener("focus",()=>setTimeout(chk,1500)); } // Lieferantenbestellung in etron bestätigt? (Tommy 29.12.)
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { S.doc.sync(); S.log?.doc.sync(); } });
}
window.addEventListener("hashchange", () => { S.oq = ""; S.osort = ""; route(); }); // Standard: chronologisch
// Höhe der Kopfleiste für fixierte Tabellenköpfe
const setHdr=()=>document.documentElement.style.setProperty("--hdr", (document.querySelector(".bar")?.offsetHeight||100)+"px");
window.addEventListener("resize", setHdr); setHdr();
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
boot();

// vb-v356: für js/artikel.js (Artikelanlage)
export { S, $, app, esc, priceOf, fmtPrice, toast, store, staffRec, staffName, NO_GAME, gameOptions, gameOf, relKey, write, render, isoFix, dlog, etronCall, etronOn, extSend, extQueuePoll, EXTQ, extCheck, ewTaxBad, ewTaxGood, heoCfg, heoProf, heoGet, heoMap, heoProduct, paExport, paPair, paDownload, paStatusHtml, n2, can, betaOk, isAdmin, loadXlsx, parseCsv, VK_CTX };