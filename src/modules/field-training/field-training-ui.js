import { notify, confirmDialog, loadingHtml, errorHtml } from "../shared/ui-states.js?v=2026-09-06-polish-1";
import { listStudents, invalidateStudentsCache } from "../students/students-service.js";
import { getCurrentProfile } from "../../services/auth-service.js";
import { ensureXlsx } from "../../services/vendor-loader.js?v=2026-09-07-academic-fix-1";
import {
  DOCS, EDITABLE_FIELDS, TRAINING_FIELDS, OPPORTUNITY_SOURCES, COMPANY_FIELDS, loadFieldTraining,
  saveCompany, removeCompany, resolveCompany, addCompaniesFromRegister, companiesFromRegister, parseDistributionSheets, importDistribution,
  changeOrganization, updatePlacementFields, setDocument, saveSettings, buildExportRows, docsDone, todayIso,
} from "./field-training-service.js?v=2026-12-02-field-training-3";
import { exportDistributionWorkbook } from "./field-training-xlsx.js?v=2026-12-02-field-training-3";
import {
  buildCounselorAlerts, counselorAlertText, whatsappUrl, mailtoUrl, syncPlanAndFollowUp, certificateEligible, buildTrainingCertificate,
} from "./field-training-links.js?v=2026-12-02-field-training-3";
import { normalizeCertificateRecord, saveCertificate, getCertificate } from "../forms/certificate-service.js?v=2026-11-23-certificates-layout-1";
import { CERTIFICATE_TEMPLATES } from "../forms/certificates-ui.js?v=2026-12-02-ft-certs-1";

