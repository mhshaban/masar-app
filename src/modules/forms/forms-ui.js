import { notify, confirmDialog } from "../shared/ui-states.js?v=2026-09-06-polish-1";
import { formatPct } from "../shared/format-pct.js?v=2026-10-01-avg-decimals-1";
import { mountStudentPicker } from "../shared/student-picker.js?v=2026-10-01-avg-decimals-1";
import { getFilterOptions, listStudentsForSection } from "../students/students-service.js";
import {
  createAttendanceSheet, updateAttendanceSheet, listAttendanceSheets, getAttendanceSheet, removeAttendanceSheet,
} from "./attendance-service.js";
import { levelOfSection } from "../schedule/section-locations-service.js?v=2026-10-08-section-locations-1";
import { findTeacherPhotos } from "./teacher-photo-local.js?v=2026-09-06-polish-1";
import { getMasarFolderHandle, getMasarFolderPermissionState } from "../dashboard/dashboard-local-folder.js?v=2026-11-16-photo-permission-1";
import {
  FORM_TYPES, createDepartmentForm, listDepartmentForms, getDepartmentForm,
  updateDepartmentForm, removeDepartmentForm, addFinalCumulativeAverages, listTeachers, listTeachersDirectory, getTeacherPhoto, saveTeacher, removeTeacher,
} from "./forms-service.js?v=2026-09-08-form-fields-1";
import { buildDepartmentFormReportHtml, buildAttendanceSheetReportHtml, accompanyingTeacherLabel, accompanyingTeachers, accompanyingTeachersTableHtml } from "../../services/report-builders.js?v=2026-10-16-followup-points-1";
import { downloadAsWordDoc } from "../../services/word-export.js?v=2026-10-16-followup-points-1";
import { ensureXlsx } from "../../services/vendor-loader.js?v=2026-09-07-academic-fix-1";
import { logAuditEvent } from "../audit/audit-service.js?v=2026-09-04-audit-1";
import { printMarkupInPopup } from "./print-popup.js?v=2026-10-12-event-approval-1";
import { renderEventFiles } from "./event-file-ui.js?v=2026-12-02-blank-consent-1";
import { renderEventApprovals } from "./event-approval-ui.js?v=2026-11-24-two-templates-1";
import { renderOfficialTask } from "./official-task-ui.js?v=2026-11-22-official-task-3";
import { renderCertificates } from "./certificates-ui.js?v=2026-12-02-ft-certs-1";
import { printTeacherCards, shrinkPhoto, splitCardEntries, skippedCardsMessage } from "./teacher-id-card.js?v=2026-12-21-skip-no-photo-1";
import { renderPledges } from "../discipline/pledge-ui.js?v=2026-11-30-discipline-1";
import { renderPoliciesReference } from "../discipline/discipline-ui.js?v=2026-11-30-discipline-1";

const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const today = () => new Date().toISOString().slice(0, 10);
const field = (label, name, type = "text", required = false, value = "", wide = false) => `<label class="forms-field${wide ? " forms-wide" : ""}"><span>${label}${required ? " *" : ""}</span><input name="${name}" type="${type}" ${required ? "required" : ""} value="${esc(value)}"></label>`;
const area = (label, name, required = false, value = "") => `<label class="forms-field forms-wide"><span>${label}${required ? " *" : ""}</span><textarea name="${name}" rows="3" ${required ? "required" : ""}>${esc(value)}</textarea></label>`;
const selectField = (label, name, options, value = "") => `<label class="forms-field"><span>${label}</span><select name="${name}"><option value="">اختر</option>${options.map((o) => `<option value="${esc(o)}" ${o === value ? "selected" : ""}>${esc(o)}</option>`).join("")}</select></label>`;

// حقلا الشعبة/التخصص الحالي والمطلوب: قائمة منسدلة لشعب المدرسة عند
// "تغيير شعبة"، أو لتخصصاتها (department بسجل الطالب) عند "تحويل تخصص" —
// قبل اختيار نوع الطلب يبقيان حقل نص عادي. حقل "الحالي" فقط يُعبَّأ تلقائيًا
// بشعبة/تخصص الطالب المختار فعليًا؛ "المطلوب" يُترك للمرشد ليختاره.
function placementFields(requestKind, options, values, student) {
  if (requestKind !== "section" && requestKind !== "specialization") {
    return `${field("الشعبة/التخصص الحالي", "currentPlacement", "text", false, values.currentPlacement || "")}
    ${field("الشعبة/التخصص المطلوب", "requestedPlacement", "text", false, values.requestedPlacement || "")}`;
  }
  const list = requestKind === "section" ? options.sections : options.departments;
  const studentDefault = (requestKind === "section" ? student?.section : student?.department) || "";
  return `${selectField("الشعبة/التخصص الحالي", "currentPlacement", list, values.currentPlacement || studentDefault)}
    ${selectField("الشعبة/التخصص المطلوب", "requestedPlacement", list, values.requestedPlacement || "")}`;
}

const FORM_FIELD_LABELS = { reason: "السبب", requestedAction: "الإجراء المطلوب", notes: "ملاحظات الاستمارة", requestKind: "نوع الطلب", guardianName: "اسم ولي الأمر", guardianPersonalNo: "الرقم الشخصي لولي الأمر", guardianPhone: "رقم تواصل ولي الأمر", currentPlacement: "الشعبة/التخصص الحالي", requestedPlacement: "الشعبة/التخصص المطلوب", guidanceOpinion: "رأي الإرشاد الأكاديمي والتوجيه المهني", socialOpinion: "رأي الإرشاد الاجتماعي", registrationOpinion: "رأي التسجيل", finalDecision: "قرار إدارة المدرسة", address: "العنوان", subject: "الموضوع/الفعالية", consentText: "نص طلب الموافقة", guardianResponse: "رد ولي الأمر", responseDate: "تاريخ رد ولي الأمر", signature: "التوقيع/الإقرار" };
const FORM_VALUE_LABELS = { section: "تغيير شعبة", specialization: "تحويل تخصص", pending: "بانتظار الرد", approved: "موافق", declined: "غير موافق" };
const STATUS_LABELS = { pending: "بانتظار الإجراء", in_progress: "قيد الإجراء", completed: "مكتملة", rejected: "مرفوضة" };

function formatAuditDate(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString("ar-BH", { dateStyle: "short", timeStyle: "short" });
}

function entryFooter(item) {
  const createdBy = item.createdByName || item.createdBy?.name || item.createdBy || "قسم الإرشاد الأكاديمي والتوجيه المهني";
  const createdAt = formatAuditDate(item.createdAt);
  const updatedBy = item.updatedByName || item.updatedBy?.name || item.updatedBy || "";
  const updatedAt = formatAuditDate(item.updatedAt);
  return `<footer class="forms-entry-footer">
    <span>تم الإدخال بواسطة: <strong>${esc(createdBy)}</strong>${createdAt ? ` — <span dir="ltr">${esc(createdAt)}</span>` : ""}</span>
    ${updatedBy ? `<span>آخر تعديل بواسطة: <strong>${esc(updatedBy)}</strong>${updatedAt ? ` — <span dir="ltr">${esc(updatedAt)}</span>` : ""}</span>` : ""}
  </footer>`;
}
const FORM_FIELD_ORDER = {
  referral: ["reason", "requestedAction", "notes"],
  section_change: ["requestKind", "guardianName", "guardianPersonalNo", "guardianPhone", "currentPlacement", "requestedPlacement", "reason", "guidanceOpinion", "socialOpinion", "registrationOpinion", "finalDecision"],
  consent: ["guardianName", "address", "subject", "consentText", "guardianResponse", "guardianPersonalNo", "guardianPhone", "responseDate", "signature"],
};
const formFieldLabel = (item, key) => {
  if (item.kind === "section_change" && key === "reason") return "سبب الطلب";
  if (item.kind === "referral" && key === "reason") return "سبب التحويل وملخص الحالة";
  if (item.kind === "section_change" && key === "socialOpinion") return "رأي قسم الإرشاد الاجتماعي (للحالات الخاصة والمرضية)";
  if (item.kind === "section_change" && key === "registrationOpinion") return "رأي قسم التسجيل";
  if (item.kind === "section_change" && key === "finalDecision") return "قرار إدارة المدرسة النهائي";
  return FORM_FIELD_LABELS[key] || key;
};

function formExcelRow(item) {
  const row = {
    "تاريخ الطلب": item.createdDate || "", "نوع الاستمارة": item.title || FORM_TYPES[item.type]?.label || item.type || "",
    "الجهة المحال إليها": item.destination || "", "حالة الطلب": STATUS_LABELS[item.status] || item.status || "غير محدد",
    "اسم الطالب": item.student?.name || "", "الرقم الأكاديمي": item.student?.academicId || item.studentId || "", "الرقم الشخصي للطالب": item.student?.civilId || "",
    "المستوى": item.student?.level || "", "الشعبة": item.student?.section || "", "المسار/التخصص": item.student?.track || item.student?.specialization || "",
    "رغبة التخصص": item.student?.specializationPreference ?? "",
    "الحد الأدنى للتخصص": item.student?.minSpecializationThreshold ?? "",
    "المعدل التراكمي النهائي": item.student?.finalCumulativeAverage ?? "",
  };
  for (const [key, label] of Object.entries(FORM_FIELD_LABELS)) row[label] = FORM_VALUE_LABELS[item.fields?.[key]] || item.fields?.[key] || "";
  return {
    ...row,
    "تم الإدخال بواسطة": item.createdByName || "قسم الإرشاد الأكاديمي والتوجيه المهني",
    "تاريخ الإدخال": item.createdAt || "",
    "آخر تعديل بواسطة": item.updatedByName || "",
    "التغذية الراجعة/الإجراء المتخذ": item.feedback || "",
    "تاريخ التغذية الراجعة": item.feedbackDate || "",
    "آخر تحديث": item.updatedAt || "",
  };
}

async function exportFormsExcel(forms) {
  if (!forms.length) throw new Error("لا توجد استمارات لتصديرها");
  const XLSX = await ensureXlsx();
  const rows = (await addFinalCumulativeAverages(forms)).map(formExcelRow);
  const sheet = XLSX.utils.json_to_sheet(rows);
  sheet["!cols"] = Object.keys(rows[0]).map((key) => ({ wch: Math.min(45, Math.max(12, key.length + 3, ...rows.map((row) => String(row[key] || "").length + 2))) }));
  const counts = Object.entries(forms.reduce((acc, item) => { const key = item.title || FORM_TYPES[item.type]?.label || "غير محدد"; acc[key] = (acc[key] || 0) + 1; return acc; }, {})).map(([type, count]) => ({ "نوع الاستمارة": type, "العدد": count }));
  const summary = XLSX.utils.json_to_sheet([{ "البيان": "إجمالي الاستمارات", "القيمة": forms.length }, { "البيان": "تاريخ التصدير", "القيمة": new Date().toLocaleString("ar-BH") }]);
  XLSX.utils.sheet_add_json(summary, counts.map((row) => ({ "البيان": row["نوع الاستمارة"], "القيمة": row["العدد"] })), { origin: -1, skipHeader: true });
  summary["!cols"] = [{ wch: 42 }, { wch: 18 }];
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "سجل الاستمارات");
  XLSX.utils.book_append_sheet(workbook, summary, "الملخص");
  workbook.Workbook = { Views: [{ RTL: true }] };
  XLSX.writeFile(workbook, `سجل-الاستمارات-${today()}.xlsx`, { compression: true });
  await logAuditEvent("export_excel", { tableName: "departmentForms", count: forms.length });
}

