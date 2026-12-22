import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildFollowUpReportHtml, buildFollowUpPrintHtml, followUpSummaryPoints, buildAgendaReportHtml, buildGuidanceCasesReportHtml, buildSupportPlansReportHtml,
  buildDepartmentFormReportHtml, buildStudentProfileReportHtml, buildAttendanceSheetReportHtml, accompanyingTeachersTableHtml,
} from "../src/services/report-builders.js";

test("buildDepartmentFormReportHtml exports student data, form content, and feedback", () => {
  const html = buildDepartmentFormReportHtml({
    id: "f-1", title: "تحويل إلى قسم التسجيل", createdDate: "2026-09-01", status: "completed",
    createdAt: "2026-09-01T08:00:00+03:00", createdByName: "مرشد تجريبي",
    updatedAt: "2026-09-02T09:30:00+03:00", updatedByName: "مدير تجريبي",
    student: { name: "طالب تجريبي", academicId: "2026001", civilId: "123", level: "الثاني", section: "201", track: "علمي" },
    fields: { reason: "تحديث البيانات", requestedAction: "مراجعة الملف" },
    feedbackDate: "2026-09-02", feedback: "تم تحديث السجل",
  }, "2026-09-03");
  assert.match(html, /طالب تجريبي/);
  assert.match(html, /تحديث البيانات/);
  assert.match(html, /تم تحديث السجل/);
  assert.match(html, /مكتملة/);
  assert.match(html, /تم الإدخال بواسطة/);
  assert.match(html, /مرشد تجريبي/);
  assert.match(html, /آخر تعديل بواسطة/);
  assert.match(html, /مدير تجريبي/);
});

test("buildDepartmentFormReportHtml prints a completed guardian-consent form without the request date or specialization fields, with the acknowledgment laid out as proper label/value rows", () => {
  const html = buildDepartmentFormReportHtml({
    title: "موافقة على مشاركة", kind: "consent", createdDate: "2026-09-01", status: "completed",
    student: { name: "طالب تجريبي", academicId: "2026001", specializationPreference: "علمي", minSpecializationThreshold: 80 },
    fields: {
      guardianName: "ولي الأمر", address: "المنامة", subject: "زيارة ميدانية", consentText: "نص الموافقة",
      guardianResponse: "approved", guardianPersonalNo: "999", guardianPhone: "3600", responseDate: "2026-09-02", signature: "توقيع",
    },
  }, "2026-09-03");
  assert.doesNotMatch(html, /تاريخ الطلب/);
  assert.doesNotMatch(html, /رغبة التخصص/);
  assert.doesNotMatch(html, /الحد الأدنى للتخصص/);
  assert.match(html, /<th>الاسم<\/th><td>ولي الأمر<\/td><th>الرقم الشخصي<\/th><td>999<\/td>/);
  assert.match(html, /<th>التاريخ<\/th><td>2026-09-02<\/td><th>التوقيع<\/th><td>توقيع<\/td>/);
});

test("buildDepartmentFormReportHtml prints only the subject and consent text in the form-data section for a guardian-consent form still pending the guardian's response, but still prints a blank writable acknowledgment card for the guardian to fill and sign by hand", () => {
  const html = buildDepartmentFormReportHtml({
    title: "موافقة على مشاركة", kind: "consent", createdDate: "2026-09-01", status: "pending",
    student: { name: "طالب تجريبي" },
    fields: { subject: "زيارة ميدانية", consentText: "نص الموافقة" },
  }, "2026-09-03");
  assert.match(html, /زيارة ميدانية/);
  assert.match(html, /نص الموافقة/);
  // بطاقة الإقرار نفسها موجودة دومًا — هي الغرض من طباعة/تصدير الاستمارة
  // أصلًا (تسليمها لولي الأمر ليعبّئها بخط يده)، بحقول فارغة بانتظار الرد.
  assert.match(html, /إقرار ولي الأمر/);
  assert.match(html, /☐ موافق/);
  assert.match(html, /☐ غير موافق/);
  assert.match(html, /<th>الاسم<\/th><td>\.+<\/td><th>الرقم الشخصي<\/th><td>\.+<\/td>/);
});