const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const dash = (v) => (v == null || v === "" ? "—" : esc(v));
const TABS = [
  { key: "register", label: "سجل التوزيع" },
  { key: "companies", label: "الشركات والفرص" },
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
    if (f.status === "tentative" && !(r.organization && !r.confirmed)) return false;
    if (f.status === "unlinked" && !(r.organization && !r.companyId)) return false;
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
  return `<div class="grid g3" style="margin-bottom:16px;">
    ${tile("طلبة المستوى الثالث", s.total)}
    ${tile("موزعون على شركات", s.assigned)}
    ${tile("بدون شركة", s.unassigned)}
    ${tile("شركة غير مؤكدة", s.tentative)}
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
      <td>${r.organization ? `${esc(r.organization)}${r.confirmed ? "" : ' <span class="pill pill-warning">غير مؤكدة</span>'}` : '<span class="pill pill-warning">بدون شركة</span>'}</td>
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

function companiesHtml(usage, suggestions) {
  const sourceLabel = (k) => OPPORTUNITY_SOURCES.find((o) => o.key === k)?.label.replace(/ \(.*\)$/, "") || "—";
  const rows = [...usage].sort((a, b) => a.name.localeCompare(b.name, "ar"));
  return `<div class="card" style="margin-bottom:16px;display:flex;gap:10px;flex-wrap:wrap;align-items:center;justify-content:space-between;">
      <p class="hint" style="margin:0;flex:1;min-width:260px;">سجل الشركات حسب «استمارة الفرص»: بيانات الشركة والمسؤول، ومجالات التدريب، وعدد المقاعد لكل تخصص. التوزيع يرتبط بالشركة ويُحسب المتبقي تلقائيًا.</p>
      <div class="forms-actions">
        ${suggestions.length ? `<button class="btn btn-ghost" type="button" id="ft-co-seed">إضافة ${suggestions.length} شركة من التوزيعة</button>` : ""}
        <button class="btn btn-primary" type="button" id="ft-co-add">إضافة شركة</button>
      </div>
    </div>
    ${rows.length ? `<div class="card"><div class="tablewrap"><table>
      <thead><tr><th>الشركة</th><th>المنطقة</th><th>المسار</th><th>نوع الفرصة</th><th>المقاعد</th><th>الموزعون</th><th>المتبقي</th><th>المسؤول</th><th>الهاتف</th><th></th></tr></thead>
      <tbody>${rows.map((c) => `<tr>
        <td><button class="link-btn" data-co-students="${esc(c.id)}"><strong>${esc(c.name)}</strong></button>${c.bySpec.length ? `<div class="hint" style="margin:0;">${c.bySpec.map((x) => `${esc(x.specialization)}: ${x.used}/${x.count}`).join(" · ")}</div>` : ""}</td>
        <td>${dash(c.location)}</td>
        <td>${dash(c.track)}</td>
        <td>${esc(sourceLabel(c.source))}</td>
        <td class="num">${c.totalSeats || "—"}</td>
        <td class="num">${c.assigned}</td>
        <td class="num">${c.left == null ? "—" : c.left < 0 ? `<span class="pill pill-critical">${c.left}</span>` : c.left}</td>
        <td>${dash(c.contactName)}</td>
        <td>${dash(c.mobile || c.officePhone)}</td>
        <td><div class="forms-actions"><button class="link-btn" data-co-edit="${esc(c.id)}">تعديل</button><button class="link-btn forms-danger" data-co-remove="${esc(c.id)}">حذف</button></div></td>
      </tr>`).join("")}</tbody></table></div></div>` : '<div class="card"><div class="empty">لا توجد شركات مسجلة بعد. أضف شركة أو أضف الشركات المؤكدة من التوزيعة الحالية.</div></div>'}`;
}

function openCompanyDialog(company, specializations, onSave) {
  const c = company || { source: "ministry", seats: [], fields: [] };
  const dialog = document.createElement("dialog");
  dialog.className = "user-edit-dialog";
  dialog.style.width = "min(760px, calc(100vw - 32px))";
  dialog.dir = "rtl";
  const seatsMap = new Map((c.seats || []).map((x) => [x.specialization, x.count]));
  const specs = [...new Set([...specializations, ...seatsMap.keys()])].filter(Boolean);
  const fieldsFor = (track) => track ? TRAINING_FIELDS[track] : [...TRAINING_FIELDS["صناعي"], ...TRAINING_FIELDS["تجاري"]];
  const fieldBoxes = (track) => [...new Set(fieldsFor(track))].map((f) => `<label style="display:inline-flex;gap:5px;align-items:center;font-size:12.5px;margin-inline-end:12px;"><input type="checkbox" name="fields" value="${esc(f)}" ${(c.fields || []).includes(f) ? "checked" : ""}>${esc(f)}</label>`).join("");
  const field = ([key, label], extra = "") => `<label class="user-edit-field" style="flex:1;min-width:${key === "name" || key === "notes" ? 60 : 28}%;">${esc(label)}<input name="${key}" value="${esc(c[key])}" ${extra}></label>`;
  dialog.innerHTML = `<form method="dialog" novalidate>
    <div class="user-edit-head"><div><h2>${c.id ? "تعديل شركة" : "إضافة شركة"}</h2><p>حسب بيانات «استمارة الفرص».</p></div><button type="button" class="user-edit-close" data-close aria-label="إغلاق">×</button></div>
    <div style="display:flex;gap:10px;flex-wrap:wrap;">
      ${field(COMPANY_FIELDS[0], "required")}
      <label class="user-edit-field" style="flex:1;min-width:28%;">المسار<select name="track" style="padding:10px 12px;border-radius:9px;border:1px solid var(--border);background:var(--surface);color:inherit;font-family:inherit;"><option value="">الاثنين</option>${["صناعي", "تجاري"].map((t) => `<option ${c.track === t ? "selected" : ""}>${t}</option>`).join("")}</select></label>
      <label class="user-edit-field" style="flex:1;min-width:60%;">نوع الفرصة<select name="source" style="padding:10px 12px;border-radius:9px;border:1px solid var(--border);background:var(--surface);color:inherit;font-family:inherit;">${OPPORTUNITY_SOURCES.map((o) => `<option value="${o.key}" ${c.source === o.key ? "selected" : ""}>${esc(o.label)}</option>`).join("")}</select></label>
      ${COMPANY_FIELDS.slice(1).map((f) => field(f)).join("")}
    </div>
    <div><h3 style="margin:0 0 6px;font-size:14px;">مجالات التدريب</h3><div class="ft-fields">${fieldBoxes(c.track)}</div></div>
    <div><h3 style="margin:0 0 6px;font-size:14px;">المقاعد لكل تخصص</h3>
      <div style="display:flex;gap:10px;flex-wrap:wrap;">${specs.map((sp) => `<label class="user-edit-field" style="flex:0 0 150px;">${esc(sp)}<input type="number" min="0" data-seat="${esc(sp)}" value="${esc(seatsMap.get(sp) ?? "")}"></label>`).join("")}</div>
    </div>
    <p class="ft-error" role="alert" style="color:var(--critical);margin:0;" hidden></p>
    <div class="user-edit-actions"><button class="btn btn-primary" type="submit">حفظ</button><button class="btn btn-ghost" type="button" data-close>إلغاء</button></div>
  </form>`;
  document.body.appendChild(dialog);
  const form = dialog.querySelector("form");
  const close = () => { if (dialog.open) dialog.close(); dialog.remove(); };
  dialog.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", close));
  dialog.addEventListener("cancel", (e) => { e.preventDefault(); close(); });
  form.track.addEventListener("change", () => {
    const checked = new Set([...form.querySelectorAll('input[name="fields"]:checked')].map((x) => x.value));
    c.fields = [...checked];
    form.querySelector(".ft-fields").innerHTML = fieldBoxes(form.track.value);
  });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = form.querySelector(".ft-error");
    err.hidden = true;
    const input = { id: c.id, track: form.track.value, source: form.source.value };
    for (const [key] of COMPANY_FIELDS) input[key] = form[key].value;
    input.fields = [...form.querySelectorAll('input[name="fields"]:checked')].map((x) => x.value);
    input.seats = [...form.querySelectorAll("[data-seat]")].map((x) => ({ specialization: x.dataset.seat, count: x.value }));
    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    try {
      await onSave(input);
      close();
    } catch (error) {
      err.textContent = error.message || "تعذر الحفظ.";
      err.hidden = false;
      btn.disabled = false;
    }
  });
  dialog.showModal();
  form.name.focus();
}

function alertsHtml(groups, settings) {
  if (!groups.length) return '<div class="card"><div class="empty">مستندات جميع الطلبة مكتملة — لا يوجد ما يُنبَّه عليه.</div></div>';
  const sent = settings.alertsSent || {};
  const total = groups.reduce((n, g) => n + g.count, 0);
  return `<div class="card" style="margin-bottom:16px;display:flex;gap:10px;flex-wrap:wrap;align-items:center;justify-content:space-between;">
      <p class="hint" style="margin:0;flex:1;min-width:260px;">${total} طالب ناقصة مستنداتهم عند ${groups.length} مرشد شعبة. أرسل لكل مرشد قائمة شعبته بالواتساب أو الإيميل، أو اطبع القوائم.</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;"><button class="btn btn-ghost" type="button" id="ft-alerts-print">طباعة كل القوائم</button><button class="btn btn-ghost" type="button" id="ft-alerts-back">رجوع لجدول المستندات</button></div>
    </div>
    ${groups.map((g, i) => `<div class="card" style="margin-bottom:12px;">
      <div class="card-head" style="flex-wrap:wrap;gap:8px;"><div><h2 style="margin:0;">${esc(g.name)}</h2>
        <div class="hint" style="margin:0;">${g.sections.map((s) => `شعبة ${esc(s.section)}`).join("، ")} · ${g.count} طالب${sent[g.name] ? ` · آخر تنبيه ${esc(sent[g.name])}` : ""}</div></div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          ${g.phone ? `<button class="btn btn-ghost" type="button" data-alert-wa="${i}">واتساب</button>` : ""}
          ${g.email ? `<button class="btn btn-ghost" type="button" data-alert-mail="${i}">إيميل</button>` : ""}
          <button class="btn btn-ghost" type="button" data-alert-copy="${i}">نسخ النص</button>
          <button class="btn btn-ghost" type="button" data-alert-print="${i}">طباعة</button>
        </div></div>
      <div class="tablewrap"><table><thead><tr><th>الشعبة</th><th>الطالب</th><th>المستندات الناقصة</th></tr></thead>
      <tbody>${g.sections.flatMap((sec) => sec.students.map((st) => `<tr><td>${esc(sec.section)}</td><td><strong>${esc(st.name)}</strong><div class="hint" style="margin:0;">${esc(st.academicId)}</div></td><td>${st.missing.map((m) => `<span class="pill pill-warning" style="margin:2px;">${esc(m)}</span>`).join("")}</td></tr>`)).join("")}</tbody></table></div>
    </div>`).join("")}`;
}

function alertsPrintDocument(groups, settings) {
  const pages = groups.map((g) => `<section class="page"><h1>متابعة مستندات التدريب الميداني «تكوين»</h1>
    <p class="meta">${esc(settings.batchName || "")} · مرشد الشعبة: <strong>${esc(g.name)}</strong> · ${g.sections.map((s) => `شعبة ${esc(s.section)}`).join("، ")}</p>
    <table><thead><tr><th>م</th><th>الشعبة</th><th>الطالب</th><th>الرقم الأكاديمي</th><th>المستندات الناقصة</th><th>تم الاستلام</th></tr></thead>
    <tbody>${g.sections.flatMap((sec) => sec.students.map((st) => ({ ...st, section: sec.section }))).map((st, i) => `<tr><td>${i + 1}</td><td>${esc(st.section)}</td><td>${esc(st.name)}</td><td>${esc(st.academicId)}</td><td>${esc(st.missing.join("، "))}</td><td></td></tr>`).join("")}</tbody></table>
    <p class="foot">قسم الإرشاد الأكاديمي</p></section>`).join("");
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>مستندات التدريب الميداني الناقصة</title><style>
    @page { size: A4; margin: 14mm; } body { font-family: "Sakkal Majalla", "Cairo", Tahoma, sans-serif; color: #111; }
    .page { page-break-after: always; } .page:last-child { page-break-after: auto; }
    h1 { font-size: 20px; color: #1b2a4a; margin: 0 0 6px; } .meta { margin: 0 0 12px; font-size: 14px; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; } th, td { border: 1px solid #999; padding: 5px 7px; text-align: right; vertical-align: top; }
    th { background: #1b2a4a; color: #fff; } td:last-child { width: 70px; } .foot { margin-top: 18px; text-align: left; font-weight: bold; }
  </style></head><body>${pages}<script>window.onload=function(){window.print();}<\/script></body></html>`;
}

