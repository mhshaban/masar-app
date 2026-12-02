// التدريب الميداني «تكوين» لطلبة المستوى الثالث.
// سجل لكل طالب (kind: "placement") فيه جهة التدريب وبيانات التوزيعة وقائمة
// المستندات وسجل تغييرات الشركة، وسجل واحد لإعدادات الدفعة (id: "settings").
// لا نخزّن هنا أي بيانات حساسة (الرقم الشخصي/الهواتف): ملف التصدير يقرؤها
// من سجل الطالب لحظة التصدير فقط.
import { list as listAll, get, save, bulkPut } from "../../services/cloud-runtime.js?v=2026-09-06-field-values-1";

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
export function parseDistributionSheets(sheetNames, sheets) {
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
      const data = rows.slice(h + 1)
        .filter((r) => r && clean(r[cols.academicId]))
        .map((r) => {
          const row = {};
          for (const [key, idx] of Object.entries(cols)) row[key] = key === "from" || key === "to" ? excelDateText(r[idx]) : clean(r[idx]);
          return row;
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
export function buildRegister(students, placements) {
  const byStudent = new Map(placements.map((p) => [String(p.studentId), p]));
  const rows = students.filter(isLevel3).map((s) => {
    const p = byStudent.get(String(s.id)) || null;
    return {
      id: placementId(s.id),
      studentId: s.id,
      exists: !!p,
      name: s.name || p?.studentName || "",
      academicId: s.academicId || p?.academicId || "",
      section: s.section || p?.section || "",
      department: s.department || "",
      specialization: p?.specialization || s.department || "",
      organization: p?.organization || "",
      orgLocation: p?.orgLocation || "",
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
  return { total, assigned, unassigned: total - assigned, docsComplete, changed, companies };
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
      hasOrganization: !!clean(r.organization),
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
  const [students, placements, settings] = await Promise.all([listStudents(), listPlacements(), getSettings()]);
  const register = buildRegister(students, placements);
  return { students, placements, settings, register, summary: summarize(register) };
}
