import "./helpers/fake-cloud-backend.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { clear, list } from "../src/services/cloud-runtime.js";
import {
  parseDistributionSheets, applyOrganizationChange, buildRegister, planImport, importDistribution,
  changeOrganization, setDocument, listPlacements, buildExportRows, summarize, getSettings, DOCS, EXPORT_COLUMNS,
  saveCompany, listCompanies, removeCompany, companyUsage, companiesFromRegister, addCompaniesFromRegister, companyKey, loadFieldTraining,
} from "../src/modules/field-training/field-training-service.js";
import { fillDistributionWorkbook, fillSheetXml } from "../src/modules/field-training/field-training-xlsx.js";
import { unzip } from "../src/modules/stats/comprehensive-stats-xlsx.js";

beforeEach(async () => {
  await clear("fieldTraining");
});

const students = [
  { id: "s1", name: "طالب أول", academicId: "20240001", section: "٥كهر١", department: "الكهرباء", level: "الثالث", civilId: "X1", nameEn: "First", phones: ["111", "222"] },
  { id: "s2", name: "طالب ثاني", academicId: "20240002", section: "٥سار١", department: "السيارات", level: "الثالث" },
  { id: "s3", name: "طالب مستوى ثاني", academicId: "20250003", section: "٣كهر١", department: "الكهرباء", level: "الثاني" },
];

const header = ["No#", "Group", "From", "To", "Educational Institution", "CPR No.", "SPECIALIZATION", "GPA", "Student Name (Arabic)", "Student Name (English)", "Std. No.", "Student Group", "Std. Tel.", "Parent Tel.", "Other Tel.", "Other Tel.", "Other Tel.", "Area of living", "Orgenization", "Location of Org.", "Recommended", "Transportation", "ILO NAME", "ILO MOBILE", "BUS NO."];
const row = (no, id, org, loc = null) => [no, 4, "21-3-2027", "15-4-2027", "School", "000", "الكهرباء", null, "اسم", "Name", id, "٥كهر١", null, 1, 2, null, null, null, org, loc, "YES", null, null, null, null];

test("parseDistributionSheets picks the sheet with Std. No. and Orgenization, ignoring others", () => {
  const sheets = {
    Sheet1: [["No.", "Std. No."], [1, "x"]],
    "الشيخ عبد الله": [header, row(1, 20240001, "GARMCO", "SITRA"), row(2, 20240002, null), [null]],
  };
  const parsed = parseDistributionSheets(["Sheet1", "الشيخ عبد الله"], sheets);
  assert.equal(parsed.sheet, "الشيخ عبد الله");
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[0].academicId, "20240001");
  assert.equal(parsed.rows[0].organization, "GARMCO");
  assert.equal(parsed.rows[0].from, "21-3-2027");
  assert.equal(parsed.rows[1].organization, "");
  assert.equal("civilId" in parsed.rows[0], false, "never reads CPR");
});

test("applyOrganizationChange requires a reason when replacing a company and logs history", () => {
  const p = { organization: "", history: [] };
  const assigned = applyOrganizationChange(p, { organization: "A", orgLocation: "RIFFA" }, new Date("2026-12-02T08:00:00Z"));
  assert.equal(assigned.history[0].type, "assign");
  assert.throws(() => applyOrganizationChange(assigned, { organization: "B" }), /سبب/);
  const changed = applyOrganizationChange(assigned, { organization: "B", reason: "طلب الشركة", date: "2026-12-05", by: "م" });
  assert.equal(changed.organization, "B");
  assert.equal(changed.orgLocation, "RIFFA", "keeps location unless given");
  assert.deepEqual(
    { type: changed.history[1].type, from: changed.history[1].from, to: changed.history[1].to, reason: changed.history[1].reason, date: changed.history[1].date },
    { type: "change", from: "A", to: "B", reason: "طلب الشركة", date: "2026-12-05" },
  );
  const same = applyOrganizationChange(changed, { organization: "B" });
  assert.equal(same.history.length, 2, "no entry when unchanged");
});

