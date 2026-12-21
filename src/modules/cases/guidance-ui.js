import { notify, confirmDialog } from "../shared/ui-states.js?v=2026-09-06-polish-1";
import { applyListFirst } from "../shared/list-first.js?v=2026-12-01-review-fixes";
import {
  CASE_CATEGORIES, listCases, getCase, createCase, updateCase, closeCase, reopenCase, removeCase,
  listSessions, listAllCaseSessions, addSession, removeSession, listCandidates, getCaseStats,
} from "./guidance-service.js?v=2026-12-21-parent-sessions";
import { policyByNo, policyLabel, excuseDelay, EXCUSE_DEADLINE_DAYS } from "../discipline/discipline-policies.js?v=2026-11-30-discipline-1";
import { DP_STYLES, policyOptions, policyActionsMarkup, renderPoliciesReference } from "../discipline/discipline-ui.js?v=2026-11-30-discipline-1";
import { getStudent } from "../students/students-service.js";
import { mountStudentPicker } from "../shared/student-picker.js?v=2026-10-01-avg-decimals-1";
import { loadAcademicFlagsMap, studentQuickInfo, studentQuickCard } from "../shared/student-quick-info.js?v=2026-10-01-avg-decimals-1";
import { buildGuidanceCasesReportHtml } from "../../services/report-builders.js?v=2026-10-16-followup-points-1";
import { downloadAsWordDoc } from "../../services/word-export.js?v=2026-10-16-followup-points-1";
import { ensureXlsx } from "../../services/vendor-loader.js?v=2026-09-07-academic-fix-1";
import { logAuditEvent } from "../audit/audit-service.js?v=2026-09-04-audit-1";

