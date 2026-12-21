import { notify, confirmDialog, loadingHtml, errorHtml } from "../shared/ui-states.js?v=2026-09-06-polish-1";
import {
  SHEETS, GROUPS, LEVELS, loadComprehensiveStats, saveRow, removeRow, saveSettings,
} from "./comprehensive-stats-service.js?v=2026-12-21-parent-sessions";
import { exportComprehensiveWorkbook } from "./comprehensive-stats-xlsx.js?v=2026-12-21-parent-sessions";

const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const n = (v) => (v == null || v === "" ? "—" : esc(v));

// الحقول التي تظهر لكل ورقة بنموذج الإضافة/التعديل.
const FIELDS = {
  support: [["title", "مسمى البرنامج", "text"], ["students", "عدد الطلبة المستفيدين", "number"], ["progressed", "حققوا تقدمًا في المعدل التراكمي", "number"]],
  career: [["title", "مسمى الفعالية", "text"], ["students", "عدد الطلبة المستفيدين", "number"], ["parents", "عدد أولياء الأمور المستفيدين", "number"]],
  prep: [["school", "المدرسة المستهدفة / الرافدة", "text"], ["eventType", "نوع فعالية التهيئة (ورشة/محاضرة/زيارة/نشرة)", "text"], ["students", "عدد الطلبة المستفيدين", "number"], ["parents", "عدد أولياء الأمور المستفيدين", "number"], ["date", "التاريخ", "date"]],
  meetings: [["title", "مسمى اللقاء", "text"], ["meetings", "عدد اللقاءات (لقاء لكل شعبة؛ فارغ = لقاء واحد)", "number"], ["students", "عدد الطلبة المستفيدين", "number"], ["date", "التاريخ", "date"]],
  participation: [["title", "مسمى المشاركة", "text"], ["students", "عدد الطلبة المشاركين", "number"], ["winners", "عدد الطلبة الفائزين", "number"], ["placements", "الفوز / المراكز المتحققة", "text"], ["date", "التاريخ", "date"]],
};
const HINTS = {
  support: "برامج الدعم حسب فئة التحصيل. لا تكرر الطالب نفسه في أكثر من فئة. طلبة المستوى الأول يُضافون تلقائيًا حسب معدلهم في المرحلة الإعدادية.",
  career: "محاضرات وورش ومسابقات وزيارات ومعارض ونشرات التوجيه المهني.",
  prep: "كل زيارة أو فعالية لمدرسة إعدادية رافدة في صف مستقل.",
  meetings: "لقاءات التوعية بالامتحانات الوطنية والآيلتس ودروس «إمكان».",
  participation: "مشاركات الطلبة في الفعاليات والمسابقات والجوائز (داخلية أو خارجية).",
};

const groupLabel = (sheet, key) => GROUPS[sheet]?.find((g) => g.key === key)?.label || "";

function rowsTable(sheet, rows) {
  if (!rows.length) return '<div class="empty">لا توجد صفوف بعد. أضف فعالية أو اربط إجراءً من الخطة.</div>';
  const fields = FIELDS[sheet];
  const showGroup = (GROUPS[sheet] || []).length > 1;
  return `<div class="tablewrap"><table>
    <thead><tr><th>م</th>${showGroup ? "<th>البند</th>" : ""}${fields.map(([, label]) => `<th>${esc(label)}</th>`).join("")}<th>المصدر</th><th></th></tr></thead>
    <tbody>${rows.map((r, i) => `<tr>
      <td class="num">${i + 1}</td>
      ${showGroup ? `<td>${esc(groupLabel(sheet, r.group))}</td>` : ""}
      ${fields.map(([key, , type]) => `<td${type === "number" ? ' class="num"' : ""}>${key === "title" ? `<strong>${esc(r.title)}</strong>` : key === "students" && r.students == null && r.studentsNote ? `<span class="hint">${esc(r.studentsNote)}</span>` : key === "students" && r.level1Students ? `${n(r.students)}<div class="hint">منهم ${n(r.level1Students)} من المستوى الأول (حسب معدل الإعدادية)</div>` : n(r[key])}</td>`).join("")}
      <td>${r.linked ? `<span class="pill pill-teal">إجراء: ${esc(r.projectTitle)}</span>` : '<span class="pill pill-neutral">يدوي</span>'}</td>
      <td><div class="forms-actions"><button class="link-btn" data-edit-row="${esc(r.id)}">تعديل</button><button class="link-btn forms-danger" data-remove-row="${esc(r.id)}">حذف</button></div></td>
    </tr>`).join("")}</tbody></table></div>`;
}

