"use strict";
const PAGE = 40;
const $ = (s) => document.querySelector(s);
const LV = { none: 0, low: 1, medium: 2, high: 3, unknown: -1 };
const LABEL = { none: "No signals", low: "Low", medium: "Medium", high: "High", unknown: "Not scanned" };
let plugins = [], rules = {}, meta = {}, adv = [], view = [], page = 0, openId = null;
const state = { q: "", level: "all", sig: "", sort: "dl", desk: false, advOnly: false };

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const fmt = (n) => n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? (n / 1e3).toFixed(1) + "k" : String(n);
const ago = (d) => d == null ? "unknown" : d < 1 ? "today" : d === 1 ? "yesterday" : d < 60 ? d + " days ago" : d < 730 ? Math.round(d / 30) + " months ago" : (d / 365).toFixed(1) + " years ago";

async function init() {
  [plugins, rules, meta, adv] = await Promise.all(["plugins.json", "rules.json", "meta.json", "advisories.json"].map((f) => fetch(f).then((r) => r.json())));
  const sel = $("#sig");
  Object.entries(rules).forEach(([c, r]) => { const o = el("option", null, r.title); o.value = c; sel.append(o); });
  $("#gen").textContent = meta.generated;
  renderStats();
  readHash();
  ["q", "level", "sig", "sort"].forEach((k) => $("#" + k).addEventListener("input", (e) => { state[k] = e.target.value; page = 0; apply(); }));
  $("#desk").addEventListener("change", (e) => { state.desk = e.target.checked; page = 0; apply(); });
  $("#advOnly").addEventListener("change", (e) => { state.advOnly = e.target.checked; page = 0; apply(); });
  $("#prev").onclick = () => { page--; render(); scrollTo(0, 0); };
  $("#next").onclick = () => { page++; render(); scrollTo(0, 0); };
  window.addEventListener("hashchange", () => { readHash(); apply(); });
  apply();
}

function renderStats() {
  const box = $("#stats"); box.textContent = "";
  const items = [["all", meta.total, "All plugins"], ["high", meta.high, "High"], ["medium", meta.medium, "Medium"], ["low", meta.low, "Low"], ["none", meta.none, "No signals"], ["unknown", meta.unscanned, "Not scanned yet"]];
  items.forEach(([k, n, label]) => {
    const s = el("div", "stat" + (state.level === k ? " active" : "")); s.append(el("b", null, n.toLocaleString()), el("span", null, label));
    s.onclick = () => { state.level = k; $("#level").value = k; page = 0; apply(); };
    box.append(s);
  });
}

function readHash() {
  const m = /p=([\w.-]+)/.exec(location.hash); openId = m ? m[1] : null;
  if (openId) { const p = plugins.find((x) => x.id === openId); if (p) { state.q = p.n; $("#q").value = p.n; } }
}

function apply() {
  const q = state.q.trim().toLowerCase();
  view = plugins.filter((p) =>
    (state.level === "all" || p.l === state.level) &&
    (!state.sig || (p.s || []).includes(state.sig)) &&
    (!state.desk || p.ds) && (!state.advOnly || p.adv) &&
    (!q || p.n.toLowerCase().includes(q) || p.id.includes(q) || p.a.toLowerCase().includes(q) || p.d.toLowerCase().includes(q)));
  const cmp = {
    dl: (a, b) => b.dl - a.dl, risk: (a, b) => LV[b.l] - LV[a.l] || b.dl - a.dl,
    upd: (a, b) => b.u - a.u, stale: (a, b) => (b.st ?? 0) - (a.st ?? 0), name: (a, b) => a.n.localeCompare(b.n),
  }[state.sort];
  view.sort(cmp);
  renderStats(); render();
}

function render() {
  const list = $("#list"); list.textContent = "";
  const pages = Math.max(1, Math.ceil(view.length / PAGE)); page = Math.min(Math.max(page, 0), pages - 1);
  $("#count").textContent = `${view.length.toLocaleString()} plugins`;
  view.slice(page * PAGE, page * PAGE + PAGE).forEach((p) => list.append(row(p)));
  $("#prev").disabled = page === 0; $("#next").disabled = page >= pages - 1;
  $("#pageinfo").textContent = `Page ${page + 1} of ${pages}`;
}

function row(p) {
  const r = el("div", "row");
  const top = el("div", "top");
  const left = el("div"); left.append(el("span", "badge " + p.l, LABEL[p.l]), el("span", "name", p.n), el("span", "meta", "  by " + p.a));
  top.append(left, el("div", "meta", `${fmt(p.dl)} downloads · updated ${ago(p.st)}`));
  r.append(top, el("div", "desc", p.d));
  (p.s || []).filter((c) => rules[c] && rules[c].severity !== "info").forEach((c) => r.append(el("span", "tag sev-" + rules[c].severity, rules[c].title)));
  if (p.adv) r.append(el("span", "tag" + (p.advfixed ? "" : " sev-high"), (p.advfixed ? "Past advisory (fixed in latest): " : "Known advisory: ") + p.adv.join(", ")));
  r.onclick = (e) => { if (e.target.closest(".detail")) return; openId = openId === p.id ? null : p.id; history.replaceState(null, "", openId ? "#p=" + p.id : location.pathname); render(); };
  if (openId === p.id) r.append(detail(p));
  return r;
}

function detail(p) {
  const d = el("div", "detail");
  const link = el("a", null, "github.com/" + p.r); link.href = "https://github.com/" + p.r; link.rel = "noopener"; link.target = "_blank";
  d.append(el("div", "meta", "Latest release scanned: " + (p.v || "n/a") + (p.ds ? " · desktop only" : "") + " · "), link);
  if (p.l === "unknown") { d.append(el("p", null, p.e === "not-yet-scanned" ? "Not scanned yet. It will be picked up in an upcoming daily run." : "Could not scan this plugin (" + p.e + "). It may not publish release files in the standard location.")); return d; }
  (p.adv || []).forEach((c) => { const a = adv.find((x) => x.cve === c); if (!a) return; const b = el("div", "adv"); const l = el("a", null, a.cve); l.href = a.url; l.target = "_blank"; l.rel = "noopener"; b.append(l, el("span", null, ` (fixed in ${a.fixed}): ${a.summary} `), el("span", "meta", "[" + a.match + "]")); d.append(b); });
  const shown = (p.s || []).filter((c) => rules[c]);
  d.append(el("h3", null, shown.length ? "Signals found" : "No signals found"));
  const ul = el("ul"); shown.sort((a, b) => ["info", "low", "medium", "high"].indexOf(rules[b].severity) - ["info", "low", "medium", "high"].indexOf(rules[a].severity))
    .forEach((c) => { const li = el("li"); li.append(el("b", null, rules[c].title + " "), el("span", "meta", "(" + rules[c].severity + ") "), document.createTextNode(rules[c].why)); ul.append(li); });
  d.append(ul);
  if ((p.h || []).length) { d.append(el("h3", null, "Web addresses mentioned in the code")); d.append(el("div", "meta", p.h.join(", "))); }
  d.append(el("p", "meta", "These are automated heuristics on the published code, not a security verdict. Read the source before you decide. See How it works."));
  return d;
}
init();