test("buildDepartmentFormReportHtml attributes legacy forms to the department", () => {
  const html = buildDepartmentFormReportHtml({
    title: "استمارة قديمة", createdDate: "2026-08-01", kind: "referral",
    student: { name: "طالب" }, fields: { reason: "متابعة" },
  }, "2026-09-04");
  assert.match(html, /قسم الإرشاد الأكاديمي والتوجيه المهني/);
  assert.doesNotMatch(html, /سجل سابق/);
});

test("buildFollowUpReportHtml includes stats, per-section table, and item rows", () => {
  const bySection = new Map([
    ["S1", [{ no: 1, title: "بند أول", status: "done", totalParticipants: 15, summary: "تم بنجاح" }]],
  ]);
  const stats = {
    completionPct: 67, doneItems: 2, totalItems: 3, actionsExecuted: 3, totalParticipants: 25,
    sections: [{ section: "S1", done: 1, total: 1, completionPct: 100, participants: 15 }],
  };

  const html = buildFollowUpReportHtml(bySection, stats, "2026-08-01");
  assert.match(html, /تقرير المتابعة والإحصائيات/);
  assert.match(html, /67٪/);
  assert.match(html, /بند أول/);
  assert.match(html, /تم بنجاح/);
  assert.match(html, /2026-08-01/);
});

test("buildFollowUpReportHtml escapes untrusted text in item titles", () => {
  const bySection = new Map([["S1", [{ no: 1, title: "<script>alert(1)</script>", status: "done", totalParticipants: 0, summary: "" }]]]);
  const stats = { completionPct: 0, doneItems: 0, totalItems: 1, actionsExecuted: 0, totalParticipants: 0, sections: [] };
  const html = buildFollowUpReportHtml(bySection, stats, "x");
  assert.ok(!html.includes("<script>"));
  assert.match(html, /&lt;script&gt;/);
});

test("buildAgendaReportHtml renders one row per entry with Arabic status labels", () => {
  const entries = [
    { pillar: "القيادة", project_title: "م", action: "إجراء أول", progress: { status: "done", participantsCount: 20, proofNote: "حضور", effectivenessReport: "فعّال جدًا" } },
    { pillar: "القيادة", project_title: "م", action: "إجراء ثانٍ", progress: { status: "not_started", participantsCount: null, proofNote: null, effectivenessReport: null } },
  ];
  const html = buildAgendaReportHtml(entries, "2026-08-01");
  assert.match(html, /إجراء أول/);
  assert.match(html, /تم/);
  assert.match(html, /فعّال جدًا/);
  assert.match(html, /لم يبدأ/);
  assert.equal((html.match(/<tr>/g) || []).length, 3); // header + 2 rows
});

test("buildAgendaReportHtml renders the target category, execution date range, and participating departments columns", () => {
  const entries = [
    {
      pillar: "القيادة", project_title: "م", action: "إجراء", target: "طلاب المدرسة", follower: "الإعلام المدرسي والقيادة",
      periodStart: "2026-09-06", periodEnd: "2026-09-17", progress: { status: "not_started" },
    },
  ];
  const html = buildAgendaReportHtml(entries, "2026-08-01");
  assert.match(html, /طلاب المدرسة/);
  assert.match(html, /الإعلام المدرسي والقيادة/);
  assert.match(html, /٦ سبتمبر ٢٠٢٦ - ١٧ سبتمبر ٢٠٢٦/);
});