// نسخة فاضية من استمارة موافقة ولي الأمر: بيانات الطالب أسطر تُعبّأ باليد.
const BLANK_LINE = "..............................";
function studentCard(student, hideSpecializationOnPrint = false) {
  if (student?.blank) return `<div class="forms-student"><strong>اسم الطالب: ${BLANK_LINE.repeat(3)}</strong><span>الرقم الأكاديمي: ${BLANK_LINE}</span><span>الشعبة: ${BLANK_LINE}</span></div>`;
  if (!student) return '<div class="forms-student empty">لم يتم اختيار طالب بعد</div>';
  const average = student.finalCumulativeAverage;
  const specializationSpans = `<span${hideSpecializationOnPrint ? ' class="print-hide"' : ""}>رغبة التخصص: ${esc(student.specializationPreference ?? "") || "—"}</span><span${hideSpecializationOnPrint ? ' class="print-hide"' : ""}>الحد الأدنى للتخصص: ${esc(student.minSpecializationThreshold ?? "") || "—"}</span>`;
  return `<div class="forms-student"><strong>${esc(student.name)}</strong><span>الرقم الأكاديمي: ${esc(student.academicId) || "—"}</span><span>الرقم الشخصي: ${esc(student.civilId) || "—"}</span><span>المستوى: ${esc(student.level) || "—"}</span><span>الشعبة: ${esc(student.section) || "—"}</span><span>المسار/التخصص: ${esc(student.track || student.specialization) || "—"}</span>${specializationSpans}<span>المعدل التراكمي النهائي: ${average == null || average === "" ? "—" : `${formatPct(average)}٪`}</span></div>`;
}

function typeFields(type, values = {}, student = null, options = { sections: [], departments: [] }) {
  const def = FORM_TYPES[type];
  if (def.kind === "referral") return `
    ${area("سبب التحويل وملخص الحالة", "reason", true, values.reason || "")}
    ${area("الإجراء المطلوب من الجهة المحال إليها", "requestedAction", false, values.requestedAction || "")}
    ${area("مرفقات أو ملاحظات", "notes", false, values.notes || "")}`;
  if (def.kind === "section_change") return `
    <label class="forms-field"><span>نوع الطلب *</span><select name="requestKind" required><option value="">اختر</option><option value="section" ${values.requestKind === "section" ? "selected" : ""}>تغيير شعبة</option><option value="specialization" ${values.requestKind === "specialization" ? "selected" : ""}>تحويل تخصص</option></select></label>
    ${field("اسم ولي الأمر (مقدم الطلب)", "guardianName", "text", true, values.guardianName || "")}
    ${field("الرقم الشخصي لولي الأمر", "guardianPersonalNo", "text", false, values.guardianPersonalNo || "")}
    ${field("رقم التواصل", "guardianPhone", "tel", false, values.guardianPhone || (student?.phones || [])[0] || "")}
    ${placementFields(values.requestKind, options, values, student)}
    ${area("سبب الطلب", "reason", true, values.reason || "")}
    ${area("رأي قسم الإرشاد الأكاديمي والتوجيه المهني", "guidanceOpinion", false, values.guidanceOpinion || "")}
    ${area("رأي قسم الإرشاد الاجتماعي (للحالات الخاصة والمرضية)", "socialOpinion", false, values.socialOpinion || "")}
    ${area("رأي قسم التسجيل", "registrationOpinion", false, values.registrationOpinion || "")}
    ${area("قرار إدارة المدرسة النهائي", "finalDecision", false, values.finalDecision || "")}`;
  return `
    ${field("اسم ولي الأمر", "guardianName", "text", true, values.guardianName || "")}
    ${field("العنوان", "address", "text", false, values.address || "")}
    ${field("الموضوع / اسم الفعالية", "subject", "text", true, values.subject || "")}
    ${area("نص طلب الموافقة", "consentText", true, values.consentText || "نرجو من حضرتكم موافاتنا بموافقتكم على مشاركة ابنكم في هذه الفعالية.")}
    <label class="forms-field"><span>رد ولي الأمر</span><select name="guardianResponse"><option value="pending" ${!values.guardianResponse || values.guardianResponse === "pending" ? "selected" : ""}>بانتظار الرد</option><option value="approved" ${values.guardianResponse === "approved" ? "selected" : ""}>موافق</option><option value="declined" ${values.guardianResponse === "declined" ? "selected" : ""}>غير موافق</option></select></label>
    ${field("الرقم الشخصي لولي الأمر", "guardianPersonalNo", "text", false, values.guardianPersonalNo || "")}
    ${field("رقم التواصل", "guardianPhone", "tel", false, values.guardianPhone || (student?.phones || [])[0] || "")}
    ${field("التاريخ", "responseDate", "date", false, values.responseDate || "")}
    ${field("التوقيع / اسم ولي الأمر المقرّ", "signature", "text", false, values.signature || "")}`;
}

async function renderCreate(root, rerender) {
  let selectedStudent = null;
  let selectedStudents = [];
  const schoolOptions = await getFilterOptions();
  root.innerHTML = `<div class="card forms-card"><h2>استمارة جديدة</h2><p class="hint" id="form-create-hint">اختر نوع الاستمارة والطالب. تُحفظ بيانات الطالب الحالية كاملة داخل السجل.</p>
    <div class="forms-grid"><label class="forms-field forms-wide"><span>نوع الاستمارة *</span><select id="form-type">${Object.entries(FORM_TYPES).map(([key, v]) => `<option value="${key}">${esc(v.label)}</option>`).join("")}</select></label></div>
    <div id="form-student-area"><div id="form-student-picker"></div><div id="form-selected-student">${studentCard(null)}</div>
    <form id="department-form" class="forms-grid"><div id="form-dynamic" class="forms-grid forms-wide">${typeFields("school_admin")}</div>
      ${field("تاريخ الطلب", "createdDate", "date", true, today())}
      <div class="forms-actions forms-wide"><button class="btn btn-primary" type="submit">حفظ الاستمارة</button><button class="btn btn-ghost" type="button" id="form-print-blank" style="display:none">طباعة نسخة فاضية بدون اسم الطالب</button></div>
    </form></div></div>`;
  const pickerRoot = root.querySelector("#form-student-picker");
  const cardRoot = root.querySelector("#form-selected-student");
  const hint = root.querySelector("#form-create-hint");
  const dynamicRoot = root.querySelector("#form-dynamic");

  // إعادة رسم حقول النوع مع الحفاظ على ما كتبه المرشد فعلًا بباقي الحقول —
  // تتغيّر فقط حقول الشعبة/التخصص (نص ↔ قائمة منسدلة) حسب نوع طلب تغيير
  // الشعبة، وقيمتها الافتراضية حسب الطالب المختار حاليًا إن وُجد.
  const renderDynamicFields = (typeKey, studentForDefaults = selectedStudent) => {
    const values = Object.fromEntries(new FormData(root.querySelector("#department-form")).entries());
    // الشعبة والتخصص قائمتان مختلفتان تمامًا (شعب مقابل تخصصات) — أي قيمة
    // سابقة لهما (من نوع طلب سابق أو طالب سابق) لا معنى لها بالقائمة
    // الجديدة، فتُعاد للافتراضي بدل تسريبها كأنها اختيار المرشد الفعلي.
    delete values.currentPlacement;
    delete values.requestedPlacement;
    dynamicRoot.innerHTML = typeFields(typeKey, values, studentForDefaults, schoolOptions);
    dynamicRoot.querySelector('[name="requestKind"]')?.addEventListener("change", () => renderDynamicFields(typeKey));
  };

  // استمارة موافقة ولي الأمر تُصدَر لعدّة طلاب دفعة واحدة (نفس الموضوع/نص
  // الموافقة، استمارة مستقلة بحالتها الخاصة لكل طالب) — بقية أنواع
  // الاستمارات (تحويل، تغيير شعبة) تبقى لطالب واحد كما هي، لأنها بطبيعتها
  // خاصة بحالة فردية.
  const mountPickerForType = (typeKey) => {
    const isMulti = FORM_TYPES[typeKey]?.kind === "consent";
    selectedStudent = null;
    selectedStudents = [];
    if (isMulti) {
      hint.textContent = "اختر نوع الاستمارة، ثم أضف كل الطلبة المطلوب إرسال طلب الموافقة لهم — استمارة مستقلة بحالتها الخاصة لكل طالب.";
      cardRoot.innerHTML = "";
      mountStudentPicker(pickerRoot, {
        multi: true,
        placeholder: "أضف طالبًا... ابحث بالاسم أو الرقم الأكاديمي",
        // رقم تواصل ولي الأمر يُعبَّأ تلقائيًا (قابل للتعديل) من آخر طالب
        // أُضيف — تقريب معقول عند اختيار عدة طلبة دفعة واحدة لنفس الموافقة.
        onSelect(student) { renderDynamicFields(typeKey, student); },
        onChange(students) { selectedStudents = students; },
      });
    } else {
      hint.textContent = "اختر نوع الاستمارة والطالب. تُحفظ بيانات الطالب الحالية كاملة داخل السجل.";
      cardRoot.innerHTML = studentCard(null);
      mountStudentPicker(pickerRoot, {
        onSelect(student) { selectedStudent = student; cardRoot.innerHTML = studentCard(student); renderDynamicFields(typeKey); },
      });
    }
  };
  mountPickerForType("school_admin");

  const type = root.querySelector("#form-type");
  const blankBtn = root.querySelector("#form-print-blank");
  type.addEventListener("change", async () => {
    mountPickerForType(type.value);
    renderDynamicFields(type.value);
    blankBtn.style.display = FORM_TYPES[type.value]?.kind === "consent" ? "" : "none";
  });
  // تطبع استمارة موافقة واحدة ببيانات الفعالية المكتوبة فقط (الموضوع ونص
  // الموافقة) وبيانات الطالب أسطر فاضية — بدون حفظ أي شيء بالسجل.
  blankBtn.addEventListener("click", () => {
    const values = Object.fromEntries(new FormData(root.querySelector("#department-form")).entries());
    if (!String(values.subject || "").trim()) return notify("اكتب الموضوع / اسم الفعالية أولًا");
    const def = FORM_TYPES[type.value];
    printFormItem({ id: "blank", title: def.label, kind: def.kind, status: "pending", student: { blank: true }, createdDate: values.createdDate,
      fields: { subject: values.subject, consentText: values.consentText } });
  });
  root.querySelector("#department-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const isMulti = FORM_TYPES[type.value]?.kind === "consent";
    const values = Object.fromEntries(new FormData(event.target).entries());
    if (isMulti) {
      if (!selectedStudents.length) return notify("أضف طالبًا واحدًا على الأقل");
      try {
        for (const student of selectedStudents) await createDepartmentForm(type.value, student, values);
        notify(`تم حفظ الاستمارة لـ ${selectedStudents.length} ${selectedStudents.length === 1 ? "طالب" : "طلبة"}`);
        await rerender("log");
      } catch (error) { notify(error.message); }
      return;
    }
    if (!selectedStudent) return notify("اختر الطالب أولًا");
    try { await createDepartmentForm(type.value, selectedStudent, values); notify("تم حفظ الاستمارة في السجل"); await rerender("log"); }
    catch (error) { notify(error.message); }
  });
}

