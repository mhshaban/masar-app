// روابط التدريب الميداني «تكوين» مع باقي مسار:
// 1) تنبيه مرشدي الشعب (المرشد الأكاديمي للشعبة) بالمستندات الناقصة لطلبتهم.
// 2) ربط تلقائي بإجراء الخطة التنفيذية (actionProgress) وبند تقرير المتابعة
//    المرتبط به: سطر واحد مُعلَّم يُحدَّث بأرقام التوزيع والمستندات، ولا يُلمس
//    باقي ما كتبه المرشد في الملاحظة أو الملخص.
// 3) شهادات التدريب: سجل شهادات (قالب «شكر المعلمين والطلاب») للطلبة الموزعين
//    على شركة مؤكدة، يُفتح ويُطبع من «الشهادات».
import { get, save, list } from "../../services/cloud-runtime.js";
import { DOCS } from "./field-training-service.js?v=2026-12-02-field-training-3";

const clean = (v) => String(v ?? "").trim();
const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const arNum = (n) => String(n).replace(/\d/g, (d) => AR_DIGITS[d]);

// ---------- 1) تنبيه المرشدين ----------

// يجمع الطلبة الناقصة مستنداتهم حسب مرشد الشعبة (من سجل الطالب).
export function buildCounselorAlerts(register, students) {
  const byId = new Map(students.map((s) => [String(s.id), s]));
  const groups = new Map();
  for (const row of register) {
    const missing = DOCS.filter((d) => !row.docs?.[d.key]?.done).map((d) => d.label);
    if (!missing.length) continue;
    const c = byId.get(String(row.studentId))?.counselor || {};
    const name = clean(c.name) || "بدون مرشد مسجل";
    if (!groups.has(name)) groups.set(name, { name, email: clean(c.email), phone: clean(c.phone), department: clean(c.department), sections: new Map(), count: 0 });
    const g = groups.get(name);
    const section = row.section || "—";
    if (!g.sections.has(section)) g.sections.set(section, []);
    g.sections.get(section).push({ studentId: row.studentId, name: row.name, academicId: row.academicId, missing });
    g.count++;
  }
  return [...groups.values()]
    .map((g) => ({ ...g, sections: [...g.sections.entries()].sort((a, b) => a[0].localeCompare(b[0], "ar")).map(([section, rows]) => ({ section, students: rows.sort((a, b) => a.name.localeCompare(b.name, "ar")) })) }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "ar"));
}

export function counselorAlertText(group, settings = {}) {
  const lines = [
    `الأستاذ/ ${group.name} المحترم،`,
    "تحية طيبة وبعد،",
    `نرجو التكرم بمتابعة استكمال مستندات التدريب الميداني «تكوين»${settings.batchName ? ` (${settings.batchName})` : ""} لطلبة شعبتكم، وهي كالتالي:`,
  ];
  for (const sec of group.sections) {
    lines.push("", `شعبة ${sec.section}:`);
    sec.students.forEach((s, i) => lines.push(`${arNum(i + 1)}- ${s.name}: ${s.missing.join("، ")}`));
  }
  lines.push("", "شاكرين تعاونكم،", "قسم الإرشاد الأكاديمي");
  return lines.join("\n");
}

