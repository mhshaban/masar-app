import { notify } from "../shared/ui-states.js?v=2026-09-06-polish-1";
import { SCHOOL_NAME_AR, SCHOOL_NAME_EN } from "../forms/teacher-id-card.js?v=2026-12-02-teacher-id-1";
import { areaForBlock } from "./student-blocks.js?v=2026-12-09-student-id-1";

// بطاقة تعريف الطالب: نفس مقاس وتصميم بطاقة المعلم (CR80 طولية 54×85.6 مم،
// مسافة 7.5 مم للخرّامة فوق الشعار) لكن اللون حسب المسار: أحمر للصناعي
// وأخضر للتجاري. الحقول: الرقم الأكاديمي، المستوى، الشعبة، القسم، المنطقة
// والمجمع، المواصلات. لا رقم شخصي ولا هواتف.

const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const LOGO_URL = new URL("../../../icons/moe-logo.png", import.meta.url).href;
export const STUDENT_CARD_YEAR = "2026 – 2027";

const THEMES = {
  "الصناعي": { cls: "sidc-ind", main: "#8f1d26", dark: "#5e1219" },
  "التجاري": { cls: "sidc-com", main: "#1f5c3d", dark: "#123a26" },
};
const TRANSPORT_LABELS = {
  "الفترتان (الذهاب والعودة)": "ذهاب وعودة",
  "العودة من المدرسة فقط": "العودة فقط",
  "الذهاب إلى المدرسة فقط": "الذهاب فقط",
};

export function studentCardTrack(student = {}) {
  if (THEMES[student.track]) return student.track;
  return String(student.section || "").includes("تجر") ? "التجاري" : "الصناعي";
}

export function studentCardData(student = {}) {
  const clean = (value) => String(value ?? "").replace(/\s+/g, " ").trim();
  const block = clean(student.complexNumber);
  const transport = clean(student.transport);
  return {
    track: studentCardTrack(student),
    nameAr: clean(student.name),
    nameEn: clean(student.nameEn).replace(/\.$/, ""),
    academicId: clean(student.academicId || student.id),
    level: clean(student.level),
    section: clean(student.section),
    department: clean(student.department),
    block,
    area: clean(student.area) || areaForBlock(block),
    transport: transport ? (TRANSPORT_LABELS[transport] || transport) : "مواصلات خاصة",
    // للطالب ملاحظة في الإرشاد الاجتماعي: يتحول الشريط السفلي للكحلي كعلامة
    // للمعلمين فقط، دون كتابة الملاحظة نفسها على البطاقة.
    socialFlag: Boolean(clean(student.socialGuidance)),
  };
}

const PLACEHOLDER = `<svg viewBox="0 0 100 120" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><rect width="100" height="120" fill="#e9e6df"/><circle cx="50" cy="46" r="20" fill="#c4bcaa"/><path d="M12 120c3-26 18-40 38-40s35 14 38 40z" fill="#c4bcaa"/></svg>`;

const cell = (label, value, extra = "") => `<div class="sidc-cell${extra}"><span>${label}</span><b class="sidc-fit" data-cell="1">${value || "—"}</b></div>`;

export function studentCardMarkup(student, photoUrl = "") {
  const d = studentCardData(student);
  const theme = THEMES[d.track];
  const photo = photoUrl ? `<img src="${esc(photoUrl)}" alt="">` : PLACEHOLDER;
  const area = d.area
    ? `${esc(d.area)}${d.block ? `<small> · مجمع ${esc(d.block)}</small>` : ""}`
    : (d.block ? `مجمع ${esc(d.block)}` : "");
  return `<section class="sidc-card ${theme.cls}">
  <div class="sidc-top"><img class="sidc-logo" src="${LOGO_URL}" alt="">
    <div class="sidc-school"><div class="sidc-s-ar sidc-fit" data-max="48">${esc(SCHOOL_NAME_AR)}</div><div class="sidc-s-en">${esc(SCHOOL_NAME_EN)}</div></div></div>
  <div class="sidc-hero">
    <div class="sidc-tag sidc-r"><b>بطاقة طالب</b><span>STUDENT ID</span></div>
    <div class="sidc-tag sidc-l"><b>المسار ${esc(d.track)}</b><span>${STUDENT_CARD_YEAR}</span></div>
    <div class="sidc-ring"><div class="sidc-photo">${photo}</div></div>
  </div>
  <div class="sidc-body">
    <div class="sidc-name-ar sidc-fit" data-max="48.8">${esc(d.nameAr)}</div>
    ${d.nameEn ? `<div class="sidc-name-en sidc-fit" data-max="48.8">${esc(d.nameEn)}</div>` : ""}
    <div class="sidc-rule"><i></i><b></b><i></i></div>
    <div class="sidc-grid">
      ${cell("الرقم الأكاديمي", esc(d.academicId), " sidc-num")}${cell("المستوى", esc(d.level))}
      ${cell("الشعبة", esc(d.section))}${cell("القسم", esc(d.department))}
      ${cell("المنطقة", area)}${cell("المواصلات", esc(d.transport))}
    </div>
  </div>
  <div class="sidc-foot${d.socialFlag ? " sidc-flag" : ""}"></div>
</section>`;
}

