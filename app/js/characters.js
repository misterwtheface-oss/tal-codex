// characters.js — Characters list and character page (CHR-1) with the dossier slot (CHR-2).
// Data: data/characters.json (tools/build_data.py), loaded on first visit. Routes: #/chars, #/char/<id>.
// Rendering only; no game rule lives here (D-006): facts, plain-words lines and dossiers come from the build.

const KEY = "talcodex.chars.v1";
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const PACKS = "Character packs";
const ALIGNS = ["Good", "Neutral", "Evil"];

let list = null;
let loading = null;
let filt = loadFilter();
const listScroll = { top: 0 }; // list scroll kept across page visits (A-no-scroll-reset)

function loadFilter() {
  try {
    const f = JSON.parse(localStorage.getItem(KEY));
    if (f && typeof f === "object") return { exp: f.exp || "", align: f.align || "" };
  } catch {}
  return { exp: "", align: "" };
}

function load() {
  if (!loading) loading = fetch("data/characters.json").then((r) => r.json()).then((d) => (list = d.characters));
  return loading;
}

// Expansions in release order (code expansion id), the single-character packs grouped last.
function expansions() {
  const seen = new Map();
  for (const c of list) if (!seen.has(c.expName)) seen.set(c.expName, c.expName === PACKS ? 1e9 : c.exp);
  return [...seen].sort((a, b) => a[1] - b[1]).map(([n]) => n);
}

const shown = () => list.filter((c) => (!filt.exp || c.expName === filt.exp) && (!filt.align || c.align === filt.align));
const statLine = (c) => `Strength ${c.s} · Craft ${c.c} · Life ${c.l} · Fate ${c.f}`;

function renderList(title, body) {
  const rows = shown();
  title.textContent = "Characters";
  body.innerHTML = `
    <div class="chr-filters">
      <label class="field"><span>Expansion</span><select id="chr-exp">
        <option value="">All expansions</option>
        ${expansions().map((e) => `<option value="${esc(e)}"${e === filt.exp ? " selected" : ""}>${esc(e)}</option>`).join("")}
      </select></label>
      <label class="field"><span>Alignment</span><select id="chr-align">
        <option value="">All alignments</option>
        ${ALIGNS.map((a) => `<option value="${a}"${a === filt.align ? " selected" : ""}>${a}</option>`).join("")}
      </select></label>
    </div>
    <p class="stats chr-count">${rows.length} of ${list.length} characters</p>
    <ul class="chr-list">${rows.map((c) => `
      <li><a class="chr-row" href="#/char/${encodeURIComponent(c.id)}">
        <img src="${esc(c.img)}" alt="" width="48" height="48" loading="lazy">
        <div class="chr-row-text"><b>${esc(c.name)}</b>
          <span>${esc(c.align)} · ${esc(c.expName)} · starts at ${esc(c.start)}</span>
          <span>${statLine(c)}</span></div>
      </a></li>`).join("")}</ul>`;
}

function renderDossier(blocks) {
  return blocks.map(([k, v]) =>
    k === "h" ? `<h4>${esc(v)}</h4>`
    : k === "ul" ? `<ul>${v.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`
    : `<p>${esc(v)}</p>`).join("");
}

function renderPage(id, title, body, hooks) {
  const c = list.find((x) => x.id === id);
  if (!c) { title.textContent = "Characters"; body.innerHTML = `<p class="note">No character called “${esc(id)}”.</p>`; return; }
  const picked = hooks.current() === c.id;
  const start = [c.spells ? `${c.spells} Spell${c.spells > 1 ? "s" : ""}` : "no Spells", `${c.g} gold`].join(", ");
  title.textContent = c.name;
  body.innerHTML = `
    <div class="chr-head">
      <img src="${esc(c.img)}" alt="${esc(c.name)}" width="112" height="112">
      <div><div class="chr-meta">${esc(c.align)} · ${esc(c.expName)}</div>
        <div class="chr-meta">Starts at <b>${esc(c.start)}</b> with ${start}</div>
        <div class="chr-meta">Moves with ${c.move} die</div>
        <button class="btn chr-pick" type="button" data-pick="${esc(c.id)}"${picked ? " disabled" : ""}>
          ${picked ? "Playing as this character" : "Play as this character"}</button></div>
    </div>
    <div class="chr-stats">${[["Strength", c.s], ["Craft", c.c], ["Life", c.l], ["Fate", c.f]]
      .map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join("")}</div>
    <h3 class="sec-title">Abilities</h3>
    <ul class="chr-abilities">${c.abilities.map((a) => `
      <li><div class="chr-card-text">${esc(a.t).replace(/\n/g, "<br>")}</div>
        <div class="chr-code"><span>In the code</span> ${esc(a.p)}</div></li>`).join("")}</ul>
    <h3 class="sec-title">Card text vs code</h3>
    ${c.tvc.length ? `<ul class="chr-tvc">${c.tvc.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>`
      : `<p class="stats">No difference found between the card and the code.</p>`}
    ${c.dossier ? `<h3 class="sec-title">Dossier</h3><div class="chr-dossier">${renderDossier(c.dossier)}</div>` : ""}`;
}

// route(hash, title, body, hooks) -> true when the hash is a Characters route. hooks: current() = setup character id,
// pick(id) = make it the setup character. Async on first visit (data load), then re-renders in place.
export function charRoute(h, title, body, hooks) {
  const isList = h === "#/chars";
  const isPage = h.startsWith("#/char/");
  if (!isList && !isPage) return false;
  if (!list) {
    title.textContent = "Characters";
    body.innerHTML = `<p class="stats">Loading…</p>`;
    load().then(() => { if (location.hash === h) charRoute(h, title, body, hooks); });
    return true;
  }
  if (isList) {
    renderList(title, body);
    body.scrollTop = listScroll.top; // back from a page lands where the list was (A-no-scroll-reset)
  } else {
    renderPage(decodeURIComponent(h.slice(7)), title, body, hooks);
    body.scrollTop = 0;
  }
  return true;
}

// Listeners on the shared layer body: filters re-render the list without a scroll jump; the pick button.
export function initCharacters(body, hooks) {
  body.addEventListener("change", (ev) => {
    const t = ev.target;
    if (t.id !== "chr-exp" && t.id !== "chr-align") return;
    filt[t.id === "chr-exp" ? "exp" : "align"] = t.value;
    localStorage.setItem(KEY, JSON.stringify(filt));
    const keep = body.scrollTop;
    renderList(document.getElementById("layer-title"), body);
    body.scrollTop = keep;
  });
  body.addEventListener("click", (ev) => {
    if (location.hash === "#/chars" && ev.target.closest(".chr-row")) listScroll.top = body.scrollTop;
    const p = ev.target.closest("[data-pick]");
    if (!p) return;
    hooks.pick(p.dataset.pick);
    p.disabled = true;
    p.textContent = "Playing as this character";
  });
}
