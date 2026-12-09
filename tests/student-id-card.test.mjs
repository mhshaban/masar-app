import test from "node:test";
import assert from "node:assert/strict";
import { studentCardData, studentCardMarkup, studentCardTrack, STUDENT_CARD_CSS } from "../src/modules/students/student-id-card.js";
import { areaForBlock } from "../src/modules/students/student-blocks.js";

test("المنطقة من رقم المجمع، والمجمع غير المعروف يبقى برقمه", () => {
  assert.equal(areaForBlock("813"), "مدينة عيسى");
  assert.equal(areaForBlock("٧١٤"), "هورة عالي");
  assert.equal(areaForBlock(1216), "مدينة حمد");
  assert.equal(areaForBlock("205"), "");
  const html = studentCardMarkup({ name: "س", track: "الصناعي", complexNumber: "205" });
  assert.ok(html.includes("مجمع 205"));
});

test("بيانات البطاقة: المواصلات المختصرة، وبدون مواصلات = مواصلات خاصة", () => {
  assert.equal(studentCardData({ transport: "الفترتان (الذهاب والعودة)" }).transport, "ذهاب وعودة");
  assert.equal(studentCardData({ transport: "العودة من المدرسة فقط" }).transport, "العودة فقط");
  assert.equal(studentCardData({}).transport, "مواصلات خاصة");
  const d = studentCardData({ academicId: "20244119", complexNumber: "813" });
  assert.equal(d.area, "مدينة عيسى");
  assert.equal(d.academicId, "20244119");
});

test("اللون حسب المسار: أحمر للصناعي وأخضر للتجاري", () => {
  assert.ok(studentCardMarkup({ track: "الصناعي" }).includes("sidc-ind"));
  assert.ok(studentCardMarkup({ track: "التجاري" }).includes("sidc-com"));
  assert.equal(studentCardTrack({ section: "٣تجر١" }), "التجاري");
  assert.ok(STUDENT_CARD_CSS.includes("#8f1d26") && STUDENT_CARD_CSS.includes("#1f5c3d"));
  assert.ok(STUDENT_CARD_CSS.includes("size: 54mm 85.6mm"));
});

test("الترتيب: الرقم الأكاديمي ثم المستوى ثم الشعبة والقسم ثم المنطقة والمواصلات، وبدون رقم شخصي", () => {
  const html = studentCardMarkup({ name: "علي <b>", academicId: "1", level: "الثالث", section: "٥سار٢", department: "السيارات", civilId: "999999999", phones: ["33333333"] });
  const order = ["الرقم الأكاديمي", "المستوى", "الشعبة", "القسم", "المنطقة", "المواصلات"].map((label) => html.indexOf(`<span>${label}</span>`));
  assert.deepEqual([...order].sort((a, b) => a - b), order);
  assert.ok(!html.includes("999999999") && !html.includes("33333333"));
  assert.ok(html.includes("علي &lt;b&gt;"));
});

test("ملاحظة الإرشاد الاجتماعي: الشريط السفلي كحلي بدون كتابة الملاحظة", () => {
  const flagged = studentCardMarkup({ track: "الصناعي", socialGuidance: "ملاحظة سرية" });
  assert.ok(flagged.includes('sidc-foot sidc-flag'));
  assert.ok(!flagged.includes("ملاحظة سرية"));
  assert.ok(!studentCardMarkup({ track: "التجاري", socialGuidance: "  " }).includes("sidc-flag"));
  assert.ok(!studentCardMarkup({ track: "التجاري" }).includes("sidc-flag"));
  assert.ok(STUDENT_CARD_CSS.includes(".sidc-foot.sidc-flag { background: #1b2d50; }"));
});