function esc(str) {
  return String(str ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

const BEHAVIORAL = "سلوكية";
const selectStyle = "padding:9px 12px; border-radius:9px; border:1px solid var(--border); font-family:inherit; font-size:13px; background:var(--surface); color:inherit;";

// قائمة البند المخالَف + معاينة إجراءاته: تظهر فقط عند اختيار الفئة "سلوكية".
function policyPickerMarkup(selected = "", visible = false) {
  return `<div class="dp-policy-wrap" ${visible ? "" : "hidden"}>
    <select name="policyNo" aria-label="البند المخالَف من سياسات الانضباط" style="${selectStyle} width:100%;">${policyOptions(selected)}</select>
    <div class="dp-policy-preview" style="margin-top:8px;">${selected ? policyActionsMarkup(selected) : ""}</div>
  </div>`;
}

function wirePolicyPicker(form) {
  const wrap = form.querySelector(".dp-policy-wrap");
  const category = form.querySelector('[name="category"]');
  const select = form.querySelector('[name="policyNo"]');
  const preview = form.querySelector(".dp-policy-preview");
  category.addEventListener("change", () => { wrap.hidden = category.value !== BEHAVIORAL; });
  select.addEventListener("change", () => {
    preview.innerHTML = select.value ? policyActionsMarkup(select.value) : "";
    const title = form.querySelector('[name="title"]');
    const p = policyByNo(select.value);
    if (p && title && !title.value.trim()) title.value = `مخالفة: ${p.title}`;
  });
}

function excusePill(session) {
  if (!session.absenceDate) return "";
  const d = excuseDelay(session.absenceDate, session.date);
  if (!d) return "";
  return d.late
    ? `<span class="pill pill-critical" title="تجاوز مهلة ${EXCUSE_DEADLINE_DAYS} أيام من تاريخ الغياب">عذر متأخر · ${d.days} أيام</span>`
    : `<span class="pill pill-success">عذر ضمن المهلة · ${d.days} ${d.days === 1 ? "يوم" : "أيام"}</span>`;
}

function statusPill(status) {
  if (status === "closed") return '<span class="pill pill-neutral">مُغلقة</span>';
  if (status === "monitoring") return '<span class="pill pill-warning">قيد المتابعة</span>';
  return '<span class="pill pill-critical">مفتوحة</span>';
}

const CASE_STATUS_LABELS = { open: "مفتوحة", monitoring: "قيد المتابعة", closed: "مُغلقة" };
const CASE_SOURCE_LABELS = { "grades-flag": "ترشيح من الدرجات", manual: "يدوي" };

async function exportCasesExcel(cases) {
  if (!cases.length) throw new Error("لا توجد حالات إرشادية لتصديرها");
  const XLSX = await ensureXlsx();
  const rows = cases.map((c) => ({
    "اسم الطالب": c.studentName || c.studentId || "",
    "الرقم الأكاديمي": c.studentId || "",
    "الفئة": c.category || "",
    "البند المخالَف": c.policyNo ? policyLabel(c.policyNo) : "",
    "العنوان": c.title || "",
    "الحالة": CASE_STATUS_LABELS[c.status] || c.status || "",
    "تاريخ الفتح": c.openedDate || "",
    "تاريخ الإغلاق": c.closedDate || "",
    "المصدر": CASE_SOURCE_LABELS[c.source] || c.source || "",
    "ملاحظات": c.notes || "",
  }));
  const sheet = XLSX.utils.json_to_sheet(rows);
  sheet["!cols"] = Object.keys(rows[0]).map((key) => ({ wch: Math.min(45, Math.max(12, key.length + 3, ...rows.map((row) => String(row[key] || "").length + 2))) }));
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "الحالات الإرشادية");
  workbook.Workbook = { Views: [{ RTL: true }] };
  XLSX.writeFile(workbook, `الحالات-الإرشادية-${new Date().toISOString().slice(0, 10)}.xlsx`, { compression: true });
  await logAuditEvent("export_excel", { tableName: "guidanceCases", count: cases.length });
}

async function exportCandidatesExcel(candidates) {
  if (!candidates.length) throw new Error("لا يوجد طلاب مرشَّحون لتصديرهم");
  const XLSX = await ensureXlsx();
  const enriched = await Promise.all(candidates.map(async (c) => ({ ...c, student: await getStudent(c.studentId) })));
  const rows = enriched.map((c) => ({
    "اسم الطالب": c.student?.name || c.studentId || "",
    "الرقم الأكاديمي": c.student?.academicId || c.studentId || "",
    "المستوى": c.student?.level || "",
    "الشعبة": c.student?.section || "",
    "المعدل العام": c.avgPct ?? "",
    "أسباب الترشيح": c.reasons.join(" · "),
  }));
  const sheet = XLSX.utils.json_to_sheet(rows);
  sheet["!cols"] = Object.keys(rows[0]).map((key) => ({ wch: Math.min(45, Math.max(12, key.length + 3, ...rows.map((row) => String(row[key] || "").length + 2))) }));
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "مرشحون من الدرجات");
  workbook.Workbook = { Views: [{ RTL: true }] };
  XLSX.writeFile(workbook, `مرشحون-من-الدرجات-${new Date().toISOString().slice(0, 10)}.xlsx`, { compression: true });
  await logAuditEvent("export_excel", { tableName: "guidanceCandidates", count: candidates.length });
}

async function renderCandidates(root, onOpenNewCase) {
  const candidates = await listCandidates();
  if (!candidates.length) {
    root.innerHTML = '<div class="card"><h2>مرشحون من الدرجات</h2><div class="empty">لا يوجد طلاب مرشَّحون حاليًا — يعتمد هذا على الدرجات المستوردة</div></div>';
    return;
  }
  const enriched = await Promise.all(candidates.slice(0, 15).map(async (c) => ({ ...c, student: await getStudent(c.studentId) })));
  root.innerHTML = `
    <div class="card">
      <div class="card-head">
        <h2>مرشحون من الدرجات (${candidates.length})</h2>
        <button class="btn btn-ghost" id="candidates-export-excel-btn" type="button">تصدير Excel</button>
      </div>
      <p class="hint">طلاب معدلهم العام أو إحدى موادهم أقل من الحد الأدنى، وليس لديهم حالة إرشادية مفتوحة بعد.</p>
      <ul class="plain">
        ${enriched.map((c) => `
          <li class="row-item">
            <div class="body">
              <div class="title">${esc(c.student?.name) || c.studentId}</div>
              <div class="meta">${c.reasons.map(esc).join(" · ")}</div>
            </div>
            <button class="btn btn-ghost" data-open-case="${esc(c.studentId)}">فتح حالة</button>
          </li>
        `).join("")}
      </ul>
    </div>
  `;
  root.querySelectorAll("[data-open-case]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const c = enriched.find((c) => c.studentId === btn.dataset.openCase);
      onOpenNewCase(c.student, c.reasons.join(" · "));
    });
  });
  root.querySelector("#candidates-export-excel-btn").addEventListener("click", async (event) => {
    const button = event.currentTarget;
    const original = button.textContent;
    button.disabled = true;
    button.textContent = "جارٍ إعداد الملف…";
    try {
      await exportCandidatesExcel(candidates);
    } catch (error) {
      notify(error.message || "تعذر تصدير ملف Excel");
    } finally {
      button.disabled = false;
      button.textContent = original;
    }
  });
}