const statusPill = (status) => ({ pending: '<span class="pill pill-warning">بانتظار الإجراء</span>', in_progress: '<span class="pill">قيد الإجراء</span>', completed: '<span class="pill pill-success">مكتملة</span>', rejected: '<span class="pill pill-critical">مرفوضة</span>' }[status] || '<span class="pill pill-neutral">غير محدد</span>');

async function renderLog(root, openDetail, openEdit) {
  const forms = await listDepartmentForms();
  root.innerHTML = `<div class="card"><div class="forms-toolbar"><div class="search"><input id="forms-search" type="search" placeholder="بحث بالطالب أو نوع الاستمارة..."></div><div class="forms-actions"><select id="forms-status"><option value="">كل الحالات</option><option value="pending">بانتظار الإجراء</option><option value="in_progress">قيد الإجراء</option><option value="completed">مكتملة</option><option value="rejected">مرفوضة</option></select><button class="btn btn-primary" id="forms-export-excel" type="button" ${forms.length ? "" : "disabled"}>تصدير جماعي Excel</button></div></div><div id="forms-table"></div></div>`;
  const table = root.querySelector("#forms-table");
  function draw() {
    const q = root.querySelector("#forms-search").value.trim().toLowerCase(); const status = root.querySelector("#forms-status").value;
    const filtered = forms.filter((item) => (!status || item.status === status) && (!q || `${item.student?.name || ""} ${item.student?.academicId || ""} ${item.title || ""}`.toLowerCase().includes(q)));
    table.innerHTML = filtered.length ? `<div class="tablewrap"><table><thead><tr><th>التاريخ</th><th>الاستمارة</th><th>الطالب</th><th>الجهة/الحالة</th><th></th></tr></thead><tbody>${filtered.map((item) => `<tr><td class="num">${esc(item.createdDate)}</td><td>${esc(item.title)}</td><td><strong>${esc(item.student?.name)}</strong><div class="hint">${esc(item.student?.academicId)}</div></td><td>${item.destination ? `${esc(item.destination)}<br>` : ""}${statusPill(item.status)}</td><td><div class="forms-actions"><button class="btn btn-ghost" data-open="${esc(item.id)}">فتح</button><button class="btn btn-ghost" data-edit-form="${esc(item.id)}">تعديل</button><button class="btn btn-ghost" data-print-form="${esc(item.id)}">طباعة</button></div></td></tr>`).join("")}</tbody></table></div>` : '<div class="empty">لا توجد استمارات مطابقة</div>';
    table.querySelectorAll("[data-print-form]").forEach(button => button.addEventListener("click", () => printFormDirect(button.dataset.printForm)));
    table.querySelectorAll("[data-open]").forEach((button) => button.addEventListener("click", () => openDetail(button.dataset.open)));
    table.querySelectorAll("[data-edit-form]").forEach((button) => button.addEventListener("click", () => openEdit(button.dataset.editForm)));
  }
  root.querySelector("#forms-export-excel").addEventListener("click", async (event) => {
    const button = event.currentTarget; const original = button.textContent; button.disabled = true; button.textContent = "جارٍ إعداد الملف…";
    try { await exportFormsExcel(forms); }
    catch (error) { notify(error.message || "تعذر تصدير ملف Excel"); }
    finally { button.disabled = false; button.textContent = original; }
  });
  root.querySelector("#forms-search").addEventListener("input", draw); root.querySelector("#forms-status").addEventListener("change", draw); draw();
}

async function renderEdit(root, id, back, openDetail) {
  const item = await getDepartmentForm(id); if (!item) return back();
  const schoolOptions = await getFilterOptions();
  root.innerHTML = `<button class="backlink" id="forms-edit-back">رجوع لسجل الاستمارات</button>
    <div class="card forms-card"><div class="topbar"><div><h1>تعديل الاستمارة</h1><div class="sub">${esc(item.title)} — ${esc(item.student?.name || "")}</div></div></div>
      <div>${studentCard(item.student)}</div>
      <form id="department-form-edit" class="forms-grid">
        <div id="form-edit-dynamic" class="forms-grid forms-wide">${typeFields(item.type, item.fields || {}, item.student, schoolOptions)}</div>
        ${field("تاريخ الطلب", "createdDate", "date", true, item.createdDate || today())}
        <div class="forms-actions forms-wide"><button class="btn btn-primary" type="submit">حفظ التعديلات</button><button class="btn btn-ghost" type="button" id="forms-edit-cancel">إلغاء</button></div>
      </form>
    </div>`;
  const editDynamicRoot = root.querySelector("#form-edit-dynamic");
  const wireRequestKindReactivity = () => {
    editDynamicRoot.querySelector('[name="requestKind"]')?.addEventListener("change", () => {
      const values = Object.fromEntries(new FormData(root.querySelector("#department-form-edit")).entries());
      // نفس السبب بـrenderCreate: الشعبة والتخصص قائمتان مختلفتان تمامًا،
      // فقيمة الحقل من نوع الطلب السابق لا معنى لها بالقائمة الجديدة.
      delete values.currentPlacement;
      delete values.requestedPlacement;
      editDynamicRoot.innerHTML = typeFields(item.type, values, item.student, schoolOptions);
      wireRequestKindReactivity();
    });
  };
  wireRequestKindReactivity();
  const cancel = () => back();
  root.querySelector("#forms-edit-back").addEventListener("click", cancel);
  root.querySelector("#forms-edit-cancel").addEventListener("click", cancel);
  root.querySelector("#department-form-edit").addEventListener("submit", async (event) => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.target).entries());
    const createdDate = values.createdDate; delete values.createdDate;
    try {
      await updateDepartmentForm(id, { createdDate, fields: values });
      notify("تم حفظ تعديلات الاستمارة");
      await openDetail(id);
    } catch (error) { notify(error.message); }
  });
}

// طلب موافقة لسا بانتظار رد ولي الأمر — لا قيمة حقيقية بعد لأي من حقوله
// (اسمه، عنوانه، رقمه الشخصي، تواصله، رده، تاريخ رده)، فطباعتها فارغة أصلًا
// تشوّش الاستمارة المطبوعة بدل ما تفيد؛ تبقى ظاهرة على الشاشة نفسها (مفيدة
// للمرشد أثناء المتابعة)، تُخفى فقط عن النسخة المطبوعة تحديدًا.
const CONSENT_PENDING_PRINT_HIDDEN_KEYS = new Set(["guardianName", "address", "guardianResponse", "guardianPersonalNo", "guardianPhone", "responseDate", "signature"]);

function detailFields(item) {
  const fields = item.fields || {};
  const requiredKeys = FORM_FIELD_ORDER[item.kind] || [];
  const extraKeys = Object.keys(fields).filter((key) => key !== "createdDate" && !requiredKeys.includes(key));
  const consentPending = item.kind === "consent" && item.status === "pending";
  return [...requiredKeys, ...extraKeys].map((key) => {
    const value = FORM_VALUE_LABELS[fields[key]] || fields[key] || "";
    const printHide = consentPending && CONSENT_PENDING_PRINT_HIDDEN_KEYS.has(key) ? " print-hide" : "";
    return `<div class="forms-detail-row${value ? "" : " forms-detail-empty"}${printHide}"><span>${esc(formFieldLabel(item, key))}</span><strong>${value ? esc(value) : '<i class="forms-empty-screen">لم يُعبّأ</i><i class="forms-empty-print" aria-hidden="true">&nbsp;</i>'}</strong></div>`;
  }).join("");
}

function workflowBlock(item) {
  if (item.kind === "section_change") return `<div class="print-approval form-workflow"><strong>القرار والتوثيق</strong><div class="workflow-options">☐ موافق &nbsp;&nbsp; ☐ غير موافق &nbsp;&nbsp; ☐ مؤجل لاستكمال البيانات</div><div class="workflow-signatures"><span>مدير المدرسة/من ينوب عنه: ................................</span><span>التاريخ: ........ / ........ / ................</span><span>التوقيع: ................................</span></div></div>`;
  if (item.kind === "consent") {
    // هذه هي بطاقة الموافقة الكتابية نفسها: تُطبَع دائمًا، بانتظار الرد أو
    // بعده — فالغرض من طباعة الاستمارة أصلًا هو تسليمها لولي الأمر ليعبّئها
    // ويوقّعها بخط يده؛ الحقول الفارغة تظهر كخطوط منقّطة جاهزة للتعبئة.
    const response = item.fields?.guardianResponse;
    return `<div class="print-approval form-workflow"><strong>إقرار ولي الأمر</strong><div class="workflow-options">${response === "approved" ? "☑" : "☐"} موافق &nbsp;&nbsp; ${response === "declined" ? "☑" : "☐"} غير موافق</div><div class="workflow-signatures workflow-signatures-4"><span>الاسم: ${esc(item.fields?.guardianName || "................................")}</span><span>الرقم الشخصي: ${esc(item.fields?.guardianPersonalNo || "................................")}</span><span>التاريخ: ${esc(item.fields?.responseDate || "........ / ........ / ................")}</span><span>التوقيع: ${esc(item.fields?.signature || "................................")}</span></div></div>`;
  }
  return `<div class="print-approval form-workflow"><strong>استلام ومتابعة الجهة المحال إليها</strong><div class="workflow-options">☐ تم الاستلام &nbsp;&nbsp; ☐ تمت المراجعة &nbsp;&nbsp; ☐ تم اتخاذ الإجراء &nbsp;&nbsp; ☐ أُعيدت التغذية الراجعة</div><div class="workflow-signatures"><span>اسم المستلم: ................................</span><span>التاريخ: ........ / ........ / ................</span><span>التوقيع: ................................</span></div></div>`;
}

