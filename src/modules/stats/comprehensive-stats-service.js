// «الإحصائية الشاملة» لإدارة العمليات التعليمية: كل فعالية تُسجَّل بمسار
// تُحدَّد لها ورقتها وبندها بالاستمارة، ثم تُبنى الاستمارة كاملة منها.
// المصادر: صفوف comprehensiveStats (يدوية أو مرتبطة بإجراء من الخطة، وعدد
// طلبة الصف المرتبط يُقرأ من actionProgress.participantsCount)، وسجل
// الإعدادات (أرقام لا يحفظها مسار في مكان آخر: المراكز، الجلسات الجماعية...)،
// والمقابلات الفردية من caseSessions حسب مستوى الطالب.
// لا أرقام مخترعة: الخانة التي لا مصدر لها تبقى فارغة.
import { list as listAll, get, save, remove } from "../../services/cloud-runtime.js";

export const COLLECTION = "comprehensiveStats";
export const SETTINGS_ID = "settings";

export const SHEETS = [
  { key: "support", label: "برامج دعم فئات الطلبة" },
  { key: "career", label: "برامج وفعاليات التوجيه المهني" },
  { key: "prep", label: "برامج تهيئة طلبة الإعدادية" },
  { key: "centers", label: "المراكز العلاجية والإبداعية" },
  { key: "meetings", label: "لقاءات الوطنية والآيلتس وإمكان" },
  { key: "participation", label: "حصر المشاركات والجوائز" },
  { key: "summary", label: "الملخص" },
];

// البنود داخل كل ورقة بنفس ترتيب الاستمارة، مع صفوفها بملف Excel.
export const GROUPS = {
  support: [
    { key: "low", label: "دعم الطلبة متدني التحصيل (59.9 فأقل)", rows: [12, 16] },
    { key: "mid", label: "دعم الطلبة متوسطي التحصيل (60 - 89.9)", rows: [17, 20] },
    { key: "high", label: "دعم الطلبة المتفوقين (90 فأكثر)", rows: [21, 25] },
  ],
  career: [
    { key: "lecture", label: "محاضرات / ندوات توعوية", rows: [9, 13] },
    { key: "workshop", label: "ورش عمل", rows: [14, 17] },
    { key: "contest", label: "مسابقات", rows: [18, 20] },
    { key: "visit", label: "زيارات استطلاعية", rows: [21, 23] },
    { key: "exhibition", label: "معارض مهنية", rows: [24, 26] },
    { key: "media", label: "نشرات / مواد إعلامية", rows: [27, 29] },
    { key: "other", label: "أخرى", rows: [30, 32] },
  ],
  prep: [
    { key: "prep", label: "تهيئة طلبة المرحلة الإعدادية", rows: [10, 22] },
  ],
  meetings: [
    { key: "national", label: "لقاءات الامتحانات الوطنية" },
    { key: "ielts", label: "لقاءات امتحانات الآيلتس" },
    { key: "imkan", label: "لقاءات الدروس التعزيزية الافتراضية (إمكان)" },
  ],
  participation: [
    { key: "internal", label: "مشاركة داخلية", rows: [9, 54] },
    { key: "external", label: "مشاركة خارجية", rows: [9, 54] },
  ],
};

export const LEVELS = [
  { key: "l1", label: "المستوى الأول", match: "الأول" },
  { key: "l2", label: "المستوى الثاني", match: "الثاني" },
  { key: "l3", label: "المستوى الثالث", match: "الثالث" },
];

// خيارات «الإحصائية الشاملة» بمحرر الإجراء: قيمة واحدة "ورقة:بند".
export function tagOptions() {
  const options = [];
  for (const sheet of SHEETS) {
    for (const group of GROUPS[sheet.key] || []) {
      options.push({ value: `${sheet.key}:${group.key}`, sheet: sheet.label, label: group.label });
    }
  }
  return options;
}

export function parseTag(value) {
  const [sheet, group] = String(value || "").split(":");
  if (!GROUPS[sheet]?.some((g) => g.key === group)) return null;
  return { sheet, group };
}