async function renderNewCaseForm(root, prefill, onCreated) {
  const flagsMap = await loadAcademicFlagsMap();
  root.innerHTML = `${DP_STYLES}
    <div class="card">
      <h2>حالة إرشادية جديدة</h2>
      <div id="new-case-picker"></div>
      <input type="hidden" id="new-case-student-id" value="${esc(prefill?.student?.id) || ""}">
      <div id="new-case-selected">${studentQuickCard(prefill?.student || null, prefill?.student ? studentQuickInfo(prefill.student, flagsMap) : null)}</div>
      <form id="new-case-form" style="margin-top:12px; display:flex; flex-direction:column; gap:10px;">
        <div style="display:flex; gap:10px; flex-wrap:wrap;">
          <select name="category" aria-label="فئة الحالة" style="padding:9px 12px; border-radius:9px; border:1px solid var(--border); font-family:inherit; font-size:13px; background:var(--surface); color:inherit;">
            ${CASE_CATEGORIES.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("")}
          </select>
          <input name="title" placeholder="عنوان مختصر للحالة" style="flex:1; min-width:200px; padding:9px 12px; border-radius:9px; border:1px solid var(--border); font-family:inherit; font-size:13px; background:var(--surface); color:inherit;">
        </div>
        ${policyPickerMarkup("", false)}
        <textarea name="notes" rows="2" placeholder="ملاحظات أولية (اختياري)" style="padding:9px 12px; border-radius:9px; border:1px solid var(--border); font-family:inherit; font-size:13px; background:var(--surface); color:inherit; resize:vertical;">${esc(prefill?.reason) || ""}</textarea>
        <div><button class="btn btn-primary" type="submit">فتح الحالة</button></div>
      </form>
    </div>
  `;

  let selected = prefill?.student || null;
  mountStudentPicker(root.querySelector("#new-case-picker"), {
    onSelect: (student) => {
      selected = student;
      root.querySelector("#new-case-student-id").value = student.id;
      root.querySelector("#new-case-selected").innerHTML = studentQuickCard(student, studentQuickInfo(student, flagsMap));
    },
  });

  wirePolicyPicker(root.querySelector("#new-case-form"));
  root.querySelector("#new-case-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!selected) { notify("اختر طالبًا من نتائج البحث أولًا"); return; }
    const form = e.target;
    try {
      await createCase({
        studentId: selected.id,
        studentName: selected.name,
        category: form.category.value,
        title: form.title.value,
        notes: form.notes.value,
        source: prefill ? "grades-flag" : "manual",
        policyNo: form.policyNo.value,
      });
      await onCreated();
    } catch (err) {
      notify(err.message);
    }
  });
}

async function renderCasesTable(root, onOpen) {
  const [cases, sessions] = await Promise.all([listCases(), listAllCaseSessions()]);
  const lastByCase = new Map();
  for (const session of sessions) {
    const prev = lastByCase.get(session.caseId);
    if (!prev || String(session.date || "") > String(prev.date || "")) lastByCase.set(session.caseId, session);
  }
  if (!cases.length) {
    root.innerHTML = '<div class="card"><div class="empty">لا توجد حالات إرشادية بعد</div></div>';
    return;
  }
  root.innerHTML = `
    <div class="card">
      <div class="tablewrap"><table>
        <thead><tr><th>الطالب</th><th>عنوان الحالة</th><th>الفئة</th><th>الحالة</th><th>تاريخ الفتح</th><th>آخر جلسة</th><th>الخطوة التالية</th></tr></thead>
        <tbody>
          ${cases.map((c) => { const last = lastByCase.get(c.id); return `
            <tr data-id="${esc(c.id)}">
              <td>${esc(c.studentName) || esc(c.studentId)}</td>
              <td>${esc(c.title) || "—"}</td>
              <td>${esc(c.category)}${c.policyNo && policyByNo(c.policyNo) ? `<div class="hint">بند ${esc(policyLabel(c.policyNo))}</div>` : ""}</td>
              <td>${statusPill(c.status)}</td>
              <td class="num">${esc(c.openedDate) || "—"}</td>
              <td class="num">${esc(last?.date) || "—"}</td>
              <td>${esc(last?.nextStep) || "—"}</td>
            </tr>
          `; }).join("")}
        </tbody>
      </table></div>
    </div>
  `;
  root.querySelectorAll("tbody tr").forEach((tr) => {
    tr.addEventListener("click", () => onOpen(tr.dataset.id));
  });
}

