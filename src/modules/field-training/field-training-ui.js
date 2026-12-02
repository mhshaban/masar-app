import { notify, loadingHtml, errorHtml } from "../shared/ui-states.js?v=2026-09-06-polish-1";
import { listStudents, invalidateStudentsCache } from "../students/students-service.js";
import { getCurrentProfile } from "../../services/auth-service.js";
import { ensureXlsx } from "../../services/vendor-loader.js?v=2026-09-07-academic-fix-1";
import { readWorkbook } from "../../services/xlsx-parser.js";
import {
  DOCS, EDITABLE_FIELDS, loadFieldTraining, parseDistributionSheets, importDistribution,
  changeOrganization, updatePlacementFields, setDocument, saveSettings, buildExportRows, docsDone, todayIso,
} from "./field-training-service.js?v=2026-12-02-field-training-1";
import { exportDistributionWorkbook } from "./field-training-xlsx.js?v=2026-12-02-field-training-1";

const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const dash = (v) => (v == null || v === "" ? "—" : esc(v));
const TABS = [
  { key: "register", label: "سجل التوزيع" },
  { key: "docs", label: "المستندات" },
  { key: "changes", label: "سجل التغييرات" },
  { key: "settings", label: "بيانات الدفعة" },
];
const HISTORY_TYPE = { assign: "تعيين", change: "تغيير", remove: "إلغاء" };
const inputStyle = "display:block;width:100%;margin-top:4px;padding:8px 10px;border-radius:9px;border:1px solid var(--border);background:var(--surface);color:inherit;font-family:inherit;font-size:13px;";

function currentUserName() {
  const p = getCurrentProfile();
  return p?.full_name || p?.fullName || p?.username || "";
}

function uniqueSorted(values) {
  return [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b, "ar"));
}

function filterRows(rows, f) {
  const q = f.query.trim().toLowerCase();
  return rows.filter((r) => {
    if (f.specialization && r.specialization !== f.specialization) return false;
    if (f.section && r.section !== f.section) return false;
    if (f.organization && r.organization !== f.organization) return false;
    if (f.status === "assigned" && !r.organization) return false;
    if (f.status === "unassigned" && r.organization) return false;
    if (f.status === "changed" && !r.history.some((h) => h.type !== "assign")) return false;
    if (f.status === "docsMissing" && docsDone(r) === DOCS.length) return false;
    if (f.status === "docsComplete" && docsDone(r) !== DOCS.length) return false;
    if (q && !`${r.name} ${r.academicId} ${r.organization} ${r.section}`.toLowerCase().includes(q)) return false;
    return true;
  });
}

