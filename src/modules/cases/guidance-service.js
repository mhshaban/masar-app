import { list as listAll, listWhere, get, save, remove } from "../../services/cloud-runtime.js";
import { computeStudentGradeSummaries } from "../grades/grade-flags-service.js?v=2026-09-14-cumulative-average-fix-1";

export const CASE_CATEGORIES = ["أكاديمية", "سلوكية", "اجتماعية", "نفسية"];

export async function listCases() {
  const cases = await listAll("guidanceCases");
  return cases.sort((a, b) => (b.openedDate || "").localeCompare(a.openedDate || ""));
}

// كل الحالات (مفتوحة ومُغلقة) لطالب معيّن — يستخدمها ملف الطالب الشامل.
export async function listCasesForStudent(studentId) {
  const cases = await listWhere("guidanceCases", "studentId", String(studentId));
  return cases.sort((a, b) => (b.openedDate || "").localeCompare(a.openedDate || ""));
}

export async function getCase(id) {
  return get("guidanceCases", id);
}

export async function createCase({ studentId, studentName, category, title, notes, source, policyNo }) {
  if (!studentId) throw new Error("يجب اختيار الطالب أولًا");
  return save("guidanceCases", {
    studentId: String(studentId),
    studentName: studentName || null,
    category: category || CASE_CATEGORIES[0],
    title: (title || "").trim(),
    status: "open",
    openedDate: new Date().toISOString().slice(0, 10),
    closedDate: null,
    notes: notes || "",
    source: source || "manual",
    // البند المخالَف من سياسات الانضباط (للحالات السلوكية فقط).
    policyNo: category === "سلوكية" && policyNo ? Number(policyNo) : null,
  });
}

export async function updateCase(id, patch) {
  const current = await get("guidanceCases", id);
  if (!current) return null;
  const next = { ...current, ...patch };
  await save("guidanceCases", next);
  return next;
}

export async function closeCase(id) {
  return updateCase(id, { status: "closed", closedDate: new Date().toISOString().slice(0, 10) });
}

export async function reopenCase(id) {
  return updateCase(id, { status: "open", closedDate: null });
}

export async function removeCase(id) {
  const sessions = await listAll("caseSessions");
  for (const s of sessions.filter((s) => s.caseId === id)) {
    await remove("caseSessions", s.id);
  }
  return remove("guidanceCases", id);
}

export async function listAllCaseSessions() {
  return listAll("caseSessions");
}

export async function listSessions(caseId) {
  const sessions = await listAll("caseSessions");
  return sessions.filter((s) => s.caseId === caseId).sort((a, b) => (b.date || "").localeCompare(a.date || ""));
}

// إحصائية أعلى شاشة الجلسات والمقابلات: مجموع الجلسات المسجَّلة بكل الحالات
// (جلسات حالة محذوفة لا تُحسب).
export async function getCaseStats() {
  const [cases, sessions] = await Promise.all([listAll("guidanceCases"), listAll("caseSessions")]);
  const caseIds = new Set(cases.map((c) => c.id));
  return {
    sessionsCount: sessions.filter((s) => caseIds.has(s.caseId)).length,
    casesCount: cases.length,
    openCount: cases.filter((c) => c.status !== "closed").length,
  };
}

// absenceDate: عند تسجيل استلام عذر غياب — تاريخ الغياب نفسه، وتاريخ
// الجلسة = تاريخ تسليم العذر (يُقارنان بمهلة الأيام الثلاثة).
export async function addSession(caseId, { date, note, nextStep, absenceDate, withParent }) {
  if (!note || !note.trim()) throw new Error("ملاحظة الجلسة مطلوبة");
  const sessionDate = date || new Date().toISOString().slice(0, 10);
  if (absenceDate && absenceDate > sessionDate) throw new Error("تاريخ الغياب بعد تاريخ تسليم العذر");
  return save("caseSessions", {
    caseId,
    date: sessionDate,
    note: note.trim(),
    nextStep: nextStep ? nextStep.trim() : null,
    ...(absenceDate ? { absenceDate } : {}),
    ...(withParent ? { withParent: true } : {}),
  });
}

export async function removeSession(id) {
  return remove("caseSessions", id);
}

export async function listCaseStudentIds() {
  const cases = await listAll("guidanceCases");
  return new Set(cases.filter((c) => c.status !== "closed").map((c) => c.studentId));
}

// Students flagged by their grades who don't already have an open case —
// the whole point of connecting grades to guidance is that this list needs
// no separate data entry, it falls out of grades already imported.
export async function listCandidates() {
  const [summaries, openIds] = await Promise.all([computeStudentGradeSummaries(), listCaseStudentIds()]);
  return summaries.filter((s) => !openIds.has(s.studentId));
}

// حالة مفتوحة بدون أي نشاط (جلسة متابعة، أو فتحها هي نفسها لو ما فيها
// جلسات بعد) خلال آخر staleDays يوم — تنسى بسهولة بين الشاشات لأنها لا
// تظهر بأي مكان إلا لو فتحت الحالة نفسها. lastActivity يُستخدم بدل openedDate
// وحدها لأن حالة قديمة بجلسات حديثة ليست متعثرة فعليًا.
export async function listStaleOpenCases(staleDays = 14) {
  const [cases, sessions] = await Promise.all([listAll("guidanceCases"), listAll("caseSessions")]);
  const lastSessionByCase = new Map();
  for (const s of sessions) {
    const prev = lastSessionByCase.get(s.caseId);
    if (!prev || (s.date || "") > prev) lastSessionByCase.set(s.caseId, s.date || "");
  }
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - staleDays);
  const cutoffStr = cutoff.toISOString().slice(0, 10);

  return cases
    .filter((c) => c.status !== "closed")
    .map((c) => ({ ...c, lastActivity: lastSessionByCase.get(c.id) || c.openedDate }))
    .filter((c) => (c.lastActivity || "") < cutoffStr)
    .sort((a, b) => (a.lastActivity || "").localeCompare(b.lastActivity || ""));
}