async function renderSessions(root, caseId, refreshDetail) {
  const sessions = await listSessions(caseId);
  root.innerHTML = `
    <div class="card">
      <h2>جلسات المتابعة</h2>
      <form id="session-form" style="display:flex; gap:10px; flex-wrap:wrap; align-items:flex-end; margin-bottom:16px;">
        <div>
          <label class="hint" for="case-session-date" style="display:block;margin-bottom:4px;">التاريخ</label>
          <input id="case-session-date" name="date" type="date" style="padding:9px 12px; border-radius:9px; border:1px solid var(--border); font-family:inherit; font-size:13px; background:var(--surface); color:inherit;">
        </div>
        <div style="flex:1; min-width:220px;">
          <label class="hint" for="case-session-note" style="display:block;margin-bottom:4px;">ملاحظة الجلسة</label>
          <input id="case-session-note" name="note" required style="width:100%; padding:9px 12px; border-radius:9px; border:1px solid var(--border); font-family:inherit; font-size:13px; background:var(--surface); color:inherit;">
        </div>
        <div style="flex:1; min-width:180px;">
          <label class="hint" for="case-session-next" style="display:block;margin-bottom:4px;">الخطوة التالية</label>
          <input id="case-session-next" name="nextStep" style="width:100%; padding:9px 12px; border-radius:9px; border:1px solid var(--border); font-family:inherit; font-size:13px; background:var(--surface); color:inherit;">
        </div>
        <button class="btn btn-primary" type="submit">إضافة جلسة</button>
        <div style="flex-basis:100%; display:flex; gap:10px; align-items:center; flex-wrap:wrap;">
          <label class="hint" style="display:flex; gap:6px; align-items:center;"><input type="checkbox" id="case-session-excuse"> استلام عذر غياب</label>
          <label class="hint" style="display:flex; gap:6px; align-items:center;"><input type="checkbox" name="withParent"> بحضور ولي الأمر</label>
          <span id="case-session-excuse-fields" style="display:none; gap:8px; align-items:center; flex-wrap:wrap;">
            <label class="hint" for="case-session-absence">تاريخ الغياب</label>
            <input id="case-session-absence" name="absenceDate" type="date" style="padding:7px 10px; border-radius:9px; border:1px solid var(--border); font-family:inherit; font-size:13px; background:var(--surface); color:inherit;">
            <span class="hint">تاريخ الجلسة = تاريخ تسليم العذر (المهلة ${EXCUSE_DEADLINE_DAYS} أيام)</span>
            <span id="case-session-excuse-check"></span>
          </span>
        </div>
      </form>
      ${sessions.length ? `
        <ul class="plain">
          ${sessions.map((s) => `
            <li class="row-item" data-session-id="${esc(s.id)}">
              <div class="body">
                <div class="title">${esc(s.note)}</div>
                <div class="meta">${s.withParent ? "بحضور ولي الأمر · " : ""}${s.absenceDate ? `عذر غياب يوم ${esc(s.absenceDate)} · سُلِّم ${esc(s.date)}${s.nextStep ? " · " : ""}` : ""}${s.nextStep ? `الخطوة التالية: ${esc(s.nextStep)}` : ""}</div>
              </div>
              ${excusePill(s)}
              <span class="pill pill-neutral">${esc(s.date) || "—"}</span>
              <button class="link-btn" data-remove-session="${esc(s.id)}" style="color:var(--critical);">حذف</button>
            </li>
          `).join("")}
        </ul>
      ` : '<div class="empty">لا توجد جلسات مسجَّلة بعد</div>'}
    </div>
  `;

  const sessionForm = root.querySelector("#session-form");
  const excuseBox = sessionForm.querySelector("#case-session-excuse");
  const excuseFields = sessionForm.querySelector("#case-session-excuse-fields");
  const excuseCheck = sessionForm.querySelector("#case-session-excuse-check");
  const today = () => new Date().toISOString().slice(0, 10);
  const updateExcuseCheck = () => {
    const d = excuseBox.checked ? excuseDelay(sessionForm.absenceDate.value, sessionForm.date.value || today()) : null;
    excuseCheck.innerHTML = !d ? "" : d.invalid ? '<span class="pill pill-critical">تاريخ الغياب بعد تاريخ التسليم</span>' : excusePill({ absenceDate: sessionForm.absenceDate.value, date: sessionForm.date.value || today() });
  };
  excuseBox.addEventListener("change", () => {
    excuseFields.style.display = excuseBox.checked ? "inline-flex" : "none";
    if (excuseBox.checked && !sessionForm.note.value.trim()) sessionForm.note.value = "استلام عذر غياب";
    updateExcuseCheck();
  });
  sessionForm.absenceDate.addEventListener("input", updateExcuseCheck);
  sessionForm.date.addEventListener("input", updateExcuseCheck);
  sessionForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.target;
    if (excuseBox.checked && !form.absenceDate.value) { notify("اكتب تاريخ الغياب"); return; }
    try {
      const d = excuseBox.checked ? excuseDelay(form.absenceDate.value, form.date.value || today()) : null;
      await addSession(caseId, { date: form.date.value, note: form.note.value, nextStep: form.nextStep.value, absenceDate: excuseBox.checked ? form.absenceDate.value : "", withParent: form.withParent.checked });
      if (d?.late) notify(`تنبيه: العذر سُلِّم بعد ${d.days} أيام من تاريخ الغياب — تجاوز مهلة ${EXCUSE_DEADLINE_DAYS} أيام`);
      await refreshDetail();
    } catch (err) {
      notify(err.message);
    }
  });
  root.querySelectorAll("[data-remove-session]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!await confirmDialog("حذف هذه الجلسة؟")) return;
      await removeSession(btn.dataset.removeSession);
      await refreshDetail();
    });
  });
}