test("planImport matches level-3 students by academic id and skips unregistered rows", () => {
  const rows = [
    { no: "1", academicId: "20240001", organization: "GARMCO", group: "4", from: "21-3-2027", to: "15-4-2027" },
    { no: "2", academicId: "20250003", organization: "X" },
    { no: "3", academicId: "99999999", organization: "Y" },
  ];
  const plan = planImport(rows, students, []);
  assert.equal(plan.records.length, 1);
  assert.equal(plan.unmatched.length, 2);
  assert.equal(plan.records[0].id, "pl-s1");
  assert.equal(plan.records[0].history[0].type, "assign");
  assert.equal(plan.settings.group, 4);
});

test("re-import logs company changes in the student's history", async () => {
  await importDistribution([{ no: "1", academicId: "20240001", organization: "A" }], students);
  const plan = await importDistribution([{ no: "1", academicId: "20240001", organization: "B" }], students);
  assert.equal(plan.changed, 1);
  const [p] = await listPlacements();
  assert.equal(p.organization, "B");
  assert.equal(p.history.at(-1).type, "change");
  assert.equal(p.history.at(-1).reason, "تحديث من ملف التوزيعة");
  assert.equal((await getSettings()).group, 4, "default batch kept");
});

test("register lists all level-3 students, docs and summary", async () => {
  await changeOrganization(students[0], { organization: "GARMCO" });
  await changeOrganization(students[0], { organization: "ALBA", reason: "فرصة خاصة" });
  for (const d of DOCS) await setDocument(students[1], d.key, true);
  const register = buildRegister(students, await listPlacements());
  assert.deepEqual(register.map((r) => r.studentId).sort(), ["s1", "s2"]);
  const s = summarize(register);
  assert.deepEqual(s, { total: 2, assigned: 1, unassigned: 1, tentative: 0, docsComplete: 1, changed: 1, companies: 1 });
  await setDocument(students[1], "photo", false);
  const again = buildRegister(students, await listPlacements());
  assert.equal(summarize(again).docsComplete, 0);
  const stored = await list("fieldTraining");
  assert.ok(stored.every((r) => !("civilId" in r) && !("phones" in r)), "no sensitive data stored");
});

test("export rows follow the original 25 columns and read CPR/phones from the student record", async () => {
  await changeOrganization(students[0], { organization: "GARMCO", orgLocation: "SITRA" });
  const register = buildRegister(students, await listPlacements());
  const rows = buildExportRows(register, students, await getSettings());
  assert.equal(EXPORT_COLUMNS.length, 25);
  const first = rows.find((r) => r.values[8] === "طالب أول");
  assert.equal(first.values.length, 25);
  assert.equal(first.values[5], "X1");
  assert.equal(first.values[9], "First");
  assert.equal(first.values[10], 20240001);
  assert.equal(first.values[13], 111);
  assert.equal(first.values[18], "GARMCO");
  assert.equal(first.hasOrganization, true);
});

