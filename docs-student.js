// ============ DMI Print — student document picker ============
// Lets a student add documents from the shop's library to the same order
// as their own uploads. They see name + page count only; the real file and
// the real price are handled on the server.
(function () {
  const { sb, $, esc, rupees } = window.KG;

  let catalog = [];     // active catalog rows (metadata only)
  let picks = [];       // {catalog_id,name,year,subject,pages,color_ok,fixed_price,copies,color,double}
  let settings = null;
  let curYear = null, curSub = null;
  let studentDept = "";  // normalised department the student typed, "" until they enter one
  let onChange = () => {};
  let started = false;

  const DRAFT = "dmi_picks";

  // tolerant match: "AI&ML" = "ai & ml" = "AIML"
  function norm(s) { return (s || "").toLowerCase().replace(/[^a-z0-9]/g, ""); }
  // a document with no dept (or "All") is visible to every department
  function docForEveryone(d) {
    const n = norm(d.dept);
    return n === "" || n === "all" || n === "alldepartments";
  }
  // the catalog this particular student is allowed to see
  function visibleCatalog() {
    return catalog.filter((d) => docForEveryone(d) || (studentDept && norm(d.dept) === studentDept));
  }

  function colourExtra() { return settings ? Number(settings.color_extra || 0) : 0; }
  // colour is offered only when the owner has set a shop colour amount AND this doc allows it
  function canColour(p) { return !!p.color_ok && colourExtra() > 0; }
  function price(p) {
    if (!settings) return 0;
    const color = p.color && canColour(p);
    if (p.fixed_price != null) {
      const per = Number(p.fixed_price) + (color ? colourExtra() : 0);
      return Math.round(per * p.copies * 100) / 100;
    }
    return Math.round((p.pages || 1) * p.copies * window.KG.rateFor(settings, color, p.double) * 100) / 100;
  }

  async function init(opts) {
    onChange = (opts && opts.onChange) || onChange;
    if (started) return;
    started = true;
    const { data, error } = await sb
      .from("catalog_docs")
      .select("id,dept,year,subject,name,pages,color_ok,fixed_price,color_price")
      .eq("active", true)
      .order("year").order("subject").order("sort").order("name");
    if (error) { started = false; return; }     // RLS/offline — just hide the feature
    catalog = data || [];
    restore();
    wire();
    render();
  }

  function setSettings(s) { settings = s; paintPicked(); }
  function setDept(d) {
    const n = norm(d);
    if (n === studentDept) return;
    studentDept = n;
    curYear = null; curSub = null;   // reset browse to the new department's first year/subject
    if (started) render();
  }
  function count() { return picks.length; }
  function total() { return Math.round(picks.reduce((a, p) => a + price(p), 0) * 100) / 100; }
  function payload() {
    return picks.map((p) => ({ catalog_id: p.catalog_id, copies: p.copies,
      color: !!(p.color && canColour(p)), double: !!(p.double && !(p.color && canColour(p))) }));
  }

  function save() {
    try {
      localStorage.setItem(DRAFT, JSON.stringify(
        picks.map((p) => ({ id: p.catalog_id, copies: p.copies, color: p.color, double: p.double }))));
    } catch (e) {}
  }
  function restore() {
    let saved = [];
    try { saved = JSON.parse(localStorage.getItem(DRAFT) || "[]"); } catch (e) {}
    picks = [];
    saved.forEach((s) => {
      const d = catalog.find((c) => c.id === s.id);
      if (d) picks.push(mkPick(d, s));
    });
  }
  function clear() { picks = []; save(); render(); onChange(); }

  function mkPick(d, opt) {
    return { catalog_id: d.id, name: d.name, year: d.year, subject: d.subject,
      pages: d.pages, color_ok: d.color_ok, fixed_price: d.fixed_price, color_price: d.color_price,
      copies: Math.min(100, Math.max(1, (opt && opt.copies) || 1)),
      color: !!(opt && opt.color) && !!d.color_ok,
      double: !!(opt && opt.double) };
  }

  // ---------------- render ----------------
  function render() {
    const card = $("#catalogCard");
    if (!card) return;
    if (!catalog.length) { card.hidden = true; return; }
    card.hidden = false;

    const mine = visibleCatalog();
    const hint = $("#catHint"), browse = $("#catBrowse");
    // not entered a department yet
    if (!studentDept) {
      if (hint) { hint.hidden = false; hint.innerHTML = "Enter your <b>department</b> above to see the documents stocked for you."; }
      if (browse) browse.hidden = true;
      $("#pickedList").innerHTML = "";
      return;
    }
    // entered, but nothing stocked for them
    if (!mine.length) {
      if (hint) { hint.hidden = false; hint.textContent = "No library documents for your department yet."; }
      if (browse) browse.hidden = true;
      paintPicked();
      return;
    }
    if (hint) hint.hidden = true;
    if (browse) browse.hidden = false;

    const years = [...new Set(mine.map((c) => c.year))];
    if (!curYear || !years.includes(curYear)) curYear = years[0];
    const subs = [...new Set(mine.filter((c) => c.year === curYear).map((c) => c.subject))];
    if (!curSub || !subs.includes(curSub)) curSub = subs[0];

    $("#catYears").innerHTML = years.map((y) =>
      `<button type="button" class="cat-chip${y === curYear ? " on" : ""}" data-year="${esc(y)}">${esc(y)}</button>`).join("");
    $("#catSubs").innerHTML = subs.map((s) =>
      `<button type="button" class="cat-chip${s === curSub ? " on" : ""}" data-sub="${esc(s)}">${esc(s)}</button>`).join("");

    const docs = mine.filter((c) => c.year === curYear && c.subject === curSub);
    $("#catDocs").innerHTML = docs.map((d) => {
      const on = picks.some((p) => p.catalog_id === d.id);
      const tag = d.fixed_price != null
        ? `₹${Number(d.fixed_price).toFixed(2)}/copy${d.color_ok && colourExtra() ? ` · colour +₹${colourExtra().toFixed(2)}` : ""}`
        : `${d.pages} pg`;
      return `<div class="cat-doc">
        <div class="cat-doc-main"><b>${esc(d.name)}</b><small class="muted">${tag}</small></div>
        <button type="button" class="btn small ${on ? "" : "primary"}" data-add="${d.id}">${on ? "✓ Added" : "+ Add"}</button>
      </div>`;
    }).join("");

    paintPicked();
  }

  function paintPicked() {
    const box = $("#pickedList");
    if (!box) return;
    if (!picks.length) { box.innerHTML = ""; return; }
    box.innerHTML = `<div class="picked-head">Documents you chose</div>` + picks.map((p) => {
      const colourBtns = canColour(p) ? `
        <div class="seg" data-f="color">
          <button type="button" class="${!p.color ? "on" : ""}" data-v="0">B/W</button>
          <button type="button" class="${p.color ? "on" : ""}" data-v="1">Colour</button>
        </div>` : "";
      // sides only apply to legacy page-counted docs, not priced items
      const sideBtns = p.fixed_price != null || (p.color && canColour(p)) ? "" : `
        <div class="seg" data-f="double">
          <button type="button" class="${!p.double ? "on" : ""}" data-v="0">1 side</button>
          <button type="button" class="${p.double ? "on" : ""}" data-v="1">2 sides</button>
        </div>`;
      return `<div class="file picked" data-pid="${p.catalog_id}">
        <div class="file-top">
          <div class="fname-wrap"><b class="fname">${esc(p.name)}</b>
            <small class="muted">${esc(p.year)} · ${esc(p.subject)}</small></div>
          <button type="button" class="xbtn" data-rm="${p.catalog_id}" aria-label="Remove">✕</button>
        </div>
        <div class="file-opts">
          <div class="copies"><span>Copies</span>
            <button type="button" class="stp" data-cp="-">−</button>
            <b class="cp-n">${p.copies}</b>
            <button type="button" class="stp" data-cp="+">+</button>
          </div>
          ${colourBtns}${sideBtns}
          <span class="line-price" data-pprice>${rupees(price(p))}</span>
        </div>
      </div>`;
    }).join("");
  }

  // ---------------- events ----------------
  function wire() {
    $("#catYears").addEventListener("click", (e) => {
      const b = e.target.closest("[data-year]"); if (!b) return;
      curYear = b.dataset.year; curSub = null; render();
    });
    $("#catSubs").addEventListener("click", (e) => {
      const b = e.target.closest("[data-sub]"); if (!b) return;
      curSub = b.dataset.sub; render();
    });
    $("#catDocs").addEventListener("click", (e) => {
      const b = e.target.closest("[data-add]"); if (!b) return;
      const id = b.dataset.add;
      const i = picks.findIndex((p) => p.catalog_id === id);
      if (i >= 0) picks.splice(i, 1);
      else {
        if (picks.length >= 20) { window.KG.toast("You can choose at most 20 documents in one order.", "warn"); return; }
        picks.push(mkPick(catalog.find((c) => c.id === id)));
      }
      save(); render(); onChange();
    });
    $("#pickedList").addEventListener("click", (e) => {
      const row = e.target.closest(".picked"); if (!row) return;
      const p = picks.find((x) => x.catalog_id === row.dataset.pid); if (!p) return;
      const rm = e.target.closest("[data-rm]");
      const cp = e.target.closest("[data-cp]");
      const seg = e.target.closest(".seg button");
      if (rm) { picks = picks.filter((x) => x !== p); }
      else if (cp) { p.copies = Math.min(100, Math.max(1, p.copies + (cp.dataset.cp === "+" ? 1 : -1))); }
      else if (seg) {
        const f = seg.parentElement.dataset.f;
        p[f] = seg.dataset.v === "1";
        if (p.color && canColour(p)) p.double = false;   // colour is single-side only
      } else return;
      save(); render(); onChange();
    });
  }

  window.DocsPick = { init, setSettings, setDept, count, total, payload, clear };
})();