// طباعة حالة واحدة (بياناتها + جلسات متابعتها) — نفس تقنية الطباعة المباشرة
// المعتمدة بالاستمارات وكشف حضور الفعالية (forms-ui.js): نافذة منبثقة،
// استنساخ أوراق أنماط الصفحة الحالية (بما فيها .forms-print)، انتظار خط
// Cairo، ثم طباعة — فيخرج بنفس تنسيق وألوان بقية مستندات القسم.
function caseDetailPrintMarkup(item, sessions) {
  return `<table class="forms-print" id="case-printable">
    <thead><tr><td>
      <div class="print-dept-line">قسم الإرشاد الأكاديمي والتوجيه المهني</div>
      <div class="topbar"><div><h1>${esc(item.title) || esc(item.category) || "حالة إرشادية"}</h1></div></div>
      <div class="card"><h2>بيانات الحالة</h2>
        <div class="tablewrap"><table>
          <tr><th>الطالب</th><td>${esc(item.studentName) || esc(item.studentId)}</td><th>الفئة</th><td>${esc(item.category) || "—"}</td></tr>
          <tr><th>الحالة</th><td>${esc(CASE_STATUS_LABELS[item.status] || item.status)}</td><th>تاريخ الفتح</th><td>${esc(item.openedDate) || "—"}</td></tr>
          ${item.closedDate ? `<tr><th>تاريخ الإغلاق</th><td colspan="3">${esc(item.closedDate)}</td></tr>` : ""}
          ${item.policyNo && policyByNo(item.policyNo) ? `<tr><th>البند المخالَف</th><td colspan="3">${esc(policyLabel(item.policyNo))}</td></tr>` : ""}
        </table></div>
      </div>
    </td></tr></thead>
    <tbody><tr><td>
      ${item.notes ? `<div class="card"><h2>ملاحظات</h2><p>${esc(item.notes)}</p></div>` : ""}
      <div class="card"><h2>جلسات المتابعة</h2>
        <div class="tablewrap"><table>
          <thead><tr><th>التاريخ</th><th>ملاحظة الجلسة</th><th>الخطوة التالية</th></tr></thead>
          <tbody>${sessions.length ? sessions.map((s) => `<tr><td>${esc(s.date) || "—"}</td><td>${esc(s.note)}${s.absenceDate ? ` (عذر غياب يوم ${esc(s.absenceDate)}${excuseDelay(s.absenceDate, s.date)?.late ? " — متأخر عن المهلة" : ""})` : ""}</td><td>${esc(s.nextStep) || "—"}</td></tr>`).join("") : '<tr><td colspan="3" class="empty-cell">لا توجد جلسات مسجَّلة</td></tr>'}</tbody>
        </table></div>
      </div>
    </td></tr></tbody>
  </table>`;
}

