// يعبّئ استمارة «الإحصائية الشاملة» الرسمية (src/templates/comprehensive-stats.xlsx)
// بنفس تنسيقها تمامًا: نفك ملف xlsx (zip)، نكتب القيم داخل خلايا الأوراق
// الموجودة (مع الإبقاء على نمط كل خلية s="..")، ثم نعيد ضغطه. لا مكتبة خارجية:
// SheetJS المجانية تُسقط التنسيق عند الكتابة.
import { createZip } from "../grades/zip-writer.js?v=2026-11-20-bulk-send-1";
import { GROUPS, LEVELS } from "./comprehensive-stats-service.js?v=2026-11-30-comprehensive-stats-1";

export const TEMPLATE_URL = "src/templates/comprehensive-stats.xlsx";
export const SHEET_FILES = {
  support: "xl/worksheets/sheet1.xml",
  career: "xl/worksheets/sheet2.xml",
  prep: "xl/worksheets/sheet3.xml",
  centers: "xl/worksheets/sheet4.xml",
  meetings: "xl/worksheets/sheet5.xml",
  participation: "xl/worksheets/sheet6.xml",
  summary: "xl/worksheets/sheet7.xml",
};

// ---------- zip ----------
async function inflateRaw(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function unzip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("ملف القالب ليس ملف Excel صالحًا.");
  const count = view.getUint16(eocd + 10, true);
  let pos = view.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const files = [];
  for (let n = 0; n < count; n++) {
    if (view.getUint32(pos, true) !== 0x02014b50) throw new Error("ملف القالب تالف.");
    const method = view.getUint16(pos + 10, true);
    const compSize = view.getUint32(pos + 20, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const localOffset = view.getUint32(pos + 42, true);
    const name = dec.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
    pos += 46 + nameLen + extraLen + commentLen;
    const lNameLen = view.getUint16(localOffset + 26, true);
    const lExtraLen = view.getUint16(localOffset + 28, true);
    const start = localOffset + 30 + lNameLen + lExtraLen;
    const raw = bytes.subarray(start, start + compSize);
    let data;
    if (method === 0) data = raw.slice();
    else if (method === 8) data = await inflateRaw(raw);
    else throw new Error(`طريقة ضغط غير مدعومة (${method}).`);
    if (!name.endsWith("/")) files.push({ name, bytes: data });
  }
  return files;
}

// ---------- خلايا ----------
const xmlEsc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const colIndex = (col) => [...col].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
const splitRef = (ref) => { const m = /^([A-Z]+)(\d+)$/.exec(ref); return { col: m[1], row: Number(m[2]) }; };

function cellXml(ref, attrs, value, formula) {
  const cleanAttrs = attrs.replace(/\s+t="[^"]*"/g, "");
  const f = formula ? `<f>${formula}</f>` : "";
  if (value == null || value === "") return f ? `<c r="${ref}"${cleanAttrs}>${f}</c>` : `<c r="${ref}"${cleanAttrs}/>`;
  if (typeof value === "number" && Number.isFinite(value)) return `<c r="${ref}"${cleanAttrs}>${f}<v>${value}</v></c>`;
  if (f) return `<c r="${ref}"${cleanAttrs} t="str">${f}<v>${xmlEsc(value)}</v></c>`;
  return `<c r="${ref}"${cleanAttrs} t="inlineStr"><is><t xml:space="preserve">${xmlEsc(value)}</t></is></c>`;
}

export function setCell(xml, ref, value) {
  const re = new RegExp(`<c r="${ref}"((?:\\s[^>]*?)?)(?:/>|>([\\s\\S]*?)</c>)`);
  const m = re.exec(xml);
  if (m) {
    const formula = /<f>([\s\S]*?)<\/f>/.exec(m[2] || "")?.[1] || null;
    return xml.slice(0, m.index) + cellXml(ref, m[1] || "", value, formula) + xml.slice(m.index + m[0].length);
  }
  if (value == null || value === "") return xml;
  const { col, row } = splitRef(ref);
  const newCell = cellXml(ref, "", value, null);
  const rowRe = new RegExp(`<row r="${row}"([^>]*?)(/>|>([\\s\\S]*?)</row>)`);
  const rm = rowRe.exec(xml);
  if (rm) {
    const attrs = rm[1].replace(/\/$/, "");
    const inner = rm[3] || "";
    const cells = [...inner.matchAll(/<c r="([A-Z]+)\d+"[\s\S]*?(?:\/>|<\/c>)/g)];
    const after = cells.find((c) => colIndex(c[1]) > colIndex(col));
    const nextInner = after ? inner.slice(0, after.index) + newCell + inner.slice(after.index) : inner + newCell;
    return xml.slice(0, rm.index) + `<row r="${row}"${attrs}>${nextInner}</row>` + xml.slice(rm.index + rm[0].length);
  }
  const rows = [...xml.matchAll(/<row r="(\d+)"/g)];
  const next = rows.find((r) => Number(r[1]) > row);
  const rowXml = `<row r="${row}">${newCell}</row>`;
  if (next) return xml.slice(0, next.index) + rowXml + xml.slice(next.index);
  return xml.replace("</sheetData>", `${rowXml}</sheetData>`).replace("<sheetData/>", `<sheetData>${rowXml}</sheetData>`);
}

const blank = (v) => (v == null ? null : v);

// صفوف بند واحد ضمن نطاقه بالاستمارة؛ ما يزيد عن السعة يُدمج بآخر صف.
export function fitRows(list, [first, last]) {
  const capacity = last - first + 1;
  if (list.length <= capacity) return list;
  const head = list.slice(0, capacity - 1);
  const rest = list.slice(capacity - 1);
  const add = (key) => { const v = rest.map((r) => r[key]).filter((x) => x != null); return v.length ? v.reduce((a, b) => a + b, 0) : null; };
  return [...head, {
    ...rest[0],
    title: rest.map((r) => r.title).join("، "),
    school: [...new Set(rest.map((r) => r.school).filter(Boolean))].join("، "),
    eventType: [...new Set(rest.map((r) => r.eventType).filter(Boolean))].join("، "),
    placements: rest.map((r) => r.placements).filter(Boolean).join("، "),
    students: add("students"), parents: add("parents"), progressed: add("progressed"), winners: add("winners"),
  }];
}

const pctText = (part, whole) => (part != null && whole ? `${Math.round((part / whole) * 1000) / 10}%` : null);

// يرجع {ملف الورقة: [[خلية، قيمة]...]} — منفصل عن الكتابة ليُختبر مباشرة.
export function buildCellMap(stats, { schoolName } = {}) {
  const cells = Object.fromEntries(Object.keys(SHEET_FILES).map((k) => [k, []]));
  const put = (sheet, ref, value) => cells[sheet].push([ref, blank(value)]);

  // ١) دعم الفئات + الجلسات
  put("support", "F8", stats.header.schoolTotal);
  put("support", "C9", stats.header.promotedCount);
  put("support", "F9", stats.header.partTimeCount);
  if (schoolName) put("support", "C8", schoolName);
  for (const group of GROUPS.support) {
    const list = fitRows(stats.byGroup("support", group.key), group.rows);
    for (let r = group.rows[0]; r <= group.rows[1]; r++) {
      const row = list[r - group.rows[0]];
      put("support", `C${r}`, row?.title || null);
      put("support", `D${r}`, row?.students ?? null);
      put("support", `E${r}`, row?.progressed ?? null);
      put("support", `F${r}`, row ? pctText(row.progressed, row.students) : null);
    }
  }
  const sessionCols = { l1: "C", l2: "D", l3: "F" };
  [["individual", 29], ["group", 30], ["parents", 31]].forEach(([type, r]) => {
    for (const { key } of LEVELS) put("support", `${sessionCols[key]}${r}`, stats.sessions[type][key]);
  });
  for (const { key } of LEVELS) put("support", `${sessionCols[key]}32`, stats.sessions.byLevel[key]);
  put("support", "C33", stats.sessions.total);

  // ٢) التوجيه المهني
  for (const group of GROUPS.career) {
    const list = fitRows(stats.byGroup("career", group.key), group.rows);
    for (let r = group.rows[0]; r <= group.rows[1]; r++) {
      const row = list[r - group.rows[0]];
      put("career", `C${r}`, row?.title || null);
      put("career", `D${r}`, row?.students ?? null);
      put("career", `E${r}`, row?.parents ?? null);
    }
  }
  put("career", "C33", stats.summary.careerEvents || null);

  // ٣) تهيئة طلبة الإعدادية
  const prepRange = GROUPS.prep[0].rows;
  const prep = fitRows(stats.byGroup("prep", "prep"), prepRange);
  for (let r = prepRange[0]; r <= prepRange[1]; r++) {
    const row = prep[r - prepRange[0]];
    put("prep", `B${r}`, row?.school || null);
    put("prep", `C${r}`, row ? (row.eventType || row.title || null) : null);
    put("prep", `D${r}`, row?.students ?? null);
    put("prep", `E${r}`, row?.parents ?? null);
  }
  put("prep", "B28", stats.summary.prepEvents || null);

  // ٤) المراكز: صف العدد ثم صف الطلبة لكل كتلة
  const centerCols = { l1: "B", l2: "D", l3: "F", total: "H" };
  [["t1", "remedial", 10], ["t1", "creative", 14], ["t2", "remedial", 18], ["t2", "creative", 22]].forEach(([term, kind, r]) => {
    const block = stats.centers[term][kind];
    for (const key of ["l1", "l2", "l3", "total"]) {
      put("centers", `${centerCols[key]}${r}`, block[key].count);
      put("centers", `${centerCols[key]}${r + 1}`, block[key].students);
    }
  });

  // ٥) لقاءات الوطنية / الآيلتس / إمكان
  [["national", 9], ["ielts", 12], ["imkan", 15]].forEach(([key, r]) => {
    put("meetings", `C${r}`, stats.meetings[key].count);
    put("meetings", `C${r + 1}`, stats.meetings[key].students);
  });

  // ٦) حصر المشاركات والجوائز
  const partRange = GROUPS.participation[0].rows;
  const parts = fitRows(stats.bySheet("participation"), partRange);
  for (let r = partRange[0]; r <= partRange[1]; r++) {
    const row = parts[r - partRange[0]];
    put("participation", `B${r}`, row?.title || null);
    put("participation", `C${r}`, row && row.group === "internal" ? "✓" : null);
    put("participation", `D${r}`, row && row.group === "external" ? "✓" : null);
    put("participation", `E${r}`, row?.students ?? null);
    put("participation", `F${r}`, row?.placements || null);
  }
  put("participation", "E55", stats.summary.participationStudents ?? 0);

  // ٧) الملخص
  const s = stats.summary;
  const summaryCells = {
    C10: s.supportLow, C11: s.supportMid, C12: s.supportHigh, C13: s.supportTotal,
    C14: s.supportStudents, C15: s.supportProgressed,
    C17: s.individual, C18: s.group, C19: s.parents, C20: s.sessionsTotal,
    C21: s.careerEvents, C22: s.careerStudents, C23: s.careerParents,
    C24: s.prepEvents, C25: s.prepSchools, C26: s.prepStudents, C27: s.prepParents,
    C28: s.remedialCenters, C29: s.creativeCenters, C30: s.remedialStudents, C31: s.creativeStudents,
    C32: s.nationalMeetings, C33: s.nationalStudents, C34: s.ieltsMeetings, C35: s.ieltsStudents,
    C36: s.imkanMeetings, C37: s.imkanStudents,
    C39: s.participations, C40: s.participationStudents, C41: s.winners,
  };
  for (const [ref, value] of Object.entries(summaryCells)) put("summary", ref, value === 0 ? null : value);
  return cells;
}

export async function fillComprehensiveWorkbook(templateBytes, stats, options = {}) {
  const files = await unzip(templateBytes);
  const cellMap = buildCellMap(stats, options);
  const dec = new TextDecoder();
  for (const [sheet, path] of Object.entries(SHEET_FILES)) {
    const file = files.find((f) => f.name === path);
    if (!file) throw new Error(`القالب لا يحتوي ورقة ${path}`);
    let xml = dec.decode(file.bytes);
    for (const [ref, value] of cellMap[sheet]) xml = setCell(xml, ref, value);
    file.bytes = xml;
  }
  // Excel يعيد حساب أي صيغة عند الفتح (SUM بالورقتين).
  const wb = files.find((f) => f.name === "xl/workbook.xml");
  if (wb) {
    wb.bytes = dec.decode(wb.bytes).replace(/<calcPr([^>]*?)\s*\/>/, (m, attrs) => (/fullCalcOnLoad/.test(attrs) ? m : `<calcPr${attrs} fullCalcOnLoad="1"/>`));
  }
  return createZip(files);
}

export async function exportComprehensiveWorkbook(stats, options = {}) {
  const res = await fetch(new URL(TEMPLATE_URL, document.baseURI), { cache: "no-cache" });
  if (!res.ok) throw new Error("تعذر تحميل قالب الاستمارة.");
  const bytes = new Uint8Array(await res.arrayBuffer());
  const out = await fillComprehensiveWorkbook(bytes, stats, options);
  const blob = new Blob([out], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = options.fileName || "الإحصائية الشاملة.xlsx";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
