// تبويب «تعهد الانضباط» بالاستمارات: طباعة تعهد الالتزام بسياسات الانضباط
// باسم الطالب وولي أمره جاهزًا للتوقيع (طالب واحد أو شعبة كاملة)، وتسجيل من
// وقّع من الطالب وولي الأمر.
import { notify } from "../shared/ui-states.js?v=2026-09-06-polish-1";
import { mountStudentPicker } from "../shared/student-picker.js?v=2026-10-01-avg-decimals-1";
import { getFilterOptions, listStudentsForSection } from "../students/students-service.js";
import { printMarkupInPopup } from "../forms/print-popup.js?v=2026-10-12-event-approval-1";
import { pledgesByStudent, savePledge, pledgeStatus } from "./pledge-service.js?v=2026-11-30-discipline-1";
import { DP_STYLES, pledgeDocumentMarkup, renderPoliciesReference } from "./discipline-ui.js?v=2026-11-30-discipline-1";
import { PLEDGE_TITLE } from "./discipline-policies.js?v=2026-11-30-discipline-1";

const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const today = () => new Date().toISOString().slice(0, 10);

const STATUS_PILL = {
  signed: '<span class="pill pill-success">وقّع الطرفان</span>',
  partial: '<span class="pill pill-warning">توقيع ناقص</span>',
  unsigned: '<span class="pill pill-neutral">لم يوقّع</span>',
};

