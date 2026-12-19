// Telegram vidjetlari (Bot API 10.4, 2026-yil noyabr): xabar ichida chiziladigan jonli karta.
// Kod yuborilgandan keyin o'zgarmaydi, faqat chat_data (1024 baytgacha) yangilanadi.
// Chegaralar: HTML 32 KB, siqilganda 4 KB; tarmoq yo'q; matn maydoni yo'q. Ranglar faqat --tg-theme-*.
// Vidjetni ko'rsatmaydigan eski ilovada o'rniga izoh (caption) va tugmalar ko'rinadi.

export const WIDGETS_ENABLED = process.env.TELEGRAM_WIDGETS !== "off";
export const MAX_CHAT_DATA = 1024;
/**
 * Telegram vidjetni 600 px da kesadi: 320 px enli telefonda eng uzun nomlar bilan ham
 * «Savatga solish» tugmasi ko'rinib turishi uchun sahifada 6 ta mahsulot.
 */
export const CATALOG_PAGE = 6;
export const CATALOG_MAX_QTY = 999;

export interface OrderCardData {
  /** raqam */ o: string;
  /** bosqichlar */ t: string[];
  /** joriy bosqich */ i: number;
  /** bekor qilingan */ x?: 1;
  /** jami */ s: string;
  /** qolgan to'lov (bo'sh - to'langan) */ r?: string;
  /** haydovchi va mashina */ w?: string;
  /** haydovchi telefoni */ p?: string;
  /** kutilgan sana */ e?: string;
}

/** chat_data chegarasiga sig'diradi: avval uzun ixtiyoriy maydonlar tushib qoladi */
export function packCard(d: OrderCardData): string {
  const c = { ...d, w: d.w?.slice(0, 80) };
  for (const drop of [null, "e", "w", "p", "r"] as const) {
    if (drop) delete c[drop];
    const s = JSON.stringify(c);
    if (Buffer.byteLength(s) <= MAX_CHAT_DATA) return s;
  }
  return JSON.stringify({ o: d.o.slice(0, 40), t: d.t, i: d.i, s: d.s });
}

const min = (s: string) => s.replace(/\n\s*/g, "").trim();

export const ORDER_CARD_HTML = min(`
<style>
.h{display:flex;justify-content:space-between;gap:8px;align-items:baseline}
.m{color:var(--tg-theme-hint-color);font-size:.87em}
#t{display:flex;margin:14px 0 10px}
#t div{flex:1;text-align:center;position:relative;font-size:.8em;color:var(--tg-theme-hint-color);padding-top:26px}
#t i{position:absolute;top:0;left:50%;width:20px;height:20px;margin-left:-10px;border-radius:50%;box-sizing:border-box;
border:2px solid var(--tg-theme-section-separator-color);background:var(--tg-theme-bg-color);font-style:normal;line-height:16px;z-index:1}
#t div+div::before{content:"";position:absolute;top:9px;right:50%;width:100%;height:2px;background:var(--tg-theme-section-separator-color)}
#t .d i{background:var(--tg-theme-button-color);border-color:var(--tg-theme-button-color);color:var(--tg-theme-button-text-color)}
#t .d+.d::before{background:var(--tg-theme-button-color)}
#t .c{color:var(--tg-theme-text-color);font-weight:600}
.r{display:flex;justify-content:space-between;gap:12px;margin-top:4px}
.r b{text-align:right}
#x{color:var(--tg-theme-destructive-text-color);font-weight:600;margin:10px 0}
button{width:100%;margin-top:10px}
</style>
<div class=h><b id=o></b><span class=m id=e></span></div><div id=x hidden>Buyurtma bekor qilindi</div><div id=t></div><div id=r></div><button id=p hidden></button>
<script>
var W=window.TelegramWidget,$=function(i){return document.getElementById(i)},D={};
function row(a,b){var d=document.createElement('div');d.className='r';var s=document.createElement('span');s.className='m';s.textContent=a;
var v=document.createElement('b');v.textContent=b;d.appendChild(s);d.appendChild(v);$('r').appendChild(d)}
function R(){try{D=JSON.parse(W.chatData)||{}}catch(e){}
$('o').textContent=D.o||'';$('e').textContent=D.e?'Sana: '+D.e:'';$('x').hidden=!D.x;$('t').hidden=!!D.x;
var T=$('t');T.textContent='';(D.t||[]).forEach(function(n,k){var c=document.createElement('div'),i=document.createElement('i');
c.className=(k<=D.i?'d':'')+(k==D.i?' c':'');i.textContent=k<=D.i?'✓':'';c.appendChild(i);c.appendChild(document.createTextNode(n));T.appendChild(c)});
$('r').textContent='';if(D.s)row('Jami',D.s);if(!D.x)row(D.r?"Qolgan to'lov":"To'lov",D.r||"to'langan");if(D.w)row('Haydovchi',D.w);
$('p').hidden=!D.p;$('p').textContent='Haydovchi raqamini nusxalash'}
$('p').onclick=function(){W.copyText(D.p)};
R();W.onEvent('chatDataChanged',R);
try{if(!localStorage.hi){W.request('hi').then(function(){localStorage.hi=1},function(){})}}catch(e){}
</script>`);