test("buildAgendaReportHtml groups entries by pillar (in the fixed order) then by project, ordered by the project's explicit `order` — not by their arbitrary order of appearance in `entries`", () => {
  const entries = [
    { pillar: "التطور الشخصي", projectId: "p-tt", project_title: "برنامج ب", projectOrder: 1, action: "إجراء التطور", progress: { status: "not_started" } },
    { pillar: "الانجاز الاكاديمي", projectId: "p-later", project_title: "برنامج متأخر", projectOrder: 2, action: "إجراء متأخر", progress: { status: "not_started" } },
    { pillar: "الانجاز الاكاديمي", projectId: "p-first", project_title: "برنامج أول", projectOrder: 1, action: "إجراء أول", progress: { status: "not_started" } },
  ];
  const html = buildAgendaReportHtml(entries, "2026-08-01");
  const pillarPos = html.indexOf("المحور: الانجاز الاكاديمي");
  const pillarPos2 = html.indexOf("المحور: التطور الشخصي");
  assert.ok(pillarPos !== -1 && pillarPos2 !== -1 && pillarPos < pillarPos2, "الانجاز الاكاديمي must come before التطور الشخصي, per the fixed pillar order");
  const firstPos = html.indexOf("برنامج أول");
  const laterPos = html.indexOf("برنامج متأخر");
  assert.ok(firstPos !== -1 && laterPos !== -1 && firstPos < laterPos, "برنامج أول (order 1) must come before برنامج متأخر (order 2)");
});

test("buildGuidanceCasesReportHtml lists each case's sessions in a table, or a placeholder row when empty", () => {
  const cases = [
    { studentName: "طالب أول", category: "أكاديمية", status: "open", title: "متابعة", sessions: [{ date: "2026-01-01", note: "جلسة أولى", nextStep: "متابعة" }] },
    { studentName: "طالب ثاني", category: "سلوكية", status: "closed", title: "", sessions: [] },
  ];
  const html = buildGuidanceCasesReportHtml(cases, "2026-08-01");
  assert.match(html, /طالب أول/);
  assert.match(html, /جلسة أولى/);
  assert.match(html, /طالب ثاني/);
  assert.match(html, /مُغلقة/);
  assert.match(html, /لا توجد جلسات مسجَّلة/);
});

test("buildSupportPlansReportHtml lists each plan's actions with Arabic status labels", () => {
  const plans = [
    { studentName: "طالب", domain: "الرياضيات", status: "active", goal: "تحسين المعدل", actions: [{ action: "جلسة تقوية", dueDate: "2026-09-01", status: "ongoing" }] },
  ];
  const html = buildSupportPlansReportHtml(plans, "2026-08-01");
  assert.match(html, /الرياضيات/);
  assert.match(html, /نشطة/);
  assert.match(html, /جلسة تقوية/);
  assert.match(html, /قيد التنفيذ/);
});

test("buildStudentProfileReportHtml includes every section with real data", () => {
  const data = {
    student: {
      name: "أحمد سالم", academicId: "2026001", civilId: "123456", level: "الثالث", section: "أ١",
      department: "الحاسب", track: "الصناعي", phones: ["36000000"], email: "a@x.com", transport: "حافلة",
      counselor: { name: "مرشد الشعبة", phone: "36111111" }, notes: "طالب متعاون",
      prepSchoolResults: { school: "مدرسة الرفاع الإعدادية للبنين", science: 100, math: 95, arabic: 90, english: 92, average: 94.25 },
    },
    academicSummary: { finalCumulativeAverage: 88.5, subjects: [{ subject: "الرياضيات", pct: 75 }] },
    termTimeline: [{ term: "الفصل الأول", averagePct: 82, rating: "جيد جدًا" }],
    cases: [{ category: "أكاديمية", title: "متابعة معدل", status: "open", notes: "يحتاج متابعة", sessions: [{ date: "2026-01-01", note: "جلسة أولى", nextStep: "متابعة الأسبوع القادم" }] }],
    supportPlans: [{ domain: "الرياضيات", status: "active", goal: "رفع المعدل", actions: [{ action: "جلسة تقوية", dueDate: "2026-09-10", status: "not_started" }] }],
    careerSessions: [{ date: "2026-02-01", topic: "اختيار التخصص الجامعي", notes: "ميول هندسية", recommendation: "هندسة" }],
    pendingSubjects: [{ subjectCode: "ريض101" }],
    forms: [{ title: "طلب تغيير شعبة", createdDate: "2026-03-01", status: "pending" }],
  };
  const html = buildStudentProfileReportHtml(data, "2026-09-11");

  assert.match(html, /أحمد سالم/);
  assert.match(html, /2026001/);
  assert.match(html, /مدرسة الرفاع الإعدادية للبنين/);
  assert.match(html, /94\.25٪/);
  assert.match(html, /88\.50٪/);
  assert.match(html, /جيد جدًا/);
  assert.match(html, /متابعة معدل/);
  assert.match(html, /جلسة أولى/);
  assert.match(html, /مفتوحة/);
  assert.match(html, /رفع المعدل/);
  assert.match(html, /جلسة تقوية/);
  assert.match(html, /اختيار التخصص الجامعي/);
  assert.match(html, /هندسة/);
  assert.match(html, /ريض101/);
  assert.match(html, /طلب تغيير شعبة/);
  assert.match(html, /بانتظار الإجراء/);
});