function rowForm(sheet, row, entries) {
  const groups = GROUPS[sheet];
  return `<form class="card stats-row-form" style="display:flex;flex-direction:column;gap:10px;margin-top:12px;">
    <h3 style="margin:0;">${row?.id ? "تعديل صف" : "إضافة صف"}</h3>
    ${groups.length > 1 ? `<label class="hint">البند<select name="group" style="display:block;width:100%;margin-top:4px;">${groups.map((g) => `<option value="${g.key}" ${row?.group === g.key ? "selected" : ""}>${esc(g.label)}</option>`).join("")}</select></label>` : `<input type="hidden" name="group" value="${groups[0].key}">`}
    <label class="hint">ربط بإجراء من الخطة (اختياري، يُقرأ عدد الطلبة منه)
      <select name="actionId" style="display:block;width:100%;margin-top:4px;" ${String(row?.id || "").startsWith("act-") ? "disabled" : ""}>
        <option value="">بدون ربط (صف يدوي)</option>
        ${entries.map((e) => `<option value="${esc(e.id)}" ${row?.actionId === e.id ? "selected" : ""}>${esc(e.project_title)} — ${esc(String(e.action || "").slice(0, 90))}${e.progress?.participantsCount ? ` (${esc(e.progress.participantsCount)})` : ""}</option>`).join("")}
      </select></label>
    <div style="display:flex;gap:8px;flex-wrap:wrap;">
      ${FIELDS[sheet].map(([key, label, type]) => `<label class="hint" style="flex:${type === "text" ? 2 : 1};min-width:${type === "text" ? 220 : 120}px;">${esc(label)}
        <input name="${key}" type="${type}" ${type === "number" ? 'min="0"' : ""} value="${esc(row?.[key] ?? "")}" style="display:block;width:100%;margin-top:4px;"></label>`).join("")}
    </div>
    <p class="hint" style="margin:0;">يمكن ربط أكثر من صف بنفس الإجراء (مثل صف لكل مدرسة). عدد الطلبة الفارغ يُقرأ من الإجراء فقط إذا كان مرتبطًا بصف واحد.</p>
    <div class="forms-actions"><button class="btn btn-primary" type="submit">حفظ</button><button class="btn btn-ghost" type="button" data-cancel>إلغاء</button></div>
  </form>`;
}

function numInput(name, value, placeholder = "") {
  return `<input type="number" min="0" name="${name}" value="${esc(value ?? "")}" placeholder="${esc(placeholder)}" style="width:90px;">`;
}

