import "./helpers/fake-cloud-backend.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { bulkPut, clear } from "../src/services/cloud-runtime.js";
import {
  buildComprehensiveStats, countSessionsByLevel, level1SupportCounts, saveRow, setActionTag, getActionTag, listRows, parseTag, tagOptions,
} from "../src/modules/stats/comprehensive-stats-service.js";
import { fillComprehensiveWorkbook, unzip, setCell, buildCellMap, fitRows, insertRowsAfter, participationRange } from "../src/modules/stats/comprehensive-stats-xlsx.js";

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
  assert.deepEqual(counts, { l1: 2, l2: 0, l3: 1, parents: { l1: 0, l2: 0, l3: 0 } });
});

test("sessions with a parent present count as parents sessions, added to manual ones", () => {
  const sessionCounts = countSessionsByLevel({
    sessions: [{ caseId: "c1" }, { caseId: "c1", withParent: true }, { caseId: "c2", withParent: true }],
    cases: [{ id: "c1", studentId: "s1" }, { id: "c2", studentId: "s2" }],
    students: [{ id: "s1", level: "الأول" }, { id: "s2", level: "الثالث" }],
  });
  assert.deepEqual(sessionCounts, { l1: 1, l2: 0, l3: 0, parents: { l1: 1, l2: 0, l3: 1 } });
  const stats = buildComprehensiveStats({ settings: { sessions: { parents: { l1: 3, l2: 2 } } }, sessionCounts });
  assert.equal(stats.sessions.individual.l1, 1);
  assert.equal(stats.sessions.parents.l1, 4);
  assert.equal(stats.sessions.parents.l2, 2);
  assert.equal(stats.sessions.parents.l3, 1);
  assert.equal(stats.sessions.parents.total, 7);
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

test("insertRowsAfter adds styled rows, shifts the rows below and extends a range ending at that row", () => {
  const xml = '<worksheet><dimension ref="A1:F56"/><sheetData><row r="54" ht="21"><c r="A54" s="21"><v>46</v></c><c r="B54" s="23"/></row><row r="55"><c r="E55" s="14"><f>SUM(E9:E54)+E2</f><v>0</v></c></row><row r="56"><c r="A56" s="5"/></row></sheetData><mergeCells count="1"><mergeCell ref="A55:B56"/></mergeCells></worksheet>';
  const out = insertRowsAfter(xml, 54, 2);
  assert.match(out, /<dimension ref="A1:F58"\/>/);
  assert.match(out, /<row r="55" ht="21"><c r="A55" s="21"><v>47<\/v><\/c><c r="B55" s="23"\/><\/row><row r="56" ht="21"><c r="A56" s="21"><v>48<\/v><\/c><c r="B56" s="23"\/><\/row>/);
  assert.match(out, /<row r="57"><c r="E57" s="14"><f>SUM\(E9:E56\)\+E2<\/f>/);
  assert.match(out, /<row r="58"><c r="A58" s="5"\/><\/row>/);
  assert.match(out, /<mergeCell ref="A57:B58"\/>/);
  assert.equal(insertRowsAfter(xml, 54, 0), xml);
});

test("more participations than the form's 46 rows each get their own row, with the total below them", async () => {
  const template = new Uint8Array(await readFile(new URL("../src/templates/comprehensive-stats.xlsx", import.meta.url)));
  const rows = Array.from({ length: 60 }, (_, i) => ({
    id: `p${i}`, kind: "row", sheet: "participation", group: i % 5 ? "internal" : "external",
    title: `مشاركة ${String(i + 1).padStart(2, "0")}`, ...(i === 59 ? { studentsNote: "طلاب المدرسة" } : { students: 2 }),
  }));
  const stats = buildComprehensiveStats({ rows, entries: [], settings: {}, students: [] });
  assert.deepEqual(participationRange(60), [9, 68]);
  assert.deepEqual(participationRange(10), [9, 54]);
  const out = await fillComprehensiveWorkbook(template, stats);
  const files = await unzip(out);
  const read = (name) => new TextDecoder().decode(files.find((f) => f.name === name).bytes);
  const part = read("xl/worksheets/sheet6.xml");
  assert.match(part, /<c r="B68" [^>]*><is><t xml:space="preserve">مشاركة 60/);
  assert.match(part, /<c r="E68" [^>]*><is><t xml:space="preserve">طلاب المدرسة/, "a text count is written as text");
  assert.match(part, /<c r="A68" s="21"><v>60<\/v><\/c>/);
  assert.match(part, /<c r="E69" s="14"><f>SUM\(E9:E68\)<\/f><v>118<\/v><\/c>/);
  assert.doesNotMatch(part, /<c r="E55" s="14"><f>/);
  assert.match(part, /<dimension ref="A1:F125"\/>/);
  assert.equal((part.match(/<row r="69"/g) || []).length, 1);
  const rowNums = [...part.matchAll(/<row r="(\d+)"/g)].map((m) => Number(m[1]));
  assert.deepEqual(rowNums, [...rowNums].sort((a, b) => a - b), "rows stay in order");
  assert.match(read("xl/workbook.xml"), /'حصر المشاركات والجوائز'!\$A\$1:\$F\$72</);
  assert.ok(!files.some((f) => f.name === "xl/calcChain.xml"));
  assert.doesNotMatch(read("[Content_Types].xml"), /calcChain/);
  assert.doesNotMatch(read("xl/_rels/workbook.xml.rels"), /calcChain/);
});

test("rows imported from the form keep the form's order; manual rows come after them", () => {
  const rows = [
    { id: "m", kind: "row", sheet: "participation", group: "internal", title: "أ يدوي" },
    { id: "b", kind: "row", sheet: "participation", group: "internal", title: "ي ثانية", sourceSeq: 2 },
    { id: "a", kind: "row", sheet: "participation", group: "external", title: "ب أولى", sourceSeq: 1 },
  ];
  const stats = buildComprehensiveStats({ rows, entries: [], settings: {}, students: [] });
  assert.deepEqual(stats.bySheet("participation").map((r) => r.id), ["a", "b", "m"]);
});

test("level-1 students are added to support groups by prep-school average", () => {
  const entries = [
    { id: "a-low", action: "خطوة", progress: { participantsCount: 32 } },
    { id: "a-mid", action: "نحو التفوق", progress: { participantsCount: 743 } },
    { id: "a-high", action: "نحو القمة", progress: { participantsCount: 58 } },
  ];
  const rows = [
    { id: "act-a-low", sheet: "support", group: "low", actionId: "a-low" },
    { id: "act-a-mid", sheet: "support", group: "mid", actionId: "a-mid" },
    { id: "act-a-high", sheet: "support", group: "high", actionId: "a-high" },
  ];
  const students = [
    { id: "1", level: "الأول", prepSchoolResults: { average: 95 } },
    { id: "2", level: "الأول", prepSchoolResults: { average: 89.9 } },
    { id: "3", level: "الأول", prepSchoolResults: { average: 75 } },
    { id: "4", level: "الأول", prepSchoolResults: null },
    { id: "5", level: "الثاني", prepSchoolResults: { average: 99 } },
  ];
  assert.deepEqual(level1SupportCounts(students), { low: 0, mid: 3, high: 1, unrated: 1 });
  const stats = buildComprehensiveStats({ rows, entries, students });
  const byId = Object.fromEntries(stats.rows.map((r) => [r.id, r]));
  assert.equal(byId["act-a-low"].students, 32);
  assert.equal(byId["act-a-mid"].students, 746);
  assert.equal(byId["act-a-mid"].level1Students, 3);
  assert.equal(byId["act-a-high"].students, 59);
  assert.equal(stats.summary.supportStudents, 32 + 746 + 59);
  assert.equal(stats.summary.supportTotal, 3);
});