test("buildStudentProfileReportHtml shows a clear placeholder for every empty section instead of an empty table", () => {
  const data = {
    student: { name: "طالب جديد" },
    academicSummary: { finalCumulativeAverage: null, subjects: [] },
    termTimeline: [],
    cases: [], supportPlans: [], careerSessions: [], pendingSubjects: [], forms: [],
  };
  const html = buildStudentProfileReportHtml(data, "2026-09-11");
  assert.match(html, /لا توجد معدلات فصلية رسمية بعد/);
  assert.match(html, /لا توجد حالات إرشادية/);
  assert.match(html, /لا توجد خطط دعم/);
  assert.match(html, /لا توجد جلسات توجيه مهني/);
  assert.match(html, /لا توجد مقررات معلَّقة/);
  assert.match(html, /لا توجد استمارات مرتبطة بهذا الطالب/);
});

test("buildAttendanceSheetReportHtml lists event info (including location and time range) and every selected student regardless of section", () => {
  const html = buildAttendanceSheetReportHtml({
    title: "زيارة ميدانية لمعرض التعليم العالي",
    location: "قاعة عيسى بن سلمان الثقافية",
    day: "الخميس",
    date: "2026-09-17",
    startTime: "09:00",
    endTime: "11:30",
    teachers: ["محمد أحمد", "سارة خالد"],
    students: [
      { academicId: "2026001", name: "طالب أول", section: "١تلم١" },
      { academicId: "2026002", name: "طالب ثاني", section: "٥كهر٢" },
    ],
  }, "2026-09-17 10:00");

  assert.match(html, /زيارة ميدانية لمعرض التعليم العالي/);
  assert.match(html, /قاعة عيسى بن سلمان الثقافية/);
  assert.match(html, /الخميس/);
  assert.match(html, /2026-09-17/);
  assert.match(html, /09:00 ص — 11:30 ص/);
  assert.match(html, /<td>محمد أحمد<\/td><td>—<\/td><td>سارة خالد<\/td><td>—<\/td>/);
  assert.match(html, />2</); // عدد الطلبة المشاركين
  assert.match(html, /طالب أول/);
  assert.match(html, /١تلم١/);
  assert.match(html, /طالب ثاني/);
  assert.match(html, /٥كهر٢/);
});

test("buildAttendanceSheetReportHtml formats a PM time and a single-sided range correctly", () => {
  const withBoth = buildAttendanceSheetReportHtml({ title: "ندوة", date: "2026-09-17", startTime: "13:15", endTime: "14:00", students: [] }, "2026-09-17");
  assert.match(withBoth, /01:15 م — 02:00 م/);

  const startOnly = buildAttendanceSheetReportHtml({ title: "ندوة", date: "2026-09-17", startTime: "13:15", students: [] }, "2026-09-17");
  assert.match(startOnly, /<th>الفترة<\/th><td>01:15 م<\/td>/);
});

test("buildAttendanceSheetReportHtml shows clear placeholders with no teachers, location, time, or students", () => {
  const html = buildAttendanceSheetReportHtml({ title: "", day: "", date: "", teachers: ["", ""], students: [] }, "2026-09-17");
  assert.match(html, /كشف حضور فعالية/);
  assert.match(html, /لا يوجد طلبة مختارون/);
  assert.doesNotMatch(html, /المعلمون المرافقون/);
  assert.match(html, /<th>مكان الفعالية<\/th><td>—<\/td><th>الفترة<\/th><td>—<\/td>/);
});