test("fillDistributionWorkbook keeps header, uses specialization styles and green company cells", async () => {
  const template = new Uint8Array(await readFile(new URL("../src/templates/field-training-distribution.xlsx", import.meta.url)));
  const rows = [
    { specialization: "الكهرباء", hasOrganization: true, values: [1, 4, "21-3-2027", "15-4-2027", "S", "X1", "الكهرباء", null, "أ & ب", "N", 20240001, "٥كهر١", null, 111, null, null, null, null, "GARMCO", "SITRA", "YES", null, null, null, null] },
    { specialization: "الإلكترونيات ", hasOrganization: false, values: [2, 4, null, null, null, null, "الإلكترونيات", null, "ج", null, 20240002, null, null, null, null, null, null, null, null, null, null, null, null, null, null] },
  ];
  const out = await fillDistributionWorkbook(template, rows);
  const files = await unzip(out);
  const xml = new TextDecoder().decode(files.find((f) => f.name === "xl/worksheets/sheet1.xml").bytes);
  assert.match(xml, /<t>No#<\/t>/);
  assert.match(xml, /أ &amp; ب/);
  assert.match(xml, /<autoFilter ref="A1:Y3"/);
  assert.doesNotMatch(xml, /<row r="4"/, "sample rows removed");
  const tplXml = new TextDecoder().decode((await unzip(template)).find((f) => f.name === "xl/worksheets/sheet1.xml").bytes);
  const style = (x, ref) => new RegExp(`<c r="${ref}"[^>]*?s="(\\d+)"`).exec(x)?.[1];
  assert.equal(style(xml, "A2"), style(tplXml, "A3"), "electricity row style");
  assert.equal(style(xml, "A3"), style(tplXml, "A2"), "electronics row style (trailing space tolerated)");
  assert.equal(style(xml, "S2"), style(tplXml, "S13"), "assigned company cell is green");
  assert.equal(style(xml, "S3"), style(tplXml, "S2"));
  const wb = new TextDecoder().decode(files.find((f) => f.name === "xl/workbook.xml").bytes);
  assert.match(wb, /\$A\$1:\$Y\$3</);
  assert.equal(typeof fillSheetXml, "function");
});

test("parse reads the confirmed flag from the company cell colour when available", () => {
  const sheets = { S: [header, row(1, 20240001, "GARMCO"), row(2, 20240002, "ملاحظة مبدئية"), row(3, 20240003, null)] };
  const parsed = parseDistributionSheets(["S"], sheets, { isConfirmed: (name, ri) => ri === 1 });
  assert.equal(parsed.rows[0].orgConfirmed, true);
  assert.equal(parsed.rows[1].orgConfirmed, false);
  assert.equal("orgConfirmed" in parsed.rows[2], false, "no company, no flag");
  const plan = planImport(parsed.rows, students, []);
  assert.equal(plan.records.find((r) => r.studentId === "s2").orgConfirmed, false);
});

test("tentative companies are flagged, counted and not green in the export", async () => {
  await changeOrganization(students[0], { organization: "GARMCO" });
  await changeOrganization(students[1], { organization: "افاد الطالب ان لديه موافقة", confirmed: false });
  const register = buildRegister(students, await listPlacements());
  assert.equal(summarize(register).tentative, 1);
  const rows = buildExportRows(register, students, await getSettings());
  assert.equal(rows.find((r) => r.values[8] === "طالب أول").hasOrganization, true);
  assert.equal(rows.find((r) => r.values[8] === "طالب ثاني").hasOrganization, false);
});

test("company registry: seed from register, link placements, seats usage, rename keeps link, delete guard", async () => {
  await changeOrganization(students[0], { organization: "Garmco ", orgLocation: "SITRA" });
  await changeOrganization(students[1], { organization: "توصية", confirmed: false });
  let data = await loadFieldTraining(async () => students);
  const suggestions = companiesFromRegister(data.register, data.companies);
  assert.deepEqual(suggestions.map((c) => c.name), ["Garmco"], "only confirmed companies are suggested");
  const [co] = await addCompaniesFromRegister(data.register);
  assert.equal(co.location, "SITRA");
  assert.deepEqual(co.seats, [{ specialization: "الكهرباء", count: 1 }]);
  assert.equal((await listPlacements()).find((p) => p.studentId === "s1").companyId, co.id);
  await assert.rejects(saveCompany({ name: "garmco" }), /مسجلة من قبل/);
  await saveCompany({ ...co, name: "GARMCO Aluminium", seats: [{ specialization: "الكهرباء", count: 3 }, { specialization: "السيارات", count: 0 }] });
  data = await loadFieldTraining(async () => students);
  const usage = data.usage.find((u) => u.id === co.id);
  assert.equal(usage.assigned, 1);
  assert.equal(usage.totalSeats, 3);
  assert.equal(usage.left, 2);
  assert.deepEqual(usage.bySpec, [{ specialization: "الكهرباء", count: 3, used: 1, left: 2 }]);
  assert.equal(data.register.find((r) => r.studentId === "s1").organization, "GARMCO Aluminium", "renamed company follows the link");
  await assert.rejects(removeCompany(co.id, data.register), /موزع عليها/);
  const extra = await saveCompany({ name: "ALBA" });
  await removeCompany(extra.id, data.register);
  assert.equal((await listCompanies()).length, 1);
  assert.equal(companyKey("إبراهيم كانو - تويوتا"), companyKey("ابراهيم كانو تويوتا"));
  assert.equal(companyUsage([], []).length, 0);
});