const themeCss = Object.values(THEMES).map((t) => `.${t.cls}{--c1:${t.main};--c2:${t.dark};}`).join("");

export const STUDENT_CARD_CSS = `
  @page { size: 54mm 85.6mm; margin: 0; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { background: #fff; }
  body { font-family: "TheSans", "TheSans Plain", "Cairo", sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  ${themeCss}
  .sidc-card { width: 54mm; height: 85.6mm; position: relative; overflow: hidden; background: #fff; display: flex; flex-direction: column; page-break-after: always; break-after: page; }
  .sidc-card:last-child { page-break-after: auto; break-after: auto; }
  .sidc-top { height: 25mm; flex: none; display: flex; flex-direction: column; align-items: center; gap: 1.6mm; padding: 7.5mm 2.5mm 0; border-bottom: .5mm solid #c9a24d; }
  .sidc-logo { width: 44mm; }
  .sidc-school { flex: 1; width: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; border-top: .25mm solid #e5dcc4; padding-top: .45mm; }
  .sidc-s-ar { font-family: "TheSans Bold", "TheSans", "Cairo", sans-serif; font-weight: 700; color: var(--c1); font-size: 5.5pt; line-height: 1.3; }
  .sidc-s-en { direction: ltr; font-size: 4.9pt; color: #8a6d2b; margin-top: .2mm; }
  .sidc-hero { height: 18mm; flex: none; background: repeating-linear-gradient(45deg, rgba(255,255,255,.07) 0 .3mm, transparent .3mm 3.5mm), linear-gradient(160deg, var(--c1), var(--c2)); position: relative; display: flex; justify-content: center; }
  .sidc-tag { position: absolute; top: 2mm; display: flex; flex-direction: column; color: #fff; font-size: 5.2pt; line-height: 1.25; max-width: 14mm; }
  .sidc-tag b { font-family: "TheSans Bold", "TheSans", "Cairo", sans-serif; font-weight: 700; color: #c9a24d; font-size: 5.6pt; }
  .sidc-tag span { direction: ltr; opacity: .85; font-size: 4.6pt; letter-spacing: .2pt; }
  .sidc-r { right: 2.2mm; text-align: right; }
  .sidc-l { left: 2.2mm; text-align: left; align-items: flex-end; }
  .sidc-ring { position: absolute; top: 1.8mm; width: 18.6mm; height: 22.8mm; border-radius: 3mm; background: #c9a24d; padding: .7mm; box-shadow: 0 1mm 2mm rgba(0,0,0,.25); }
  .sidc-photo { width: 100%; height: 100%; border-radius: 2.4mm; overflow: hidden; background: #fff; border: .6mm solid #fff; }
  .sidc-photo img, .sidc-photo svg { width: 100%; height: 100%; object-fit: cover; object-position: center 20%; display: block; }
  .sidc-body { flex: 1; overflow: hidden; padding: 6.9mm 2.6mm 0; text-align: center; background: #f9f6ee; }
  .sidc-fit { white-space: nowrap; }
  .sidc-name-ar { font-family: "TheSans Bold", "TheSans", "Cairo", sans-serif; font-weight: 700; color: var(--c1); font-size: 10pt; line-height: 1.25; }
  .sidc-name-en { direction: ltr; color: #5b5b5b; font-size: 5.9pt; letter-spacing: .3pt; margin-top: .4mm; text-transform: uppercase; }
  .sidc-rule { display: flex; align-items: center; justify-content: center; gap: 1mm; margin: .5mm auto .7mm; }
  .sidc-rule i { width: 8mm; height: .25mm; background: #c9a24d; }
  .sidc-rule b { width: 1.3mm; height: 1.3mm; background: #c9a24d; transform: rotate(45deg); }
  .sidc-grid { display: grid; grid-template-columns: 1fr 1fr; gap: .65mm; }
  .sidc-cell { background: #fff; border: .25mm solid #e3d6b4; border-right: .8mm solid var(--c1); border-radius: 1.4mm; padding: .35mm 1.2mm .3mm; text-align: right; min-width: 0; overflow: hidden; }
  .sidc-cell span { display: block; font-size: 4.4pt; color: #8a6d2b; line-height: 1.1; }
  .sidc-cell b { display: block; font-family: "TheSans Bold", "TheSans", "Cairo", sans-serif; font-weight: 700; color: #2b2b2b; font-size: 6.2pt; line-height: 1.22; }
  .sidc-cell b small { font-family: "TheSans", "Cairo", sans-serif; font-weight: 400; color: #666; font-size: .9em; }
  .sidc-num b { letter-spacing: .4pt; }
  .sidc-foot { height: 3.2mm; flex: none; background: var(--c1); border-top: .7mm solid #c9a24d; }
  .sidc-foot.sidc-flag { background: #1b2d50; }
  @media screen { body { background: #d9dce3; display: flex; flex-wrap: wrap; gap: 6mm; padding: 6mm; } .sidc-card { border-radius: 3mm; box-shadow: 0 2px 10px rgba(0,0,0,.25); } }
  @media print { body { display: block; padding: 0; } .sidc-card { border-radius: 0; box-shadow: none; } }
`;

