import { notify } from "../shared/ui-states.js?v=2026-09-06-polish-1";

// بطاقة تعريف المعلم (طولية بمقاس البطاقة القياسي CR80 ‏54×85.6 مم):
// شعار الوزارة ثم اسم المدرسة باللغتين، صورة المعلم بإطار ذهبي على خلفية كحلية،
// الاسم والقسم باللغتين. فوق الشعار مسافة فارغة 7.5 مم لمكان الخرّامة.
// خط TheSans يُستخدم إن كان مثبّتًا على الجهاز، وCairo احتياطي.

const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const LOGO_URL = new URL("../../../icons/moe-logo.png", import.meta.url).href;

export const SCHOOL_NAME_AR = "مدرسة الشيخ عبدالله بن عيسى آل خليفة الثانوية الصناعية للبنين";
export const SCHOOL_NAME_EN = "Shaikh Abdulla bin Isa Al-Khalifa Secondary School";

// تصحيح إملائي للعرض على البطاقة فقط (لا يغيّر سجل المعلم).
const DEPT_AR_FIX = {
  "الارشاد الاكاديمي والتوجيه المهني": "الإرشاد الأكاديمي والتوجيه المهني",
  "الإجتماعيات": "الاجتماعيات",
};
// المسمى الوظيفي: تصحيحات إملائية ومسميات إنجليزية أوضح للعرض على البطاقة فقط.
const JOB_AR_FIX = {
  "اختصاصي ارشاد إجتماعي": "اختصاصي إرشاد اجتماعي",
  "فني مصادرالتعلم": "فني مصادر التعلم",
  "فني مختبرالحاسوب أول": "فني مختبر الحاسوب أول",
  "قائم بأعمال مدرس اول": "قائم بأعمال مدرس أول",
  "اخصائي ضمان الجودة": "أخصائي ضمان الجودة",
  "رئيس الشئون الإدارية والمالية": "رئيس الشؤون الإدارية والمالية",
  "منسق الشئون الإدارية والمالية": "منسق الشؤون الإدارية والمالية",
};
const JOB_EN_BY_AR = {
  "منسق القسم": "Department Coordinator",
  "مرشد مهني": "Vocational Counselor",
  "مرشد أكاديمي": "Academic Counselor",
  "أخصائي ضمان الجودة": "Quality Assurance Specialist",
  "فني معلومات أول": "Senior Information Technician",
  "فني مختبر الحاسوب أول": "Senior Computer Lab Technician",
  "مراسل": "Messenger",
  "اختصاصي إرشاد اجتماعي": "Social Guidance Specialist",
};
const KEEP_UPPER = new Set(["CPD", "IT", "ICT", "QA"]);

export function departmentEn(value) {
  const text = String(value || "").replace(/MATHMATICS/gi, "MATHEMATICS").replace(/\s+/g, " ").trim();
  return text.split(" ").map((word) => {
    if (KEEP_UPPER.has(word.toUpperCase()) || /^[&-]$/.test(word)) return word;
    if (/^(and|of)$/i.test(word)) return word.toLowerCase();
    return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
  }).join(" ");
}

export function teacherCardData(teacher = {}) {
  const clean = (value) => String(value || "").replace(/\s+/g, " ").trim();
  const deptAr = clean(teacher.department);
  const rawJob = clean(teacher.jobTitle);
  const jobAr = JOB_AR_FIX[rawJob] || rawJob;
  return {
    nameAr: clean(teacher.name),
    nameEn: clean(teacher.nameEn).replace(/\.$/, ""),
    deptAr: DEPT_AR_FIX[deptAr] || deptAr,
    deptEn: departmentEn(teacher.departmentEn),
    jobAr,
    jobEn: JOB_EN_BY_AR[jobAr] || departmentEn(teacher.jobTitleEn),
  };
}

const PLACEHOLDER = `<svg viewBox="0 0 100 120" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><rect width="100" height="120" fill="#e6e9f0"/><circle cx="50" cy="46" r="20" fill="#b7bfcf"/><path d="M12 120c3-26 18-40 38-40s35 14 38 40z" fill="#b7bfcf"/></svg>`;

