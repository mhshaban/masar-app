import "./helpers/fake-cloud-backend.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { bulkPut, clear } from "../src/services/cloud-runtime.js";
import {
  buildComprehensiveStats, countSessionsByLevel, saveRow, setActionTag, getActionTag, listRows, parseTag, tagOptions,
} from "../src/modules/stats/comprehensive-stats-service.js";
import { fillComprehensiveWorkbook, unzip, setCell, buildCellMap, fitRows } from "../src/modules/stats/comprehensive-stats-xlsx.js";

beforeEach(async () => {
  await clear("comprehensiveStats");
});

const entries = [
  { id: "p1-a1", action: "محاضرة سوق العمل", project_title: "بوابة المستقبل", progress: { participantsCount: "51" } },
  { id: "p1-a2", action: "لقاء آيلتس", project_title: "آيلتس", progress: { participantsCount: 120 } },
];

test("parseTag accepts only known sheet:group pairs", () => {
  assert.deepEqual(parseTag("career:lecture"), { sheet: "career", group: "lecture" });
  assert.equal(parseTag("career:nope"), null);
  assert.equal(parseTag(""), null);
  assert.ok(tagOptions().some((o) => o.value === "participation:external"));
});

test("setActionTag links, retags and unlinks an action row", async () => {
  await setActionTag("p1-a1", "career:lecture");
  assert.equal(await getActionTag("p1-a1"), "career:lecture");
  await saveRow({ ...(await listRows())[0], parents: 4 });
  await setActionTag("p1-a1", "career:workshop");
  const [row] = await listRows();
  assert.equal(row.group, "workshop");
  assert.equal(row.parents, 4, "keeps extra numbers when the group changes");
  await setActionTag("p1-a1", "");
  assert.equal((await listRows()).length, 0);
});

test("linked rows read students from the action unless overridden; nothing invented", () => {
  const rows = [
    { id: "act-p1-a1", kind: "row", sheet: "career", group: "lecture", actionId: "p1-a1", parents: 3 },
    { id: "act-p1-a2", kind: "row", sheet: "meetings", group: "ielts", actionId: "p1-a2", students: 100 },
    { id: "r1", kind: "row", sheet: "prep", group: "prep", school: "مدرسة عثمان بن عفان", eventType: "زيارة", students: 150 },
    { id: "r2", kind: "row", sheet: "prep", group: "prep", school: "مدرسة عثمان بن عفان", eventType: "نشرة" },
    { id: "r3", kind: "row", sheet: "participation", group: "external", title: "مسابقة", students: 4, winners: 1, placements: "المركز الثاني" },
    { id: "act-gone", kind: "row", sheet: "career", group: "lecture", actionId: "deleted-action" },
  ];
  const stats = buildComprehensiveStats({ rows, entries, settings: {}, students: [{}, {}], sessionCounts: { l1: 5, l2: 0, l3: 2 } });
  const lecture = stats.byGroup("career", "lecture");
  assert.equal(lecture.length, 1, "rows linked to deleted actions are dropped");
  assert.equal(lecture[0].students, 51);
  assert.equal(lecture[0].title, "محاضرة سوق العمل");
  assert.equal(stats.meetings.ielts.count, 1);
  assert.equal(stats.meetings.ielts.students, 100);
  assert.equal(stats.meetings.national.count, null);
  assert.equal(stats.summary.prepEvents, 2);
  assert.equal(stats.summary.prepSchools, 1);
  assert.equal(stats.summary.prepStudents, 150);
  assert.equal(stats.summary.prepParents, null);
  assert.equal(stats.summary.winners, 1);
  assert.equal(stats.sessions.individual.l1, 5);
  assert.equal(stats.sessions.individual.l2, null);
  assert.equal(stats.sessions.group.total, null);
  assert.equal(stats.sessions.total, 7);
  assert.equal(stats.header.schoolTotal, 2);
  assert.equal(stats.header.promotedCount, null);
});

test("countSessionsByLevel maps sessions to the student's level", () => {
  const counts = countSessionsByLevel({
    sessions: [{ caseId: "c1" }, { caseId: "c1" }, { caseId: "c2" }, { caseId: "missing" }],
    cases: [{ id: "c1", studentId: "s1" }, { id: "c2", studentId: "s2" }],
    students: [{ id: "s1", level: "الأول" }, { id: "s2", level: "الثالث" }],
  });
  assert.deepEqual(counts, { l1: 2, l2: 0, l3: 1 });
});

test("fitRows folds overflow into the last row", () => {
  const list = [1, 2, 3, 4].map((i) => ({ title: `t${i}`, students: i }));
  const fitted = fitRows(list, [5, 7]);
  assert.equal(fitted.length, 3);
  assert.equal(fitted[2].title, "t3، t4");
  assert.equal(fitted[2].students, 7);
});

