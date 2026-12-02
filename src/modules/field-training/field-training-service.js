// التدريب الميداني «تكوين» لطلبة المستوى الثالث.
// سجل لكل طالب (kind: "placement") فيه جهة التدريب وبيانات التوزيعة وقائمة
// المستندات وسجل تغييرات الشركة، وسجل واحد لإعدادات الدفعة (id: "settings").
// لا نخزّن هنا أي بيانات حساسة (الرقم الشخصي/الهواتف): ملف التصدير يقرؤها
// من سجل الطالب لحظة التصدير فقط.
import { list as listAll, get, save, bulkPut, remove } from "../../services/cloud-runtime.js?v=2026-09-06-field-values-1";

export const COLLECTION = "fieldTraining";
export const SETTINGS_ID = "settings";
export const LEVEL = "الثالث";

export const DEFAULT_SETTINGS = {
  id: SETTINGS_ID,
  kind: "settings",
  batchName: "الدفعة الرابعة 2026-2027",
  group: 4,
  from: "21-3-2027",
  to: "15-4-2027",
  institution: "Sh. Abdullah Bin Isa Technical Secondray School",
};

// المستندات المطلوبة من كل طالب قبل بدء الدفعة.
export const DOCS = [
  { key: "passport", label: "صورة جواز السفر" },
  { key: "cprCopy", label: "صورة البطاقة الشخصية" },
  { key: "photo", label: "الصورة الشخصية" },
  { key: "opportunityForm", label: "استمارة الفرص" },
  { key: "pledge", label: "تعهد التدريب (الطالب وولي الأمر)" },
  { key: "preSurvey", label: "الاستبانة القبلية" },
];

// مجالات التدريب كما في «استمارة الفرص» (صناعي / تجاري).
export const TRAINING_FIELDS = {
  "صناعي": ["إلكترونيات", "كهرباء", "صيانة أجهزة طبية", "صيانة وتقنيات الحاسوب", "لحام وفبركة", "سيارات + ديزل", "تبريد وتكييف", "سمكرة وصباغة السيارات", "القياس والتحكم", "التصميم الجرافيكي والطباعة", "تشغيل مكني", "صيانة الأجهزة المكتبية", "ميكاترونيكس"],
  "تجاري": ["تقنيات وصيانة حاسوب", "صيانة الأجهزة الطبية", "التكنولوجيا الإبداعية والمعلومات", "ريادة الأعمال والابتكار", "إدارة الأعمال", "البيع بالتجزئة واللوجستية", "الخدمات المالية", "الوسائط المتعددة وتكنولوجيا المعلومات"],
};
export const OPPORTUNITY_SOURCES = [
  { key: "ministry", label: "فرصة من الوزارة (مجموعة التدريب الميداني)" },
  { key: "school", label: "فرصة من المدرسة" },
  { key: "student", label: "فرصة خاصة (من الطالب)" },
];
export const COMPANY_FIELDS = [
  ["name", "اسم الشركة"],
  ["location", "المنطقة / الموقع"],
  ["cr", "رقم السجل التجاري"],
  ["workDays", "أيام العمل"],
  ["hoursFrom", "الحضور"],
  ["hoursTo", "الانصراف"],
  ["contactName", "المسؤول عن التدريب"],
  ["contactTitle", "المسمى الوظيفي"],
  ["officePhone", "هاتف المكتب"],
  ["mobile", "الهاتف النقال"],
  ["email", "البريد الإلكتروني"],
  ["notes", "ملاحظات"],
];

// حقول التوزيعة القابلة للتعديل (غير الشركة التي لها مسار خاص بسجل تغييرات).
export const EDITABLE_FIELDS = [
  ["orgLocation", "موقع الشركة"],
  ["recommended", "التوصية"],
  ["transportation", "المواصلات"],
  ["iloName", "المرشد المتابع (ILO)"],
  ["iloMobile", "هاتف المرشد المتابع"],
  ["busNo", "رقم الباص"],
  ["area", "منطقة السكن"],
  ["gpa", "المعدل"],
  ["notes", "ملاحظات"],
];

