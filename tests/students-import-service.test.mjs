import "./helpers/fake-cloud-backend.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { rowToStudent, parsePrepResultsRows, commitStudentsImport } from "../src/services/students-import-service.js";
import { list as listAll, count } from "../src/services/cloud-runtime.js";
import { ensureStudentsSeeded } from "../src/services/students-source.js";
import { updateStudent } from "../src/modules/students/students-service.js";

// A row with the exact column layout (by index) of the school's real
// كشف الطلاب sheet, pinned against the sheet's own header order, and its
// expected output pinned against the shape the old data/students.local.json
// seed produced. The personal values (names, IDs, emails, phones) are fake:
// this repository is public, so never paste a real student row here.
const REAL_ROW = [
  1, 1, 1, "990000011", "20259911", "سالم أحمد يوسف التجريبي", "SALEM AHMED YOUSIF ALTAJREEBI",
  "salem_a_test0011@moe.bh", "الأول", "٢تلم١", "تأسيسي", "الصناعي",
  39990011, 39990012, null, null, null,
  "الفترتان (الذهاب والعودة)", 806,
  "الفترة المسائية", "الفترة الصباحية", "الفترة الصباحية", "الفترة الصباحية", "الفترة الصباحية",
  "990000021@moe.bh", "يوسف علي حسن التجريبي", 39990021, "yousif.a.test@moe.bh", "الإلكترونيات ",
  "", "", null, null, null, 15, "002-2",
];

test("rowToStudent maps a real كشف الطلاب row to exactly the shape the app expects", () => {
  const student = rowToStudent(REAL_ROW, 0);
  assert.deepEqual(student, {
    id: "20259911",
    civilId: "990000011",
    academicId: "20259911",
    name: "سالم أحمد يوسف التجريبي",
    nameEn: "SALEM AHMED YOUSIF ALTAJREEBI",
    email: "salem_a_test0011@moe.bh",
    level: "الأول",
    section: "٢تلم١",
    department: "تأسيسي",
    track: "الصناعي",
    phones: ["39990011", "39990012"],
    transport: "الفترتان (الذهاب والعودة)",
    complexNumber: "806",
    weekSchedule: {
      sunday: "الفترة المسائية",
      monday: "الفترة الصباحية",
      tuesday: "الفترة الصباحية",
      wednesday: "الفترة الصباحية",
      thursday: "الفترة الصباحية",
    },
    counselor: {
      name: "يوسف علي حسن التجريبي",
      phone: "39990021",
      email: "yousif.a.test@moe.bh",
      department: "الإلكترونيات",
    },
    socialGuidance: null,
    supportNeeded: null,
    nonArabNationality: null,
    specializationPreference: null,
    minSpecializationThreshold: null,
    seatNumber: "15",
    committee: "002-2",
    prepSchoolResults: null,
  });
});

test("parsePrepResultsRows maps a real نتائج الاعدادي row to the shape merged onto the student record", () => {
  const rows = [
    ["الرقم الشخصي", "الرقم الاكاديمي", "الاسم", "المدرسة الإعدادية", "العلوم", "الرياضيات", "اللغة العربية", "اللغة الإنجليزية", "المعدل"],
    ["990000012", "20260001", " خليل محمد جاسم التجريبي", "مدرسة الرفاع الإعدادية للبنين", 100, 100, 99, 99, 99.85],
  ];
  const byAcademicId = parsePrepResultsRows(rows);
  assert.equal(byAcademicId.size, 1);
  assert.deepEqual(byAcademicId.get("20260001"), {
    school: "مدرسة الرفاع الإعدادية للبنين",
    science: 100, math: 100, arabic: 99, english: 99, average: 99.85,
  });
});

test("parsePrepResultsRows skips a row with no academic id and returns an empty map for a missing sheet or header", () => {
  assert.equal(parsePrepResultsRows([]).size, 0);
  assert.equal(parsePrepResultsRows([["عمود غير معروف"]]).size, 0);
  const rows = [
    ["الرقم الاكاديمي", "المعدل"],
    [null, 95],
    ["20260002", 88],
  ];
  const byAcademicId = parsePrepResultsRows(rows);
  assert.equal(byAcademicId.size, 1);
  assert.equal(byAcademicId.get("20260002").average, 88);
});

test("rowToStudent falls back to civilId, then a positional id, when academicId is missing", () => {
  const noAcademic = [...REAL_ROW];
  noAcademic[4] = null;
  assert.equal(rowToStudent(noAcademic, 0).id, "990000011");

  const neither = [...noAcademic];
  neither[3] = null;
  assert.equal(rowToStudent(neither, 4).id, "student-5");
});

test("commitStudentsImport replaces the whole roster (كشف الطلاب reissues in full each time)", async () => {
  await commitStudentsImport([
    { id: "20259911", academicId: "20259911", name: "طالب أول" },
    { id: "20254221", academicId: "20254221", name: "طالب ثاني" },
  ]);
  assert.equal(await count("students"), 2);

  await commitStudentsImport([
    { id: "20254222", academicId: "20254222", name: "طالب ثالث" },
  ]);
  const rows = await listAll("students");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].name, "طالب ثالث");
});

test("a new roster import preserves counselor notes for the same student", async () => {
  await commitStudentsImport([{ id: "20259911", academicId: "20259911", name: "طالب أول", notes: "متابعة أسبوعية" }]);
  await commitStudentsImport([{ id: "20259911", academicId: "20259911", name: "الاسم المحدّث" }]);
  const [student] = await listAll("students");
  assert.equal(student.name, "الاسم المحدّث");
  assert.equal(student.notes, "متابعة أسبوعية");
});

test("editing basic student data keeps the stable record id and stores notes", async () => {
  await commitStudentsImport([{ id: "20259911", academicId: "20259911", name: "طالب أول", level: "الأول" }]);
  const updated = await updateStudent("20259911", { name: "طالب محدّث", level: "الثاني", notes: "يحتاج متابعة" });
  assert.equal(updated.id, "20259911");
  assert.equal(updated.academicId, "20259911");
  assert.equal(updated.name, "طالب محدّث");
  assert.equal(updated.level, "الثاني");
  assert.equal(updated.notes, "يحتاج متابعة");
  assert.equal(await count("students"), 1);
});

test("commitStudentsImport handles an empty roster without throwing", async () => {
  await commitStudentsImport([{ id: "x", academicId: "x", name: "طالب" }]);
  await commitStudentsImport([]);
  assert.equal(await count("students"), 0);
});

test("a fresh import is picked up immediately, not stuck on a stale cached 'unavailable' result", async () => {
  await commitStudentsImport([]);
  // Establishes and caches the {available:false} result — this is exactly
  // what mountStudentsView's first render does when the roster is empty.
  const before = await ensureStudentsSeeded();
  assert.equal(before.available, false);

  await commitStudentsImport([{ id: "20259911", academicId: "20259911", name: "سالم أحمد يوسف التجريبي" }]);

  const after = await ensureStudentsSeeded();
  assert.equal(after.available, true, "roster status must reflect the import, not the cached pre-import state");
  assert.equal(after.count, 1);
});