test("setCell keeps the style, writes inline strings, and keeps formulas", () => {
  let xml = '<sheetData><row r="9"><c r="C9" s="43"/><c r="E9" s="14"><f>SUM(E1:E2)</f><v>0</v></c></row></sheetData>';
  xml = setCell(xml, "C9", "محاضرة & ورشة");
  xml = setCell(xml, "E9", 12);
  xml = setCell(xml, "D9", 5);
  xml = setCell(xml, "B11", 3);
  assert.match(xml, /<c r="C9" s="43" t="inlineStr"><is><t xml:space="preserve">محاضرة &amp; ورشة<\/t><\/is><\/c>/);
  assert.match(xml, /<c r="E9" s="14"><f>SUM\(E1:E2\)<\/f><v>12<\/v><\/c>/);
  assert.match(xml, /<c r="C9"[^>]*>.*<\/c><c r="D9"><v>5<\/v><\/c><c r="E9"/);
  assert.match(xml, /<row r="11"><c r="B11"><v>3<\/v><\/c><\/row><\/sheetData>/);
  assert.equal(setCell('<c r="F8" s="43"><v>1434</v></c>', "F8", null), '<c r="F8" s="43"/>');
});

test("fills the official template and keeps it a valid workbook", async () => {
  const template = new Uint8Array(await readFile(new URL("../src/templates/comprehensive-stats.xlsx", import.meta.url)));
  const rows = [
    { id: "s1", kind: "row", sheet: "support", group: "low", title: "خطوة إلى الأمام", students: 32, progressed: 8 },
    { id: "act-p1-a1", kind: "row", sheet: "career", group: "lecture", actionId: "p1-a1", parents: 3 },
    { id: "r3", kind: "row", sheet: "participation", group: "external", title: "مسابقة الروبوت", students: 4, winners: 1, placements: "المركز الثاني" },
  ];
  const stats = buildComprehensiveStats({ rows, entries, settings: { schoolTotal: 1300, centers: { t1: { remedial: { l1: { count: 2, students: 40 } } } } }, students: [], sessionCounts: { l1: 3, l2: 1, l3: 0 } });
  const cells = buildCellMap(stats);
  assert.ok(cells.summary.some(([ref, v]) => ref === "C10" && v === 1));
  const out = await fillComprehensiveWorkbook(template, stats);
  const files = await unzip(out);
  const read = (name) => new TextDecoder().decode(files.find((f) => f.name === name).bytes);
  const support = read("xl/worksheets/sheet1.xml");
  assert.match(support, /<c r="F8" s="43"><v>1300<\/v><\/c>/);
  assert.match(support, /<c r="C9" s="43"\/>/, "promoted count left empty, template 506 cleared");
  assert.match(support, /<c r="C12" [^>]*t="inlineStr"><is><t xml:space="preserve">خطوة إلى الأمام/);
  assert.match(support, /<c r="F12" [^>]*><is><t xml:space="preserve">25%/);
  assert.match(support, /<c r="C33" s="91"><f>SUM\(C32:F32\)<\/f><v>4<\/v><\/c>/);
  assert.match(read("xl/worksheets/sheet2.xml"), /<c r="D9" s="15"><v>51<\/v><\/c><c r="E9" s="15"><v>3<\/v><\/c>/);
  assert.match(read("xl/worksheets/sheet4.xml"), /<c r="B10" s="27"><v>2<\/v><\/c>/);
  const part = read("xl/worksheets/sheet6.xml");
  assert.match(part, /<c r="D9" [^>]*><is><t xml:space="preserve">✓/);
  assert.match(part, /<c r="E55" s="14"><f>SUM\(E9:E54\)<\/f><v>4<\/v><\/c>/);
  assert.match(read("xl/workbook.xml"), /fullCalcOnLoad="1"/);
  assert.equal(files.length, (await unzip(template)).length);
});

test("an action split over several rows: extra rows get their own ids and the action total is not copied to each", async () => {
  const first = await saveRow({ sheet: "prep", group: "prep", actionId: "p1-a1", school: "أ", students: 150 });
  const second = await saveRow({ sheet: "prep", group: "prep", actionId: "p1-a1", school: "ب" });
  assert.equal(first.id, "act-p1-a1");
  assert.notEqual(second.id, "act-p1-a1");
  const stats = buildComprehensiveStats({ rows: await listRows(), entries, settings: {}, students: [] });
  const prep = stats.byGroup("prep", "prep");
  assert.equal(prep.length, 2);
  assert.ok(prep.every((r) => r.linked));
  assert.equal(stats.summary.prepStudents, 150, "the unnumbered row does not borrow the action's 51");
});
