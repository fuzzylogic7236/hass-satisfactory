// Build DOM nodes without interpreting names from game saves as HTML.
export function el(tag, attrs = {}, ...children) {
  const n = document.createElement(tag);
  for (const [key, v] of Object.entries(attrs)) {
    if (v == null) continue;
    if (key.startsWith("on")) n.addEventListener(key.slice(2), v);
    else if (key === "class") n.className = v;
    else if (key === "style") Object.assign(n.style, v);
    else if (key in n) n[key] = v;
    else n.setAttribute(key, v);
  }
  for (const child of children.flat(Infinity)) if (child != null && child !== false) n.append(child);
  return n;
}
export const box = (className, ...children) => el("div", { class: className }, ...children);
export const button = (label, onclick, cls = "") =>
  el("button", { onclick, class: cls, type: "button" }, label);
export const option = (value, name, selected = false) => el("option", { value, selected }, name);
export const fmt = (n, digits = 1) =>
  n == null || !Number.isFinite(Number(n))
    ? "—"
    : new Intl.NumberFormat(undefined, { maximumFractionDigits: digits }).format(n);
export const field = (label, input) => el("label", {}, el("span", {}, label), input);
export const note = (text) => box("note", text);
export function table(headers, rows) {
  return box(
    "scroll",
    el(
      "table",
      {},
      el(
        "thead",
        {},
        el(
          "tr",
          {},
          headers.map((h) => el("th", {}, h)),
        ),
      ),
      el(
        "tbody",
        {},
        rows.map((row) =>
          el(
            "tr",
            {},
            row.map((c, i) => el("td", { "data-caption": headers[i] }, c)),
          ),
        ),
      ),
    ),
  );
}
export const css = `
:host{display:block;color-scheme:dark;--line:#34414a;--ink:#f2f4f5;--sub:#a5b6bf;--live:#72dbb9;--orange:#ffae55;--red:#ff8981;color:var(--ink);font:14px/1.5 system-ui,sans-serif;font-variant-numeric:tabular-nums}
*{box-sizing:border-box}ha-card{display:block;background:#121a20;color:var(--ink);border:0;border-radius:12px;overflow:hidden;container-type:inline-size}
main{margin:auto;max-width:1440px;padding:clamp(14px,3vw,40px);min-width:0}
h1,h2,h3,p{margin:0}h1{font-size:clamp(25px,4.2vw,42px);line-height:1.15;letter-spacing:-.04em;font-weight:650}
h2{font-size:19px;letter-spacing:-.02em;font-weight:600;margin:26px 0 12px}
h3{font-size:15px}small,.sub,.note,label span{color:var(--sub);font-size:13px}.note{padding:12px 0}
.kicker{font-size:11px;color:var(--orange);font-weight:bold;letter-spacing:.15em;text-transform:uppercase;margin-bottom:8px}
.between,.row,.tools,nav{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.between{justify-content:space-between}
nav{gap:22px;overflow:auto;flex-wrap:nowrap;border-bottom:1px solid var(--line);margin:18px 0}
input,select,button{font:inherit;max-width:100%;border:1px solid var(--line);background:#1d2932;color:inherit;padding:8px 12px;border-radius:6px}
input[type=checkbox]{accent-color:var(--orange);width:16px;height:16px;vertical-align:middle}
input:focus-visible,button:focus-visible,select:focus-visible{outline:2px solid var(--orange);outline-offset:-2px}
input[type=number]{width:100px}label{display:inline-flex;flex-direction:column;gap:5px}
button,select{cursor:pointer}button{transition:background .15s,border-color .15s}button:hover{background:#324451;border-color:#7a919e}
button:disabled{opacity:.55;cursor:default}button.primary{background:var(--orange);color:#151a20;font-weight:650}
nav button,.link{border:none;background:transparent;padding:12px 0;color:var(--sub);border-radius:0;white-space:nowrap}
nav button{border-bottom:3px solid transparent;font-weight:600}nav button.active{color:var(--ink);border-color:var(--orange)}
nav button:hover,.link:hover{color:white;background:transparent}.link{color:var(--ink);padding:0;text-align:left;white-space:normal;text-decoration:underline;text-decoration-color:#5e717f;text-underline-offset:4px}
.tools{align-items:flex-end;margin:14px 0}.tools select{max-width:min(280px,100%)}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:16px;margin:20px 0;border-block:1px solid var(--line);padding:16px 0}
.value{font-size:clamp(20px,2.3vw,29px);font-weight:590;letter-spacing:-.025em}
.good{color:var(--live)}.warn{color:var(--orange)}.bad{color:var(--red)}
.scroll{overflow:auto}table{width:100%;border-collapse:collapse;white-space:nowrap;color:var(--ink);font:inherit}
th,td{text-align:right;padding:11px 12px;border-bottom:1px solid var(--line)}th{color:var(--sub);font-size:12px;font-weight:500}
td:first-child,th:first-child{text-align:left;padding-left:1px}td:last-child,th:last-child{padding-right:1px}
tr:hover td{background:#ffffff05}.meter{height:7px;background:#2c3942;min-width:84px;border-radius:2px;overflow:hidden}
.meter>div{height:100%;background:var(--live);transition:width .3s}.meter>div.warn{background:var(--orange)}.meter>div.bad{background:var(--red)}
canvas{display:block;width:100%;height:clamp(360px,57vh,840px);touch-action:none;cursor:crosshair;border-radius:6px}
.layers{display:flex;gap:6px 16px;flex-wrap:wrap;margin:12px 0}.layers label,.check{flex-direction:row;align-items:center}
.map-info{margin:10px 0;min-height:34px}
.plot{height:150px;cursor:default;touch-action:auto}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr));gap:24px}
.trace{width:100%;overflow:auto;padding:12px 0}.trace svg{display:block}.trace text{font-family:system-ui,sans-serif}
details{padding:10px 0}summary{cursor:pointer}details .layers{max-height:190px;overflow:auto}
.enter{animation:fade .16s ease-out}@keyframes fade{from{opacity:.8;transform:translateY(3px)}}
.standalone{padding:18px;overflow-wrap:anywhere}
.standalone h1{font-size:22px}.standalone h2{font-size:16px;margin:18px 0 8px}
.standalone .kicker{margin-bottom:3px;letter-spacing:.105em}
.standalone .stats{gap:10px;margin:14px 0 0;padding:12px 0;border-bottom:0}
.standalone .value{font-size:21px}
.standalone .scroll{max-height:510px;scrollbar-width:thin;scrollbar-color:#546b7d transparent}
.standalone .tools{gap:8px}
.standalone .issue{padding:12px 0 6px;margin-top:6px;border-top:1px solid var(--line)}
.standalone summary{cursor:pointer;color:var(--sub)}
.standalone>.between{margin-bottom:10px}
.standalone input[type=search]{flex:1 1 140px;min-width:100px}
.standalone .map-info:empty{display:none}
.standalone canvas:not(.plot){margin-top:10px}
.standalone .between>*,.standalone label,.standalone .row>*{min-width:0;max-width:100%}
@container(max-width:680px){.stats{grid-template-columns:repeat(2,minmax(0,1fr))}.tools>label{max-width:100%}nav{gap:6px 14px;flex-wrap:wrap}nav button{padding:5px 0}.tools select{max-width:100%}
table,tbody{display:block}thead{display:none}tr{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px 14px;padding:12px 0;border-bottom:1px solid var(--line)}
td,td:first-child{display:block;white-space:normal;overflow-wrap:anywhere;text-align:left;padding:0;border:0}
td:first-child{grid-column:1/-1;font-weight:650}td:not(:first-child):before{display:block;content:attr(data-caption);font-size:12px;color:var(--sub)}
td:empty{display:none}.meter{min-width:40px}}
@container(min-width:370px) and (max-width:680px){
.standalone tr:has(td:nth-child(6)){grid-template-columns:repeat(3,minmax(0,1fr))}
}
@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
`;
