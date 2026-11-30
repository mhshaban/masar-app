// تعهدات الالتزام بسياسات الانضباط — سجل واحد لكل طالب بجدول سجلات
// الفعاليات (attendanceSheets) بـkind = "pledge" (نفس نمط الشهادات وحملات
// الزيارة: لا جدول جديد، وتشمله النسخ الاحتياطية وسجل التدقيق). المعرّف ثابت
// لكل طالب فلا يتكرر تعهده.
import { listWhere } from "../../services/cloud-runtime.js";
import { createAttendanceSheet, updateAttendanceSheet, getAttendanceSheet } from "../forms/attendance-service.js";
import { PLEDGE_TITLE } from "./discipline-policies.js?v=2026-11-30-discipline-1";

export const PLEDGE_KIND = "pledge";
export const pledgeId = (studentId) => `pledge-${String(studentId)}`;

const clean = (v) => String(v ?? "").trim();

export async function listPledges() {
  return listWhere("attendanceSheets", "kind", PLEDGE_KIND);
}

export async function pledgesByStudent() {
  return new Map((await listPledges()).map((p) => [String(p.studentId), p]));
}

// يحفظ (أو يحدّث) تعهد الطالب. signedDate يُعبّأ تلقائيًا بتاريخ اليوم عند
// أول توقيع إن لم يُحدَّد، ويُفرَّغ إذا أُلغي التوقيعان معًا.
export async function savePledge(student, patch = {}) {
  if (!student?.id) throw new Error("اختر الطالب أولًا");
  const id = pledgeId(student.id);
  const current = await getAttendanceSheet(id);
  const merged = {
    kind: PLEDGE_KIND,
    title: PLEDGE_TITLE,
    studentId: String(student.id),
    studentName: clean(student.name ?? current?.studentName),
    section: clean(student.section ?? current?.section),
    academicId: clean(student.academicId ?? current?.academicId),
    guardianName: clean(patch.guardianName ?? current?.guardianName),
    studentSigned: !!(patch.studentSigned ?? current?.studentSigned),
    guardianSigned: !!(patch.guardianSigned ?? current?.guardianSigned),
    printedDate: clean(patch.printedDate ?? current?.printedDate),
  };
  const anySigned = merged.studentSigned || merged.guardianSigned;
  merged.signedDate = anySigned ? clean(patch.signedDate ?? current?.signedDate) || new Date().toISOString().slice(0, 10) : "";
  merged.date = merged.signedDate || merged.printedDate || current?.date || new Date().toISOString().slice(0, 10);
  return current ? updateAttendanceSheet(id, merged) : createAttendanceSheet({ id, ...merged });
}

export function pledgeStatus(p) {
  if (p?.studentSigned && p?.guardianSigned) return "signed";
  if (p?.studentSigned || p?.guardianSigned) return "partial";
  return "unsigned";
}