function supportSettingsHtml(settings, stats, sessionCounts) {
  const s = settings.sessions || {};
  const rows = [["individual", "المقابلات الإرشادية الفردية للطلبة"], ["group", "الجلسات الإرشادية الجماعية للطلبة"], ["parents", "الجلسات الإرشادية لأولياء الأمور"]];
  return `<form class="card stats-settings" data-settings="support" style="margin-top:16px;">
    <h2>بيانات رأس الاستمارة</h2>
    <div style="display:flex;gap:16px;flex-wrap:wrap;">
      <label class="hint">العدد الكلي لطلبة المدرسة<br>${numInput("schoolTotal", settings.schoolTotal, stats.header.schoolTotal ?? "")}</label>
      <label class="hint">عدد الطلبة المرفعين<br>${numInput("promotedCount", settings.promotedCount)}</label>
      <label class="hint">عدد طلبة النظام الجزئي<br>${numInput("partTimeCount", settings.partTimeCount)}</label>
    </div>
    <p class="hint">العدد الكلي فارغًا = عدد الطلبة في سجل مسار (${esc(stats.header.schoolTotal ?? "—")}).</p>
    <h2 style="margin-top:14px;">الجلسات الإرشادية الفردية والجماعية</h2>
    <div class="tablewrap"><table><thead><tr><th>مجال الإرشاد</th>${LEVELS.map((l) => `<th>${l.label}</th>`).join("")}<th>المجموع</th></tr></thead><tbody>
      ${rows.map(([type, label]) => `<tr><td>${label}</td>${LEVELS.map((l) => `<td>${numInput(`sessions.${type}.${l.key}`, s[type]?.[l.key], type === "individual" ? sessionCounts[l.key] || "" : "")}${type === "parents" && sessionCounts.parents?.[l.key] ? `<div class="hint">+ ${n(sessionCounts.parents[l.key])} جلسة بحضور ولي الأمر</div>` : ""}</td>`).join("")}<td class="num">${n(stats.sessions[type].total)}</td></tr>`).join("")}
      <tr style="font-weight:800;"><td>المجموع</td>${LEVELS.map((l) => `<td class="num">${n(stats.sessions.byLevel[l.key])}</td>`).join("")}<td class="num">${n(stats.sessions.total)}</td></tr>
    </tbody></table></div>
    <p class="hint">المقابلات الفردية تُحسب تلقائيًا من المقابلات الموثقة في مسار حسب مستوى الطالب (الرقم الرمادي)، واكتب رقمًا فقط لتعديلها. الجماعية وأولياء الأمور تُكتب يدويًا.</p>
    <button class="btn btn-primary" type="submit">حفظ البيانات</button>
  </form>`;
}

function centersHtml(settings, stats) {
  const c = settings.centers || {};
  const block = (term, kind, title) => `<h3>${title}</h3><div class="tablewrap"><table><thead><tr><th></th>${LEVELS.map((l) => `<th>${l.label}</th>`).join("")}<th>المجموع</th></tr></thead><tbody>
    ${[["count", "عدد المراكز"], ["students", "عدد الطلبة المستفيدين"]].map(([f, label]) => `<tr><td>${label}</td>${LEVELS.map((l) => `<td>${numInput(`centers.${term}.${kind}.${l.key}.${f}`, c[term]?.[kind]?.[l.key]?.[f])}</td>`).join("")}<td class="num">${n(stats.centers[term][kind].total[f])}</td></tr>`).join("")}
  </tbody></table></div>`;
  return `<form class="card stats-settings" data-settings="centers">
    ${block("t1", "remedial", "المراكز العلاجية (التقوية) - الفصل الأول")}
    ${block("t1", "creative", "المراكز الإبداعية - الفصل الأول")}
    ${block("t2", "remedial", "المراكز العلاجية (التقوية) - الفصل الثاني")}
    ${block("t2", "creative", "المراكز الإبداعية - الفصل الثاني")}
    <button class="btn btn-primary" type="submit" style="margin-top:12px;">حفظ</button>
  </form>`;
}