export function formDetailMarkup(item) {
  return `<button class="backlink" id="forms-back">رجوع لسجل الاستمارات</button><table class="forms-print" id="form-printable">
    <thead><tr><td>
      <div class="print-dept-line">قسم الإرشاد الأكاديمي والتوجيه المهني</div>
      <div class="topbar"><div><h1>${esc(item.title)}</h1><div class="sub print-hide">تاريخ الطلب: ${esc(item.createdDate || "—")}</div></div>${item.student?.blank ? "" : statusPill(item.status)}</div>
      <div class="card"><h2>بيانات الطالب</h2>${studentCard(item.student, item.kind === "consent")}</div>
    </td></tr></thead>
    <tbody><tr><td>
      <div class="card"><h2>بيانات الاستمارة</h2>${item.kind === "consent" ? "" : `<div class="forms-detail-row print-only"><span>تاريخ الطلب</span><strong>${esc(item.createdDate || "—")}</strong></div>`}${detailFields(item)}</div>
      <div class="card${!item.feedback && !item.feedbackDate ? " print-hide-empty-feedback" : ""}"><h2>الإجراء والتغذية الراجعة</h2><div class="forms-print-feedback"><div class="forms-detail-row"><span>الحالة</span><strong>${esc(({ pending: "بانتظار الإجراء", in_progress: "قيد الإجراء", completed: "مكتملة", rejected: "مرفوضة" })[item.status] || "—")}</strong></div><div class="forms-detail-row"><span>تاريخ التغذية الراجعة</span><strong>${esc(item.feedbackDate || "—")}</strong></div><div class="forms-detail-row"><span>التغذية الراجعة / الإجراء المتخذ</span><strong>${esc(item.feedback || "—")}</strong></div></div><form id="feedback-form" class="forms-grid">
        <label class="forms-field"><span>حالة الطلب</span><select name="status"><option value="pending">بانتظار الإجراء</option><option value="in_progress">قيد الإجراء</option><option value="completed">مكتملة</option><option value="rejected">مرفوضة</option></select></label>
        ${field("تاريخ التغذية الراجعة", "feedbackDate", "date", false, item.feedbackDate || "")}${area("التغذية الراجعة / الإجراء المتخذ", "feedback", false, item.feedback || "")}
        <div class="forms-actions forms-wide"><button class="btn btn-primary" type="submit">حفظ المتابعة</button><button class="btn btn-ghost" type="button" id="forms-word">تصدير Word</button><button class="btn btn-ghost" type="button" id="forms-print">طباعة</button>${item.student?.id ? '<button class="btn btn-ghost" type="button" id="forms-open-profile">فتح ملف الطالب</button>' : ""}<button class="btn btn-ghost forms-danger" type="button" id="forms-delete">حذف</button></div>
      </form></div>${workflowBlock(item)}${entryFooter(item)}
    </td></tr></tbody>
  </table>`;
}

async function printFormDirect(id) { return printFormItem(null, id); }