async function printCaseDirect(item, sessions) {
  const popup = window.open("", "_blank");
  if (!popup) { notify("اسمح بفتح نافذة الطباعة في المتصفح."); return; }
  popup.document.body.textContent = "جارٍ تجهيز الحالة للطباعة…";
  try {
    popup.document.open();
    popup.document.write(`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${esc(item.title) || "حالة إرشادية"}</title></head><body><main id="case-print-root"></main></body></html>`);
    popup.document.close();
    popup.document.documentElement.dataset.theme = document.documentElement.dataset.theme || "light";
    const root = popup.document.getElementById("case-print-root");
    root.innerHTML = caseDetailPrintMarkup(item, sessions);
    const styles = [...document.querySelectorAll('link[rel="stylesheet"]')].map((source) => new Promise((resolve, reject) => {
      const link = popup.document.createElement("link");
      link.rel = "stylesheet";
      link.href = source.href;
      link.onload = resolve;
      link.onerror = () => reject(new Error("تعذّر تحميل تنسيق الطباعة؛ حاول مرة ثانية."));
      popup.document.head.appendChild(link);
    }));
    for (const source of document.querySelectorAll("style")) popup.document.head.appendChild(source.cloneNode(true));
    await Promise.all(styles);
    if (popup.closed) return;
    await Promise.all([400, 600, 700, 800].map((weight) => popup.document.fonts.load(`${weight} 12px "Cairo"`, "بيانات الطالب")));
    await popup.document.fonts.ready;
    if (popup.closed) return;
    popup.requestAnimationFrame(() => { if (!popup.closed) { popup.focus(); popup.print(); } });
  } catch (error) { if (!popup.closed) popup.close(); notify(error.message || "تعذّرت طباعة الحالة."); }
}