function summaryHtml(stats) {
  const s = stats.summary;
  const sections = [
    ["برامج دعم الفئات", [["عدد برامج الطلبة (متدني التحصيل)", s.supportLow], ["عدد برامج الطلبة (متوسطي التحصيل)", s.supportMid], ["عدد برامج الطلبة (المتفوقين)", s.supportHigh], ["مجموع برامج دعم فئات الطلبة", s.supportTotal], ["مجموع الطلبة المستفيدين", s.supportStudents], ["عدد الطلبة الذين حققوا تقدمًا أكاديميًا", s.supportProgressed]]],
    ["الإرشاد الفردي والجماعي", [["مجموع المقابلات الإرشادية الفردية", s.individual], ["مجموع الجلسات الإرشادية الجماعية", s.group], ["مجموع جلسات أولياء الأمور", s.parents], ["المجموع الكلي للجلسات الإرشادية", s.sessionsTotal]]],
    ["برامج وفعاليات التوجيه المهني", [["مجموع الفعاليات", s.careerEvents], ["مجموع الطلبة المستفيدين", s.careerStudents], ["مجموع أولياء الأمور المستفيدين", s.careerParents]]],
    ["برامج تهيئة طلبة المرحلة الإعدادية", [["مجموع الفعاليات", s.prepEvents], ["مجموع المدارس المستهدفة", s.prepSchools], ["مجموع الطلبة المستفيدين", s.prepStudents], ["مجموع أولياء الأمور المستفيدين", s.prepParents]]],
    ["المراكز العلاجية والإبداعية", [["المراكز العلاجية (التقوية)", s.remedialCenters], ["المراكز الإبداعية", s.creativeCenters], ["طلبة المراكز العلاجية", s.remedialStudents], ["طلبة المراكز الإبداعية", s.creativeStudents]]],
    ["اللقاءات الإرشادية", [["لقاءات الامتحانات الوطنية", s.nationalMeetings], ["طلبتها", s.nationalStudents], ["لقاءات الآيلتس", s.ieltsMeetings], ["طلبتها", s.ieltsStudents], ["لقاءات إمكان", s.imkanMeetings], ["طلبتها", s.imkanStudents]]],
    ["حصر المشاركات والجوائز", [["مجموع المشاركات", s.participations], ["مجموع الطلبة المشاركين", s.participationStudents], ["عدد الطلبة الفائزين", s.winners]]],
  ];
  return `<div class="card"><div class="tablewrap"><table><thead><tr><th>المجال</th><th>البند</th><th>العدد</th></tr></thead><tbody>
    ${sections.map(([title, items]) => items.map(([label, value], i) => `<tr>${i === 0 ? `<td rowspan="${items.length}"><strong>${title}</strong></td>` : ""}<td>${label}</td><td class="num">${value ? esc(value) : "—"}</td></tr>`).join("")).join("")}
  </tbody></table></div><p class="hint">الخانات الفارغة (—) تبقى فارغة في ملف Excel حتى تُسجَّل بياناتها.</p></div>`;
}

function readSettingsForm(form, settings) {
  const next = JSON.parse(JSON.stringify(settings));
  form.querySelectorAll("input[name]").forEach((input) => {
    const value = input.value === "" ? null : Number(input.value);
    const path = input.name.split(".");
    let target = next;
    for (const key of path.slice(0, -1)) target = target[key] = target[key] || {};
    target[path.at(-1)] = value;
  });
  return next;
}

