// ============ DMI Print — owner's document library ============
// Lets the owner stock documents (Year > Subject > Doc). Students later
// pick them by name + page count; the file stays in a private bucket only
// the owner can read. Pricing is done server-side from the real page count.
(function () {
  const { sb, $, $$, esc, toast } = window.KG;

  let docs = null;          // cached catalog rows
  let loaded = false;
  let editing = null;       // row being edited, or null when adding
  let q = "";
  let wired = false;


  async function load() {
    const { data, error } = await sb
      .from("catalog_docs")
      .select("*")
      .order("year").order("subject").order("sort").order("name");
    if (error) { toast("Couldn't load documents: " + error.message, "bad"); docs = []; return; }
    docs = data || [];
    loaded = true;
  }

  async function render() {
    if (!wired) wire();
    if (!loaded) { await load(); }
    paint();
  }

  function paint() {
    fillDatalists();
    const list = $("#docsList");
    let rows = docs.slice();
    if (q) {
      rows = rows.filter((d) =>
        [d.name, d.subject, d.year].join(" ").toLowerCase().includes(q));
    }
    if (!rows.length) {
      list.innerHTML = `<div class="empty card">${
        q ? "No document matches your search."
          : "No documents yet. Tap <b>+ Add document</b> to stock your first one."
      }</div>`;
      return;
    }
    // group Department > Year > Subject
    const byDept = {};
    rows.forEach((d) => {
      const dep = deptLabel(d);
      (byDept[dep] = byDept[dep] || {});
      (byDept[dep][d.year] = byDept[dep][d.year] || {});
      (byDept[dep][d.year][d.subject] = byDept[dep][d.year][d.subject] || []).push(d);
    });
    let html = "";
    Object.keys(byDept).sort().forEach((dep) => {
      html += `<div class="doc-dept">🎓 ${esc(dep)}</div>`;
      const years = byDept[dep];
      Object.keys(years).sort().forEach((year) => {
        html += `<h3 class="doc-year">${esc(year)}</h3>`;
        const subs = years[year];
        Object.keys(subs).sort().forEach((sub) => {
          html += `<div class="doc-sub"><b>${esc(sub)}</b></div><div class="doc-rows">`;
          subs[sub].forEach((d) => { html += docRow(d); });
          html += `</div>`;
        });
      });
    });
    list.innerHTML = html;
  }

  function docRow(d) {
    const price = d.fixed_price != null ? `₹${Number(d.fixed_price).toFixed(2)}/copy` : "per page";
    const colour = d.color_ok ? `<span class="chip">colour ok</span>` : `<span class="chip">B/W only</span>`;
    const off = d.active ? "" : `<span class="chip bad">hidden</span>`;
    return `<div class="doc-item${d.active ? "" : " off"}">
      <div class="doc-main">
        <b>${esc(d.name)}</b>
        <small class="muted">${price}</small>
      </div>
      <div class="doc-tags">${colour}${off}</div>
      <div class="doc-acts">
        <button class="btn small" data-doc-edit="${d.id}">Edit</button>
        <button class="btn small ghost" data-doc-toggle="${d.id}">${d.active ? "Hide" : "Show"}</button>
        <button class="btn small bad ghost" data-doc-del="${d.id}">Delete</button>
      </div>
    </div>`;
  }

  function deptLabel(d) {
    const v = (d.dept || "").trim();
    return v ? v : "All departments";
  }

  function fillDatalists() {
    const depts = [...new Set(docs.map((d) => (d.dept || "").trim()).filter(Boolean))].sort();
    const years = [...new Set(docs.map((d) => d.year))].sort();
    const subs = [...new Set(docs.map((d) => d.subject))].sort();
    const dl = $("#docDeptList"), yl = $("#docYearList"), sl = $("#docSubjectList");
    if (dl) dl.innerHTML = [`<option value="All">`].concat(depts.map((x) => `<option value="${esc(x)}">`)).join("");
    if (yl) yl.innerHTML = years.map((y) => `<option value="${esc(y)}">`).join("");
    if (sl) sl.innerHTML = subs.map((s) => `<option value="${esc(s)}">`).join("");
  }

  // ---------------- modal ----------------
  function openModal(row) {
    editing = row || null;
    const f = $("#docForm");
    f.reset();
    $("#docModalTitle").textContent = row ? "Edit document" : "Add document";
    $("#docSave").textContent = row ? "Save changes" : "Save document";
    if (row) {
      f.dept.value = (row.dept || "").trim() ? row.dept : "All";
      f.year.value = row.year;
      f.subject.value = row.subject;
      f.name.value = row.name;
      f.price.value = row.fixed_price != null ? row.fixed_price : "";
      f.color_ok.checked = row.color_ok !== false;
    }
    $("#docModal").hidden = false;
  }
  function closeModal() { $("#docModal").hidden = true; }

  async function onSave(e) {
    e.preventDefault();
    const f = $("#docForm");
    let dept = f.dept.value.trim();
    // "All" / "All departments" / blank  ->  visible to every department (stored null)
    if (/^all( departments?)?$/i.test(dept)) dept = "";
    const year = f.year.value.trim();
    const subject = f.subject.value.trim();
    const name = f.name.value.trim();
    const priceRaw = f.price.value.trim();
    const fixed_price = priceRaw === "" ? null : Math.max(0, Number(priceRaw));
    const color_ok = f.color_ok.checked;
    if (!f.dept.value.trim()) { toast("Set the department (type \"All\" for every department).", "bad"); return; }
    if (!year || !subject || !name) { toast("Fill year, subject and name.", "bad"); return; }
    if (!(fixed_price >= 0)) { toast("Enter the price.", "bad"); return; }

    const btn = $("#docSave");
    btn.disabled = true; const label = btn.textContent; btn.textContent = "Saving…";
    const patch = { dept: dept || null, year, subject, name, fixed_price, color_ok, color_price: null, pages: null, file_path: null };
    try {
      if (editing) {
        const { data, error } = await sb.from("catalog_docs").update(patch).eq("id", editing.id).select().single();
        if (error) throw error;
        replaceRow(data);
      } else {
        const { data, error } = await sb.from("catalog_docs").insert(patch).select().single();
        if (error) throw error;
        docs.push(data);
      }
      closeModal();
      paint();
      toast("Document saved.", "ok");
    } catch (err) {
      toast("Couldn't save: " + (err.message || err), "bad");
    } finally {
      btn.disabled = false; btn.textContent = label;
    }
  }

  function replaceRow(row) {
    const i = docs.findIndex((d) => d.id === row.id);
    if (i >= 0) docs[i] = row; else docs.push(row);
  }

  async function toggleActive(id) {
    const d = docs.find((x) => x.id === id);
    if (!d) return;
    const { data, error } = await sb.from("catalog_docs")
      .update({ active: !d.active }).eq("id", id).select().single();
    if (error) { toast("Couldn't update: " + error.message, "bad"); return; }
    replaceRow(data); paint();
  }

  async function del(id) {
    const d = docs.find((x) => x.id === id);
    if (!d) return;
    if (!confirm(`Delete "${d.name}" permanently?\n\nTip: "Hide" keeps it for past orders but stops students seeing it. Delete removes it for good.`))
      return;
    if (d.file_path) await sb.storage.from("catalog").remove([d.file_path]);
    const { error } = await sb.from("catalog_docs").delete().eq("id", id);
    if (error) { toast("Couldn't delete: " + error.message, "bad"); return; }
    docs = docs.filter((x) => x.id !== id);
    paint();
    toast("Document deleted.", "ok");
  }

  function wire() {
    wired = true;
    $("#docAddBtn").onclick = () => openModal(null);
    $("#docCancel").onclick = closeModal;
    $("#docModal").onclick = (e) => { if (e.target.id === "docModal") closeModal(); };
    $("#docForm").onsubmit = onSave;
    $("#docSearch").oninput = (e) => { q = e.target.value.trim().toLowerCase(); paint(); };
    $("#docsList").addEventListener("click", (e) => {
      const ed = e.target.closest("[data-doc-edit]");
      const tg = e.target.closest("[data-doc-toggle]");
      const dl = e.target.closest("[data-doc-del]");
      if (ed) openModal(docs.find((d) => d.id === ed.dataset.docEdit));
      else if (tg) toggleActive(tg.dataset.docToggle);
      else if (dl) del(dl.dataset.docDel);
    });
  }

  window.DocsAdmin = { render, reload: async () => { await load(); paint(); } };
})();