export function whatsappUrl(phone, text) {
  let digits = clean(phone).replace(/\D/g, "");
  if (digits.length === 8) digits = `973${digits}`;
  return digits ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}` : "";
}

export function mailtoUrl(email, subject, text) {
  return email ? `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}` : "";
}

// ---------- 2) الربط بالخطة وتقرير المتابعة ----------

export const AUTO_MARKER = "التدريب الميداني «تكوين» – متابعة آلية:";
export const DEFAULT_FOLLOWUP_ID = "followup-13";

export function planSyncLine(summary, settings = {}) {
  const confirmed = summary.assigned - summary.tentative;
  const period = settings.from && settings.to ? ` (${settings.from} إلى ${settings.to})` : "";
  return `${AUTO_MARKER} ${settings.batchName || "الدفعة الحالية"}${period}: وُزّع ${summary.assigned} من ${summary.total} طالبًا على ${summary.companies} جهة تدريب (${confirmed} بموافقة مؤكدة)، واكتملت مستندات ${summary.docsComplete} طالبًا.`;
}

// يستبدل السطر المعلَّم إن وُجد، وإلا يضيفه في آخر النص.
export function upsertAutoLine(text, line) {
  const lines = String(text || "").split("\n");
  const idx = lines.findIndex((l) => l.trim().startsWith(AUTO_MARKER));
  if (idx >= 0) lines[idx] = line;
  else if (lines.join("").trim()) lines.push(line);
  else return line;
  return lines.join("\n");
}

// "15-4-2027" أو "2027-04-15" ← "2027-04-15".
export function toIsoDate(value) {
  const v = clean(value);
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(v);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(v);
  return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : "";
}

const STATUS_RANK = { not_started: 0, ongoing: 1, done: 2 };

// يحسب التعديل المطلوب على الإجراء والبند، أو null لكل منهما إن لم يتغير شيء.
export function buildPlanSync({ summary, settings = {}, progress = {}, followUp = null, today }) {
  const line = planSyncLine(summary, settings);
  const end = toIsoDate(settings.to);
  const finished = !!end && today > end;
  const target = finished ? "done" : "ongoing";
  const keepStatus = (s) => (STATUS_RANK[s] ?? 0) > STATUS_RANK[target] ? s : target;
  const followUpItemId = progress.followUpItemId || settings.followUpItemId || DEFAULT_FOLLOWUP_ID;

  const progressPatch = {};
  const proofNote = upsertAutoLine(progress.proofNote, line);
  if (proofNote !== (progress.proofNote || "")) progressPatch.proofNote = proofNote;
  const status = keepStatus(progress.status || "not_started");
  if (status !== progress.status) progressPatch.status = status;
  if (status === "done" && !progress.completedDate) progressPatch.completedDate = end;
  if (summary.total && Number(progress.participantsCount) !== summary.total) progressPatch.participantsCount = summary.total;
  if (!progress.followUpItemId) progressPatch.followUpItemId = followUpItemId;

  let followUpPatch = null;
  if (followUp) {
    followUpPatch = {};
    const manualSummary = upsertAutoLine(followUp.manualSummary, line);
    if (manualSummary !== (followUp.manualSummary || "")) followUpPatch.manualSummary = manualSummary;
    // البند يغطي أنشطة أخرى أيضًا: لا نغيّر عدد مشاركيه، ولا ننزل حالته.
    if (!followUp.manualStatus || followUp.manualStatus === "not_started") followUpPatch.manualStatus = "ongoing";
    if (!Object.keys(followUpPatch).length) followUpPatch = null;
  }
  return { line, followUpItemId, progressPatch: Object.keys(progressPatch).length ? progressPatch : null, followUpPatch };
}

const normalize = (v) => clean(v).replace(/[إأآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي");

// إجراء الخطة الخاص بالتدريب الميداني: المحفوظ بإعدادات الدفعة، وإلا أول إجراء نصه فيه «التدريب الميداني».
export function findPlanAction(projects, settings = {}) {
  for (const p of projects) {
    for (const a of p.actions || []) {
      const id = `${p.id}-a${a.no}`;
      if (settings.planActionId ? id === settings.planActionId : normalize(a.action).includes(normalize("التدريب الميداني"))) {
        return { id, projectTitle: p.project_title || "", action: a.action || "" };
      }
    }
  }
  return null;
}

export async function syncPlanAndFollowUp({ summary, settings }, { today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Bahrain" }) } = {}) {
  const action = findPlanAction(await list("departmentPlanProjects"), settings);
  if (!action) return { action: null, changed: false };
  const progress = (await get("actionProgress", action.id)) || { id: action.id, status: "not_started" };
  const followUpId = progress.followUpItemId || settings.followUpItemId || DEFAULT_FOLLOWUP_ID;
  const followUp = await get("followUpItems", followUpId);
  const plan = buildPlanSync({ summary, settings, progress, followUp, today });
  if (plan.progressPatch) await save("actionProgress", { ...progress, ...plan.progressPatch, id: action.id });
  if (plan.followUpPatch) await save("followUpItems", { ...followUp, ...plan.followUpPatch, id: followUpId });
  return { action, followUpId, followUp, line: plan.line, changed: !!(plan.progressPatch || plan.followUpPatch) };
}

// ---------- 3) شهادات التدريب ----------

export const CERTIFICATE_TEMPLATE = "staff";
const SCHOOL = "بمدرسة الشيخ عبدالله بن عيسى آل خليفة الثانوية الصناعية للبنين";
const MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];

function longDate(value) {
  const iso = toIsoDate(value);
  if (!iso) return clean(value);
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

// المؤهلون: موزعون على شركة مؤكدة (لاحقًا: ويستوفون شرط الحضور).
export function certificateEligible(register) {
  return register.filter((r) => r.organization && r.confirmed);
}

export function buildTrainingCertificate(rows, settings = {}, { date } = {}) {
  const from = longDate(settings.from);
  const to = longDate(settings.to);
  const period = from && to ? `خلال الفترة من ${from} إلى ${to}م` : "";
  return {
    templateKey: CERTIFICATE_TEMPLATE,
    title: `شهادات التدريب الميداني «تكوين»${settings.batchName ? ` - ${settings.batchName}` : ""}`,
    date: date || toIsoDate(settings.to) || "",
    settings: {
      intro: `يسر الإرشاد والتوجيه والتدريب الميداني\n${SCHOOL}\nأن تشهد بأن`,
      body: ["قد أتمّ بنجاح برنامج التدريب الميداني «تكوين»", "بالتعاون مع مؤسسات سوق العمل", period].filter(Boolean).join("\n"),
      closing: "متمنين له دوام التوفيق والنجاح",
    },
    recipients: rows
      .slice()
      .sort((a, b) => a.section.localeCompare(b.section, "ar") || a.name.localeCompare(b.name, "ar"))
      .map((r) => ({ name: r.name, title: "الطالب", sub: [r.section && `شعبة ${r.section}`, r.organization && `جهة التدريب: ${r.organization}`].filter(Boolean).join(" | "), average: "" })),
  };
}

