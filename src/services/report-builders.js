// Pure HTML-string builders for the exportable reports — no DOM, no
// IndexedDB, so they're directly unit-testable. The UI layer assembles the
// data (fetching sessions/actions per case/plan) and hands it in already
// shaped; these functions only decide what the document looks like.

import { formatPct } from "../modules/shared/format-pct.js?v=2026-10-01-avg-decimals-1";

function esc(str) {
  return String(str ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

function formatAuditDate(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString("ar-BH", { dateStyle: "short", timeStyle: "short" });
}

function departmentFormEntryFooter(item) {
  const createdBy = item.createdByName || item.createdBy?.name || item.createdBy || "قسم الإرشاد الأكاديمي والتوجيه المهني";
  const createdAt = formatAuditDate(item.createdAt);
  const updatedBy = item.updatedByName || item.updatedBy?.name || item.updatedBy || "";
  const updatedAt = formatAuditDate(item.updatedAt);
  return `<div class="document-entry-footer"><span>تم الإدخال بواسطة: <strong>${esc(createdBy)}</strong>${createdAt ? ` — ${esc(createdAt)}` : ""}</span>${updatedBy ? `<span>آخر تعديل بواسطة: <strong>${esc(updatedBy)}</strong>${updatedAt ? ` — ${esc(updatedAt)}` : ""}</span>` : ""}</div>`;
}

const AGENDA_STATUS_LABELS = { not_started: "لم يبدأ", ongoing: "قيد الإنجاز", done: "تم" };
const FOLLOWUP_STATUS_LABELS = { not_started: "لم يبدأ", ongoing: "قيد الإنجاز", done: "تم", not_done: "لم ينجز", unknown: "غير محدد" };
const PLAN_ACTION_STATUS_LABELS = { not_started: "لم يبدأ", ongoing: "قيد التنفيذ", done: "تم" };
const CASE_STATUS_LABELS = { open: "مفتوحة", closed: "مُغلقة" };
const SUPPORT_PLAN_STATUS_LABELS = { active: "نشطة", completed: "مكتملة", cancelled: "مُلغاة" };
const DEPARTMENT_FORM_STATUS_LABELS = { pending: "بانتظار الإجراء", in_progress: "قيد الإجراء", completed: "مكتملة", rejected: "مرفوضة" };

const DEPARTMENT_FORM_FIELD_ORDER = {
  referral: ["reason", "requestedAction", "notes"],
  section_change: ["requestKind", "guardianName", "guardianPersonalNo", "guardianPhone", "currentPlacement", "requestedPlacement", "reason", "guidanceOpinion", "socialOpinion", "registrationOpinion", "finalDecision"],
  consent: ["guardianName", "address", "subject", "consentText", "guardianResponse", "guardianPersonalNo", "guardianPhone", "responseDate", "signature"],
};

function departmentFormWorkflow(item) {
  if (item.kind === "section_change") return `<div class="document-approval"><strong>القرار والتوثيق</strong><p>☐ موافق &nbsp;&nbsp; ☐ غير موافق &nbsp;&nbsp; ☐ مؤجل لاستكمال البيانات</p><table><tr><td>مدير المدرسة/من ينوب عنه: ................................</td><td>التاريخ: ........ / ........ / ................</td><td>التوقيع: ................................</td></tr></table></div>`;
  if (item.kind === "consent") {
    // هذه هي بطاقة الموافقة الكتابية نفسها: تُطبَع دائمًا، بانتظار الرد أو
    // بعده — فالغرض من تصدير الاستمارة أصلًا هو تسليمها لولي الأمر ليعبّئها
    // ويوقّعها بخط يده؛ الحقول الفارغة تظهر كخطوط منقّطة جاهزة للتعبئة.
    const response = item.fields?.guardianResponse;
    return `<div class="document-approval"><strong>إقرار ولي الأمر</strong><p>${response === "approved" ? "☑" : "☐"} موافق &nbsp;&nbsp; ${response === "declined" ? "☑" : "☐"} غير موافق</p><table><tr><th>الاسم</th><td>${esc(item.fields?.guardianName || "................................")}</td><th>الرقم الشخصي</th><td>${esc(item.fields?.guardianPersonalNo || "................................")}</td></tr><tr><th>التاريخ</th><td>${esc(item.fields?.responseDate || "........ / ........ / ................")}</td><th>التوقيع</th><td>${esc(item.fields?.signature || "................................")}</td></tr></table></div>`;
  }
  return `<div class="document-approval"><strong>استلام ومتابعة الجهة المحال إليها</strong><p>☐ تم الاستلام &nbsp;&nbsp; ☐ تمت المراجعة &nbsp;&nbsp; ☐ تم اتخاذ الإجراء &nbsp;&nbsp; ☐ أُعيدت التغذية الراجعة</p><table><tr><td>اسم المستلم: ................................</td><td>التاريخ: ........ / ........ / ................</td><td>التوقيع: ................................</td></tr></table></div>`;
}

export function buildDepartmentFormReportHtml(item, exportedAt) {
  const labels = {
    reason: "السبب", requestedAction: "الإجراء المطلوب", notes: "ملاحظات", requestKind: "نوع الطلب",
    guardianName: "اسم ولي الأمر", guardianPersonalNo: "الرقم الشخصي لولي الأمر", guardianPhone: "رقم التواصل",
    currentPlacement: "الوضع الحالي", requestedPlacement: "الوضع المطلوب",
    guidanceOpinion: "رأي الإرشاد الأكاديمي والتوجيه المهني", socialOpinion: "رأي الإرشاد الاجتماعي",
    registrationOpinion: "رأي التسجيل", finalDecision: "قرار إدارة المدرسة", address: "العنوان",
    subject: "الموضوع", consentText: "نص الموافقة", guardianResponse: "رد ولي الأمر",
    responseDate: "تاريخ الرد", signature: "التوقيع/الإقرار",
  };
  const values = { section: "تغيير شعبة", specialization: "تحويل تخصص", pending: "بانتظار الرد", approved: "موافق", declined: "غير موافق" };
  const statuses = { pending: "بانتظار الإجراء", in_progress: "قيد الإجراء", completed: "مكتملة", rejected: "مرفوضة" };
  const student = item.student || {};
  const fields = item.fields || {};
  const fieldLabel = (key) => {
    if (item.kind === "section_change" && key === "reason") return "سبب الطلب";
    if (item.kind === "referral" && key === "reason") return "سبب التحويل وملخص الحالة";
    if (item.kind === "section_change" && key === "socialOpinion") return "رأي قسم الإرشاد الاجتماعي (للحالات الخاصة والمرضية)";
    if (item.kind === "section_change" && key === "registrationOpinion") return "رأي قسم التسجيل";
    if (item.kind === "section_change" && key === "finalDecision") return "قرار إدارة المدرسة النهائي";
    return labels[key] || key;
  };
  const isConsent = item.kind === "consent";
  // الطلب بانتظار رد ولي الأمر بعد — لا تُطبَع سوى موضوع الطلب ونصّه (ما
  // يُطلَب من ولي الأمر فعليًا)، لا أي حقل من حقول رده (اسمه، عنوانه،
  // رقمه الشخصي، تواصله، تاريخ رده) لأنها ببساطة لا قيمة حقيقية لها بعد.
  const consentPending = isConsent && item.status === "pending";
  const requiredKeys = consentPending ? ["subject", "consentText"] : DEPARTMENT_FORM_FIELD_ORDER[item.kind] || [];
  // بانتظار الرد: لا نعرض حتى أي حقل إضافي غير معروف مخزَّن بالاستمارة —
  // القيد هنا ليس "الحقول المطلوبة فقط" بل "لا شيء غير الموضوع والنص".
  const extraKeys = consentPending ? [] : Object.keys(fields).filter((key) => key !== "createdDate" && !requiredKeys.includes(key));
  const rows = [...requiredKeys, ...extraKeys].map((key) => {
    const value = values[fields[key]] || fields[key] || "";
    return `<tr><th>${esc(fieldLabel(key))}</th><td class="${value ? "" : "blank-value"}">${value ? esc(value) : "&nbsp;"}</td></tr>`;
  }).join("");
  return `
    <h1>${esc(item.title || "استمارة القسم")}</h1>
    <p class="meta">${isConsent ? "" : `تاريخ الطلب: ${esc(item.createdDate || "—")} — `}تاريخ التصدير: ${esc(exportedAt)}</p>
    <h2>بيانات الطالب</h2>
    <table>
      <tr><th>اسم الطالب</th><td>${esc(student.name)}</td><th>الرقم الأكاديمي</th><td>${esc(student.academicId || "—")}</td></tr>
      <tr><th>الرقم الشخصي</th><td>${esc(student.civilId || "—")}</td><th>المستوى والشعبة</th><td>${esc(student.level || "—")} / ${esc(student.section || "—")}</td></tr>
      <tr><th>المسار/التخصص</th><td colspan="3">${esc(student.track || student.specialization || "—")}</td></tr>
      ${isConsent ? "" : `<tr><th>رغبة التخصص</th><td>${esc(student.specializationPreference ?? "") || "—"}</td><th>الحد الأدنى للتخصص</th><td>${esc(student.minSpecializationThreshold ?? "") || "—"}</td></tr>`}
      <tr><th>المعدل التراكمي النهائي</th><td colspan="3">${student.finalCumulativeAverage == null ? "—" : `${formatPct(student.finalCumulativeAverage)}٪`}</td></tr>
    </table>
    <h2>بيانات الاستمارة</h2><table>${rows || '<tr><td>لا توجد بيانات إضافية</td></tr>'}</table>
    ${item.feedback || item.feedbackDate ? `<h2>الإجراء والتغذية الراجعة</h2><table><tr><th>الحالة</th><td>${esc(statuses[item.status] || item.status || "—")}</td><th>تاريخ الرد</th><td>${esc(item.feedbackDate || "—")}</td></tr><tr><th>التغذية الراجعة</th><td colspan="3">${esc(item.feedback || "—")}</td></tr></table>` : ""}
    ${departmentFormWorkflow(item)}
    ${departmentFormEntryFooter(item)}`;
}

// ملخص بند تقرير المتابعة نقاطًا: سطر لكل ثبوتية/إجراء مرتبط بدل نص واحد
// متصل. الثبوتية الواحدة قد تحمل عدة ملفات مفصولة بـ" · " أو عدة أسطر
// مؤرّخة (سطر لكل متابعة) فتُفصل هي أيضًا، والمكرر (نفس الملف مرفقًا بأكثر
// من إجراء) يظهر مرة واحدة.
// التقارير لا تذكر اسم التطبيق: «في تطبيق مسار» / «بمسار» تُحذف من نص
// الطباعة فقط (البيانات المخزنة كما هي)، و«تطبيق مسار» وحدها تصير «سجل القسم».
// كلمة «المسار/المسارات» العادية (المسار الصناعي...) لا تُمس.
const NOT_LETTER = "(?!\\p{L})";
export function stripAppName(text) {
  return String(text)
    .replace(new RegExp(`\\s*(?:في|ب)\\s*تطبيق\\s+مسار${NOT_LETTER}`, "gu"), "")
    .replace(new RegExp(`\\s*بمسار${NOT_LETTER}`, "gu"), "")
    .replace(new RegExp(`تطبيق\\s+مسار${NOT_LETTER}`, "gu"), "سجل القسم")
    .replace(/\s+([،,.:])/g, "$1")
    .trim();
}

export function followUpSummaryPoints(item) {
  const raw = (item.linkedActions || []).length
    ? item.linkedActions.map((e) => e.progress?.proofNote || e.action || "")
    : [item.summary || ""];
  return [...new Set(raw.flatMap((text) => String(text).split(/\s*\n\s*|\s+·\s+/)).map((p) => stripAppName(p)).filter(Boolean))];
}

// نقطة تبدأ بتاريخ ISO ("2026-11-29: ...") يُبرَز تاريخها بصيغة يوم-شهر-سنة.
function summaryPointHtml(point) {
  const m = point.match(/^(\d{4})-(\d{2})-(\d{2})\s*[:：]\s*/);
  if (!m) return esc(point);
  return `<span class="fu-date">${m[3]}-${m[2]}-${m[1]}</span> ${esc(point.slice(m[0].length))}`;
}

const pointsListHtml = (points) => `<ul class="followup-points">${points.map((p) => `<li>${summaryPointHtml(p)}</li>`).join("")}</ul>`;

const summaryPointsHtml = (item) => {
  const points = followUpSummaryPoints(item);
  return points.length ? pointsListHtml(points) : "—";
};

export function buildFollowUpReportHtml(bySection, stats, exportedAt) {
  const sections = [...bySection.entries()];
  return `
    <h1>تقرير المتابعة والإحصائيات</h1>
    <p class="meta">تاريخ التصدير: ${esc(exportedAt)}</p>
    <h2>الإحصائيات العامة</h2>
    <table>
      <tr><th>نسبة الإنجاز الكلية</th><td>${stats.completionPct}٪</td><th>بنود منجزة</th><td>${stats.doneItems} من ${stats.totalItems}</td></tr>
      <tr><th>إجراءات مُنفَّذة</th><td>${stats.actionsExecuted}</td><th>إجمالي المستفيدين</th><td>${stats.totalParticipants}</td></tr>
    </table>
    <h2>الإنجاز حسب القسم</h2>
    <table>
      <tr><th>القسم</th><th>بنود منجزة</th><th>نسبة الإنجاز</th><th>عدد المستفيدين</th></tr>
      ${stats.sections.map((s) => `
        <tr><td>${esc(s.section)}</td><td>${s.done} / ${s.total}</td><td>${s.completionPct}٪</td><td>${s.participants}</td></tr>
      `).join("")}
    </table>
    ${sections.map(([section, items]) => `
      <h2>${esc(section)}</h2>
      <table>
        <tr><th width="4%">#</th><th width="26%">البند</th><th width="11%">الحالة</th><th width="11%">المستفيدون</th><th width="48%">الملخص</th></tr>
        ${items.map((item) => `
          <tr>
            <td>${esc(item.no)}</td>
            <td>${esc(item.title)}</td>
            <td>${esc(FOLLOWUP_STATUS_LABELS[item.status] || item.status)}</td>
            <td>${item.totalParticipants || 0}</td>
            <td>${summaryPointsHtml(item)}</td>
          </tr>
        `).join("")}
      </table>
    `).join("")}
  `;
}

// بند تقرير المتابعة المطبوع بطاقةً: سطر علوي (الرقم، البند، الحالة،
// المستفيدون) ثم الملخص تحته بعرض الصفحة كاملًا — بدل عمود ملخص ضيق يترك
// فراغًا كبيرًا تحت بقية الأعمدة. بند بلا ملخص يبقى سطرًا واحدًا مضغوطًا.
function followUpPrintItemHtml(item) {
  const points = followUpSummaryPoints(item);
  const participants = Number(item.totalParticipants) || 0;
  const status = FOLLOWUP_STATUS_LABELS[item.status] ? item.status : "unknown";
  return `<div class="fu-item${points.length ? "" : " fu-compact"}">
    <div class="fu-head">
      <span class="fu-no">${esc(item.no)}</span>
      <span class="fu-title">${esc(item.title)}</span>
      <span class="fu-meta"><span class="fu-status fu-status-${status}">${esc(FOLLOWUP_STATUS_LABELS[item.status] || item.status || "—")}</span>${participants ? `<span class="fu-count">المستفيدون: <strong>${participants}</strong></span>` : ""}</span>
    </div>
    ${points.length ? pointsListHtml(points) : ""}
  </div>`;
}

// نفس التقرير للطباعة المباشرة / حفظ PDF بقالب مسار الموحّد.
export function buildFollowUpPrintHtml(bySection, stats, exportedAt) {
  const sections = [...bySection.entries()];
  return `<table class="forms-print followup-print">
    <thead><tr><td>
      <div class="print-dept-line">قسم الإرشاد الأكاديمي والتوجيه المهني</div>
      <div class="topbar"><div><h1>تقرير المتابعة والإحصائيات</h1><div class="sub">تاريخ الإعداد: ${esc(exportedAt)}</div></div></div>
    </td></tr></thead>
    <tbody><tr><td>
      <div class="card"><h2>الإحصائيات العامة</h2>
        <div class="tablewrap"><table>
          <tr><th>نسبة الإنجاز الكلية</th><td><strong>${stats.completionPct}٪</strong></td><th>بنود منجزة</th><td>${stats.doneItems} من ${stats.totalItems}</td></tr>
          <tr><th>إجراءات مُنفَّذة</th><td>${stats.actionsExecuted}</td><th>إجمالي المستفيدين</th><td>${stats.totalParticipants}</td></tr>
        </table></div>
      </div>
      <div class="card"><h2>الإنجاز حسب القسم</h2>
        <div class="tablewrap"><table>
          <thead><tr><th>القسم</th><th>بنود منجزة</th><th>نسبة الإنجاز</th><th>عدد المستفيدين</th></tr></thead>
          <tbody>${stats.sections.map((s) => `<tr><td>${esc(s.section)}</td><td>${s.done} / ${s.total}</td><td>${s.completionPct}٪</td><td>${s.participants}</td></tr>`).join("")}</tbody>
        </table></div>
      </div>
      ${sections.map(([section, items]) => `
      <div class="card print-flow"><h2>${esc(section)}</h2>
        <div class="fu-list">${items.map((item) => followUpPrintItemHtml(item)).join("")}</div>
      </div>`).join("")}
    </td></tr></tbody>
  </table>`;
}

const AGENDA_PILLAR_ORDER = ["الانجاز الاكاديمي", "التطور الشخصي", "القيادة"];

// "YYYY-MM-DD" -> "6 سبتمبر 2026" — يبني التاريخ محليًا بمكوّناته الرقمية
// صراحةً (لا تحليل ISO عبر `new Date(iso)` مباشرة) لتفادي انزياح المنطقة
// الزمنية اللي ممكن يحوّل اليوم لتاريخ مجاور (نفس أسلوب monthLabel
// بـagenda-service.js).
function formatPlanDate(iso) {
  if (!iso) return null;
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("ar-BH", { day: "numeric", month: "long", year: "numeric" });
}

function agendaExecutionDate(e) {
  const start = formatPlanDate(e.periodStart);
  const end = formatPlanDate(e.periodEnd);
  if (start && end) return start === end ? start : `${start} - ${end}`;
  return start || end || "—";
}

// مجمَّع بحسب المحور (بترتيب ثابت) ثم البرنامج داخله — بترتيب `order`
// الصريح المخزَّن بالمشروع (لا بترتيب استرجاع البيانات العشوائي، نفس سبب
// اعتماد `order` بـlistProjectsByPillar في department-plan-service.js)،
// فتظهر البرامج ١، ٢، ٣... بدل ترتيب عشوائي.
export function buildAgendaReportHtml(entries, exportedAt) {
  const pillars = new Map();
  for (const e of entries) {
    if (!pillars.has(e.pillar)) pillars.set(e.pillar, new Map());
    const projects = pillars.get(e.pillar);
    if (!projects.has(e.projectId)) projects.set(e.projectId, { title: e.project_title, order: e.projectOrder ?? Infinity, entries: [] });
    projects.get(e.projectId).entries.push(e);
  }

  const pillarNames = [...pillars.keys()].sort((a, b) => {
    const ia = AGENDA_PILLAR_ORDER.indexOf(a);
    const ib = AGENDA_PILLAR_ORDER.indexOf(b);
    return (ia === -1 ? AGENDA_PILLAR_ORDER.length : ia) - (ib === -1 ? AGENDA_PILLAR_ORDER.length : ib);
  });

  return `
    <h1>تقرير الإجراءات (الأجندة التنفيذية)</h1>
    <p class="meta">تاريخ التصدير: ${esc(exportedAt)} — ${entries.length} إجراءً</p>
    ${pillarNames.map((pillar) => {
      const projects = [...pillars.get(pillar).values()].sort((a, b) => a.order - b.order || a.title.localeCompare(b.title, "ar"));
      return `
        <h2>المحور: ${esc(pillar)}</h2>
        ${projects.map((project) => `
          <h3>البرنامج: ${esc(project.title)}</h3>
          <table>
            <tr>
              <th>#</th><th>الإجراء</th><th>الفئة المستهدفة</th><th>تاريخ التنفيذ</th><th>الأقسام المشاركة</th>
              <th>الحالة</th><th>المستفيدون</th><th>الثبوتية</th><th>تقرير الفعالية</th>
            </tr>
            ${project.entries.map((e, i) => `
              <tr>
                <td>${i + 1}</td>
                <td>${esc(e.action)}</td>
                <td>${esc(e.target || "—")}</td>
                <td>${esc(agendaExecutionDate(e))}</td>
                <td>${esc(e.follower || "—")}</td>
                <td>${esc(AGENDA_STATUS_LABELS[e.progress.status] || e.progress.status)}</td>
                <td>${e.progress.participantsCount ?? "—"}</td>
                <td>${esc(e.progress.proofNote || "—")}</td>
                <td>${esc(e.progress.effectivenessReport || "—")}</td>
              </tr>
            `).join("")}
          </table>
        `).join("")}
      `;
    }).join("")}
  `;
}

// `cases` each carry their own `.sessions` array, assembled by the caller.
export function buildGuidanceCasesReportHtml(cases, exportedAt) {
  return `
    <h1>تقرير الحالات الإرشادية</h1>
    <p class="meta">تاريخ التصدير: ${esc(exportedAt)} — ${cases.length} حالة</p>
    ${cases.map((c) => `
      <h2>${esc(c.studentName || c.studentId)} — ${esc(c.category)} (${c.status === "closed" ? "مُغلقة" : "مفتوحة"})</h2>
      ${c.title ? `<p>${esc(c.title)}</p>` : ""}
      ${c.notes ? `<p class="meta">ملاحظات: ${esc(c.notes)}</p>` : ""}
      <table>
        <tr><th>التاريخ</th><th>الملاحظة</th><th>الخطوة التالية</th></tr>
        ${(c.sessions && c.sessions.length)
          ? c.sessions.map((s) => `<tr><td>${esc(s.date)}</td><td>${esc(s.note)}</td><td>${esc(s.nextStep || "—")}</td></tr>`).join("")
          : '<tr><td colspan="3">لا توجد جلسات مسجَّلة</td></tr>'}
      </table>
    `).join("")}
  `;
}

// ملف طالب شامل واحد — كل ما يخصه بمكان واحد للطباعة/التسليم (اجتماع ولي
// أمر مثلًا): البيانات الأساسية، المسار الأكاديمي، الحالات الإرشادية
// وجلساتها، خطط الدعم وإجراءاتها، جلسات التوجيه المهني، المقررات
// المرفَّعة المعلَّقة، والاستمارات المرتبطة (تحويلات/طلبات/موافقات ولي
// الأمر). المستدعي يجمع البيانات (cases مع .sessions، plans مع .actions)
// بنفس نمط تقارير الحالات/الدعم أعلاه.
export function buildStudentProfileReportHtml(data, exportedAt) {
  const { student, academicSummary, termTimeline, cases, supportPlans, careerSessions, pendingSubjects, forms } = data;
  return `
    <h1>ملف الطالب الشامل</h1>
    <p class="meta">تاريخ التصدير: ${esc(exportedAt)}</p>

    <h2>البيانات الأساسية</h2>
    <table>
      <tr><th>الاسم</th><td>${esc(student.name)}</td><th>الرقم الأكاديمي</th><td>${esc(student.academicId) || "—"}</td></tr>
      <tr><th>الرقم الشخصي</th><td>${esc(student.civilId) || "—"}</td><th>المستوى / الشعبة</th><td>${esc(student.level) || "—"} / ${esc(student.section) || "—"}</td></tr>
      <tr><th>القسم</th><td>${esc(student.department) || "—"}</td><th>المسار / التخصص</th><td>${esc(student.track) || "—"}</td></tr>
      <tr><th>أرقام الاتصال</th><td colspan="3">${(student.phones || []).map(esc).join(" · ") || "—"}</td></tr>
      <tr><th>البريد الإلكتروني</th><td>${esc(student.email) || "—"}</td><th>المواصلات</th><td>${esc(student.transport) || "—"}</td></tr>
      <tr><th>مرشد الشعبة</th><td colspan="3">${esc(student.counselor?.name) || "—"}${student.counselor?.phone ? ` — ${esc(student.counselor.phone)}` : ""}</td></tr>
      <tr><th>ملاحظات الطالب</th><td colspan="3">${esc(student.notes) || "—"}</td></tr>
    </table>

    ${student.prepSchoolResults ? `
    <h2>نتائج المرحلة الإعدادية</h2>
    <table>
      <tr><th>المدرسة الإعدادية</th><td colspan="3">${esc(student.prepSchoolResults.school) || "—"}</td></tr>
      <tr><th>العلوم</th><td>${esc(student.prepSchoolResults.science ?? "") || "—"}</td><th>الرياضيات</th><td>${esc(student.prepSchoolResults.math ?? "") || "—"}</td></tr>
      <tr><th>اللغة العربية</th><td>${esc(student.prepSchoolResults.arabic ?? "") || "—"}</td><th>اللغة الإنجليزية</th><td>${esc(student.prepSchoolResults.english ?? "") || "—"}</td></tr>
      <tr><th>المعدل</th><td colspan="3">${student.prepSchoolResults.average == null ? "—" : `${esc(student.prepSchoolResults.average)}٪`}</td></tr>
    </table>` : ""}

    <h2>المسار الأكاديمي</h2>
    <table><tr><th>المعدل التراكمي النهائي</th><td>${academicSummary.finalCumulativeAverage == null ? "—" : `${formatPct(academicSummary.finalCumulativeAverage)}٪`}</td></tr></table>
    ${termTimeline.length ? `
      <table>
        <tr><th>الفصل</th><th>المعدل</th><th>التقدير</th></tr>
        ${termTimeline.map((t) => `<tr><td>${esc(t.term)}</td><td>${t.averagePct == null ? "—" : `${formatPct(t.averagePct)}٪`}</td><td>${esc(t.rating || "—")}</td></tr>`).join("")}
      </table>` : '<p class="meta">لا توجد معدلات فصلية رسمية بعد.</p>'}
    ${academicSummary.subjects.length ? `
      <table>
        <tr><th>المادة</th><th>النسبة</th></tr>
        ${academicSummary.subjects.map((s) => `<tr><td>${esc(s.subject)}</td><td>${s.pct == null ? "—" : `${esc(s.pct)}٪`}</td></tr>`).join("")}
      </table>` : ""}

    <h2>الحالات الإرشادية (${cases.length})</h2>
    ${cases.length ? cases.map((c) => `
      <h3>${esc(c.category)}${c.title ? ` — ${esc(c.title)}` : ""} (${esc(CASE_STATUS_LABELS[c.status] || c.status)})</h3>
      ${c.notes ? `<p class="meta">ملاحظات: ${esc(c.notes)}</p>` : ""}
      <table>
        <tr><th>التاريخ</th><th>الملاحظة</th><th>الخطوة التالية</th></tr>
        ${(c.sessions && c.sessions.length) ? c.sessions.map((s) => `<tr><td>${esc(s.date)}</td><td>${esc(s.note)}</td><td>${esc(s.nextStep || "—")}</td></tr>`).join("") : '<tr><td colspan="3">لا توجد جلسات مسجَّلة</td></tr>'}
      </table>
    `).join("") : '<p class="meta">لا توجد حالات إرشادية.</p>'}

    <h2>خطط الدعم الفردية (${supportPlans.length})</h2>
    ${supportPlans.length ? supportPlans.map((p) => `
      <h3>${esc(p.domain) || "—"} (${esc(SUPPORT_PLAN_STATUS_LABELS[p.status] || p.status)})</h3>
      ${p.goal ? `<p>الهدف: ${esc(p.goal)}</p>` : ""}
      <table>
        <tr><th>الإجراء</th><th>تاريخ الاستحقاق</th><th>الحالة</th></tr>
        ${(p.actions && p.actions.length) ? p.actions.map((a) => `<tr><td>${esc(a.action)}</td><td>${esc(a.dueDate || "—")}</td><td>${esc(PLAN_ACTION_STATUS_LABELS[a.status] || a.status)}</td></tr>`).join("") : '<tr><td colspan="3">لا توجد إجراءات مسجَّلة</td></tr>'}
      </table>
    `).join("") : '<p class="meta">لا توجد خطط دعم.</p>'}

    <h2>التوجيه المهني (${careerSessions.length})</h2>
    ${careerSessions.length ? `
      <table>
        <tr><th>التاريخ</th><th>الموضوع</th><th>الملاحظات</th><th>التوصية</th></tr>
        ${careerSessions.map((s) => `<tr><td>${esc(s.date)}</td><td>${esc(s.topic)}</td><td>${esc(s.notes || "—")}</td><td>${esc(s.recommendation || "—")}</td></tr>`).join("")}
      </table>` : '<p class="meta">لا توجد جلسات توجيه مهني.</p>'}

    <h2>مقررات مرفَّع لم تُستوفَ بعد (${pendingSubjects.length})</h2>
    ${pendingSubjects.length ? `<p>${pendingSubjects.map((r) => esc(r.subjectCode || "غير محدد")).join("، ")}</p>` : '<p class="meta">لا توجد مقررات معلَّقة.</p>'}

    <h2>الاستمارات المرتبطة (${forms.length})</h2>
    ${forms.length ? `
      <table>
        <tr><th>النوع</th><th>التاريخ</th><th>الحالة</th></tr>
        ${forms.map((f) => `<tr><td>${esc(f.title || f.type || "—")}</td><td>${esc(f.createdDate || "—")}</td><td>${esc(DEPARTMENT_FORM_STATUS_LABELS[f.status] || f.status || "—")}</td></tr>`).join("")}
      </table>` : '<p class="meta">لا توجد استمارات مرتبطة بهذا الطالب.</p>'}
  `;
}

// كشف حضور فعالية: طلاب مختارون يدويًا من شعب مختلفة، أو شعبة كاملة
// دفعة واحدة — كلاهما ينتهي لنفس شكل `students` هنا (لا فرق بمصدر
// الاختيار وقت البناء). عمود الشعبة يبقى مفيدًا حتى في وضع "شعبة كاملة"
// (كل الصفوف بنفس القيمة) للحفاظ على شكل جدول واحد بالحالتين.
// "09:00" -> "09:00 ص" (تنسيق ١٢ ساعة بالعربي، أوضح على مستند مطبوع من
// قيمة <input type="time"> الخام). قيمة واحدة فقط (بداية أو نهاية بلا
// الأخرى) تُعرض بمفردها بدل شرطة بينهما توحي بفترة كاملة غير موجودة.
function formatTimeRange(startTime, endTime) {
  const fmt = (t) => {
    if (!t) return "";
    const [h, m] = String(t).split(":").map(Number);
    if (!Number.isFinite(h) || !Number.isFinite(m)) return t;
    const period = h < 12 ? "ص" : "م";
    const hour12 = h % 12 || 12;
    return `${String(hour12).padStart(2, "0")}:${String(m).padStart(2, "0")} ${period}`;
  };
  const start = fmt(startTime);
  const end = fmt(endTime);
  if (start && end) return `${start} — ${end}`;
  return start || end || "";
}

const TEACHER_ORDINALS = ["الأول", "الثاني", "الثالث", "الرابع", "الخامس", "السادس", "السابع", "الثامن", "التاسع", "العاشر"];

export function accompanyingTeacherLabel(index) {
  return `المعلم المرافق ${TEACHER_ORDINALS[index] || index + 1}`;
}

// المعلمون المرافقون بكشف الحضور/المرشحين: الأسماء بـteachers والأرقام
// بمصفوفة موازية teacherPhones (الكشوف المحفوظة قبل إضافة الأرقام لا تحملها،
// فتُقرأ بلا رقم). الصفوف الفارغة تمامًا تُستبعد، والترقيم بعد الاستبعاد.
export function accompanyingTeachers({ teachers = [], teacherPhones = [] } = {}) {
  return teachers
    .map((name, i) => ({ name: String(name || "").trim(), phone: String(teacherPhones[i] || "").trim() }))
    .filter((t) => t.name || t.phone)
    .map((t, i) => ({ ...t, label: accompanyingTeacherLabel(i) }));
}

// المعلمون المرافقون جدولًا مستقلًا: الاسم ورقم التواصل فقط (بلا "الأول/
// الثاني")، ومعلّمان بكل صف عند تعددهم كي يبقى الجدول قصيرًا. "" لو لا مرافقين.
export function accompanyingTeachersTableHtml(data) {
  const rows = accompanyingTeachers(data);
  if (!rows.length) return "";
  const perRow = rows.length > 1 ? 2 : 1;
  const cells = (t) => (t
    ? `<td>${esc(t.name) || "—"}</td><td>${t.phone ? `<span dir="ltr">${esc(t.phone)}</span>` : "—"}</td>`
    : "<td></td><td></td>");
  const body = [];
  for (let i = 0; i < rows.length; i += perRow) body.push(`<tr>${cells(rows[i])}${perRow === 2 ? cells(rows[i + 1]) : ""}</tr>`);
  return `<table class="teachers-table"><thead><tr>${"<th>اسم المعلم</th><th>رقم التواصل</th>".repeat(perRow)}</tr></thead><tbody>${body.join("")}</tbody></table>`;
}

export function buildAttendanceSheetReportHtml(data, exportedAt) {
  const { title, location, day, date, startTime, endTime, students = [], kind } = data;
  const isCandidates = kind === "candidates";
  const timeRange = formatTimeRange(startTime, endTime);
  return `
    <h1>${esc(title || (isCandidates ? "كشف طلاب مرشحين لفعالية" : "كشف حضور فعالية"))}</h1>
    <p class="meta">تاريخ التصدير: ${esc(exportedAt)}</p>
    <table>
      <tr><th>اليوم</th><td>${esc(day) || "—"}</td><th>التاريخ</th><td>${esc(date) || "—"}</td></tr>
      <tr><th>مكان الفعالية</th><td>${esc(location) || "—"}</td><th>الفترة</th><td>${esc(timeRange) || "—"}</td></tr>
      <tr><th>${isCandidates ? "عدد الطلبة المرشحين" : "عدد الطلبة المشاركين"}</th><td colspan="3">${students.length}</td></tr>
    </table>
    ${accompanyingTeachersTableHtml(data) ? `<h2>المعلمون المرافقون</h2>${accompanyingTeachersTableHtml(data)}` : ""}
    <h2>${isCandidates ? "قائمة الطلبة المرشحين" : "قائمة الطلبة المشاركين"}</h2>
    <table>
      ${isCandidates
        ? `<tr><th>م</th><th>الرقم الأكاديمي</th><th>الرقم الشخصي</th><th>اسم الطالب</th><th>الشعبة</th><th>أرقام التواصل</th></tr>
      ${students.length
        ? students.map((s, i) => `<tr><td>${i + 1}</td><td>${esc(s.academicId || s.id)}</td><td>${esc(s.civilId) || "—"}</td><td>${esc(s.name)}</td><td>${esc(s.section) || "—"}</td><td>${[...new Set(s.phones || [])].slice(0, 3).map(esc).join(" · ") || "—"}</td></tr>`).join("")
        : '<tr><td colspan="6">لا يوجد طلبة مختارون</td></tr>'}`
        : `<tr><th>م</th><th>الرقم الأكاديمي</th><th>اسم الطالب</th><th>الشعبة</th><th>التوقيع</th></tr>
      ${students.length
        ? students.map((s, i) => `<tr><td>${i + 1}</td><td>${esc(s.academicId || s.id)}</td><td>${esc(s.name)}</td><td>${esc(s.section) || "—"}</td><td></td></tr>`).join("")
        : '<tr><td colspan="5">لا يوجد طلبة مختارون</td></tr>'}`}
    </table>
  `;
}

// `plans` each carry their own `.actions` array, assembled by the caller.
export function buildSupportPlansReportHtml(plans, exportedAt) {
  const planStatusLabel = { active: "نشطة", completed: "مكتملة", cancelled: "مُلغاة" };
  return `
    <h1>تقرير خطط الدعم الفردية</h1>
    <p class="meta">تاريخ التصدير: ${esc(exportedAt)} — ${plans.length} خطة</p>
    ${plans.map((p) => `
      <h2>${esc(p.studentName || p.studentId)} — ${esc(p.domain || "")} (${esc(planStatusLabel[p.status] || p.status)})</h2>
      ${p.goal ? `<p>${esc(p.goal)}</p>` : ""}
      <table>
        <tr><th>الإجراء</th><th>تاريخ الاستحقاق</th><th>الحالة</th></tr>
        ${(p.actions && p.actions.length)
          ? p.actions.map((a) => `<tr><td>${esc(a.action)}</td><td>${esc(a.dueDate || "—")}</td><td>${esc(PLAN_ACTION_STATUS_LABELS[a.status] || a.status)}</td></tr>`).join("")
          : '<tr><td colspan="3">لا توجد إجراءات مسجَّلة</td></tr>'}
      </table>
    `).join("")}
  `;
}