function planLinkHtml(link) {
  if (!link) return '<p class="hint" style="margin:0;">جارٍ التحقق من الربط بالخطة التنفيذية…</p>';
  if (!link.action) return '<p class="hint" style="margin:0;">لم يُعثر على إجراء «التدريب الميداني» في الخطة التنفيذية، فلا يتم التحديث الآلي.</p>';
  return `<p class="hint" style="margin:0;">مرتبط بإجراء الخطة: <strong>${esc(link.action.projectTitle)}</strong> — ${esc(link.action.action)}<br>
    وببند تقرير المتابعة ${esc(link.followUp?.no || link.followUpId || "")}. يُحدَّث فيهما سطر واحد بأرقام التوزيع والمستندات تلقائيًا بعد كل تعديل هنا، ويبقى باقي النص كما هو.</p>
    ${link.line ? `<p style="margin:8px 0 0;font-size:13px;">${esc(link.line)}</p>` : ""}${link.error ? `<p class="hint" style="margin:6px 0 0;color:var(--danger,#b42318);">تعذر التحديث: ${esc(link.error)}</p>` : ""}`;
}

function settingsHtml(settings) {
  const field = (name, label) => `<label class="hint" style="flex:1;min-width:180px;">${label}<input name="${name}" value="${esc(settings[name] ?? "")}" style="${inputStyle}"></label>`;
  return `<form class="card ft-settings" style="display:flex;flex-direction:column;gap:10px;">
    <h2>بيانات الدفعة</h2>
    <p class="hint">تُكتب هذه البيانات في أعمدة Group و From و To و Educational Institution عند التصدير.</p>
    <div style="display:flex;gap:10px;flex-wrap:wrap;">${field("batchName", "اسم الدفعة")}${field("group", "رقم الدفعة (Group)")}${field("from", "من (From)")}${field("to", "إلى (To)")}</div>
    ${field("institution", "اسم المدرسة (Educational Institution)")}
    <div><button class="btn btn-primary" type="submit">حفظ</button></div>
  </form>
  <div class="card" style="margin-top:16px;display:flex;flex-direction:column;gap:10px;">
    <div class="card-head" style="flex-wrap:wrap;gap:8px;"><h2 style="margin:0;">الربط بالخطة التنفيذية وتقرير المتابعة</h2><button class="btn btn-ghost" type="button" id="ft-sync-now">تحديث الآن</button></div>
    <div id="ft-plan-link"></div>
  </div>`;
}

