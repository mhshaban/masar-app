import test from "node:test";
import assert from "node:assert/strict";
import { teacherCardData, teacherCardMarkup, departmentEn, SCHOOL_NAME_EN, TEACHER_CARD_CSS } from "../src/modules/forms/teacher-id-card.js";

test("بيانات البطاقة: تنظيف الاسم وتصحيح القسم للعرض فقط", () => {
  const d = teacherCardData({ name: "محمد  عبدالعليم   جديع", nameEn: "HUSAIN ABBAS BUHAMEED.", department: "الارشاد الاكاديمي والتوجيه المهني", departmentEn: "ACADEMIC & VOCATIONAL GUIDANCE" });
  assert.equal(d.nameAr, "محمد عبدالعليم جديع");
  assert.equal(d.nameEn, "HUSAIN ABBAS BUHAMEED");
  assert.equal(d.deptAr, "الإرشاد الأكاديمي والتوجيه المهني");
  assert.equal(d.deptEn, "Academic & Vocational Guidance");
});

test("القسم بالإنجليزي: حالة العنوان مع استثناءات", () => {
  assert.equal(departmentEn("MATHMATICS"), "Mathematics");
  assert.equal(departmentEn("CPD"), "CPD");
  assert.equal(departmentEn("CONSTRUCTION AND SANITARY WORKS"), "Construction and Sanitary Works");
  assert.equal(departmentEn("AUTOMOTIVE - DIESEL"), "Automotive - Diesel");
});

test("البطاقة تعرض المدرسة والاسم والقسم باللغتين، وتُهرّب المدخلات", () => {
  const html = teacherCardMarkup({ name: "علي <b>", nameEn: "ALI", department: "الكهرباء", departmentEn: "ELECTRICAL" }, "data:image/jpeg;base64,AAA");
  assert.ok(html.includes("الثانوية الصناعية للبنين"));
  assert.ok(html.includes(SCHOOL_NAME_EN));
  assert.ok(html.includes("علي &lt;b&gt;"));
  assert.ok(html.includes("Electrical"));
  assert.ok(html.includes('src="data:image/jpeg;base64,AAA"'));
});

test("بدون صورة يظهر رسم بديل، ومقاس الصفحة 54×85.6 مم", () => {
  assert.ok(teacherCardMarkup({ name: "س" }).includes("<svg"));
  assert.ok(TEACHER_CARD_CSS.includes("size: 54mm 85.6mm"));
});

test("لا يظهر لقب «رئيس قسم» على البطاقة", () => {
  assert.ok(!teacherCardMarkup({ name: "س", department: "الإدارة" }).includes("رئيس قسم"));
});

test("المسمى الوظيفي باللغتين مع تصحيح الإملاء", () => {
  assert.deepEqual(
    (({ jobAr, jobEn }) => ({ jobAr, jobEn }))(teacherCardData({ jobTitle: "قائم بأعمال مدرس اول", jobTitleEn: "ACTING SENIOR TEACHER" })),
    { jobAr: "قائم بأعمال مدرس أول", jobEn: "Acting Senior Teacher" });
  assert.equal(teacherCardData({ jobTitle: "اخصائي ضمان الجودة", jobTitleEn: "TEACHER" }).jobEn, "Quality Assurance Specialist");
  assert.equal(teacherCardData({ jobTitle: "منسق القسم", jobTitleEn: "COORDINATOR" }).jobEn, "Department Coordinator");
  assert.equal(teacherCardData({ jobTitle: "رئيس الشئون الإدارية والمالية", jobTitleEn: "HEAD OF ADMINISTRATIVE AND FINANCIAL AFFAIRS" }).jobEn, "Head of Administrative and Financial Affairs");
  const html = teacherCardMarkup({ name: "س", jobTitle: "معلم", jobTitleEn: "TEACHER" });
  assert.ok(html.includes("<b>معلم</b>") && html.includes("<span>Teacher</span>"));
});

test("المعلم اللي بدون صورة يتم تخطيه في التصدير، مع رسالة بالأسماء", async () => {
  const { splitCardEntries, skippedCardsMessage } = await import("../src/modules/forms/teacher-id-card.js");
  const { ready, skipped } = splitCardEntries([
    { teacher: { name: "أحمد" }, photoUrl: "data:image/jpeg;base64,AAA" },
    { teacher: { name: "سامر  اسماعيل" }, photoUrl: "" },
    { teacher: { name: "خالد" } },
  ]);
  assert.equal(ready.length, 1);
  assert.deepEqual(skipped, ["سامر اسماعيل", "خالد"]);
  assert.equal(skippedCardsMessage(skipped, 1), "تم إصدار 1 بطاقة، وتخطي 2 بدون صورة: سامر اسماعيل، خالد.");
  assert.equal(skippedCardsMessage([], 5), "");
  assert.ok(skippedCardsMessage(["خالد"], 0).includes("ما انصدرت بطاقة"));
  assert.ok(skippedCardsMessage(["أ", "ب", "ج", "د", "هـ", "و", "ز"], 10).includes("و2 غيرهم"));
});