test('buildAttendanceSheetReportHtml with kind "candidates" adds civil ID and phone columns instead of a signature column', () => {
  const html = buildAttendanceSheetReportHtml({
    title: "معرض عالم المهن",
    date: "2026-09-17",
    kind: "candidates",
    students: [
      { academicId: "2026001", civilId: "990101234", name: "طالب أول", section: "١تلم١", phones: ["36000001", "36000002"] },
    ],
  }, "2026-09-17");

  assert.match(html, /قائمة الطلبة المرشحين/);
  assert.match(html, /<th>الرقم الشخصي<\/th>/);
  assert.match(html, /<th>أرقام التواصل<\/th>/);
  assert.doesNotMatch(html, /<th>التوقيع<\/th>/);
  assert.match(html, /990101234/);
  assert.match(html, /36000001 · 36000002/);
  assert.match(html, /عدد الطلبة المرشحين/);
});

test('buildAttendanceSheetReportHtml with kind "candidates" falls back to a candidates-specific title and placeholders', () => {
  const html = buildAttendanceSheetReportHtml({ title: "", date: "", kind: "candidates", students: [] }, "2026-09-17");
  assert.match(html, /كشف طلاب مرشحين لفعالية/);
  assert.match(html, /لا يوجد طلبة مختارون/);
});

test("buildAttendanceSheetReportHtml lists the accompanying teachers in their own table (name and phone, no ordinals) after the event data", () => {
  const html = buildAttendanceSheetReportHtml({
    title: "ورشة", date: "2026-10-18",
    teachers: ["محمد حسن شعبان", "", "حسن حبيب حسن"],
    teacherPhones: ["33445566", "", ""],
    students: [{ academicId: "1", name: "طالب" }],
  }, "2026-10-12");
  assert.match(html, /<h2>المعلمون المرافقون<\/h2><table class="teachers-table">/);
  assert.match(html, /<td>محمد حسن شعبان<\/td><td><span dir="ltr">33445566<\/span><\/td><td>حسن حبيب حسن<\/td><td>—<\/td>/);
  assert.doesNotMatch(html, /المعلم المرافق الأول/);
  assert.ok(html.indexOf("عدد الطلبة المشاركين") < html.indexOf("المعلمون المرافقون"));
});

test("accompanyingTeachersTableHtml shows two teachers per row (padding an odd last row), one column pair for a single teacher, nothing for none", () => {
  const three = accompanyingTeachersTableHtml({ teachers: ["أ", "ب", "ج"], teacherPhones: ["111", "", "333"] });
  assert.match(three, /<thead><tr><th>اسم المعلم<\/th><th>رقم التواصل<\/th><th>اسم المعلم<\/th><th>رقم التواصل<\/th><\/tr><\/thead>/);
  assert.match(three, /<tr><td>أ<\/td><td><span dir="ltr">111<\/span><\/td><td>ب<\/td><td>—<\/td><\/tr><tr><td>ج<\/td><td><span dir="ltr">333<\/span><\/td><td><\/td><td><\/td><\/tr>/);
  const one = accompanyingTeachersTableHtml({ teachers: ["أ"], teacherPhones: ["111"] });
  assert.match(one, /<thead><tr><th>اسم المعلم<\/th><th>رقم التواصل<\/th><\/tr><\/thead><tbody><tr><td>أ<\/td><td><span dir="ltr">111<\/span><\/td><\/tr><\/tbody>/);
  assert.equal(accompanyingTeachersTableHtml({ teachers: ["", " "], teacherPhones: [] }), "");
});

test("buildAttendanceSheetReportHtml shows at most 3 distinct contact numbers per candidate", () => {
  const html = buildAttendanceSheetReportHtml({
    title: "ورشة", kind: "candidates",
    students: [{ academicId: "1", name: "طالب", phones: ["111", "111", "222", "333", "444"] }],
  }, "2026-10-12");
  assert.match(html, /<td>111 · 222 · 333<\/td>/);
  assert.doesNotMatch(html, /444/);
});