function historyListHtml(history) {
  if (!history.length) return '<p class="hint" style="margin:0;">لا يوجد سجل بعد.</p>';
  return `<ul class="plain">${[...history].reverse().map((h) => `<li class="row-item"><div class="body">
    <div class="title">${esc(HISTORY_TYPE[h.type] || h.type)}: ${h.from ? `${esc(h.from)} ← ` : ""}${h.to ? esc(h.to) : "بدون شركة"}</div>
    <div class="meta">${esc(h.date)}${h.reason ? ` · السبب: ${esc(h.reason)}` : ""}${h.by ? ` · ${esc(h.by)}` : ""}</div></div></li>`).join("")}</ul>`;
}

function openEditDialog(row, student, data, onSaved) {
  const registry = data.companies;
  const companies = uniqueSorted([...registry.map((c) => c.name), ...data.register.map((r) => r.organization)]);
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
    <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:center;">
      <label style="display:inline-flex;gap:6px;align-items:center;font-size:13px;font-weight:700;"><input type="checkbox" name="confirmed" ${row.organization && !row.confirmed ? "" : "checked"}> الشركة مؤكدة (موافقة رسمية)</label>
      <span class="hint ft-seat-hint" style="margin:0;"></span>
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
  const seatHint = dialog.querySelector(".ft-seat-hint");
  const syncSeats = () => {
    const company = resolveCompany(registry, { organization: form.organization.value });
    if (!company) { seatHint.textContent = form.organization.value.trim() ? "غير مسجلة في سجل الشركات." : ""; return; }
    const u = data.usage.find((x) => x.id === company.id);
    const spec = u?.bySpec.find((x) => x.specialization === (row.specialization || "").trim());
    if (!form.orgLocation.value && company.location) form.orgLocation.value = company.location;
    seatHint.textContent = spec ? `مقاعد ${spec.specialization}: ${spec.used} من ${spec.count} (المتبقي ${spec.left})` : (u?.totalSeats ? `المقاعد: ${u.assigned} من ${u.totalSeats}` : "مسجلة في سجل الشركات.");
  };
  syncChange();
  syncSeats();
  form.organization.addEventListener("input", () => { syncChange(); syncSeats(); });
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
      const company = resolveCompany(registry, { organization });
      await changeOrganization(student, {
        organization: company?.name || organization,
        companyId: company?.id || null,
        confirmed: !!form.confirmed.checked,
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
    <div class="forms-actions"><label class="btn btn-ghost" style="cursor:pointer;">استيراد ملف التوزيعة<input type="file" id="ft-import" accept=".xlsx,.xls" hidden></label><button class="btn btn-ghost" id="ft-certs" type="button">شهادات التدريب</button><button class="btn btn-primary" id="ft-export" type="button">تصدير ملف التوزيعة Excel</button></div></div>
    <div id="ft-summary"></div>
    <div class="tabs" role="tablist">${TABS.map((t) => `<button class="tab${t.key === active ? " active" : ""}" data-tab="${t.key}">${t.label}</button>`).join("")}</div>
    <div id="ft-content">${loadingHtml()}</div>`;
  const content = container.querySelector("#ft-content");
  let data = null;
  let showAlerts = false;
  let planLink = null;
  let syncTimer = null;

  async function load() {
    data = await loadFieldTraining(listStudents);
    scheduleSync();
  }

  // تحديث الخطة والمتابعة بعد كل تحميل (يكتب فقط إذا تغيّرت الأرقام).
  function scheduleSync(delay = 1200) {
    clearTimeout(syncTimer);
    syncTimer = setTimeout(runSync, delay);
  }
  async function runSync() {
    if (!data) return;
    try {
      planLink = await syncPlanAndFollowUp(data);
    } catch (error) {
      console.warn("تعذر تحديث الخطة والمتابعة", error);
      planLink = { ...(planLink || {}), error: error.message || "خطأ غير معروف" };
    }
    const box = container.querySelector("#ft-plan-link");
    if (box) box.innerHTML = planLinkHtml(planLink);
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
          scheduleSync(0);
        } catch (error) { notify(error.message || "تعذر الحفظ."); }
      });
      content.querySelector("#ft-plan-link").innerHTML = planLinkHtml(planLink);
      content.querySelector("#ft-sync-now").addEventListener("click", async (e) => {
        e.currentTarget.disabled = true;
        await runSync();
        notify(planLink?.error ? "تعذر التحديث." : planLink?.changed ? "تم تحديث الخطة التنفيذية وتقرير المتابعة." : "الخطة والمتابعة محدّثتان مسبقًا.");
        e.currentTarget.disabled = false;
      });
      return;
    }
    if (active === "companies") {
      const suggestions = companiesFromRegister(data.register, data.companies);
      content.innerHTML = companiesHtml(data.usage, suggestions);
      const specializations = uniqueSorted(data.register.map((r) => (r.specialization || "").trim()));
      const onSave = async (input) => { await saveCompany(input, data.companies); notify("تم حفظ الشركة."); await load(); render(); };
      content.querySelector("#ft-co-add").addEventListener("click", () => openCompanyDialog(null, specializations, onSave));
      content.querySelector("#ft-co-seed")?.addEventListener("click", async (e) => {
        e.currentTarget.disabled = true;
        try {
          const added = await addCompaniesFromRegister(data.register);
          notify(`تم إضافة ${added.length} شركة إلى السجل، وعدد مقاعد كل شركة مبدئيًا = عدد الموزعين عليها.`);
          await load(); render();
        } catch (error) { notify(error.message || "تعذرت الإضافة."); }
      });
      content.querySelectorAll("[data-co-edit]").forEach((b) => b.addEventListener("click", () => openCompanyDialog(data.companies.find((c) => c.id === b.dataset.coEdit), specializations, onSave)));
      content.querySelectorAll("[data-co-remove]").forEach((b) => b.addEventListener("click", async () => {
        const company = data.companies.find((c) => c.id === b.dataset.coRemove);
        if (!(await confirmDialog(`حذف الشركة «${company.name}» من السجل؟`))) return;
        try { await removeCompany(company.id, data.register); notify("تم حذف الشركة."); await load(); render(); } catch (error) { notify(error.message); }
      }));
      content.querySelectorAll("[data-co-students]").forEach((b) => b.addEventListener("click", () => {
        const company = data.companies.find((c) => c.id === b.dataset.coStudents);
        Object.assign(filters, { query: "", specialization: "", section: "", status: "", organization: company.name });
        active = "register";
        render();
      }));
      return;
    }
    if (active === "docs" && showAlerts) {
      const groups = buildCounselorAlerts(data.register, data.students);
      content.innerHTML = alertsHtml(groups, data.settings);
      bindAlerts(groups);
      return;
    }
    if (active === "changes") {
      content.innerHTML = changesHtml(data.register);
      bindEdit();
      return;
    }
    const statusOptions = active === "docs"
      ? [["", "الكل"], ["docsMissing", "مستندات ناقصة"], ["docsComplete", "مستندات مكتملة"]]
      : [["", "الكل"], ["assigned", "موزعون على شركة"], ["unassigned", "بدون شركة"], ["tentative", "شركة غير مؤكدة"], ["unlinked", "شركة غير مسجلة في السجل"], ["changed", "تغيّرت شركتهم"]];
    if (!statusOptions.some(([v]) => v === filters.status)) filters.status = "";
    const rows = filterRows(data.register, filters);
    const alertsBar = active === "docs"
      ? `<div class="card" style="margin-bottom:16px;display:flex;gap:10px;flex-wrap:wrap;align-items:center;justify-content:space-between;"><p class="hint" style="margin:0;flex:1;min-width:240px;">${data.summary.total - data.summary.docsComplete} طالب مستنداتهم ناقصة.</p><button class="btn btn-primary" type="button" id="ft-alerts">تنبيه مرشدي الشعب بالناقص</button></div>`
      : "";
    content.innerHTML = alertsBar + filtersHtml(data, filters, statusOptions) + (active === "docs" ? docsHtml(rows) : registerHtml(rows));
    content.querySelector("#ft-alerts")?.addEventListener("click", () => { showAlerts = true; render(); });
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

  function bindAlerts(groups) {
    const subject = `مستندات التدريب الميداني «تكوين» الناقصة${data.settings.batchName ? ` - ${data.settings.batchName}` : ""}`;
    const markSent = async (g) => {
      const alertsSent = { ...(data.settings.alertsSent || {}), [g.name]: todayIso() };
      try { data.settings = await saveSettings({ alertsSent }); } catch { /* التاريخ للعرض فقط */ }
    };
    const openPrint = (list) => {
      const w = window.open("", "_blank");
      if (!w) { notify("اسمح بفتح النوافذ المنبثقة للطباعة."); return; }
      w.document.open();
      w.document.write(alertsPrintDocument(list, data.settings));
      w.document.close();
    };
    content.querySelector("#ft-alerts-back").addEventListener("click", () => { showAlerts = false; render(); });
    content.querySelector("#ft-alerts-print").addEventListener("click", () => openPrint(groups));
    content.querySelectorAll("[data-alert-wa]").forEach((b) => b.addEventListener("click", async () => {
      const g = groups[b.dataset.alertWa];
      window.open(whatsappUrl(g.phone, counselorAlertText(g, data.settings)), "_blank", "noopener");
      await markSent(g); render();
    }));
    content.querySelectorAll("[data-alert-mail]").forEach((b) => b.addEventListener("click", async () => {
      const g = groups[b.dataset.alertMail];
      window.location.href = mailtoUrl(g.email, subject, counselorAlertText(g, data.settings));
      await markSent(g); render();
    }));
    content.querySelectorAll("[data-alert-copy]").forEach((b) => b.addEventListener("click", async () => {
      const g = groups[b.dataset.alertCopy];
      try { await navigator.clipboard.writeText(counselorAlertText(g, data.settings)); notify("تم نسخ نص التنبيه."); await markSent(g); render(); }
      catch { notify("تعذر النسخ من المتصفح."); }
    }));
    content.querySelectorAll("[data-alert-print]").forEach((b) => b.addEventListener("click", () => openPrint([groups[b.dataset.alertPrint]])));
  }

  function bindEdit() {
    content.querySelectorAll("[data-edit]").forEach((btn) => btn.addEventListener("click", () => {
      const row = data.register.find((r) => String(r.studentId) === btn.dataset.edit);
      const student = data.students.find((s) => String(s.id) === btn.dataset.edit);
      if (!row || !student) return;
      openEditDialog(row, student, data, async () => { await load(); render(); });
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

  container.querySelectorAll(".tab").forEach((b) => b.addEventListener("click", () => { active = b.dataset.tab; showAlerts = false; if (data) render(); }));

  container.querySelector("#ft-certs").addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    if (!data) return;
    const eligible = certificateEligible(data.register);
    if (!eligible.length) { notify("لا يوجد طلبة موزعون على شركة مؤكدة بعد."); return; }
    if (!(await confirmDialog(`إنشاء سجل «شهادات التدريب الميداني» لـ ${eligible.length} طالب موزعين على شركة مؤكدة؟ يُفتح بعدها في «الشهادات» لمراجعة النص والطباعة.`))) return;
    btn.disabled = true;
    try {
      const record = normalizeCertificateRecord(buildTrainingCertificate(eligible, data.settings), CERTIFICATE_TEMPLATES);
      // سجل سابق للدفعة: نحدّث قائمة الطلبة فقط ونُبقي النص كما عدّله المستخدم.
      const existing = data.settings.certificateId ? await getCertificate(data.settings.certificateId).catch(() => null) : null;
      if (existing) Object.assign(record, { title: existing.title || record.title, date: existing.date || record.date, settings: existing.settings || record.settings });
      const saved = await saveCertificate(existing?.id || null, record);
      data.settings = await saveSettings({ certificateId: saved.id });
      notify(`تم تجهيز ${record.recipients.length} شهادة.`);
      if (options.onGoto) options.onGoto("certificates", { certificateId: saved.id });
    } catch (error) {
      notify(error.message || "تعذر إنشاء الشهادات.");
    } finally {
      btn.disabled = false;
    }
  });

  container.querySelector("#ft-import").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const XLSX = await ensureXlsx();
      const wb = XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: "array", cellStyles: true });
      const sheets = {};
      for (const name of wb.SheetNames) sheets[name] = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: null, raw: true, blankrows: true });
      // لون خلية الشركة: الأخضر = موافقة مؤكدة، وغيره = ملاحظة مبدئية.
      // إذا ما فيه ولا خلية خضراء بالعمود (ملف بلا ألوان) ما نحكم على شي.
      const GREEN = new Set(["92D050", "00B050"]);
      const greenSheets = new Map();
      const fillOf = (ws, r, c) => String(ws[XLSX.utils.encode_cell({ r, c })]?.s?.fgColor?.rgb || "").toUpperCase().slice(-6);
      const isConfirmed = (name, ri, ci) => {
        const ws = wb.Sheets[name];
        const range = XLSX.utils.decode_range(ws["!ref"] || "A1");
        if (!greenSheets.has(name)) {
          let any = false;
          for (let r = range.s.r + 1; r <= range.e.r && !any; r++) any = GREEN.has(fillOf(ws, r, range.s.c + ci));
          greenSheets.set(name, any);
        }
        if (!greenSheets.get(name)) return undefined;
        return GREEN.has(fillOf(ws, range.s.r + ri, range.s.c + ci));
      };
      const parsed = parseDistributionSheets(wb.SheetNames, sheets, { isConfirmed });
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
