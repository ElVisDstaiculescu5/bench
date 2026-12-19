// A single local HTML file to browse the catalog. No network, no scripts from outside.
export function renderPage(cat) {
  const slim = { ...cat, tools: cat.tools.map(({ desc, ...t }) => t) };
  const data = JSON.stringify(slim).replace(/</g, '\\u003c');
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Bench catalog</title>
<style>
:root{--bg:#f7f7f5;--fg:#161616;--mute:#6b6b6b;--line:#e2e2de;--on:#1f7a3a;--half:#9a6a00;--off:#a33}
@media (prefers-color-scheme:dark){:root{--bg:#141414;--fg:#ececec;--mute:#9a9a9a;--line:#2c2c2c;--on:#5fc27e;--half:#e0b048;--off:#ff7b7b}}
*{box-sizing:border-box}body{margin:0;font:14px/1.45 system-ui,sans-serif;background:var(--bg);color:var(--fg)}
header{padding:20px 24px 8px}h1{margin:0 0 4px;font-size:20px}.mute{color:var(--mute)}
.bar{display:flex;gap:8px;flex-wrap:wrap;padding:8px 24px 16px;position:sticky;top:0;background:var(--bg);border-bottom:1px solid var(--line)}
input,select{font:inherit;padding:6px 10px;border:1px solid var(--line);border-radius:6px;background:transparent;color:inherit}
input{flex:1;min-width:200px}
table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:8px 24px;border-bottom:1px solid var(--line);vertical-align:top}
th{font-weight:600;font-size:12px;color:var(--mute);text-transform:uppercase;letter-spacing:.04em}
td.n{white-space:nowrap;font-weight:600}td.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.st{font-size:12px;font-weight:600}.st.on{color:var(--on)}.st.name-only{color:var(--half)}.st.off{color:var(--off)}
.tag{display:inline-block;font-size:11px;border:1px solid var(--line);border-radius:4px;padding:0 5px;margin-left:4px;color:var(--mute)}
</style></head><body>
<header><h1>Bench catalog</h1><div class="mute" id="sum"></div></header>
<div class="bar"><input id="q" placeholder="Find a tool…" aria-label="Find a tool">
<select id="k" aria-label="Kind"><option value="">All kinds</option><option>skill</option><option>plugin</option><option>mcp</option></select>
<select id="s" aria-label="State"><option value="">All states</option><option>on</option><option>name-only</option><option>off</option><option>unknown</option></select></div>
<table><thead><tr><th>Tool</th><th>Kind</th><th>State</th><th>What it does</th><th class="num">Tokens now</th></tr></thead><tbody id="rows"></tbody></table>
<script>
const D=${data};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const T=D.totals;
document.getElementById('sum').textContent=\`\${T.skills} skills · \${T.plugins} plugins · \${T.mcp} MCP servers · about \${T.listingTokens.toLocaleString()} tokens in every new chat (skill and plugin lists only) · scanned \${D.scannedAt.slice(0,16).replace('T',' ')}\`;
function draw(){
  const q=document.getElementById('q').value.toLowerCase(),k=document.getElementById('k').value,s=document.getElementById('s').value;
  document.getElementById('rows').innerHTML=D.tools.filter(t=>(!k||t.kind===k)&&(!s||t.state===s)&&(!q||(t.name+' '+t.short).toLowerCase().includes(q))).map(t=>
    \`<tr><td class="n">\${esc(t.name)}</td><td>\${esc(t.kind)}<span class="tag">\${esc(t.source)}</span></td>
    <td><span class="st \${esc(t.state)}">\${esc(t.state)}</span>\${t.switchable?'':'<span class="tag">fixed</span>'}</td>
    <td>\${esc(t.short)}\${(t.flags||[]).map(f=>'<span class="tag">'+esc(f)+'</span>').join('')}</td>
    <td class="num">\${t.tokens.listing==null?'?':t.tokens.listing}</td></tr>\`).join('');
}
for(const id of ['q','k','s'])document.getElementById(id).addEventListener('input',draw);
draw();
</script></body></html>
`;
}
