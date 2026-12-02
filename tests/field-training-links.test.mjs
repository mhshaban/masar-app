import "./helpers/fake-cloud-backend.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { clear, save, get } from "../src/services/cloud-runtime.js";
import { buildRegister, summarize, DOCS } from "../src/modules/field-training/field-training-service.js?v=2026-12-02-field-training-3";
import {
  buildCounselorAlerts, counselorAlertText, whatsappUrl, mailtoUrl, upsertAutoLine, AUTO_MARKER, buildPlanSync, toIsoDate,
  findPlanAction, syncPlanAndFollowUp, certificateEligible, buildTrainingCertificate, planSyncLine,
} from "../src/modules/field-training/field-training-links.js?v=2026-12-02-field-training-3";

const allDocs = Object.fromEntries(DOCS.map((d) => [d.key, { done: true }]));
const counselorA = { name: "مرشد أ", phone: "33334444", email: "a@x.bh" };
const students = [
  { id: "s1", name: "باسم", academicId: "1", section: "٥كهر١", level: "الثالث", counselor: counselorA },
  { id: "s2", name: "أحمد", academicId: "2", section: "٥كهر١", level: "الثالث", counselor: counselorA },
  { id: "s3", name: "جاسم", academicId: "3", section: "٥سار١", level: "الثالث", counselor: { name: "مرشد ب" } },
  { id: "s4", name: "حسن", academicId: "4", section: "٥سار١", level: "الثالث", counselor: { name: "مرشد ب" } },
];
const placements = [
  { id: "pl-s1", kind: "placement", studentId: "s1", organization: "GARMCO", docs: { passport: { done: true } }, history: [] },
  { id: "pl-s2", kind: "placement", studentId: "s2", organization: "BAPCO", orgConfirmed: false, docs: {}, history: [] },
  { id: "pl-s4", kind: "placement", studentId: "s4", organization: "ALBA", docs: allDocs, history: [] },
];
const register = buildRegister(students, placements);

beforeEach(async () => {
  for (const c of ["departmentPlanProjects", "actionProgress", "followUpItems"]) await clear(c);
});

test("buildCounselorAlerts groups missing docs by section counselor and skips complete students", () => {
  const groups = buildCounselorAlerts(register, students);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].name, "مرشد أ");
  assert.equal(groups[0].count, 2);
  assert.deepEqual(groups[0].sections.map((s) => s.students.map((x) => x.name)), [["أحمد", "باسم"]]);
  assert.equal(groups[0].sections[0].students[1].missing.length, DOCS.length - 1);
  assert.equal(groups[1].count, 1); // حسن مكتمل
  const text = counselorAlertText(groups[0], { batchName: "الدفعة الرابعة" });
  assert.match(text, /الأستاذ\/ مرشد أ/);
  assert.match(text, /شعبة ٥كهر١/);
  assert.match(text, /قسم الإرشاد الأكاديمي/);
  assert.doesNotMatch(text, /رئيس قسم/);
  assert.equal(whatsappUrl("3333 4444", "x"), "https://wa.me/97333334444?text=x");
  assert.equal(whatsappUrl("", "x"), "");
  assert.match(mailtoUrl("a@x.bh", "s", "b"), /^mailto:a%40x\.bh\?subject=s&body=b$/);
});

test("upsertAutoLine replaces only the marked line", () => {
  const line = `${AUTO_MARKER} جديد`;
  assert.equal(upsertAutoLine("", line), line);
  assert.equal(upsertAutoLine("ملاحظة", line), `ملاحظة\n${line}`);
  assert.equal(upsertAutoLine(`ملاحظة\n${AUTO_MARKER} قديم\nبعد`, line), `ملاحظة\n${line}\nبعد`);
  assert.equal(toIsoDate("15-4-2027"), "2027-04-15");
  assert.equal(toIsoDate("2027-4-5"), "2027-04-05");
});