export async function renderPledges(root) {
  const options = await getFilterOptions();
  let students = [];
  let pledges = new Map();

  root.innerHTML = `${DP_STYLES}<div class="card forms-card">
    <div class="card-head"><h2>${esc(PLEDGE_TITLE)}</h2><button class="btn btn-ghost" type="button" id="pledge-policies">عرض السياسات</button></div>
    <p class="hint">اختر شعبة كاملة أو طالبًا واحدًا، اكتب اسم ولي الأمر إن وُجد، ثم اطبع التعهد جاهزًا للتوقيع. بعد استلام النسخة الموقّعة علّم من وقّع.</p>
    <div class="forms-grid">
      <label class="forms-field"><span>الشعبة</span><select id="pledge-section"><option value="">اختر الشعبة</option>${options.sections.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join("")}</select></label>
      <div class="forms-field"><span>أو طالب واحد</span><div id="pledge-picker"></div></div>
    </div>
    <div id="pledge-summary" class="hint" style="margin:10px 0;"></div>
    <div id="pledge-table"></div>
  </div>`;

  const table = root.querySelector("#pledge-table");
  const summary = root.querySelector("#pledge-summary");

  const rowFor = (s) => {
    const p = pledges.get(String(s.id)) || {};
    return { student: s, pledge: p, guardianName: p.guardianName || "" };
  };

  function draw() {
    if (!students.length) { table.innerHTML = '<div class="empty">اختر شعبة أو طالبًا لعرض التعهدات</div>'; summary.textContent = ""; return; }
    const rows = students.map(rowFor);
    const signed = rows.filter((r) => pledgeStatus(r.pledge) === "signed").length;
    summary.innerHTML = `وقّع الطرفان: <strong>${signed}</strong> من <strong>${rows.length}</strong>`;
    table.innerHTML = `<div class="forms-actions" style="margin-bottom:10px;"><button class="btn btn-primary" type="button" id="pledge-print-all">طباعة التعهدات (${rows.length})</button><button class="btn btn-ghost" type="button" id="pledge-print-unsigned">طباعة غير الموقّعة فقط</button></div>
      <div class="tablewrap"><table><thead><tr><th>الطالب</th><th>اسم ولي الأمر</th><th>وقّع الطالب</th><th>وقّع ولي الأمر</th><th>تاريخ التوقيع</th><th>الحالة</th><th></th></tr></thead><tbody>
      ${rows.map((r) => `<tr data-sid="${esc(r.student.id)}">
        <td><strong>${esc(r.student.name)}</strong><div class="hint">${esc(r.student.section || "")}${r.student.academicId ? ` · ${esc(r.student.academicId)}` : ""}</div></td>
        <td><input data-f="guardianName" value="${esc(r.guardianName)}" placeholder="اختياري" style="min-width:160px;padding:6px 9px;border-radius:8px;border:1px solid var(--border);background:var(--surface);color:inherit;"></td>
        <td style="text-align:center;"><input type="checkbox" data-f="studentSigned" ${r.pledge.studentSigned ? "checked" : ""} aria-label="وقّع الطالب"></td>
        <td style="text-align:center;"><input type="checkbox" data-f="guardianSigned" ${r.pledge.guardianSigned ? "checked" : ""} aria-label="وقّع ولي الأمر"></td>
        <td><input type="date" data-f="signedDate" value="${esc(r.pledge.signedDate || "")}" style="padding:6px 8px;border-radius:8px;border:1px solid var(--border);background:var(--surface);color:inherit;"></td>
        <td>${STATUS_PILL[pledgeStatus(r.pledge)]}</td>
        <td><div class="forms-actions"><button class="btn btn-ghost" data-save>حفظ</button><button class="btn btn-ghost" data-print>طباعة</button></div></td>
      </tr>`).join("")}
      </tbody></table></div>`;

    const readRow = (tr) => ({
      guardianName: tr.querySelector('[data-f="guardianName"]').value,
      studentSigned: tr.querySelector('[data-f="studentSigned"]').checked,
      guardianSigned: tr.querySelector('[data-f="guardianSigned"]').checked,
      signedDate: tr.querySelector('[data-f="signedDate"]').value,
    });
    const studentOf = (tr) => students.find((s) => String(s.id) === tr.dataset.sid);

    table.querySelectorAll("tr[data-sid]").forEach((tr) => {
      tr.querySelector("[data-save]").addEventListener("click", async () => {
        try {
          const saved = await savePledge(studentOf(tr), readRow(tr));
          pledges.set(String(saved.studentId), saved);
          notify("تم حفظ التعهد");
          draw();
        } catch (error) { notify(error.message); }
      });
      tr.querySelector("[data-print]").addEventListener("click", () => printRows([{ student: studentOf(tr), guardianName: readRow(tr).guardianName }]));
    });

    const collect = (onlyUnsigned) => [...table.querySelectorAll("tr[data-sid]")]
      .map((tr) => ({ student: studentOf(tr), guardianName: readRow(tr).guardianName, status: pledgeStatus(pledges.get(tr.dataset.sid)) }))
      .filter((r) => !onlyUnsigned || r.status !== "signed");
    table.querySelector("#pledge-print-all").addEventListener("click", () => printRows(collect(false)));
    table.querySelector("#pledge-print-unsigned").addEventListener("click", () => {
      const rows = collect(true);
      if (!rows.length) return notify("كل الطلبة وقّعوا التعهد");
      printRows(rows);
    });
  }

  async function printRows(rows) {
    if (!rows.length) return;
    await printMarkupInPopup(PLEDGE_TITLE, pledgeDocumentMarkup(rows.map((r) => ({
      studentName: r.student.name, section: r.student.section, academicId: r.student.academicId, guardianName: r.guardianName,
    }))));
    // يُحفظ اسم ولي الأمر المكتوب وتاريخ الطباعة حتى لا يُعاد كتابته.
    try {
      for (const r of rows) {
        const saved = await savePledge(r.student, { guardianName: r.guardianName, printedDate: today() });
        pledges.set(String(saved.studentId), saved);
      }
    } catch (error) { notify(error.message); }
  }

  async function load(list) {
    students = list;
    pledges = await pledgesByStudent();
    draw();
  }

  root.querySelector("#pledge-section").addEventListener("change", async (e) => {
    try { await load(e.target.value ? await listStudentsForSection(e.target.value) : []); }
    catch (error) { notify(error.message || "تعذر تحميل طلبة الشعبة"); }
  });
  mountStudentPicker(root.querySelector("#pledge-picker"), {
    onSelect: async (student) => {
      root.querySelector("#pledge-section").value = "";
      await load([student]);
    },
  });
  root.querySelector("#pledge-policies").addEventListener("click", () => {
    renderPoliciesReference(root, { onBack: () => renderPledges(root) });
    const back = root.querySelector("#dp-back");
    if (back) back.lastChild.textContent = "رجوع لتعهدات الطلبة";
  });
  draw();
}