export interface CatalogItem {
  n: string;
  p: number;
  u: string;
}

/** Mahsulotlar kodning ichida ketadi (o'zgarmaydi), tanlangan sonlar esa qurilmada saqlanadi. */
export function catalogHtml(items: CatalogItem[], preset: number[]): string {
  const json = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c");
  const rows = items.map((i) => ({ ...i, n: i.n.length > 48 ? i.n.slice(0, 47) + "…" : i.n }));
  return (
    min(`
<style>
.i{display:flex;align-items:center;gap:8px;padding:7px 0;border-bottom:1px solid var(--tg-theme-section-separator-color)}
.i>div:first-child{flex:1;min-width:0}
.n{overflow-wrap:anywhere;line-height:1.2;font-size:.94em;max-height:2.4em;overflow:hidden}
.m{color:var(--tg-theme-hint-color);font-size:.85em}
.q{display:flex;align-items:center;gap:4px}
.q button{width:36px;height:36px;min-width:0;padding:0;margin:0;border-radius:10px;font-size:1.1em;
background:var(--tg-theme-secondary-bg-color);color:var(--tg-theme-link-color)}
.q .w{width:42px;font-size:.87em}
.q b{min-width:30px;text-align:center;font-variant-numeric:tabular-nums}
#g{width:100%;margin-top:10px}
#z{min-height:1.3em;margin-top:6px;text-align:center}
.bad{color:var(--tg-theme-destructive-text-color)}
.i .m{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#g{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
</style><div id=l></div><button id=g></button><div id=z class=m></div><script>var P=`) +
    json(rows) +
    `,Q=` +
    json(preset) +
    min(`;
var W=window.TelegramWidget,$=function(i){return document.getElementById(i)},S=localStorage,M=${CATALOG_MAX_QTY},busy=0,B=[];
function el(t,c,x){var e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e}
function f(n){return Math.round(n).toLocaleString('ru-RU')+" so'm"}
try{if(S.q)Q=JSON.parse(S.q)}catch(e){}
function T(){var s=0,k=0;P.forEach(function(p,i){B[i].textContent=Q[i]||0;s+=p.p*(Q[i]||0);if(Q[i])k++});
$('g').disabled=busy||!k;$('g').textContent=busy?'Yuborilmoqda…':k?'Savatga solish: '+f(s):'Mahsulot sonini tanlang'}
function A(i,d){Q[i]=Math.max(0,Math.min(M,(Q[i]||0)+d));try{S.q=JSON.stringify(Q)}catch(e){}
$('z').textContent='';W.HapticFeedback.selectionChanged();T()}
P.forEach(function(p,i){var r=el('div','i'),a=el('div'),q=el('div','q');a.appendChild(el('div','n',p.n));a.appendChild(el('div','m',f(p.p)+' / '+p.u));
[['−',-1,''],0,['+',1,''],['+10',10,'w']].forEach(function(b){if(!b){B[i]=el('b');q.appendChild(B[i]);return}
var x=el('button',b[2],b[0]);x.onclick=function(){A(i,b[1])};q.appendChild(x)});
r.appendChild(a);r.appendChild(q);$('l').appendChild(r)});
$('g').onclick=function(){var d='c:'+P.map(function(p,i){return Q[i]?i+'x'+Q[i]:''}).filter(Boolean).join(',');
var z=$('z');z.className='m';z.textContent='';var r=W.request(d);busy=1;T();
r.then(function(a){busy=0;T();z.textContent=a.result||'Savatga solindi';W.HapticFeedback.notificationOccurred('success')},
function(e){busy=0;T();z.className='bad';z.textContent=e.code=='RATE_LIMITED'?'Biroz kutib qayta bosing':"Yuborilmadi. Qayta bosing yoki pastdagi «Oddiy ro'yxat»ni oching"})};
T();
</script>`)
  );
}

/** "c:0x5,3x20" -> [[0,5],[3,20]]; noto'g'ri bo'lsa null */
export function parseCatalogQuery(data: string, count: number): [number, number][] | null {
  if (!data.startsWith("c:")) return null;
  const out = new Map<number, number>();
  for (const part of data.slice(2).split(",")) {
    const m = /^(\d{1,2})x(\d{1,3})$/.exec(part);
    if (!m) return null;
    const i = Number(m[1]);
    const q = Number(m[2]);
    if (i >= count || q < 1 || q > CATALOG_MAX_QTY || out.has(i)) return null;
    out.set(i, q);
  }
  return out.size ? [...out] : null;
}
