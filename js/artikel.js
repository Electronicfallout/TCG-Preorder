// Artikelanlage (etron): Lieferanten-Leser, Prüffeld, Listen, Games Workshop, Preisabgleich.
// vb-v356: unverändert aus js/app.js herausgelöst (Etappe 0 des Umbaus).
// Achtung (Kreis-Import mit app.js): oberste Ebene hier darf keine app.js-Werte (S, app, EXTQ …) lesen, nur in Funktionen.
import { S, $, app, esc, priceOf, fmtPrice, toast, store, staffRec, staffName, NO_GAME, gameOptions, gameOf, relKey, write, render, isoFix, dlog, etronCall, etronOn, extSend, extQueuePoll, EXTQ, extCheck, ewTaxBad, ewTaxGood, heoCfg, heoProf, heoGet, heoMap, heoProduct, paExport, paPair, paDownload, paStatusHtml, n2, can, betaOk, isAdmin, loadXlsx, parseCsv } from './app.js';
import { APP_VERSION } from './version.js';
import { norm } from './namen.js';
import { gwStopNeed } from './gwkern.js';
import { gwWkHtml, gwWkBind, gwWkStart, gwOneReset } from './gwwoche.js';

export const ART = { pid:undefined, f:{}, lists:null, loading:false, supX:[], dup:null, force:false, busy:false, res:"", scrSt:"", L:null };
const artDef = () => { let o={}; try{ o=JSON.parse(store("vb.artdef")||"{}")||{}; }catch(e){} const r={}; for(const k of ART_KEEP) if(o[k]!=null) r[k]=o[k]; return r; };
const artDefSave = o => { const r={...artDef()}; for(const k of ART_KEEP) if(o&&o[k]!==undefined) r[k]=o[k]; store("vb.artdef", JSON.stringify(r)); };
/* vb-v374 (Tommy 22.12.: „wenn die Kategorie nicht 100% ist nichts ausfüllen“, Lieferant/Kategorie blieben von der letzten Anlage stehen):
   gemerkt und übernommen werden nur noch Produktart, Steuer und die beiden Webshop-Haken; Lieferant, Kategorien, Kasse, GPSR und „Hauptbild ersetzen“ starten leer */
const ART_KEEP = ["tax","type","publish","oos"];
// vb-v363 (Tommy, 17.12.): Nachbestellregel beim Anlegen, nur Tommy. Vorgabe Min 1 / Max 1, je Lieferant gemerkt (Haken an/aus und Zahlen)
const opQ = (x,d) => { const n=Math.round(Number(String(x??"").replace(",","."))); return String(x??"").trim()!==""&&Number.isFinite(n)?Math.max(0,Math.min(9999,n)):d; };
const opNorm = o => { const min=opQ(o?.min,1), max=opQ(o?.max,min); return {on:!!o?.on,min,max:Math.max(min,max)}; };
const opDefAll = () => { try{ return JSON.parse(store("vb.opdef")||"{}")||{}; }catch(e){ return {}; } };
const opDef = sup => opNorm(opDefAll()[String(sup||"")]||{});
const opRemember = (sup,o,withOn) => { if(!sup) return; const A=opDefAll(), k=String(sup), n=opNorm(o); A[k]={on:withOn?n.on:!!A[k]?.on,min:n.min,max:n.max}; store("vb.opdef",JSON.stringify(A)); };
const artMapStored = () => { try{ return JSON.parse(store("vb.artmap")||"{}")||{}; }catch(e){ return {}; } };
// Erkannte Felder; fehlt etwas, gilt was etron von sich aus hat (z. B. Herstellercode = manufacturer_pref)
export const artMap = () => { const M=artMapStored(), A=ART.lists?.auto||{}; return {...M, herst:M.herst||A.herst||"", pub:M.pub||A.pub||"", desc:M.desc||A.desc||"", resp:M.resp||A.resp||"", publ:M.publ||A.publ||"", oos:M.oos||A.oos||"", disc:!!(M.disc||A.disc)}; };
// Verkaufspreis: x,95 bis x,99 wird auf den nächsten Euro aufgerundet (Tommy, 28.11.: 19,99 → 20)
const vkRound = x => x==null?null:(Math.round(x*100)%100>=95?Math.ceil(x):x);
const HEO_BASE = location.hostname==="localhost" ? "http://127.0.0.1:8792" : "https://www.heo.com";   // localhost: nur zum Testen mit einer nachgebauten heo-Seite
export const HEO_URL = code => `${HEO_BASE}/de/de/product/${encodeURIComponent(code)}`;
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
const supOfUrl = u => isKm(u)?"Kosmos":isPg(u)?"Pegasus":isBurst(u)?"Burst":isAmigo(u)?"Amigo":isAsm(u)?"Asmodee":isBf(u)?"Blackfire":isCube(u)?"Cubegolem":isCubeDe(u)?"Cubegolem.de":"heo";
// Lieferant passend zur Seite wählen
function artPickFor(url){ if(isKm(url)){ mkPickSup("kosmos"); return true; } if(isPg(url)) return artPickSup(/pegasus/i); if(isBurst(url)) return artPickBs(); if(isAmigo(url)) return artPickSup(/amigo/i); if(isAsm(url)) return artPickSup(/asmodee/i); if(isBf(url)) return artPickSup(/blackfire/i); if(isCubeDe(url)) return artPickCgDe(); if(isCube(url)) return artPickSup(/cube\s*golem(?!.*deutschland)/i); if(!artPickSup(/\bheo\b/i)) artPickHeo(); return !!ART.f.supplier; }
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
export let CG_ERR="";
// Tommy, 08.12.: „DS - …“ bei beiden Cubegolems immer als „Dragon Shield - …“ anlegen (nur am Namensanfang)
const cgName = n => String(n||"").replace(/^\s*DS\s*-\s*/,"Dragon Shield - ").replace(/^\s*UP\s*-\s*/,"Ultra Pro - ");
const CG_COLS={name:["name"],ek:["ihr preis","your price"],list:["basis-preis","base price"],rel:["release date","erscheinungsdatum"],lang:["sprache","language"],maker:["hersteller","manufacturer"],ptype:["produkttyp","product type"],ed:["edition"],desc:["beschreibung","description"],url:["shop url"],pics:["bilder","pictures"]};
export function cgParse(rows){ const H=((rows&&rows[0])||[]).map(x=>String(x??"").trim().toLowerCase()); CG_ERR="";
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
export function cgVkRows(rows, vk){ vk=priceOf(vk); if(vk==null) return rows; const disp=rows.some(r=>r.dispN);
  return rows.map(r=>r.boosterOf?{...r,vk}:disp?r:artPackN(r.name)>1?(/\((\d+)\s*(decks?|tins?|bundles?|blister)\)/i.test(r.name)||artStarterDeck(r.name)?{...r,vk:vkRound(vk)}:r):{...r,vk}); }
export function cgLoad(rows, src, add){ artPickCgDe();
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
export function bsParse(rows){ const H=((rows&&rows[0])||[]).map(x=>String(x??"").replace(/^﻿/,"").trim().toLowerCase());
  if(H.indexOf("artikelnummer")<0||H.indexOf("ean/isbn")<0||H.indexOf("name")<0||(H.indexOf("aktueller preis")<0&&H.indexOf("ihr preis")<0)) return null;
  return {H,raw:rows.slice(1).filter(r=>r.length>2&&String(r[H.indexOf("artikelnummer")]||"").trim())}; }
const bsGet = (H,r) => n => { const i=H.indexOf(n); return i<0?"":String(r[i]??"").trim(); };
const bsDay = t => { t=String(t||"").trim(); let m=t.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/); if(m) return `${m[3]}-${m[2].padStart(2,"0")}-${m[1].padStart(2,"0")}`; m=t.match(/^(\d{4})-(\d{2})-(\d{2})/); return m&&m[1]!=="0000"?`${m[1]}-${m[2]}-${m[3]}`:""; };
const bsDe = t => { const d=bsDay(t); return d?d.split("-").reverse().join("."):String(t||"").trim(); };
// eine Zeile (CSV oder Seite) → Zeilen für die Artikel-Liste (Booster-Display: zusätzlich der Booster, wie bei Cubegolem.de)
// vb-v357 (Tommy 12.12.): Langtext aus unserer eigenen Leiste („EK … · Marge … / Zur Liste / In etron anlegen“) oder „(keine Beschreibung)“ verwerfen (auch bei alter Erweiterung)
const bsDescOk = t => /^\(?\s*keine beschreibung\s*\)?$/i.test(t)||/In etron anlegen[\s\S]*Zur Liste|Zur Liste[\s\S]*In etron anlegen|EK\s+[\d.,]+\s*€\s*·\s*Marge/.test(t)?"":t;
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
    maker:g("hersteller name1")||g("hersteller"),mfrAddr:artMfrParse(g("hersteller adresse")||[g("hersteller name1")||g("hersteller"),g("hersteller name2"),g("hersteller strasse")||g("hersteller straße"),(g("hersteller plz")+" "+g("hersteller ort")).trim(),g("hersteller land"),g("hersteller url")||g("hersteller internet")||g("hersteller webseite"),g("hersteller email")||g("hersteller e-mail")].filter(Boolean).join("\n")),desc:bsDescOk(g("beschreibung").replace(/\r\n?/g,"\n").trim()),img:imgs[0]||"",imgs,lang,url:g("shop url"),on:true,
    st:red?(t10?'<span class="muted">Buch, 10 % USt</span> ':'<span class="bad">Buch (7 % in DE), aber keine 10-%-Steuer in etron gefunden: bitte Steuer prüfen</span> '):""};
  if(ek==null) row.st+='<span class="bad">kein Preis in der Datei (bei Burst angemeldet?)</span> ';
  // Booster-Display: Set aus N Boostern; Booster-EAN kennt Burst nicht (leer)
  const dn=artIsTcgDisplay(name)&&artDispUnit(name)==="Booster"?artDispN({name}):0;
  if(dn>1){ row.dispN=dn; return [row,{...row,name:artBoosterName(name),supcode:"",mfrNo:"",ean:"",ek:ek!=null?r2(ek/dn):null,ekList:ekList!=null?r2(ekList/dn):null,vk:vk!=null?vkRound(r2(vk/dn)):null,desc:"",img:"",imgs:[],dispN:undefined,boosterOf:name,st:""}]; }
  return [row]; }
