import test from "node:test";
import assert from "node:assert/strict";
import "./helpers/fake-cloud-backend.mjs";
import { COLLECTIONS } from "../src/core/config.js";
import { clear, bulkPut } from "../src/services/cloud-runtime.js";
import { DISCIPLINE_POLICIES, PLEDGE_TEXT, policyByNo, excuseDelay } from "../src/modules/discipline/discipline-policies.js";
import { pledgeSheetMarkup, policyActionsMarkup } from "../src/modules/discipline/discipline-ui.js";
import { savePledge, listPledges, pledgeStatus, pledgeId } from "../src/modules/discipline/pledge-service.js";
import { createAttendanceSheet } from "../src/modules/forms/attendance-service.js";
import { createCase, addSession, listSessions } from "../src/modules/cases/guidance-service.js";

globalThis.__MASAR_TEST_AUTH__ = {
  getCurrentProfile: () => ({ id: "user-1", full_name: "مرشد تجريبي", email: "guide@example.com" }),
};

test.beforeEach(async () => { for (const name of COLLECTIONS) await clear(name); });

test("السياسات: ١٢ بندًا مرقّمة بالترتيب ولكل بند نص وإجراءات", () => {
  assert.equal(DISCIPLINE_POLICIES.length, 12);
  DISCIPLINE_POLICIES.forEach((p, i) => {
    assert.equal(p.no, i + 1);
    assert.ok(p.groups.some((g) => g.points.length));
    assert.ok(p.actions.length);
  });
  assert.match(policyByNo(11).actions.join(" "), /تعهد كتابي/);
  assert.equal(policyByNo("8").title, "إحضار الهواتف النقالة ولوازمها");
  assert.equal(policyByNo(99), null);
});

test("نص التعهد والتعهد المطبوع بلا أرقام قرارات وزارية", () => {
  assert.doesNotMatch(PLEDGE_TEXT, /133|1690|2002|2006|رقم/);
  const html = pledgeSheetMarkup({ studentName: "علي أحمد", section: "١تلم١", guardianName: "أحمد علي" });
  assert.doesNotMatch(html, /133|1690|القرار الوزاري/);
  assert.match(html, /علي أحمد/);
  assert.match(html, /أحمد علي/);
  assert.match(html, /12\. استخدام المواصلات/);
  // بلا اسم ولي أمر يبقى خط فارغ للتعبئة باليد.
  assert.match(pledgeSheetMarkup({ studentName: "س" }), /dp-dots/);
  assert.match(policyActionsMarkup(11), /مصادرة التبغ/);
  assert.equal(policyActionsMarkup(0), "");
});

test("excuseDelay: المهلة ٣ أيام من تاريخ الغياب", () => {
  assert.deepEqual(excuseDelay("2026-11-26", "2026-11-29"), { days: 3, late: false, invalid: false });
  assert.deepEqual(excuseDelay("2026-11-26", "2026-11-30"), { days: 4, late: true, invalid: false });
  assert.equal(excuseDelay("2026-11-30", "2026-11-26").invalid, true);
  assert.equal(excuseDelay("", "2026-11-26"), null);
});

test("تعهد لكل طالب: سجل واحد ثابت، يحفظ من وقّع وتاريخ التوقيع، ولا يختلط بسجلات الفعاليات", async () => {
  await createAttendanceSheet({ kind: "approval", title: "استمارة اعتماد" });
  const student = { id: "s1", name: "علي أحمد", section: "١تلم١", academicId: "2024001" };
  let p = await savePledge(student, { guardianName: " أحمد علي ", printedDate: "2026-11-30" });
  assert.equal(p.id, pledgeId("s1"));
  assert.equal(p.guardianName, "أحمد علي");
  assert.equal(pledgeStatus(p), "unsigned");
  assert.equal(p.signedDate, "");
  p = await savePledge(student, { studentSigned: true, signedDate: "2026-12-01" });
  assert.equal(pledgeStatus(p), "partial");
  assert.equal(p.guardianName, "أحمد علي");
  p = await savePledge(student, { guardianSigned: true });
  assert.equal(pledgeStatus(p), "signed");
  assert.equal(p.signedDate, "2026-12-01");
  const all = await listPledges();
  assert.equal(all.length, 1);
  await assert.rejects(() => savePledge(null), /الطالب/);
});

test("الحالة السلوكية تحفظ البند المخالَف، وجلسة عذر الغياب تحفظ تاريخ الغياب", async () => {
  await bulkPut("students", [{ id: "s1", name: "علي" }]);
  const behavioral = await createCase({ studentId: "s1", studentName: "علي", category: "سلوكية", title: "هاتف", policyNo: "8" });
  assert.equal(behavioral.policyNo, 8);
  const academic = await createCase({ studentId: "s1", category: "أكاديمية", policyNo: "8" });
  assert.equal(academic.policyNo, null);
  await addSession(academic.id, { date: "2026-11-30", note: "استلام عذر غياب", absenceDate: "2026-11-26" });
  const [s] = await listSessions(academic.id);
  assert.equal(s.absenceDate, "2026-11-26");
  await assert.rejects(() => addSession(academic.id, { date: "2026-11-20", note: "x", absenceDate: "2026-11-26" }), /تاريخ الغياب/);
});
