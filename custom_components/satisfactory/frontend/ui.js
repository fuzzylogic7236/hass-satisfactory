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
export function svg(tag, attrs, label) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (label) node.textContent = label;
  return node;
}
export const box = (className, ...children) => el("div", { class: className }, ...children);
export const button = (label, onclick, cls = "") =>
  el("button", { onclick, class: cls, type: "button" }, label);
export function moreInfo(event, state) {
  event.currentTarget.dispatchEvent(
    new CustomEvent("hass-more-info", {
      detail: { entityId: state.entity_id },
      bubbles: true,
      composed: true,
    }),
  );
}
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
:host{display:block;min-width:0;font-family:var(--ha-font-family-body,var(--paper-font-body1_-_font-family,system-ui,sans-serif));font-size:var(--ha-font-size-m,14px);line-height:1.45;font-variant-numeric:tabular-nums}
*{box-sizing:border-box}
ha-card{display:block;overflow:hidden;container-type:inline-size;min-width:0;
 --surface:var(--ha-card-background,var(--card-background-color,#fff));--ink:var(--primary-text-color,#202124);--sub:var(--secondary-text-color,#60666b);
 --accent:var(--primary-color,#007caa);--accent-text:var(--text-primary-color,#fff);
 --line:var(--divider-color,#d5d9dd);--live:var(--success-color,#208452);--orange:var(--warning-color,#b66300);--red:var(--error-color,#bc352d);
 --hover:color-mix(in srgb,var(--ink) 9%,transparent);--field:color-mix(in srgb,var(--ink) 5%,transparent);
 --track:color-mix(in srgb,var(--ink) 14%,transparent);--panel:var(--card-background-color,#fff);
 color:var(--ink);font:inherit}
ha-card:not(:defined){background:var(--surface);border:var(--ha-card-border-width,1px) solid var(--ha-card-border-color,var(--line));border-radius:var(--ha-card-border-radius,12px);box-shadow:var(--ha-card-box-shadow,none)}
ha-card.custom{color-scheme:dark;--surface:#121a20;--panel:#162129;--ink:#f2f4f5;--sub:#a5b6bf;--line:#34414a;--live:#72dbb9;--orange:#ffae55;--red:#ff8981;--accent:var(--sf-accent,#ffae55);--accent-text:var(--sf-contrast,#151a20);
 background:var(--surface);border:0;border-radius:12px;box-shadow:none;font:14px/1.5 system-ui,sans-serif}
ha-card.custom .kicker{color:var(--accent)}
.kicker{color:var(--accent)}
main{margin:auto;max-width:1440px;padding:clamp(14px,3vw,40px);min-width:0}
h1,h2,h3,p{margin:0}h1{font-size:clamp(25px,4.2vw,42px);line-height:1.15;letter-spacing:-.04em;font-weight:650}
h2{font-size:19px;letter-spacing:-.02em;font-weight:600;margin:26px 0 12px}
h3{font-size:15px}small,.sub,.note,label span{color:var(--sub);font-size:13px}.note{padding:12px 0}
.kicker{font-size:11px;font-weight:bold;letter-spacing:.15em;text-transform:uppercase;margin-bottom:8px}
.between,.row,.tools,nav{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.between{justify-content:space-between}
nav{gap:22px;overflow:auto;flex-wrap:nowrap;border-bottom:1px solid var(--line);margin:18px 0}
input,select,button{font:inherit;max-width:100%;border:1px solid var(--line);background:var(--field);color:inherit;padding:8px 12px;border-radius:6px}
input[type=checkbox]{accent-color:var(--accent);width:16px;height:16px;vertical-align:middle}
input:focus-visible,button:focus-visible,select:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
input[type=number]{width:100px}label{display:inline-flex;flex-direction:column;gap:5px}
button,select{cursor:pointer}button{transition:background .15s,border-color .15s}button:hover{background:var(--hover);border-color:var(--sub)}
option{background:var(--panel);color:var(--ink)}
button:disabled{opacity:.55;cursor:default}button.primary{background:var(--accent);color:var(--accent-text);font-weight:650}
nav button,.link{border:none;background:transparent;padding:12px 0;color:var(--sub);border-radius:0;white-space:nowrap}
nav button{border-bottom:3px solid transparent;font-weight:600}nav button.active{color:var(--ink);border-color:var(--accent)}
nav button:hover,.link:hover{color:var(--ink);background:transparent}.link{color:var(--ink);padding:0;text-align:left;white-space:normal;text-decoration:underline;text-decoration-color:var(--sub);text-underline-offset:4px}
.tools{align-items:flex-end;margin:14px 0}.tools select{max-width:min(280px,100%)}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:16px;margin:20px 0;border-block:1px solid var(--line);padding:16px 0}
.value{font-size:clamp(20px,2.3vw,29px);font-weight:590;letter-spacing:-.025em}
.session-stats .value{overflow-wrap:anywhere}
@container(min-width:681px){.stats.session-stats{grid-template-columns:repeat(4,minmax(0,1fr))}}
.good{color:var(--live)}.warn{color:var(--orange)}.bad{color:var(--red)}
.production-signal{display:grid;gap:5px}.production-signal div .link{color:inherit;font-size:12px;text-decoration:none}.production-signal div .link:hover{text-decoration:underline}
.scroll{overflow:auto}table{width:100%;border-collapse:collapse;white-space:nowrap;color:var(--ink);font:inherit}
th,td{text-align:right;padding:11px 12px;border-bottom:1px solid var(--line)}th{color:var(--sub);font-size:12px;font-weight:500}
td:first-child,th:first-child{text-align:left;padding-left:1px}td:last-child,th:last-child{padding-right:1px}
tr:hover td{background:var(--field)}.meter{height:7px;background:var(--track);min-width:84px;border-radius:2px;overflow:hidden}
.meter>div{height:100%;background:var(--live);transition:width .3s}.meter>div.warn{background:var(--orange)}.meter>div.bad{background:var(--red)}
canvas{display:block;width:100%;height:clamp(360px,57vh,840px);touch-action:none;cursor:crosshair;border-radius:6px}
.layers{display:flex;gap:6px 16px;flex-wrap:wrap;margin:12px 0}.layers label,.check{flex-direction:row;align-items:center}
.map-info{margin:10px 0;min-height:34px}
.plot{display:block;width:100%;height:150px}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr));gap:24px}
.trace{width:100%;overflow:auto;padding:12px 0}.trace svg{display:block}.trace text{font-family:inherit}
details{padding:10px 0}summary{cursor:pointer}details .layers{max-height:190px;overflow:auto}
.enter{animation:fade .16s ease-out}@keyframes fade{from{opacity:.8;transform:translateY(3px)}}
.standalone{padding:16px;overflow-wrap:anywhere}
.standalone:not(.full) h1{font-family:var(--ha-card-header-font-family,var(--ha-font-family-heading,inherit));font-size:var(--ha-card-header-font-size,var(--ha-font-size-2xl,20px));font-weight:var(--ha-font-weight-normal,400);letter-spacing:normal;line-height:1.35;color:var(--ha-card-header-color,var(--ink))}
.custom .standalone h1{color:var(--ink)}
.standalone:not(.full) .stats:first-child,.standalone:not(.full) .issue:first-child{margin-top:0;border-top:0;padding-top:0}
.standalone:not(.full) .tools:first-child{margin-top:0}
.standalone.compact{padding:10px 12px;font-size:13px}
.standalone.compact h1{font-size:15px;font-weight:550}
.standalone.compact .value{font-size:17px}
.standalone.compact .stats{gap:6px;padding:0;margin:0}
.standalone.compact .tools{gap:6px;margin-bottom:8px}
.standalone.compact .note{padding:4px 0}
.standalone.compact h2{margin:10px 0 4px;font-size:14px}
.standalone.compact tr{gap:4px 8px}
.standalone.compact .issue{padding-top:6px}
.standalone.compact .layers{margin:6px 0}
.standalone.full{padding:18px}
:host([data-sf-unit]),.single,.single .standalone,.single .page,.single .catalog,.single .line-tile{display:flex;flex-direction:column;flex:1 1 auto;min-width:0}
.single .standalone{padding:0;margin:0 auto;width:100%}
.single .note{padding:12px}
.single .unit{width:100%;flex:1 1 auto;display:flex;align-items:center;gap:12px;padding:12px 14px;text-align:left;border:0;background:transparent;min-height:72px}
.single button.unit:hover{background:var(--field)}
.unit .badge{flex:none;display:grid;place-items:center;border-radius:50%;width:40px;height:40px;background:color-mix(in srgb,currentColor 13%,transparent);--mdc-icon-size:23px}
.unit .badge:not(.good,.bad,.warn){color:var(--accent)}
.unit .badge:has(ha-icon:not(:defined)){display:none}
.unit .icon,.unit .icon>*{display:block;width:32px;height:32px;object-fit:contain}
.unit-body{min-width:0;flex:1}
.unit-name,.unit-detail{font-size:13px;line-height:1.35;overflow-wrap:anywhere}
.unit-name{font-weight:500}
.unit-value{font-size:clamp(19px,8cqi,24px);font-weight:550;line-height:1.3;overflow-wrap:anywhere}
.unit-value small{margin-left:4px;font-weight:400}
.unit-detail{margin-top:2px}
.unit .meter{height:4px;margin-top:7px;min-width:0}
ha-card.transparent{background:transparent;border:0;box-shadow:none;backdrop-filter:none}
ha-card.colored{background:var(--surface);--panel:var(--surface)}
.unit .unit-chart:not(.bad,.warn,.good){color:var(--accent)}
.unit .dial{display:block;height:58px;max-width:100%;margin:7px auto 2px}
.unit .spark svg{display:block;width:100%;height:44px;margin-top:4px}
.unit .spark{font-size:12px;min-height:30px;overflow:hidden}
.unit .spark .sub{display:block;padding-top:6px;font-size:12px}
.single .unit.style-gauge .unit-body,.single .unit.vertical{text-align:center}
.single .unit.vertical,.single .unit.icon-top{flex-direction:column;justify-content:center;align-items:center;gap:6px}
.single .unit.vertical .unit-body,.single .unit.icon-top .unit-body{flex:none;width:100%}
.single .unit.icon-right .badge{order:2}
.single .unit.style-statistic .unit-value{font-size:clamp(24px,12cqi,36px);letter-spacing:-.03em;font-weight:500}
.single .unit.style-progress .meter{height:8px;border-radius:4px}
.unit-popup{background:var(--panel);color:var(--ink);padding:16px;border-radius:var(--ha-card-border-radius,12px);border:1px solid var(--line);width:min(680px,93vw);max-height:90dvh;overflow:auto}
.unit-popup::backdrop{background:#060d1788}
.unit-popup h2{margin:0;font-size:18px}
.unit-popup .issue{padding:10px 0}
.single .map-view{margin:0}
.single .map-view canvas{border-radius:0}
.single .mini canvas{touch-action:auto;cursor:inherit}
.mini [role=button]{cursor:pointer}
.mini [role=button]:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
.mini h3{padding:9px 12px}
.unit-extra{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:0 14px 12px}
.unit-extra button{font-size:13px;padding:5px 10px}
.health{font-size:13px;color:var(--ink);margin:8px 0}
.health summary{cursor:pointer;display:flex;align-items:center;flex-wrap:wrap;gap:5px 10px;min-height:40px;border-bottom:1px solid var(--line);font-size:14px;color:var(--ink)}
.health summary::before{content:"";width:6px;height:6px;border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:rotate(-45deg);margin:0 3px}
.health details[open] summary::before{transform:rotate(45deg)}
.health summary>span:last-child{margin-left:auto;font-size:13px}
.health-row{display:flex;gap:12px;justify-content:space-between;align-items:center;padding:9px 0;border-bottom:1px solid var(--line);overflow-wrap:anywhere}
.health-row>div:last-child{text-align:right}
.health-row .sub{display:block;font-size:12px;line-height:1.45}
.health-row strong{font-weight:550}
.health-alert{color:var(--orange);border-left:3px solid currentColor;padding:4px 10px}
.single .health-alert{margin:8px 10px 0}
summary:focus-visible,canvas:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
@media(pointer:coarse){button:not(.link),select,summary,nav button{min-height:42px}.check{min-height:38px}}
@container(max-width:210px){
  .single .unit{padding:11px 12px;gap:6px;align-items:flex-start;flex-direction:column}
  .unit .badge{width:30px;height:30px;--mdc-icon-size:19px}
  .unit .icon,.unit .icon>*{width:25px;height:25px}
  .unit-body{width:100%}
  .unit-detail{font-size:12px}
  .single .unit.icon-right:not(.vertical) .badge{position:absolute;right:8px;top:8px}
  .single .unit.icon-right:not(.vertical):has(.badge){position:relative;padding-right:42px}
}
.standalone h1{font-size:22px}.standalone h2{font-size:16px;margin:18px 0 8px}
.standalone .kicker{margin-bottom:3px;letter-spacing:.105em}
.standalone .stats{gap:10px;margin:14px 0 0;padding:12px 0;border-bottom:0}
.standalone .value{font-size:21px}
.standalone .scroll{max-height:510px;scrollbar-width:thin;scrollbar-color:var(--sub) transparent}
.standalone .tools{gap:8px}
.issue{padding:12px 0 6px;margin-top:6px;border-top:1px solid var(--line)}
.standalone summary{cursor:pointer;color:var(--sub)}
.standalone>.between{margin-bottom:10px}
.standalone input[type=search]{flex:1 1 140px;min-width:100px}
.standalone .map-info:empty{display:none}
.map-view{position:relative;margin-top:10px}
.map-view .map-flow{position:absolute;inset:0;height:100%;pointer-events:none}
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