async function renderCaseDetail(container, id, onBack, onGoto, editMode = false) {
  const refresh = () => renderCaseDetail(container, id, onBack, onGoto);
  const item = await getCase(id);
  if (!item) {
    container.innerHTML = '<div class="card"><div class="empty">تعذّر إيجاد هذه الحالة</div></div>';
    return;
  }
  const [student, flagsMap] = await Promise.all([getStudent(item.studentId), loadAcademicFlagsMap()]);

  container.innerHTML = `
    <button class="backlink" id="case-back">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M15 18l-6-6 6-6"/></svg>
      رجوع للمتابعات والحالات
    </button>
    <div class="topbar">
      <div>
        <h1>${esc(item.studentName) || esc(item.studentId)}</h1>
        <div class="sub">${esc(item.title) || esc(item.category)} · فُتحت ${esc(item.openedDate) || "—"}${item.closedDate ? ` · أُغلقت ${esc(item.closedDate)}` : ""}</div>
      </div>
      <div style="display:flex; gap:8px; align-items:center;">
        ${statusPill(item.status)}
        ${item.status === "closed"
          ? '<button class="btn btn-ghost" id="case-reopen">إعادة فتح</button>'
          : '<button class="btn btn-ghost" id="case-close">إغلاق الحالة</button>'}
        <button class="btn btn-ghost" id="case-edit">تعديل</button>
        <button class="btn btn-ghost" id="case-print">طباعة</button>
        <button class="btn btn-ghost" id="case-delete" style="color:var(--critical);">حذف</button>
      </div>
    </div>
    ${DP_STYLES}
    ${student ? studentQuickCard(student, studentQuickInfo(student, flagsMap)) : ""}
    ${!editMode && item.category === BEHAVIORAL && item.policyNo && policyByNo(item.policyNo) ? `<div class="card" style="margin-bottom:16px;">${policyActionsMarkup(item.policyNo)}<div style="margin-top:8px;"><button class="link-btn" id="case-open-policy">عرض نص البند كاملًا</button></div></div>` : ""}
    ${student && onGoto ? '<div style="margin:-8px 0 16px;"><button class="link-btn" id="case-open-profile">فتح ملف الطالب</button></div>' : ""}
    ${editMode ? `
      <div class="card" style="margin-bottom:16px;">
        <h2>تعديل بيانات الحالة</h2>
        <form id="case-edit-form" style="display:flex; flex-direction:column; gap:10px;">
          <div style="display:flex; gap:10px; flex-wrap:wrap;">
            <select name="category" aria-label="فئة الحالة" style="padding:9px 12px; border-radius:9px; border:1px solid var(--border); font-family:inherit; font-size:13px; background:var(--surface); color:inherit;">
              ${CASE_CATEGORIES.map((c) => `<option value="${esc(c)}" ${c === item.category ? "selected" : ""}>${esc(c)}</option>`).join("")}
            </select>
            <input name="title" value="${esc(item.title || "")}" placeholder="عنوان مختصر للحالة" style="flex:1; min-width:200px; padding:9px 12px; border-radius:9px; border:1px solid var(--border); font-family:inherit; font-size:13px; background:var(--surface); color:inherit;">
          </div>
          ${policyPickerMarkup(item.policyNo || "", item.category === BEHAVIORAL)}
          <textarea name="notes" rows="3" placeholder="ملاحظات" style="padding:9px 12px; border-radius:9px; border:1px solid var(--border); font-family:inherit; font-size:13px; background:var(--surface); color:inherit; resize:vertical;">${esc(item.notes || "")}</textarea>
          <div style="display:flex; gap:8px;"><button class="btn btn-primary" type="submit">حفظ</button><button class="btn btn-ghost" type="button" id="case-edit-cancel">إلغاء</button></div>
        </form>
      </div>
    ` : (item.notes ? `<div class="card" style="margin-bottom:16px;"><h2>ملاحظات</h2><p class="hint" style="margin:0;">${esc(item.notes)}</p></div>` : "")}
    <div id="case-sessions"></div>
  `;

  container.querySelector("#case-back").addEventListener("click", onBack);
  const profileBtn = container.querySelector("#case-open-profile");
  if (profileBtn) profileBtn.addEventListener("click", () => onGoto("students", { studentId: student.id }));
  const closeBtn = container.querySelector("#case-close");
  if (closeBtn) closeBtn.addEventListener("click", async () => { await closeCase(id); await refresh(); });
  const reopenBtn = container.querySelector("#case-reopen");
  if (reopenBtn) reopenBtn.addEventListener("click", async () => { await reopenCase(id); await refresh(); });
  container.querySelector("#case-edit").addEventListener("click", () => renderCaseDetail(container, id, onBack, onGoto, true));
  container.querySelector("#case-open-policy")?.addEventListener("click", () => {
    renderPoliciesReference(container, { onBack: refresh, highlightNo: item.policyNo });
    const back = container.querySelector("#dp-back");
    if (back) back.lastChild.textContent = "رجوع للحالة";
  });
  const editForm = container.querySelector("#case-edit-form");
  if (editForm) {
    wirePolicyPicker(editForm);
    container.querySelector("#case-edit-cancel").addEventListener("click", () => refresh());
    editForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const form = e.target;
      try {
        const policyNo = form.category.value === BEHAVIORAL && form.policyNo.value ? Number(form.policyNo.value) : null;
        await updateCase(id, { category: form.category.value, title: form.title.value.trim(), notes: form.notes.value, policyNo });
        await refresh();
      } catch (err) { notify(err.message); }
    });
  }
  container.querySelector("#case-print").addEventListener("click", async () => {
    const sessions = await listSessions(id);
    await printCaseDirect(item, sessions);
  });
  container.querySelector("#case-delete").addEventListener("click", async () => {
    if (!await confirmDialog("حذف هذه الحالة وكل جلساتها نهائيًا؟")) return;
    await removeCase(id);
    onBack();
  });

  await renderSessions(container.querySelector("#case-sessions"), id, refresh);
}