export function teacherCardMarkup(teacher, photoUrl = "") {
  const d = teacherCardData(teacher);
  const photo = photoUrl ? `<img src="${esc(photoUrl)}" alt="">` : PLACEHOLDER;
  const dept = d.deptAr || d.deptEn
    ? `<div class="idc-dept">${d.deptAr ? `<span class="idc-d-ar idc-fit" data-max="41">${esc(d.deptAr)}</span>` : ""}${d.deptEn ? `<span class="idc-d-en idc-fit" data-max="41">${esc(d.deptEn)}</span>` : ""}</div>`
    : "";
  return `<section class="idc-card">
  <div class="idc-top"><img class="idc-logo" src="${LOGO_URL}" alt="">
    <div class="idc-school"><div class="idc-s-ar idc-fit" data-max="48">${esc(SCHOOL_NAME_AR)}</div><div class="idc-s-en">${esc(SCHOOL_NAME_EN)}</div></div></div>
  <div class="idc-hero"><div class="idc-ring"><div class="idc-photo">${photo}</div></div></div>
  <div class="idc-body">
    <div class="idc-name-ar idc-fit" data-max="48">${esc(d.nameAr)}</div>
    ${d.nameEn ? `<div class="idc-name-en idc-fit" data-max="48">${esc(d.nameEn)}</div>` : ""}
    ${d.jobAr || d.jobEn ? `<div class="idc-job idc-fit${(d.jobAr.length + d.jobEn.length) > 42 ? " idc-job2" : ""}" data-max="48">${d.jobAr ? `<b>${esc(d.jobAr)}</b>` : ""}${d.jobAr && d.jobEn ? "<i></i>" : ""}${d.jobEn ? `<span>${esc(d.jobEn)}</span>` : ""}</div>` : ""}
    <div class="idc-rule"><i></i><b></b><i></i></div>
    ${dept}
  </div>
  <div class="idc-foot"></div>
</section>`;
}

export const TEACHER_CARD_CSS = `
  @page { size: 54mm 85.6mm; margin: 0; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { background: #fff; }
  body { font-family: "TheSans", "TheSans Plain", "Cairo", sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .idc-card { width: 54mm; height: 85.6mm; position: relative; overflow: hidden; background: #fff; display: flex; flex-direction: column; page-break-after: always; break-after: page; }
  .idc-card:last-child { page-break-after: auto; break-after: auto; }
  .idc-top { height: 25mm; display: flex; flex-direction: column; align-items: center; gap: 1.6mm; padding: 7.5mm 2.5mm 0; border-bottom: .5mm solid #c9a24d; }
  .idc-logo { width: 44mm; }
  .idc-school { flex: 1; width: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; border-top: .25mm solid #e5dcc4; padding-top: .45mm; }
  .idc-s-ar { font-family: "TheSans Bold", "TheSans", "Cairo", sans-serif; font-weight: 700; color: #1b2d50; font-size: 5.5pt; line-height: 1.3; }
  .idc-s-en { direction: ltr; font-size: 4.9pt; color: #8a6d2b; margin-top: .2mm; }
  .idc-hero { height: 21mm; background: #1b2d50 repeating-linear-gradient(45deg, rgba(255,255,255,.05) 0 .3mm, transparent .3mm 3.5mm); position: relative; display: flex; justify-content: center; }
  .idc-ring { position: absolute; top: 2.3mm; width: 21.6mm; height: 25.9mm; border-radius: 3mm; background: #c9a24d; padding: .7mm; box-shadow: 0 1mm 2mm rgba(0,0,0,.25); }
  .idc-photo { width: 100%; height: 100%; border-radius: 2.4mm; overflow: hidden; background: #fff; border: .6mm solid #fff; }
  .idc-photo img, .idc-photo svg { width: 100%; height: 100%; object-fit: cover; object-position: center 25%; display: block; }
  .idc-body { flex: 1; overflow: hidden; padding: 8.1mm 3mm 0; text-align: center; background: #f9f6ee; }
  .idc-fit { white-space: nowrap; }
  .idc-name-ar { font-family: "TheSans Bold", "TheSans", "Cairo", sans-serif; font-weight: 700; color: #1b2d50; font-size: 10.5pt; line-height: 1.25; }
  .idc-name-en { direction: ltr; color: #4a5876; font-size: 6.6pt; letter-spacing: .35pt; margin-top: .6mm; text-transform: uppercase; }
  .idc-rule { display: flex; align-items: center; justify-content: center; gap: 1mm; margin: .8mm auto; }
  .idc-job { display: flex; align-items: center; justify-content: center; gap: 1.2mm; margin-top: .7mm; color: #8a6d2b; font-size: 6.4pt; line-height: 1.2; }
  .idc-job b { font-family: "TheSans Bold", "TheSans", "Cairo", sans-serif; font-weight: 700; }
  .idc-job i { width: .9mm; height: .9mm; border-radius: 50%; background: #c9a24d; flex: none; }
  .idc-job span { direction: ltr; font-size: .86em; letter-spacing: .15pt; }
  .idc-job2 { flex-direction: column; gap: 0; line-height: 1.08; font-size: 5.9pt; margin-top: .5mm; }
  .idc-job2 i { display: none; }
  .idc-job2 + .idc-rule { margin: .45mm auto; }
  .idc-rule i { width: 8mm; height: .25mm; background: #c9a24d; }
  .idc-rule b { width: 1.4mm; height: 1.4mm; background: #c9a24d; transform: rotate(45deg); }
  .idc-dept { max-width: 48mm; display: inline-flex; flex-direction: column; align-items: center; border: .3mm solid #c9a24d; border-radius: 2mm; padding: .8mm 3.5mm; background: #fff; }
  .idc-d-ar { font-family: "TheSans Bold", "TheSans", "Cairo", sans-serif; font-weight: 700; color: #1b2d50; font-size: 7.4pt; }
  .idc-d-en { direction: ltr; font-size: 5.6pt; color: #7a6326; margin-top: .2mm; }
  .idc-foot { height: 3.2mm; background: #1b2d50; border-top: .7mm solid #c9a24d; }
  @media screen { body { background: #d9dce3; display: flex; flex-wrap: wrap; gap: 6mm; padding: 6mm; } .idc-card { border-radius: 3mm; box-shadow: 0 2px 10px rgba(0,0,0,.25); } }
  @media print { body { display: block; padding: 0; } .idc-card { border-radius: 0; box-shadow: none; } }
`;

