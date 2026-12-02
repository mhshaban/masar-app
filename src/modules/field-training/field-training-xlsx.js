// تصدير ملف «التوزيعة» بنفس شكل الملف الأصلي تمامًا: القالب
// (src/templates/field-training-distribution.xlsx) نسخة من الملف الأصلي بلا
// بيانات، فيه صف العناوين ثم صفوف نموذجية فارغة تحمل تنسيق كل تخصص (لون
// الصف) وصف أخير يحمل لون خلية الشركة الخضراء. نقرأ أنماط تلك الصفوف ثم
// نكتب صفوف الطلبة بها ونحذف الصفوف النموذجية.
import { createZip } from "../grades/zip-writer.js?v=2026-11-20-bulk-send-1";
import { unzip } from "../stats/comprehensive-stats-xlsx.js?v=2026-11-30-comprehensive-stats-1";

export const TEMPLATE_URL = "src/templates/field-training-distribution.xlsx";
export const SHEET_PATH = "xl/worksheets/sheet1.xml";
// ترتيب الصفوف النموذجية في القالب (من الصف 2).
export const TEMPLATE_SPECS = [
  "الإلكترونيات", "الكهرباء", "السيارات", "الديزل", "التبريد والتكييف", "التشغيل المكني",
  "اللحام والفبركة", "تقنيات وصيانة الحاسوب", "وسائط متعددة", "المواد التجارية", "محاسبة",
];
const GREEN_ROW = TEMPLATE_SPECS.length + 2; // صف خلية الشركة الخضراء
const ORG_COL = 18; // العمود S (من 0)
const COLS = 25;

const xmlEsc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const colName = (i) => {
  let n = i + 1;
  let s = "";
  while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
};
const normSpec = (v) => String(v || "").replace(/\s+/g, " ").trim().replace(/^ال/, "").replace(/[إأآ]/g, "ا").replace(/ة$/, "ه");

function rowStyles(xml, r) {
  const m = new RegExp(`<row r="${r}"([^>]*)>([\\s\\S]*?)</row>`).exec(xml);
  if (!m) return null;
  const styles = new Array(COLS).fill(null);
  for (const c of m[2].matchAll(/<c r="([A-Z]+)\d+"([^>]*?)\/?>/g)) {
    const col = [...c[1]].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
    const s = /\ss="(\d+)"/.exec(c[2]);
    if (col < COLS && s) styles[col] = s[1];
  }
  return { attrs: m[1].replace(/\s*\bs="\d+"|\s*customFormat="1"/g, ""), styles };
}

function cellXml(ref, style, value) {
  const s = style != null ? ` s="${style}"` : "";
  if (value == null || value === "") return `<c r="${ref}"${s}/>`;
  if (typeof value === "number" && Number.isFinite(value)) return `<c r="${ref}"${s}><v>${value}</v></c>`;
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${xmlEsc(value)}</t></is></c>`;
}

export function fillSheetXml(xml, rows) {
  const samples = new Map();
  TEMPLATE_SPECS.forEach((spec, i) => samples.set(normSpec(spec), rowStyles(xml, i + 2)));
  const fallback = samples.get(normSpec("السيارات")) || rowStyles(xml, 2);
  const green = rowStyles(xml, GREEN_ROW);
  const out = rows.map((row, i) => {
    const r = i + 2;
    const sample = samples.get(normSpec(row.specialization)) || fallback;
    const cells = row.values.map((value, c) => {
      const style = c === ORG_COL && row.hasOrganization && green ? green.styles[c] : sample.styles[c];
      return cellXml(`${colName(c)}${r}`, style, value);
    }).join("");
    return `<row r="${r}"${sample.attrs}>${cells}</row>`;
  }).join("");
  const last = Math.max(rows.length + 1, 2);
  const header = /<row r="1"[\s\S]*?<\/row>/.exec(xml)?.[0] || "";
  let next = xml.replace(/<sheetData>[\s\S]*?<\/sheetData>/, `<sheetData>${header}${out}</sheetData>`);
  next = next.replace(/<autoFilter ref="[^"]*"/, `<autoFilter ref="A1:Y${last}"`);
  next = next.replace(/<dimension ref="[^"]*"/, `<dimension ref="A1:Y${last}"`);
  return next;
}

export function fixWorkbookXml(xml, lastRow) {
  return xml
    .replace(/(_xlnm\._FilterDatabase"[^>]*>[^<]*?\$A\$1:\$Y\$)\d+/, `$1${lastRow}`)
    .replace(/(_xlnm\.Print_Area"[^>]*>[^<]*?\$A\$1:\$Y\$)\d+/, `$1${lastRow}`);
}

export async function fillDistributionWorkbook(templateBytes, rows) {
  const files = await unzip(templateBytes);
  const dec = new TextDecoder();
  const sheet = files.find((f) => f.name === SHEET_PATH);
  if (!sheet) throw new Error("قالب التوزيعة لا يحتوي الورقة المطلوبة.");
  sheet.bytes = fillSheetXml(dec.decode(sheet.bytes), rows);
  const wb = files.find((f) => f.name === "xl/workbook.xml");
  if (wb) wb.bytes = fixWorkbookXml(dec.decode(wb.bytes), Math.max(rows.length + 1, 2));
  return createZip(files);
}

export async function exportDistributionWorkbook(rows, fileName) {
  const res = await fetch(new URL(TEMPLATE_URL, document.baseURI), { cache: "no-cache" });
  if (!res.ok) throw new Error("تعذر تحميل قالب ملف التوزيعة.");
  const out = await fillDistributionWorkbook(new Uint8Array(await res.arrayBuffer()), rows);
  const blob = new Blob([out], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName || "التوزيعة.xlsx";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
