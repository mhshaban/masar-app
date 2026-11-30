// واجهات سياسات الانضباط المشتركة: مرجع البنود الـ١٢، بطاقة إجراءات البند
// المخالَف، وصفحة التعهد المطبوعة. التنسيق داخل الوحدة نفسها (DP_STYLES)
// بدل design-system.css حتى لا تتداخل مع أعمال أخرى على نفس الملف.
import {
  DISCIPLINE_POLICIES, POLICIES_TITLE, PLEDGE_TITLE, PLEDGE_TEXT, policyByNo,
} from "./discipline-policies.js?v=2026-11-30-discipline-1";

const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const DP_STYLES = `<style data-dp-styles>
  .dp-ref { display:flex; flex-direction:column; gap:12px; }
  .dp-item { border:1px solid var(--border); border-radius:12px; background:var(--surface); overflow:hidden; }
  .dp-item-head { display:flex; align-items:center; gap:10px; padding:10px 14px; background:var(--teal-900); color:#fff; font-weight:800; font-size:14px; }
  .dp-no { display:inline-flex; align-items:center; justify-content:center; min-width:26px; height:26px; border-radius:50%; background:var(--clay-500); color:var(--on-gold); font-size:13px; }
  .dp-item-body { padding:10px 16px 12px; font-size:13px; line-height:1.9; }
  .dp-item-body h4 { margin:6px 0 2px; font-size:13px; color:var(--teal-700); }
  .dp-item-body ul { margin:0; padding-inline-start:20px; }
  .dp-actions { margin-top:8px; padding:8px 12px; border-radius:9px; background:var(--warning-bg); border:1px solid #f0dcae; }
  .dp-actions strong { display:block; font-size:12px; color:var(--warning); margin-bottom:2px; }
  .dp-actions ul { margin:0; padding-inline-start:18px; font-size:12.5px; }
  .dp-toc { display:flex; flex-wrap:wrap; gap:6px; margin-bottom:4px; }
  .dp-toc a { font-size:12px; padding:4px 10px; border-radius:100px; border:1px solid var(--border); text-decoration:none; color:inherit; background:var(--surface); }
  .dp-item.dp-hl { outline:3px solid var(--clay-500); }
  .dp-pledge-box { padding:10px 14px; border-radius:10px; background:var(--paper-100); font-size:13px; line-height:1.9; }
  .dp-late { color:var(--critical); font-weight:700; }
  /* الصفحة المطبوعة */
  .dp-print { color:#000; background:#fff; font-family:"Cairo","Segoe UI",Tahoma,Arial,sans-serif; }
  .dp-sheet { width:210mm; min-height:297mm; padding:10mm 13mm; box-sizing:border-box; margin:0 auto 8mm; background:#fff; box-shadow:0 0 0 1px #ddd; }
  .dp-sheet + .dp-sheet { break-before:page; page-break-before:always; }
  .dp-sheet .dp-dept { text-align:center; font-size:9.5pt; color:#2c3e6b; font-weight:700; }
  .dp-sheet h1 { text-align:center; margin:2mm 0 3mm; font-size:17pt; color:#1a2744; }
  .dp-band { background:#1a2744; color:#fff; font-weight:800; font-size:10.5pt; padding:1.2mm 3mm; margin:2.4mm 0 1.2mm; border-inline-start:2.2mm solid #c8923a; }
  .dp-sheet p, .dp-sheet li { font-size:9.6pt; line-height:1.62; margin:0; }
  .dp-sheet ul { margin:0; padding-inline-start:6mm; }
  .dp-sheet h4 { margin:1mm 0 0; font-size:9.8pt; }
  .dp-sign { width:100%; border-collapse:collapse; margin:2.5mm 0 1mm; font-size:10pt; }
  .dp-sign td { border:.3mm solid #1a2744; padding:2.6mm 3mm; width:50%; }
  .dp-sign b { color:#1a2744; }
  .dp-dots { display:inline-block; min-width:52mm; border-bottom:.3mm dotted #000; }
  @media print {
    @page { size:A4; margin:9mm 0 10mm; }
    .dp-print, .dp-print * { visibility:visible !important; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
    .dp-print { position:absolute; inset:0 0 auto 0; width:210mm; }
    .dp-sheet { margin:0; box-shadow:none; min-height:0; padding:0 13mm; }
    .dp-band { break-after:avoid; page-break-after:avoid; }
    .dp-sign, .dp-sheet li { break-inside:avoid; }
  }
</style>`;

function pointsMarkup(policy) {
  return policy.groups.map((g) => `${g.heading ? `<h4>${esc(g.heading)}:</h4>` : ""}<ul>${g.points.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>`).join("");
}