export async function mountComprehensiveStatsView(container) {
  let active = "summary";
  // الملخص أول تبويب في الشاشة (ترتيب SHEETS نفسه يبقى كما هو لملف Excel).
  const UI_SHEETS = [...SHEETS.filter((x) => x.key === "summary"), ...SHEETS.filter((x) => x.key !== "summary")];
  let editing = null; // null | {} (جديد) | row
  container.innerHTML = `<div class="topbar"><div><h1>الإحصائية الشاملة</h1><div class="sub">استمارة إدارة العمليات التعليمية: كل فعالية مسجلة في مسار تُحدَّد ورقتها وبندها، ثم تُصدَّر الاستمارة معبأة بصيغتها الرسمية.</div></div>
    <div><button class="btn btn-primary" id="stats-export" type="button">تصدير الاستمارة Excel</button></div></div>
    <div class="tabs" role="tablist">${UI_SHEETS.map((s) => `<button class="tab${s.key === active ? " active" : ""}" data-tab="${s.key}">${s.label}</button>`).join("")}</div>
    <div id="stats-content">${loadingHtml()}</div>`;
  const content = container.querySelector("#stats-content");
  let data = null;

  async function render({ reload = true } = {}) {
    container.querySelectorAll(".tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === active));
    try {
      if (reload || !data) data = await loadComprehensiveStats();
    } catch (error) {
      content.innerHTML = errorHtml(error.message || "تعذر تحميل البيانات.", { retryId: "stats-retry" });
      content.querySelector("#stats-retry")?.addEventListener("click", () => render());
      return;
    }
    const { stats, settings, entries, sessionCounts } = data;
    if (active === "summary") { content.innerHTML = summaryHtml(stats); return; }
    if (active === "centers") { content.innerHTML = centersHtml(settings, stats); wireSettings(); return; }

    const rows = stats.bySheet(active);
    content.innerHTML = `<div class="card">
      <div class="forms-toolbar"><div><h2>${esc(SHEETS.find((s) => s.key === active).label)} (${rows.length})</h2><div class="hint">${esc(HINTS[active])}</div></div>
      <button class="btn btn-ghost" id="stats-add" type="button">إضافة صف</button></div>
      ${rowsTable(active, rows)}
      <div id="stats-form-slot">${editing ? rowForm(active, editing, entries) : ""}</div>
    </div>
    ${active === "support" ? supportSettingsHtml(settings, stats, sessionCounts) : ""}`;

    content.querySelector("#stats-add").addEventListener("click", () => { editing = {}; render({ reload: false }); });
    content.querySelectorAll("[data-edit-row]").forEach((b) => b.addEventListener("click", () => {
      const row = stats.rows.find((r) => r.id === b.dataset.editRow);
      const raw = { ...row, students: row.linked || row.level1Students ? (data.rawRows.get(row.id)?.students ?? "") : row.students };
      editing = raw;
      render({ reload: false });
    }));
    content.querySelectorAll("[data-remove-row]").forEach((b) => b.addEventListener("click", async () => {
      if (!await confirmDialog("حذف هذا الصف من الإحصائية؟ (الإجراء نفسه في الخطة لا يتأثر)")) return;
      await removeRow(b.dataset.removeRow);
      render();
    }));
    const form = content.querySelector(".stats-row-form");
    if (form) {
      form.querySelector("[data-cancel]").addEventListener("click", () => { editing = null; render({ reload: false }); });
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const values = Object.fromEntries(new FormData(form).entries());
        try {
          await saveRow({ ...(editing.id ? { id: editing.id, actionId: editing.actionId } : {}), ...values, actionId: String(editing.id || "").startsWith("act-") ? editing.actionId : (values.actionId || null), sheet: active });
          editing = null;
          notify("تم حفظ الصف");
          render();
        } catch (error) { notify(error.message); }
      });
    }
    wireSettings();
  }

  function wireSettings() {
    content.querySelectorAll("form.stats-settings").forEach((form) => form.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const next = readSettingsForm(form, data.settings);
        await saveSettings(next);
        notify("تم حفظ البيانات");
        render();
      } catch (error) { notify(error.message); }
    }));
  }

  container.querySelectorAll(".tab").forEach((b) => b.addEventListener("click", () => { active = b.dataset.tab; editing = null; render({ reload: false }); }));
  container.querySelector("#stats-export").addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = "جارٍ التجهيز…";
    try {
      data = await loadComprehensiveStats();
      await exportComprehensiveWorkbook(data.stats, { fileName: `الإحصائية الشاملة - ${new Date().toISOString().slice(0, 10)}.xlsx` });
      notify("تم تصدير الاستمارة");
    } catch (error) { notify(error.message || "تعذر التصدير."); }
    btn.disabled = false;
    btn.textContent = "تصدير الاستمارة Excel";
    render({ reload: false });
  });
  await render();
}