export const actionRowId = (actionId) => `act-${actionId}`;

const num = (value) => {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};
const sum = (values) => {
  const list = values.filter((v) => v != null);
  return list.length ? list.reduce((a, b) => a + b, 0) : null;
};

function genRowId() {
  return `row-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export async function listRows() {
  const records = await listAll(COLLECTION);
  return records.filter((r) => r.kind === "row");
}

export async function getSettings() {
  return (await get(COLLECTION, SETTINGS_ID)) || { id: SETTINGS_ID, kind: "settings" };
}

export async function saveSettings(patch) {
  const current = await getSettings();
  const next = { ...current, ...patch, id: SETTINGS_ID, kind: "settings", updatedAt: new Date().toISOString() };
  await save(COLLECTION, next);
  return next;
}

export async function saveRow(row) {
  const tag = parseTag(`${row.sheet}:${row.group}`);
  if (!tag) throw new Error("حدد الورقة والبند بالاستمارة.");
  // أول صف لإجراء يأخذ المعرّف act-<id> (الذي يديره محرر الإجراء)، وأي صف
  // إضافي لنفس الإجراء (مثل زيارة كل مدرسة) يأخذ معرّفًا مستقلًا.
  let id = row.id;
  if (!id) id = row.actionId && !(await get(COLLECTION, actionRowId(row.actionId))) ? actionRowId(row.actionId) : genRowId();
  const current = (await get(COLLECTION, id)) || {};
  const next = {
    ...current,
    ...row,
    id,
    kind: "row",
    sheet: tag.sheet,
    group: tag.group,
    title: String(row.title ?? current.title ?? "").trim(),
    students: num(row.students),
    parents: num(row.parents),
    progressed: num(row.progressed),
    meetings: num(row.meetings),
    winners: num(row.winners),
    updatedAt: new Date().toISOString(),
  };
  if (!next.actionId && !next.title) throw new Error("اكتب مسمى الفعالية.");
  await save(COLLECTION, next);
  return next;
}

export async function removeRow(id) {
  await remove(COLLECTION, id);
}

export async function getActionTag(actionId) {
  const row = await get(COLLECTION, actionRowId(actionId));
  return row ? `${row.sheet}:${row.group}` : "";
}

// يُستدعى من محرر الإجراء: يربط الإجراء ببند بالاستمارة (أو يلغي الربط)
// مع الإبقاء على أي أرقام خاصة كُتبت للصف (أولياء الأمور، المدرسة...).
export async function setActionTag(actionId, value) {
  const id = actionRowId(actionId);
  const tag = parseTag(value);
  const existing = await get(COLLECTION, id);
  if (!tag) {
    if (existing) await remove(COLLECTION, id);
    return null;
  }
  if (existing && existing.sheet === tag.sheet && existing.group === tag.group) return existing;
  return saveRow({ ...(existing || {}), id, actionId, sheet: tag.sheet, group: tag.group });
}

// عدد المقابلات الفردية الموثقة (caseSessions) لكل مستوى، عبر حالة الطالب.
export function countSessionsByLevel({ sessions = [], cases = [], students = [] }) {
  const caseStudent = new Map(cases.map((c) => [c.id, c.studentId]));
  const studentLevel = new Map(students.map((s) => [String(s.id), s.level]));
  // الجلسة بحضور ولي الأمر (withParent) تُحسب جلسة لأولياء الأمور لا مقابلة فردية.
  const counts = { l1: 0, l2: 0, l3: 0, parents: { l1: 0, l2: 0, l3: 0 } };
  for (const session of sessions) {
    const level = studentLevel.get(String(caseStudent.get(session.caseId) ?? ""));
    const key = LEVELS.find((l) => l.match === level)?.key;
    if (!key) continue;
    if (session.withParent) counts.parents[key] += 1;
    else counts[key] += 1;
  }
  return counts;
}

// تصنيف طلبة المستوى الأول حسب معدل المرحلة الإعدادية (نفس حدود الاستمارة).
export function level1SupportCounts(students = []) {
  const counts = { low: 0, mid: 0, high: 0, unrated: 0 };
  for (const s of students) {
    if (String(s.level || "").trim() !== "الأول") continue;
    const avg = num(s.prepSchoolResults?.average);
    // بلا معدل إعدادية → متوسطي التحصيل (قرار القسم 2026-12-21).
    if (avg == null) { counts.unrated += 1; counts.mid += 1; }
    else if (avg >= 90) counts.high += 1;
    else if (avg >= 60) counts.mid += 1;
    else counts.low += 1;
  }
  return counts;
}

// يبني كل أرقام الاستمارة من المصادر (دالة نقية، تُختبر بلا قاعدة بيانات).
export function buildComprehensiveStats({ rows = [], settings = {}, entries = [], students = [], sessionCounts = { l1: 0, l2: 0, l3: 0 } }) {
  const entryById = new Map(entries.map((e) => [e.id, e]));
  // إجراء موزَّع على أكثر من صف: عدد طلبته لا يُنسخ لكل صف (حتى لا يتكرر)،
  // فكل صف يحتاج رقمه الخاص.
  const rowsPerAction = new Map();
  for (const r of rows) if (r.actionId) rowsPerAction.set(r.actionId, (rowsPerAction.get(r.actionId) || 0) + 1);
  const resolved = rows
    .filter((r) => parseTag(`${r.sheet}:${r.group}`))
    .filter((r) => !r.actionId || entryById.has(r.actionId))
    .map((r) => {
      const entry = r.actionId ? entryById.get(r.actionId) : null;
      const actionStudents = entry && rowsPerAction.get(r.actionId) === 1 ? num(entry.progress?.participantsCount) : null;
      return {
        ...r,
        title: r.title || entry?.action || "",
        projectTitle: entry?.project_title || "",
        students: r.students ?? actionStudents,
        studentsAuto: r.students == null,
        linked: !!entry,
      };
    })
    // الصفوف المستوردة من استمارة تبقى بترتيبها فيها (sourceSeq)، واليدوية بعدها.
    .sort((a, b) => String(a.date || "").localeCompare(String(b.date || ""))
      || (a.sourceSeq ?? Infinity) - (b.sourceSeq ?? Infinity) || 0
      || String(a.title).localeCompare(String(b.title), "ar"));

  // طلبة المستوى الأول ليس لهم معدل تراكمي بعد، فيُصنَّفون حسب معدل المرحلة
  // الإعدادية ويُضافون لأول صف في بندهم (دون زيادة عدد البرامج).
  const level1 = level1SupportCounts(students);
  for (const { key } of GROUPS.support) {
    const count = level1[key];
    if (!count) continue;
    const list = resolved.filter((r) => r.sheet === "support" && r.group === key);
    const target = list.find((r) => r.linked && r.studentsAuto) || list[0];
    if (!target) continue;
    target.level1Students = count;
    target.students = (num(target.students) ?? 0) + count;
  }

  const bySheet = (sheet) => resolved.filter((r) => r.sheet === sheet);
  const byGroup = (sheet, group) => resolved.filter((r) => r.sheet === sheet && r.group === group);

  // الجلسات: الفردية تُحسب من مسار ويمكن تعديلها يدويًا، والجماعية وأولياء الأمور يدوية.
  const s = settings.sessions || {};
  const sessions = {};
  for (const type of ["individual", "group", "parents"]) {
    sessions[type] = {};
    for (const { key } of LEVELS) {
      const manual = num(s[type]?.[key]);
      if (type === "individual") sessions[type][key] = manual ?? (sessionCounts[key] || null);
      // أولياء الأمور = المدخل يدويًا (لقاءات، اليوم المفتوح...) + جلسات الطلبة بحضور ولي الأمر.
      else if (type === "parents") {
        const auto = sessionCounts.parents?.[key] || 0;
        sessions[type][key] = manual == null && !auto ? null : (manual ?? 0) + auto;
      } else sessions[type][key] = manual;
    }
    sessions[type].total = sum(LEVELS.map(({ key }) => sessions[type][key]));
  }
  sessions.byLevel = Object.fromEntries(LEVELS.map(({ key }) => [key, sum(["individual", "group", "parents"].map((t) => sessions[t][key]))]));
  sessions.total = sum(LEVELS.map(({ key }) => sessions.byLevel[key]));

  const c = settings.centers || {};
  const centers = {};
  for (const term of ["t1", "t2"]) {
    centers[term] = {};
    for (const kind of ["remedial", "creative"]) {
      const block = {};
      for (const { key } of LEVELS) block[key] = { count: num(c[term]?.[kind]?.[key]?.count), students: num(c[term]?.[kind]?.[key]?.students) };
      block.total = { count: sum(LEVELS.map(({ key }) => block[key].count)), students: sum(LEVELS.map(({ key }) => block[key].students)) };
      centers[term][kind] = block;
    }
  }

  const meetings = {};
  for (const { key } of GROUPS.meetings) {
    const list = byGroup("meetings", key);
    meetings[key] = {
      rows: list,
      count: list.length ? sum(list.map((r) => r.meetings ?? 1)) : null,
      students: sum(list.map((r) => r.students)),
    };
  }

  const support = bySheet("support");
  const career = bySheet("career");
  const prep = bySheet("prep");
  const participation = bySheet("participation");
  const prepSchools = new Set(prep.map((r) => String(r.school || "").trim()).filter(Boolean));

  const header = {
    schoolTotal: num(settings.schoolTotal) ?? (students.length || null),
    promotedCount: num(settings.promotedCount),
    partTimeCount: num(settings.partTimeCount),
  };

  const summary = {
    supportLow: byGroup("support", "low").length,
    supportMid: byGroup("support", "mid").length,
    supportHigh: byGroup("support", "high").length,
    supportTotal: support.length,
    supportStudents: sum(support.map((r) => r.students)),
    supportProgressed: sum(support.map((r) => r.progressed)),
    individual: sessions.individual.total,
    group: sessions.group.total,
    parents: sessions.parents.total,
    sessionsTotal: sessions.total,
    careerEvents: career.length,
    careerStudents: sum(career.map((r) => r.students)),
    careerParents: sum(career.map((r) => r.parents)),
    prepEvents: prep.length,
    prepSchools: prepSchools.size,
    prepStudents: sum(prep.map((r) => r.students)),
    prepParents: sum(prep.map((r) => r.parents)),
    remedialCenters: sum([centers.t1.remedial.total.count, centers.t2.remedial.total.count]),
    creativeCenters: sum([centers.t1.creative.total.count, centers.t2.creative.total.count]),
    remedialStudents: sum([centers.t1.remedial.total.students, centers.t2.remedial.total.students]),
    creativeStudents: sum([centers.t1.creative.total.students, centers.t2.creative.total.students]),
    nationalMeetings: meetings.national.count,
    nationalStudents: meetings.national.students,
    ieltsMeetings: meetings.ielts.count,
    ieltsStudents: meetings.ielts.students,
    imkanMeetings: meetings.imkan.count,
    imkanStudents: meetings.imkan.students,
    participations: participation.length,
    participationStudents: sum(participation.map((r) => r.students)),
    winners: sum(participation.map((r) => r.winners)),
  };

  return { rows: resolved, bySheet, byGroup, header, sessions, centers, meetings, summary, level1 };
}

export async function loadComprehensiveStats() {
  const [{ listAgendaEntries }, { listStudents }, rows, settings, sessions, cases] = await Promise.all([
    import("../agenda/agenda-service.js?v=2026-09-13-period-order-fix-1"),
    import("../students/students-service.js?v=2026-08-31-record-edit-1"),
    listRows(),
    getSettings(),
    listAll("caseSessions"),
    listAll("guidanceCases"),
  ]);
  const [entries, students] = await Promise.all([listAgendaEntries(), listStudents()]);
  const sessionCounts = countSessionsByLevel({ sessions, cases, students });
  const rawRows = new Map(rows.map((r) => [r.id, r]));
  return { entries, settings, sessionCounts, rawRows, stats: buildComprehensiveStats({ rows, settings, entries, students, sessionCounts }) };
}