// تصغير الخط تلقائيًا حتى يبقى الاسم/القسم الطويل في سطر واحد.
const FIT_SCRIPT = `function fitTeacherCards(doc){var mm=96/25.4;doc.querySelectorAll('.idc-fit').forEach(function(el){var max=parseFloat(el.dataset.max||48)*mm;var size=parseFloat(doc.defaultView.getComputedStyle(el).fontSize);el.style.display=doc.defaultView.getComputedStyle(el).display==='flex'?'inline-flex':'inline-block';while(el.scrollWidth>max&&size>4){size-=.25;el.style.fontSize=size+'px';}el.style.display='';});}`;

export function teacherCardsDocument(title, cards) {
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${esc(title)}</title>
    <link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;700&display=swap" rel="stylesheet">
    <style>${TEACHER_CARD_CSS}</style><script>${FIT_SCRIPT}</script></head><body>${cards.join("")}</body></html>`;
}

async function waitForAssets(doc) {
  const images = [...doc.images].map((img) => (img.complete ? Promise.resolve() : new Promise((resolve) => { img.onload = img.onerror = resolve; })));
  const fonts = Promise.all([400, 700].map((w) => doc.fonts.load(`${w} 12px "Cairo"`, "بطاقة"))).catch(() => {});
  await Promise.race([Promise.all([...images, fonts]), new Promise((resolve) => setTimeout(resolve, 8000))]);
  await doc.fonts.ready;
}

// بطاقات المعلمين اللي ما عندهم صورة ما تنصدر (طلب رئيس القسم ٢٠٢٦-١٢-٢٠):
// يرجع البطاقات اللي فيها صورة، وأسماء اللي تخطيناهم عشان نبلّغ المستخدم.
export function splitCardEntries(entries = []) {
  const ready = [];
  const skipped = [];
  for (const entry of entries) {
    if (entry?.photoUrl) ready.push(entry);
    else skipped.push(String(entry?.teacher?.name || "").replace(/\s+/g, " ").trim() || "بدون اسم");
  }
  return { ready, skipped };
}

export function skippedCardsMessage(skipped = [], printed = 0) {
  if (!skipped.length) return "";
  const names = skipped.slice(0, 5).join("، ") + (skipped.length > 5 ? ` و${skipped.length - 5} غيرهم` : "");
  if (!printed) return skipped.length === 1 ? `ما في صورة لـ ${names}، فما انصدرت بطاقة.` : `ما في صور لأي معلم من المختارين (${skipped.length})، فما انصدرت بطاقات.`;
  return `تم إصدار ${printed} بطاقة، وتخطي ${skipped.length} بدون صورة: ${names}.`;
}

// entries: [{ teacher, photoUrl }]. الصورة data: URL حتى تعمل داخل نافذة الطباعة.
export async function printTeacherCards(entries, { popup: existing } = {}) {
  const popup = existing || window.open("", "_blank");
  if (!popup) { notify("اسمح بفتح نافذة الطباعة في المتصفح."); return; }
  try {
    const title = entries.length === 1 ? `بطاقة المعلم - ${entries[0].teacher.name || ""}` : `بطاقات المعلمين (${entries.length})`;
    popup.document.open();
    popup.document.write(teacherCardsDocument(title, entries.map(({ teacher, photoUrl }) => teacherCardMarkup(teacher, photoUrl))));
    popup.document.close();
    await waitForAssets(popup.document);
    if (popup.closed) return;
    popup.fitTeacherCards?.(popup.document);
    popup.requestAnimationFrame(() => { if (!popup.closed) { popup.focus(); popup.print(); } });
  } catch (error) { if (!popup.closed) popup.close(); notify(error.message || "تعذّرت الطباعة."); }
}

// تصغير الصورة قبل وضعها في البطاقة (صور المجلد قد تصل لعدة ميغابايت).
export async function shrinkPhoto(blob, width = 420) {
  try {
    const bitmap = await createImageBitmap(blob);
    const scale = Math.min(1, width / bitmap.width);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    return canvas.toDataURL("image/jpeg", 0.88);
  } catch { return blobToDataUrl(blob); }
}

export function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