test("followUpSummaryPoints lists one point per proof/action, splitting ' · ' joined files and dropping repeats", () => {
  const item = { linkedActions: [
    { action: "إجراء أ", progress: { proofNote: "ملف «تصنيف الطلاب» · ملف «نتائج الطلبة»" } },
    { action: "إجراء ب", progress: { proofNote: "ملف «تصنيف الطلاب»" } },
    { action: "إجراء ج", progress: {} },
  ] };
  assert.deepEqual(followUpSummaryPoints(item), ["ملف «تصنيف الطلاب»", "ملف «نتائج الطلبة»", "إجراء ج"]);
  assert.deepEqual(followUpSummaryPoints({ summary: "أ · ب" }), ["أ", "ب"]);
  assert.deepEqual(followUpSummaryPoints({}), []);
});

test("follow-up Word and print reports render each summary point as its own list item", () => {
  const bySection = new Map([["التحصيل", [{ no: 1, title: "بند", status: "ongoing", totalParticipants: 5, linkedActions: [
    { action: "أ", progress: { proofNote: "ملف 1 · ملف 2" } },
  ] }]]]);
  const stats = { completionPct: 50, doneItems: 1, totalItems: 2, actionsExecuted: 3, totalParticipants: 5, sections: [] };
  for (const html of [buildFollowUpReportHtml(bySection, stats, "x"), buildFollowUpPrintHtml(bySection, stats, "x")]) {
    assert.match(html, /<ul class="followup-points"><li>ملف 1<\/li><li>ملف 2<\/li><\/ul>/);
  }
});

test("follow-up summary points split dated lines and drop the app name without touching «المسار»", () => {
  const item = { linkedActions: [
    { action: "أ", progress: { proofNote: "سجل الجلسات الفردية في تطبيق مسار\n2026-11-29: متابعة طلبة المسار الصناعي." } },
    { action: "ب", progress: { proofNote: "موافقات أولياء الأمور في سجل الاستمارات بمسار، وكشف الحضور" } },
    { action: "ج", progress: { proofNote: "سجل طلبات التحويل وتطبيق مسار" } },
  ] };
  assert.deepEqual(followUpSummaryPoints(item), [
    "سجل الجلسات الفردية",
    "2026-11-29: متابعة طلبة المسار الصناعي.",
    "موافقات أولياء الأمور في سجل الاستمارات، وكشف الحضور",
    "سجل طلبات التحويل وسجل القسم",
  ]);
});

test("follow-up print report lays each item out as a card with full-width summary and compact empty items", () => {
  const bySection = new Map([["التحصيل", [
    { no: 1, title: "بند منجز", status: "done", totalParticipants: 12, linkedActions: [{ action: "أ", progress: { proofNote: "2026-12-14: إرسال الجداول" } }] },
    { no: 2, title: "بند لم يبدأ", status: "not_started", totalParticipants: 0, linkedActions: [] },
  ]]]);
  const stats = { completionPct: 50, doneItems: 1, totalItems: 2, actionsExecuted: 1, totalParticipants: 12, sections: [] };
  const html = buildFollowUpPrintHtml(bySection, stats, "x");
  assert.doesNotMatch(html, /followup-items|<th>الملخص<\/th>/);
  assert.match(html, /<div class="fu-item">\s*<div class="fu-head">\s*<span class="fu-no">1<\/span>\s*<span class="fu-title">بند منجز<\/span>/);
  assert.match(html, /fu-status fu-status-done">تم<\/span><span class="fu-count">المستفيدون: <strong>12<\/strong>/);
  assert.match(html, /<li><span class="fu-date">14-12-2026<\/span> إرسال الجداول<\/li>/);
  assert.match(html, /<div class="fu-item fu-compact">[\s\S]*fu-status-not_started">لم يبدأ<\/span><\/span>\s*<\/div>\s*<\/div>/);
});