test("buildPlanSync: ongoing before end date, done after, never lowers status or follow-up participants", () => {
  const summary = summarize(register);
  const settings = { batchName: "الدفعة الرابعة", from: "21-3-2027", to: "15-4-2027" };
  const before = buildPlanSync({ summary, settings, progress: { status: "not_started" }, followUp: { manualSummary: "نص", manualParticipants: "841" }, today: "2026-12-02" });
  assert.equal(before.progressPatch.status, "ongoing");
  assert.equal(before.progressPatch.participantsCount, 4);
  assert.equal(before.progressPatch.followUpItemId, "followup-13");
  assert.match(before.followUpPatch.manualSummary, /^نص\nالتدريب الميداني/);
  assert.equal(before.followUpPatch.manualStatus, "ongoing");
  assert.equal(before.followUpPatch.manualParticipants, undefined);
  assert.match(before.line, /وُزّع 3 من 4 طالبًا على 3 جهة تدريب \(2 بموافقة مؤكدة\)، واكتملت مستندات 1 طالبًا/);

  const after = buildPlanSync({ summary, settings, progress: { status: "ongoing", followUpItemId: "followup-9" }, followUp: null, today: "2027-04-20" });
  assert.equal(after.progressPatch.status, "done");
  assert.equal(after.progressPatch.completedDate, "2027-04-15");
  assert.equal(after.followUpItemId, "followup-9");

  const proofNote = upsertAutoLine("", planSyncLine(summary, settings));
  const same = buildPlanSync({ summary, settings, progress: { status: "done", proofNote, participantsCount: 4, followUpItemId: "followup-13", completedDate: "x" }, followUp: { manualStatus: "done", manualSummary: proofNote }, today: "2026-12-02" });
  assert.equal(same.progressPatch, null);
  assert.equal(same.followUpPatch, null);
});

test("syncPlanAndFollowUp finds the field-training action and updates both records, keeping other text", async () => {
  await save("departmentPlanProjects", { id: "p1", project_title: "أخرى", actions: [{ no: 1, action: "إجراء آخر" }] });
  await save("departmentPlanProjects", { id: "p2", project_title: "٤- بوابة المستقبل", actions: [{ no: 1, action: "تنفيذ برنامج التدريب الميداني (تكوين)" }] });
  await save("actionProgress", { id: "p2-a1", status: "ongoing", proofNote: "جلسات مهنية", followUpItemId: "followup-13", participantsCount: 450 });
  await save("followUpItems", { id: "followup-13", no: "13", manualStatus: "ongoing", manualSummary: "ملخص سابق", manualParticipants: "841" });
  assert.equal(findPlanAction([{ id: "p2", actions: [{ no: 1, action: "التدريب الميداني" }] }], {}).id, "p2-a1");
  const settings = { batchName: "الدفعة الرابعة", from: "21-3-2027", to: "15-4-2027" };
  const res = await syncPlanAndFollowUp({ summary: summarize(register), settings }, { today: "2026-12-02" });
  assert.equal(res.action.id, "p2-a1");
  assert.equal(res.changed, true);
  const progress = await get("actionProgress", "p2-a1");
  assert.match(progress.proofNote, /^جلسات مهنية\nالتدريب الميداني «تكوين» – متابعة آلية:/);
  assert.equal(progress.participantsCount, 4);
  const fu = await get("followUpItems", "followup-13");
  assert.match(fu.manualSummary, /^ملخص سابق\nالتدريب الميداني/);
  assert.equal(fu.manualParticipants, "841");
  const again = await syncPlanAndFollowUp({ summary: summarize(register), settings }, { today: "2026-12-02" });
  assert.equal(again.changed, false);
});

test("training certificates: only confirmed placements, company in the sub line", () => {
  const eligible = certificateEligible(register);
  assert.deepEqual(eligible.map((r) => r.name).sort(), ["باسم", "حسن"]);
  const rec = buildTrainingCertificate(eligible, { batchName: "الدفعة الرابعة", from: "21-3-2027", to: "15-4-2027" });
  assert.equal(rec.templateKey, "staff");
  assert.equal(rec.date, "2027-04-15");
  assert.match(rec.settings.body, /خلال الفترة من 21 مارس 2027 إلى 15 أبريل 2027م/);
  assert.equal(rec.recipients.length, 2);
  assert.equal(rec.recipients[0].title, "الطالب");
  assert.match(rec.recipients.find((r) => r.name === "باسم").sub, /شعبة ٥كهر١ \| جهة التدريب: GARMCO/);
});