// تصغير الخط تلقائيًا حتى يبقى كل نص في سطر واحد داخل مكانه.
const FIT_SCRIPT = `function fitStudentCards(doc){var mm=96/25.4;var win=doc.defaultView;doc.querySelectorAll('.sidc-fit').forEach(function(el){var max=el.dataset.cell?el.parentElement.clientWidth-2.6*mm:parseFloat(el.dataset.max||48)*mm;var size=parseFloat(win.getComputedStyle(el).fontSize);el.style.display='inline-block';while(el.scrollWidth>max&&size>4){size-=.25;el.style.fontSize=size+'px';}el.style.display='';});}`;

export function studentCardsDocument(title, cards) {
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${esc(title)}</title>
    <link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;700&display=swap" rel="stylesheet">
    <style>${STUDENT_CARD_CSS}</style><script>${FIT_SCRIPT}</script></head><body>${cards.join("")}</body></html>`;
}

async function waitForAssets(doc) {
  const images = [...doc.images].map((img) => (img.complete ? Promise.resolve() : new Promise((resolve) => { img.onload = img.onerror = resolve; })));
  const fonts = Promise.all([400, 700].map((w) => doc.fonts.load(`${w} 12px "Cairo"`, "بطاقة"))).catch(() => {});
  await Promise.race([Promise.all([...images, fonts]), new Promise((resolve) => setTimeout(resolve, 15000))]);
  await doc.fonts.ready;
}

// entries: [{ student, photoUrl }] — الصورة data: URL حتى تعمل داخل نافذة الطباعة.
export async function printStudentCards(entries, { popup: existing } = {}) {
  const popup = existing || window.open("", "_blank");
  if (!popup) { notify("اسمح بفتح نافذة الطباعة في المتصفح."); return; }
  try {
    const title = entries.length === 1 ? `بطاقة الطالب - ${entries[0].student.name || ""}` : `بطاقات الطلبة (${entries.length})`;
    popup.document.open();
    popup.document.write(studentCardsDocument(title, entries.map(({ student, photoUrl }) => studentCardMarkup(student, photoUrl))));
    popup.document.close();
    await waitForAssets(popup.document);
    if (popup.closed) return;
    popup.fitStudentCards?.(popup.document);
    popup.requestAnimationFrame(() => { if (!popup.closed) { popup.focus(); popup.print(); } });
  } catch (error) { if (!popup.closed) popup.close(); notify(error.message || "تعذّرت الطباعة."); }
}