function filtersHtml(data, f, statusOptions) {
  const rows = data.register;
  const select = (name, label, values) => `<label class="hint" style="margin:0;flex:1;min-width:150px;">${label}
    <select name="${name}" style="${inputStyle}"><option value="">الكل</option>${values.map((v) => `<option value="${esc(v)}" ${f[name] === v ? "selected" : ""}>${esc(v)}</option>`).join("")}</select></label>`;
  return `<form class="card ft-filters" style="display:flex;gap:10px;flex-wrap:wrap;align-items:end;margin-bottom:16px;">
    <label class="hint" style="margin:0;flex:2;min-width:200px;">بحث<input name="query" type="search" value="${esc(f.query)}" placeholder="اسم الطالب، الرقم الأكاديمي، الشركة" style="${inputStyle}"></label>
    ${select("specialization", "التخصص", uniqueSorted(rows.map((r) => r.specialization)))}
    ${select("section", "الشعبة", uniqueSorted(rows.map((r) => r.section)))}
    ${select("organization", "الشركة", uniqueSorted(rows.map((r) => r.organization)))}
    <label class="hint" style="margin:0;flex:1;min-width:150px;">الحالة<select name="status" style="${inputStyle}">${statusOptions.map(([v, l]) => `<option value="${v}" ${f.status === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>
  </form>`;
}

function summaryHtml(s) {
  const tile = (label, value) => `<div class="card stat"><div class="label">${label}</div><div class="value">${value}</div></div>`;
  return `<div class="grid g5" style="margin-bottom:16px;">
    ${tile("طلبة المستوى الثالث", s.total)}
    ${tile("موزعون على شركات", s.assigned)}
    ${tile("بدون شركة", s.unassigned)}
    ${tile("عدد الشركات", s.companies)}
    ${tile("مستنداتهم مكتملة", s.docsComplete)}
  </div>`;
}

function registerHtml(rows) {
  if (!rows.length) return '<div class="card"><div class="empty">لا يوجد طلبة مطابقون للبحث.</div></div>';
  return `<div class="card"><p class="hint">${rows.length} طالب. اضغط «تعديل» لتغيير الشركة أو باقي بيانات التوزيعة؛ أي تغيير للشركة يُسجَّل بتاريخه وسببه في سجل الطالب.</p>
    <div class="tablewrap"><table>
    <thead><tr><th>م</th><th>الطالب</th><th>الشعبة</th><th>التخصص</th><th>الشركة</th><th>موقعها</th><th>التوصية</th><th>المواصلات</th><th>المرشد المتابع</th><th>الباص</th><th>التغييرات</th><th></th></tr></thead>
    <tbody>${rows.map((r, i) => {
      const changes = r.history.filter((h) => h.type !== "assign").length;
      return `<tr>
      <td class="num">${i + 1}</td>
      <td><strong>${esc(r.name)}</strong><div class="hint" style="margin:0;">${esc(r.academicId)}</div></td>
      <td>${dash(r.section)}</td>
      <td>${dash(r.specialization)}</td>
      <td>${r.organization ? esc(r.organization) : '<span class="pill pill-warning">بدون شركة</span>'}</td>
      <td>${dash(r.orgLocation)}</td>
      <td>${dash(r.recommended)}</td>
      <td>${dash(r.transportation)}</td>
      <td>${dash(r.iloName)}</td>
      <td>${dash(r.busNo)}</td>
      <td class="num">${changes ? `<span class="pill pill-teal">${changes}</span>` : "—"}</td>
      <td><button class="link-btn" data-edit="${esc(r.studentId)}">تعديل</button></td>
    </tr>`;
    }).join("")}</tbody></table></div></div>`;
}

function docsHtml(rows) {
  if (!rows.length) return '<div class="card"><div class="empty">لا يوجد طلبة مطابقون للبحث.</div></div>';
  return `<div class="card"><p class="hint">اضغط على خانة المستند عند استلامه من الطالب، ويُحفظ مباشرة مع تاريخ الاستلام.</p>
    <div class="tablewrap"><table>
    <thead><tr><th>م</th><th>الطالب</th><th>الشعبة</th>${DOCS.map((d) => `<th style="text-align:center;">${esc(d.label)}</th>`).join("")}<th>المكتمل</th></tr></thead>
    <tbody>${rows.map((r, i) => `<tr>
      <td class="num">${i + 1}</td>
      <td><strong>${esc(r.name)}</strong><div class="hint" style="margin:0;">${esc(r.academicId)}</div></td>
      <td>${dash(r.section)}</td>
      ${DOCS.map((d) => {
        const doc = r.docs?.[d.key];
        return `<td style="text-align:center;"><input type="checkbox" data-doc="${d.key}" data-student="${esc(r.studentId)}" ${doc?.done ? "checked" : ""} aria-label="${esc(d.label)} - ${esc(r.name)}" title="${doc?.date ? `استُلم ${esc(doc.date)}` : ""}"></td>`;
      }).join("")}
      <td class="num">${docsDone(r) === DOCS.length ? '<span class="pill pill-success">مكتمل</span>' : `${docsDone(r)} / ${DOCS.length}`}</td>
    </tr>`).join("")}</tbody></table></div></div>`;
}

function changesHtml(register) {
  const items = register.flatMap((r) => r.history.filter((h) => h.type !== "assign").map((h) => ({ ...h, name: r.name, section: r.section, studentId: r.studentId })))
    .sort((a, b) => String(b.at || b.date).localeCompare(String(a.at || a.date)));
  if (!items.length) return '<div class="card"><div class="empty">لا توجد تغييرات على الشركات بعد.</div></div>';
  return `<div class="card"><div class="tablewrap"><table>
    <thead><tr><th>التاريخ</th><th>الطالب</th><th>الشعبة</th><th>من</th><th>إلى</th><th>السبب</th><th>بواسطة</th></tr></thead>
    <tbody>${items.map((h) => `<tr><td>${dash(h.date)}</td><td><button class="link-btn" data-edit="${esc(h.studentId)}">${esc(h.name)}</button></td><td>${dash(h.section)}</td><td>${dash(h.from)}</td><td>${h.to ? esc(h.to) : '<span class="pill pill-warning">بدون شركة</span>'}</td><td>${dash(h.reason)}</td><td>${dash(h.by)}</td></tr>`).join("")}</tbody></table></div></div>`;
}

function settingsHtml(settings) {
  const field = (name, label) => `<label class="hint" style="flex:1;min-width:180px;">${label}<input name="${name}" value="${esc(settings[name] ?? "")}" style="${inputStyle}"></label>`;
  return `<form class="card ft-settings" style="display:flex;flex-direction:column;gap:10px;">
    <h2>بيانات الدفعة</h2>
    <p class="hint">تُكتب هذه البيانات في أعمدة Group و From و To و Educational Institution عند التصدير.</p>
    <div style="display:flex;gap:10px;flex-wrap:wrap;">${field("batchName", "اسم الدفعة")}${field("group", "رقم الدفعة (Group)")}${field("from", "من (From)")}${field("to", "إلى (To)")}</div>
    ${field("institution", "اسم المدرسة (Educational Institution)")}
    <div><button class="btn btn-primary" type="submit">حفظ</button></div>
  </form>`;
}

function historyListHtml(history) {
  if (!history.length) return '<p class="hint" style="margin:0;">لا يوجد سجل بعد.</p>';
  return `<ul class="plain">${[...history].reverse().map((h) => `<li class="row-item"><div class="body">
    <div class="title">${esc(HISTORY_TYPE[h.type] || h.type)}: ${h.from ? `${esc(h.from)} ← ` : ""}${h.to ? esc(h.to) : "بدون شركة"}</div>
    <div class="meta">${esc(h.date)}${h.reason ? ` · السبب: ${esc(h.reason)}` : ""}${h.by ? ` · ${esc(h.by)}` : ""}</div></div></li>`).join("")}</ul>`;
}

function openEditDialog(row, student, companies, onSaved) {
  const dialog = document.createElement("dialog");
  dialog.className = "user-edit-dialog";
  dialog.style.width = "min(680px, calc(100vw - 32px))";
  dialog.dir = "rtl";
  dialog.innerHTML = `<form method="dialog" novalidate>
    <div class="user-edit-head"><div><h2>${esc(row.name)}</h2><p>${esc(row.academicId)} · ${esc(row.section)} · ${esc(row.specialization)}</p></div><button type="button" class="user-edit-close" data-close aria-label="إغلاق">×</button></div>
    <div style="display:flex;gap:10px;flex-wrap:wrap;">
      <label class="user-edit-field" style="flex:2;min-width:220px;">الشركة<input name="organization" list="ft-companies" value="${esc(row.organization)}"></label>
      <datalist id="ft-companies">${companies.map((c) => `<option value="${esc(c)}"></option>`).join("")}</datalist>
      <label class="user-edit-field" style="flex:1;min-width:160px;">موقع الشركة<input name="orgLocation" value="${esc(row.orgLocation)}"></label>
    </div>
    <div class="ft-change" hidden style="display:flex;gap:10px;flex-wrap:wrap;">
      <label class="user-edit-field" style="flex:3;min-width:240px;">سبب تغيير الشركة (إلزامي)<input name="reason" placeholder="مثال: طلب الشركة، فرصة خاصة، عدم مواءمة التخصص"></label>
      <label class="user-edit-field" style="flex:1;min-width:140px;">تاريخ التغيير<input name="date" type="date" value="${todayIso()}"></label>
    </div>
    <div style="display:flex;gap:10px;flex-wrap:wrap;">
      ${EDITABLE_FIELDS.filter(([k]) => k !== "orgLocation").map(([key, label]) => `<label class="user-edit-field" style="flex:1;min-width:${key === "notes" ? 100 : 30}%;">${esc(label)}<input name="${key}" value="${esc(row[key])}"></label>`).join("")}
    </div>
    <div><h3 style="margin:0 0 6px;font-size:14px;">سجل الشركة</h3>${historyListHtml(row.history)}</div>
    <p class="ft-error" role="alert" style="color:var(--critical);margin:0;" hidden></p>
    <div class="user-edit-actions"><button class="btn btn-primary" type="submit">حفظ</button><button class="btn btn-ghost" type="button" data-close>إلغاء</button></div>
  </form>`;
  document.body.appendChild(dialog);
  const form = dialog.querySelector("form");
  const changeBox = dialog.querySelector(".ft-change");
  const errorEl = dialog.querySelector(".ft-error");
  const original = (row.organization || "").trim();
  const syncChange = () => {
    const next = form.organization.value.trim();
    changeBox.hidden = !(original && next !== original);
    changeBox.style.display = changeBox.hidden ? "none" : "flex";
  };
  syncChange();
  form.organization.addEventListener("input", syncChange);
  const close = () => { if (dialog.open) dialog.close(); dialog.remove(); };
  dialog.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", close));
  dialog.addEventListener("cancel", (e) => { e.preventDefault(); close(); });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    errorEl.hidden = true;
    const organization = form.organization.value.trim();
    const changing = original && organization !== original;
    if (changing && !form.reason.value.trim()) {
      errorEl.textContent = "اكتب سبب تغيير الشركة قبل الحفظ.";
      errorEl.hidden = false;
      form.reason.focus();
      return;
    }
    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    try {
      const fields = Object.fromEntries(EDITABLE_FIELDS.filter(([k]) => k !== "orgLocation").map(([k]) => [k, form[k].value]));
      await updatePlacementFields(student, fields);
      await changeOrganization(student, {
        organization,
        orgLocation: form.orgLocation.value,
        reason: form.reason.value,
        date: form.date.value,
        by: currentUserName(),
      });
      close();
      notify(changing ? "تم حفظ التعديل وتسجيل تغيير الشركة في سجل الطالب." : "تم حفظ بيانات التوزيعة.");
      onSaved();
    } catch (error) {
      errorEl.textContent = error.message || "تعذر الحفظ.";
      errorEl.hidden = false;
      btn.disabled = false;
    }
  });
  dialog.showModal();
}

export async function mountFieldTrainingView(container, options = {}) {
  let active = "register";
  const filters = { query: "", specialization: "", section: "", organization: "", status: "" };
  container.innerHTML = `<div class="topbar"><div><h1>التدريب الميداني «تكوين»</h1><div class="sub" id="ft-sub">طلبة المستوى الثالث: توزيعهم على الشركات ومستنداتهم.</div></div>
    <div class="forms-actions"><label class="btn btn-ghost" style="cursor:pointer;">استيراد ملف التوزيعة<input type="file" id="ft-import" accept=".xlsx,.xls" hidden></label><button class="btn btn-primary" id="ft-export" type="button">تصدير ملف التوزيعة Excel</button></div></div>
    <div id="ft-summary"></div>
    <div class="tabs" role="tablist">${TABS.map((t) => `<button class="tab${t.key === active ? " active" : ""}" data-tab="${t.key}">${t.label}</button>`).join("")}</div>
    <div id="ft-content">${loadingHtml()}</div>`;
  const content = container.querySelector("#ft-content");
  let data = null;

  async function load() {
    data = await loadFieldTraining(listStudents);
  }

  function render() {
    container.querySelectorAll(".tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === active));
    container.querySelector("#ft-summary").innerHTML = summaryHtml(data.summary);
    container.querySelector("#ft-sub").textContent = `${data.settings.batchName || ""} · من ${data.settings.from || "—"} إلى ${data.settings.to || "—"} · طلبة المستوى الثالث المسجلون في مسار`;
    if (active === "settings") {
      content.innerHTML = settingsHtml(data.settings);
      content.querySelector(".ft-settings").addEventListener("submit", async (e) => {
        e.preventDefault();
        const fd = Object.fromEntries(new FormData(e.target).entries());
        try {
          data.settings = await saveSettings(fd);
          notify("تم حفظ بيانات الدفعة.");
          render();
        } catch (error) { notify(error.message || "تعذر الحفظ."); }
      });
      return;
    }
    if (active === "changes") {
      content.innerHTML = changesHtml(data.register);
      bindEdit();
      return;
    }
    const statusOptions = active === "docs"
      ? [["", "الكل"], ["docsMissing", "مستندات ناقصة"], ["docsComplete", "مستندات مكتملة"]]
      : [["", "الكل"], ["assigned", "موزعون على شركة"], ["unassigned", "بدون شركة"], ["changed", "تغيّرت شركتهم"]];
    if (!statusOptions.some(([v]) => v === filters.status)) filters.status = "";
    const rows = filterRows(data.register, filters);
    content.innerHTML = filtersHtml(data, filters, statusOptions) + (active === "docs" ? docsHtml(rows) : registerHtml(rows));
    const form = content.querySelector(".ft-filters");
    form.addEventListener("submit", (e) => e.preventDefault());
    form.addEventListener("input", (e) => {
      filters[e.target.name] = e.target.value;
      const keepFocus = e.target.name === "query";
      const pos = e.target.selectionStart;
      render();
      if (keepFocus) {
        const q = content.querySelector('input[name="query"]');
        q.focus();
        try { q.setSelectionRange(pos, pos); } catch { /* ignore */ }
      }
    });
    bindEdit();
    content.querySelectorAll("[data-doc]").forEach((box) => box.addEventListener("change", async () => {
      const student = data.students.find((s) => String(s.id) === box.dataset.student);
      box.disabled = true;
      try {
        await setDocument(student, box.dataset.doc, box.checked, { by: currentUserName() });
        await load();
        render();
      } catch (error) {
        box.checked = !box.checked;
        box.disabled = false;
        notify(error.message || "تعذر حفظ المستند.");
      }
    }));
  }

  function bindEdit() {
    content.querySelectorAll("[data-edit]").forEach((btn) => btn.addEventListener("click", () => {
      const row = data.register.find((r) => String(r.studentId) === btn.dataset.edit);
      const student = data.students.find((s) => String(s.id) === btn.dataset.edit);
      if (!row || !student) return;
      const companies = uniqueSorted(data.register.map((r) => r.organization));
      openEditDialog(row, student, companies, async () => { await load(); render(); });
    }));
  }

  async function refresh() {
    try {
      await load();
      render();
    } catch (error) {
      content.innerHTML = errorHtml(error.message || "تعذر تحميل بيانات التدريب الميداني.", { retryId: "ft-retry" });
      content.querySelector("#ft-retry")?.addEventListener("click", refresh);
    }
  }

  container.querySelectorAll(".tab").forEach((b) => b.addEventListener("click", () => { active = b.dataset.tab; if (data) render(); }));

  container.querySelector("#ft-import").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      await ensureXlsx();
      const { sheetNames, sheets } = await readWorkbook(file);
      const parsed = parseDistributionSheets(sheetNames, sheets);
      invalidateStudentsCache();
      const students = await listStudents();
      const plan = await importDistribution(parsed.rows, students, { by: currentUserName() });
      const extra = plan.unmatched.length ? `، و${plan.unmatched.length} صف لطلبة غير مسجلين في مسار تم تجاهلهم` : "";
      const changed = plan.changed ? `، وتغيّرت شركة ${plan.changed} طالب (سُجّلت في سجلاتهم)` : "";
      notify(`تم استيراد ${plan.records.length} طالب من ورقة «${parsed.sheet}»${changed}${extra}.`);
      await refresh();
    } catch (error) {
      notify(error.message || "تعذر استيراد الملف.");
    }
  });

  container.querySelector("#ft-export").addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      if (!data) await load();
      const rows = buildExportRows(data.register, data.students, data.settings);
      const name = `التوزيعة ${data.settings.batchName || ""}.xlsx`.replace(/\s+/g, " ");
      await exportDistributionWorkbook(rows, name);
    } catch (error) {
      notify(error.message || "تعذر تصدير الملف.");
    } finally {
      btn.disabled = false;
    }
  });

  await refresh();
  // فتح بطاقة طالب محدد عند القدوم من ملفه (onGoto("fieldTraining", { studentId })).
  if (options.studentId && data) {
    filters.query = data.register.find((r) => String(r.studentId) === String(options.studentId))?.academicId || "";
    render();
    content.querySelector(`[data-edit="${CSS.escape(String(options.studentId))}"]`)?.click();
  }
}