// options.caseId يفتح حالة محدَّدة مباشرة (قادم من رابط "فتح" بلوحة اليوم أو
// ملف الطالب). options.studentId يبحث عن حالة مفتوحة لهذا الطالب ويفتحها،
// أو يعبّئ نموذج "حالة جديدة" مسبقًا به إن لم توجد — بدل هبوط المرشد على
// قائمة الحالات العامة ليعيد البحث عن نفس الطالب من جديد في الحالتين.
export async function mountCasesView(container, options = {}) {
  const onGoto = options.onGoto;
  const openDetail = (id) => renderCaseDetail(container, id, () => mountCasesView(container, { onGoto }), onGoto);

  if (options.caseId) { await openDetail(options.caseId); return; }

  let prefillStudent = null;
  if (options.studentId) {
    const cases = await listCases();
    const existing = cases.find((c) => String(c.studentId) === String(options.studentId) && c.status !== "closed");
    if (existing) { await openDetail(existing.id); return; }
    prefillStudent = await getStudent(options.studentId);
  }

  container.innerHTML = `
    <div class="topbar">
      <div><h1>الجلسات والمقابلات الإرشادية</h1></div>
      <div class="forms-actions"><button class="btn btn-ghost" id="cases-policies-btn">سياسات الانضباط</button><button class="btn btn-ghost" id="cases-export-excel-btn">تصدير Excel</button><button class="btn btn-ghost" id="cases-export-btn">تصدير Word</button></div>
    </div>
    <div id="cases-stats" class="grid g3" style="margin-bottom:16px;"></div>
    <div id="cases-new-form" style="margin-bottom:16px;"></div>
    <div id="cases-table" style="margin-bottom:16px;"></div>
    <div id="cases-candidates"></div>
  `;

  let reveal = () => {};
  const showNewForm = (student, reason) => {
    renderNewCaseForm(container.querySelector("#cases-new-form"), student ? { student, reason } : null, async () => {
      await mountCasesView(container, { onGoto });
    });
    if (student) reveal();
  };

  showNewForm(prefillStudent, null);
  const stats = await getCaseStats();
  container.querySelector("#cases-stats").innerHTML = `
    <div class="card stat"><div class="label">مجموع الجلسات والمقابلات</div><div class="value">${stats.sessionsCount}</div></div>
    <div class="card stat"><div class="label">الحالات الإرشادية</div><div class="value">${stats.casesCount}</div></div>
    <div class="card stat"><div class="label">الحالات المفتوحة</div><div class="value">${stats.openCount}</div></div>`;
  await renderCasesTable(container.querySelector("#cases-table"), openDetail);
  await renderCandidates(container.querySelector("#cases-candidates"), showNewForm);
  reveal = applyListFirst(container, { prefix: "cases", newLabel: "+ حالة جديدة", listLabel: "الحالات", candidatesLabel: "مقترحون من الدرجات", openNew: !!prefillStudent });

  container.querySelector("#cases-policies-btn").addEventListener("click", () => {
    renderPoliciesReference(container, {
      onBack: () => mountCasesView(container, { onGoto }),
      onPledges: onGoto ? () => onGoto("discipline", { tab: "pledges" }) : null,
    });
  });

  container.querySelector("#cases-export-btn").addEventListener("click", async () => {
    const cases = await listCases();
    const withSessions = await Promise.all(cases.map(async (c) => ({ ...c, sessions: await listSessions(c.id) })));
    const html = buildGuidanceCasesReportHtml(withSessions, new Date().toLocaleString("ar-BH"));
    downloadAsWordDoc("تقرير الحالات الإرشادية", html, `تقرير-الحالات-الارشادية-${new Date().toISOString().slice(0, 10)}`);
  });

  container.querySelector("#cases-export-excel-btn").addEventListener("click", async (event) => {
    const button = event.currentTarget;
    const original = button.textContent;
    button.disabled = true;
    button.textContent = "جارٍ إعداد الملف…";
    try {
      await exportCasesExcel(await listCases());
    } catch (error) {
      notify(error.message || "تعذر تصدير ملف Excel");
    } finally {
      button.disabled = false;
      button.textContent = original;
    }
  });
}