// أعمدة ملف التوزيعة الأصلي (ورقة الشيخ عبد الله) بنفس ترتيبها.
export const EXPORT_COLUMNS = [
  "No#", "Group", "From", "To", "Educational Institution", "CPR No.", "SPECIALIZATION", "GPA",
  "Student Name (Arabic)", "Student Name (English)", "Std. No.", "Student Group", "Std. Tel.",
  "Parent Tel.", "Other Tel.", "Other Tel.", "Other Tel.", "Area of living", "Orgenization",
  "Location of Org.", "Recommended", "Transportation", "ILO NAME", "ILO MOBILE", "BUS NO.",
];

export const placementId = (studentId) => `pl-${studentId}`;

const clean = (v) => {
  if (v == null) return "";
  return String(v).replace(/\s+/g, " ").trim();
};
const normHeader = (v) => clean(v).toLowerCase().replace(/[#.\s]/g, "");

export function todayIso(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

// ---------- قراءة ملف التوزيعة ----------
const HEADER_KEYS = {
  no: ["no", "no#"],
  group: ["group"],
  from: ["from"],
  to: ["to"],
  institution: ["educationalinstitution"],
  specialization: ["specialization", "specilization"],
  gpa: ["gpa"],
  name: ["studentname(arabic)"],
  academicId: ["stdno"],
  section: ["studentgroup"],
  area: ["areaofliving"],
  organization: ["orgenization", "organization"],
  orgLocation: ["locationoforg"],
  recommended: ["recommended"],
  transportation: ["transportation"],
  iloName: ["iloname"],
  iloMobile: ["ilomobile"],
  busNo: ["busno"],
};

const excelDateText = (v) => {
  if (v instanceof Date) return `${v.getDate()}-${v.getMonth() + 1}-${v.getFullYear()}`;
  if (typeof v === "number" && v > 30000 && v < 80000) {
    const d = new Date(Math.round((v - 25569) * 86400000));
    return `${d.getUTCDate()}-${d.getUTCMonth() + 1}-${d.getUTCFullYear()}`;
  }
  return clean(v);
};

// sheets: { name: rows[][] } كما يرجعها readWorkbook. تختار الورقة التي
// فيها عمود Std. No. (وتتجاهل الأوراق القديمة/الأمثلة إن لم تحمل الرقم).
// isConfirmed(sheetName, rowIndex, colIndex) اختيارية: تقرأ لون خلية الشركة
// (الأخضر = مؤكدة) عند القراءة مع التنسيق.
export function parseDistributionSheets(sheetNames, sheets, { isConfirmed = null } = {}) {
  let best = null;
  for (const name of sheetNames) {
    const rows = sheets[name] || [];
    for (let h = 0; h < Math.min(rows.length, 10); h++) {
      const header = (rows[h] || []).map(normHeader);
      const cols = {};
      for (const [key, aliases] of Object.entries(HEADER_KEYS)) {
        const idx = header.findIndex((cell) => aliases.includes(cell));
        if (idx >= 0) cols[key] = idx;
      }
      if (cols.academicId == null || cols.organization == null) continue;
      const data = [];
      rows.forEach((r, ri) => {
        if (ri <= h || !r || !clean(r[cols.academicId])) return;
        const row = {};
        for (const [key, idx] of Object.entries(cols)) row[key] = key === "from" || key === "to" ? excelDateText(r[idx]) : clean(r[idx]);
        if (isConfirmed && row.organization) {
          const v = isConfirmed(name, ri, cols.organization);
          if (typeof v === "boolean") row.orgConfirmed = v;
        }
        data.push(row);
      });
      // نفضّل الورقة ذات الأعمدة الأكثر (الورقة المعتمدة) ثم الأكثر صفوفًا.
      const score = Object.keys(cols).length * 10000 + data.length;
      if (!best || score > best.score) best = { sheet: name, rows: data, score };
      break;
    }
  }
  if (!best) throw new Error("لم أجد ورقة التوزيعة: يجب أن تحتوي عمودي Std. No. و Orgenization.");
  return { sheet: best.sheet, rows: best.rows };
}

// ---------- سجل تغييرات الشركة ----------
export function applyOrganizationChange(placement, { organization, orgLocation, reason, date, by } = {}, now = new Date()) {
  const from = clean(placement.organization);
  const to = clean(organization);
  const fromLocation = clean(placement.orgLocation);
  const toLocation = orgLocation === undefined ? fromLocation : clean(orgLocation);
  if (from === to) {
    return { ...placement, organization: to, orgLocation: toLocation };
  }
  const why = clean(reason);
  if (from && !why) throw new Error("سبب تغيير الشركة مطلوب.");
  const entry = {
    type: from ? (to ? "change" : "remove") : "assign",
    date: clean(date) || todayIso(now),
    at: now.toISOString(),
    from,
    to,
    fromLocation,
    toLocation,
    reason: why || (from ? "" : "تعيين أولي"),
    by: clean(by),
  };
  return {
    ...placement,
    organization: to,
    orgLocation: toLocation,
    history: [...(placement.history || []), entry],
  };
}

// ---------- سجل الشركات ----------
export const companyKey = (name) => clean(name).toLowerCase()
  .replace(/[إأآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي")
  .replace(/[\s\-–_.,()]+/g, "");

function genCompanyId() {
  return `co-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export async function listCompanies() {
  return (await listAll(COLLECTION)).filter((r) => r.kind === "company");
}

export function normalizeCompany(input, existing = null) {
  const name = clean(input.name);
  if (!name) throw new Error("اسم الشركة مطلوب.");
  const seats = (input.seats || [])
    .map((x) => ({ specialization: clean(x.specialization), count: Number(x.count) || 0 }))
    .filter((x) => x.specialization && x.count > 0);
  const next = { ...(existing || {}), id: existing?.id || input.id || genCompanyId(), kind: "company" };
  for (const [key] of COMPANY_FIELDS) if (input[key] !== undefined) next[key] = clean(input[key]);
  next.name = name;
  next.track = ["صناعي", "تجاري"].includes(input.track) ? input.track : (existing?.track || "");
  next.source = OPPORTUNITY_SOURCES.some((o) => o.key === input.source) ? input.source : (existing?.source || "ministry");
  next.fields = Array.isArray(input.fields) ? input.fields.map(clean).filter(Boolean) : (existing?.fields || []);
  next.seats = seats;
  next.updatedAt = new Date().toISOString();
  return next;
}

export async function saveCompany(input, companies = null) {
  const all = companies || await listCompanies();
  const existing = input.id ? all.find((c) => c.id === input.id) : null;
  const next = normalizeCompany(input, existing);
  const dup = all.find((c) => c.id !== next.id && companyKey(c.name) === companyKey(next.name));
  if (dup) throw new Error(`الشركة «${dup.name}» مسجلة من قبل.`);
  await save(COLLECTION, next);
  if (!existing) await linkPlacementsToCompanies([next]);
  return next;
}

export async function removeCompany(id, register = []) {
  const used = register.filter((r) => r.companyId === id).length;
  if (used) throw new Error(`لا يمكن حذف الشركة: موزع عليها ${used} طالب. انقلهم أولًا.`);
  await remove(COLLECTION, id);
}

// يربط اسم الشركة المكتوب بسجل الشركات (بالمعرّف أو بتطابق الاسم).
export function resolveCompany(companies, { companyId, organization } = {}) {
  if (companyId) {
    const byId = companies.find((c) => c.id === companyId);
    if (byId) return byId;
  }
  const key = companyKey(organization);
  return key ? companies.find((c) => companyKey(c.name) === key) || null : null;
}

// المقاعد والموزعون والمتبقي لكل شركة، إجمالًا ولكل تخصص.
export function companyUsage(companies, register) {
  return companies.map((c) => {
    const students = register.filter((r) => r.companyId === c.id);
    const total = (c.seats || []).reduce((a, x) => a + x.count, 0);
    const bySpec = (c.seats || []).map((x) => {
      const used = students.filter((r) => clean(r.specialization) === x.specialization).length;
      return { ...x, used, left: x.count - used };
    });
    return { ...c, assigned: students.length, totalSeats: total, left: total ? total - students.length : null, bySpec };
  });
}

// يقترح شركات للسجل من التوزيعة الحالية: الأسماء المؤكدة غير المسجلة.
export function companiesFromRegister(register, companies) {
  const known = new Set(companies.map((c) => companyKey(c.name)));
  const found = new Map();
  for (const r of register) {
    if (!r.organization || !r.confirmed) continue;
    const key = companyKey(r.organization);
    if (known.has(key)) continue;
    const item = found.get(key) || { name: clean(r.organization), location: clean(r.orgLocation), specs: new Map() };
    if (!item.location && r.orgLocation) item.location = clean(r.orgLocation);
    item.specs.set(clean(r.specialization), (item.specs.get(clean(r.specialization)) || 0) + 1);
    found.set(key, item);
  }
  return [...found.values()].map((x) => ({
    name: x.name,
    location: x.location,
    source: "ministry",
    seats: [...x.specs].map(([specialization, count]) => ({ specialization, count })),
  }));
}

// يثبّت companyId على التوزيعات غير المربوطة التي يطابق اسم شركتها شركة
// من القائمة، حتى يبقى الربط لو تغيّر اسم الشركة لاحقًا في السجل.
export async function linkPlacementsToCompanies(companies) {
  if (!companies.length) return 0;
  const byKey = new Map(companies.map((c) => [companyKey(c.name), c]));
  const updates = (await listPlacements())
    .filter((p) => !p.companyId && clean(p.organization) && byKey.has(companyKey(p.organization)))
    .map((p) => ({ ...p, companyId: byKey.get(companyKey(p.organization)).id }));
  if (updates.length) await bulkPut(COLLECTION, updates);
  return updates.length;
}

export async function addCompaniesFromRegister(register) {
  const companies = await listCompanies();
  const list = companiesFromRegister(register, companies).map((c) => normalizeCompany(c));
  if (list.length) {
    await bulkPut(COLLECTION, list);
    await linkPlacementsToCompanies(list);
  }
  return list;
}

// ---------- التحميل والدمج ----------
export async function getSettings() {
  return { ...DEFAULT_SETTINGS, ...((await get(COLLECTION, SETTINGS_ID)) || {}) };
}

export async function saveSettings(patch) {
  const next = { ...(await getSettings()), ...patch, id: SETTINGS_ID, kind: "settings", updatedAt: new Date().toISOString() };
  await save(COLLECTION, next);
  return next;
}

export async function listPlacements() {
  return (await listAll(COLLECTION)).filter((r) => r.kind === "placement");
}

export async function getPlacementForStudent(studentId) {
  return get(COLLECTION, placementId(studentId));
}

const isLevel3 = (s) => clean(s.level) === LEVEL;

// كل طالب مستوى ثالث في سجل مسار يظهر بالسجل، حتى لو لم تُنشأ له توزيعة بعد.
// الطلبة غير المسجلين في مسار لا يظهرون.
export function buildRegister(students, placements, companies = []) {
  const byStudent = new Map(placements.map((p) => [String(p.studentId), p]));
  const rows = students.filter(isLevel3).map((s) => {
    const p = byStudent.get(String(s.id)) || null;
    const company = p?.organization || p?.companyId ? resolveCompany(companies, p) : null;
    return {
      id: placementId(s.id),
      studentId: s.id,
      exists: !!p,
      name: s.name || p?.studentName || "",
      academicId: s.academicId || p?.academicId || "",
      section: s.section || p?.section || "",
      department: s.department || "",
      specialization: p?.specialization || s.department || "",
      organization: company?.name || p?.organization || "",
      orgLocation: p?.orgLocation || company?.location || "",
      companyId: company?.id || null,
      // الشركة مؤكدة ما لم تُعلَّم صراحة كملاحظة مبدئية.
      confirmed: !!(p?.organization || company) && p?.orgConfirmed !== false,
      recommended: p?.recommended || "",
      transportation: p?.transportation || "",
      iloName: p?.iloName || "",
      iloMobile: p?.iloMobile || "",
      busNo: p?.busNo || "",
      area: p?.area || "",
      gpa: p?.gpa || "",
      notes: p?.notes || "",
      order: p?.order ?? null,
      docs: p?.docs || {},
      history: p?.history || [],
      placement: p,
    };
  });
  rows.sort((a, b) => {
    const ao = a.order ?? Infinity;
    const bo = b.order ?? Infinity;
    if (ao !== bo) return ao - bo;
    return `${a.section} ${a.name}`.localeCompare(`${b.section} ${b.name}`, "ar");
  });
  return rows;
}

export function docsDone(row) {
  return DOCS.filter((d) => row.docs?.[d.key]?.done).length;
}

export function summarize(register) {
  const total = register.length;
  const assigned = register.filter((r) => r.organization).length;
  const docsComplete = register.filter((r) => docsDone(r) === DOCS.length).length;
  const changed = register.filter((r) => r.history.some((h) => h.type !== "assign")).length;
  const companies = new Set(register.map((r) => r.organization).filter(Boolean)).size;
  const tentative = register.filter((r) => r.organization && !r.confirmed).length;
  return { total, assigned, unassigned: total - assigned, tentative, docsComplete, changed, companies };
}

function basePlacement(student, existing) {
  return existing || {
    id: placementId(student.id),
    kind: "placement",
    studentId: student.id,
    academicId: student.academicId || "",
    studentName: student.name || "",
    section: student.section || "",
    specialization: student.department || "",
    docs: {},
    history: [],
    createdAt: new Date().toISOString(),
  };
}

// خطة الاستيراد: يطابق بالرقم الأكاديمي مع طلبة المستوى الثالث فقط.
// تغيّر الشركة عبر الاستيراد يُسجَّل في سجل الطالب بسبب «تحديث ملف التوزيعة».
export function planImport(rows, students, placements, { by = "", now = new Date() } = {}) {
  const byAcademic = new Map(students.filter(isLevel3).map((s) => [clean(s.academicId), s]));
  const existing = new Map(placements.map((p) => [String(p.studentId), p]));
  const records = [];
  const unmatched = [];
  let changed = 0;
  let settings = null;
  rows.forEach((row, i) => {
    const student = byAcademic.get(clean(row.academicId));
    if (!student) { unmatched.push(row); return; }
    if (!settings && (row.group || row.from || row.to || row.institution)) {
      settings = { group: row.group ? Number(row.group) || row.group : undefined, from: row.from || undefined, to: row.to || undefined, institution: row.institution || undefined };
    }
    let p = { ...basePlacement(student, existing.get(String(student.id))) };
    const before = clean(p.organization);
    p = applyOrganizationChange(p, {
      organization: row.organization,
      orgLocation: row.orgLocation,
      reason: before ? "تحديث من ملف التوزيعة" : "",
      by,
    }, now);
    if (before && before !== clean(row.organization)) changed++;
    for (const key of ["specialization", "section", "gpa", "area", "recommended", "transportation", "iloName", "iloMobile", "busNo"]) {
      if (row[key] !== undefined && row[key] !== "") p[key] = row[key];
    }
    if (typeof row.orgConfirmed === "boolean") p.orgConfirmed = row.orgConfirmed;
    p.order = Number(row.no) || i + 1;
    p.studentName = student.name || p.studentName;
    p.academicId = student.academicId || p.academicId;
    p.updatedAt = now.toISOString();
    records.push(p);
  });
  return { records, unmatched, changed, settings };
}

export async function importDistribution(rows, students, { by = "" } = {}) {
  const placements = await listPlacements();
  const plan = planImport(rows, students, placements, { by });
  if (plan.records.length) await bulkPut(COLLECTION, plan.records);
  if (plan.settings) {
    const patch = Object.fromEntries(Object.entries(plan.settings).filter(([, v]) => v !== undefined));
    await saveSettings(patch);
  }
  return plan;
}

async function loadOrCreate(student) {
  const current = await get(COLLECTION, placementId(student.id));
  return { ...basePlacement(student, current) };
}

export async function changeOrganization(student, change) {
  const p = await loadOrCreate(student);
  const next = applyOrganizationChange(p, change);
  if (change.companyId !== undefined) next.companyId = change.companyId || null;
  if (!clean(next.organization)) next.companyId = null;
  if (typeof change.confirmed === "boolean") next.orgConfirmed = change.confirmed;
  next.updatedAt = new Date().toISOString();
  await save(COLLECTION, next);
  return next;
}

export async function updatePlacementFields(student, fields) {
  const p = await loadOrCreate(student);
  const next = { ...p, updatedAt: new Date().toISOString() };
  for (const [key] of EDITABLE_FIELDS) if (fields[key] !== undefined) next[key] = clean(fields[key]);
  if (fields.specialization !== undefined) next.specialization = clean(fields.specialization);
  await save(COLLECTION, next);
  return next;
}

export async function setDocument(student, key, done, { by = "", now = new Date() } = {}) {
  if (!DOCS.some((d) => d.key === key)) throw new Error("مستند غير معروف.");
  const p = await loadOrCreate(student);
  const docs = { ...(p.docs || {}) };
  if (done) docs[key] = { done: true, date: todayIso(now), by: clean(by) };
  else delete docs[key];
  const next = { ...p, docs, updatedAt: now.toISOString() };
  await save(COLLECTION, next);
  return next;
}

// ---------- صفوف ملف التصدير ----------
const textOrNull = (v) => (clean(v) === "" ? null : clean(v));
const numOrText = (v) => {
  const t = clean(v);
  if (!t) return null;
  return /^\d+(\.\d+)?$/.test(t) && t.length < 12 && !t.startsWith("0") ? Number(t) : t;
};

// يرجع مصفوفة صفوف بنفس ترتيب EXPORT_COLUMNS. الرقم الشخصي والهواتف
// والاسم الإنجليزي تُقرأ من سجل الطالب (لا تُخزَّن في التدريب الميداني).
export function buildExportRows(register, students, settings) {
  const byId = new Map(students.map((s) => [String(s.id), s]));
  return register.map((r, i) => {
    const s = byId.get(String(r.studentId)) || {};
    const phones = Array.isArray(s.phones) ? s.phones.map(clean).filter(Boolean) : [];
    return {
      specialization: clean(r.specialization),
      hasOrganization: !!clean(r.organization) && r.confirmed !== false,
      values: [
        i + 1,
        numOrText(settings.group),
        textOrNull(settings.from),
        textOrNull(settings.to),
        textOrNull(settings.institution),
        textOrNull(s.civilId),
        textOrNull(r.specialization),
        numOrText(r.gpa),
        textOrNull(r.name),
        textOrNull(s.nameEn),
        numOrText(r.academicId),
        textOrNull(r.section),
        null,
        numOrText(phones[0]),
        numOrText(phones[1]),
        numOrText(phones[2]),
        numOrText(phones[3]),
        textOrNull(r.area),
        textOrNull(r.organization),
        textOrNull(r.orgLocation),
        textOrNull(r.recommended),
        textOrNull(r.transportation),
        textOrNull(r.iloName),
        numOrText(r.iloMobile),
        textOrNull(r.busNo),
      ],
    };
  });
}

export async function loadFieldTraining(listStudents) {
  const [students, records, settings] = await Promise.all([listStudents(), listAll(COLLECTION), getSettings()]);
  const placements = records.filter((r) => r.kind === "placement");
  const companies = records.filter((r) => r.kind === "company");
  const register = buildRegister(students, placements, companies);
  return { students, placements, companies, settings, register, summary: summarize(register), usage: companyUsage(companies, register) };
}