// item جاهز (نسخة فاضية) أو id يُقرأ من السجل.
async function printFormItem(ready, id) {
  const popup = window.open("", "_blank");
  if (!popup) { notify("اسمح بفتح نافذة الطباعة في المتصفح."); return; }
  popup.document.body.textContent = "جارٍ تجهيز الاستمارة للطباعة…";
  try {
    const item = ready || await getDepartmentForm(id);
    if (!item) throw new Error("الاستمارة غير موجودة");
    if (popup.closed) return;
    popup.document.open();
    popup.document.write(`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${esc(item.title || "استمارة القسم")}</title></head><body><main id="direct-form-root"></main></body></html>`);
    popup.document.close();
    popup.document.documentElement.dataset.theme = document.documentElement.dataset.theme || "light";
    const root = popup.document.getElementById("direct-form-root");
    root.innerHTML = formDetailMarkup(item);
    // Both buttons use the exact same markup and application styles, including Cairo.
    root.querySelector("[name=status]").value = item.status || "pending";
    root.querySelector("#feedback-form").addEventListener("submit", event => event.preventDefault());
    const styles = [...document.querySelectorAll('link[rel="stylesheet"]')].map(source => new Promise((resolve, reject) => {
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
    await Promise.all([400, 600, 700, 800].map(weight => popup.document.fonts.load(`${weight} 12px "Cairo"`, "بيانات الطالب")));
    await popup.document.fonts.ready;
    if (popup.closed) return;
    popup.requestAnimationFrame(() => { if (!popup.closed) { popup.focus(); popup.print(); } });
  } catch (error) { if (!popup.closed) popup.close(); notify(error.message || "تعذّرت طباعة الاستمارة."); }
}

async function renderDetail(root, id, back, onGoto) {
  const item = await getDepartmentForm(id); if (!item) return back();
  root.innerHTML = formDetailMarkup(item);
  root.querySelector("[name=status]").value = item.status || "pending";
  root.querySelector("#forms-back").addEventListener("click", back);
  const profileBtn = root.querySelector("#forms-open-profile");
  if (profileBtn && onGoto) profileBtn.addEventListener("click", () => onGoto("students", { studentId: item.student.id }));
  root.querySelector("#feedback-form").addEventListener("submit", async (event) => { event.preventDefault(); const data = Object.fromEntries(new FormData(event.target).entries()); await updateDepartmentForm(id, data); notify("تم حفظ المتابعة"); await renderDetail(root, id, back, onGoto); });
  root.querySelector("#forms-print").addEventListener("click", () => window.print());
  root.querySelector("#forms-word").addEventListener("click", () => {
    const report = buildDepartmentFormReportHtml(item, new Date().toLocaleString("ar-BH"));
    const safeName = `${item.title || "استمارة"}-${item.student?.name || item.studentId || item.id}`.replace(/[\\/:*?"<>|]/g, "-");
    downloadAsWordDoc(item.title || "استمارة القسم", report, safeName);
  });
  root.querySelector("#forms-delete").addEventListener("click", async () => { if (!await confirmDialog("حذف هذه الاستمارة من السجل؟")) return; await removeDepartmentForm(id); back(); });
}

const TEACHERS_PAGE_SIZE = 25;

// إصدار بطاقة/بطاقات المعلمين: الصورة من مجلد مسار (باسم الرقم الشخصي) أولًا،
// ثم الصورة القديمة المحفوظة في السحابة، والمعلم اللي بدون صورة ما تنصدر له بطاقة.
// صور المعلمين محلية: تحتاج مجلد مسار متصلًا بصلاحية قراءة. الصلاحية تسقط
// عادة بعد إغلاق المتصفح، والمتصفح لا يسمح بطلبها إلا بنقرة من المستخدم،
// فنعرض زرًا واضحًا يطلبها.
async function showTeacherPhotoStatus(root, connected, reload) {
  const box = root.querySelector("#teacher-photo-status");
  if (!box) return;
  if (connected) { box.hidden = true; return; }
  const state = await getMasarFolderPermissionState().catch(() => "unsupported");
  box.hidden = false;
  if (state === "unsupported") {
    box.textContent = "الصور لا تظهر في هذا المتصفح. افتح مسار من Chrome أو Edge على الكمبيوتر.";
    return;
  }
  box.innerHTML = `${state === "none" ? "مجلد مسار غير مربوط بعد." : "صلاحية مجلد الصور انتهت (تنتهي عند إغلاق المتصفح)."} <button type="button" class="link-btn" id="teacher-photo-connect">${state === "none" ? "ربط مجلد مسار" : "عرض الصور"}</button>`;
  box.querySelector("#teacher-photo-connect").addEventListener("click", async () => {
    try { if (await getMasarFolderHandle({ prompt: true })) await reload(); }
    catch (error) { if (error?.name !== "AbortError") notify(error.message || "تعذّر ربط المجلد."); }
  });
}

export async function issueTeacherCards(teachers, popup = null) {
  const target = popup || window.open("", "_blank");
  if (!target) { notify("اسمح بفتح نافذة الطباعة في المتصفح."); return; }
  if (!popup) target.document.body.textContent = "جارٍ تجهيز البطاقة…";
  const local = await findTeacherPhotos(teachers, { prompt: false, refresh: false }).catch(() => ({ matches: new Map() }));
  // الصورة المعتمدة في التخزين السحابي (teacher-photos/current/<الرقم>.jpg) أولًا،
  // لأنها تشمل الصور التي رفعها المعلمون واعتمدها القسم، ثم مجلد الجهاز ثم الصورة القديمة.
  const cloud = await import("./teacher-photo-review.js?v=2026-12-21-skip-no-photo-1").catch(() => null);
  const entries = [];
  for (const teacher of teachers) {
    let photoUrl = "";
    const pn = cloud?.normalizePersonalNo(teacher.personalNo);
    try { if (pn) photoUrl = await shrinkPhoto(await cloud.fetchPhotoBlob(`current/${pn}.jpg`)); } catch { /* لا توجد صورة سحابية */ }
    if (!photoUrl) try {
      const match = local.matches?.get(String(teacher.id));
      if (match) photoUrl = await shrinkPhoto(await match.handle.getFile());
    } catch { /* الصورة السحابية بديل */ }
    try { if (!photoUrl && teacher.hasPhoto) photoUrl = await getTeacherPhoto(teacher.id); } catch { /* بدون صورة */ }
    entries.push({ teacher, photoUrl });
  }
  // المعلم اللي ما عنده صورة ما تنصدر له بطاقة.
  const { ready, skipped } = splitCardEntries(entries);
  if (!ready.length) {
    if (!target.closed) target.close();
    notify(skippedCardsMessage(skipped, 0));
    return { printed: 0, skipped };
  }
  await printTeacherCards(ready, { popup: target });
  if (skipped.length) notify(skippedCardsMessage(skipped, ready.length));
  return { printed: ready.length, skipped };
}

async function renderTeachers(root, { query = "", page = 0, editTeacher = null, addOpen = false } = {}) {
  const offset = page * TEACHERS_PAGE_SIZE;
  const { rows: teachers, total } = await listTeachersDirectory({ query, offset, limit: TEACHERS_PAGE_SIZE });
  const pageCount = Math.max(1, Math.ceil(total / TEACHERS_PAGE_SIZE));
  const current = editTeacher || {};
  const formOpen = editTeacher || addOpen;
  root.innerHTML = `<div class="card forms-card">${formOpen ? `<h2>${editTeacher ? "تعديل بيانات المعلم" : "إضافة معلم"}</h2><form id="teacher-form" class="forms-grid"><input type="hidden" name="id" value="${esc(current.id || "")}"><input type="hidden" name="createdAt" value="${esc(current.createdAt || "")}">${field("اسم المعلم", "name", "text", true, current.name || "")}${field("الاسم باللغة الإنجليزية", "nameEn", "text", false, current.nameEn || "")}${field("الرقم الشخصي", "personalNo", "text", false, current.personalNo || "")}${field("الرقم الوظيفي", "employeeNo", "text", false, current.employeeNo || "")}${field("المسمى الوظيفي", "jobTitle", "text", false, current.jobTitle || "")}${field("القسم / المادة", "department", "text", false, current.department || "")}${field("رقم التواصل", "phone", "tel", false, current.phone || "")}${field("البريد الإلكتروني", "email", "email", false, current.email || "")}${area("ملاحظات", "notes", false, current.notes || "")}<p class="hint forms-wide">الصور الجديدة تُقرأ من مجلد مسار باسم الرقم الشخصي أو الوظيفي. الصور القديمة محفوظة ولا تتأثر بتعديل البيانات.</p><div class="forms-actions forms-wide"><button class="btn btn-primary">${editTeacher ? "حفظ التعديلات" : "حفظ المعلم"}</button><button class="btn btn-ghost" type="button" id="teacher-edit-cancel">إلغاء</button></div></form>` : `<button class="btn btn-primary" id="teacher-add-open">+ إضافة معلم</button>`}</div>
    <div class="card"><div class="forms-toolbar"><div><h2>جدول بيانات المعلمين (${total})</h2><div class="hint">الصور من مجلد «صور المعلمين» داخل مجلد مسار على جهازك (اسم الصورة = الرقم الشخصي).</div><div id="teacher-photo-status" class="hint" hidden></div></div><div class="forms-actions"><div class="search"><input id="teacher-search" type="search" value="${esc(query)}" placeholder="بحث بالاسم أو الرقم أو القسم..."></div><button class="btn btn-ghost" id="teacher-cards-all" type="button" ${total ? "" : "disabled"} title="بطاقة لكل معلم عنده صورة في نتائج البحث الحالية (اللي بدون صورة يتم تخطيهم)">إصدار بطاقات (${total})</button></div></div><div id="teachers-table"></div></div>`;
  root.querySelector("#teacher-add-open")?.addEventListener("click", () => renderTeachers(root, { query, page, addOpen: true }));
  root.querySelector("#teacher-edit-cancel")?.addEventListener("click", () => renderTeachers(root, { query, page }));
  root.querySelector("#teacher-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.target).entries());
    try {
      if (!data.id) delete data.id;
      if (!data.createdAt) delete data.createdAt;
      await saveTeacher(data);
      notify(editTeacher ? "تم تحديث بيانات المعلم" : "تم حفظ بيانات المعلم");
      await renderTeachers(root, { query, page });
    } catch (error) { notify(error.message); }
  });
  const tableRoot = root.querySelector("#teachers-table");
  tableRoot.innerHTML = teachers.length ? `<div class="tablewrap"><table class="teachers-table"><thead><tr><th>الصورة</th><th>المعلم</th><th>الرقم الشخصي</th><th>القسم</th><th>الوظيفة</th><th>التواصل</th><th></th></tr></thead><tbody>${teachers.map((teacher) => `<tr><td><div class="teacher-avatar" data-teacher-photo="${esc(teacher.id)}">م</div></td><td><strong>${esc(teacher.name)}</strong><div class="hint" dir="ltr">${esc(teacher.nameEn)}</div></td><td class="num">${esc(teacher.personalNo || teacher.employeeNo) || "—"}</td><td>${esc(teacher.department) || "—"}</td><td>${esc(teacher.jobTitle) || "—"}</td><td>${teacher.phone ? `<a href="tel:${esc(teacher.phone)}">${esc(teacher.phone)}</a><br>` : ""}${teacher.email ? `<a href="mailto:${esc(teacher.email)}">${esc(teacher.email)}</a>` : "—"}</td><td><div class="forms-actions"><button class="link-btn" data-card-teacher="${esc(teacher.id)}">بطاقة</button><button class="link-btn" data-edit-teacher="${esc(teacher.id)}">تعديل</button><button class="link-btn forms-danger" data-remove-teacher="${esc(teacher.id)}">حذف</button></div></td></tr>`).join("")}</tbody></table></div><div class="forms-actions" style="justify-content:center;margin-top:12px;"><button class="btn btn-ghost" id="teachers-prev" ${page <= 0 ? "disabled" : ""}>السابق</button><span class="hint">صفحة ${page + 1} من ${pageCount}</span><button class="btn btn-ghost" id="teachers-next" ${page + 1 >= pageCount ? "disabled" : ""}>التالي</button></div>` : '<div class="empty">لا توجد بيانات مطابقة</div>';
  tableRoot.querySelectorAll("[data-card-teacher]").forEach((button) => button.addEventListener("click", () => {
    const teacher = teachers.find((item) => item.id === button.dataset.cardTeacher);
    if (teacher) issueTeacherCards([teacher]);
  }));
  root.querySelector("#teacher-cards-all")?.addEventListener("click", async () => {
    const popup = window.open("", "_blank");
    if (!popup) { notify("اسمح بفتح نافذة الطباعة في المتصفح."); return; }
    popup.document.body.textContent = "جارٍ تجهيز بطاقات المعلمين…";
    try {
      const all = [];
      for (let offset = 0; ; offset += 50) {
        const result = await listTeachersDirectory({ query, offset, limit: 50 });
        all.push(...result.rows);
        if (!result.rows.length || offset + result.rows.length >= result.total) break;
      }
      await issueTeacherCards(all, popup);
    } catch (error) { if (!popup.closed) popup.close(); notify(error.message || "تعذّر إصدار البطاقات."); }
  });
  tableRoot.querySelectorAll("[data-edit-teacher]").forEach((button) => button.addEventListener("click", async () => {
    const teacher = teachers.find((item) => item.id === button.dataset.editTeacher);
    await renderTeachers(root, { query, page, editTeacher: teacher });
    root.querySelector("#teacher-form")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }));
  tableRoot.querySelectorAll("[data-remove-teacher]").forEach((button) => button.addEventListener("click", async () => { if (!await confirmDialog("حذف بيانات هذا المعلم؟")) return; await removeTeacher(button.dataset.removeTeacher); await renderTeachers(root, { query, page }); }));
  tableRoot.querySelector("#teachers-prev")?.addEventListener("click", () => renderTeachers(root, { query, page: page - 1 }));
  tableRoot.querySelector("#teachers-next")?.addEventListener("click", () => renderTeachers(root, { query, page: page + 1 }));
  let searchTimer;
  root.querySelector("#teacher-search").addEventListener("input", (event) => { clearTimeout(searchTimer); searchTimer = setTimeout(() => renderTeachers(root, { query: event.target.value.trim(), page: 0 }), 300); });
  let photoVersion = 0;
  const loadPhotos = async () => {
    const version = ++photoVersion;
    const result = await findTeacherPhotos(teachers, { prompt: false, refresh: false }).catch(() => ({ connected: false, matches: new Map() }));
    if (version === photoVersion) await showTeacherPhotoStatus(root, result.connected, loadPhotos);
    await Promise.all(teachers.map(async (teacher) => {
      const target = [...tableRoot.querySelectorAll("[data-teacher-photo]")].find((node) => node.dataset.teacherPhoto === teacher.id);
      if (!target) return;
      let url = "", local = false;
      try {
        const match = result.matches.get(String(teacher.id));
        if (match) { url = URL.createObjectURL(await match.handle.getFile()); local = true; }
      } catch { /* Keep the existing cloud photo as a safe fallback. */ }
      try { if (!url && teacher.hasPhoto) url = await getTeacherPhoto(teacher.id); } catch { /* Initial remains. */ }
      if (version !== photoVersion || !target.isConnected) { if (local) URL.revokeObjectURL(url); return; }
      if (!url) return;
      const image = document.createElement("img");
      image.alt = `صورة ${teacher.name}`;
      image.style.cssText = "width:100%;height:100%;object-fit:cover;border-radius:inherit";
      image.addEventListener("load", () => { if (local) URL.revokeObjectURL(url); }, { once: true });
      image.addEventListener("error", () => { if (local) URL.revokeObjectURL(url); target.textContent = "م"; }, { once: true });
      image.src = url;
      target.replaceChildren(image);
    }));
  };
  await loadPhotos();
}

// نفس شكل formDetailMarkup (forms-print) لضمان تطابق الطباعة المباشرة مع
// باقي الاستمارات تمامًا — خط Cairo وألوان القسم نفسها — لكن بلا نموذج
// حفظ لأن كشف الحضور مستند لحظي يُبنى ويُطبع فورًا، بلا سجل بقاعدة البيانات.
function attendanceTimeRange({ startTime, endTime }) {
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

// كشف الحضور/المرشحين للطباعة: صفحة مستقلة لكل ٣٥ طالبًا بحد أقصى، كل صفحة
// جدول forms-print كامل (ترويسة: القسم + العنوان + بيانات الفعالية + المعلمون
// المرافقون، ثم بطاقة جزء القائمة بإطارها المغلق). فصل الصفحات بين عناصر
// عليا مستقلة (attendance-page) مضمون بكل المتصفحات، خلافًا لفاصل صفحة داخل
// خلية جدول واحدة (تجاهله Chrome فعليًا عند المستخدم).
// ٣٥ طالبًا بحد أقصى في الصفحة؛ كل صف معلمين إضافي فوق صفّين بالترويسة
// يُنقص صفّي طلبة (مقيس: حتى ٤ مرافقين ٣٥، ٦ = ٣٤، ٨ = ٣٢، ١٠ = ٣١ يتسعون).
const ROSTER_ROWS_PER_PAGE = 35;
// أرقام تواصل الطالب بالكشوف: بلا تكرار، و٣ بالكثير (تكفي، وتبقي الصف بسطر واحد).
function rosterRowsPerPage(teacherCount) {
  const teacherRows = teacherCount > 1 ? Math.ceil(teacherCount / 2) : teacherCount;
  return ROSTER_ROWS_PER_PAGE - 2 * Math.max(0, teacherRows - 2);
}

function attendanceSheetMarkup({ title, location, day, date, startTime, endTime, teachers, teacherPhones, students, kind }) {
  const isCandidates = kind === "candidates";
  const timeRange = attendanceTimeRange({ startTime, endTime });
  const rosterHead = isCandidates
    ? "<th>م</th><th>الرقم الأكاديمي</th><th>الرقم الشخصي</th><th>اسم الطالب</th><th>الشعبة</th><th>أرقام التواصل</th>"
    : "<th>م</th><th>الرقم الأكاديمي</th><th>اسم الطالب</th><th>الشعبة</th><th>التوقيع</th>";
  const studentRow = (s, i) => isCandidates
    ? `<tr><td>${i + 1}</td><td>${esc(s.academicId || s.id)}</td><td>${esc(s.civilId) || "—"}</td><td>${esc(s.name)}</td><td>${esc(s.section) || "—"}</td><td>${[...new Set(s.phones || [])].slice(0, 3).map(esc).join(" · ") || "—"}</td></tr>`
    : `<tr><td>${i + 1}</td><td>${esc(s.academicId || s.id)}</td><td>${esc(s.name)}</td><td>${esc(s.section) || "—"}</td><td></td></tr>`;
  const rosterTitle = isCandidates ? "قائمة الطلبة المرشحين" : "قائمة الطلبة المشاركين";
  const teachersTable = accompanyingTeachersTableHtml({ teachers, teacherPhones });
  const header = `
      <div class="print-dept-line">قسم الإرشاد الأكاديمي والتوجيه المهني</div>
      <div class="topbar"><div><h1>${esc(title) || (isCandidates ? "كشف طلاب مرشحين لفعالية" : "كشف حضور فعالية")}</h1></div></div>
      <div class="card event-info"><h2>بيانات الفعالية</h2>
        <div class="tablewrap"><table>
          <tr><th>مكان الفعالية</th><td>${esc(location) || "—"}</td><th>اليوم</th><td>${esc(day) || "—"}</td></tr>
          <tr><th>التاريخ</th><td>${esc(date) || "—"}</td><th>الفترة</th><td>${esc(timeRange) || "—"}</td></tr>
          <tr><th>${isCandidates ? "عدد الطلبة المرشحين" : "عدد الطلبة المشاركين"}</th><td colspan="3">${students.length}</td></tr>
        </table></div>
      </div>
      ${teachersTable ? `<div class="card teachers-info"><h2>المعلمون المرافقون</h2><div class="tablewrap">${teachersTable}</div></div>` : ""}`;
  const perPage = rosterRowsPerPage(accompanyingTeachers({ teachers, teacherPhones }).length);
  const starts = [];
  for (let start = 0; start < students.length; start += perPage) starts.push(start);
  if (!starts.length) starts.push(0);
  return starts.map((start, pageIndex) => {
    const part = students.slice(start, start + perPage);
    const range = starts.length > 1 ? ` <span class="roster-range">(من ${start + 1} إلى ${start + part.length})</span>` : "";
    const rows = part.length ? part.map((s, i) => studentRow(s, start + i)).join("") : `<tr><td colspan="${isCandidates ? 6 : 5}" class="empty-cell">لا يوجد طلبة مختارون</td></tr>`;
    return `<div class="attendance-page"><table class="forms-print attendance-print"${pageIndex ? "" : ' id="attendance-printable"'}>
    <thead><tr><td>${header}
    </td></tr></thead>
    <tbody><tr><td>
      <div class="card attendance-roster"><h2>${rosterTitle}${range}</h2>
        <div class="tablewrap"><table>
          <thead><tr>${rosterHead}</tr></thead>
          <tbody>${rows}</tbody>
        </table></div>
      </div>
    </td></tr></tbody>
  </table></div>`;
  }).join("");
}

export async function printAttendanceSheetDirect(data) {
  await printMarkupInPopup(data.title || (data.kind === "candidates" ? "كشف طلاب مرشحين لفعالية" : "كشف حضور فعالية"), attendanceSheetMarkup(data));
}

async function renderAttendanceLog(root, onNew, onEdit, kind = "attendance") {
  const isCandidates = kind === "candidates";
  const allSheets = await listAttendanceSheets();
  const sheets = allSheets.filter((s) => (s.kind || "attendance") === kind);
  root.innerHTML = `<div class="card">
    <div class="card-head">
      <h2>${isCandidates ? "كشوف المرشحين المحفوظة" : "كشوف الحضور المحفوظة"} (${sheets.length})</h2>
      <button class="btn btn-primary" id="attendance-new-btn" type="button">${isCandidates ? "+ كشف مرشحين جديد" : "+ كشف حضور جديد"}</button>
    </div>
    ${sheets.length ? `<div class="tablewrap"><table>
        <thead><tr><th>العنوان</th><th>التاريخ</th><th>المكان</th><th>${isCandidates ? "عدد المرشحين" : "عدد المشاركين"}</th><th></th></tr></thead>
        <tbody>${sheets.map((s) => `
          <tr>
            <td>${esc(s.title)}</td>
            <td class="num">${esc(s.date) || "—"}</td>
            <td>${esc(s.location) || "—"}</td>
            <td class="num">${(s.students || []).length}</td>
            <td><div class="forms-actions"><button class="btn btn-ghost" data-edit="${esc(s.id)}" type="button">تعديل</button><button class="btn btn-ghost" data-print="${esc(s.id)}" type="button">طباعة</button><button class="btn btn-ghost forms-danger" data-remove="${esc(s.id)}" type="button">حذف</button></div></td>
          </tr>
        `).join("")}</tbody>
      </table></div>` : `<div class="empty">${isCandidates ? "لا توجد كشوف مرشحين محفوظة بعد" : "لا توجد كشوف حضور محفوظة بعد"}</div>`}
  </div>`;
  root.querySelector("#attendance-new-btn").addEventListener("click", onNew);
  root.querySelectorAll("[data-edit]").forEach((btn) => btn.addEventListener("click", () => onEdit(btn.dataset.edit)));
  root.querySelectorAll("[data-print]").forEach((btn) => btn.addEventListener("click", async () => {
    const sheet = sheets.find((s) => s.id === btn.dataset.print);
    const directory = new Map((await listTeachers()).filter((t) => t.name && t.phone).map((t) => [t.name.trim(), String(t.phone).trim()]));
    const teacherPhones = (sheet.teachers || []).map((name, i) => sheet.teacherPhones?.[i] || directory.get(String(name || "").trim()) || "");
    const day = sheet.day || (sheet.date ? new Intl.DateTimeFormat("ar-BH", { timeZone: "Asia/Bahrain", weekday: "long" }).format(new Date(sheet.date)) : "");
    await printAttendanceSheetDirect({ ...sheet, day, teachers: sheet.teachers || [], teacherPhones, students: sheet.students || [], kind });
  }));
  root.querySelectorAll("[data-remove]").forEach((btn) => btn.addEventListener("click", async () => {
    if (!await confirmDialog(isCandidates ? "حذف كشف المرشحين هذا نهائيًا؟" : "حذف كشف الحضور هذا نهائيًا؟")) return;
    await removeAttendanceSheet(btn.dataset.remove);
    await renderAttendanceLog(root, onNew, onEdit, kind);
  }));
}

// kind = "event": ملف الفعالية الموحّد (event-file-ui.js) يستخدم نفس المحرر
// لبيانات الفعالية واختيار المرشحين (بأعمدة كشف المرشحين)، ثم يفتح ملفها بعد
// الحفظ: onDone(id) يستقبل معرّف السجل المحفوظ.
export async function renderAttendanceEditor(root, sheetId, onDone, kind = "attendance") {
  const isEvent = kind === "event";
  const isCandidates = kind === "candidates" || isEvent;
  const [schoolOptions, teachers, existing] = await Promise.all([
    getFilterOptions(), listTeachers(), sheetId ? getAttendanceSheet(sheetId) : Promise.resolve(null),
  ]);
  if (sheetId && !existing) { notify(isCandidates ? "كشف المرشحين غير موجود" : "كشف الحضور غير موجود"); await onDone(); return; }
  const teacherNames = teachers.map((t) => t.name).filter(Boolean);
  const directoryPhone = new Map(teachers.filter((t) => t.name && t.phone).map((t) => [t.name.trim(), String(t.phone).trim()]));
  // صف لكل معلم مرافق (الاسم + الرقم). الكشوف القديمة بلا أرقام محفوظة تأخذ
  // الرقم من بيانات المعلمين تلقائيًا؛ يبقى صفّان على الأقل كما كان سابقًا.
  let teacherRows = (existing?.teachers || []).map((name, i) => ({
    name: String(name || ""),
    phone: String(existing?.teacherPhones?.[i] || directoryPhone.get(String(name || "").trim()) || ""),
  }));
  while (teacherRows.length < 2) teacherRows.push({ name: "", phone: "" });

  let mode = "section";
  // شعبة كاملة أو أكثر: كل شعبة مختارة تُحمَّل طلبتها مرة واحدة، والقائمة
  // بترتيب اختيار الشعب.
  let selectedSections = [];
  const rosterBySection = new Map();
  let sectionSelectedIds = new Set();
  const sectionRoster = () => selectedSections.flatMap((section) => rosterBySection.get(section) || []);
  let customStudents = existing?.students ? [...existing.students] : [];

  root.innerHTML = `<div class="card forms-card">
    <div class="card-head">
      <h2>${isEvent ? (sheetId ? "تعديل بيانات الفعالية والمرشحين" : "ملف فعالية جديد") : sheetId ? (isCandidates ? "تعديل كشف المرشحين" : "تعديل كشف الحضور") : (isCandidates ? "كشف طلاب مرشحين لفعالية جديد" : "كشف حضور فعالية جديد")}</h2>
      <button class="btn btn-ghost" type="button" id="attendance-back">${isEvent && sheetId ? "رجوع لملف الفعالية" : "رجوع للسجل"}</button>
    </div>
    <p class="hint">${isEvent ? "عبّئ بيانات الفعالية واختر الطلبة المرشحين، ثم احفظ لمتابعة موافقات أولياء الأمور وكشف الحضور من ملف الفعالية." : isCandidates ? "عبّئ بيانات الفعالية واختر الطلبة المرشحين، ثم احفظ الكشف أو اطبعه أو صدّره Word." : "عبّئ بيانات الفعالية واختر الطلبة المشاركين، ثم احفظ الكشف أو اطبعه أو صدّره Word."}</p>
    <form id="attendance-form" class="forms-grid">
      ${field("عنوان الفعالية", "title", "text", true, existing?.title || "", true)}
      ${field("مكان الفعالية", "location", "text", false, existing?.location || "")}
      ${field("التاريخ", "date", "date", true, existing?.date || today())}
      ${field("من الساعة", "startTime", "time", false, existing?.startTime || "")}
      ${field("إلى الساعة", "endTime", "time", false, existing?.endTime || "")}
      <div class="forms-field forms-wide">
        <span>المعلمون المرافقون</span>
        <div id="attendance-teachers"></div>
        <div><button class="btn btn-ghost" type="button" id="attendance-add-teacher">+ إضافة معلم مرافق</button></div>
      </div>
      <datalist id="attendance-teachers-list">${teacherNames.map((n) => `<option value="${esc(n)}"></option>`).join("")}</datalist>
      <div class="forms-field forms-wide">
        <span>اختيار الطلبة</span>
        <div class="chip-row" id="attendance-mode-chips">
          <div class="chip${mode === "section" ? " on" : ""}" data-mode="section">شعبة كاملة أو أكثر</div>
          <div class="chip${mode === "custom" ? " on" : ""}" data-mode="custom">طلاب من شعب مختلفة</div>
        </div>
      </div>
      <div id="attendance-picker" class="forms-wide"></div>
      <div id="attendance-students-preview" class="forms-wide"></div>
      <div class="forms-actions forms-wide">
        <button class="btn btn-primary" type="button" id="attendance-save">${isEvent ? "حفظ ومتابعة" : "حفظ الكشف"}</button>
        ${isEvent ? "" : `<button class="btn btn-ghost" type="button" id="attendance-print">طباعة</button>
        <button class="btn btn-ghost" type="button" id="attendance-word">تصدير Word</button>`}
      </div>
    </form>
  </div>`;

  root.querySelector("#attendance-back").addEventListener("click", () => onDone());

  const teachersRoot = root.querySelector("#attendance-teachers");
  const syncTeacherRows = () => {
    teacherRows = [...teachersRoot.querySelectorAll("[data-teacher-row]")].map((row) => ({
      name: row.querySelector("[data-role=name]").value.trim(),
      phone: row.querySelector("[data-role=phone]").value.trim(),
    }));
  };
  const renderTeacherRows = () => {
    teachersRoot.innerHTML = teacherRows.map((t, i) => `
      <div data-teacher-row style="display:flex; gap:8px; flex-wrap:wrap; align-items:center; margin-bottom:8px;">
        <strong style="min-width:150px; color:var(--ink-800);">${esc(accompanyingTeacherLabel(i))}</strong>
        <input data-role="name" list="attendance-teachers-list" autocomplete="off" placeholder="اسم المعلم" value="${esc(t.name)}" aria-label="${esc(accompanyingTeacherLabel(i))}" style="flex:2 1 200px;">
        <input data-role="phone" type="tel" dir="ltr" placeholder="رقم التواصل" value="${esc(t.phone)}" aria-label="رقم تواصل ${esc(accompanyingTeacherLabel(i))}" style="flex:1 1 130px;">
        ${i >= 2 ? '<button class="link-btn forms-danger" type="button" data-role="remove">حذف</button>' : ""}
      </div>`).join("");
    teachersRoot.querySelectorAll("[data-teacher-row]").forEach((row, i) => {
      const nameInput = row.querySelector("[data-role=name]");
      const phoneInput = row.querySelector("[data-role=phone]");
      // رقم المعلم يُعبّأ من بيانات المعلمين عند اختيار اسمه، ما لم يكتب
      // المستخدم رقمًا بنفسه (حينها لا يُستبدل).
      phoneInput.addEventListener("input", () => { delete phoneInput.dataset.auto; });
      nameInput.addEventListener("change", () => {
        const phone = directoryPhone.get(nameInput.value.trim());
        if (phone && (!phoneInput.value.trim() || phoneInput.dataset.auto)) { phoneInput.value = phone; phoneInput.dataset.auto = "1"; }
      });
      row.querySelector("[data-role=remove]")?.addEventListener("click", () => {
        syncTeacherRows(); teacherRows.splice(i, 1); renderTeacherRows();
      });
    });
  };
  renderTeacherRows();
  root.querySelector("#attendance-add-teacher").addEventListener("click", () => {
    syncTeacherRows(); teacherRows.push({ name: "", phone: "" }); renderTeacherRows();
    teachersRoot.querySelector("[data-teacher-row]:last-child [data-role=name]")?.focus();
  });

  const pickerRoot = root.querySelector("#attendance-picker");
  const previewRoot = root.querySelector("#attendance-students-preview");

  const currentStudents = () => (mode === "section" ? sectionRoster().filter((s) => sectionSelectedIds.has(s.id)) : customStudents);

  const renderPreview = () => {
    const list = currentStudents();
    const previewHead = isCandidates
      ? "<th>م</th><th>الرقم الأكاديمي</th><th>الرقم الشخصي</th><th>الاسم</th><th>الشعبة</th><th>أرقام التواصل</th>"
      : "<th>م</th><th>الرقم الأكاديمي</th><th>الاسم</th><th>الشعبة</th>";
    const previewRows = list.map((s, i) => isCandidates
      ? `<tr><td>${i + 1}</td><td>${esc(s.academicId || s.id)}</td><td>${esc(s.civilId) || "—"}</td><td>${esc(s.name)}</td><td>${esc(s.section) || "—"}</td><td>${[...new Set(s.phones || [])].slice(0, 3).map(esc).join(" · ") || "—"}</td></tr>`
      : `<tr><td>${i + 1}</td><td>${esc(s.academicId || s.id)}</td><td>${esc(s.name)}</td><td>${esc(s.section) || "—"}</td></tr>`).join("");
    previewRoot.innerHTML = list.length
      ? `<p class="hint">${isCandidates ? "عدد الطلبة المرشحين" : "عدد الطلبة المشاركين"}: ${list.length}</p><div class="tablewrap"><table><thead><tr>${previewHead}</tr></thead><tbody>${previewRows}</tbody></table></div>`
      : '<div class="empty">لم يتم اختيار طلبة بعد</div>';
  };

  // طلبة كل شعبة مختارة بمجموعة مستقلة، كلهم محدَّدون افتراضيًا (الشعبة كاملة)،
  // ويقدر المرشد يلغي تحديد من يبي استبعادهم، أو يحدد/يلغي شعبة كاملة.
  const renderSectionRoster = () => {
    const rosterRoot = pickerRoot.querySelector("#attendance-section-roster");
    if (!rosterRoot) return;
    const roster = sectionRoster();
    rosterRoot.innerHTML = roster.length ? `
      <div class="forms-actions" style="margin:8px 0;">
        <button type="button" class="btn btn-ghost" id="attendance-select-all">تحديد الكل</button>
        <button type="button" class="btn btn-ghost" id="attendance-select-none">إلغاء تحديد الكل</button>
      </div>
      ${selectedSections.map((section) => {
        const list = rosterBySection.get(section) || [];
        const picked = list.filter((s) => sectionSelectedIds.has(s.id)).length;
        return `<div class="roster-section">
          <div class="roster-section-head"><strong>${esc(section)}</strong> <span class="hint">(${picked} من ${list.length})</span>
            <button type="button" class="link-btn" data-section-all="${esc(section)}">تحديد الشعبة</button>
            <button type="button" class="link-btn" data-section-none="${esc(section)}">إلغاء الشعبة</button>
          </div>
          ${list.length ? `<ul class="plain">${list.map((s) => `
            <li class="row-item">
              <label style="display:flex;align-items:center;gap:8px;cursor:pointer;width:100%;">
                <input type="checkbox" class="attendance-roster-checkbox" data-id="${esc(s.id)}" ${sectionSelectedIds.has(s.id) ? "checked" : ""}>
                <span>${esc(s.name)} <span class="hint">(${esc(s.academicId || s.id)})</span></span>
              </label>
            </li>`).join("")}</ul>` : '<p class="hint">لا يوجد طلبة بهذه الشعبة.</p>'}
        </div>`;
      }).join("")}
    ` : "";
    rosterRoot.querySelectorAll(".attendance-roster-checkbox").forEach((checkbox) => {
      checkbox.addEventListener("change", () => {
        if (checkbox.checked) sectionSelectedIds.add(checkbox.dataset.id); else sectionSelectedIds.delete(checkbox.dataset.id);
        renderSectionRoster();
        renderPreview();
      });
    });
    const setMany = (list, on) => { for (const s of list) { if (on) sectionSelectedIds.add(s.id); else sectionSelectedIds.delete(s.id); } renderSectionRoster(); renderPreview(); };
    rosterRoot.querySelector("#attendance-select-all")?.addEventListener("click", () => setMany(sectionRoster(), true));
    rosterRoot.querySelector("#attendance-select-none")?.addEventListener("click", () => setMany(sectionRoster(), false));
    rosterRoot.querySelectorAll("[data-section-all]").forEach((btn) => btn.addEventListener("click", () => setMany(rosterBySection.get(btn.dataset.sectionAll) || [], true)));
    rosterRoot.querySelectorAll("[data-section-none]").forEach((btn) => btn.addEventListener("click", () => setMany(rosterBySection.get(btn.dataset.sectionNone) || [], false)));
  };

  // اختيار شعبة أو أكثر من شارات الشعب (مجمّعة حسب المستوى).
  const mountSectionPicker = () => {
    const byLevel = new Map();
    for (const section of schoolOptions.sections) {
      const level = levelOfSection(section) || "غير محدد";
      if (!byLevel.has(level)) byLevel.set(level, []);
      byLevel.get(level).push(section);
    }
    pickerRoot.innerHTML = `<div class="forms-field forms-wide"><span>الشعب — اختر شعبة أو أكثر <span class="hint" id="attendance-sections-count">${selectedSections.length ? `(${selectedSections.length} مختارة)` : ""}</span></span>
      ${[...byLevel.entries()].map(([level, list]) => `<div class="visits-level"><div class="visits-level-head">المستوى ${esc(level)}</div>
        <div class="visits-grid">${list.map((section) => `<label class="visits-chip"><input type="checkbox" data-pick-section="${esc(section)}" ${selectedSections.includes(section) ? "checked" : ""}> ${esc(section)}</label>`).join("")}</div></div>`).join("")}
    </div><div id="attendance-section-roster" class="forms-wide"></div>`;
    pickerRoot.querySelectorAll("[data-pick-section]").forEach((box) => box.addEventListener("change", async () => {
      const section = box.dataset.pickSection;
      if (box.checked) {
        box.disabled = true;
        try {
          if (!rosterBySection.has(section)) rosterBySection.set(section, await listStudentsForSection(section));
          if (!selectedSections.includes(section)) selectedSections.push(section);
          for (const s of rosterBySection.get(section)) sectionSelectedIds.add(s.id);
        } catch (error) { box.checked = false; notify(error.message || "تعذر تحميل طلبة الشعبة"); }
        box.disabled = false;
      } else {
        selectedSections = selectedSections.filter((x) => x !== section);
        for (const s of rosterBySection.get(section) || []) sectionSelectedIds.delete(s.id);
      }
      pickerRoot.querySelector("#attendance-sections-count").textContent = selectedSections.length ? `(${selectedSections.length} مختارة)` : "";
      renderSectionRoster();
      renderPreview();
    }));
    renderSectionRoster();
  };
  const mountCustomPicker = () => {
    pickerRoot.innerHTML = `<div id="attendance-custom-picker"></div>`;
    mountStudentPicker(pickerRoot.querySelector("#attendance-custom-picker"), {
      multi: true,
      placeholder: "أضف طالبًا... ابحث بالاسم أو الرقم الأكاديمي",
      initial: customStudents,
      onChange(students) { customStudents = students; renderPreview(); },
    });
  };

  const setMode = (newMode) => {
    mode = newMode;
    root.querySelectorAll("#attendance-mode-chips .chip").forEach((chip) => chip.classList.toggle("on", chip.dataset.mode === mode));
    if (mode === "section") mountSectionPicker(); else mountCustomPicker();
    renderPreview();
  };
  // تعديل كشف محفوظ سلفًا يبدأ بوضع "طلاب من شعب مختلفة" مع تحميل نفس
  // قائمته المحفوظة كشارات جاهزة — بغض النظر عن الوضع الأصلي وقت الإنشاء،
  // فالقائمة النهائية المحفوظة هي نفسها بكل الأحوال.
  setMode(existing ? "custom" : "section");

  root.querySelectorAll("#attendance-mode-chips .chip").forEach((chip) => {
    chip.addEventListener("click", () => setMode(chip.dataset.mode));
  });

  const buildData = () => {
    syncTeacherRows();
    const filledTeachers = teacherRows.filter((t) => t.name || t.phone);
    const values = Object.fromEntries(new FormData(root.querySelector("#attendance-form")).entries());
    const students = currentStudents();
    const day = values.date ? new Intl.DateTimeFormat("ar-BH", { timeZone: "Asia/Bahrain", weekday: "long" }).format(new Date(values.date)) : "";
    return {
      title: (values.title || "").trim(),
      location: (values.location || "").trim(),
      date: values.date || "",
      day,
      startTime: values.startTime || "",
      endTime: values.endTime || "",
      teachers: filledTeachers.map((t) => t.name),
      teacherPhones: filledTeachers.map((t) => t.phone),
      students,
      kind,
    };
  };

  const validate = (data) => {
    if (!data.title) { notify("اكتب عنوان الفعالية أولًا"); return false; }
    if (!data.students.length) { notify(isCandidates ? "اختر الطلبة المرشحين أولًا" : "اختر الطلبة المشاركين أولًا"); return false; }
    return true;
  };

  root.querySelector("#attendance-save").addEventListener("click", async (event) => {
    const data = buildData();
    if (!validate(data)) return;
    const button = event.currentTarget; const original = button.textContent; button.disabled = true; button.textContent = "جارٍ الحفظ…";
    try {
      let saved;
      if (sheetId) { saved = await updateAttendanceSheet(sheetId, data); notify("تم حفظ التعديلات"); }
      else { saved = await createAttendanceSheet(data); notify(isEvent ? "تم إنشاء ملف الفعالية" : isCandidates ? "تم حفظ كشف المرشحين" : "تم حفظ كشف الحضور"); }
      await onDone(saved?.id);
    } catch (error) { notify(error.message || "تعذر حفظ الكشف"); }
    finally { button.disabled = false; button.textContent = original; }
  });

  root.querySelector("#attendance-word")?.addEventListener("click", () => {
    const data = buildData();
    if (!validate(data)) return;
    const html = buildAttendanceSheetReportHtml(data, new Date().toLocaleString("ar-BH"));
    downloadAsWordDoc(data.title, html, `${isCandidates ? "كشف-مرشحين" : "كشف-حضور"}-${data.title}-${data.date || today()}`.replace(/[\\/:*?"<>|]/g, "-"));
  });

  root.querySelector("#attendance-print")?.addEventListener("click", async () => {
    const data = buildData();
    if (!validate(data)) return;
    await printAttendanceSheetDirect(data);
  });
}

async function renderAttendanceSheet(root, kind = "attendance") {
  const showLog = () => renderAttendanceLog(root, () => showEditor(null), (id) => showEditor(id), kind);
  const showEditor = (id) => renderAttendanceEditor(root, id, showLog, kind);
  await showLog();
}

// options.formId يفتح استمارة محدَّدة مباشرة من سجل الاستمارات (قادم من
// رابط "فتح ملف الطالب" المعاكس بملف الطالب) بدل هبوط المرشد على تبويب
// "استمارة جديدة" ليتنقل بنفسه لسجل الاستمارات ويبحث عن نفس الاستمارة.
// بيانات المعلمين شاشة مستقلة بالقائمة الجانبية ("المعلمين") بدل تبويب داخل
// الاستمارات والسجلات.
export async function mountTeachersView(container, options = {}) {
  container.innerHTML = `<div class="topbar"><div><h1>المعلمين</h1><div class="sub">بيانات المعلمين وصورهم وأرقام تواصلهم — تُستخدم أيضًا لتعبئة المعلمين المرافقين بكشوف الفعاليات</div></div></div><div class="tabs" role="tablist"><button class="tab" data-tab="list">بيانات المعلمين</button><button class="tab" data-tab="photos">صور البطاقات</button></div><div id="teachers-content"><div class="empty" role="status">جارٍ تحميل البيانات…</div></div>`;
  const content = container.querySelector("#teachers-content");
  const show = async (tab) => {
    container.querySelectorAll(".tab").forEach((button) => button.classList.toggle("active", button.dataset.tab === tab));
    content.innerHTML = '<div class="empty" role="status">جارٍ تحميل البيانات…</div>';
    try {
      if (tab === "photos") await (await import("./teacher-photo-review.js?v=2026-12-21-skip-no-photo-1")).renderTeacherPhotoReview(content);
      else await renderTeachers(content);
    } catch (error) {
      console.error("تعذر تحميل بيانات المعلمين", error);
      content.innerHTML = '<div class="card"><div class="empty" role="alert">تعذر تحميل البيانات من الخادم.<br><button class="btn btn-primary" id="teachers-retry" style="margin-top:12px;">إعادة المحاولة</button></div></div>';
      content.querySelector("#teachers-retry")?.addEventListener("click", () => show(tab));
    }
  };
  container.querySelectorAll(".tab").forEach((button) => button.addEventListener("click", () => show(button.dataset.tab)));
  await show(options.tab === "photos" ? "photos" : "list");
}

// الشاشة نفسها تخدم أربعة عناصر بالقائمة (section): الاستمارات، الفعاليات،
// الشهادات، والانضباط السلوكي — كل عنصر يعرض تبويباته فقط بدل ٩ تبويبات
// مخلوطة في شاشة وحدة.
const FORM_SECTIONS = {
  forms: {
    title: "الاستمارات والسجلات",
    sub: "إحالات القسم، طلبات تغيير الشعب، موافقات أولياء الأمور، واستمارة المهام الرسمية",
    tabs: [["log", "سجل الاستمارات"], ["new", "استمارة جديدة"], ["official-task", "المهام الرسمية"]],
  },
  events: {
    title: "الفعاليات",
    sub: "استمارات اعتماد الفعاليات، ملفات الفعاليات وموافقات أولياء الأمور، وكشوف الحضور والطلاب المرشحين",
    tabs: [["approval", "استمارة اعتماد فعالية"], ["events", "ملفات الفعاليات"], ["attendance", "كشف حضور فعالية"], ["candidates", "كشف طلاب مرشحين لفعالية"]],
  },
  certificates: {
    title: "الشهادات",
    sub: "قوالب شهادات القسم والمتفوقين والمعلمين، وسجل الشهادات المطبوعة",
    tabs: [["certificates", "الشهادات"]],
  },
  discipline: {
    title: "الانضباط السلوكي",
    sub: "سياسات المدرسة في الانضباط الطلابي وتعهدات الطلبة بالالتزام بها",
    tabs: [["policies", "سياسات الانضباط"], ["pledges", "تعهد الانضباط"]],
  },
};
const TAB_SECTION = Object.fromEntries(Object.entries(FORM_SECTIONS).flatMap(([key, sec]) => sec.tabs.map(([tab]) => [tab, key])));

export async function mountFormsView(container, options = {}) {
  const onGoto = options.onGoto;
  const sectionKey = FORM_SECTIONS[options.section] ? options.section : (TAB_SECTION[options.tab] || "forms");
  const section = FORM_SECTIONS[sectionKey];
  const tabsHtml = section.tabs.length > 1
    ? `<div class="tabs" role="tablist">${section.tabs.map(([key, label]) => `<button class="tab" data-tab="${key}">${label}</button>`).join("")}</div>`
    : "";
  container.innerHTML = `<div class="topbar"><div><h1>${section.title}</h1><div class="sub">${section.sub}</div></div></div>${tabsHtml}<div id="forms-content"></div>`;
  const content = container.querySelector("#forms-content");
  async function show(tab) {
    container.querySelectorAll(".tab").forEach((button) => button.classList.toggle("active", button.dataset.tab === tab));
    content.innerHTML = '<div class="empty" role="status">جارٍ تحميل البيانات…</div>';
    try {
      if (tab === "new") await renderCreate(content, show);
      else if (tab === "log") {
        const back = () => show("log");
        const openDetail = (id) => renderDetail(content, id, back, onGoto);
        const openEdit = (id) => renderEdit(content, id, back, openDetail);
        await renderLog(content, openDetail, openEdit);
      }
      else if (tab === "events") await renderEventFiles(content, { renderEditor: renderAttendanceEditor, printSheet: printAttendanceSheetDirect });
      else if (tab === "attendance") await renderAttendanceSheet(content, "attendance");
      else if (tab === "candidates") await renderAttendanceSheet(content, "candidates");
      else if (tab === "certificates") await renderCertificates(content, { openId: options.certificateId });
      else if (tab === "pledges") await renderPledges(content);
      else if (tab === "official-task") await renderOfficialTask(content);
      else if (tab === "policies") {
        renderPoliciesReference(content, {});
        content.querySelector(".topbar")?.remove();
      }
      else await renderEventApprovals(content);
    } catch (error) {
      console.error("تعذر تحميل قسم الاستمارات", error);
      content.innerHTML = `<div class="card"><div class="empty" role="alert">تعذر تحميل البيانات من الخادم. تأكد من تطبيق تحديث قاعدة البيانات ثم حاول مجددًا.<br><button class="btn btn-primary" id="forms-retry" style="margin-top:12px;">إعادة المحاولة</button></div></div>`;
      content.querySelector("#forms-retry")?.addEventListener("click", () => show(tab));
    }
  }
  container.querySelectorAll(".tab").forEach((button) => button.addEventListener("click", () => show(button.dataset.tab)));
  if (options.formId) {
    container.querySelectorAll(".tab").forEach((button) => button.classList.toggle("active", button.dataset.tab === "log"));
    content.innerHTML = '<div class="empty" role="status">جارٍ تحميل البيانات…</div>';
    await renderDetail(content, options.formId, () => show("log"), onGoto);
  } else {
    const tab = section.tabs.some(([key]) => key === options.tab) ? options.tab : section.tabs[0][0];
    await show(tab);
  }
}