export function policyActionsMarkup(no, { title = "الإجراءات المطلوبة حسب سياسات الانضباط" } = {}) {
  const p = policyByNo(no);
  if (!p) return "";
  return `<div class="dp-actions"><strong>${esc(title)} — البند ${p.no}: ${esc(p.title)}</strong><ul>${p.actions.map((a) => `<li>${esc(a)}</li>`).join("")}</ul></div>`;
}

export function policyOptions(selected = "") {
  return `<option value="">— البند المخالَف من سياسات الانضباط —</option>${DISCIPLINE_POLICIES.map((p) => `<option value="${p.no}" ${String(selected) === String(p.no) ? "selected" : ""}>${p.no}. ${esc(p.title)}</option>`).join("")}`;
}

export function policiesReferenceMarkup(highlightNo = null) {
  return `${DP_STYLES}<div class="dp-ref">
    <div class="dp-pledge-box"><strong>نص التعهد:</strong> ${esc(PLEDGE_TEXT)}</div>
    <nav class="dp-toc">${DISCIPLINE_POLICIES.map((p) => `<a href="#dp-item-${p.no}" data-dp-jump="${p.no}">${p.no}. ${esc(p.title)}</a>`).join("")}</nav>
    ${DISCIPLINE_POLICIES.map((p) => `<section class="dp-item${String(highlightNo) === String(p.no) ? " dp-hl" : ""}" id="dp-item-${p.no}">
      <div class="dp-item-head"><span class="dp-no">${p.no}</span>${esc(p.title)}</div>
      <div class="dp-item-body">${pointsMarkup(p)}${policyActionsMarkup(p.no, { title: "عند المخالفة" })}</div>
    </section>`).join("")}
  </div>`;
}

// صفحة مرجع كاملة (تُفتح من شاشة الحالات الإرشادية).
export function renderPoliciesReference(container, { onBack, onPledges, highlightNo } = {}) {
  container.innerHTML = `
    ${onBack ? `<button class="backlink" id="dp-back"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M15 18l-6-6 6-6"/></svg>رجوع للجلسات والمقابلات</button>` : ""}
    <div class="topbar"><div><h1>${esc(POLICIES_TITLE)}</h1><div class="sub">١٢ بندًا وما يترتب على مخالفة كل بند — اختر البند عند تسجيل حالة سلوكية لتظهر إجراءاته تلقائيًا</div></div>
      ${onPledges ? '<div class="forms-actions"><button class="btn btn-primary" id="dp-pledges">تعهدات الطلبة</button></div>' : ""}</div>
    <div class="card">${policiesReferenceMarkup(highlightNo)}</div>`;
  container.querySelector("#dp-back")?.addEventListener("click", onBack);
  container.querySelector("#dp-pledges")?.addEventListener("click", onPledges);
  container.querySelectorAll("[data-dp-jump]").forEach((a) => a.addEventListener("click", (e) => {
    e.preventDefault();
    container.querySelector(`#dp-item-${a.dataset.dpJump}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }));
  if (highlightNo) container.querySelector(`#dp-item-${highlightNo}`)?.scrollIntoView({ block: "start" });
}

const dots = (value) => (value ? `<b>${esc(value)}</b>` : '<span class="dp-dots">&nbsp;</span>');

// صفحة تعهد واحدة لطالب (اسمه وولي أمره مطبوعان، وخانتا التوقيع فارغتان).
export function pledgeSheetMarkup({ studentName = "", section = "", academicId = "", guardianName = "" } = {}) {
  return `<section class="dp-sheet">
    <div class="dp-dept">قسم الإرشاد الأكاديمي والتوجيه المهني</div>
    <h1>${esc(POLICIES_TITLE)}</h1>
    <div class="dp-band">تعهد</div>
    <p>${esc(PLEDGE_TEXT)}</p>
    <table class="dp-sign"><tbody>
      <tr><td>اسم الطالب: ${dots(studentName)}${section || academicId ? `<div style="font-size:8.6pt;color:#444;margin-top:1mm;">${section ? `الشعبة: ${esc(section)}` : ""}${section && academicId ? " · " : ""}${academicId ? `الرقم الأكاديمي: ${esc(academicId)}` : ""}</div>` : ""}</td><td>التوقيع: <span class="dp-dots">&nbsp;</span></td></tr>
      <tr><td>اسم متولي الأمر: ${dots(guardianName)}</td><td>التوقيع: <span class="dp-dots">&nbsp;</span></td></tr>
    </tbody></table>
    ${DISCIPLINE_POLICIES.map((p) => `<div class="dp-band">${p.no}. ${esc(p.title)}</div>${pointsMarkup(p)}`).join("")}
  </section>`;
}

export function pledgeDocumentMarkup(rows) {
  return `${DP_STYLES}<div class="dp-print">${rows.map(pledgeSheetMarkup).join("")}</div>`;
}

export { PLEDGE_TITLE };
