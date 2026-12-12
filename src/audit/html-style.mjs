export const style = `
:root{color-scheme:light;--ink:#102039;--muted:#52627a;--line:#dce3ed;--mint:#55e9b1;--amber:#ffc875;--blue:#93baff}
*{box-sizing:border-box}
body{margin:0;color:var(--ink);background:#f4f7fb;font:16px/1.5 system-ui,"Segoe UI",sans-serif;font-variant-numeric:tabular-nums}
main{max-width:1000px;margin:auto;padding:24px clamp(14px,4vw,40px) 48px}
header,.brand,.title,.right,.row,.toggle,.status{display:flex;align-items:center;gap:12px}
header,.title,.row{justify-content:space-between}
header{margin-bottom:34px}
.brand{font-size:21px;font-weight:850;letter-spacing:-.04em;gap:8px}
.brand span,.privacy,.right,.data,footer,.status{font-size:.87rem;letter-spacing:normal;font-weight:500}
.brand span{border-left:1px solid #bbc9dc;padding-left:12px;margin-left:4px;color:var(--muted)}
.privacy{color:#145749;display:flex;align-items:center;gap:6px}
h1,h2,p,dl,dd{margin:0}
h1{font-size:clamp(1.7rem,4vw,2.55rem);line-height:1.15;letter-spacing:-.04em}
h2{font-size:1.16rem;letter-spacing:-.02em}
.title,.row,.right{flex-wrap:wrap}
.right{color:var(--muted)}
.toggle{border-radius:10px;background:#e2e9f2;padding:3px;gap:2px}
label{cursor:pointer;border-radius:7px;padding:5px 13px;font-weight:600}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
#auto:checked~.title [for=auto],#bytes:checked~.title [for=bytes]{box-shadow:0 1px 4px #10203920;background:white;color:var(--ink)}
#auto:focus-visible~.title [for=auto],#bytes:focus-visible~.title [for=bytes]{outline:3px solid #2358ce}
#auto:checked~* [data-unit]+span,#bytes:checked~* [data-unit]{display:none}
section{border-radius:20px;background:white;border:1px solid var(--line);margin-top:20px;overflow:hidden}
.hero{padding:clamp(18px,4vw,34px);background:var(--ink);color:white;border:0}
.hero .row{align-items:flex-end;gap:16px}
.hero .stats{display:flex;flex-wrap:wrap;gap:12px 26px;padding-bottom:4px}
dt,.data{color:var(--muted)}
.hero dt,.hero p{color:#c6d6eb;font-size:.93rem}
dd{font-weight:650;letter-spacing:-.02em;overflow-wrap:anywhere;font-size:1.4rem}
.total dd{font-size:clamp(2rem,5vw,3.15rem);line-height:1.25;letter-spacing:-.04em}
.track{display:flex;overflow:hidden;border-radius:6px;background:#283e60;height:18px;margin:26px 0 20px}
.track i,.dot{background:var(--key)}
.dot{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:8px}
.base{--key:var(--blue)}
.reuse{--key:var(--mint)}
.extra{--key:var(--amber)}
.legend{display:flex;gap:20px;flex-wrap:wrap}
.legend>div{flex:1 1 160px;min-width:0}
.legend dd{font-size:1.33rem;margin-top:3px}
small{font-size:.83rem;font-weight:500;display:inline-block;color:#bccde5;margin-left:9px;letter-spacing:0}
.hero p{border-top:1px solid #354861;padding-top:16px;margin-top:18px}
.status{margin-top:14px;padding:12px 18px;border-radius:12px;gap:6px 18px;flex-wrap:wrap;background:#dcf7ec;color:#155143}
.over{background:#ffead0;color:#773e0a}
.caption{padding:20px 24px;align-items:baseline}
.groups>p:not(.empty){color:var(--muted);font-size:.9rem;padding:0 24px 18px}
.scroll+p:not(.empty){padding-top:16px;border-top:1px solid var(--line)}
.groups strong{color:var(--ink)}
.counts{display:grid;grid-template-columns:repeat(auto-fit,minmax(144px,1fr));padding:0 24px 18px;gap:12px}
.counts dt{font-size:.9rem}
td>span[aria-hidden=true]{display:none}
.scroll{overflow-x:auto}
table{border-collapse:collapse;width:100%;text-align:right}
th,td{border-top:1px solid #e7ecf3;padding:13px 24px}
thead th{background:#f7f9fc;color:var(--muted);font-size:.82rem;font-weight:600}
th:first-child{text-align:left}
tbody th{font-size:.95rem;font-weight:600}
td{overflow-wrap:anywhere}
tbody tr:hover{background:#f4faff}
tbody th .meter{margin-top:6px;border-radius:2px;background:#edf1f7;width:clamp(70px,18vw,200px);height:5px}
.meter i{display:block;height:100%;background:#3971cb;border-radius:2px}
.groups .meter i{background:#ce7d15}
.empty{padding:0 24px 22px;color:var(--muted)}
footer{padding:22px 2px 0;color:var(--muted)}
summary{cursor:pointer;font-weight:650;color:var(--ink)}
footer p{margin-top:8px}
@media(max-width:600px){
  main{padding-top:14px}header{margin-bottom:24px}.brand span{display:none}
  .title{gap:14px}.right{width:100%;justify-content:space-between}
  .legend{gap:12px}.legend>div{flex-basis:100%}.legend dt,.legend dd{font-size:.93rem}
  .legend>div{display:flex;align-items:baseline;justify-content:space-between;gap:0 10px;flex-wrap:wrap}
  .hero .stats{gap:10px 20px}.hero dt,.hero p{font-size:.84rem}
  th,td{padding:12px 9px;font-size:.86rem}thead th,tbody th{font-size:.78rem}
  section{border-radius:14px}.caption{padding:16px}.empty{padding:0 16px 16px}
}
@media screen and (max-width:600px){
  .counts{grid-template-columns:repeat(2,minmax(0,1fr));padding-inline:16px;overflow-wrap:anywhere}
  .groups>p:not(.empty){padding-inline:16px}
  .breakdown thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
  .breakdown tr{display:block;border-top:1px solid var(--line);padding-bottom:10px}
  .breakdown :is(th,td){display:flex;align-items:center;justify-content:space-between;gap:12px;border:0;padding:4px 16px}
  .breakdown tbody th{background:#f7f9fc;font-size:.9rem;padding-block:9px;margin-bottom:6px}
  .breakdown .meter{margin:0;width:45%}
  td>span[aria-hidden=true]{display:inline;color:var(--muted);text-align:left}
}
@media print{
  body{background:white}main{padding:0;max-width:none}
  .toggle,.sr{display:none}section,.hero,thead th{background:white;color:var(--ink);border:1px solid var(--line)}
  .hero dt,.hero p,.hero small{color:var(--muted)}.track,.dot,.meter{print-color-adjust:exact}
  th,td{padding:10px 8px;overflow-wrap:anywhere}
  .scroll{overflow:visible}tr,.hero,.caption{break-inside:avoid}.caption{break-after:avoid}
}`;