export const bsRowsAll = P => P?P.raw.flatMap(r=>bsConv(bsGet(P.H,r))):[];
export function bsLoad(rows, src, add){ artPickBs();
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
// ===== Artikelmaster (Tommy, 09.12.): Lieferanten-Preislisten dauerhaft in der Dropbox (artikelmaster/<id>.json), nicht im Repo =====
// Suchen/Filtern, „in etron vorhanden“, Anhaken → Artikel-Liste (Abgleich + Anlegen wie gewohnt). Neue Liste einspielen → Vergleich neu / EK / UVP / entfallen + Excel.
// Kosmos: Spalten Art.-Nr.;EAN;Artikelbezeichnung;Info;VE;BE;EK;UVP;KS;eBIS-Artikelnummer;Pr.Gr.;Art.Gr.;… EK = Netto-Listen-EK (ohne Rabatt), UVP = österr. Listenpreis brutto.
// Regeln (Tommy, 09.12.): Lieferant Franckh-Kosmos (20406), Rabatt Spiele 10,5 % lt. Vertreter, Bücher 0 % (40 % schon im EK), Mindestmenge 1, GPSR = Kosmos,
// VK = UVP auf 0,50 € aufgerundet (keine ,99-Preise), Bücher 10 % USt. Weitere Lieferanten (Burst, Asmodee, Cubegolem) später als eigenes Profil.
const MK_DIR = "artikelmaster", MK_MAX = 200;
const MK_PROF = { kosmos:{ id:"kosmos", name:"Kosmos", supId:20406, supName:"Franckh-Kosmos Verlags-GmbH & Co. KG", supRe:/kosmos/i, maker:"Kosmos", game:"Spielware",
  detect:H=>["art.-nr.","ean","artikelbezeichnung","ek","uvp","ebis-artikelnummer"].every(k=>H.includes(k)),
  cols:{n:"art.-nr.",e:"ean",t:"artikelbezeichnung",i:"info",ve:"ve",ek:"ek",uvp:"uvp",g:"pr.gr.",a:"art.gr."}, disc:{game:10.5,book:0,other:0} } };
const MK = {};
const mkPath = id => MK_DIR+"/"+id+".json";
const mkN = v => typeof v==="number"?r2(v):priceOf(v);
const mkVk = u => u?Math.ceil(u*2-1e-9)/2:null; /* 32,99 → 33; 16,40 → 16,50 */
const mkBook = r => /b(ü|ue|u)cher|buch/i.test(r.g||"")||/^97[89]/.test(r.e||"");
const mkDisc = id => { const d={...MK_PROF[id].disc}; try{ Object.assign(d,JSON.parse(store("vb.mkdisc."+id)||"{}")||{}); }catch(e){} return d; };
const mkHdr = rows => ((rows&&rows[0])||[]).map(x=>String(x??"").replace(/^\uFEFF/,"").trim().toLowerCase());
function mkParse(rows){ const H=mkHdr(rows), P=Object.values(MK_PROF).find(p=>p.detect(H)); if(!P) return null;
  const ix={}; for(const [k,c] of Object.entries(P.cols)) ix[k]=H.indexOf(c); const s=v=>String(v??"").trim(), g=(r,k)=>ix[k]<0?"":r[ix[k]];
  const out=[], seen=new Set();
  for(const r of rows.slice(1)){ const n=s(g(r,"n")).replace(/\.0+$/,""); if(!n||seen.has(n)) continue; seen.add(n); const e=s(typeof g(r,"e")==="number"?Math.round(g(r,"e")):g(r,"e")).replace(/\D/g,"");
    out.push({n,e:/^\d{8,14}$/.test(e)?e:"",t:s(g(r,"t")).replace(/\s+/g," "),i:s(g(r,"i")),ve:mkN(g(r,"ve")),ek:mkN(g(r,"ek")),uvp:mkN(g(r,"uvp")),g:s(g(r,"g")),a:s(g(r,"a"))}); }
  return out.length?{prof:P.id,rows:out}:null; }
// aus einer Excel-Mappe das passende Blatt suchen (Kosmos: „Datenbank“, daneben „Bestellung“)
function mkParseWb(wb){ for(const n of wb.SheetNames){ const p=mkParse(XLSX.utils.sheet_to_json(wb.Sheets[n],{header:1,defval:"",raw:true})); if(p) return p; } return null; }
async function mkLoad(id){ const M=MK[id]||(MK[id]={q:"",grp:"",art:"",info:false,et:"",since:false,sel:new Set()}); M.busy=true; M.err="";
  try{ if(!S.provider) throw new Error("kein Speicher verbunden"); const r=await S.provider.read(mkPath(id)); M.data=r?.data||null; M.rev=r?.rev||null; M.loaded=true; }
  catch(e){ M.err="Artikelmaster nicht lesbar: "+(e.message||e); } M.busy=false; return M; }
async function mkSave(id){ const M=MK[id]; try{ const r=await S.provider.write(mkPath(id),M.data,M.rev); M.rev=r?.rev||M.rev; }
  catch(e){ if(!e.conflict) throw e; const cur=await S.provider.read(mkPath(id)); const r=await S.provider.write(mkPath(id),M.data,cur?.rev||null); M.rev=r?.rev||null; } }
const mkEq = (a,b) => a==null&&b==null||a!=null&&b!=null&&Math.abs(a-b)<0.005;
function mkDiff(oldRows, newRows){ const O=new Map((oldRows||[]).map(r=>[r.n,r])), N=new Set(newRows.map(r=>r.n)), d={neu:[],ek:[],uvp:[],weg:[]};
  for(const r of newRows){ const o=O.get(r.n); if(!o){ d.neu.push(r.n); continue; } if(!mkEq(o.ek,r.ek)) d.ek.push([r.n,o.ek,r.ek]); if(!mkEq(o.uvp,r.uvp)) d.uvp.push([r.n,o.uvp,r.uvp]); }
  for(const o of O.values()) if(!N.has(o.n)) d.weg.push({n:o.n,e:o.e,t:o.t,ek:o.ek,uvp:o.uvp}); return d; }
async function mkImport(P, file){ const id=P.prof, pr=MK_PROF[id]; let M=MK[id]; if(!M||!M.loaded) M=await mkLoad(id);
  if(!M.loaded) return toast(`${pr.name}-Liste nicht gespeichert: ${M.err} (bitte erneut versuchen, sonst würde der alte Stand überschrieben).`,9000);
  const old=M.data; M.data={v:1,prof:id,file,at:new Date().toISOString(),rows:P.rows,et:old?.et||{},etAt:old?.etAt||"",
    hist:[...(old?.hist||[]),...(old?[{file:old.file,at:old.at,n:(old.rows||[]).length}]:[])].slice(-20),...(old?{diff:{from:old.file,fromAt:old.at,...mkDiff(old.rows,P.rows)}}:{})};
  M.open=true; M.sel=new Set(); M.since=!!old; if(old){ M.q=""; M.grp=""; M.art=""; M.info=false; M.et=""; } /* nach dem Update alle Änderungen zeigen */
  try{ await mkSave(id); dlog("INFO",`Artikelmaster ${pr.name}: ${P.rows.length} Artikel aus ${file} gespeichert`); }
  catch(e){ toast(`${pr.name}-Liste geladen, aber nicht in der Dropbox gespeichert: ${e.message||e}`,9000); }
  const D=M.data.diff; toast(D?`${pr.name}-Liste eingespielt: ${D.neu.length} neu, ${D.ek.length} EK und ${D.uvp.length} UVP geändert, ${D.weg.length} entfallen.`:`${pr.name}-Artikelmaster angelegt: ${P.rows.length} Artikel.`,8000);
  render(); setTimeout(()=>$("#art-mk")?.scrollIntoView({block:"start"}),60); if(etronOn()) setTimeout(()=>mkEtCheck(id),500); }
// welche Artikel gibt es in etron schon? EAN + Lieferanten-Nr./Herstellercode (kurze Nummern < 6 Zeichen nur über EAN)
async function mkEtCheck(id){ const M=MK[id]; if(!M?.data) return; if(!etronOn()) return toast("Keine Verbindung zu etron (Erweiterung)."); if(M.etBusy) return;
  M.etBusy=true; const draw=()=>mkDraw(); draw(); try{ const R=M.data.rows, et={}; for(let k=0;k<R.length;k+=250){ const part=R.slice(k,k+250); M.etProg=`${Math.min(k+250,R.length)} / ${R.length}`; draw();
      const out=await artDupes(part.map(r=>({ean:r.e,supcode:r.n.length>=(MK_PROF[id].codeMin||6)?r.n:"",name:r.t}))); out.forEach((d,j)=>{ const h=artHard(d)[0]; if(h) et[part[j].n]={id:h.id,t:h.product_tmpl_id?(Array.isArray(h.product_tmpl_id)?h.product_tmpl_id[0]:h.product_tmpl_id):0,name:String(h.name||"").slice(0,120),code:h.code||""}; }); }
    M.data.et=et; M.data.etAt=new Date().toISOString(); try{ await mkSave(id); }catch(e){} toast(`${Object.keys(et).length} von ${R.length} ${MK_PROF[id].name}-Artikeln gibt es in etron schon.`,6000); }
  catch(e){ toast("etron-Abgleich fehlgeschlagen: "+(e.message||e),8000); } M.etBusy=false; M.etProg=""; draw(); }
// eine Zeile → Zeile der Artikel-Liste (alles steht schon in der Liste: cg = keine Details nachladen)
function mkConv(id, r){ const P=MK_PROF[id], D=mkDisc(id), book=mkBook(r), game=r.g===P.game;
  let nm=r.t.replace(/[®™]/g,"").replace(/\bnicht bestellen\b/ig,"").replace(/\s*\((E|F|P)\)\s*$/,"").replace(/\s+/g," ").trim(); if(game&&!/[-–]\s*(DE|EN)\s*$/i.test(nm)) nm+=" - DE";
  const disc=game?+D.game||0:book?+D.book||0:+D.other||0, ek=r.ek!=null?r2(r.ek*(1-disc/100)):null, t10=book?artTax10():null;
  const pb=(ART.lists?.pub||[]).find(x=>/^brettspiele$/i.test(String(x.name||"").trim()));
  const cat=game?((ART.lists?.cat||[]).find(x=>/brettspiele lcg\s*\/\s*brettspiele lcg$/i.test(String(x.name||x.complete_name||"")))||null):null;
  return {cg:true,mk:id,src:P.name,name:nm,supcode:r.n,mfrNo:r.n,ean:r.e,ek,ekList:r.ek,disc,vk:mkVk(r.uvp),tax:t10?String(t10.id):"",book,maker:P.maker,
    note:/\d{1,2}\/\d{4}/.test(r.i)?`${P.name}-Info: ${r.i}`:"",...(cat?{categ:String(cat.id)}:{}),...(game&&pb?{pub:String(pb.id)}:{}),on:/display\s*\d+\s*ex/i.test(r.t)?false:true,
    st:/display\s*\d+\s*ex/i.test(r.t)?'<span class="bad">Display aus mehreren Spielen: nicht angehakt, bitte prüfen (meist gibt es den Einzelartikel schon)</span> ':book?(t10?'<span class="muted">Buch, 10 % USt</span> ':'<span class="bad">Buch, aber keine 10-%-Steuer in etron gefunden: bitte Steuer prüfen</span> '):r.ek==null?'<span class="bad">kein EK in der Liste</span> ':""}; }
function mkPickSup(id){ const P=MK_PROF[id], all=(ART.lists?.sup||[]).concat(ART.supX||[]); let h=all.find(x=>+x.id===P.supId)||all.find(x=>P.supRe.test(x.name));
  if(!h){ h={id:P.supId,name:P.supName}; ART.supX=(ART.supX||[]).concat([h]); } ART.f.supplier=String(h.id); artDefSave({supplier:ART.f.supplier}); }
const mkNorm = t => String(t||"").toLowerCase().replace(/ß/g,"ss").normalize("NFKD").replace(/[\u0300-\u036f]/g,"").replace(/[®™]/g,"").replace(/\s+/g," ").trim();
function mkFilter(M){ const d=M.data, R=d.rows, nx=M.nx&&M.nxOf===d?M.nx:(M.nxOf=d,M.nx=R.map(r=>mkNorm(r.t+" "+r.n+" "+r.e+" "+r.a+" "+r.i))), qs=String(M.q||"").trim(), toks=qs.split(/[\s,;]+/).filter(Boolean),
    codes=toks.length>1&&toks.every(t=>/^\d{3,14}$/.test(t)), nq=mkNorm(qs), neu=M.since&&d.diff?new Set(d.diff.neu):null, chg=M.since&&d.diff?new Set([...d.diff.ek,...d.diff.uvp].map(x=>x[0])):null, out=[];
  R.forEach((r,i)=>{ if(M.grp&&r.g!==M.grp) return; if(M.art&&r.a!==M.art) return; if(M.info&&!/\d{1,2}\/\d{4}/.test(r.i)) return;
    if(M.et==="no"&&d.et[r.n]) return; if(M.et==="yes"&&!d.et[r.n]) return; if(neu&&!neu.has(r.n)&&!chg.has(r.n)) return;
    if(qs){ if(codes){ if(!toks.some(t=>t===r.e||t===r.n)) return; } else if(!(r.e===qs||r.n===qs||nq.split(" ").every(w=>nx[i].includes(w)))) return; }
    out.push(i); }); return out; }
const mkEur = x => x==null?"–":String(x.toFixed(2)).replace(".",",")+" €";
function artMkHtml(){ const id="kosmos", P=MK_PROF[id], M=MK[id];
  const head=`<summary><b>Artikelmaster ${esc(P.name)}</b> <span class="muted">(Preisliste in der Dropbox: suchen, anhaken, anlegen)</span></summary>`;
  if(!M||!M.loaded) return `<details class="panel" id="mk-d" style="margin-top:10px" ${M?.open?"open":""}>${head}<p class="muted">${M?.busy?"… lade aus der Dropbox":M?.err?`<span class="bad">${esc(M.err)}</span> <button type="button" class="sm" id="mk-retry">Nochmal</button>`:"Wird beim Aufklappen geladen."}</p></details>`;
  const d=M.data, D=mkDisc(id);
  const up=`<label class="row" style="gap:6px">${d?"Neue":"Erste"} ${esc(P.name)}-Preisliste einspielen <input type="file" id="mk-file" accept=".xlsx,.xls,.csv"></label>`;
  if(!d) return `<details class="panel" id="mk-d" style="margin-top:10px" open>${head}<p>Noch keine ${esc(P.name)}-Liste gespeichert. Die Excel-Datei von ${esc(P.name)} (Blatt mit Art.-Nr., EAN, Artikelbezeichnung, EK, UVP) hier oder oben einlesen.</p>${up}</details>`;
  const G=[...new Set(d.rows.map(r=>r.g).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"de")), A=[...new Set(d.rows.filter(r=>!M.grp||r.g===M.grp).map(r=>r.a).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"de"));
  const nEt=Object.keys(d.et||{}).length, X=d.diff, dt=t=>t?new Date(t).toLocaleString("de-AT",{dateStyle:"short",timeStyle:"short"}):"";
  return `<details class="panel" id="mk-d" style="margin-top:10px" open>${head}
    <p class="muted">Stand: <b>${esc(d.file||"")}</b>, eingespielt ${esc(dt(d.at))}, ${d.rows.length.toLocaleString("de-AT")} Artikel · Lieferant ${esc(P.supName)} · in etron vorhanden: ${d.etAt?`<b>${nEt}</b> (geprüft ${esc(dt(d.etAt))})`:"noch nicht geprüft"}
      <button type="button" class="sm" id="mk-et" ${M.etBusy?"disabled":""}>${M.etBusy?"… prüfe "+esc(M.etProg||""):"In etron prüfen"}</button></p>
    ${X?`<div class="note" style="margin:6px 0">Letztes Update (vorher ${esc(X.from||"")}, ${esc(dt(X.fromAt))}): <b>${X.neu.length} neu</b>, <b>${X.ek.length} EK geändert</b>, <b>${X.uvp.length} UVP geändert</b>, ${X.weg.length} entfallen. In etron betroffen: ${[...new Set([...X.ek,...X.uvp].map(x=>x[0]))].filter(n=>d.et?.[n]).length} Artikel mit Preisänderung, ${X.weg.filter(w=>d.et?.[w.n]).length} entfallene.
      <button type="button" class="sm" id="mk-dxl">Änderungen als Excel</button></div>`:""}
    <div class="row" style="gap:10px;flex-wrap:wrap;align-items:center">${up}<label class="row" style="gap:4px">Rabatt Spiele <input id="mk-dg" value="${esc(String(D.game).replace(".",","))}" style="width:50px"> %</label><label class="row" style="gap:4px">Bücher <input id="mk-db" value="${esc(String(D.book).replace(".",","))}" style="width:50px"> %</label><label class="row" style="gap:4px">Sonstiges <input id="mk-do" value="${esc(String(D.other).replace(".",","))}" style="width:50px"> %</label></div>
    <div class="row" style="gap:6px;flex-wrap:wrap;margin-top:6px"><textarea id="mk-q" rows="1" placeholder="Name, EAN oder ${esc(P.name)}-Nr. (auch mehrere)" style="flex:1;min-width:240px">${esc(M.q||"")}</textarea>
      <select id="mk-grp"><option value="">alle Gruppen</option>${G.map(g=>`<option ${M.grp===g?"selected":""}>${esc(g)}</option>`).join("")}</select>
      <select id="mk-art"><option value="">alle Reihen</option>${A.map(a=>`<option ${M.art===a?"selected":""}>${esc(a)}</option>`).join("")}</select>
      <select id="mk-etf"><option value="">etron: alle</option><option value="no" ${M.et==="no"?"selected":""}>noch nicht in etron</option><option value="yes" ${M.et==="yes"?"selected":""}>schon in etron</option></select>
      <label class="row" style="gap:4px"><input type="checkbox" id="mk-info" ${M.info?"checked":""}> nur mit Termin (z. B. 11/2026)</label>
      ${X?`<label class="row" style="gap:4px"><input type="checkbox" id="mk-since" ${M.since?"checked":""}> nur neu/geändert im letzten Update</label>`:""}</div>
    <div id="mk-res">${mkResHtml()}</div></details>`; }
function mkResHtml(){ const id="kosmos", M=MK[id]; if(!M?.data) return ""; const d=M.data, hit=mkFilter(M), show=hit.slice(0,MK_MAX), sel=M.sel, D=mkDisc(id), P=MK_PROF[id];
  const ch=new Map(d.diff&&M.since?[...d.diff.ek.map(x=>[x[0],"EK "+mkEur(x[1])+" → "+mkEur(x[2])]),...d.diff.uvp.map(x=>[x[0],"UVP "+mkEur(x[1])+" → "+mkEur(x[2])])]:[]), nw=new Set(d.diff&&M.since?d.diff.neu:[]);
  return `<div class="row" style="gap:6px;margin:6px 0;flex-wrap:wrap"><span>${hit.length.toLocaleString("de-AT")} Treffer${hit.length>MK_MAX?`, die ersten ${MK_MAX} angezeigt (bitte genauer suchen)`:""}</span>
      <button type="button" class="sm" id="mk-all" ${show.length?"":"disabled"}>Angezeigte anhaken</button><button type="button" class="sm" id="mk-none" ${sel.size?"":"disabled"}>Haken entfernen</button>
      <button type="button" class="sm pri" id="mk-add" ${sel.size?"":"disabled"}>Angehakte zur Liste (${sel.size})</button><span class="muted">dann unten „Mit etron abgleichen“ und „Ausgewählte anlegen“</span></div>
    ${show.length?`<div style="max-height:440px;overflow:auto;--hdr:0px"><table><thead><tr><th></th><th>Name</th><th>${esc(P.name)}-Nr.</th><th>EAN</th><th>Info</th><th>VE</th><th>EK Liste</th><th>EK netto</th><th>UVP</th><th>VK</th><th>Gruppe</th><th>etron</th></tr></thead><tbody>
      ${show.map(i=>{ const r=d.rows[i], game=r.g===P.game, ds=game?+D.game||0:mkBook(r)?+D.book||0:+D.other||0, e=d.et?.[r.n];
        return `<tr><td><input type="checkbox" data-mki="${i}" ${sel.has(i)?"checked":""}></td><td>${esc(r.t)}${nw.has(r.n)?' <span class="ok">neu</span>':""}${ch.has(r.n)?` <span class="bad">${esc(ch.get(r.n))}</span>`:""}</td><td class="mono">${esc(r.n)}</td><td class="mono">${esc(r.e)}</td><td class="muted">${esc(r.i)}</td><td>${r.ve??""}</td><td>${mkEur(r.ek)}</td><td>${r.ek!=null?mkEur(r2(r.ek*(1-ds/100))):"–"}</td><td>${mkEur(r.uvp)}</td><td><b>${mkEur(mkVk(r.uvp))}</b></td><td class="muted">${esc(r.g)}${r.a?" / "+esc(r.a):""}</td><td>${e?`<span class="ok" title="${esc(e.name)}">✓</span>${artLink(e.id,e.t)}`:d.etAt?"–":"?"}</td></tr>`; }).join("")}</tbody></table></div>`:""}`; }
function mkDraw(){ const el=$("#art-mk"); if(el){ el.innerHTML=artMkHtml(); bindMk(); } }
function bindMk(){ const id="kosmos", M=MK[id]; const dd=$("#mk-d"); if(dd) dd.ontoggle=async()=>{ const m=MK[id]||(MK[id]={q:"",grp:"",art:"",info:false,et:"",since:false,sel:new Set()}); m.open=dd.open; if(dd.open&&!m.loaded&&!m.busy){ mkDraw(); await mkLoad(id); mkDraw(); } };
  const rt=$("#mk-retry"); if(rt) rt.onclick=async()=>{ await mkLoad(id); mkDraw(); };
  if(!M?.loaded) return; const res=()=>{ const el=$("#mk-res"); if(el){ el.innerHTML=mkResHtml(); bindMkRes(); } };
  const f=$("#mk-file"); if(f) f.onchange=async e=>{ const file=e.target.files[0]; if(!file) return; try{ let p;
      if(/\.(csv|txt)$/i.test(file.name)) p=mkParse(parseCsv(await file.text())); else { await loadXlsx(); p=mkParseWb(XLSX.read(await file.arrayBuffer(),{type:"array"})); }
      if(!p) return toast(`Keine ${MK_PROF[id].name}-Preisliste erkannt (Spalten Art.-Nr., EAN, Artikelbezeichnung, EK, UVP, eBIS-Artikelnummer).`,8000); await mkImport(p,file.name); }
    catch(err){ toast("Datei nicht lesbar: "+(err.message||err)); } };
  const et=$("#mk-et"); if(et) et.onclick=()=>mkEtCheck(id);
  const dx=$("#mk-dxl"); if(dx) dx.onclick=()=>mkDiffXlsx(id).catch(e=>toast("Excel nicht erstellt: "+(e.message||e)));
  for(const [el,k] of [["#mk-dg","game"],["#mk-db","book"],["#mk-do","other"]]){ const x=$(el); if(x) x.onchange=()=>{ const v=priceOf(x.value.replace("%","")); if(v==null||v<0||v>=100) return toast("Rabatt bitte als Zahl, z. B. 10,5."); const D=mkDisc(id); D[k]=v; store("vb.mkdisc."+id,JSON.stringify(D)); toast(`Rabatt ${String(v).replace(".",",")} % gespeichert (nur dieser PC).`,4000); res(); }; }
  let t=null; const q=$("#mk-q"); if(q) q.oninput=()=>{ M.q=q.value; clearTimeout(t); t=setTimeout(res,250); };
  const g=$("#mk-grp"); if(g) g.onchange=()=>{ M.grp=g.value; M.art=""; mkDraw(); }; const a=$("#mk-art"); if(a) a.onchange=()=>{ M.art=a.value; res(); };
  const ef=$("#mk-etf"); if(ef) ef.onchange=()=>{ M.et=ef.value; res(); }; const inf=$("#mk-info"); if(inf) inf.onchange=()=>{ M.info=inf.checked; res(); };
  const sn=$("#mk-since"); if(sn) sn.onchange=()=>{ M.since=sn.checked; res(); }; bindMkRes(); }
function bindMkRes(){ const id="kosmos", M=MK[id]; if(!M?.data) return; const sel=M.sel, res=()=>{ const el=$("#mk-res"); if(el){ el.innerHTML=mkResHtml(); bindMkRes(); } };
  document.querySelectorAll("[data-mki]").forEach(cb=>cb.onchange=()=>{ const i=+cb.dataset.mki; if(cb.checked) sel.add(i); else sel.delete(i); const b=$("#mk-add"); if(b){ b.disabled=!sel.size; b.textContent=`Angehakte zur Liste (${sel.size})`; } const n=$("#mk-none"); if(n) n.disabled=!sel.size; });
  const al=$("#mk-all"); if(al) al.onclick=()=>{ for(const i of mkFilter(M).slice(0,MK_MAX)) sel.add(i); res(); };
  const no=$("#mk-none"); if(no) no.onclick=()=>{ sel.clear(); res(); };
  const ad=$("#mk-add"); if(ad) ad.onclick=async()=>{ if(!sel.size) return; ad.disabled=true; if(!ART.lists||ART.lists.err) await artLoadLists();
    const rows=[...sel].sort((x,y)=>x-y).map(i=>mkConv(id,M.data.rows[i])); sel.clear(); mkPickSup(id);
    if(ART.L?.mk===id&&ART.L.rows){ const have=new Set(ART.L.rows.map(r=>r.supcode)), nw=rows.filter(r=>!have.has(r.supcode)); ART.L.rows.push(...nw); ART.L.checked=false; toast(`${nw.length} ${MK_PROF[id].name}-Artikel zur Liste hinzugefügt.`,4000); render(); }
    else { artListSet(rows,MK_PROF[id].name+"-Artikelmaster",M.data.file||""); ART.L.mk=id; toast(`${rows.length} ${MK_PROF[id].name}-Artikel in der Liste. Lieferant: ${MK_PROF[id].supName}. Jetzt wird mit etron abgeglichen.`,6000); }
    setTimeout(()=>{ $("#art-list")?.scrollIntoView({block:"start"}); const b=$("#artl-chk"); if(etronOn()&&b&&!b.disabled) b.click(); },400); }; }
async function mkDiffXlsx(id){ const M=MK[id], d=M?.data, X=d?.diff; if(!X) return; await loadXlsx(); const by=new Map(d.rows.map(r=>[r.n,r])), et=n=>d.et?.[n]?"ja":"", nm=n=>by.get(n)?.t||"";
  const wb=XLSX.utils.book_new(), add=(name,A,w)=>{ const ws=XLSX.utils.aoa_to_sheet(A); ws["!cols"]=w.map(x=>({wch:x})); XLSX.utils.book_append_sheet(wb,ws,name); };
  add("EK geändert",[["Nr.","Name","EAN","EK alt","EK neu","Änderung","in etron"],...X.ek.map(([n,a,b])=>[n,nm(n),by.get(n)?.e||"",a,b,a!=null&&b!=null?r2(b-a):"",et(n)])],[10,50,15,9,9,9,8]);
  add("UVP geändert",[["Nr.","Name","EAN","UVP alt","UVP neu","VK neu (gerundet)","in etron"],...X.uvp.map(([n,a,b])=>[n,nm(n),by.get(n)?.e||"",a,b,mkVk(b),et(n)])],[10,50,15,9,9,14,8]);
  add("Neu",[["Nr.","Name","EAN","Info","EK","UVP","Gruppe"],...X.neu.map(n=>{ const r=by.get(n)||{}; return [n,r.t,r.e,r.i,r.ek,r.uvp,r.g]; })],[10,50,15,12,9,9,14]);
  add("Entfallen",[["Nr.","Name","EAN","EK zuletzt","UVP zuletzt","in etron"],...X.weg.map(w=>[w.n,w.t,w.e,w.ek,w.uvp,d.et?.[w.n]?"ja":""])],[10,50,15,10,10,8]);
  XLSX.writeFile(wb,`${MK_PROF[id].name}-Update-${String(d.at||"").slice(0,10)}.xlsx`); }
// ===== Kosmos-Knopf (Tommy, 18.12.): öffentliche Produktseiten auf kosmos.de (Shopify), Erweiterung 1.57 =====
// Von kosmos.de: Name, EAN, Langtext (ohne GPSR-Block, EXIT-Level vorne), Bilder (höchstens 4), Alter/Spieldauer/Personen, Erscheinungstermin.
// Aus dem Artikelmaster (Kosmos-Excel in der Dropbox): Kosmos-Nr. (= Lieferanten-Nr. und Herstellercode), Listen-EK, Rabatt, österr. UVP → VK.
// Nicht in der Liste: kein EK → die App öffnet sich zum Eintragen. Lieferant/GPSR Kosmos, „Brettspiele LCG“, Webshop „Brettspiele“ (+ Unterkategorie, z. B. Exit).
const isKm = u => /^https:\/\/(www\.)?kosmos\.de\/products\/[^\/?#\s]{2,200}\/?([?#].*)?$/i.test(String(u||""));
const kmExtOk = () => { const ev=String(S.extOk||""); return !ev||ev==="true"||/^1\.(5[7-9]|[6-9]\d)/.test(ev); };
async function kmMaster(){ let M=MK.kosmos; if(!M||!M.loaded||Date.now()-(M.at0||0)>600e3){ M=await mkLoad("kosmos"); if(M.loaded) M.at0=Date.now(); } return M.data||null; }
function kmFind(d, ean, sku){ const R=d?.rows||[]; ean=String(ean||""); sku=String(sku||"");
  return R.find(r=>ean&&r.e===ean)||(/^4002051\d{6}$/.test(ean)?R.find(r=>r.n===ean.slice(7)):null)||(/^\d{5}$/.test(sku)?R.find(r=>r.n.length===6&&r.n.slice(0,5)===sku&&(!ean||!r.e)):null)||null; }
const kmClean = t => String(t||"").replace(/[®™]/g,"").replace(/\s+/g," ").trim();
function kmDesc(html, level){ const d=String(html||"").split(/(?:<br\s*\/?>\s*)+Hersteller\s*\/\s*Verantwortliche\s+Person\s*:/i)[0];
  const P=d.split(/(?:<br\s*\/?>\s*){2,}/).map(x=>x.replace(/^(?:<br\s*\/?>\s*)+|(?:<br\s*\/?>\s*)+$/gi,"").trim()).filter(Boolean).map(x=>/^<(p|ul|ol|h\d|div)\b/i.test(x)?x:"<p>"+x+"</p>");
  if(level) P.unshift(`<p><strong>Level:</strong> ${esc(level)}</p>`); return P.join(""); }
// Attribute im etron-Format (Asmodee/Pegasus): Spieldauer „45-90 Minuten“, Spieleranzahl „1-4“, Alter „10+“
function kmAttrs(s){ s=s||{}; const A=[]; let d=String(s.dur||"").replace(/[–—]/g,"-").trim(), m;
  if((m=d.match(/^(\d+(?:,\d+)?)(?:\s*-\s*(\d+(?:,\d+)?))?\s*(?:h|std\.?|stunden?)$/i))){ const f=x=>Math.round(parseFloat(x.replace(",","."))*60); d=m[2]?f(m[1])+"-"+f(m[2])+" Minuten":f(m[1])+" Minuten"; }
  else if((m=d.match(/^(\d{1,3}(?:\s*-\s*\d{1,3})?)\s*min/i))) d=m[1].replace(/\s+/g,"")+" Minuten"; else d="";
  if(d) A.push({a:"Spieldauer",v:d}); const p=String(s.ppl||"").replace(/[–—]/g,"-").replace(/\s+/g,""); if(/^\d{1,2}(-\d{1,2})?$/.test(p)) A.push({a:"Spieleranzahl",v:p});
  const ag=(String(s.age||"").match(/^\s*(\d{1,2})/)||[])[1]; if(ag) A.push({a:"Alter",v:ag+"+"}); return A; }
async function kmObj(r){ if(!r||r.none||!r.title) return {}; const D=await kmMaster().catch(()=>null), row=kmFind(D,r.ean,r.sku), P=MK_PROF.kosmos, Dc=mkDisc("kosmos");
  const book=row?mkBook(row):/^97[89]/.test(String(r.ean||"")), game=row?row.g===P.game:!book;
  let name=kmClean(r.title); if(game&&!/[-–]\s*(DE|EN)\s*$/i.test(name)) name+=" - DE";
  const imgs=(Array.isArray(r.imgs)?r.imgs:[]).filter(u=>/^https:\/\/cdn\.shopify\.com\//.test(u)).slice(0,4); /* Datenbank fast voll (17.12.): höchstens 4 Bilder */
  const o={name,ean:String(r.ean||""),desc:kmDesc(r.desc,r.spec?.level),img:imgs[0]||"",imgs,maker:P.maker,board:game,attrs:game?kmAttrs(r.spec):[],km:{row,file:D?.file||"",loaded:!!D,book,game,url:r.url||""}};
  const nr=row?row.n:/^4002051\d{6}$/.test(o.ean)?o.ean.slice(7):""; if(nr){ o.supcode=nr; o.mfrNo=nr; }
  if(row){ const disc=game?+Dc.game||0:book?+Dc.book||0:+Dc.other||0; if(row.ek!=null){ o.ekList=row.ek; o.disc=disc; o.ekNet=r2(row.ek*(1-disc/100)); } o.vk=mkVk(row.uvp); }
  else o.vk=r.price!=null?mkVk(r.price):null; /* ohne Liste: Preis auf kosmos.de (deutscher Endkundenpreis), Hinweis im Prüffeld */
  const relI=row&&/\d{1,2}\/\d{4}/.test(row.i||"")?row.i:"", rel=String(r.spec?.rel||""); if(rel||relI) o.note=`Release${rel?": "+rel:""}${relI?` (Kosmos-Liste: ${relI})`:""}`;
  return o; }
const kmHints = o => { const k=o.km||{}; if(!k.url&&!k.file&&!k.row) return [];
  return [k.row?(k.row.ek!=null?`EK aus der Kosmos-Liste (${k.file}): ${mkEur(k.row.ek)} − ${String(o.disc).replace(".",",")} % = ${mkEur(o.ekNet)}. VK aus der österr. UVP ${mkEur(k.row.uvp)}.`:`Kosmos-Liste (${k.file}) hat keinen EK für ${k.row.n}: EK bitte selbst eintragen.`)
      :!k.loaded?"Kosmos-Master-Liste nicht geladen (Dropbox): EK bitte selbst eintragen.":`Nicht in der Kosmos-Master-Liste (${k.file}): EK bitte selbst eintragen, VK ist der deutsche Preis von kosmos.de.`,
    k.book?"Buch: 10 % USt.":"", k.row&&/display\s*\d+\s*ex/i.test(k.row.t||"")?`Kosmos-Liste nennt ein Display („${k.row.t}“): EK/VK gelten für das ganze Display.`:"", o.note?o.note+" (kommt als interne Notiz an den Artikel).":""].filter(Boolean); };
// Kategorien/GPSR/Steuer für Kosmos (wie die Anlage vom 18.12.)
function kmFix(f, o, it){ const k=o.km||{}, L=ART.lists||{}, cat=(L.cat||[]).find(x=>/brettspiele lcg\s*\/\s*brettspiele lcg$/i.test(String(x.name||x.complete_name||"")));
  if(k.game&&cat) f.categ=String(cat.id);
  const pubs=L.pub||[], p1=pubs.find(x=>/^brettspiele$/i.test(String(x.name||"").trim())), nm=" "+kmClean(o.name).toLowerCase()+" ";
  if(k.game&&p1&&!it?.pub) f.pub=String(p1.id);
  if(k.game&&p1&&String(f.pub||"")===String(p1.id)&&!it?.pub2){ { const sub=pubs.filter(x=>{ const m=String(x.name||"").match(/^brettspiele\s*\/\s*(.{3,60})$/i); return m&&!/abverkauf/i.test(m[1])&&nm.includes(m[1].toLowerCase().trim()); }).sort((a,b)=>String(b.name).length-String(a.name).length)[0]; f.pub2=sub?String(sub.id):""; } }
  f.resp=String(MK_PROF.kosmos.supId); f.respName=MK_PROF.kosmos.supName; if(k.book){ const t=artTax10(); if(t) f.tax=String(t.id); } }
const isWpn = u => /^https:\/\/wpn\.wizards\.com\/[a-z]{2}(-[a-z]{2})?\/products\//i.test(String(u||"")) || (location.hostname==="localhost" && /^http:\/\/127\.0\.0\.1:8792\/wpn\//.test(String(u||"")));
export function artPickSup(re){ const h=(ART.lists?.sup||[]).concat(ART.supX||[]).find(x=>re.test(x.name)); if(h){ ART.f.supplier=String(h.id); artDefSave({supplier:ART.f.supplier}); return true; } return false; }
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
export const artBoosterName = n => String(n||"").replace(/\s*[-–(,]?\s*(?<![A-Za-z]-)(?<![\dA-Za-z.])\d{1,3}\s*(?:x\s*)?(?:-\s*)?(?:boosters?|packs?|päckchen|decks?|tins?|bundles?|box(?:es)?|blister)\)?/ig,"").replace(/\bbooster[\s-]*display\b/ig,"Booster").replace(/\s*\bdisplay\b/ig,m=>artDispUnit(n)==="Booster"&&!/\bdouble[\s-]*packs?\b/i.test(n)?" Booster":"") /* vb-v331: Double Pack Display → „… Double Pack Set …“ ohne „Booster“ */.replace(/^\s+/,"").replace(/\s{2,}/g," ").trim();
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

export async function artLoadLists(){ ART.loading=true; try{ ART.lists=await etronCall("art_lists",{}); }catch(e){ ART.lists={err:String(e.message||e)}; } ART.loading=false;
  const f=ART.f; if(!f.supplier&&ART.L?.heo) artPickHeo();
  // Steuer standardmäßig „UST_022 Normalsteuersatz 20%“ (Tommy, 29.11.)
  { const TL=ART.lists?.tax||[], good=TL.filter(x=>!ewTaxBad(x)), cur=TL.find(x=>String(x.id)===String(f.tax));
    if(cur&&ewTaxBad(cur)){ const g=ewTaxGood(TL,cur); if(g){ f.tax=String(g.id); artDefSave({tax:f.tax}); toast(`Steuer umgestellt auf „${g.name}“ (die bisherige war nicht im Preis inbegriffen).`,7000); } }
    if(!f.tax){ const t=good.find(x=>/UST_022/i.test(x.name))||good.find(x=>/normalsteuersatz\s*20/i.test(x.name)); if(t){ f.tax=String(t.id); artDefSave({tax:f.tax}); } } }
  render(); }
function artPickHeo(){ const h=(ART.lists?.sup||[]).find(x=>/\bheo\b/i.test(x.name)); if(h) ART.f.supplier=String(h.id); }
export const artSel = (key, list, empty) => { const v=ART.f[key]; if(!list) return `<select disabled><option>${ART.loading||!ART.lists?"… lädt aus etron":"in etron nicht verfügbar"}</option></select>`;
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
  if(isKm(url)){ if(!kmExtOk()) throw new Error(`Für kosmos.de braucht die Chrome-Erweiterung Version 1.57 (jetzt: ${S.extOk}). Anleitung oben auf der Seite „Artikel anlegen“.`); /* 1.57: Kosmos ohne Tab, nur lesen */
    try{ r=await extSend({type:"km_get",url}); }catch(e){ throw new Error("Chrome-Erweiterung nicht gefunden."); } if(r?.error) throw new Error(/^unbekannt|keine Produktseite/i.test(r.error)?"Die Chrome-Erweiterung ist zu alt. Bitte auf Version 1.57 aktualisieren (Anleitung oben auf dieser Seite).":r.error); return await kmObj(r); }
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
// Kosmos/Shopify liefert PNG mit 3–5 MB → als JPEG 1200 px speichern (etron-Datenbank fast voll, 18.12.)
async function artImgShrink(b64,type){ try{ const bin=Uint8Array.from(atob(b64),c=>c.charCodeAt(0)); const bmp=await createImageBitmap(new Blob([bin],{type:artImgSniff(b64)||type||"image/png"})); const k=Math.min(1,1200/Math.max(bmp.width,bmp.height)), cv=document.createElement("canvas"); cv.width=Math.round(bmp.width*k); cv.height=Math.round(bmp.height*k); const g=cv.getContext("2d"); g.fillStyle="#fff"; g.fillRect(0,0,cv.width,cv.height); g.drawImage(bmp,0,0,cv.width,cv.height); const out=cv.toDataURL("image/jpeg",0.85).split(",")[1]; ART.imgType="image/jpeg"; return out&&out.length<b64.length?out:null; }catch(e){ return null; } }
async function artImage(url){ ART.imgErr=""; if(!url) return null; { const dm=String(url).match(/^data:(image\/[a-z]+);base64,([A-Za-z0-9+/=]+)$/); if(dm) return await artImgConvert(dm[2],dm[1]); } /* eigenes Bild (Tommy, 30.11.) */ if(/^gwimg:/.test(url)){ const b=await artGwImage(url.slice(6)); if(b&&ART.imgInfo?.other){ ART.imgErr=`Bild nur in anderer Sprache gefunden (${ART.imgInfo.title}), nicht genommen`; return null; } return b; } let host=""; try{ host=new URL(url).host; }catch(e){}
  try{ let r=await extSend({type:"img",url}); if(!r?.b64&&/heomedia\.com\/img\/[a-z]+\/x_/i.test(url)) r=await extSend({type:"img",url:url.replace(/\/x_/,"/d_")}); if(r?.b64){ if(/cdn\.shopify\.com$/i.test(host)&&r.b64.length>700000){ const s2=await artImgShrink(r.b64,r.type); if(s2) return s2; } return await artImgConvert(r.b64, r.type); } ART.imgErr=`Bild von ${host} nicht ladbar: ${r?.error||"?"}`; }catch(e){ ART.imgErr=`Bild von ${host} nicht ladbar`; } dlog("WARN",ART.imgErr); return null; }

// Bilder-Abgleich fortsetzbar (Tommy, 29.11.): erledigte Artikel (etron-ID) in localStorage vb.gwimgdone, 30 Tage gültig
function artGwImgDone(v){ if(v===null){ try{ localStorage.removeItem("vb.gwimgdone"); }catch(e){} return {}; } try{ const o=JSON.parse(localStorage.getItem("vb.gwimgdone")||"{}"), now=Date.now(); for(const k of Object.keys(o)) if(now-(o[k].t||0)>30*864e5||(o[k].res==="kein GW-Bild"&&!(o[k].v>=3))) delete o[k]; /* vb-v394: v3 = „kein Bild“ erst seit die App die Sperre von GW erkennt, ältere Merker verwerfen */ /* vb-v207: Fehltreffer aus dem ersten Lauf (falscher Reiter) verwerfen */ return o; }catch(e){ return {}; } }
function artGwImgMark(r,res){ try{ const o=artGwImgDone(); o[r.pid]={ss:r.ssBare,res,t:Date.now(),v:3}; localStorage.setItem("vb.gwimgdone",JSON.stringify(o)); }catch(e){} }
// Bildvergleich (Tommy, 29.11.: veraltete Bilder ersetzen): Differenz-Hash 9×8 auf weißem Grund, Abstand 0–64 (≤ 10 = gleiches Bild)
async function artImgThumb(b64){ const bin=Uint8Array.from(atob(b64),c=>c.charCodeAt(0)); const typ=bin[0]===0x89?"image/png":bin[0]===0x52?"image/webp":"image/jpeg"; const bmp=await createImageBitmap(new Blob([bin],{type:typ}));
  const N=16, cv=document.createElement("canvas"); cv.width=N; cv.height=N; const g=cv.getContext("2d",{willReadFrequently:true}); g.fillStyle="#fff"; g.fillRect(0,0,N,N); g.imageSmoothingQuality="high";
  const k=Math.min(N/bmp.width,N/bmp.height), w=bmp.width*k, h=bmp.height*k; g.drawImage(bmp,(N-w)/2,(N-h)/2,w,h); return g.getImageData(0,0,N,N).data; }
// Abstand zweier Bilder (16×16, nur Bildpunkte, die in einem der Bilder nicht weiß sind): mittlere Farbabweichung 0–255. Gleich = ≤ 12.
async function artImgDiff(a,b){ try{ const [x,y]=await Promise.all([artImgThumb(a),artImgThumb(b)]); const wh=(d,i)=>d[i]>235&&d[i+1]>235&&d[i+2]>235; let c=0, n=0;
    for(let i=0;i<x.length;i+=4){ if(wh(x,i)&&wh(y,i)) continue; n++; c+=(Math.abs(x[i]-y[i])+Math.abs(x[i+1]-y[i+1])+Math.abs(x[i+2]-y[i+2]))/3; }
    const d=n?Math.round(c/n):0; return {c:d,same:d<=12}; }catch(e){ return null; } }
// GW-Bild aus dem Trade-Portal (Ressourcen → Bilder und Logos, Suche nach SS Code, neuestes JPG; Tommy, 29.11.)
// vb-v394 (29.12.): ss = „48-30“ oder „48-30|DE“ (Sprache). GW sperrt die Suche nach zu vielen Anfragen (HTTP 429): mit o.wait warten und weitermachen, sonst Bild auslassen; nie als „kein Bild“ werten.
// ART.imgInfo: none = sicher kein Bild, limited = gesperrt, login, other = nur Bild in anderer Sprache gefunden
const GW_WAIT=[3,5,10,15,15];
export async function gwPortal(msg,o={}){ if(o.wait){ const v=/^(\d+)\.(\d+)/.exec(String(S.extOk||"")); if(v&&(+v[1]<1||(+v[1]===1&&+v[2]<68))) throw new Error("Chrome-Erweiterung 1.68 nötig (ältere Versionen erkennen die Such-Sperre von GW nicht)"); } for(let n=0;;){ while((ART.gwLimUntil||0)>Date.now()){ if(!o.wait) return {limited:true}; if(o.stopped?.()) return {stopped:true}; o.say?.(`GW lässt gerade keine weiteren Suchen zu, es geht in etwa ${Math.ceil((ART.gwLimUntil-Date.now())/6e4)} Min. von selbst weiter`); for(const t=Date.now()+15e3;Date.now()<Math.min(t,ART.gwLimUntil)&&!o.stopped?.();) await new Promise(z=>setTimeout(z,300)); }
    const r=await extSend({type:"gwimg",...msg,...(location.hostname==="localhost"?{base:"http://127.0.0.1:8792/gw/"}:{})}); if(!r?.limited) return r; dlog("WARN","GW-Portal: Suche gesperrt (zu viele Anfragen)"); ART.gwLimUntil=Date.now()+GW_WAIT[Math.min(n,GW_WAIT.length-1)]*6e4; if(++n>GW_WAIT.length) return r; o.say?.(); } }
export async function artGwImage(ss,o={}){ ART.imgInfo={}; ART.imgErr=""; { const ext=String(S.extOk||""); if(ext&&ext!=="true"&&!/^1\.(2[1-9]|[3-9]\d)/.test(ext)){ ART.imgErr="GW-Bild: Chrome-Erweiterung 1.21 nötig (Link oben)"; return null; } } const [s0,lang]=String(ss).split("|"); ss=s0;
  try{ const r=await gwPortal({ss:s0.replace(/\s+(DE|EN)$/,""),lang:lang||""},o); if(r?.stopped) return null;
    ART.imgInfo={none:!!(r?.none&&r.sure),limited:!!r?.limited,login:!!r?.login,other:!!r?.other,title:r?.title||""};
    if(r?.b64) return await artImgConvert(r.b64,r.type);
    ART.imgErr=r?.limited?"GW-Bild: GW lässt gerade keine weiteren Suchen zu, bitte später holen":r?.error&&r?.dbg?`GW-Bild ${ss}: ${r.error} (${String(r.dbg.url||r.dbg.dbg?.url||"").slice(0,80)})`:r?.login?"GW-Bild: bitte bei trade.games-workshop.com anmelden":r?.none?`GW-Bild: zu ${ss} nichts gefunden${r.dbg?` (Reiter Bilder: ${r.dbg.tab?"ja":"nein"}, Suchfeld: „${r.dbg.val||""}“, Karten: ${r.dbg.nDl}, Seite: ${String(r.dbg.text||"").slice(0,120)})`:""}`:/Adresse nicht erlaubt|unbekannt/i.test(r?.error||"")?"GW-Bild: Chrome-Erweiterung 1.21 nötig":`GW-Bild ${ss}: ${r?.error||"?"}`; }
  catch(e){ ART.imgErr=`GW-Bild ${ss}: ${e.message||e}`; } dlog("WARN",ART.imgErr); return null; }
// Nur ein Bild in anderer Sprache gefunden → nachfragen statt nehmen
export function artGwImgAsk(x){ const A=ART.gwAsk=ART.gwAsk||[]; if(!A.some(a=>a.pid===x.pid)) A.push(x); }
function gwAskHtml(){ const A=ART.gwAsk||[]; if(!A.length) return ""; return `<section class="panel gww"><h2>Bild in anderer Sprache <span class="muted">${A.length}</span></h2><p>GW hat für diese Artikel nur ein Bild in einer anderen Sprache. Trotzdem nehmen?</p><div class="tablebox"><table><thead><tr><th>Bild</th><th>Artikel</th><th></th></tr></thead><tbody>${A.map((a,i)=>`<tr><td><img alt="" src="data:image/jpeg;base64,${esc(a.img)}" style="height:90px"></td><td>${esc(a.name)}${artLink(a.pid)}<div class="muted">gesucht: ${a.lang==="EN"?"Englisch":"Deutsch"}, gefunden: ${esc(a.title)}</div></td><td style="white-space:nowrap"><button type="button" data-gwask="${i}|1" ${a.busy?"disabled":""}>Trotzdem nehmen</button> <button type="button" data-gwask="${i}|0" ${a.busy?"disabled":""}>Nicht nehmen</button></td></tr>`).join("")}</tbody></table></div></section>`; }
function gwAskBind(){ app.querySelectorAll("[data-gwask]").forEach(b=>b.onclick=async()=>{ const [i,v]=b.dataset.gwask.split("|"), a=ART.gwAsk[+i]; if(!a||a.busy) return; a.busy=true; gwDraw(); try{ if(v==="1"){ await etronCall("art_update",{id:a.pid,image:a.img,imgReplace:!!a.old,map:artMap()}); const w=(ART.gwWeb||[]).find(x=>x.id===a.pid); if(w) w.miss=w.miss.filter(m=>m!=="Bild"); toast("Bild in etron eingetragen."); } artGwImgMark({pid:a.pid,ssBare:a.ss},v==="1"?"andere Sprache genommen":"andere Sprache abgelehnt"); { const w=S.config?.gwweb?.["k:"+a.pid]; if(v==="0"&&w) await write("config","gwweb",{["k:"+a.pid]:{...w,imgNo:true}},"update"); } ART.gwAsk=ART.gwAsk.filter(x=>x!==a); }catch(e){ a.busy=false; toast("Nicht geklappt: "+(e.message||e),7000); } gwDraw(); }); }

export function renderArtikel(pid){ pid=pid||null;
  if(!can(ART.tab==="gw"?"gw":"art")){ app.innerHTML=`<div class="panel"><h1>${ART.tab==="gw"?"Games Workshop":"Artikel anlegen"}</h1><p class="muted">${staffRec()?.kuerzel==="TU"&&!staffRec()?.pin?"Bitte zuerst unter Einstellungen → Mitarbeiter für TU eine PIN festlegen.":staffRec()?`Dafür hat ${esc(staffName())} noch kein Recht „${ART.tab==="gw"?"Games Workshop":"Artikel anlegen"}“. Tommy kann es unter Einstellungen → Mitarbeiter freischalten.`:"Bitte zuerst oben rechts anmelden."}</p></div>`; return; }
  if(!etronOn()){ app.innerHTML=`<div class="panel"><h1>Artikel anlegen</h1><p class="bad">Die Chrome-Erweiterung für etron wurde nicht gefunden.</p><p class="muted">Einstellungen → etron-Schnittstelle zeigt, was fehlt.</p></div>`; extCheck().then(v=>v&&render()); return; }
  if(pid!==ART.pid){ ART.pid=pid; ART.f={}; ART.dup=null; ART.force=false; ART.res=""; ART.scrSt=""; const p=S.products[pid];
    if(p) Object.assign(ART.f,{name:p.name,code:p.articleNo||"",vk:p.price!=null?String(p.price).replace(".",","):"",release:p.release||"",game:gameOf(p)}); }
  const f=ART.f, d=artDef(); for(const k of ART_KEEP) if(f[k]==null&&d[k]!=null) f[k]=d[k]; if(f.type==null) f.type="product"; if(!f.categ&&!f.categNo) f.categ="auto"; f.app=false; /* etron-Artikel und Vorbestellungs-Produkte sind getrennt (Tommy, 28.11.) */ if(f.game==null) f.game=S.game==="Alle"?"One Piece":S.game; if(f.imgOn==null) f.imgOn=true;
  if((!ART.lists||(ART.lists.err&&(ART.listN||0)<3&&Date.now()-(ART.listT||0)>8000))&&!ART.loading){ ART.listT=Date.now(); ART.listN=(ART.listN||0)+1; artLoadLists(); }
  const Ls=ART.lists||{}, sup=Ls.sup?[...Ls.sup,...ART.supX.filter(x=>!Ls.sup.some(y=>y.id===x.id))]:null;
  const v=k=>esc(f[k]??""), p=pid&&S.products[pid];
  const ext=String(S.extOk||""), extOld=ext&&ext!=="true"&&!/^1\.(5[8-9]|[6-9]\d)/.test(ext);
  app.innerHTML=`<div><a class="back" href="#${p?"produkt-"+pid:"produkte"}">← ${p?esc(p.name):"Produkte"}</a><h1>${ART.tab==="gw"?"Games Workshop":"etron-Artikel anlegen"}</h1>
    ${ART.tab==="gw"?`<p class="sub">Liste hochladen, Änderungen und neue Artikel prüfen, Bestellung in etron eintragen und die Excel für GW herunterladen.</p>`:""}<p class="sub notgw">${p?`Für das Produkt „${esc(p.name)}“. Nach dem Anlegen wird es automatisch mit dem neuen etron-Artikel verknüpft.`:"Neue Artikel in etron anlegen: einzeln, über einen heo-Link oder für viele Artikel auf einmal aus einer Liste oder Bestellung."} Vor dem Anlegen prüft die App, ob es den Artikel in etron schon gibt.</p></div>
  ${extOld?`<div class="note bad">Für das Auslesen von heo-, Cubegolem-, Blackfire-, Asmodee-, Burst- und Pegasus-Seiten (mit Bild) braucht die Chrome-Erweiterung Version 1.58 (jetzt: ${esc(ext)}; neu in 1.58: Prüffeld mit Nachbestellregel (nur Tommy), Webshop-Haken auch bei vorhandenen Artikeln, Galerie mit grünem ✓ / rotem ✕; 1.57: Knopf „In etron anlegen“ auf kosmos.de-Produktseiten mit EK aus der Kosmos-Master-Liste; 1.55: Burst-Langtext liest nicht mehr unsere eigene Leiste; 1.54: Prüffeld zeigt den Haken „Hersteller neu in etron anlegen“, alle etron-Firmen für die Verantwortliche Person und die Galerie-Vorschau; 1.53: Knopf „In etron anlegen“ auf Pegasus-Produktseiten (b2b.pegasus.de) mit Preisen, Rabatt, Galerie und Hersteller; davor: Marktpreise für Asmodee-Spiele von Siren Games und Fantasywelt, nur lesend; Hersteller mit Adresse wird als Verantwortliche Person übernommen bzw. als Firma angelegt; Galerie-Auswahl im Prüffeld wird übernommen). <a href="download/erweiterung-1.58.zip">ZIP herunterladen</a>, den Inhalt in den Dropbox-Ordner <span class="mono">erweiterung</span> kopieren (alte Dateien ersetzen), dann in <span class="mono">chrome://extensions</span> bei der Erweiterung auf ↻ klicken und die App neu laden.</div>`:""}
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
    <label class="row" style="gap:8px"><input type="checkbox" id="art-auto" ${artAutoOn()?"checked":""}> <span><b>Direkt anlegen</b> über den Knopf auf der Lieferantenseite (gilt für diesen PC). Die App muss dafür offen und du musst angemeldet sein, auch im Hintergrund. Fehlt etwas Wichtiges, öffnet sich wie bisher die App.</span></label>
    <form class="form" id="art-f" autocomplete="off">
      <label class="wide">Name in etron<input data-af="name" value="${v("name")}" required></label>
      <label>Kategorie${f.categ==="auto"&&f.name?` <span class="muted">→ ${esc((ART.lists?.cat||[]).find(x=>String(x.id)===artAutoCateg(f.name))?.name||"keine passende gefunden")}</span>`:""}${artSel("categ",Ls.cat?[{id:"auto",name:"automatisch nach Marke"},...Ls.cat]:null,"– Standard von etron –")}${f.categ==="auto"&&f.name&&!artAutoCateg(f.name)?'<span class="bad">bitte wählen</span>':""}</label>
      <div class="row" style="gap:14px;flex-wrap:wrap;grid-column:1/-1"><label class="row" style="gap:6px"><input type="checkbox" data-af="publish" ${ART.f.publish?"checked":""}> Im Webshop veröffentlichen</label>${betaOk()?`<label class="row" style="gap:6px"><input type="checkbox" data-af="oos" ${ART.f.oos?"checked":""}> Nicht vorrätig: Verkauf fortsetzen</label>`:""}${isAdmin()?(()=>{ { const sk=String(ART.f.supplier||""); if(f.opOn===undefined||f.opSup!==sk){ const o=opDef(sk); f.opOn=o.on; f.opMin=String(o.min); f.opMax=String(o.max); f.opSup=sk; } } /* vb-v375: Vorgabe des aktuell gewählten Lieferanten (auch wenn er per Link gesetzt wird) */ return `<span class="row" style="gap:6px"><label class="row" style="gap:6px"><input type="checkbox" data-af="opOn" ${f.opOn?"checked":""}> Nachbestellregel anlegen</label> Min <input data-af="opMin" value="${esc(f.opMin??"1")}" inputmode="numeric" style="width:4em"> Max <input data-af="opMax" value="${esc(f.opMax??"1")}" inputmode="numeric" style="width:4em"> <span class="muted">(nur Tommy)</span></span>`; })():""}</div>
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
  ${p?"":`<div class="panel"><h2 class="notgw">Viele Artikel: Liste oder Bestellung</h2><h2 class="gwonly gwimp">1. Liste importieren</h2>
    <p class="muted gwonly gwimp">Die GW-Order-Pad-Excel wählen (oder die Liste mit den Einzel-EANs der Farben). Einzelne Zeilen aus der GW-Preisliste kannst du auch unten einfügen.</p>
    <p class="muted notgw">Excel/CSV-Datei, eine heo-Rechnung oder eine Blackfire-Auftragsbestätigung/-Rechnung als PDF, eine E-Rechnung als XML (ZUGFeRD/Factur-X, z. B. Asmodee), den Cubegolem.de-CSV-Export oder die Burst-Artikelliste (<a href="https://www.burstspiele.de/burst/files/Artikelliste.csv" target="_blank" rel="noopener">Artikelliste.csv</a>, bei Burst angemeldet herunterladen) wählen, oder eine Bestellung (z. B. aus der heo-Bestellbestätigung) unten hineinkopieren. Nichts wird angelegt, bevor du die Prüfliste kontrolliert und auf „Ausgewählte anlegen“ geklickt hast.</p>
    <div class="row gwimp"><input type="file" id="art-file" accept=".xlsx,.xls,.csv,.txt,.pdf,.xml"></div>
    <textarea id="art-paste" class="gwimp" rows="5" style="width:100%;margin-top:8px" placeholder="${ART.tab==="gw"?"Zeilen aus der GW-Preisliste hier einfügen (Strg+V)":"Bestellung hier einfügen (Strg+V)"}"></textarea>
    <div class="row gwimp"><button type="button" id="art-pok">Eingefügten Text einlesen</button></div>
    <div class="row notgw" style="gap:6px;margin-top:8px"><input id="art-wpnset" placeholder="Ganzes Set: WPN-Link, z. B. https://wpn.wizards.com/en/products/nauctis-the-sunken-realm" style="flex:1"><button type="button" id="art-wpnsb">Set von WPN lesen</button></div>
    <p class="muted notgw" id="art-wpnst">${ART.wpnSt||""}</p>
    <div id="art-gw" class="gwonly">${gwBoxHtml()}</div><div id="art-gwar" class="gwonly">${gwArHtml()}</div>${ART.G&&ART.tab!=="gw"?`<p class="note">Die GW-Liste (${ART.G.rows.length} Artikel) ist geladen: <a href="#gw">zum Reiter Games Workshop</a></p>`:""}
    <div id="art-ap" class="notgw">${ART.AP&&!can("preis")?`<p class="note">Asmodee-Preisliste erkannt. Den Preisabgleich darf nur, wer das Recht „Preise ändern“ hat.</p>`:artApHtml()}</div>
    <div id="art-mk" class="notgw">${artMkHtml()}</div>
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
  app.classList.toggle("gwtab",ART.tab==="gw"); app.classList.toggle("gwsimple",ART.tab==="gw"&&!ART.gwAdv); bindArtikel(); }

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
export const artLink = (id,tmpl) => { const t=Array.isArray(tmpl)?tmpl[0]:tmpl; return ART.ebase&&id?` <a href="${esc(ART.ebase)}/web#id=${t>0?+t:+id}&model=product.${t>0?"template":"product"}&view_type=form" target="_blank" rel="noopener">in etron öffnen</a>`:""; };
export const artHard = d => (d||[]).filter(x=>!x.hint), artHint = d => (d||[]).filter(x=>x.hint);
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
export async function artDupes(rows, opt){ const up=x=>String(x||"").trim().toUpperCase(); const codes=new Set(), eans=new Set();
  for(const r of rows){ if(r.code) codes.add(up(r.code)); if(r.supcode) codes.add(up(r.supcode)); if(r.ean) for(const v of gtinVars(r.ean)) eans.add(v); }
  // vb-v301: etron prüft je Aufruf höchstens 600 Nummern / 300 EANs → lange Listen (640+ Zeilen) in Teilen abfragen, sonst fehlen Dubletten
  const C=[...codes], E=[...eans], items=[], sup=[], seenI=new Set(), seenS=new Set(); for(let k=0;k<Math.max(C.length,E.length);k+=250){ const res=await etronCall("art_dupes",{codes:C.slice(k,k+250),eans:E.slice(k,k+250),herst:artMap().herst||""}); if(res.base) ART.ebase=res.base;
    for(const x of res.items||[]){ if(!seenI.has(x.id)){ seenI.add(x.id); items.push(x); } } for(const x of res.sup||[]){ const key=x.id+"|"+x.supcode+"|"+(x.herst?1:0); if(!seenS.has(key)){ seenS.add(key); sup.push(x); } } }
  const out=rows.map(r=>{ const hit=new Map(); const add=(x,why)=>{ const h=hit.get(x.id)||{...x,why:""}; h.why=h.why?h.why+", "+why:why; hit.set(x.id,h); };
    for(const x of items){ if(r.code&&up(x.code)===up(r.code)) add(x,"Art.-Nr."); else if(r.supcode&&up(x.code)===up(r.supcode)) add(x,"Art.-Nr. = Lief.-Nr."); if(r.ean&&gtinEq(x.barcode,r.ean)) add(x,"EAN"); else if(r.ean&&(x.xbc||[]).some(b=>gtinEq(b,r.ean))) add(x,"EAN (zusätzlicher Barcode)"); }
    for(const s of sup) if(r.supcode&&up(s.supcode)===up(r.supcode)) add({id:s.id,product_tmpl_id:s.product_tmpl_id,name:s.name,code:s.code||"",barcode:s.barcode||"",active:s.active,vk:s.vk??null,ekEt:s.ekEt??null},s.herst?"Herstellercode":"Lieferanten-Nr.");
    // Magic (Tommy, 29.11.): Display und Booster haben dieselbe Art.-Nr., die Commander-Decks eines Sets dieselbe SKU → nur Hinweis, keine Dublette
    return [...hit.values()].map(x=>{ if(x.active===false&&!opt?.keepArch&&!/EAN/.test(x.why)) return {...x,hint:true,arch:true,why:x.why+", aber archiviert"}; /* vb-v333 (Tommy 11.12., Naruto): archivierte Artikel (Treffer nur über Nummer, nicht EAN) nur als Hinweis, sonst blockieren sie die Neuanlage. GW-Abgleich behält sie (keepArch) */
      if(/EAN/.test(x.why)) return x;
      // gleiche Nummer, aber andere EAN (z. B. GW: DE- und EN-Ausgabe mit gleichem SS Code, Tommy 29.11.) → nur Hinweis
      if(r.ean&&x.barcode&&!gtinEq(x.barcode,r.ean)&&!(r.ssBare!=null&&!r.lang)) return {...x,hint:true,why:x.why+", aber andere EAN (z. B. andere Sprache)"};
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
/* vb-v374 (Tommy 22.12.): Kategorie nach dem Hersteller benannt (Zubehör / Ultra Pro) zuerst; dann zählt ein Spiel im Namen vor der gemerkten Hersteller-Kategorie
   (sonst bekäme ein Pokémon-Artikel von Amigo nach Bohnanza „Brettspiele LCG“) */
const artNameGame = name => { const n=artAlias(name); return ART_GAMES.some(g=>g.test(n)); };
function artCategFor(name, maker){ const k=artMakerKey(maker); if(k){ const c=artAutoCateg(maker,true); if(c) return c; } if(artNameGame(name)) return artAutoCateg(name); if(k){ const m=artCatMap()[k]; if(m&&(ART.lists?.cat||[]).some(x=>String(x.id)===m)) return m; } return artAutoCateg(name); }
// vb-v374: Füllwörter zählen nie als Treffer („Bohnanza 30 Jahre-Edition“ landete über „Edition“ bei Deckboxen)
const ART_FILL = new Set(["edition","jahre","jahres","jubiläum","jubilaeum","spiel","spiele","game","games","version","deluxe","collection","sammlung","neuware","special","limited","ausgabe","neue","neues","sonder","sonderedition","erweiterung","expansion"]);
function artAutoCateg(name,strict){ const n=" "+artAlias(name).toLowerCase()+" "; let best=null, bl=0, tie=false;
  for(const x of ART.lists?.cat||[]){ const seg=String(x.name).split("/").pop().trim().toLowerCase(); if(seg.length<4) continue; if(ART_GAMES.some(g=>g.test(x.name)&&!g.test(n))) continue; /* vb-v374: Spiel-Kategorie nur, wenn das Spiel im Namen steht (Magic-Display ≠ Pokémon / Display) */
    // ganzer Name (z. B. „ultimate guard“) oder erstes Wort (z. B. „Magic“ aus „Magic Neuware“, Tommy 29.11.)
    const w0=(seg.match(/^[a-zäöü0-9!-]{4,}/)||[""])[0]; let sc=0; if(n.includes(seg)&&!ART_FILL.has(seg)) sc=seg.length*10; else if(!strict&&w0&&!ART_FILL.has(w0)&&ART_GAMES.some(g=>g.test(seg)&&g.test(n))&&new RegExp("[^a-z]"+w0.replace(/[.*+?^${}()|[\]\\!-]/g,"\\$&")+"[^a-z]").test(n)) sc=w0.length*5+(/neuware/i.test(seg)?3:0); if(!sc) continue; /* vb-v374: erstes Wort nur noch, wenn es ein Spiel ist (Magic, Pokémon …) */
    sc+=(/zubeh/i.test(x.name)?5:0); if(sc>bl){ bl=sc; best=x; tie=false; } else if(sc===bl&&best&&String(best.id)!==String(x.id)){ const lf=y=>String(y.name).split("/").pop().trim().toLowerCase(); if(lf(best)===lf(x)){ if(String(x.name).length>String(best.name).length) best=x; } else tie=true; } }
  return best&&!tie?String(best.id):""; /* vb-v374: zwei gleich gute Treffer = nicht sicher → leer */ }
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
  const score=x=>{ const seg=String(x.name).toLowerCase().replace(/[-‐]/g,"").replace(/[^a-z0-9äöüß]+/g," ").trim(); const ws=[...new Set(seg.split(" ").filter(w=>w.length>=4).map(artSing))].filter(w=>!ART_FILL.has(w)); if(!ws.length) return -1e9; /* vb-v374: Füllwörter („Edition“) zählen nicht */ const hit=ws.filter(w=>n.includes(" "+w+" ")).length;
    return hit*10-(ws.length-hit)+(/standard/.test(seg)&&!/small|japan|mini/i.test(nm)?3:0)+(!acc&&ART_GAMES.some(g=>g.test(x.name)&&g.test(nm))?4:0); };
  /* vb-v311 (Tommy, 08.12.): Brettspiel-Kategorien (Brettspiele / <Spiel>) nur, wenn der ganze Spielname im Namen steht („Hidden Wonders“ ≠ „7 Wonders“) */
  const okBoard=x=>{ const P=String(x.name).split("/").map(z=>z.trim()); if(P.length<2||!/^brettspiel/i.test(P[0])) return true; const leaf=P[P.length-1]; if(/sleeve|abverkauf|zubeh/i.test(leaf)) return true; const ws=leaf.toLowerCase().replace(/[-‐]/g,"").replace(/[^a-z0-9äöüß]+/g," ").trim().split(" ").filter(Boolean).map(artSing); return ws.every(w=>n.includes(" "+w+" ")); };
  const T=only?null:ART_TYPES.find(([re])=>re.test(nm)); const L2=(only?L:L.filter(okGame)).filter(okBoard);
  let C=T?L2.filter(x=>T[1].test(String(x.name).split("/").pop())):L2; if(T&&!C.length) C=L2.filter(x=>T[1].test(String(x.name))); if(T&&!C.length){ if(!T[2]) return ""; C=L2; }
  let best=null, bs=T?-1e9+1:0, tie=false; for(const x of C){ const sc=score(x); if(sc>bs){ bs=sc; best=x; tie=false; } else if(sc===bs&&best&&String(best.id)!==String(x.id)) tie=true; } return best&&!tie?String(best.id):""; /* vb-v374: Gleichstand = nicht sicher → leer */ }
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
export async function artRespFor(name, maker){ if(String(maker||"").trim()){ const v=await artRespFor1("",maker); if(v) return v; } return artRespFor1(name,maker); }
async function artRespFor1(name, maker){ const k=artRespKey(name,maker); if(!k) return null; const M=artRespMap(); if(M[k.key]&&!(String(maker||"").trim()&&artRespIsSup(M[k.key].id,maker))) return M[k.key]; if(M[k.key]===null) return null;
  let items=[]; try{ items=(await etronCall("art_sup_search",{q:k.q})).items||[]; }catch(e){ return null; }
  const q=norm(k.q), hit=items.find(x=>norm(x.name).startsWith(q))||items.find(x=>norm(x.name).includes(q))||null; const v=hit?{id:hit.id,name:hit.name}:null;
  if(v){ M[k.key]=v; store("vb.respmap",JSON.stringify(M)); } return v; }
// vb-v319 (Tommy, 10.12.): Hersteller mit Adresse von der Lieferantenseite → Verantwortliche Person; fehlt die Firma in etron, wird sie angelegt
const ART_CC={deutschland:"DE",germany:"DE",österreich:"AT",oesterreich:"AT",austria:"AT",schweiz:"CH",switzerland:"CH",niederlande:"NL",netherlands:"NL",belgien:"BE",belgium:"BE",frankreich:"FR",france:"FR",italien:"IT",italy:"IT",spanien:"ES",spain:"ES",polen:"PL",poland:"PL",tschechien:"CZ",czechia:"CZ","czech republic":"CZ",dänemark:"DK",denmark:"DK",schweden:"SE",sweden:"SE",luxemburg:"LU",luxembourg:"LU",irland:"IE",ireland:"IE",finnland:"FI",finland:"FI",portugal:"PT",ungarn:"HU",hungary:"HU",slowenien:"SI",slovenia:"SI",slowakei:"SK",slovakia:"SK",kroatien:"HR",croatia:"HR",griechenland:"GR",greece:"GR",litauen:"LT",lithuania:"LT",lettland:"LV",estland:"EE",rumänien:"RO",bulgarien:"BG",norwegen:"NO",norway:"NO","vereinigtes königreich":"GB","united kingdom":"GB",uk:"GB",großbritannien:"GB",england:"GB",usa:"US","united states":"US","vereinigte staaten":"US",kanada:"CA",canada:"CA",japan:"JP",china:"CN"};
export function artCountryCode(s){ const t=String(s||"").trim(); if(/^[A-Z]{2}$/.test(t)) return t; return ART_CC[t.toLowerCase().replace(/\s+/g," ")]||""; }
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
export function artMfrObj(gm){ if(!gm||typeof gm!=="object") return null; const E=[...Object.entries(gm),...(gm.address&&typeof gm.address==="object"?Object.entries(gm.address):[])];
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
// vb-v377 (Tommy, 23.12.): von Haus aus an, für alle mit Recht „Artikel anlegen“; aus nur, wer den Haken auf diesem PC wegnimmt ("0")
export const artAutoOn = () => store("vb.autocreate")!=="0";
export async function artAutoRun(it){ const url=String(it.url||""), put=o=>extSend({type:"result_put",url,...o}).catch(()=>{});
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
    const d=artDef(), f={}; for(const k of ART_KEEP) if(d[k]!=null) f[k]=d[k]; if(!f.type) f.type="product"; if(!f.categ) f.categ="auto"; f.imgOn=true; f.publish=false; f.oos=false; /* vb-v375 (Tommy, 18./22.12.): auf Händlerseiten Webshop/Nicht vorrätig nie vorangehakt, nur was im Prüffeld angehakt wird */ ART.f=f; const firmsP=artFirmsLoad(); /* parallel zum Auslesen, vor dem Prüffeld abgewartet */
    const o=cg?{...cg.r,name:artBrandName(cg.r.name,cg.r.maker),mfrNo:cg.r.mfrNo||"",img:cg.r.img,ekNet:cg.r.ek}:await artScrape(url); if(!o.name) return open("Auf der Seite wurden keine Artikeldaten gefunden"+(o.login?" (angemeldet?)":"")+". App geöffnet.");
    for(const k of ["name","ean","supcode","desc","img","release","imgs"]) if(o[k]) f[k]=o[k]; f.mfrNo=o.mfrNo||""; f.maker=o.maker||""; f.minQty=o.minQty||""; f.note=o.note||""; f.hints=isPg(url)?artPgHints(o):isKm(url)?kmHints(o):[];
    if(o.vk!=null) f.vk=String(vkRound(o.vk)).replace(".",","); if(o.ekList!=null){ f.ekList=String(o.ekList).replace(".",","); f.disc=o.disc!=null?String(o.disc).replace(".",","):""; } else if(o.ek!=null) f.ekList=String(o.ek).replace(".",",");
    artPickFor(url); f.attrs=o.attrs||[];
    { const ap=artAutoPub(f.name,null,f.maker); if(ap) f.pub=ap; } { const ac0=artCategFor(f.name,f.maker); if(ac0) f.categ=ac0; /* Name passt zu einer Kategorie (z. B. Riftbound): vor der Vorgabe (Tommy, 30.11.) */ } if(isAmigo(url)){ const a=artAmigoCateg(f.name); f.categ=a.categ; f.pub=a.pub; } if(isAsm(url)){ f.pub=artAsmPubFix(f.pub); const ac=artAsmCateg(f.name,o.board); if(ac){ if(ac.categ){ f.categ=ac.categ; ART.f.categ=ac.categ; } if(ac.pub) f.pub=ac.pub; } f.resp=""; /* GPSR-Adresse vorhanden: erst genau suchen, sonst im Prüffeld neu anlegen (vb-v319) */ const q=o.mfrAddr?await artRespPlan(f.name,f.maker,o.mfrAddr):null; const rp=q?.resp||(q?.neu?null:await artAsmResp(o,f.name)); if(rp){ f.resp=String(rp.id); f.respName=rp.name; } else if(q?.neu){ f.respNew=q.neu; f.respSim=q.similar; } } else { const q=await artRespPlan(f.name,f.maker,o.mfrAddr); if(q.resp){ f.resp=String(q.resp.id); f.respName=q.resp.name; } else if(q.neu){ f.respNew=q.neu; f.respSim=q.similar; } if(o.mfrAddr&&!q.resp){ f.resp=""; f.respName=""; } }
    /* vb-v354: Hersteller mit Adresse auf der Seite → nie stillschweigend der Lieferant (Standardwert/Gedächtnis) */ if(o.mfrAddr&&artExt154()){ f.respReq=o.mfrAddr.name; /* vb-v355: erst ab 1.54 (vorher kam der Haken nicht im Prüffeld an) */ if(f.resp&&artRespIsSup(f.resp,o.mfrAddr.name)){ f.resp=""; f.respName=""; } }
    const dn=artDispN({...o,url}), U=artDispUnit(f.name);
    if(dn&&U==="Booster") return open(`Display mit ${dn} Boostern: bitte in der App anlegen (Booster + Display-Set). App geöffnet.`);
    if(dn&&U!=="Booster"&&(artIsAssorted(f.name)||/scene\s*box/i.test(f.name))) return open(`Sortiertes Display (${dn} ${U}s): bitte in der App die Varianten (z. B. Deck-Namen) eintragen. App geöffnet.`);
    if(!dn&&artDeckNoN(f.name)) return open(ART_DECKNON_MSG+". App geöffnet.");
    if(!dn&&artIsTcgDisplay(f.name)) return open("Display erkannt: Booster und Display-Set bitte in der App anlegen (Booster-Anzahl eintragen). App geöffnet.");
    if(it.vk){ const v0=String(it.vk).replace(".",","); if(dn) f.bVk=v0; else f.vk=v0; } if(it.pub) f.pub=String(it.pub); if(it.publish!=null) f.publish=!!it.publish; if(it.oos!=null) f.oos=!!it.oos; f.pub2=it.pub2!=null?String(it.pub2||""):artAutoPub2(f.name,f.pub);
    if(isKm(url)) kmFix(f,o,it); /* Kosmos (Tommy, 18.12.) */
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
      await put({ok:false,done:false,msg:"vergleiche mit etron"}); const uv={...vals,...artUpdNames(vals)}; const d=await etronCall("art_update",{...uv,id:h[0].id,dry:true,hasImg:!!f.img,galN:artGalN(uv),pubOffer:true,oosOffer:true,opOffer:true});
      const P={exist:{id:+h[0].id,name:h[0].name},vals,img:f.img||"",miss:[],t:Date.now(),respNew:f.respNew||null}; (ART.autoPend=ART.autoPend||{})[url]=P;
      /* vb-v319 (Tommy, 10.12.): Kategorien/GPSR mit den etron-Werten vorausfüllen; nur leere Felder bekommen den Vorschlag. Abweichungs-Haken dafür entfallen (Änderung über die Auswahl) */
      const C=d.cur||{}, hasC=!!C.categ, hasP=(C.pub||[]).length>0, hasR=!!(C.resp&&C.resp.id);
      /* vb-v355: steht der Lieferant als GPSR, die Seite nennt aber einen anderen Hersteller → ändern bzw. neu anlegen anbieten (vorangehakt) */ const badR=hasR&&!!f.respReq&&artRespIsSup(C.resp.id,f.respReq);
      if(hasR&&!badR){ P.respNew=null; f.respNew=null; f.respSim=[]; } await firmsP; const pv0=artAutoPv(vals,f); if(hasR&&!pv0.resps.some(x=>+x.id===+C.resp.id)) pv0.resps=[{id:+C.resp.id,name:C.resp.name||"ID "+C.resp.id},...pv0.resps];
      if(pv0.opOk&&C.opErr) pv0.hints=[...(pv0.hints||[]),"Nachbestellregel nicht lesbar: "+C.opErr].slice(0,4); if(pv0.opOk){ pv0.opCur=C.op||null; if(C.op) pv0.op={on:false,min:C.op.min,max:C.op.max}; else pv0.op={...pv0.op,on:false}; } /* vb-v363: vorhandene Regel anzeigen; bei vorhandenen Artikeln Haken nie vorab */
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
  return {name:vals.name,categ:String(vals.categ||""),pub:String(f.pub||""),pub2:String(f.pub2||""),publish:!!vals.publish,oos:!!vals.oos,oosOk:betaOk()&&!!artMap().oos,...(isAdmin()?{opOk:true,op:opDef(vals.supplier)}:{}),vk:vals.vk,ek:vals.ek,img:!!f.img,imgUrl:/^https:\/\//.test(String(f.img||""))?f.img:"",resp:String(vals.resp||""),maker:String(f.maker||""),resps:[...R].map(([id,name])=>({id,name})).sort((a,b)=>a.name.localeCompare(b.name,"de")).slice(0,3000),
  /* vb-v315 (Tommy, 10.12.): Galerie-Bilder im Prüffeld zeigen, falsche mit ✕ herausnehmen (wie artGalleryB64: höchstens 9) */ respNew:f.respNew?artMfrLine(f.respNew).slice(0,300):"",respSim:(f.respSim||[]).map(x=>+x.id),hints:(f.hints||[]).slice(0,4).map(String),gal:(Array.isArray(vals.imgs)?vals.imgs.slice(1,10):[]).filter(u=>/^https:\/\//.test(String(u))).map(String)}; };
// vb-v354: Hersteller mit Adresse auf der Seite, aber keine Firma gewählt und kein Haken „neu anlegen“ → nicht anlegen (vorher wurde still der Lieferant eingetragen)
const artRespMiss = (P,it) => P.vals.respReq&&!P.vals.resp&&!(it.respNew&&P.respNew)?[`Verantwortliche Person (GPSR) für „${P.vals.respReq}“ (Firma wählen oder Haken „Hersteller neu in etron anlegen“ setzen)`]:[];
const artAutoApply = (P,it) => { if(typeof it.imgData==="string"&&/^data:image\//.test(it.imgData)) P.img=it.imgData; else if(it.noImg){ P.img=""; P.vals={...P.vals,imgs:null}; } if(Array.isArray(it.galKeep)&&Array.isArray(P.vals.imgs)&&P.vals.imgs.length>1){ const keep=new Set(it.galKeep.map(String)), g=P.vals.imgs.slice(1).filter(u=>keep.has(String(u))); P.vals={...P.vals,imgs:g.length?[P.vals.imgs[0],...g]:null}; }
  /* vb-v363: Nachbestellregel aus dem Prüffeld (nur Tommy); Auswahl je Lieferant merken (Haken nur bei Neuanlage) */ if(it.op&&typeof it.op==="object"&&isAdmin()){ const o=opNorm(it.op); P.vals.op=o.on?o:null; if(!P.exist) opRemember(P.vals.supplier,o,true); } else if(P.vals) delete P.vals.op;
  if(typeof it.nameFix==="string"&&it.nameFix.trim()) P.vals.name=it.nameFix.trim().slice(0,200); if(it.publish!=null) P.vals.publish=!!it.publish; if(it.oos!=null) P.vals.oos=!!it.oos&&betaOk(); if(it.categ!=null) P.vals.categ=it.categ?String(it.categ):""; if(it.resp!=null){ P.vals.resp=it.resp?String(it.resp):""; P.vals.respName=String(Object.values(artRespMap()).find(v=>v&&+v.id===+it.resp&&v.name)?.name||(ART.firms?.items||[]).find(v=>+v.id===+it.resp)?.name||""); }
  /* Auswahl je Hersteller merken (Tommy, 08.12.) */ const mk=P.vals.maker; if(mk){ if(P.vals.categ) artCatRemember(mk,P.vals.categ); if(P.vals.resp) artRespRemember("",mk,P.vals.resp,P.vals.respName,P.vals.supplier); } if(it.pub!=null||it.pub2!=null){ const c=String(P.vals.pub||"").split(","), p1=it.pub!=null?String(it.pub||""):c[0]||"", p2=it.pub2!=null?String(it.pub2||""):c[1]||""; P.vals.pub=[p1,p2].filter(Boolean).filter((x,i,a)=>a.indexOf(x)===i).join(","); } };
// Vorhandenen Artikel von der Händlerseite aus ergänzen: nur die angehakten Punkte (it.pick); geänderte Kategorie/Webshop/GPSR gelten als angehakt
async function artAutoUpdate(url,P,it,put){ const v=P.vals; try{ await put({ok:false,done:false,msg:"übernehme"});
    const pick=new Set((Array.isArray(it.pick)?it.pick:[]).map(String)); if(artGalN(v)<1) pick.delete("gal"); /* alle Galerie-Bilder abgewählt: Galerie in etron nicht anfassen */ const uv={...v,...artUpdNames(v)};
    const img=pick.has("img")&&P.img?await artImage(P.img):null, gallery=pick.has("gal")?await artGalleryB64(v.imgs):[];
    const d=await etronCall("art_update",{...uv,id:P.exist.id,pick:[...pick],pubOffer:true,oosOffer:true,hasImg:!!P.img,...(img?{image:img}:{}),...(gallery.length?{gallery}:{})});
    /* vb-v316: Grund nennen statt nur „Bild: nicht ladbar“ */ const sk=(d.skip||[]).map(x=>/^Bild: nicht ladbar$/.test(x)&&ART.imgErr?"Bild: "+ART.imgErr:x);
    return put({ok:true,msg:`✓ „${P.exist.name}“ ergänzt: ${d.changes?.join(", ")||"nichts geändert"}${sk.length?` (nicht: ${sk.join(" · ")})`:""}.`,link:d.link||""}); }
  catch(e){ return put({ok:false,msg:"Fehler beim Ergänzen: "+String(e.message||e).slice(0,200)}); } }
async function artAutoCreate(url,P,put){ const {vals,miss}=P; try{
    await put({ok:false,done:false,msg:"lege an"}); const img=P.img?await artImage(P.img):null; const res=await artCreate(vals,img);
    if(!res.id) return put({ok:false,msg:"etron hat keine Artikel-ID zurückgegeben. Bitte in etron prüfen, nicht nochmal klicken."});
    dlog("INFO",`Direkt angelegt: ID ${res.id}`);
    const vt=vals.vk!=null&&vals.ek!=null?(()=>{ const net=vals.vk/1.2, m=net-vals.ek; return `, Marge ${String(r2(m)).replace(".",",")} € (${Math.round(m/net*100)} %)`; })():"";
    const cn=(ART.lists?.cat||[]).find(x=>String(x.id)===String(vals.categ))?.name||"", pn=String(vals.pub||"").split(",").map(id=>(ART.lists?.pub||[]).find(x=>String(x.id)===id)?.name).filter(Boolean).join(" + ");
    return put({ok:true,msg:`✓ In etron angelegt: „${vals.name}“ (ID ${res.id}${res.code?", Art.-Nr. "+res.code:""}), VK ${String(vals.vk).replace(".",",")} €${vt}${img?`, mit Bild${res.galN?` + ${res.galN} Galeriebilder`:""}`:P.img?`, ohne Bild (${ART.imgErr||"nicht ladbar"})`:", ohne Bild (keins auf der Seite gefunden)"}${cn?", Kategorie "+cn:""}${P.respMade?`, Verantwortliche Person „${P.respMade.name}“${P.respMade.existed?"":" (als Firma neu angelegt)"}`:""}${pn?", Webshop "+pn:", ohne Webshop-Kategorie"}${vals.publish?", veröffentlicht":", nicht veröffentlicht"}${vals.oos?", Verkauf auch wenn nicht vorrätig":""}${res.opMsg?", "+res.opMsg:""}${miss.length?". Ohne: "+miss.join(", "):""}.${artAttrNote(res)}`,link:res.link||""}); }
  catch(e){ return put({ok:false,msg:"Fehler: "+String(e.message||e).slice(0,200)+" Bitte in etron prüfen, ob der Artikel trotzdem angelegt wurde."}); } }
// Blackfire-Suche (Erweiterung 1.13): erst EAN, dann Lieferanten-Nr.; Treffer mit passender EAN/Nr. bevorzugen
async function artBfFind(r){ const ext=String(S.extOk||""); if(ext&&ext!=="true"&&!/^1\.(1[3-9]|[2-9]\d)/.test(ext)) throw new Error("Für die Blackfire-Suche braucht es Erweiterung 1.13.");
  const cache=(ART.bfQ=ART.bfQ||{}), base=location.hostname==="localhost"?"http://127.0.0.1:8792/bf/":"";
  const ask=async q=>{ if(cache[q]) return cache[q]; const o=await extSend({type:"bffind",q,base}); if(o?.error) throw new Error(o.error); if(o?.login) throw new Error("Bei Blackfire nicht angemeldet. Bitte in Chrome bei blackfire.eu einloggen und nochmal klicken."); return cache[q]=o; };
  for(const q of [r.ean,r.supcode].filter(Boolean)){ const o=await ask(String(q)); const H=o.hits||[]; if(!H.length) continue;
    const hit=H.find(h=>h.no===String(q)||new RegExp("\\b"+String(q).replace(/[^A-Za-z0-9-]/g,"")+"\\b","i").test(h.info))||(H.length===1?H[0]:null); if(hit) return hit.url; }
  return ""; }
// Attribute nach dem Anlegen: gesetzt / fehlende Werte (nur Hinweis, Tommy 30.11.)
const artAttrNote = r => (r&&r.tcgMsg?` ${r.tcgMsg}.`:"")+(r&&r.bcMsg?` ${r.bcMsg}.`:"")+(r&&r.attrSet?` Attribute gesetzt: ${r.attrSet}.`:"")+(r&&r.attrMiss&&r.attrMiss.length?` Nicht gesetzt (bitte in etron ergänzen): ${r.attrMiss.join("; ")}.`:"");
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
export function artPubGuess(url,name){ name=String(name||""); if(isKm(url)){ const b=(ART.lists?.pub||[]).find(x=>/^brettspiele$/i.test(String(x.name||"").trim())); if(b) return String(b.id); } let p=artAutoPub(name); if(isAmigo(url)) return artAmigoCateg(name).pub; if(isAsm(url)){ p=artAsmPubFix(p); if(!ART_TYPES.some(([re])=>re.test(name))){ const a=artAsmCateg(name,true); if(a&&a.pub) p=a.pub; } } return p; }
// vb-v374 (Tommy 22.12.: „Amigo ist Pokemon oder brettspiele“, „Wenn PKM im Namen ist ist es Pokemon“): Pokémon → nur Pokémon-Kategorien (nach Artart, sonst leer), alles andere Brettspiele LCG / Webshop Brettspiele
const artBrettLcg = () => { const L=ART.lists?.cat||[]; return L.find(x=>/brettspiele lcg\s*\/\s*brettspiele lcg$/i.test(String(x.name||"")))||L.find(x=>/brettspiele\s*lcg/i.test(x.name)); }; /* wie kmFix: Unterkategorie „Brettspiele LCG / Brettspiele LCG“ */
function artAmigoCateg(name){ name=String(name||""); if(/pok[eé]mon|\bPKM\b/i.test(name)){ const nm=(L,id)=>String((L||[]).find(x=>String(x.id)===String(id))?.name||""), c=artAutoCateg(name), p=artAutoPub(name);
    return {categ:/pok[eé]mon/i.test(nm(ART.lists?.cat,c))?c:"",pub:/pok[eé]mon/i.test(nm(ART.lists?.pub,p))?p:""}; }
  const c=artBrettLcg(), p=(ART.lists?.pub||[]).find(x=>/^\s*brettspiele\s*$/i.test(String(x.name).split("/").pop()))||(ART.lists?.pub||[]).find(x=>/^\s*brettspiel/i.test(x.name)); return {categ:c?String(c.id):"",pub:p?String(p.id):""}; }
function artAsmCateg(name,board){ if(!board||ART_GAMES.some(g=>!g.test("games workshop")&&g.test(String(name||"")))) return null; const c=artBrettLcg(), p=(ART.lists?.pub||[]).find(x=>/^\s*brettspiele\s*$/i.test(String(x.name).split("/").pop()))||(ART.lists?.pub||[]).find(x=>/brettspiel/i.test(x.name));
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
export function artMissing(v, hasImg){ return [!v.name&&"Name",!v.categ&&"Produktkategorie",artMap().pub&&!v.pub&&"Onlineshop-Kategorie",!v.ean&&!artNoEan(v.name)&&"EAN",!v.supplier&&"Lieferant",!v.supcode&&"Lieferanten-Nr.",
  v.vk==null&&"Verkaufspreis",v.ek==null&&v.ekList==null&&"Einkaufspreis",!v.tax&&"Steuer",!hasImg&&"Bild",!v.desc&&"Langtext",String(v.name||"").length>100&&`Name zu lang (${String(v.name).length}/100 Zeichen, Anybill)`].filter(Boolean); }
function artVals(f){ const vk=priceOf(f.vk), ekList=priceOf(f.ekList), disc=priceOf(f.disc); let ek=priceOf(f.ek); if(ek==null&&ekList!=null) ek=r2(ekList*(1-(disc||0)/100));
  return { ...(parseInt(f.minQty,10)>1?{minQty:parseInt(f.minQty,10)}:{}), ...(f.note?{note:String(f.note).slice(0,300)}:{}), ...(f.imgOn!==false&&Array.isArray(f.imgs)&&f.imgs.length>1?{imgs:f.imgs.slice(0,12)}:{}), name:String(f.name||"").trim(), code:String(f.code||"").trim(), ean:String(f.ean||"").replace(/\D/g,""), supcode:String(f.supcode||"").trim(), mfr:String(f.mfrNo||"").trim(), vk, ek, ekList, disc, desc:String(f.desc||"").trim(),
  ...(f.opOn===true&&isAdmin()?{op:opNorm({on:true,min:f.opMin,max:f.opMax})}:{}),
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
    ek:vals.ek!=null?r2(vals.ek/n):null, vk:priceOf(o.vk)??(vals.vk!=null?vkRound(r2(vals.vk/n)):null), supplier:vals.supplier||"", op:null /* vb-v363: Regel nur am angelegten Artikel selbst */ };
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
export const artRowVals = r => ({...artVals({}),pub:[r.pub,r.pub2].filter(Boolean).join(","),deName:r.deName||"",deField:r.deField||"",categ:r.categ||"",name:r.name,code:r.code||"",ean:r.ean||"",supcode:r.supcode||"",mfr:r.mfrNo||"",vk:r.vk??null,ek:r.ek??null,ekList:r.ekList??null,disc:r.disc??null,desc:r.desc||"",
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
  app.querySelectorAll("[data-af]").forEach(el=>{ const k=el.dataset.af; const set=()=>{ f[k]=el.type==="checkbox"?el.checked:el.value; if(k==="supplier"&&isAdmin()&&f.opSup!==String(f.supplier||"")){ f.opOn=undefined; setTimeout(()=>render(),0); } /* vb-v375: Regel-Vorgabe des neuen Lieferanten laden */ if(ART_KEEP.includes(k)) artDefSave({[k]:f[k]}); if(k==="bOn") return render(); if(k==="vars"&&el.dataset.vr!=="1"){ el.dataset.vr="1"; el.addEventListener("change",()=>render()); } if(["code","ean","supcode"].includes(k)){ ART.dup=null; ART.force=false; const d=$("#art-dup"); if(d) d.innerHTML=""; const g=$("#art-go"); if(g) g.textContent="In etron anlegen"; } };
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
  $("#art-clr").onclick=()=>{ const keep={}; for(const k of [...ART_KEEP,"app","game",...(ART.L?.rows?.length||ART.G?.rows?.length?["supplier"]:[])]) keep[k]=f[k]; /* vb-v374: Lieferant bleibt nur, solange eine Liste geladen ist */ ART.f=keep; ART.dup=null; ART.force=false; ART.res=""; ART.scrSt=""; ART.wpn=null; ART.setRef=""; const p=S.products[ART.pid]; if(p) Object.assign(ART.f,{name:p.name,code:p.articleNo||""}); render(); };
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
      /* vb-v374: nichts vom vorherigen Artikel stehen lassen */ ART.f.supplier=""; f.resp=""; f.respName=""; f.imgRepl=false; f.pub2=""; f.pos=""; f.categNo=false;
      artPickFor(url); if(!ART.f.supplier) toast("Lieferant nicht in der Auswahl gefunden, bitte oben auswählen.",6000); /* vb-v374: alle Lieferanten über artPickFor (vorher fiel Amigo auf heo) */
      { const ap=artAutoPub(f.name); f.pub=ap||""; ART.pubAuto=ap||""; f.categ=artAutoCateg(f.name)?"auto":""; if(amigo){ const a=artAmigoCateg(f.name); f.categ=a.categ; f.categNo=!a.categ; f.pub=a.pub; ART.pubAuto=a.pub; } }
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
    const miss=artMissing(vals, !!(f.img&&f.imgOn)); if(miss.includes("Lieferant")){ ART.res=`<div class="note bad"><b>Bitte den Lieferanten wählen</b> (wird nicht mehr vom letzten Artikel übernommen).</div>`; return render(); }
    if(miss.length&&ART.catWarn!==miss.join()){ ART.catWarn=miss.join(); ART.res=`<div class="note bad"><b>Achtung, es fehlt:</b> ${esc(miss.join(", "))}${!vals.categ&&ART.f.categ==="auto"?" (zur Marke wurde keine Kategorie gefunden)":""}.<br>Bitte ergänzen oder noch einmal auf „In etron anlegen“ klicken, um trotzdem anzulegen.</div>`; return render(); }
    ART.busy=true; const go=$("#art-go"); go.disabled=true; const out=$("#art-res"); out.textContent="… prüfe, ob es den Artikel in etron schon gibt";
    try{
      if(!ART.force){ const [d]=await artDupes([vals]); ART.dup=d; ART.upd=null; if(artHard(d).length){ ART.force=true; ART.res=""; ART.busy=false; return render(); } }
      if(isAdmin()&&f.opOn!==undefined) opRemember(vals.supplier,{on:!!f.opOn,min:f.opMin,max:f.opMax},true); /* vb-v363: auch bei Varianten (jede bekommt ihre Regel) */
      out.textContent="… lege in etron an"; const img=f.img&&f.imgOn?await artImage(f.img):null;
      const VL=split?artVarList(f):[]; if(VL.length){ const made=[]; for(const [i,x] of VL.entries()){ out.textContent=`… lege Variante ${i+1} von ${VL.length} an`; const rv=await artCreate({...vals,name:artVarName(vals.name,x),ean:""},img); if(!rv.id) throw new Error(`Variante „${x}“: keine Artikel-ID von etron. Bitte in etron prüfen.`); made.push({...rv,name:artVarName(vals.name,x)}); }
        ART.res=`<p class="ok">✓ ${made.length} Varianten in etron angelegt: ${made.map(m=>`<a href="${esc(m.link||"")}" target="_blank" rel="noopener">${esc(m.name)}</a> (ID ${m.id}${m.code?", "+esc(m.code):""})`).join(" · ")}${img?", mit Bild":""}.</p>`; dlog("INFO",`${made.length} Varianten in etron angelegt`);
        const keep={}; for(const k of [...ART_KEEP,"app","game",...(ART.L?.rows?.length||ART.G?.rows?.length?["supplier"]:[])]) keep[k]=f[k]; /* vb-v374: Lieferant bleibt nur, solange eine Liste geladen ist */ ART.f=keep; ART.dup=null; ART.force=false; ART.catWarn=null; ART.busy=false; return render(); }
      const r=await artCreate(vals,img); if(!r.id) throw new Error("etron hat den Artikel angelegt (Vorlage "+r.tmpl+"), aber keine Artikel-ID zurückgegeben. Bitte in etron prüfen.");
      let note=""; const p=S.products[ART.pid];
      if(p){ await write("products",p.id,{etronArtId:String(r.id),...(r.code?{articleNo:r.code}:{}),...(vals.vk!=null?{etronPrice:vals.vk,...(p.price==null?{price:vals.vk}:{})}:{})}); note=` Das Produkt „${esc(p.name)}“ ist jetzt damit verknüpft.`; }
      else if(f.app){ const a=await artAppProduct(vals.name,r,vals.vk,{release:String(f.release||"").trim()}); note=` <a href="#produkt-${esc(a.id)}">${esc(a.note)}</a>.`; }
      if(f.dispN&&f.bOn&&!split){ out.textContent="… lege Booster und Set an"; note+=await artBoosterSet(vals,r,img); }
      ART.res=`<p class="ok">✓ In etron angelegt: <a href="${esc(r.link||"")}" target="_blank" rel="noopener">„${esc(vals.name)}“ in etron öffnen</a> (Artikel-ID ${r.id}${r.code?", Art.-Nr. "+esc(r.code):""}${img?", mit Bild":f.img&&f.imgOn?", "+esc(ART.imgErr||"Bild nicht ladbar"):", kein Bild auf der Lieferanten-Seite gefunden"}${r.opMsg?", "+esc(r.opMsg):""}).${esc(artAttrNote(r))}${note}${artPreBtn(r.id,r.code,vals.name,vals.vk,f.release)}</p>`;
      dlog("INFO",`Artikel in etron angelegt: ID ${r.id}, Vorlage ${r.tmpl}`);
      const keep={}; for(const k of [...ART_KEEP,"app","game",...(ART.L?.rows?.length||ART.G?.rows?.length?["supplier"]:[])]) keep[k]=f[k]; /* vb-v374: Lieferant bleibt nur, solange eine Liste geladen ist */ ART.f=keep; ART.dup=null; ART.force=false; ART.catWarn=null; }
    catch(e){ ART.res=`<p class="bad">✗ ${esc(e.message||e)}</p>`; }
    ART.busy=false; render(); };
  const fl=$("#art-file"); if(fl) fl.onchange=async e=>{ const file=e.target.files[0]; if(!file) return; try{ let rows;
      if(/\.xml$/i.test(file.name)){ const t=artXmlRows(await file.text()); if(!t) return toast("In dieser XML-Datei wurden keine Rechnungszeilen erkannt (erwartet: E-Rechnung ZUGFeRD/Factur-X).",7000); if(t.free) toast(`${t.free} Zeile(n) zu 0 € (Muster) sind nicht ausgewählt bzw. als Muster vermerkt.`,6000); return artListSet(t.rows,t.kind,file.name); }
      if(/\.pdf$/i.test(file.name)){ const t=artTextRows((await pdfLines(await file.arrayBuffer())).join("\n")); if(!t) return toast("In diesem PDF wurden keine Rechnungs- oder Bestellzeilen erkannt."); return artListSet(t.rows,t.kind,file.name); }
      if(/\.(csv|txt)$/i.test(file.name)) rows=parseCsv(await file.text()); else { await loadXlsx(); const wb=XLSX.read(await file.arrayBuffer(),{type:"array",cellDates:true});
        // GW-Liste mit Einzel-EANs für Farben/Sprays/Pinsel (Tommy, 29.11.): wird auf diesem PC gemerkt und bei jeder GW-Liste verwendet
        const em=artGwEanMapRead(wb); if(em){ store("vb.gwean",JSON.stringify(em.map)); gwEanShare(em.map); let n=0; if(ART.G) for(const r of ART.G.rows){ const e=artGwEanFor(r,em.map); if(e&&r.ean!==e){ r.ean=e; r.checked=false; n++; } } if(ART.G&&n){ ART.G.checked=false; ART.G.compared=false; }
          toast(`${em.n} Einzel-EANs gespeichert${ART.G?`, ${n} Artikel der GW-Liste damit ergänzt. Bitte nochmal „Mit etron abgleichen“.`:". Sie werden bei der nächsten GW-Liste verwendet."}`,8000); render(); return; }
        { const mk=mkParseWb(wb); if(mk) return mkImport(mk,file.name); } /* Kosmos-Master: Blatt „Datenbank“ muss nicht das erste sein */
        rows=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{header:1,defval:"",raw:true}); const ws0=wb.Sheets[wb.SheetNames[0]]; if(ws0&&ws0["!ref"]){ const R0=XLSX.utils.decode_range(ws0["!ref"]).s; rows.xlsx={buf:await file.arrayBuffer(),r0:R0.r,c0:R0.c}; } }
      { const mk=mkParse(rows); if(mk) return mkImport(mk,file.name); } /* Artikelmaster Kosmos (Tommy, 09.12.) */
      { const cg=cgParse(rows); if(cg) return cgLoad(cg.rows,file.name,!!ART.L?.cg); }
      { const bs=bsParse(rows); if(bs) return bsOpen(bs,file.name); } /* Burst-Artikelliste (Tommy, 08.12.) */
      const ap=artApParse(rows); if(ap){ ART.AP={src:file.name,...ap,all:false}; if(!artPickSup(/asmodee/i)) toast("Bitte oben den Lieferanten Asmodee wählen."); render(); setTimeout(()=>$("#art-ap")?.scrollIntoView({block:"start"}),50); return; }
      const gw=artGwParse(rows); if(gw&&gw.rows.length){ gwOneReset(); gwLoad(gw,file.name,rows.xlsx||null); if(location.hash!=="#gw"){ location.hash="#gw"; } else render(); if(rows.xlsx) gwWkStart({neu:true}); return; }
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
  bindArtList(); bindGw(); bindGwAr(); bindAp(); bindBs(); bindMkt(); bindMk(); }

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
// vb-v370 (Tommy, 18.12.): E-Rechnung als XML (ZUGFeRD/Factur-X, UN/CEFACT CII), z. B. Asmodee-Sammelrechnung 2027-118217.
// Je Zeile: GlobalID = EAN, SellerAssignedID = Lieferanten-Nr., Name + Description (Zusatz „(Einzelszenario)“ bzw. Rest eines gekürzten Namens), NetPrice = Nettopreis nach Rabatt, BilledQuantity.
// Gleiche Lief.-Nr. mehrfach → eine Zeile (Mengen addiert, Preise je Zeile gemerkt). 0-€-Zeilen = Muster (Tommy): zählen mit, werden aber nicht als Preis gewertet.
export function artXmlRows(text){ let doc; try{ doc=new DOMParser().parseFromString(String(text||""),"application/xml"); }catch(e){ return null; } if(!doc||doc.getElementsByTagName("parsererror").length) return null;
  const all=(el,n)=>[...el.getElementsByTagNameNS("*",n)], one=(el,n)=>all(el,n)[0]||null, txt=(el,n)=>String(one(el,n)?.textContent||"").replace(/\s+/g," ").trim(), num=x=>{ const v=parseFloat(String(x||"").replace(",",".")); return isFinite(v)?v:null; };
  const items=all(doc,"IncludedSupplyChainTradeLineItem"); if(!items.length) return null;
  const seller=(()=>{ const sp=one(doc,"SellerTradeParty"); return sp?[...sp.children].find(c=>c.localName==="Name")?.textContent?.trim()||"":""; })(), asm=/asmodee/i.test(seller), by=new Map(), out=[]; let free=0;
  for(const it of items){ const prod=one(it,"SpecifiedTradeProduct"); if(!prod) continue; const ean=txt(prod,"GlobalID").replace(/\D/g,""), sup=txt(prod,"SellerAssignedID").toUpperCase(), nm=[txt(prod,"Name"),txt(prod,"Description")].filter(Boolean).join(" ");
    const np=one(it,"NetPriceProductTradePrice"), p=np?num(txt(np,"ChargeAmount")):null, bq=np?num(txt(np,"BasisQuantity"))||1:1, qty=num(txt(it,"BilledQuantity"))||0, unit=p!=null?p/bq:null;
    if(!sup&&!ean&&!nm) continue; const k=sup||ean||nm; let r=by.get(k);
    if(!r){ r={supcode:sup,mfrNo:asm?sup:"",name:nm,ean,qty:0,inv:[],free:0}; by.set(k,r); out.push(r); } else { if(!r.ean&&ean) r.ean=ean; if(nm.length>r.name.length) r.name=nm; }
    r.qty+=qty; if(unit==null) continue; if(unit>=0&&unit<0.005){ r.free+=qty; free++; } else if(unit>0) r.inv.push({qty,p:Math.round(unit*10000)/10000}); }
  for(const r of out){ r.qty=Math.round(r.qty*1000)/1000; /* Fable-Review: EK NICHT aus der Rechnung (enthält VE-Rabatt), kommt von der Lieferantenseite; ohne Seite bleibt er leer */
    if(!r.inv.length&&r.free){ r.on=false; r.st='<span class="muted">0 € (Muster), nicht ausgewählt</span> '; } else if(r.free) r.freeNote=`davon ${r.free} Stk. Muster (0 €)`; if(!r.free) delete r.free; if(!asm) delete r.mfrNo; if(!asm&&r.inv.length){ const q=r.inv.reduce((a,x)=>a+x.qty,0); r.ek=r2(r.inv.reduce((a,x)=>a+x.qty*x.p,0)/q); } /* andere Lieferanten: kein Seitenabgleich → Rechnungspreis als EK-Vorschlag */ }
  return out.length?{rows:out,kind:asm?"Asmodee-Rechnung":"E-Rechnung"+(seller?" "+seller:""),free}:null; }
// Rechnungspreis vs. aktueller Lieferanten-EK (Tommy, 18.12.): „sollten ident sein, sonst alter Preis vor der Preiserhöhung“ → nur Hinweis, EK bleibt der aktuelle
function artInvHint(r){ if(!r.inv?.length) return ""; const inv=r.inv.map(x=>(r.inv.length>1?x.qty+"× ":"")+fmtPrice(x.p)).map(esc).join(" · ");
  if(r.ek==null||!r.asm) return `<br><span class="muted">Rechnung ${inv}${r.asm===undefined&&ART.L?.asm?", EK kommt von der Asmodee-Seite":""}</span>`;
  /* Asmodee: VE-Rabatt +3 % steht nur auf der Rechnung (siehe artAsmParse) → auch das gilt als gleich */ const ve=r.ekList!=null?r2(r.ekList*(1-((r.disc||0)+3)/100)):null, same=x=>Math.abs(x.p-r.ek)<=0.0105||(ve!=null&&Math.abs(x.p-ve)<=0.0105);
  if(r.inv.every(same)) return `<br><span class="muted">Rechnung ${inv}${r.inv.some(x=>Math.abs(x.p-r.ek)>0.0105)?" (mit VE-Rabatt)":""}</span>`;
  return `<br><span class="bad" title="Der EK in etron wird nicht nach der Rechnung geändert.">Rechnung ${inv} ≠ jetzt ${esc(fmtPrice(r.ek))} (alter Preis vor der Preiserhöhung?)</span>`; }
// vb-v372 (Tommy 18.12.): Schild NEU / vorhanden und VK/EK/Marge in der Liste („Überblick, was neu ist“)
function artNewPill(r){ if(!ART.L?.checked||r.done) return ""; const h=artHard(r.dup)[0]; return h?`<span class="pill" style="background:var(--grey-soft);margin-right:6px" title="${esc(h.name)} (ID ${h.id})">vorhanden</span>`:`<span class="pill" style="background:var(--ok-soft);color:var(--ok);margin-right:6px">NEU</span>`; }
function artRowMarge(r){ const n=artPackN(r.name), rek=r.ek!=null&&n>1?r2(r.ek/n):r.ek; /* Pack-Zeilen: EK der Zeile ÷ N, VK pro Stück */ const h=artHard(r.dup)[0], vk=r.vk??h?.vk??null, ek=rek??h?.ekEt??null, P=x=>esc(fmtPrice(x)), out=[];
  if(h){ if(h.vk!=null) out.push(`<span class="muted">etron: ${P(h.vk)}</span>`); if(h.ekEt!=null&&rek!=null&&Math.abs(h.ekEt-rek)>0.005) out.push(`<span class="muted">EK etron ${P(h.ekEt)} → neu ${P(rek)}</span>`); }
  if(vk!=null&&ek!=null&&vk>0){ const net=vk/1.2, m=net-ek; out.push(`<span class="${m<0?"bad":"ok"}">Marge ${esc(String(r2(m)).replace(".",","))} € (${Math.round(m/net*100)} %)</span>`); }
  return out.length?"<br>"+out.join("<br>"):""; }
// vb-v370: EAN-13 mit führender 0 = 12-stellige UPC (etron speichert US-Artikel oft ohne 0)
const gtinS = x => { const t=String(x||"").trim(); return /^\d+$/.test(t)?t.replace(/^0+/,""):""; };
const gtinEq = (a,b) => !!gtinS(a)&&gtinS(a)===gtinS(b);
const gtinVars = e => { const s=gtinS(e); if(!s) return []; return [...new Set([String(e),s,s.length<13?s.padStart(13,"0"):s,s.length<12?s.padStart(12,"0"):s])].filter(x=>/^\d{8,14}$/.test(x)); };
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
export function artGwParse(rows){ const hi=rows.slice(0,15).findIndex(r=>r.some(c=>/^ss code$/i.test(String(c||"").trim()))&&r.some(c=>/^qty in pack$/i.test(String(c||"").trim()))); if(hi<0) return null;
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
// Farben, Sprays, Pinsel (Qty in Pack > 1): die Preisliste kennt nur den Barcode der Packung → bei vorhandenen Artikeln nie eine EAN-Änderung vorschlagen (Tommy, 30.12.)
export const gwPackRow = r => (+r.qty||1)>1||!!r.eanVE;
export const artGwEanFor = (r, map) => { if(!map||!(r.qty>1||r.eanVE)) return ""; const dg=v=>String(v??"").replace(/\D/g,""); return map[dg(r.pcode)]||map[dg(r.eanVE)]||""; };
export const artGwEanStored = () => { if(ART.gwEanDb) return ART.gwEanDb; try{ return JSON.parse(store("vb.gwean")||"null"); }catch(e){ return null; } };
// Einzel-EANs für alle PCs (Dropbox gw-einzel-eans.json)
const GWEAN_FILE="gw-einzel-eans.json";
export async function gwEanLoad(){ try{ const r=await S.provider.read(GWEAN_FILE); if(r?.data?.map){ ART.gwEanDb=r.data.map; return true; } }catch(e){ dlog("WARN","GW-Einzel-EANs: "+(e.message||e)); return null; } return false; }
export async function gwEanShare(map){ ART.gwEanDb=map; try{ const c=await S.provider.read(GWEAN_FILE); await S.provider.write(GWEAN_FILE,{v:1,at:Date.now(),map},c?.rev); return true; }catch(e){ toast("Einzel-EANs nur auf diesem PC gespeichert: "+(e.message||e),7000); return false; } }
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
export const artGwMarge = r => r.vk&&r.ek!=null?1-r.ek/(r.vk/(r.book?1.1:1.2)):null;
export function gwLoad(gw,src,xlsx){ ART.G={src,xlsx,ordCol:gw.ordCol,rows:gw.rows,prices:gw.prices,names:false,minMode:"mod1",paintMin:gwPaintMin(),vkCol:gw.prices.includes("GMR")?"GMR":gw.prices[0],ekCol:gw.prices.includes("EUD")?"EUD":gw.prices[1]||gw.prices[0]}; artGwApply(); if(!artPickSup(/games\s*workshop/i)&&ART.lists?.sup) toast("Bitte oben den Lieferanten Games Workshop wählen (für die Einkaufszeile)."); }
export async function gwReadXlsx(blob){ await loadXlsx(); const buf=await blob.arrayBuffer(), wb=XLSX.read(buf,{type:"array",cellDates:true}), ws=wb.Sheets[wb.SheetNames[0]], rows=XLSX.utils.sheet_to_json(ws,{header:1,defval:"",raw:true}), R0=XLSX.utils.decode_range(ws["!ref"]||"A1").s; const gw=artGwParse(rows); return gw&&gw.rows.length?{gw,xlsx:{buf,r0:R0.r,c0:R0.c}}:null; }
function artGwApply(){ const G=ART.G; if(!G) return; for(const r of G.rows){ const vk=r.pr[G.vkCol], ekp=r.pr[G.ekCol]; r.vk=vk?r2(vk):null; r.ek=ekp?r2(ekp/r.qty):null; r.book=artGwBook(r); } }
export function gwBoxHtml(){ const w=ART.tab==="gw"?gwAskHtml()+gwWkHtml():""; if(!ART.G) return w; if(!w) return artGwHtml();
  return w+`<details class="gwsec" id="gw-adv" ${ART.gwAdv?"open":""}><summary><b>Einzelne Schritte und Einstellungen</b> <span class="muted">(Module, Farben, Bilder, wie bisher)</span></summary>${ART.gwAdv?artGwHtml():""}</details>`; }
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
      <label>Mindestbestand <select id="gw-minm"><option value="mod1" ${G.minMode==="mod1"?"selected":""}>Module-Artikel = 1 (Farben ab 2), ohne Modul: Regel archivieren</option><option value="mod" ${G.minMode==="mod"?"selected":""}>Module-Artikel = Qty in Pack, ohne Modul: archivieren</option><option value="all" ${G.minMode==="all"?"selected":""}>alle = Qty in Pack</option><option value="" ${!G.minMode?"selected":""}>nicht ändern</option></select></label>
      ${G.minMode?`<label class="row" style="gap:6px"><input type="checkbox" id="gw-air" ${artGwAirOn()?"checked":""}> Air-Farben einbeziehen <span class="muted">(aus: Air bekommt keinen Mindestbestand, Regel wird archiviert)</span></label>`:""}
      ${(()=>{ const M=gwNoMinRaw(), ks=Object.keys(M); return `<details class="gwsec" style="flex-basis:100%"><summary>Nie Mindestbestand: <b>${ks.length}</b> Artikel <span class="muted">(für diese legt die App nie eine Nachbestellregel an, gilt auf allen PCs)</span></summary>${ks.length?`<div class="tablebox scroll" style="max-height:40vh"><table><thead><tr><th>SS Code</th><th>Artikel</th><th></th></tr></thead><tbody>${ks.sort((a,b)=>String(M[a].ss).localeCompare(String(M[b].ss))).map(k=>`<tr><td class="mono">${esc(M[k].ss||"")}</td><td>${esc(M[k].name||"")}${artLink(+k)}</td><td><button type="button" class="sm" data-gwnmdel="${esc(k)}">entfernen</button></td></tr>`).join("")}</tbody></table></div>`:`<p class="muted">Noch leer. Nach „Preise vergleichen“ kannst du Artikel ohne Regel hier eintragen.</p>`}</details>`; })()}
      ${G.minMode==="mod1"?`<label>Farben (Paint) Mindestbestand <input id="gw-pmin" value="${esc(String(G.paintMin||2))}" inputmode="numeric" style="width:4em"></label>`:""}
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
// vb-v358 (Tommy, 16.12.): Order-Werte von Hand bleiben beim Neuladen (localStorage vb.gwordman, Schlüssel SS Code|EAN, ab vb-v359 10 Tage gültig).
// „Bestellung aus etron holen“ setzt sie nicht mehr zurück; ↺ je Zeile oder „Handwerte zurücksetzen“, nach „In etron eintragen“ fallen die eingetragenen weg.
export const GWMAN_K="vb.gwordman", GWMAN_MS=10*864e5, /* vb-v359: 10 Tage (Tommy) */ gwManKey = r => String(r.ss||"")+"|"+String(r.ean||"");
function gwManAll(){ let o={}; try{ o=JSON.parse(store(GWMAN_K)||"{}")||{}; }catch(e){ o={}; } const lim=Date.now()-GWMAN_MS; let ch=false; for(const k of Object.keys(o)) if(!(o[k]&&o[k].at>lim&&Number.isFinite(o[k].v))){ delete o[k]; ch=true; } if(ch) store(GWMAN_K,JSON.stringify(o)); return o; }
export function gwManSet(keys,v){ const o=gwManAll(); for(const k of keys){ if(v==null) delete o[k]; else o[k]={v,at:Date.now()}; } store(GWMAN_K,JSON.stringify(o)); }
// Vorschau „In etron-Bestellung eintragen“ (Tommy, 16.12.): etron zählt in Stück, an GW geht je Zeile die Zahl der VE.
// Dazu: Kunden fehlt = genau die fehlenden Stück; von Hand mehr als der Vorschlag = ganze VE (Order − Vorschlag) × Qty in Pack.
// Rückstand bleibt offener Wareneingang (nicht doppelt). Weniger als in der Anfrage: nur Hinweis, Löschen/Kürzen je Zeile per Haken.
export function artGwPoPlan(C){ const G=ART.G, O=G.ord||{}, st=new Map((O.po||[]).map(p=>[p.id,p.state])), add=[], red=[], back=[];
  for(const e of C.L){ const q=e.q, et=e.rfq+e.back, etP=et>0?Math.ceil(et/q):0, rfqP=e.rfq>0?Math.ceil(e.rfq/q):0;
    // Kunden-Teil passt auch in die Rundung der vorhandenen VE (z. B. 4 Stk. angefragt + 2 fehlen = 1 VE); Rest der Order als ganze VE
    const cp=e.ord>0?Math.min(e.custNeed,Math.max(0,e.ord*q-et)):0, a1=et+cp, xp=Math.max(0,e.ord-(a1>0?Math.ceil(a1/q):0)), n=cp+xp*q;
    if(n>0) add.push({e,pid:e.pid,qty:n,why:[cp?`Kunden fehlt ${cp} Stk.`:"",xp?`von Hand +${xp} VE à ${q}`:""].filter(Boolean).join(", ")});
    if(e.ord>0&&e.back>0) back.push(e);
    if(e.ord<rfqP){ const open=e.rl.filter(l=>l.lid&&/^(draft|sent)$/.test(st.get(l.poId)||"")), fixed=e.rfq-open.reduce((s,l)=>s+l.qty,0); let keep=Math.max(0,e.ord===0?0:e.ord*q-e.back-fixed); const target=keep, set=[], del=[];
      for(const l of open){ if(keep>=l.qty) keep-=l.qty; else if(keep>0){ set.push({lid:l.lid,qty:keep}); keep=0; } else del.push(l.lid); }
      if(set.length||del.length) red.push({e,set,del,target,lab:target>0?`in etron auf ${target} Stk. kürzen`:"aus der etron-Anfrage löschen",on:!!e.stop}); } }
  // Nicht mehr nachbestellen und nicht (mehr) in der GW-Liste, z. B. alte Auflage: Zeile aus der Anfrage nehmen, außer ein Kunde wartet darauf
  for(const m of C.miss||[]) if(m.stop&&m.rfq>0&&!m.cust){ const rl=(O.rfq||[]).filter(x=>String(x.pid)===String(m.pid)&&x.lid&&/^(draft|sent)$/.test(st.get(x.poId)||"")), nm=artGwNoMinMap()[String(m.pid)]||{}; if(rl.length) red.push({e:{r:{ss:nm.ss||"",name:nm.name||m.pname,ean:""},pid:m.pid,rfq:m.rfq,ord:0,auto:0,pos:new Set(rl.map(x=>x.po)),stop:true},set:[],del:rl.map(x=>x.lid),target:0,lab:"aus der etron-Anfrage löschen",on:true}); }
  const tg=(O.po||[]).filter(p=>/^(draft|sent)$/.test(p.state)).sort((a,b)=>String(b.date).localeCompare(String(a.date))||b.id-a.id);
  return {add,red,back,tg,po:tg.length?String((tg.find(p=>p.state==="draft")||tg[0]).id):""}; }
function artGwPoHtml(){ const G=ART.G, P=G.poPrev; if(!P) return ""; const busy=!!G.busy, nRed=P.red.filter(x=>x.on).length;
  return `<div class="panel" id="gwpo-prev" style="margin-top:10px"><h3>Vorschau: in etron-Bestellung eintragen</h3>
    ${P.add.length?`<p>Ziel: <select id="gwpo-tgt" ${busy?"disabled":""}>${P.tg.map(p=>`<option value="${p.id}" ${String(p.id)===P.po?"selected":""}>${esc(p.name)} (${p.state==="draft"?"Entwurf":"gesendet"}, ${esc(p.date)})</option>`).join("")}<option value="" ${P.po===""?"selected":""}>neue Angebotsanfrage anlegen</option></select> <span class="muted">Die Anfrage bleibt unbestätigt, bestätigen machst du in etron.</span></p>
    <div class="tablebox scroll" style="max-height:40vh"><table><thead><tr><th>SS Code</th><th>Artikel</th><th>Stück dazu</th><th>Grund</th></tr></thead><tbody>${P.add.map(a=>`<tr><td class="mono">${esc(a.e.r.ss)}</td><td>${esc(a.e.r.name)}${artLink(a.pid)}</td><td><b>${a.qty}</b></td><td class="muted">${esc(a.why)}</td></tr>`).join("")}</tbody></table></div>`:`<p class="muted">Nichts dazuzutragen: alles aus der Order-Spalte steht schon in etron.</p>`}
    ${P.red.length?`<p class="bad" style="margin-top:8px"><b>Hinweis:</b> Bei ${P.red.length} Artikel${P.red.length>1?"n":""} steht in der etron-Anfrage mehr als in deiner Order-Spalte. Nur angehakte Zeilen werden in etron geändert.</p>
    <div class="tablebox scroll" style="max-height:30vh"><table><thead><tr><th></th><th>SS Code</th><th>Artikel</th><th>In etron-Anfrage</th><th>Order</th><th>Ändern</th></tr></thead><tbody>${P.red.map((x,i)=>`<tr><td><input type="checkbox" data-gwpored="${i}" ${x.on?"checked":""} ${busy?"disabled":""}></td><td class="mono">${esc(x.e.r.ss)}</td><td>${esc(x.e.r.name)}${artLink(x.e.pid)}</td><td>${x.e.rfq} Stk. <span class="muted">${esc([...x.e.pos].join(", "))}</span></td><td>${x.e.ord} VE</td><td>${esc(x.lab)}</td></tr>`).join("")}</tbody></table></div>`:""}
    ${P.back.length?`<p class="muted">${P.back.length} Artikel mit Rückstand: der Rückstand steht schon als offener Wareneingang in etron und wird nicht noch einmal eingetragen.</p>`:""}
    <div class="row" style="gap:8px;margin-top:8px"><button type="button" class="pri" id="gwpo-go" ${busy||!(P.add.length||nRed)?"disabled":""}>Jetzt in etron eintragen (${P.add.length} dazu${nRed?`, ${nRed} ändern`:""})</button><button type="button" id="gwpo-x" ${busy?"disabled":""}>Abbrechen</button></div></div>`; }
// GW-Woche: Artikel mit „Nicht mehr nachbestellen“ (config/gwstop)
export const gwStopped = pid => !!S.config?.gwstop?.["k:"+pid];
export function artGwOrdCalc(){ const G=ART.G, O=G&&G.ord; if(!O) return null; const minD=G.ordDays??10, byPid=new Map(); for(const r of G.rows) if(r.pid&&!byPid.has(String(r.pid))) byPid.set(String(r.pid),r);
  const M=new Map(), miss=new Map(), add=(pid,pname,k,x)=>{ const r=byPid.get(String(pid)); if(!r){ const m=miss.get(pid)||{pname,rfq:0,back:0,cust:0}; m[k]+=x.qty; miss.set(pid,m); return; } const e=M.get(r)||{r,pid,rfq:0,back:0,backAll:0,cust:0,sos:new Set(),refs:[],pos:new Set(),rl:[],age:null}; M.set(r,e);
    if(k==="cust"){ e.cust+=x.qty; e.sos.add(x.so+(x.quot?" (Angebot)":"")); } else if(k==="rfq"){ e.rfq+=x.qty; e.pos.add(x.po); e.rl.push(x); } else { const a=gwDays(x.date); e.backAll+=x.qty; e.refs.push({qty:x.qty,ref:x.origin||x.ref,age:a}); if(a==null||a>=minD) e.back+=x.qty; if(a!=null&&(e.age==null||a>e.age)) e.age=a; } };
  for(const x of O.rfq) add(x.pid,x.pname,"rfq",x); for(const x of O.back) add(x.pid,x.pname,"back",x); if(G.ordCust!==false) for(const x of O.cust||[]) if(!x.quot||G.ordQuot) add(x.pid,x.pname,"cust",x);
  // Für Kunden fehlt: Kundenbedarf − Lager − schon angefragt − alles im Rückstand (auch die frische Lieferung)
  for(const e of M.values()){ e.stock=O.stock?.[e.pid]??null; e.custNeed=e.cust>0?Math.max(0,e.cust-Math.max(0,e.stock||0)-e.rfq-e.backAll):0; if(G.ordBack===false) e.back=0; e.stop=gwStopped(e.pid); }
  const MAN=gwManAll(), L=[...M.values()].map(e=>{ const q=Math.max(1,e.r.packQty??e.r.qty??1), st=e.stop?gwStopNeed(e):e.rfq+e.back+e.custNeed, auto=st>0?Math.ceil(st/q):0, man=MAN[gwManKey(e.r)]?.v; return {...e,q,st,auto,man:man!=null,ord:man!=null?man:auto}; }).sort((a,b)=>String(a.r.ss).localeCompare(String(b.r.ss)));
  return {L,miss:[...miss.entries()].map(([pid,m])=>({pid,...m,stop:gwStopped(pid)}))}; }
function artGwOrdHtml(){ const G=ART.G, C=artGwOrdCalc(), busy=!!G.busy, n=C?C.L.filter(e=>e.ord>0).length:0;
  const nMan=C?C.L.filter(e=>e.man).length:0;
  return `<div>${C?`<p><b>${n} Artikel, ${C.L.reduce((s,e)=>s+(e.ord||0),0)} Packungen</b> in der Spalte „Order“.${nMan?` <span class="muted">${nMan} von Hand geändert</span> <button type="button" class="sm" id="gwo-manx" ${busy?"disabled":""}>Handwerte zurücksetzen</button>`:""}</p>`:""}
    <p class="muted">Holt alle offenen <b>Angebotsanfragen</b> an Games Workshop und die <b>Rückstandsliste</b> (offene Wareneingänge von GW) aus etron. Order = Stück ÷ „Qty in Pack“, aufgerundet (z. B. 4 Farben bei Qty 6 → 1). Rückstände zählen erst, wenn sie älter sind als die eingestellten Tage, die Lieferung der Vorwoche ist meist noch unterwegs. <b>Kunden fehlt</b> = offene Kundenaufträge − Lager − Angebotsanfrage − gesamter Rückstand; das kommt zur Order dazu.</p>
    <div class="row" style="gap:12px;flex-wrap:wrap;align-items:center"><button type="button" class="pri" id="gwo-get" ${busy?"disabled":""}>Bestellung aus etron holen</button>
      <label class="row" style="gap:6px"><input type="checkbox" id="gwo-back" ${G.ordBack!==false?"checked":""}> Rückstände mitnehmen, älter als <input id="gwo-days" value="${G.ordDays??10}" inputmode="numeric" style="width:3.5em"> Tage</label>
      <label class="row" style="gap:6px"><input type="checkbox" id="gwo-cust" ${G.ordCust!==false?"checked":""}> Offene Kundenaufträge abgleichen</label><label class="row" style="gap:6px"><input type="checkbox" id="gwo-quot" ${G.ordQuot?"checked":""} ${G.ordCust===false?"disabled":""}> auch Angebote</label>
      <button type="button" id="gwo-po" ${!C||busy?"disabled":""} title="Vorschau: was aus der Order-Spalte noch nicht in der offenen GW-Angebotsanfrage steht">In etron-Bestellung eintragen</button>
      <button type="button" id="gwo-dl" ${!C||!n||!G.xlsx||G.ordCol<0?"disabled":""}>Excel mit Order-Spalte herunterladen</button></div>
    ${G.ordSt?`<p>${G.ordSt}</p>`:""}${!G.xlsx?`<p class="muted">Zum Herunterladen die GW-Liste als Excel-Datei laden (nicht eingefügt).</p>`:G.ordCol<0?`<p class="bad">In der Liste gibt es keine Spalte „Order“.</p>`:""}
    ${artGwPoHtml()}
    ${C?`<div class="tablebox scroll" id="gwo-box" style="max-height:60vh"><table><thead><tr><th>SS Code</th><th>Artikel</th><th>Qty in Pack</th><th>Angebotsanfrage (Stk.)</th><th>Rückstand (Stk.)</th><th>Kundenaufträge (Stk.)</th><th>Order (Packungen)</th></tr></thead><tbody>
      ${C.L.map(e=>`<tr${e.ord>0?"":' class="dim"'}><td class="mono">${esc(e.r.ss)}</td><td>${esc(e.r.name)}${artLink(e.r.pid)}</td><td>${e.q}</td><td>${e.rfq||"–"}${e.pos.size?` <span class="muted">${esc([...e.pos].join(", "))}</span>`:""}</td>
        <td>${e.backAll?`${e.back}${e.back!==e.backAll?` <span class="muted">von ${e.backAll}</span>`:""}${e.refs.map(x=>` <span class="${x.age!=null&&x.age>=21?"bad":"muted"}">${x.qty}× ${esc(x.ref)} seit ${x.age??"?"} Tagen</span>`).join("")}`:"–"}</td>
        <td>${e.cust?`${e.cust} <span class="muted">${esc([...e.sos].join(", "))}${e.stock!=null?`, Lager ${e.stock}`:""}</span>${e.custNeed?` <b class="bad">fehlt ${e.custNeed}</b>`:' <span class="ok">gedeckt</span>'}`:"–"}</td>
        <td style="white-space:nowrap"><input data-gwo="${esc(gwManKey(e.r))}" value="${e.ord||""}" inputmode="numeric" style="width:4em">${e.man?` <span class="muted">(von Hand${e.auto!==e.ord?`, Vorschlag ${e.auto}`:""})</span> <button type="button" class="sm" data-gwor="${esc(gwManKey(e.r))}" title="Zurück auf den Vorschlag (${e.auto})">↺</button>`:""}</td></tr>`).join("")}</tbody></table></div>
      ${C.miss.length?`<p class="bad">Nicht in der GW-Liste gefunden (bitte selbst eintragen): ${C.miss.map(m=>`${esc(m.pname)} (${[m.rfq?m.rfq+" Stk. Anfrage":"",m.back?m.back+" Stk. Rückstand":"",m.cust?m.cust+" Stk. Kundenauftrag":""].filter(Boolean).join(", ")})`).join(" · ")}</p>`:""}`:""}</div>`; }
export const gwSup=()=>(ART.lists?.sup||[]).concat(ART.supX||[]).find(x=>/games\s*workshop/i.test(x.name));
export async function gwFetchOrd(draw,pre=""){ const G=ART.G; const sup=gwSup(); if(!sup) return toast("Lieferant „Games Workshop“ in etron nicht gefunden (oben bei Lieferant suchen).",6000);
    G.busy=true; G.ordSt=pre+"… lese Angebotsanfragen und Rückstandsliste"; G.secOrd=true; draw();
    try{ const r=await etronCall("gw_order",{supplier:sup.id,pids:[...new Set(G.rows.map(x=>x.pid).filter(Boolean))].slice(0,6000)}); G.ord=r; G.poPrev=null; G.ordSt=pre+`<span class="ok">✓ ${r.po.length} offene Angebotsanfrage(n)${r.po.length?" ("+esc(r.po.map(x=>x.name).join(", "))+")":""}, ${r.back.length} offene Rückstands-Positionen, ${(r.cust||[]).filter(x=>!x.quot).length} offene Kundenauftrags-Positionen.</span>${r.soErr?` <span class="bad">Kundenaufträge nicht lesbar: ${esc(r.soErr)}</span>`:""}${r.mvErr?` <span class="bad">Rückstandsliste nicht lesbar: ${esc(r.mvErr)}</span>`:""}`; }
    catch(e){ G.ordSt=pre+`<span class="bad">✗ ${esc(e.message||e)}</span>`; G.busy=false; draw(); return false; } G.busy=false; draw(); return true; }
export async function gwPoGo(draw){ const G=ART.G, P=G.poPrev, sup=gwSup(), fetchOrd=pre=>gwFetchOrd(draw,pre); if(!P||G.busy) return false; if(!sup) return void toast("Lieferant „Games Workshop“ in etron nicht gefunden.",6000);
      const red=P.red.filter(x=>x.on), body={supplier:sup.id,po:P.add.length?P.po:"",add:P.add.map(a=>({pid:a.pid,qty:a.qty})),set:red.flatMap(x=>x.set),del:red.flatMap(x=>x.del)};
      G.busy=true; G.ordSt="… trage in etron ein"; draw(); let r=null;
      try{ r=await etronCall("gw_po_apply",body); }catch(e){ /* evtl. schon teilweise eingetragen: Vorschau verwerfen und neu lesen, damit ein zweiter Klick nichts doppelt einträgt */ G.busy=false; G.poPrev=null; await fetchOrd(`<span class="bad">✗ Eintragen abgebrochen: ${esc(e.message||e)}. Bitte prüfen, was schon in etron steht, dann neue Vorschau.</span><br>`); return false; }
      // Handwerte der erfolgreich eingetragenen Zeilen fallen weg (sonst würden sie beim nächsten Mal noch einmal dazukommen)
      const okP=new Set((r.okP||[]).map(String)), okL=new Set((r.okL||[]).map(String));
      gwManSet([...P.add.filter(a=>okP.has(String(a.pid))&&a.e.ord>=a.e.auto).map(a=>gwManKey(a.e.r)),...red.filter(x=>[...x.set.map(y=>y.lid),...x.del].every(l=>okL.has(String(l)))).map(x=>gwManKey(x.e.r))],null);
      const msg=`<span class="${r.err?.length?"bad":"ok"}">${r.err?.length?"⚠":"✓"} etron${r.poName?` ${esc(r.poName)}${r.created?" (neu angelegt)":""}`:""}: ${r.added} Zeilen neu, ${r.raised} erhöht${r.set?`, ${r.set} gekürzt`:""}${r.del?`, ${r.del} gelöscht`:""}.${r.err?.length?` Fehler: ${esc(r.err.join(" · "))}`:""}</span><br>`;
      G.busy=false; await fetchOrd(msg); return !r.err?.length; }
function artGwOrdBind(draw){ const G=ART.G; if(!G) return; const g=$("#gwo-get"), b=$("#gwo-back"), d=$("#gwo-days"), dl=$("#gwo-dl");
  const fetchOrd=pre=>gwFetchOrd(draw,pre);
  if(g) g.onclick=()=>fetchOrd();
  if(b) b.onchange=()=>{ G.ordBack=b.checked; G.poPrev=null; draw(); }; { const c=$("#gwo-cust"), q=$("#gwo-quot"); if(c) c.onchange=()=>{ G.ordCust=c.checked; G.poPrev=null; draw(); }; if(q) q.onchange=()=>{ G.ordQuot=q.checked; G.poPrev=null; draw(); }; } if(d) d.onchange=()=>{ G.ordDays=Math.max(0,parseInt(d.value,10)||0); G.poPrev=null; draw(); };
  // vb-v358: Neuzeichnen erst nach dem Fokuswechsel (Tab/Klick ins nächste Feld), draw() hält Scrollposition und Fokus
  app.querySelectorAll("[data-gwo]").forEach(i=>i.onchange=()=>{ gwManSet([i.dataset.gwo],Math.max(0,parseInt(i.value,10)||0)); G.poPrev=null; const later=()=>{ if(S.ptr) return setTimeout(later,80); draw(); }; setTimeout(later,0); });
  app.querySelectorAll("[data-gwor]").forEach(x=>x.onclick=()=>{ gwManSet([x.dataset.gwor],null); G.poPrev=null; draw(); });
  { const mx=$("#gwo-manx"); if(mx) mx.onclick=()=>{ const C=artGwOrdCalc(); gwManSet((C?.L||[]).filter(e=>e.man).map(e=>gwManKey(e.r)),null); G.poPrev=null; draw(); }; }
  // vb-v358 (Tommy, 16.12.): Vorschau + Eintragen in die offene GW-Angebotsanfrage
  { const pb=$("#gwo-po"); if(pb) pb.onclick=async()=>{ if(G.busy) return; /* frisch aus etron lesen (Planer 14:00, Änderungen in etron), sonst rechnet die Vorschau mit alten Mengen */ if(!await fetchOrd()) return; const C=artGwOrdCalc(); if(!C) return; G.poPrev=artGwPoPlan(C); draw(); setTimeout(()=>$("#gwpo-prev")?.scrollIntoView({block:"nearest"}),0); }; }
  { const t=$("#gwpo-tgt"); if(t) t.onchange=()=>{ if(G.poPrev) G.poPrev.po=t.value; }; }
  app.querySelectorAll("[data-gwpored]").forEach(c=>c.onchange=()=>{ const x=G.poPrev?.red[+c.dataset.gwpored]; if(x){ x.on=c.checked; draw(); } });
  { const x=$("#gwpo-x"); if(x) x.onclick=()=>{ G.poPrev=null; draw(); }; }
  { const go=$("#gwpo-go"); if(go) go.onclick=()=>gwPoGo(draw); }
  if(dl) dl.onclick=()=>gwOrdDownload(artGwOrdCalc()); }
export async function gwOrdDownload(C){ const G=ART.G; try{ const X=G.xlsx; const col=XLSX.utils.encode_col(X.c0+G.ordCol), set={}; for(const e of C.L) if(e.ord>0) set[X.r0+e.r.ri+1]=e.ord;
      const blob=await xlsxSetCol(X.buf,col,set); const a=document.createElement("a"); a.href=URL.createObjectURL(blob); { const d=new Date(), z=n=>String(n).padStart(2,"0"); a.download=`HiveGames_C0001071_Bestellung_${z(d.getDate())}-${z(d.getMonth()+1)}-${d.getFullYear()}.xlsx`; } // Dateiname (Tommy, 07.12.): HiveGames_C0001071_Bestellung_TT-MM-JJJJ
      document.body.appendChild(a); a.click(); /* vb-v358: stand bis v357 versehentlich hinter dem Kommentar → kein Download */ setTimeout(()=>{ URL.revokeObjectURL(a.href); a.remove(); },2000);
      toast(`Excel mit ${Object.keys(set).length} Zeilen in Spalte „Order“ gespeichert. Formatierung und Filter der Original-Datei bleiben.`,6000);
      // vb-v359 (Tommy, 16.12.): Bestellung zum Nachschauen archivieren (Dropbox gw-bestellungen/)
      gwArSave(C,blob,a.download).then(r=>{ if(r.none) return; if(r.err) toast("Bestellung nicht archiviert: "+r.err,8000); else { toast((r.ch?`Bestellung archiviert (${r.ch}).`:"Bestellung archiviert.")+(r.xErr?` Original-Excel nicht gespeichert: ${r.xErr}`:""),r.xErr?8000:4000); if(ART.gwArOpen) gwArReload(); else ART.gwAr=null; } }).catch(e=>dlog("WARN","GW-Archiv: "+(e.message||e))); }
    catch(e){ toast("Excel nicht erstellbar: "+(e.message||e),8000); return false; } return true; }
// ===== vb-v359 (Tommy, 16.12.): Archiv der GW-Bestellungen zum Nachschauen (Nachvollziehbarkeit) =====
// Beim Excel-Download: Dropbox gw-bestellungen/JJJJ-MM-TT.json (bestellte Zeilen + Grund; gleicher Tag ersetzt, Änderungen in hist) und die Original-Excel als JJJJ-MM-TT_<Dateiname>.
// Aufräumen: Excel nach 6 Monaten, Listen nach 2 Jahren. Keine Kundennamen, nur Auftragsnummern.
const GWAR_DIR="gw-bestellungen", GWAR_LIST_D=730, GWAR_XLSX_D=183;
export const gwArDay = (d=new Date()) => { const z=n=>String(n).padStart(2,"0"); return `${d.getFullYear()}-${z(d.getMonth()+1)}-${z(d.getDate())}`; };
const gwArFmt = day => { const m=/^(\d{4})-(\d\d)-(\d\d)/.exec(day||""); return m?`${m[3]}.${m[2]}.${m[1]}`:String(day||""); };
export const gwArWhy = x => [x.rfq?`Anfrage ${x.rfq} Stk.${x.pos?.length?" ("+x.pos.join(", ")+")":""}`:"",x.back?`Rückstand ${x.back} Stk.`:"",x.need?`Kunden fehlt ${x.need} Stk.${x.sos?.length?" ("+x.sos.join(", ")+")":""}`:"",x.man?`von Hand (Vorschlag ${x.auto})`:""].filter(Boolean).join(" · ");
function gwArDiff(a,b){ const A=new Map((a||[]).map(x=>[x.ss,x])), B=new Map((b||[]).map(x=>[x.ss,x])), ch=[];
  for(const [k,x] of B){ const o=A.get(k); if(!o) ch.push(`${k} ${x.name}: neu (${x.ve} VE)`); else if(o.ve!==x.ve) ch.push(`${k} ${x.name}: ${o.ve} → ${x.ve} VE`); }
  for(const [k,o] of A) if(!B.has(k)) ch.push(`${k} ${o.name}: entfernt (war ${o.ve} VE)`); return ch; }
async function gwArSave(C,blob,fn){ const P=S.provider; if(!P||typeof P.writeBin!=="function"||typeof P.read!=="function") return {none:true};
  try{ const day=gwArDay(), path=`${GWAR_DIR}/${day}.json`, at=Date.now(), staff=staffName()||"", po=[...new Set(C.L.flatMap(e=>[...e.pos]))];
    const rows=C.L.filter(e=>e.ord>0).map(e=>({ss:String(e.r.ss||""),name:String(e.r.name||""),pid:e.pid||null,ve:e.ord,auto:e.auto,man:!!e.man,q:e.q,rfq:e.rfq,back:e.back,need:e.custNeed,sos:[...e.sos],pos:[...e.pos]})).sort((a,b)=>a.ss.localeCompare(b.ss));
    let chTxt="";
    for(let k=0;k<3;k++){ const cur=await P.read(path), old=cur?.data||null, ch=old?gwArDiff(old.rows,rows):null;
      const hist=[...(old?.hist||[])]; if(!old) hist.push({at,staff,n:rows.length,ch:[]}); else if(ch.length) hist.push({at,staff,n:rows.length,ch});
      const data={v:1,day,file:fn,first:old?.first||at,at,staff,po,rows,hist};
      try{ await P.write(path,data,cur?.rev); chTxt=old?(ch.length?`${ch.length} Änderung${ch.length>1?"en":""} gegenüber ${new Date(old.at).toLocaleTimeString("de-AT",{hour:"2-digit",minute:"2-digit"})}`:"unverändert"):""; break; }
      catch(e){ if(!e.conflict||k===2) throw e; } }
    // Original-Excel: erst die neue schreiben (mit Uhrzeit im Namen), dann die älteren vom selben Tag entfernen – so geht bei einem Fehler nichts verloren
    let xErr=""; try{ const t=new Date(), z=n=>String(n).padStart(2,"0"); const xn=String(await P.writeBin(`${GWAR_DIR}/${day}_${z(t.getHours())}${z(t.getMinutes())}${z(t.getSeconds())}_${fn}`,blob)).replace(/^\//,"").split("/").pop();
      if(typeof P.remove==="function") for(const n of await P.list(GWAR_DIR)) if(n!==xn&&n.startsWith(day+"_")&&/\.xlsx$/i.test(n)) await P.remove(`${GWAR_DIR}/${n}`).catch(()=>{}); }
    catch(e){ xErr=String(e.message||e); }
    gwArClean().catch(e=>dlog("WARN","GW-Archiv aufräumen: "+(e.message||e)));
    return {ch:chTxt,xErr}; }
  catch(e){ return {err:String(e.message||e)}; } }
async function gwArClean(){ const P=S.provider; if(!P||typeof P.remove!=="function") return; const now=Date.now(), age=n=>{ const m=/^(\d{4})-(\d\d)-(\d\d)/.exec(n); return m?(now-new Date(+m[1],+m[2]-1,+m[3]).getTime())/864e5:-1; };
  for(const n of await P.list(GWAR_DIR)){ const a=age(n); if(a<0) continue; if((/\.xlsx$/i.test(n)&&a>GWAR_XLSX_D)||(/\.json$/i.test(n)&&a>GWAR_LIST_D)){ await P.remove(`${GWAR_DIR}/${n}`); dlog("INFO",`GW-Archiv: ${n} entfernt (älter als ${/\.xlsx$/i.test(n)?"6 Monate":"2 Jahre"})`); } } }
async function gwArLoad(){ const P=S.provider, ns=await P.list(GWAR_DIR), js=ns.filter(n=>/^\d{4}-\d\d-\d\d\.json$/.test(n)).sort().reverse(), out=[];
  for(let i=0;i<js.length;i+=6) out.push(...await Promise.all(js.slice(i,i+6).map(async n=>{ try{ const r=await P.read(`${GWAR_DIR}/${n}`); return r?.data?{...r.data,_n:n}:null; }catch(e){ return null; } })));
  return {L:out.filter(Boolean),xl:ns.filter(n=>/\.xlsx$/i.test(n))}; }
function gwArHtml(){ if(!S.provider||typeof S.provider.writeBin!=="function") return ""; const A=ART.gwAr, q=norm(ART.gwArQ||"");
  let body="";
  if(ART.gwArOpen){ if(!A) body=`<p class="muted">${ART.gwArErr?`<span class="bad">${esc(ART.gwArErr)}</span>`:"… lese Dropbox"}</p>`;
    else if(!A.L.length) body=`<p class="muted">Noch keine Bestellung archiviert. Das passiert automatisch bei „Excel mit Order-Spalte herunterladen“.</p>`;
    else if(q){ const hits=A.L.flatMap(o=>o.rows.filter(x=>norm(x.ss+" "+x.name).includes(q)).map(x=>({o,x})));
      body=hits.length?`<div class="tablebox scroll" style="max-height:50vh"><table><thead><tr><th>Datum</th><th>SS Code</th><th>Artikel</th><th>VE</th><th>Grund</th></tr></thead><tbody>${hits.map(({o,x})=>`<tr><td>${esc(gwArFmt(o.day))}</td><td class="mono">${esc(x.ss)}</td><td>${esc(x.name)}${x.pid?artLink(x.pid):""}</td><td><b>${x.ve}</b></td><td class="muted">${esc(gwArWhy(x))}</td></tr>`).join("")}</tbody></table></div>`:`<p class="muted">Nichts gefunden.</p>`; }
    else body=`<div class="tablebox scroll" style="max-height:50vh"><table><thead><tr><th>Datum</th><th>Artikel</th><th>VE</th><th>etron-Anfrage</th><th>Wer</th><th>Änderungen</th><th></th></tr></thead><tbody>${A.L.map((o,i)=>{ const xl=A.xl.filter(n=>n.startsWith(o.day+"_")).sort().pop(), ch=(o.hist||[]).filter(h=>h.ch?.length); return `<tr><td>${esc(gwArFmt(o.day))} <span class="muted">${new Date(o.at).toLocaleTimeString("de-AT",{hour:"2-digit",minute:"2-digit"})}</span></td><td>${o.rows.length}</td><td>${o.rows.reduce((s,x)=>s+(x.ve||0),0)}</td><td class="muted">${esc((o.po||[]).join(", "))}</td><td>${esc(o.staff||"")}</td><td>${ch.length?`${ch.length}× geändert`:"–"}</td>
      <td style="white-space:nowrap"><button type="button" class="sm" data-gwarv="${esc(o.day)}">${ART.gwArSel===o.day?"zuklappen":"anzeigen"}</button> <button type="button" class="sm" data-gwarx="${i}">Liste (Excel)</button>${xl?` <button type="button" class="sm" data-gwarf="${esc(xl)}" title="Die Datei, die an GW ging">Original-Excel</button>`:""}</td></tr>${ART.gwArSel===o.day?`<tr><td colspan="7">
      ${ch.length?`<p><b>Änderungen am selben Tag:</b></p><ul>${ch.map(h=>`<li>${new Date(h.at).toLocaleTimeString("de-AT",{hour:"2-digit",minute:"2-digit"})}${h.staff?` (${esc(h.staff)})`:""}: ${h.ch.map(esc).join(" · ")}</li>`).join("")}</ul>`:""}
      <table><thead><tr><th>SS Code</th><th>Artikel</th><th>VE</th><th>Grund</th></tr></thead><tbody>${o.rows.map(x=>`<tr><td class="mono">${esc(x.ss)}</td><td>${esc(x.name)}${x.pid?artLink(x.pid):""}</td><td><b>${x.ve}</b></td><td class="muted">${esc(gwArWhy(x))}</td></tr>`).join("")}</tbody></table></td></tr>`:""}`; }).join("")}</tbody></table></div>`; }
  return `<details class="gwsec" id="gwar-d" style="margin-top:10px" ${ART.gwArOpen?"open":""}><summary><b>Frühere GW-Bestellungen</b> <span class="muted">(Archiv in der Dropbox, Listen 2 Jahre, Original-Excel 6 Monate)</span></summary>
    <div class="row" style="gap:6px;margin:6px 0"><input id="gwar-q" value="${esc(ART.gwArQ||"")}" placeholder="SS Code oder Name suchen, z. B. 49-31" style="flex:1"><button type="button" class="sm" id="gwar-r">neu laden</button></div>${body}</details>`; }
function gwArDraw(){ const el=$("#art-gwar"); if(!el) return; const sy=scrollY; el.innerHTML=gwArHtml(); bindGwAr(); if(scrollY!==sy) scrollTo(scrollX,sy); }
async function gwArReload(){ const T=ART.gwArT=(ART.gwArT||0)+1; ART.gwAr=null; ART.gwArErr=""; gwArDraw(); let A=null, err=""; try{ A=await gwArLoad(); }catch(e){ err=String(e.message||e); } if(T!==ART.gwArT) return; ART.gwAr=A; ART.gwArErr=err; gwArDraw(); }
function bindGwAr(){ const el=$("#art-gwar"); if(!el) return; const draw=gwArDraw, load=gwArReload;
  const d=$("#gwar-d"); if(d) d.ontoggle=()=>{ if(d.open===!!ART.gwArOpen) return; ART.gwArOpen=d.open; if(d.open&&!ART.gwAr) load(); };
  const r=$("#gwar-r"); if(r) r.onclick=load;
  const q=$("#gwar-q"); if(q) q.oninput=()=>{ ART.gwArQ=q.value; const pos=q.selectionStart; draw(); const n=$("#gwar-q"); if(n){ n.focus(); try{ n.setSelectionRange(pos,pos); }catch(e){} } };
  el.querySelectorAll("[data-gwarv]").forEach(b=>b.onclick=()=>{ const k=b.dataset.gwarv; ART.gwArSel=ART.gwArSel===k?null:k; draw(); });
  el.querySelectorAll("[data-gwarf]").forEach(b=>b.onclick=async()=>{ b.disabled=true; try{ const n=b.dataset.gwarf; paDownload(await S.provider.readBin(`${GWAR_DIR}/${n}`),n.replace(/^\d{4}-\d\d-\d\d_(\d{6}_)?/,"")); }catch(e){ toast(String(e.message||e),6000); } b.disabled=false; });
  el.querySelectorAll("[data-gwarx]").forEach(b=>b.onclick=async()=>{ const o=ART.gwAr?.L[+b.dataset.gwarx]; if(!o) return; try{ await loadXlsx(); const XL=window.XLSX, ws=XL.utils.aoa_to_sheet([["SS Code","Artikel","VE bestellt","Vorschlag","von Hand","Qty in Pack","Angebotsanfrage (Stk.)","Rückstand (Stk.)","Kunden fehlt (Stk.)","Kundenaufträge","Grund"],...o.rows.map(x=>[x.ss,x.name,x.ve,x.auto,x.man?"ja":"",x.q,x.rfq||"",x.back||"",x.need||"",(x.sos||[]).join(", "),gwArWhy(x)])]);
      ws["!cols"]=[{wch:10},{wch:50},{wch:10},{wch:10},{wch:8},{wch:10},{wch:12},{wch:12},{wch:12},{wch:20},{wch:60}]; const wb=XL.utils.book_new(); XL.utils.book_append_sheet(wb,ws,"Bestellung");
      const hs=(o.hist||[]).filter(h=>h.ch?.length); if(hs.length) XL.utils.book_append_sheet(wb,XL.utils.aoa_to_sheet([["Zeit","Wer","Änderung"],...hs.flatMap(h=>h.ch.map(c=>[new Date(h.at).toLocaleString("de-AT"),h.staff||"",c]))]),"Änderungen");
      paDownload(new Blob([XL.write(wb,{bookType:"xlsx",type:"array"})],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}),`GW-Bestellung_${o.day}.xlsx`); }catch(e){ toast("Excel nicht erstellbar: "+(e.message||e),6000); } }); }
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
// GW-Woche (29.12.): gilt für alle PCs (config/gwset in der Dropbox); der alte Wert dieses PCs nur, solange dort noch nichts steht
export const gwSet = () => S.config?.gwset||{};
export const gwSetSave = o => write("config","gwset",{...gwSet(),...o,at:Date.now()},"set");
export function artGwModSel(){ if(Array.isArray(gwSet().mods)) return gwSet().mods; try{ const v=JSON.parse(localStorage.getItem("vb.gwmods")||"null"); return Array.isArray(v)?v:null; }catch(e){ return null; } }
function artGwModSave(v){ try{ localStorage.setItem("vb.gwmods",JSON.stringify(v)); }catch(e){} return gwSetSave({mods:v}); }
export const artGwModOn = r => { if(!r.mod) return false; const s=artGwModSel(); return !s||s.includes(r.mod); };
// Mindestbestand je nach Auswahl (Tommy, 29.11.)
const artGwPaint = r => /\bpaint\b|farbe/i.test(r.race+" "+r.sys);
// Air-Farben nicht automatisch nachbestellen, auch wenn ihr Modul angehakt ist (Tommy, 30.11.); Haken „Air-Farben einbeziehen“, Standard aus
export const artGwAir = r => /\bair\b/i.test(String(r.race||""))||/^\s*air\s*:/i.test(String(r.name||"")), artGwAirOn = () => gwSet().air!=null?!!gwSet().air:store("vb.gwair")==="1";
// vb-v310 (Tommy, 07.12.): Liste „nie Mindestbestand“ – Artikel, bei denen die Nachbestellregel in etron von Hand gelöscht wurde.
// Liegt in der Dropbox (config/gwnomin, für alle PCs gleich), Schlüssel = etron-Artikel-ID. Die App legt dort nie eine Regel an (eine aktive wird archiviert).
export const gwFields = doc => Object.fromEntries(Object.entries(S.config?.[doc]||{}).filter(([k,v])=>k.startsWith("k:")&&v).map(([k,v])=>[k.slice(2),v])); /* GW-Woche: ein Feld je Artikel */
const gwNoMinRaw = () => S.config?.gwnomin?.ids||{};
export const artGwNoMinMap = () => ({...gwNoMinRaw(),...gwFields("gwstop")}), artGwNoMin = r => !!(r&&r.pid&&artGwNoMinMap()[String(r.pid)]);
async function artGwNoMinSet(rows,on){ const ids={...gwNoMinRaw()}; for(const r of rows){ if(!r.pid) continue; if(on) ids[String(r.pid)]={...(ids[String(r.pid)]||{}),ss:r.ss||"",name:r.pv?.name||r.name||"",at:Date.now(),by:staffName()||""}; else delete ids[String(r.pid)]; }
  return write("config","gwnomin",{ids},"set"); }
// Farben: mindestens 2 Töpfe da (Tommy, 30.12.), Air bleibt ohne Mindestbestand
const gwPaintMin = () => Math.max(2,parseInt(gwSet().pmin||store("vb.gwpaintmin")||"2",10)||2);
export const artGwMinQ = r => { if(artGwNoMin(r)&&(ART.G?.minMode??"mod1")) return 0; if(artGwAir(r)&&!artGwAirOn()&&(ART.G?.minMode??"mod1")) return 0; const G=ART.G||{}, m=ART.G?G.minMode:"mod1", pm=ART.G?G.paintMin:gwPaintMin(); return m==="mod1"?(artGwModOn(r)?(artGwPaint(r)?pm:1):0):m==="mod"?(artGwModOn(r)?(r.packQty??r.qty):0):m==="all"?(r.packQty??r.qty):null; };
/* GW-Kategorien (Tommy, 29.11.): Bücher → „Tabletops / GW Bücher 10%MwSt“, alles andere → „Tabletops / Games Workshop“ */
function artGwCateg(book){ const cs=ART.lists?.cat||[], f=re=>cs.find(x=>re.test(x.name)); const c=book?(f(/gw\s*b(ü|ue)cher/i)):(f(/tabletop.*\/\s*games\s*workshop\s*$/i)||f(/\/\s*games\s*workshop\s*$/i)); return c?String(c.id):""; }
// GW-Zeilen → Anlage-Liste (auch für eingefügte Zeilen aus der Preisliste, Tommy 30.11.)
export function artGwListRows(sel){ const tl=ART.lists?.tax||[], t10=tl.filter(x=>!ewTaxBad(x)).find(x=>/UST_029/i.test(x.name))||tl.filter(x=>!ewTaxBad(x)).find(x=>x.amount===10)||tl.find(x=>/UST_029/i.test(x.name))||tl.find(x=>x.amount===10)||tl.find(x=>x.amount==null&&/(^|[^\d,.])10\s*%/.test(x.name)); /* Bücher: UST_029 ermäßigter Steuersatz 10 % (Tommy, 29.11.) */ if(sel.some(r=>r.book)&&!t10) toast("Keine Steuer mit 10 % in etron gefunden, Bücher bekommen die Standard-Steuer.",7000);
  return sel.map(r=>({name:artGwUseEn(r)?r.en:r.name,...(artGwUseEn(r)?{deName:r.name,deField:artGwDeField()}:{}),ean:r.ean,supcode:r.ss,mfrNo:r.ss,ekList:r.ek,ek:r.ek,vk:r.vk,minQty:r.qty,release:r.release,maker:"Games Workshop",pubHint:[r.sys,r.race].filter(Boolean).join(" "),tax:r.book&&t10?String(t10.id):"",gw:true,book:!!r.book,img:"gwimg:"+r.ssBare+(r.lang?"|"+r.lang:""),ssBare:r.ssBare,mod:r.mod,race:r.race,sys:r.sys,packQty:r.qty,st:r.book?'<span class="muted">Buch, 10 % USt</span> ':""})); }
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
      try{ const st0=G.st, o=await gwPortal({ss:String(r.ssBare).replace(/\s+(DE|EN)$/,""),nameOnly:true,lang:"EN"},{wait:true,stopped:()=>G.stop,say:t=>{ G.st=t?`… ${esc(t)} <button type="button" class="sm" id="gw-enstop">Anhalten</button>`:st0; draw(); const b=$("#gw-enstop"); if(b) b.onclick=()=>{ G.stop=true; }; }}); if(o?.stopped) break; if(o?.limited){ err="GW lässt gerade keine weiteren Suchen zu, bitte später fortsetzen."; break; }
        if(o?.login){ err="Bitte bei trade.games-workshop.com anmelden."; break; } const en=o&&!o.error&&!o.other?artGwEnFrom(o,r):""; if(en){ r.en=en; M[r.ssBare]=en; ok++; store("vb.gwen",JSON.stringify(M)); } else { none++; if(!err&&o?.error) err=o.error; } }
      catch(e){ err=String(e.message||e); if(/Erweiterung|unbekannt/i.test(err)) break; } }
    G.busy=false; G.compared=false; G.st=`<span class="ok">✓ Englische Namen: ${ok} gefunden</span>${none?` · ${none} ohne Treffer`:""}${err?` · <span class="bad">${esc(err)}</span>`:""}${G.stop?" (angehalten)":""}. Bitte in der Tabelle „Englische Namen“ prüfen, dann „Englische Namen verwenden“ anhaken und „Preise vergleichen“.`; draw(); };
}
// Weggefallen (Tommy, 08.12.): GW-Einkaufszeilen in etron ohne Zeile in der neuen Liste; Vorschlag „vermutlich neuer SS-Code“ über ähnlichen Namen
async function gwGone(draw){ const G=ART.G; G.gone=null; G.goneErr=""; if(!ART.f.supplier) artPickSup(/games\s*workshop/i); /* vb-v374 */ const sup=ART.f.supplier; if(!sup) return; G.st="… suche GW-Artikel aus etron, die in der Liste fehlen"; draw();
  try{ const rr=await etronCall("asm_prices",{supplier:sup,skus:G.rows.map(r=>r.supcode).filter(Boolean).slice(0,3000),eans:G.rows.map(r=>r.ean).filter(Boolean).slice(0,3000),hf:artMap().herst||"",otherIds:true}); const got=new Set(G.rows.filter(r=>r.pid).map(r=>r.pid));
    G.gone=(rr.other||[]).filter(o=>o.id&&!got.has(o.id)); gwPairNow(); }catch(e){ G.goneErr=String(e.message||e); } }
function gwPairNow(){ const G=ART.G; if(!G?.gone) return; const nw=artGwNew(); G.goneCand=nw; paPair(G.gone.filter(o=>!o.linked),nw.map(r=>({name:r.name,alt:r.en||""}))); }
// Was wird bei „Preise übernehmen“ wirklich geschrieben? EAN und Lief.-Nr. nur mit eigenem Haken
export const gwWork = r => { const p=r.pv; if(!p) return false; return p.ch.some(c=>c!=="EAN"&&c!=="Lief.-Nr."&&c!=="Packung"&&(c!=="Name"||!!ART.G?.names||artGwUseEn(r)))||p.lineCh.length>0||(p.ch.includes("EAN")&&!!r.eanOn)||(p.ch.includes("Lief.-Nr.")&&!!r.codeOn); };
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
export function artGwNew(){ const G=ART.G; return G?G.rows.filter(r=>r.checked&&!r.pid&&!r.amb&&r.vk):[]; }
// Treffer aus etron einer Listenzeile zuordnen; gibt die gefundenen Artikel zurück
export function gwHit(r,d){ const H=artHard(d), he=H.filter(x=>/EAN/.test(x.why)); let h=[...new Set((he.length?he:H).map(x=>x.id))];
  // gleicher SS Code mit Sprache (DE/EN), aber andere EAN: kein Treffer. Ohne Sprache (z. B. Farben 21-01) zählt der SS Code (Tommy, 29.11.)
  r.eanCand=null; r.linked=false; r.eanOn=false; r.codeOn=false; if(!he.length&&r.lang&&r.ean&&!gwPackRow(r)&&H.length&&H.every(x=>x.barcode&&String(x.barcode)!==r.ean)){ r.eanCand=H.map(x=>({id:x.id,name:x.name,barcode:String(x.barcode||"")})); h=[]; }
  r.checked=true; r.pid=h.length===1?h[0]:null; r.amb=h.length>1; r.viaEan=!!he.length; r.pv=null; r.done=false; return H.filter((x,i)=>h.includes(x.id)&&H.findIndex(y=>y.id===x.id)===i); }
export async function gwMatch(draw){ const G=ART.G; let good=false;  G.busy=true; G.stop=false; G.compared=false; draw(); let n=0;
    try{ for(let i=0;i<G.rows.length&&!G.stop;i+=120){ const part=G.rows.slice(i,i+120); G.st=`… gleiche ab: ${i} von ${G.rows.length}`; draw(); const d=await artDupes(part,{keepArch:true});
        part.forEach((r,j)=>{ gwHit(r,d[j]); if(r.pid) n++; }); }
      // zwei Zeilen (z. B. DE und EN mit gleichem SS Code) treffen ohne EAN denselben etron-Artikel → nicht raten, beide überspringen
      { const by={}; for(const r of G.rows) if(r.pid) (by[r.pid]=by[r.pid]||[]).push(r); for(const L of Object.values(by)) if(L.length>1){ const e=L.filter(r=>r.viaEan); for(const r of L) if(!(e.length===1&&r===e[0])){ r.pid=null; r.amb=true; n--; } } }
      G.checked=true; artGwNew().forEach(r=>{ if(r.nOn==null) r.nOn=artGwModOn(r); }); await gwGone(draw); G.st=`<span class="ok">✓ Abgleich fertig: ${n} Artikel in etron gefunden, ${artGwNew().length} nicht.</span> Vorhandene: „Preise vergleichen“. Fehlende: unten auswählen und übernehmen.${G.gone?.length?` ${G.gone.length} GW-Artikel aus etron fehlen in der Liste (weggefallen${G.gone.some(o=>o.sug!=null)?", teils vermutlich mit neuem SS-Code":""}).`:""}`; good=!G.stop; }
    catch(e){ G.st=`<span class="bad">✗ ${esc(e.message||e)}</span>`; } G.busy=false; draw(); return good; }
export async function gwCompare(draw,o={}){ const G=ART.G; let good=false;  const hits=G.rows.filter(r=>r.pid); G.busy=true; G.stop=false; draw();
    try{ for(let i=0;i<hits.length&&!G.stop;i+=50){ const part=hits.slice(i,i+50); G.st=`… lese Preise aus etron: ${i} von ${hits.length}`; draw();
        const res=await etronCall("art_prices",{dry:true,show:!!o.show,supplier:ART.f.supplier||"",hf:artMap().herst||"",deField:artGwDeField(),items:part.map(r=>({id:r.pid,vk:r.vk,ek:r.ek,code:r.supcode,ean:gwPackRow(r)?"":r.ean||"",name:artGwUseEn(r)?r.en:G.names||o.names?r.name:"",deName:artGwUseEn(r)?r.name:"",herst:r.ss,minq:artGwMinQ(r),...(o.pack?{pack:r.qty}:{})}))}); G.xbc=res.xbc||""; for(const o of res.rows||[]){ const r=part.find(x=>x.pid===o.id); if(r){ r.pv=o.err?null:o; r.on=o.active!==false; if(o.ch?.includes("EAN")) r.eanOn=!!G.xbc; } } }
      G.compared=true; const ch=hits.filter(r=>r.pv&&(r.pv.ch.length||r.pv.lineCh.length)).length; G.st=`<span class="ok">✓ Verglichen: ${ch} von ${hits.length} Artikeln haben andere Preise.</span> Bitte prüfen, dann „Preise übernehmen“.`; good=!G.stop; }
    catch(e){ G.st=`<span class="bad">✗ ${esc(e.message||e)}</span>`; } G.busy=false; draw(); return good; }
export function gwDraw(){ const el=$("#art-gw"); if(!el) return;
    // vb-v358 (Tommy, 16.12.): beim Neuzeichnen Scrollposition (Tabellen + Seite) und Fokus behalten, sonst springt die Liste nach oben
    const bx=[...el.querySelectorAll(".tablebox")].map(b=>({id:b.id,t:b.scrollTop,l:b.scrollLeft})), sx=scrollX, sy=scrollY, ae=document.activeElement, car=ae&&ae.id&&el.contains(ae)&&/^(text|search)$/.test(ae.type||"")?ae.selectionStart:null, fk=ae&&el.contains(ae)?(ae.dataset?.gwo!=null?`[data-gwo="${CSS.escape(ae.dataset.gwo)}"]`:ae.id?"#"+CSS.escape(ae.id):null):null;
    el.innerHTML=gwBoxHtml(); bindGw();
    const nb=[...el.querySelectorAll(".tablebox")]; bx.forEach((o,i)=>{ const b=(o.id&&el.querySelector("#"+CSS.escape(o.id)))||(!o.id&&nb[i]&&!nb[i].id?nb[i]:null); if(b){ b.scrollTop=o.t; b.scrollLeft=o.l; } });
    if(scrollX!==sx||scrollY!==sy) scrollTo(sx,sy);
    if(fk){ const f=el.querySelector(fk); if(f&&!f.disabled){ try{ f.focus({preventScroll:true}); if(f.select&&f.dataset.gwo!=null) f.select(); else if(car!=null&&f.setSelectionRange) f.setSelectionRange(car,car); }catch(e){} } } }
function bindGw(){ const draw=gwDraw; if(ART.tab==="gw"){ gwWkBind(); gwAskBind(); } const G=ART.G; if(!G) return; { const d=$("#gw-adv"); if(d) d.ontoggle=()=>{ if(d.open===!!ART.gwAdv) return; ART.gwAdv=d.open; app.classList.toggle("gwsimple",!d.open); draw(); }; } if(ART.tab==="gw"&&!ART.gwAdv) return;
  const sv=$("#gw-vk"), se=$("#gw-ek"); if(sv) sv.onchange=()=>{ G.vkCol=sv.value; artGwApply(); G.compared=false; draw(); }; if(se) se.onchange=()=>{ G.ekCol=se.value; artGwApply(); G.compared=false; draw(); };
  const x=$("#gw-x"); if(x) x.onclick=()=>{ gwOneReset(); ART.G=null; draw(); };
  artGwEnBind(G,draw);
  { const ga=$("#gw-air"); if(ga) ga.onchange=async()=>{ store("vb.gwair",ga.checked?"1":"0"); await gwSetSave({air:ga.checked}); if(G.compared){ G.compared=false; G.st=`<span class="muted">Air-Einstellung geändert: bitte „Preise vergleichen“ noch einmal.</span>`; } draw(); }; }
  const gn=$("#gw-names"), gm=$("#gw-minm"); if(gn) gn.onchange=()=>{ G.names=gn.checked; G.compared=false; draw(); }; if(gm) gm.onchange=()=>{ G.minMode=gm.value; G.compared=false; draw(); }; const gp=$("#gw-pmin"); if(gp) gp.onchange=()=>{ G.paintMin=Math.max(2,parseInt(gp.value,10)||2); gp.value=G.paintMin; store("vb.gwpaintmin",String(G.paintMin)); gwSetSave({pmin:G.paintMin}); G.compared=false; draw(); }; const st=$("#gw-stop"); if(st) st.onclick=()=>{ G.stop=true; };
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
  const ck=$("#gw-chk"); if(ck) ck.onclick=()=>gwMatch(draw);
  document.querySelectorAll("[data-gwmod]").forEach(c=>c.onchange=()=>{ const all=[...document.querySelectorAll("[data-gwmod]")]; artGwModSave(all.filter(x=>x.checked).map(x=>x.dataset.gwmod)); if(G.checked) artGwNew().forEach(r=>r.nOn=artGwModOn(r)); if(G.compared){ G.compared=false; G.st=`<span class="muted">Module geändert: bitte „Preise vergleichen“ noch einmal, damit Mindestbestand und Regeln neu berechnet werden.</span>`; } draw(); });
  const gim=$("#gw-imgm"); if(gim) gim.onchange=()=>{ G.imgMode=gim.value; };
  const gr=$("#gw-imgreset"); if(gr) gr.onclick=()=>{ artGwImgDone(null); G.st="Bilder-Abgleich startet beim nächsten Mal von vorne."; draw(); };
  const gi=$("#gw-img"); if(gi) gi.onclick=async()=>{ if(ART.gwImgRun) return toast("Es werden gerade schon Bilder bei GW geholt.",4000); const DN=artGwImgDone(), hitsAll=G.rows.filter(r=>r.pid), hits=hitsAll.filter(r=>!DN[r.pid]), skipped=hitsAll.length-hits.length, all=G.imgMode!=="miss"; G.busy=true; G.stop=false; draw(); let add=0, repl=0, same=0, bad=0, firstErr=""; const miss=[], todo=[];
    try{ for(let i=0;i<hits.length&&!G.stop;i+=60){ G.st=`… lese Bilder aus etron: ${i} von ${hits.length}`; draw(); const part=hits.slice(i,i+60); const r=await etronCall("art_noimg",{ids:part.map(x=>x.pid),withImg:all}); const s=new Set(r.ids||[]), im={}; for(const x of r.imgs||[]) im[x.id]=x.img;
        for(const x of part){ if(s.has(x.pid)) todo.push({r:x,old:null}); else if(all&&im[x.pid]) todo.push({r:x,old:im[x.pid]}); } }
      for(let i=0;i<todo.length&&!G.stop;i++){ const {r,old}=todo[i]; G.st=`… GW-Bild ${i+1} von ${todo.length}: ${esc(r.ssBare)} ${esc(r.name)} (neu ${add}, ersetzt ${repl}, aktuell ${same}, ohne Treffer ${bad})`; draw();
        const st0=G.st, img=await artGwImage(r.ssBare+(r.lang?"|"+r.lang:""),{wait:true,stopped:()=>G.stop,say:t=>{ G.st=t?`… ${esc(t)} (${i} von ${todo.length} erledigt)`:st0; draw(); }}); if(G.stop&&!img) break; if(!img){ if(!ART.imgInfo?.none){ bad++; miss.push(r.ssBare); if(ART.imgInfo?.limited||/anmelden|1\.21|1\.66/.test(ART.imgErr)) throw new Error(ART.imgErr); if(add+repl+same===0&&bad>=5) throw new Error("Die ersten 5 Artikel ergaben kein GW-Bild, abgebrochen. "+ART.imgErr); continue; } bad++; miss.push(r.ssBare); if(!firstErr) firstErr=ART.imgErr; if(add+repl+same>0) artGwImgMark(r,"kein GW-Bild"); else if(bad>=5) throw new Error("Die ersten 5 Artikel ergaben kein GW-Bild, abgebrochen. "+firstErr); continue; }
        if(ART.imgInfo?.other){ if(!old) artGwImgAsk({pid:r.pid,name:r.pv?.name||r.name,ss:r.ssBare,lang:r.lang,title:ART.imgInfo.title,img,old:false}); else artGwImgMark(r,"nur andere Sprache"); continue; } if(old){ const d=await artImgDiff(old,img); if(d&&d.same){ same++; artGwImgMark(r,"aktuell"); continue; } }
        try{ const u=await etronCall("art_update",{id:r.pid,image:img,imgReplace:!!old,map:artMap()}); if((u.changes||[]).some(x=>/Bild/.test(x))){ old?repl++:add++; artGwImgMark(r,old?"ersetzt":"ergänzt"); } else { bad++; miss.push(r.ssBare); } }catch(e){ bad++; miss.push(r.ssBare+" ("+(e.message||e)+")"); } }
      G.st=`<span class="ok">✓ Bilder: ${add} ergänzt, ${repl} veraltete ersetzt, ${same} schon aktuell</span>${skipped?` · ${skipped} schon früher erledigt (übersprungen)`:""}${bad?` · <span class="bad">${bad} ohne GW-Bild</span>${miss.length?`: ${esc(miss.slice(0,30).join(", "))}${miss.length>30?" …":""}`:""}`:""}${G.stop?" (angehalten)":""}`; }
    catch(e){ G.st=`<span class="bad">✗ ${esc(e.message||e)}</span> (bis dahin ${add} ergänzt, ${repl} ersetzt)`; } G.busy=false; draw(); };
  const pv=$("#gw-pv"); if(pv) pv.onclick=()=>gwCompare(draw);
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
      try{ if(!ART.f.supplier) artPickSup(/games\s*workshop/i); /* vb-v374: Lieferant wird nicht mehr gemerkt */ const res=await etronCall("art_prices",{supplier:ART.f.supplier||"",hf:artMap().herst||"",deField:artGwDeField(),items:part.map(r=>({id:r.pid,vk:r.pv.ch.includes("VK")?r.vk:null,ek:r.pv.ch.includes("EK")||r.pv.lineCh.length?r.ek:null,code:r.supcode,setCode:r.pv.ch.includes("Lief.-Nr.")&&!!r.codeOn,ean:r.pv.ch.includes("EAN")&&r.eanOn?r.ean:"",setEan:r.pv.ch.includes("EAN")&&!!r.eanOn,name:r.pv.ch.includes("Name")&&(G.names||artGwUseEn(r))?(artGwUseEn(r)?r.en:r.name):"",deName:r.pv.ch.includes("DE-Name")?r.name:"",herst:r.pv.ch.includes("Herstellercode")?r.ss:"",minq:r.pv.ch.includes("Min")?artGwMinQ(r):null}))}); for(const o of res.rows||[]){ const r=part.find(x=>x.pid===o.id); if(r){ if(o.err) r.err=o.err; else { r.done=true; ok++; } } } }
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
export async function mktApp(ean, sku){ ean=String(ean||"").replace(/\D/g,""); const h=await mktHeo(ean).catch(()=>({note:"heo-Fehler"})), b=mktBurst(ean,sku);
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
    const eanChg=!!(it.ean&&r.ean&&!gtinEq(it.ean,r.ean)&&!(it.xbc||[]).some(e=>gtinEq(e,r.ean))), codeChg=!!(it.line&&it.line.code&&r.sku&&it.line.code.toUpperCase()!==r.sku.toUpperCase()), fix=(eanChg&&!!P.eanOn?.[key])||(codeChg&&!!P.codeOn?.[key]);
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
  L.rows=body.slice(0,300).map(r=>({url:(u=>isCube(u)||isCubeDe(u)||isBurst(u)||isHeo(u)||isBf(u)||isAsm(u)||isAmigo(u)||isPg(u)||isKm(u)?u:"")(g(r,"url")),name:g(r,"name"),supcode:g(r,"supcode"),code:g(r,"code"),ean:g(r,"ean").replace(/\D/g,""),ek:priceOf(g(r,"ek")),vk:vkHalf(priceOf(g(r,"vk"))),qty:parseInt(g(r,"qty"),10)||null,...(g(r,"desc")?{desc:g(r,"desc")}:{}),...(rl=>({release:rl.iso,...(rl.txt?{note:"Release: "+rl.txt,relShort:"Release: "+rl.txt}:{})}))(artRelParse(g(r,"release"))),on:true,st:""})).filter(r=>r.name||r.supcode||r.code||r.ean);
  for(const r of L.rows){ const n=artListDispN(r.name); if(n>1){ r.dispN=n; r.name=r.name.replace(/^VKK\s+/i,"").replace(/\bdisp(?:lay)?\.?\s*(\d{1,3})\b/i,"Display").replace(/\s{2,}/g," ").trim(); } } /* vb-v324: Display als Set aus N Boostern (Lorcana „Disp 24“ → Name „… Display“, VKK = Verkaufskarton weg) */
  L.checked=false; L.more=Math.max(0,body.length-300);
  /* vb-v323: Lieferant kommt aus den Links der Liste, nicht aus dem Formular (Fehler 10.12.: Army-Painter-Links von cubegolem.si landeten bei Asmodee) */
  { const u=L.rows.map(r=>r.url).filter(Boolean); const ids=[...new Set(u.map(artSupIdFor).map(String))]; if(u.length&&ids.length===1&&ids[0]!=="null"&&ids[0]!=="undefined"){ if(String(ART.f.supplier)!==ids[0]){ ART.f.supplier=ids[0]; artDefSave({supplier:ART.f.supplier}); } toast(`Lieferant aus den Links übernommen: ${artSupName()}`,6000); } } }
/* vb-v323: Lieferant (etron-ID) zu einem Lieferanten-Link; null = unbekannt/Liste nicht geladen */
function artSupIdFor(u){ if(!u) return null; const all=(ART.lists?.sup||[]).concat(ART.supX||[]); const f=re=>all.find(x=>re.test(x.name))?.id??null;
  if(isKm(u)) return f(/kosmos/i); if(isPg(u)) return f(/pegasus/i); if(isBurst(u)) return all.find(x=>+x.id===BS_ID)?.id??f(/\bburst\b/i); if(isAmigo(u)) return f(/amigo/i); if(isAsm(u)) return f(/asmodee/i); if(isBf(u)) return f(/blackfire/i);
  if(isCubeDe(u)) return all.find(x=>+x.id===CG_DE_ID)?.id??f(/cube\s*golem.*deutschland/i); if(isCube(u)) return f(/cube\s*golem(?!.*deutschland)/i); if(isHeo(u)) return f(/\bheo\b/i); return null; }
function artSupReFor(u){ return isKm(u)?/kosmos/i:isPg(u)?/pegasus/i:isBurst(u)?/\bburst\b/i:isAmigo(u)?/amigo/i:isAsm(u)?/asmodee/i:isBf(u)?/blackfire/i:isCubeDe(u)?/cube\s*golem.*deutschland/i:isCube(u)?/cube\s*golem(?!.*deutschland)/i:isHeo(u)?/\bheo\b/i:null; }
/* vb-v323: Zeilen, deren Link zu einem anderen Lieferanten gehört als oben gewählt → Anlegen/Übernehmen sperren */
function artSupClash(rows){ const sel=String(ART.f.supplier||""); const bad=[]; for(const r of rows){ if(!r.url) continue; const id=artSupIdFor(r.url); if(id==null){ if(!(ART.lists?.sup||[]).length) bad.push({r,why:"Lieferantenliste noch nicht geladen"}); continue; } if(String(id)!==sel&&!artSupReFor(r.url)?.test(artSupName())) bad.push({r,id}); } return bad; }
function artSupClashMsg(bad){ if(!bad.length) return ""; const nm=id=>((ART.lists?.sup||[]).concat(ART.supX||[]).find(x=>String(x.id)===String(id))?.name)||"?"; const ex=bad.find(b=>b.id!=null); return `Achtung: ${bad.length} Zeile(n) gehören laut Link ${ex?`zu „${nm(ex.id)}“`:"zu einem anderen Lieferanten"}, oben gewählt ist „${artSupName()}“. Bitte oben den richtigen Lieferanten wählen (bei gemischten Links die Liste je Lieferant aufteilen).`; }
export function artListSet(rows, kind, from){ ART.L={src:kind+(from?" ("+from+")":""),setName:from||"",heo:/^heo/.test(kind),bf:/^Blackfire/.test(kind),asm:/^Asmodee/.test(kind),rows:rows.map(r=>({...r,...(r.name?{name:artBrandName(r.name,r.maker)}:{}),on:r.on!==false,st:r.st||""})),checked:false}; /* Zubehör-Marke vorne (Tommy, 12.12.) */
  if(ART.L.bf) for(const r of ART.L.rows){ const n=artListDispN(r.name); if(n>1&&r.dispN==null) r.dispN=n; } /* vb-v331 (Tommy 11.12., Naruto): Blackfire-Displays „(24 Packs)“ als Set aus N Einheiten (Booster/Deck/Double Pack), vorher Einzelartikel */ if(/^Blackfire/.test(kind)) artPickSup(/blackfire/i); if(/^Asmodee/.test(kind)) artPickSup(/asmodee/i); if(/^heo/.test(kind)&&!ART.f.supplier){ artPickHeo(); if(ART.f.supplier) artDefSave({supplier:ART.f.supplier}); } render();
  // heo: gekürzte Namen und fehlende EAN gleich von den heo-Seiten holen (Tommy, 28.11.)
  if(/^heo/.test(kind)) setTimeout(()=>$("#artl-det")?.click(),300); }
// Kategorien je Zeile vorschlagen
export function artListSug(L){ for(const r of L.rows){ if(r.done) continue; { /* vb-v301: Vorschläge je Zeile merken (640+ Zeilen) */ const sk=[r.name,r.maker,r.pubHint,r.book,r.gw,r.asm,L.asm,ART.f.categ,r.pub,r.pub2,r.categ].join("\u0001"); if(r._sugK===sk&&r._sugL===ART.lists) continue; r._sugL=ART.lists; } if(!r.pub||r.pub===r.pubAuto){ const ap=artAutoPub(r.pubHint?r.name+" "+r.pubHint.replace(/\bAOS\b/g,"Age of Sigmar").replace(/\b40K\b/gi,"Warhammer 40000").replace(/\bPaint\b/gi,"Paint Paints Farben Farbe"):r.name, r.gw?/games\s*workshop|warhammer/i:null, r.gw?"":r.maker); /* GW nur in GW-Kategorien (Tommy, 29.11.) */ const ap2=L.asm||r.asm?artAsmPubFix(ap):ap; if(ap2){ r.pub=ap2; r.pubAuto=ap2; } else if(ap&&r.pub===ap) r.pub=""; }
    if(!r.gw&&(r.pub2==null||r.pub2===r.pub2Auto)){ const q2=artAutoPub2(r.name,r.pub); r.pub2=q2; r.pub2Auto=q2; }
    if(!r.categ||r.categ===r.categAuto){ const ac=r.gw?artGwCateg(r.book):ART.f.categ==="auto"?(r.maker&&!r.gw?artCategFor(r.name,r.maker):artAutoCateg(r.pubHint?r.name+" "+r.pubHint:r.name)):(ART.f.categ||""); r.categ=ac; r.categAuto=ac; } r._sugK=[r.name,r.maker,r.pubHint,r.book,r.gw,r.asm,L.asm,ART.f.categ,r.pub,r.pub2,r.categ].join("\u0001"); } }
function artListHtml(){ const L=ART.L; if(!L||!L.rows||L.wk) return ""; if(!ART.lists?.cat&&!ART.loading&&(ART.listN||0)<3&&Date.now()-(ART.listT||0)>8000){ ART.listT=Date.now(); ART.listN=(ART.listN||0)+1; setTimeout(()=>artLoadLists(),0); } artListSug(L); const rows=L.rows, n=rows.filter(r=>r.on).length, busy=!!L.busy, vis=artListVis(L), shown=vis.slice(0,L.show||100);
  const mapUi=L.raw?`<details ${L.checked?"":"open"}><summary>Spalten zuordnen (${esc(L.src)})</summary><div class="form"><label class="row" style="gap:8px"><input type="checkbox" id="artl-head" ${L.hasHead?"checked":""}> Erste Zeile sind Überschriften</label>
    ${ART_COLS.map(([k,lab])=>`<label>${lab}<select data-artmap="${k}"><option value="">– nicht vorhanden –</option>${L.raw[0].map((h,i)=>`<option value="${i}" ${L.map[k]===i?"selected":""}>${esc(L.hasHead?h||"Spalte "+(i+1):"Spalte "+(i+1)+": "+String(h).slice(0,25))}</option>`).join("")}</select></label>`).join("")}</div></details>`:"";
  return `${mapUi}<p><b>${rows.length} Zeilen</b> aus ${esc(L.src)}${L.more?`, ${L.more} weitere nicht übernommen (höchstens 300 auf einmal)`:""}. ${L.heo?"Die Namen in der heo-Bestellung sind gekürzt. „Details von heo holen“ liest für jede Zeile die heo-Seite (voller Name, EAN, UVP, Bild).":""}</p>
    <div class="row">${L.heo||L.wpn||L.bf||L.asm||L.mk==="kosmos"||rows.some(r=>r.mk==="kosmos")||rows.some(r=>r.url&&!r.cg)?`<button type="button" id="artl-det" ${busy?"disabled":""}>${L.mk==="kosmos"?"Texte, Bilder und Attribute von kosmos.de holen":L.wpn?"EK und Details von Cubegolem holen":L.heo?"Details von heo holen":L.bf?"Details von Blackfire holen":L.asm?"Details von Asmodee holen":"Details holen (heo/Cubegolem/Blackfire/Asmodee)"}</button>`:""}<button type="button" id="artl-chk" ${busy?"disabled":""}>Mit etron abgleichen</button>
      ${(()=>{ const m=artSupClashMsg(artSupClash(rows.filter(r=>r.on||artHard(r.dup).length))); return m?`<p class="bad" id="artl-supw" style="flex-basis:100%">${esc(m)}</p>`:""; })()}<button type="button" class="pri" id="artl-go" ${!L.checked||!n||busy?"disabled":""} title="${L.checked?"":"Bitte zuerst mit etron abgleichen"}">Ausgewählte anlegen (${n})</button>${busy?`<button type="button" id="artl-stop">Anhalten</button>`:""}${L.checked&&rows.some(r=>artHard(r.dup).length&&!r.upDone)?`<button type="button" id="artl-upd" ${busy?"disabled":""}>${L.updReady?`Angehakte übernehmen (${rows.filter(r=>r.pick?.size&&!r.upDone).length} Artikel)`:`Vorhandene prüfen (${rows.filter(r=>artHard(r.dup).length&&!r.upDone).length}): was fehlt, was weicht ab`}</button>${can("fix")?`<label class="muted" title="Für Artikel mit genau einer Lieferantenzeile eines anderen Lieferanten: diese auf den oben gewählten Lieferanten umstellen, statt eine zweite Zeile anzulegen."><input type="checkbox" id="artl-suprepl" ${ART.supRepl?"checked":""}> falschen Lieferanten ersetzen</label>`:""}`:""}${L.updReady?artPickAllHtml(rows):""}<button type="button" id="artl-x" ${busy?"disabled":""}>Liste verwerfen</button></div>${L.checked&&ART.f.supplier&&rows.some(r=>artHard(r.dup).length)?artSwitchHtml(L):""}
    <p class="muted">${L.checked?"Abgeglichen. Zeilen, die es in etron schon gibt, sind abgewählt.":"Noch nicht abgeglichen."} Neue Verkaufspreise ohne UVP bitte in der Tabelle eintragen. Lieferant, Kategorie, Steuer und Typ kommen aus „Gemeinsame Einstellungen“ oben.</p>
    ${artMap().pub&&ART.lists?.pub?`<p class="row" style="gap:6px">Produktkategorie für alle ausgewählten Zeilen: <select id="artl-catall"><option value="">– wählen –</option>${(ART.lists?.cat||[]).map(x=>`<option value="${x.id}">${esc(x.name)}</option>`).join("")}</select></p><p class="row" style="gap:6px">Onlineshop-Kategorie für alle ausgewählten Zeilen: <select id="artl-puball"><option value="">– wählen –</option>${ART.lists.pub.map(x=>`<option value="${x.id}">${esc(x.name)}</option>`).join("")}</select></p>`:""}
    ${(L.cg||L.bs)&&rows.some(r=>artNeedVars(r)&&!r.done)?`<p class="row" style="gap:6px">Deck-Namen für Commander/Scene Box von WPN: <input id="artl-wpnurl" value="${esc(L.wpnUrl||cgWpnGuess(rows.find(r=>artNeedVars(r))))}" style="width:420px"> <button type="button" id="artl-wpnvars" ${busy?"disabled":""}>Deck-Namen von WPN holen</button><span>${L.wpnSt||""}</span></p>`:""}
    <p class="row" style="gap:6px">Produktbilder (WPN-ZIP oder PNG/JPG, auch mehrere): <input type="file" id="artl-zip" accept=".zip,.png,.jpg,.jpeg" multiple> <span class="muted">${ART.zimgs?.length?`${ART.zimgs.length} Bilder geladen (${["DE","EN"].map(l=>l+" "+ART.zimgs.filter(z=>z.m.lang===l).length).join(", ")}), ${rows.filter(r=>r.zimg!=null).length} Zeilen zugeordnet`:""}${ART.zipSt||""}</span></p>
    ${artFltHtml(L)}
    <div class="tablebox"><table><thead><tr><th><input type="checkbox" id="artl-all" title="alle Zeilen ${L.flt&&L.flt!=="all"?"dieses Filters ":""}an-/abwählen" ${vis.length&&vis.every(i=>rows[i].on||rows[i].done)?"checked":""}></th><th>Name</th>${ART.zimgs?.length?"<th>Bild</th>":""}<th>Produktkategorie</th>${artMap().pub?`<th>Onlineshop-Kategorie</th>`:""}<th>Lief.-Nr.</th><th>EAN</th><th>EK</th><th>VK</th><th>Menge</th><th>Status</th></tr></thead><tbody>
    ${shown.map(i=>{ const r=rows[i]; return `<tr${artHard(r.dup).length?' class="dim"':""}><td><input type="checkbox" data-artr="${i}" ${r.on?"checked":""} ${r.done?"disabled":""}></td>
      <td>${artNewPill(r)}<input data-artc="${i}" data-k="name" value="${esc(r.name)}" style="min-width:260px">${r.short&&!r.full?' <span class="muted" title="In der Bestellung gekürzt">gekürzt</span>':""}${r.dispN!==undefined?`<br><span class="muted">Set aus <input data-artc="${i}" data-k="dispN" value="${esc(r.dispN||"")}" style="width:3.5em" inputmode="numeric"> ${esc(artUnitPl(r.name))} (${esc(artUnitPl(r.name,1))} wird mit angelegt bzw. aus der Liste genommen)</span>`:""}${artPackN(r.name)>1||artIsAssorted(r.name)?`<br><span class="${artNeedVars(r)?"bad":"muted"}">${artNeedVars(r)?`Pflicht: die ${artPackN(r.name)} Deck-Namen (je eine Zeile, jedes Deck wird ein eigener Artikel)${r.varsWpn?", Vorschlag von WPN":""}:`:"Verschiedene Varianten (je eine Zeile, z. B. Box-/Deck-Namen; leer = ein Artikel):"}</span><br><textarea data-artc="${i}" data-k="vars" rows="${artNeedVars(r)?Math.max(3,artPackN(r.name)):3}" style="min-width:260px">${esc(r.vars||"")}</textarea>${r.varsWpn?`<br><label><input type="checkbox" data-artvok="${i}" ${r.varsOk?"checked":""}> Namen geprüft</label>`:""}${artVarList(r).length?`<br><span class="muted">→ ${artVarList(r).length} Artikel: ${artVarList(r).map(x=>"„"+esc(artVarName(artVarBase(r.name),x))+"“").join(", ")}; ohne EAN, gleiche Lief.-Nr.${artPackN(r.name)>1?`, EK der Zeile ÷ ${artPackN(r.name)}, VK wie eingetragen (pro Stück), Mindestmenge ${artPackN(r.name)}`:""}</span>`:artNeedVars(r)?`<br><span class="bad">→ ${esc(artVarsBad(r))}</span>`:artPackN(r.name)>1?`<br><span class="muted">→ angelegt wird nur „${esc(artVarBase(r.name))}“ (Einzelstück, ohne EAN), EK der Zeile ÷ ${artPackN(r.name)}, VK wie eingetragen (pro Stück), Mindestmenge ${artPackN(r.name)}</span>`:""}`:""}${r.ctx?`<br><span class="muted" title="${esc(r.ctx)}">WPN: ${esc(r.ctx.slice(-70))}</span>`:""}</td>${ART.zimgs?.length?`<td style="min-width:200px">${r.zimg!=null?`<img src="${zipThumb(r.zimg)}" alt="" style="height:56px;max-width:90px;object-fit:contain;display:block">${r.zgal?.length?`<span class="muted">+ ${r.zgal.length} Galeriebild(er)</span><br>`:""}`:""}<select data-artzimg="${i}" style="max-width:200px"><option value="">${r.img?"– Bild vom Lieferanten –":"– kein Bild –"}</option>${ART.zimgs.map((z,j)=>({z,j})).filter(({z})=>{ const l=zipRowLang(r); return !l||!z.m.lang||z.m.lang===l; }).map(({z,j})=>`<option value="${j}" ${r.zimg===j?"selected":""}>${esc(z.name)}</option>`).join("")}</select></td>`:""}<td>${artLazySel("artcat",i,ART.lists?.cat,r.categ,"– bitte wählen –","min-width:230px")}</td>${artMap().pub?`<td>${artLazySel("artpub",i,ART.lists?.pub,r.pub,"– bitte wählen –","min-width:230px")}<div style="margin-top:3px">${artLazySel("artpub2",i,ART.lists?.pub,r.pub2,"– 2. Kategorie: keine –","min-width:230px","2. Webshop-Kategorie (optional)")}</div></td>`:""}
      <td class="mono">${L.wpn?`<input data-artc="${i}" data-k="url" value="${esc(r.url||"")}" placeholder="Cubegolem-Link" style="width:150px">${r.supcode?`<br>${esc(r.supcode)}`:""}`:r.url?`<a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.supcode)}</a>`:esc(r.supcode)}</td><td><input data-artc="${i}" data-k="ean" value="${esc(r.ean)}" style="width:130px" placeholder="${artNoEan(r.name)?"vergibt etron":L.heo?"kommt von heo":""}"></td>
      <td>${r.ekList!=null?esc(fmtPrice(r.ekList))+(r.disc?` <span class="muted">− ${esc(String(r.disc).replace(".",","))} %</span><br><span class="muted">= ${esc(fmtPrice(r.ek))}</span>`:""):L.wpn?`<input data-artc="${i}" data-k="ek" value="${r.ek!=null?esc(String(r.ek).replace(".",",")):""}" style="width:80px" placeholder="netto">`:r.ek!=null?esc(fmtPrice(r.ek)):"–"}${artInvHint(r)}</td><td><input data-artc="${i}" data-k="vk" value="${r.vk!=null?esc(String(r.vk).replace(".",",")):""}" style="width:80px"><span id="artmg-${i}">${artRowMarge(r)}</span></td><td>${r.qty??""}</td>
      <td id="artst-${i}">${artStHtml(r,i)}</td></tr>`; }).join("")}</tbody></table></div>${artMoreHtml(L,vis,shown)}`; }
function artStHtml(r,i){ const L=ART.L; return `${artDeckNoN(r.name)&&!r.done?`<span class="bad">${esc(ART_DECKNON_MSG)}</span><br>`:""}${r.miss?.length&&!r.done?`<span class="bad">fehlt: ${esc(r.miss.join(", "))}</span><br>`:""}${r.freeNote?`<span class="muted">${esc(r.freeNote)}</span><br>`:""}${r.st||""}${r.pairs?`<details><summary class="muted">Gelesene Angaben</summary><table>${r.pairs.map(([k,x])=>`<tr><td>${esc(k)}</td><td>${esc(String(x).slice(0,80))}</td></tr>`).join("")}</table>${r.textHead?`<p class="muted" style="white-space:pre-wrap;max-width:420px">${esc(r.textHead)}</p>`:""}</details>`:""}${artHard(r.dup).length?`<span class="bad">gibt es schon:</span> ${artHard(r.dup).map(x=>`${esc(x.name)} <span class="muted">(ID ${x.id}, ${esc(x.why)})</span>${artLink(x.id,x.product_tmpl_id)}${artPreBtn(x.id,x.code,r.name,r.vk,r.release)}`).join("; ")}${r.upd?.length&&!r.upDone?artOptHtml(r.upd,r.pick,"artpk",i):""}${r.upMsg?`<br>${r.upMsg}`:""}`:L.checked&&!r.done?'<span class="ok">neu</span> '+artHintHtml(r.dup):""}`; }
// vb-v301 (Tommy, 08.12., 640+ Zeilen): Filter + 100 Zeilen je Seite, Auswahllisten erst beim Anklicken füllen, Haken ohne Neuzeichnen
const ART_FLT=[["all","alle",r=>true],["new","neu",r=>ART.L?.checked&&!r.done&&!artHard(r.dup).length],["dup","gibt es schon",r=>artHard(r.dup).length>0],["diff","mit Abweichungen",r=>!r.upDone&&r.upd?.length>0]];
function artListVis(L){ const f=(ART_FLT.find(x=>x[0]===L.flt)||ART_FLT[0])[2], v=[]; L.rows.forEach((r,i)=>{ if(f(r)) v.push(i); }); return v; }
function artFltHtml(L){ if(L.rows.length<=20&&(!L.flt||L.flt==="all")) return ""; return `<p class="row" style="gap:6px;flex-wrap:wrap;align-items:center"><span class="muted">Anzeigen:</span>${ART_FLT.map(([k,lab,f])=>{ const c=L.rows.filter(f).length; return `<button type="button" data-artflt="${k}" ${(L.flt||"all")===k?'class="pri"':""} ${k!=="all"&&!c?"disabled":""}>${esc(lab)} (${c})</button>`; }).join("")}</p>`; }
function artMoreHtml(L,vis,shown){ const rest=vis.length-shown.length; return `<p class="row" style="gap:6px;align-items:center"><span class="muted">${shown.length} von ${vis.length} Zeilen angezeigt.</span>${rest>0?`<button type="button" id="artl-more">weitere ${Math.min(100,rest)} anzeigen</button>${rest>100?`<button type="button" id="artl-moreall">alle ${vis.length} anzeigen (langsamer)</button>`:""}`:""}</p>`; }
function artLazySel(attr,i,list,val,empty,style,title){ const cur=(list||[]).find(x=>String(x.id)===String(val||"")); return `<span class="selrow" style="gap:3px"><input data-artq="${i}" placeholder="suchen …" style="width:6em;flex:0 0 auto"><select data-${attr}="${i}" data-lazy="${attr==="artcat"?"cat":"pub"}" style="${style};flex:1" title="${esc(title||cur?.name||"")}"><option value="">${esc(empty)}</option>${cur?`<option value="${esc(String(cur.id))}" selected>${esc(cur.name)}</option>`:""}</select></span>`; }
function artLazyFill(sl){ if(!sl||sl.dataset.full) return; const list=ART.lists?.[sl.dataset.lazy]; if(!list) return; sl.dataset.full="1"; const v=sl.value, first=sl.options[0]; sl.innerHTML=""; sl.appendChild(first); const fr=document.createDocumentFragment(); for(const x of list){ const o=document.createElement("option"); o.value=String(x.id); o.textContent=x.name; fr.appendChild(o); } sl.appendChild(fr); sl.value=v; }
export function artLazyBind(root){ root.querySelectorAll("select[data-lazy]").forEach(sl=>{ const f=()=>artLazyFill(sl); sl.addEventListener("pointerdown",f); sl.addEventListener("mousedown",f); sl.addEventListener("focus",f); sl.addEventListener("keydown",f); });
  root.querySelectorAll("input[data-artq]").forEach(inp=>{ const sl=inp.nextElementSibling; let t=null; const hits=()=>{ const q=inp.value.trim().toLowerCase(); let first=null, n=0; for(const o of sl.options){ const ok=!q||!o.value||o.text.toLowerCase().includes(q); o.hidden=!ok; if(ok&&o.value){ n++; if(!first) first=o; } } return {first,n,q}; };
    const take=o=>{ if(!o||sl.value===o.value) return; sl.value=o.value; sl.title=o.text; sl.dispatchEvent(new Event("change",{bubbles:true})); };
    inp.addEventListener("input",()=>{ artLazyFill(sl); const h=hits(); clearTimeout(t); if(h.q&&h.n===1) t=setTimeout(()=>take(h.first),600); });
    inp.addEventListener("keydown",e=>{ if(e.key==="Enter"){ e.preventDefault(); artLazyFill(sl); take(hits().first); } }); }); }
function artListCounts(){ const L=ART.L; if(!L||!L.rows) return; const n=L.rows.filter(r=>r.on).length; const go=$("#artl-go"); if(go){ go.textContent=`Ausgewählte anlegen (${n})`; go.disabled=!L.checked||!n||!!L.busy; }
  const up=$("#artl-upd"); if(up&&L.updReady&&!L.busy) up.textContent=`Angehakte übernehmen (${L.rows.filter(r=>r.pick?.size&&!r.upDone).length} Artikel)`;
  const all=$("#artl-all"); if(all){ const v=artListVis(L); all.checked=v.length>0&&v.every(i=>L.rows[i].on||L.rows[i].done); } }
function artStCell(i){ const L=ART.L, el=document.getElementById("artst-"+i); if(!L||!el) return; el.innerHTML=artStHtml(L.rows[i],i); artPkBind(el); }
function artPkBind(root){ const L=ART.L; root.querySelectorAll("[data-artpk]").forEach(c=>c.onchange=()=>{ const [i,k]=c.dataset.artpk.split("|"); const r=L.rows[+i]; if(!r) return; if(!r.pick) r.pick=new Set(); if(c.checked) r.pick.add(k); else r.pick.delete(k); artListCounts(); }); }
function drawArtList(){ if(ART.L?.wk) return ART.L.onDraw?.(); const el=$("#art-list"); if(!el) return; el.innerHTML=artListHtml(); bindArtList(); }
function bindArtList(){ const L=ART.L; if(!L||!L.rows) return; artFilterSel($("#artl-puball"),true);
  const hd=$("#artl-head"); if(hd) hd.onchange=()=>{ L.hasHead=hd.checked; artListApply(); drawArtList(); };
  app.querySelectorAll('[data-artc][data-k="vk"]').forEach(inp=>inp.addEventListener("input",()=>{ const i=+inp.dataset.artc, r=L.rows[i], el=document.getElementById("artmg-"+i); if(!r||!el) return; const v=priceOf(inp.value.trim()); el.innerHTML=artRowMarge({...r,vk:inp.value.trim()?v:null}); })); /* vb-v372: Marge beim Tippen */
  app.querySelectorAll("[data-artmap]").forEach(s=>s.onchange=()=>{ const k=s.dataset.artmap; if(s.value==="") delete L.map[k]; else L.map[k]=+s.value; artListApply(); drawArtList(); });
  app.querySelectorAll("[data-artr]").forEach(c=>c.onchange=()=>{ L.rows[+c.dataset.artr].on=c.checked; artListCounts(); });
  const all=$("#artl-all"); if(all) all.onchange=()=>{ for(const i of artListVis(L)){ const r=L.rows[i]; if(!r.done) r.on=all.checked; } app.querySelectorAll("[data-artr]").forEach(c=>{ const r=L.rows[+c.dataset.artr]; if(r) c.checked=!!r.on; }); artListCounts(); };
  app.querySelectorAll("[data-artflt]").forEach(b=>b.onclick=()=>{ L.flt=b.dataset.artflt; L.show=100; drawArtList(); });
  { const m=$("#artl-more"); if(m) m.onclick=()=>{ L.show=(L.show||100)+100; drawArtList(); }; const ma=$("#artl-moreall"); if(ma) ma.onclick=()=>{ L.show=1e6; drawArtList(); }; }
  artLazyBind(app.querySelector("#art-list")||app);
  app.querySelectorAll("[data-artc]").forEach(inp=>inp.addEventListener("change",()=>{ const r=L.rows[+inp.dataset.artc], k=inp.dataset.k; let v=inp.value.trim();
    if(k==="vk"||k==="ek"){ v=priceOf(v); if(inp.value.trim()&&v==null) toast("Preis bitte als Zahl, z. B. 14,99."); } if(k==="ean") v=v.replace(/\D/g,""); r[k]=v; if(k==="url"&&v&&!isCube(v)&&!isHeo(v)&&!isBf(v)&&!isAsm(v)&&!isAmigo(v)&&!isPg(v)&&!isKm(v)){ toast("Bitte einen Link von cubegolem.si, blackfire.eu, retail.asmodee.de, b2b.pegasus.de, kosmos.de oder heo.com einfügen."); r.url=""; inp.value=""; return; } if(k==="url") return drawArtList(); if(k==="vars"){ if(r.varsWpn) r.varsOk=false; return drawArtList(); } if(!["vk","ek","name","dispN"].includes(k)){ L.checked=false; r.dup=null; drawArtList(); } }));
  const x=$("#artl-x"); if(x) x.onclick=()=>{ ART.L=null; drawArtList(); };
  // Vorhandene Artikel aus der Liste ergänzen (Tommy, 28.11.): erst Vorschau, dann übernehmen; nur leere Felder
  const sr=$("#artl-suprepl"); if(sr) sr.onchange=()=>{ ART.supRepl=sr.checked; L.updReady=false; L.rows.forEach(r=>{ if(!r.upDone){ r.upd=null; r.upMsg=""; } }); drawArtList(); };
  // vb-v290 (Tommy, 07.12.): erst Vorschau je Feld mit Haken (leere Felder vorangehakt, Abweichungen nie), dann nur Angehaktes übernehmen
  const up=$("#artl-upd"); if(up) up.onclick=async()=>{ const ex=L.rows.filter(r=>artHard(r.dup).length&&!r.upDone); { const m=artSupClashMsg(artSupClash(ex)); if(m) return toast(m,10000); } L.busy=true; L.stop=false; drawArtList();
    for(const r of ex){ if(L.stop) break; const id=artHard(r.dup)[0].id; const vals=artPackVals(artRowVals(r),true); { const rp=await artRespAuto(r.name,r.maker,r.mfrAddr).catch(()=>null); if(rp&&!(r.mfrAddr&&artRespIsSup(rp.id,r.mfrAddr.name))){ vals.resp=String(rp.id); vals.respName=rp.name||""; } artRespReqRow(vals,r); } Object.assign(vals,artUpdNames(vals));
      try{ if(!L.updReady){ r.upMsg="… prüfe"; r.upd=null; artStCell(L.rows.indexOf(r)); const p=await etronCall("art_update",{...vals,id,dry:true,hasImg:!!r.img||r.zimg!=null,galN:artGalN(vals)}); r.upd=p.opts||[]; r.pick=new Set(r.upd.filter(o=>o.def).map(o=>o.k));
          r.upMsg=(r.upd.length?"":`<span class="ok">nichts zu ergänzen, alles gleich</span>`)+(p.skip?.length?` <span class="muted">(nicht: ${esc(p.skip.join(" · "))})</span>`:""); }
        else if(r.pick?.size){ r.upMsg="… übernehme"; artStCell(L.rows.indexOf(r)); const pick=[...r.pick]; const img=pick.includes("img")?(r.zimg!=null?await zipB64(r.zimg):r.img?await artImage(r.img):null):null, gallery=pick.includes("gal")?await artGalleryB64(vals.imgs):[];
          const d=await etronCall("art_update",{...vals,id,pick,hasImg:!!r.img||r.zimg!=null,...(img?{image:img}:{}),...(gallery.length?{gallery}:{})}); r.upDone=true; if(pick.includes("vk")&&vals.vk!=null&&artHard(r.dup)[0]) artHard(r.dup)[0].vk=vals.vk; /* vb-v372 */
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
    for(const r of L.rows){ if(L.stop) break; if(!r.on||r.done||(r.cg&&r.mk!=="kosmos")) continue; /* Cubegolem.de: alles steht schon im CSV */
      // WPN-Liste ohne Link: Cubegolem per EAN suchen (Tommy, 29.11.); Commander-Decks haben alle dieselbe EAN -> Treffer nach Deck-Namen wählen
      if(L.wpn&&r.url&&/banpresto/i.test(r.url)){ r.url=""; r.supcode=""; r.desc=""; r.img=""; r.pairs=null; r.textHead=""; } if(L.bf&&!r.url&&(r.ean||r.supcode)){ r.st="… suche bei Blackfire"; drawArtList(); try{ const h=await artBfFind(r); if(h){ r.url=h; r.urlAuto=true; } else r.st='<span class="bad">bei Blackfire nicht gefunden, bitte Link selbst einfügen</span> '; }catch(e){ r.st=`<span class="bad">✗ ${esc(e.message||e)}</span> `; if(/Erweiterung|nicht angemeldet/.test(e.message||"")){ L.stop=true; toast(e.message,8000); } } drawArtList(); }
      if(L.asm&&!r.url&&(r.ean||r.supcode)){ r.st="… suche bei Asmodee"; drawArtList(); try{ const h=await artAsmFind(r); if(h){ r.url=h; r.urlAuto=true; } else r.st='<span class="bad">bei Asmodee nicht gefunden, bitte Link selbst einfügen</span> '; }catch(e){ r.st=`<span class="bad">✗ ${esc(e.message||e)}</span> `; if(/Erweiterung|nicht angemeldet/.test(e.message||"")){ L.stop=true; toast(e.message,8000); } } drawArtList(); }
      if(L.wpn&&!r.url&&(r.wotcEan||r.ean)){ r.st="… suche bei Cubegolem"; drawArtList(); try{ const h=await artCubeFind(r); if(h){ r.url=h; r.urlAuto=true; } else r.st='<span class="bad">bei Cubegolem nicht gefunden, bitte Link selbst einfügen</span> '; }catch(e){ r.st=`<span class="bad">✗ ${esc(e.message||e)}</span> `; if(/Erweiterung|nicht angemeldet/.test(e.message||"")){ L.stop=true; toast(e.message,8000); } } drawArtList(); }
      if(r.mk==="kosmos"&&!r.url&&r.ean){ if(!kmExtOk()){ toast("Für kosmos.de bitte die Chrome-Erweiterung 1.57 installieren (Link oben).",8000); L.stop=true; break; } r.st="… suche auf kosmos.de"; drawArtList(); try{ const k=await extSend({type:"km_get",ean:r.ean}); if(k?.url){ r.url=k.url; r.urlAuto=true; r.kmPre=k; } else r.st=k?.error?`<span class="bad">✗ kosmos.de: ${esc(k.error)}</span> `:'<span class="bad">auf kosmos.de nicht gefunden: ohne Text/Bild, bitte Link selbst einfügen</span> '; if(/Erweiterung|HTTP 429/.test(k?.error||"")){ L.stop=true; toast("kosmos.de: "+k.error,8000); } }catch(e){ r.st=`<span class="bad">✗ ${esc(e.message||e)}</span> `; if(/Erweiterung/.test(e.message||"")){ L.stop=true; toast(e.message,8000); } } drawArtList(); await new Promise(z=>setTimeout(z,600)); }
      const url=r.url||(!L.wpn&&!L.asm&&!L.bf&&!r.mk&&r.supcode?HEO_URL(r.supcode):""); if(!url){ continue; } r.st=`… lese ${supOfUrl(url)}-Seite`; drawArtList();
      try{ const o=r.kmPre&&isKm(url)?await kmObj(r.kmPre):await artScrape(url); r.kmPre=null; if(r.wpn){ if(o.supcode&&!r.supcode) r.supcode=o.supcode; if(r.ek==null&&o.ekList==null&&o.ek!=null) r.ek=o.ek; if(!r.ean&&o.ean) r.ean=o.ean; } else { if(o.name&&!/loading/i.test(o.name)){ r.name=o.name; r.full=true; } if(o.ean) r.ean=o.ean; } if(o.vk!=null&&r.vk==null) r.vk=vkRound(artPackN(r.name)>1?r2(o.vk/artPackN(r.name)):o.vk); /* vb-v334: Listen-VK ist pro Stück */ if(o.release&&!r.release) r.release=o.release; if(r.ekList==null&&o.ekList!=null){ r.ekList=o.ekList; if(o.disc!=null) r.disc=o.disc; r.ek=o.ekNet??r.ek; } if(o.staffel) r.staffel=o.staffel; if(o.maker) r.maker=o.maker; if(o.mfrAddr) r.mfrAddr=o.mfrAddr; if(isBf(url)&&o.supcode){ if(r.supcode&&r.supcode!==o.supcode&&!r.mfrNo) r.mfrNo=r.supcode; r.supcode=o.supcode; if(o.mfrNo) r.mfrNo=o.mfrNo; } if(isAsm(url)){ if(o.supcode) r.supcode=o.supcode; r.mfrNo=o.mfrNo||r.supcode||""; r.attrs=o.attrs||[]; r.gpsrName=o.gpsrName||""; r.mfrAddr=o.mfrAddr||null; if(o.ekList!=null){ r.ekList=o.ekList; r.disc=o.disc; r.ek=o.ekNet; } if(o.staffel) r.staffel=o.staffel; else if(/VE-Rabatt/.test(r.staffel||"")) r.staffel=""; r.asm=true; if(!r.pubSet) r.pub=artAsmPubFix(r.pub); if(r.pubAuto) r.pubAuto=artAsmPubFix(r.pubAuto); const ac=artAsmCateg(r.name,o.board); if(ac){ if(ac.categ) r.categ=ac.categ; if(ac.pub&&!r.pubSet) r.pub=ac.pub; } }
        if(isKm(url)){ r.mk="kosmos"; if(o.km?.book){ const t=artTax10(); if(t) r.tax=String(t.id); } if(o.km?.game){ const c=(ART.lists?.cat||[]).find(x=>/brettspiele lcg\s*\/\s*brettspiele lcg$/i.test(String(x.name||x.complete_name||""))); if(c) r.categ=String(c.id); } r.attrs=o.attrs||[]; r.board=o.board; if(o.imgs?.length) r.imgs=o.imgs; if(o.note) r.note=o.note; if(o.supcode&&!r.supcode) r.supcode=o.supcode; if(o.mfrNo&&!r.mfrNo) r.mfrNo=o.mfrNo; }
        if(o.img) r.img=o.img; if(o.desc) r.desc=o.desc; r.pairs=o.pairs; r.textHead=o.textHead;
        r.st=o.unavail?`<span class="bad">beim Lieferanten nicht mehr verfügbar${o.vk==null?", VK bitte selbst eintragen":""}</span> `:o.name||o.ean?'<span class="ok">✓ Details</span> ':(o.login?'<span class="bad">bei heo nicht angemeldet?</span> ':'<span class="bad">keine Daten gefunden</span> '); if(o.name||o.ean) ok++; }
      catch(e){ r.st=`<span class="bad">✗ ${esc(e.message||e)}</span> `; if(/Erweiterung/.test(e.message||"")){ L.stop=true; } }
      L.checked=false; r.dup=null; drawArtList(); }
    L.busy=false; drawArtList(); toast(`Details für ${ok} Zeilen geholt. Bitte jetzt „Mit etron abgleichen“.`); };
  const chk=$("#artl-chk"); if(chk) chk.onclick=async()=>{ L.busy=true; L.updReady=false; L.rows.forEach(r=>{ if(!r.upDone){ r.upd=null; r.upMsg=""; } }); drawArtList();
    try{ const d=await artDupes(L.rows,{keepArch:/^Games Workshop/.test(L.src||"")}); L.rows.forEach((r,i)=>{ if(r.done) return; r.dup=d[i]; if(artHard(d[i]).length) r.on=false; { const h=artHard(d[i]).find(x=>x.barcode&&gtinEq(x.barcode,r.ean)); if(h&&String(h.barcode)!==String(r.ean)) r.ean=String(h.barcode); } /* vb-v370: gleiche EAN mit/ohne führende 0 → etron-Schreibweise, sonst „Barcode weicht ab“ */ if(/lese|Details|bad/.test(r.st||"")&&!/✓ angelegt/.test(r.st)) r.st=r.st.includes("✓ Details")?r.st:""; }); L.checked=true;
      // gleiche Lief.-Nr./EAN doppelt in der Liste
      const seen=new Map(); L.rows.forEach((r,i)=>{ const k0=r.supcode||r.ean||r.code; if(!k0) return; const k=k0+"|"+norm(r.name).replace(/display/g,"§"); if(seen.has(k)){ r.on=false; r.st='<span class="bad">doppelt in der Liste</span> '; } else seen.set(k,i); });
      if((L.cg||L.bs)&&L.rows.some(r=>artHard(r.dup).length&&!r.upDone&&!r.upd)) setTimeout(()=>{ const b=$("#artl-upd"); if(b&&!b.disabled&&!L.updReady) b.click(); },300);
      toast(`Abgleich fertig: ${L.rows.filter(r=>artHard(r.dup).length).length} gibt es schon, ${L.rows.filter(r=>!artHard(r.dup).length&&!r.done).length} neu${L.rows.some(r=>artHint(r.dup).length)?" (bei manchen ein ähnlicher Name als Hinweis)":""}.`); }
    catch(e){ toast("Abgleich fehlgeschlagen: "+(e.message||e),6000); }
    L.busy=false; drawArtList(); };
  const go=$("#artl-go"); if(go) go.onclick=()=>artListGo();
}
// Ausgewählte Zeilen der Anlage-Liste in etron anlegen (Knopf in der Liste und GW-Woche)
export async function artListGo(){ const L=ART.L; const todo=L.rows.filter(r=>r.on&&!r.done); if(!todo.length) return; { const m=artSupClashMsg(artSupClash(todo)); if(m) return toast(m,10000); }
    { const dn=todo.filter(r=>artDeckNoN(r.name)); if(dn.length){ drawArtList(); return toast(`Nichts angelegt: bei ${dn.length} Deck-Display(s) fehlt die Anzahl im Namen, z. B. „(6 Packs)“ (siehe Status, rot).`,9000); } }
    { const vb=todo.filter(r=>artVarsBad(r)); if(vb.length){ vb.forEach(r=>{ r.st=`<span class="bad">${esc(artVarsBad(r))}</span> `; }); drawArtList(); return toast(`Bei ${vb.length} Display(s) fehlen geprüfte Deck-Namen (Feld „Varianten“). Jedes Deck wird ein eigener Artikel.`,8000); } }
    const cnt={}; for(const r of todo){ const v={...artVals({}),pub:[r.pub,r.pub2].filter(Boolean).join(","),deName:r.deName||"",deField:r.deField||"",categ:r.categ||"",name:r.name,ean:r.ean||"",supcode:r.supcode||"",mfr:r.mfrNo||"",vk:r.vk??null,ek:r.ek??null,ekList:r.ekList??null,desc:r.desc||""}; 
      r.miss=artMissing(v,!!r.img||r.zimg!=null); if(r.cg&&r.boosterOf) r.miss=r.miss.filter(m=>m!=="Bild"&&m!=="Langtext"&&m!=="EAN"); /* Cubegolem-Booster (Tommy, 08.12.): Bild/Langtext bewusst leer, EAN vergibt etron */ for(const m of r.miss) cnt[m]=(cnt[m]||0)+1; }
    if(cnt["Lieferant"]) return toast("Bitte oben den Lieferanten wählen (wird nicht mehr vom letzten Artikel übernommen).",8000);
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
        const img=r.zimg!=null?await zipB64(r.zimg):r.img&&ART.f.imgOn!==false?await artImage(r.img):null; if(r.zimg!=null&&r.zgal?.length) vals.zgal=r.zgal; if(r.attrs?.length) vals.attrs=r.attrs; { const rp=r.mk&&MK_PROF[r.mk]?{id:MK_PROF[r.mk].supId}:r.mfrAddr?await artRespAuto(r.name,r.maker,r.mfrAddr):r.attrs||r.gpsrName?await artAsmResp(r,r.name):await artRespFor(r.name,r.maker); if(rp&&!(r.mfrAddr&&artRespIsSup(rp.id,r.mfrAddr.name))) vals.resp=String(rp.id); artRespReqRow(vals,r); } const VL=artVarList(r); if(VL.length){ const pn=artPackN(r.name), dv=x=>x!=null&&pn>1?r2(x/pn):x, made=[];
          for(const [vi,x] of VL.entries()){ if(L.stop) break; r.st=`… Variante ${vi+1} von ${VL.length}`; drawArtList(); const rv=await artCreate({...vals,name:artVarName(artVarBase(r.name),x),ean:"",ek:dv(vals.ek),ekList:dv(vals.ekList),vk:vals.vk,...(pn>1?{minQty:pn}:{})},img); if(!rv.id) throw new Error(`Variante „${x}“: keine Artikel-ID zurück`); made.push(`<a href="${esc(rv.link||"")}" target="_blank" rel="noopener">${esc(x)}${rv.code?" ("+esc(rv.code)+")":""}</a>`); }
          r.done=true; r.on=false; r.st=`<span class="ok">✓ ${made.length} Varianten angelegt:</span> ${made.join(", ")} `; ok++; drawArtList(); continue; }
        { const pn=artPackN(r.name); if(pn>1){ Object.assign(vals,{name:artVarBase(r.name),ean:"",ek:vals.ek!=null?r2(vals.ek/pn):null,ekList:vals.ekList!=null?r2(vals.ekList/pn):null,vk:vals.vk??null,minQty:pn}); /* vb-v334 (Tommy 11.12.): VK der Zeile = VK des Einzelstücks, nicht ÷ N */ r.dispN=undefined; } }
        const res=await artCreate(vals,img); if(!res.id) throw new Error("keine Artikel-ID zurück (Vorlage "+res.tmpl+")");
        let note=""; if(ART.f.app){ const pn=artPackN(r.name), a=await artAppProduct(vals.name,res,vals.vk,{release:r.release||"",supplierOrdered:r.qty!=null&&pn>1?r.qty*pn:r.qty}); /* vb-v335 (Naruto ST-01): App-Produkt bekommt den angelegten Namen/VK (Einzeldeck), nicht „… Deck Display (6 Packs)“; bestellte Menge in Decks */ note=`, <a href="#produkt-${esc(a.id)}">${esc(a.note)}</a>`; }
        r.resId=res.id; if(res.attrSet||res.attrMiss?.length||res.bcMsg||res.tcgMsg) note+=" ·"+esc(artAttrNote(res));
        if(r.gw){ const mq=artGwMinQ(r); if(mq!=null&&mq>0){ try{ const pr=await etronCall("art_prices",{supplier:ART.f.supplier||"",noNote:true,items:[{id:res.id,minq:mq}]}); const o=(pr.rows||[])[0]; if(o?.opCh) note+=` · ${esc(o.opCh)}`; }catch(e){ note+=` · <span class="bad">Nachbestellregel: ${esc(e.message||e)}</span>`; } } }
        if(isD(r)){ const b=artListBoosterOf(L.rows,r); const bid=b?(b.resId||artHard(b.dup)[0]?.id||null):null;
          note+=await artBoosterSet(vals,res,null,{n:r.dispN,name:b?b.name:"",ean:b?b.ean:"",vk:b?b.vk:null,id:bid}); if(b&&!bid&&b.on){ b.on=false; b.st='<span class="muted">mit dem Display angelegt</span> '; } }
        r.done=true; r.on=false; r.st=`<span class="ok">✓ angelegt${res.code?" als "+esc(res.code):""}</span>${img?"":` <span class="muted">${r.img?esc(ART.imgErr):"kein Bild gefunden"}</span>`} <a href="${esc(res.link||"")}" target="_blank" rel="noopener">in etron öffnen</a>${note}${artPreBtn(res.id,res.code,vals.name,vals.vk,r.release)} `; ok++; }
      catch(e){ r.st=`<span class="bad">✗ ${esc(e.message||e)}</span> `; bad++;
        // vb-v317: etron hat trotz Fehlermeldung schon angelegt? Dann nicht als „neu“ stehen lassen (sonst entsteht beim nächsten Versuch eine Dublette)
        if(!r.done&&(r.ean||r.supcode)){ try{ const old=new Set(artHard(r.dup).map(x=>x.id)), [d]=await artDupes([{...r,code:""}]); const h=artHard(d).find(x=>!old.has(x.id)&&norm(x.name)===norm(r.name));
          if(h){ r.done=true; r.on=false; r.resId=h.id; r.st+=`<span class="bad">etron hat den Artikel trotzdem angelegt: ${esc(h.name)} (ID ${h.id}${h.code?", "+esc(h.code):""})${artLink(h.id,h.product_tmpl_id)}. Bitte in etron prüfen (EAN, Lieferant)${isD(r)?", Set über „Displays als Set nachtragen“ einrichten":""}.</span> `; } }catch(e2){} } }
      drawArtList(); }
    dlog("INFO",`Artikel-Liste: ${ok} in etron angelegt, ${bad} Fehler`); L.busy=false; L.vkOk=false; L.catOk=false; drawArtList(); toast(`${ok} Artikel angelegt${bad?`, ${bad} mit Fehler (siehe Status)`:""}.`,6000); }
