// Namensvergleich und Telefonschlüssel (aus app.js ausgelagert, vb-v336): gemeinsam für App-Dubletten und doppelte etron-Kunden.
export const norm = s => (s||"").toLowerCase().replace(/ß/g,"ss").normalize("NFKD").replace(/[̀-ͯ]/g,"").replace(/[^a-z ]/g," ").replace(/\s+/g," ").trim();
export function lev(a,b){ if(Math.abs(a.length-b.length)>3) return 9; const d=[...Array(b.length+1).keys()]; for(let i=1;i<=a.length;i++){let p=d[0];d[0]=i;for(let j=1;j<=b.length;j++){const t=d[j];d[j]=Math.min(d[j]+1,d[j-1]+1,p+(a[i-1]===b[j-1]?0:1));p=t}} return d[b.length]; }
export function similar(a,b){
  const na=norm(a), nb=norm(b); if(!na||!nb||na===nb) return na===nb;
  const sa=na.split(" ").sort().join(" "), sb=nb.split(" ").sort().join(" ");
  if (sa===sb) return true;
  // vb-v282 (Tommy, 03.12.): Tippfehler nur bei längeren Namensteilen, max. 1 Buchstabe je Teil. „Max Muster“ ≠ „Mia Muster“.
  { const x=sa.split(" "), y=sb.split(" "); if (x.length===y.length && x.every((t,i)=>t===y[i] || (t.length>=5 && y[i].length>=5 && lev(t,y[i])<=1))) return true; }
  const ta=na.split(" "), tb=nb.split(" ");
  // Doppelnamen: „Max Muster-Beispiel“ ~ „Max Muster“ (alle Teile des kürzeren Namens kommen im längeren vor)
  const [sh,lo]=ta.length<=tb.length?[ta,tb]:[tb,ta];
  if (sh.length>1 && sh.every(t=>lo.some(u=>u===t||(t.length>3&&lev(t,u)<=1)))) return true;
  const lastA=ta[ta.length-1], lastB=tb[tb.length-1];
  // gleicher Nachname reicht nicht: Vorname muss passen (Kurzform „Alex“/„Alexander“, ab 4 Buchstaben)
  const fA=ta[0], fB=tb[0], pre=(a,b)=>a.length>=4&&b.startsWith(a);
  return ta.length>1 && tb.length>1 && (lastA===lastB || fA===fB && lastA.length>=5 && lev(lastA,lastB)<=1) && (fA===fB||pre(fA,fB)||pre(fB,fA));
}
export const telKey = t => { let d=String(t||"").replace(/\D/g,""); if(d.startsWith("00")) d=d.slice(2); d=d.replace(/^(43|49|41)/,""); d=d.replace(/^0+/,""); return d.length>=6?d.slice(-9):""; };
