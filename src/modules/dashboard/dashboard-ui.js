import { notify } from "../shared/ui-states.js?v=2026-09-06-polish-1";
import { formatPct } from "../shared/format-pct.js?v=2026-10-01-avg-decimals-1";
import { listReminders, addReminder, toggleReminder, updateReminder, removeReminder, isOverdue, isDueToday } from "../reminders/reminders-service.js?v=2026-10-08-reminder-edit-1";
import { NEED_LABELS } from "./followup-needs-service.js?v=2026-09-14-cumulative-average-fix-1";
import { loadDashboardSnapshot } from "./dashboard-service.js?v=2026-09-14-cumulative-average-fix-1";
import { priorityScore, priorityLevel } from "./dashboard-local-folder.js?v=2026-09-10-live-analytics-1";
import { markPriorityReviewed, snoozePriority, priorityDecisionState, clearPriorityDecision } from "./dashboard-priority-state.js?v=2026-08-31-priorities-3";
import { downloadAsWordDoc } from "../../services/word-export.js?v=2026-10-16-followup-points-1";

const NEED_TARGET_VIEW = { case: "cases", support: "support", career: "career", promoted: "promoted" };

function esc(str) {
  return String(str ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

function daysSince(dateStr) {
  if (!dateStr) return null;
  const ms = Date.now() - new Date(dateStr).getTime();
  return Math.max(0, Math.floor(ms / 86400000));
}

function planActionRow(entry, badge, badgeClass = "pill-warning", decisionKey = null) {
  return `<li class="row-item">
    <div class="body"><div class="title">${esc(entry.action) || "—"}</div><div class="meta">${esc(entry.project_title || entry.program_name || entry.pillar) || "خطة القسم"}</div></div>
    <span class="pill ${badgeClass}">${esc(badge)}</span>
    <button class="link-btn" data-goto="agenda">فتح</button>
    ${decisionKey ? decisionControls(decisionKey) : ""}
  </li>`;
}

function decisionControls(key) {
  return `<div class="priority-actions">
    <button class="link-btn" data-priority-review="${esc(key)}">تمت المراجعة</button>
    <button class="link-btn" data-priority-snooze="${esc(key)}">تأجيل</button>
  </div>`;
}

function isVisiblePriority(key) { return !priorityDecisionState(key).hidden; }

function priorityLabel(score) {
  const level = priorityLevel(score);
  if (level === "high") return '<span class="pill pill-critical">أولوية عالية</span>';
  if (level === "medium") return '<span class="pill pill-warning">أولوية متوسطة</span>';
  return '<span class="pill pill-neutral">متابعة عادية</span>';
}

function dailyReportHtml(snapshot, generatedAt, reminders = []) {
  const { attentionRows = [], staleCases = [], overdueSupportActions = [], planPriorities = {} } = snapshot;
  const rows = attentionRows.filter((r) => isVisiblePriority(`student:${r.studentId}`)).map((r) => `<tr><td>${esc(r.student?.name || r.studentId)}</td><td>${priorityScore(r.needs)}</td><td>${esc(r.needs.flatMap((n) => n.reasons || []).join("؛ "))}</td></tr>`).join("");
  const planRows = [...(planPriorities.overdue || []), ...(planPriorities.upcoming || [])].filter((r) => isVisiblePriority(`plan:${r.id}`)).map((r) => `<tr><td>${esc(r.project_title || r.program_name || r.pillar)}</td><td>${esc(r.action)}</td><td>${esc(r.period_end || r.periodEnd || r.period_start || r.periodStart || "—")}</td></tr>`).join("");
  return `<h1>تقرير أولويات اليوم</h1><p class="meta">تاريخ الإنشاء: ${esc(generatedAt)} — المصدر: GUIDE / Supabase (استعلام مخفف)</p>
    <h2>الطلاب الأعلى أولوية</h2><table><thead><tr><th>الطالب</th><th>الدرجة</th><th>الأسباب</th></tr></thead><tbody>${rows || '<tr><td colspan="3" class="empty-cell">لا توجد أولويات ظاهرة</td></tr>'}</tbody></table>
    <h2>الحالات الإرشادية المتأخرة</h2><table><thead><tr><th>الطالب</th><th>الفئة</th><th>آخر متابعة</th></tr></thead><tbody>${staleCases.filter((r) => isVisiblePriority(`case:${r.id}`)).map((r) => `<tr><td>${esc(r.studentName || r.studentId)}</td><td>${esc(r.category)}</td><td>${esc(r.lastActivity)}</td></tr>`).join("") || '<tr><td colspan="3" class="empty-cell">لا توجد</td></tr>'}</tbody></table>
    <h2>إجراءات الدعم المتأخرة</h2><table><thead><tr><th>الطالب</th><th>الإجراء</th><th>الاستحقاق</th></tr></thead><tbody>${overdueSupportActions.filter((r) => isVisiblePriority(`support:${r.id}`)).map((r) => `<tr><td>${esc(r.plan?.studentName || r.plan?.studentId)}</td><td>${esc(r.action)}</td><td>${esc(r.dueDate)}</td></tr>`).join("") || '<tr><td colspan="3" class="empty-cell">لا توجد</td></tr>'}</tbody></table>
    <h2>إجراءات خطة القسم</h2><table><thead><tr><th>المشروع</th><th>الإجراء</th><th>التاريخ</th></tr></thead><tbody>${planRows || '<tr><td colspan="3" class="empty-cell">لا توجد</td></tr>'}</tbody></table>
    <h2>تذكيرات اليوم والمتأخرة</h2><table><thead><tr><th>التذكير</th><th>تاريخ الاستحقاق</th><th>الحالة</th></tr></thead><tbody>${reminders.map((r) => `<tr><td>${esc(r.title)}</td><td>${esc(r.dueDate || "—")}</td><td>${isOverdue(r) ? "متأخر" : "اليوم"}</td></tr>`).join("") || '<tr><td colspan="3" class="empty-cell">لا توجد</td></tr>'}</tbody></table>`;
}

// نفس تقنية الطباعة المباشرة المعتمدة بالاستمارات وكشف حضور الفعالية
// (forms-ui.js): العنوان الرئيسي (h1+meta) يوضع بـ<thead> جدول غلاف فيتكرر
// تلقائيًا أعلى كل صفحة مطبوعة، وبقية الأقسام (h2+جدول لكل قسم) بـ<tbody>
// فتتدفق بحرية بين الصفحات — بلا حاجة لقياس أو تقسيم يدوي بجافاسكربت.
function printDailyReport(html) {
  const w = window.open("", "_blank");
  if (!w) return notify("اسمح بالنوافذ المنبثقة لإتمام الطباعة");
  const splitAt = html.indexOf("<h2>");
  const head = splitAt === -1 ? html : html.slice(0, splitAt);
  const body = splitAt === -1 ? "" : html.slice(splitAt);
  w.document.write(`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>قسم الإرشاد الأكاديمي والتوجيه المهني</title><style>
    @page{size:A4 portrait;margin:0 0 8mm}
    @page{@bottom-center{content:"صفحة " counter(page,arabic-indic) " من " counter(pages,arabic-indic);font-family:Cairo,Arial,sans-serif;font-size:8.5pt;color:#666}}
    html,body{margin:0;padding:0}
    *{-webkit-print-color-adjust:exact;print-color-adjust:exact}
    body{font-family:Cairo,Arial,sans-serif;direction:rtl;font-size:9pt;line-height:1.35;color:#111}
    table.report-page{width:100%;border-collapse:collapse}
    table.report-page>thead>tr>td{display:block;padding:8mm 9mm 0}
    table.report-page>tbody>tr>td{display:block;padding:1mm 9mm 0}
    .dept-line{position:relative;display:block;padding-bottom:1.6mm;margin-bottom:3mm;border-bottom:.35mm solid #c8923a;color:#1a2744;font-size:11pt;font-weight:800}
    .dept-line::after{content:"";position:absolute;right:0;bottom:-.75mm;width:32mm;height:1.15mm;background:#1a2744;border-radius:.3mm}
    .report-page td table{width:100%;border-collapse:collapse;margin:0 0 4mm;page-break-inside:auto;font-size:8.7pt;border:.25mm solid #d5dbe6;border-top:0}
    .report-page td th,.report-page td td{padding:1.4mm 3mm;text-align:right}
    .report-page td th{background:#1a2744;color:#fff;font-weight:700}
    .report-page td td{border-bottom:.2mm solid #e4e8ef}
    .report-page td tbody tr:nth-child(even) td{background:#f8f9fc}
    tr,h1,h2{page-break-inside:avoid;page-break-after:auto}
    h1{font-size:15pt;font-weight:800;color:#1a2744;margin:0;padding-right:2.6mm;border-right:1.3mm solid #c8923a;line-height:1.25}
    h2{display:flex;align-items:center;gap:1.8mm;font-size:10.5pt;font-weight:800;margin:0;padding:1.2mm 3mm;background:#f1f4f9;border:.25mm solid #d5dbe6;border-bottom:0;border-radius:1.5mm 1.5mm 0 0;color:#1a2744;page-break-after:avoid}
    h2::before{content:"";width:1.6mm;height:1.6mm;border-radius:.4mm;background:#c8923a}
    .meta{color:#5b6680;font-size:8pt;margin:.8mm 0 3.5mm;padding-right:3.9mm}
    .document-approval{margin-top:5mm;padding:0 3.6mm 3mm;border:.25mm solid #d5dbe6;border-radius:1.8mm;page-break-inside:avoid}
    .document-approval strong{display:flex;align-items:center;gap:1.8mm;margin:0 -3.6mm 2.5mm;padding:1.2mm 3.6mm;background:#f1f4f9;border-bottom:.25mm solid #d5dbe6;color:#1a2744;font-size:10.5pt}
    .document-approval strong::before{content:"";width:1.6mm;height:1.6mm;border-radius:.4mm;background:#c8923a}
    .document-approval div{display:grid;grid-template-columns:repeat(3,1fr);gap:5mm;font-size:8.7pt}
  </style></head><body><table class="report-page">
    <thead><tr><td><div class="dept-line">قسم الإرشاد الأكاديمي والتوجيه المهني</div>${head}</td></tr></thead>
    <tbody><tr><td>${body}<div class="document-approval"><strong>الاعتماد</strong><div><span>يعتمد من: ................................</span><span>التاريخ: ........ / ........ / ................</span><span>التوقيع: ................................</span></div></div></td></tr></tbody>
  </table></body></html>`);
  w.document.close(); w.focus(); setTimeout(() => w.print(), 200);
}

// نُسخة "التذكيرات" كاملة (عرض + إضافة + تبديل/حذف) منقولة داخل الرئيسية —
// لم تعد شاشة مستقلة، فالمستخدم ما يحتاج يتنقل لتبويب ثانٍ عشان تذكيراته.
// يبقى قسم "كل التذكيرات" مفتوحًا بين إعادات الرسم (إضافة/تعديل/استرجاع).
let allRemindersOpen = false;

async function renderRemindersCard(root) {
  const allReminders = await listReminders();
  const reminders = allReminders.filter((r) => r.status !== "done" && (isDueToday(r) || isOverdue(r)));
  // التذكيرات المنجزة والقادمة وبلا تاريخ لا تظهر بالقائمة الرئيسية — كانت
  // تختفي بلا أي مكان لاسترجاعها، فتُعرض هنا بقسم مستقل قابل للفتح.
  const shown = new Set(reminders.map((r) => r.id));
  const upcoming = allReminders.filter((r) => r.status !== "done" && !shown.has(r.id));
  const done = allReminders.filter((r) => r.status === "done").reverse();

  root.innerHTML = `
      <div class="card-head"><h2>تذكيرات اليوم والمتأخرة</h2><span class="pill pill-warning">${reminders.length}</span></div>
    <form id="dashboard-reminder-form" style="display:flex; gap:10px; flex-wrap:wrap; align-items:flex-end; margin-bottom:14px;">
      <div style="flex:2; min-width:180px;">
        <label class="hint" for="dashboard-reminder-title" style="display:block;margin-bottom:4px;">عنوان تذكير جديد</label>
        <input id="dashboard-reminder-title" name="title" required placeholder="مثال: متابعة حالة الطالب..." style="width:100%; padding:9px 12px; border-radius:9px; border:1px solid var(--border); font-family:inherit; font-size:13px; background:var(--surface); color:inherit;">
      </div>
      <div>
        <label class="hint" for="dashboard-reminder-due" style="display:block;margin-bottom:4px;">تاريخ الاستحقاق</label>
        <input id="dashboard-reminder-due" name="dueDate" type="date" style="padding:9px 12px; border-radius:9px; border:1px solid var(--border); font-family:inherit; font-size:13px; background:var(--surface); color:inherit;">
      </div>
      <button class="btn btn-primary" type="submit">إضافة</button>
    </form>
    <div id="dashboard-reminders-list"></div>
    <details id="dashboard-reminders-all" style="margin-top:14px;"${allRemindersOpen ? " open" : ""}>
      <summary style="cursor:pointer; font-weight:700;">كل التذكيرات — القادمة وبلا تاريخ (${upcoming.length}) · المنجزة (${done.length})</summary>
      <div id="dashboard-reminders-all-list" style="margin-top:10px;"></div>
    </details>
  `;
  root.querySelector("#dashboard-reminders-all").addEventListener("toggle", (e) => { allRemindersOpen = e.target.open; });

  const inputStyle = "padding:7px 10px; border-radius:8px; border:1px solid var(--border); font-family:inherit; font-size:13px; background:var(--surface); color:inherit;";
  let editingId = null;

  const rowHtml = (r) => {
    const isDone = r.status === "done";
    const badge = isDone
      ? '<span class="pill pill-success">منجز</span>'
      : isOverdue(r)
        ? '<span class="pill pill-critical">متأخر</span>'
        : isDueToday(r)
          ? '<span class="pill pill-warning">اليوم</span>'
          : r.dueDate
            ? `<span class="pill pill-neutral">${esc(r.dueDate)}</span>`
            : '<span class="pill pill-neutral">بلا تاريخ</span>';
    if (r.id === editingId) return `
        <li class="row-item" data-id="${esc(r.id)}">
          <form data-action="edit-form" style="display:flex; gap:8px; flex-wrap:wrap; align-items:center; flex:1;">
            <input name="title" required value="${esc(r.title)}" aria-label="عنوان التذكير" style="flex:2; min-width:180px; ${inputStyle}">
            <input name="dueDate" type="date" value="${esc(r.dueDate || "")}" aria-label="تاريخ الاستحقاق" style="${inputStyle}">
            <button class="btn btn-primary" type="submit">حفظ</button>
            <button class="link-btn" type="button" data-action="edit-cancel">إلغاء</button>
          </form>
        </li>`;
    return `
        <li class="row-item" data-id="${esc(r.id)}">
          <button class="box" data-action="toggle" aria-label="${isDone ? "استرجاع التذكير" : "تعليم كمنجز"}" style="width:20px;height:20px;border:1.5px solid var(--border);border-radius:6px;flex:0 0 auto;background:${isDone ? "var(--success)" : "transparent"};color:#fff;border-color:${isDone ? "var(--success)" : "var(--border)"};cursor:pointer;">${isDone ? "✓" : ""}</button>
          <div class="body">
            <div class="title" style="${isDone ? "text-decoration:line-through;color:var(--ink-500);" : ""}">${esc(r.title)}</div>
          </div>
          ${badge}
          ${isDone ? '<button class="link-btn" data-action="toggle">استرجاع</button>' : '<button class="link-btn" data-action="edit">تعديل</button>'}
          <button class="link-btn" data-action="delete" aria-label="حذف" style="color:var(--critical);">حذف</button>
        </li>`;
  };
  const listHtml = (rows, emptyText) => rows.length ? `<ul class="plain">${rows.map(rowHtml).join("")}</ul>` : `<p class="hint">${emptyText}</p>`;

  const drawList = () => {
    root.querySelector("#dashboard-reminders-list").innerHTML = listHtml(reminders, "لا توجد تذكيرات مستحقة اليوم أو متأخرة.");
    root.querySelector("#dashboard-reminders-all-list").innerHTML = `
      <div class="hint" style="font-weight:700; margin-bottom:4px;">القادمة وبلا تاريخ</div>
      ${listHtml(upcoming, "لا توجد تذكيرات قادمة أو بلا تاريخ.")}
      <div class="hint" style="font-weight:700; margin:12px 0 4px;">المنجزة</div>
      ${listHtml(done, "لا توجد تذكيرات منجزة.")}`;

    const find = (el) => allReminders.find((r) => r.id === el.closest("[data-id]").dataset.id);
    root.querySelectorAll("[data-action='toggle']").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const reminder = find(btn);
        await toggleReminder(reminder);
        notify(reminder.status === "done" ? "تم استرجاع التذكير" : "تم تعليم التذكير كمنجز — تجده في «كل التذكيرات» لو احتجت استرجاعه");
        await renderRemindersCard(root);
      });
    });
    root.querySelectorAll("[data-action='edit']").forEach((btn) => {
      btn.addEventListener("click", () => {
        editingId = find(btn).id;
        drawList();
        root.querySelector("[data-action='edit-form'] [name=title]")?.focus();
      });
    });
    root.querySelector("[data-action='edit-cancel']")?.addEventListener("click", () => {
      editingId = null;
      drawList();
    });
    root.querySelector("[data-action='edit-form']")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const form = e.target;
      const reminder = allReminders.find((r) => r.id === editingId);
      try {
        await updateReminder(reminder, { title: form.title.value, dueDate: form.dueDate.value });
        notify("تم حفظ تعديل التذكير");
        await renderRemindersCard(root);
      } catch (err) {
        notify(err.message);
      }
    });
    root.querySelectorAll("[data-action='delete']").forEach((btn) => {
      btn.addEventListener("click", async () => {
        await removeReminder(find(btn).id);
        await renderRemindersCard(root);
      });
    });
  };
  drawList();

  root.querySelector("#dashboard-reminder-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.target;
    try {
      await addReminder({ title: form.title.value, dueDate: form.dueDate.value });
      form.reset();
      await renderRemindersCard(root);
    } catch (err) {
      notify(err.message);
    }
  });
}

export async function mountDashboardView(container, { onGoto }) {
  const snapshot = await loadDashboardSnapshot();
  const { agenda, attentionRows, attentionCount = attentionRows.length, totalStudents = 0, attentionBreakdown = {}, academicWeak = [], promotedTop = [], planSummary = {}, staleCases, overdueSupportActions, planPriorities = { overdue: [], upcoming: [], undated: [] } } = snapshot;
  const todayLabel = new Intl.DateTimeFormat("ar-BH", { timeZone: "Asia/Bahrain", weekday: "long", year: "numeric", month: "long", day: "numeric" }).format(new Date());
  const completionPct = agenda.total ? Math.round((agenda.done / agenda.total) * 100) : 0;
  const visibleAttentionRows = attentionRows.filter((row) => isVisiblePriority(`student:${row.studentId}`));
  const visibleStaleCases = staleCases.filter((row) => isVisiblePriority(`case:${row.id}`));
  const visibleSupportActions = overdueSupportActions.filter((row) => isVisiblePriority(`support:${row.id}`));
  const highPriorityRows = visibleAttentionRows.filter((row) => priorityLevel(priorityScore(row.needs)) === "high");
  const highPriorityCount = Number(snapshot.highPriorityCount ?? highPriorityRows.length);
  const overduePlanCount = Number(planPriorities.overdueCount ?? planPriorities.overdue.length);
  const upcomingPlanCount = Number(planPriorities.upcomingCount ?? planPriorities.upcoming.length);
  const undatedPlanCount = Number(planPriorities.undatedCount ?? planPriorities.undated.length);
  const decidedItems = [
    ...attentionRows.map((r) => ({ key: `student:${r.studentId}`, label: r.student?.name || r.studentId })),
    ...staleCases.map((r) => ({ key: `case:${r.id}`, label: `حالة: ${r.studentName || r.studentId}` })),
    ...overdueSupportActions.map((r) => ({ key: `support:${r.id}`, label: `دعم: ${r.plan?.studentName || r.plan?.studentId || r.action}` })),
    ...[...(planPriorities.overdue || []), ...(planPriorities.upcoming || []), ...(planPriorities.undated || [])].map((r) => ({ key: `plan:${r.id}`, label: `الخطة: ${r.action}` })),
  ].filter((item, index, all) => all.findIndex((x) => x.key === item.key) === index)
    .map((item) => ({ ...item, ...priorityDecisionState(item.key) })).filter((item) => item.hidden);
  const dueReminders = (await listReminders()).filter((r) => r.status !== "done" && (isDueToday(r) || isOverdue(r)));
  const breakdown = {
    case: Number(attentionBreakdown.case ?? attentionRows.filter((r) => r.needs.some((n) => n.type === "case")).length),
    support: Number(attentionBreakdown.support ?? attentionRows.filter((r) => r.needs.some((n) => n.type === "support")).length),
    career: Number(attentionBreakdown.career ?? attentionRows.filter((r) => r.needs.some((n) => n.type === "career")).length),
    promoted: Number(attentionBreakdown.promoted ?? attentionRows.filter((r) => r.needs.some((n) => n.type === "promoted")).length),
  };
  const maxBreakdown = Math.max(1, ...Object.values(breakdown));
  const pillarRows = Object.entries(planSummary.pillarCounts || {}).sort((a, b) => b[1] - a[1]);

  container.innerHTML = `<div class="daily-dashboard">
    <header class="daily-hero">
      <div class="daily-hero-title"><span class="daily-accent" aria-hidden="true"></span><div><h1>أولويات اليوم</h1><p>لوحة العمل اليومية</p></div></div>
      <div class="daily-hero-meta">
        <strong>${esc(todayLabel)} · قسم الإرشاد الأكاديمي والتوجيه المهني</strong>
      </div>
      <div class="daily-hero-actions">
        <button class="btn btn-ghost" id="daily-word">تصدير Word</button><button class="btn btn-ghost" id="daily-print">طباعة</button>
      </div>
    </header>


    <div class="grid g4 daily-stats" style="margin-bottom:22px;">
      <div class="card stat"><div class="label">حالات إرشادية بلا متابعة حديثة</div><div class="value">${visibleStaleCases.length}</div></div>
      <div class="card stat"><div class="label">إجراءات دعم متأخرة</div><div class="value">${visibleSupportActions.length}</div></div>
      <div class="card stat"><div class="label">تذكيرات مستحقة</div><div class="value">${dueReminders.length}</div><div class="hint">اليوم أو متأخرة</div></div>
      <div class="card stat stat-warn"><div class="label">طلاب يحتاجون متابعة</div><div class="value">${attentionCount}</div><div class="hint">${totalStudents ? `${Math.round(attentionCount / totalStudents * 100)}٪ من الطلبة` : "من إشارات متعددة"}</div></div>
    </div>

    <nav class="daily-view-tabs" aria-label="أقسام أولويات اليوم">
      <button class="active" type="button" data-daily-tab="summary" aria-selected="true">ملخص اليوم</button>
      <button type="button" data-daily-tab="plan" aria-selected="false">خطة القسم</button>
      <button type="button" data-daily-tab="academic" aria-selected="false">التحليل الأكاديمي</button>
    </nav>

    <section class="daily-page" data-daily-page="summary">

    <section class="daily-reminders-priority">
      <div class="daily-section-title"><span>1</span><div><h2>التذكيرات والقرارات اليومية</h2><p>أضف تذكيرًا، راجع المستحق، أو أجّل البند مع توثيق السبب</p></div></div>
      <div class="card daily-panel" id="dashboard-reminders"></div>
    </section>

    <div class="daily-section-title"><span>2</span><div><h2>شنو يحتاجني اليوم بخصوص الطلبة والحالات؟</h2><p>${totalStudents ? `من أصل ${totalStudents.toLocaleString("ar-BH")} طالبًا` : "قراءة موحدة من سجلات الطلبة والحالات والدعم والتوجيه المهني"}</p></div></div>


    ${decidedItems.length ? `<details class="card daily-panel" style="margin-bottom:16px;"><summary>تمت مراجعتها أو تأجيلها (${decidedItems.length})</summary><ul class="plain" style="margin-top:12px;">${decidedItems.map((item) => `<li class="row-item"><div class="body"><div class="title">${esc(item.label)}</div><div class="meta">${item.decision.status === "reviewed" ? "تمت المراجعة اليوم" : `مؤجل إلى ${esc(item.decision.snoozedUntil)} — السبب: ${esc(item.decision.reason)}`}</div></div><button class="link-btn" data-priority-restore="${esc(item.key)}">إعادة للقائمة</button></li>`).join("")}</ul></details>` : ""}

    <div class="grid g2 daily-analysis-grid" style="margin-bottom:16px;">
      <div class="card daily-panel">
        <div class="card-head"><h2>مصدر الحاجة للمتابعة — ${attentionCount} طالبًا</h2></div>
        <p class="hint">قد يظهر الطالب في أكثر من إشارة؛ التجميع يمنع تكراره في العدد الإجمالي.</p>
        <div class="daily-bars">
          ${[["case", "مؤشر أكاديمي / حالة"], ["career", "بلا جلسة توجيه مهني"], ["promoted", "مقررات مرفّع لم تُجتز"], ["support", "يحتاج خطة دعم"]].map(([key, label]) => `<button type="button" class="daily-bar-row" data-goto="${NEED_TARGET_VIEW[key]}" title="فتح ${esc(label)}"><span>${label}</span><div><i style="width:${Math.max(2, breakdown[key] / maxBreakdown * 100)}%"></i></div><b>${breakdown[key]}</b></button>`).join("")}
        </div>
        ${breakdown.career ? `<div class="daily-note daily-note-info"><b>ملاحظة تفسيرية:</b> طلاب السنة النهائية بلا جلسة يظهرون كمرشحين للتخطيط المبكر، ولا يعني الرقم وحده وجود تعثر عاجل.</div>` : ""}
      </div>
      <div class="card daily-panel daily-student-panel">
      <div class="card-head">
          <h2>أولوية عالية — ${highPriorityCount} طالبًا</h2><span class="pill pill-critical">3 إشارات أو أكثر</span>
      </div>
        <p class="hint">الأعلى تقاطعًا بين الإشارات؛ نعرض أول 6 فقط حتى تبقى شاشة اليوم مركزة.</p>
      ${highPriorityRows.length ? `
        <ul class="plain">
            ${highPriorityRows.slice(0, 6).map((row) => `
            <li class="row-item">
              <div class="body">
                  <div class="title">${esc(row.student?.name) || row.studentId} <span class="daily-id">${esc(row.studentId)}</span></div>
                <div class="meta" title="${esc(row.needs.flatMap((need) => need.reasons || []).join(" · "))}">${esc(row.needs.flatMap((need) => need.reasons || []).join(" · "))}</div>
              </div>
                <div class="daily-row-actions">
                ${row.needs.map((n) => `<button class="pill pill-warning" style="border:none; cursor:pointer;" data-goto="${esc(NEED_TARGET_VIEW[n.type])}" data-student-id="${esc(row.studentId)}">${esc(NEED_LABELS[n.type])}</button>`).join("")}
                ${decisionControls(`student:${row.studentId}`)}
              </div>
            </li>
          `).join("")}
        </ul>
        ${highPriorityCount > 6 ? `<p class="hint daily-more">و${highPriorityCount - 6} طالبًا آخرين ضمن الأولوية العالية — تظهر بقية الحالات في شاشاتها المتخصصة.</p>` : ""}
        ` : '<p class="hint">لا توجد حالات تتقاطع عليها ثلاث إشارات حاليًا.</p>'}
      </div>
    </div>

    ${(visibleStaleCases.length || visibleSupportActions.length) ? `<div class="grid g2 daily-split daily-operational" style="margin-bottom:20px;">
      ${visibleStaleCases.length ? `<div class="card daily-panel">
        <div class="card-head"><h2>حالات بلا متابعة حديثة</h2><button class="link-btn" data-goto="cases">فتح الحالات</button></div>
        <ul class="plain">${visibleStaleCases.slice(0, 3).map((c) => `<li class="row-item"><div class="body"><div class="title">${esc(c.studentName) || c.studentId}</div><div class="meta">${esc(c.category) || ""}</div></div><span class="pill pill-warning">${daysSince(c.lastActivity)} يومًا</span><button class="link-btn" data-goto="cases" data-case-id="${esc(c.id)}">فتح</button>${decisionControls(`case:${c.id}`)}</li>`).join("")}</ul>
      </div>` : ""}
      ${visibleSupportActions.length ? `<div class="card daily-panel">
        <div class="card-head"><h2>إجراءات دعم متأخرة</h2><button class="link-btn" data-goto="support">فتح خطط الدعم</button></div>
        <ul class="plain">${visibleSupportActions.slice(0, 3).map((a) => `<li class="row-item"><div class="body"><div class="title">${esc(a.plan?.studentName) || a.plan?.studentId || "—"}</div><div class="meta">${esc(a.action)}</div></div><span class="pill pill-critical">${esc(a.dueDate)}</span><button class="link-btn" data-goto="support" data-plan-id="${esc(a.planId)}">فتح</button>${decisionControls(`support:${a.id}`)}</li>`).join("")}</ul>
      </div>` : ""}
    </div>` : ""}
    </section>

    <section class="daily-page" data-daily-page="academic" hidden>
      <div class="daily-section-title"><span>4</span><div><h2>التحليل الأكاديمي التفصيلي</h2><p>الأضعف أكاديميًا والمقررات المعلقة — منفصلة عن عمل اليوم لتقليل التشتيت</p></div></div>
      <div class="card daily-disclosure daily-disclosure-static" style="margin-bottom:20px;">
      <div class="grid g2 daily-split daily-disclosure-body">
        <div class="daily-inner-panel"><div class="card-head"><h2>الأضعف أكاديميًا — أعلى 10</h2><button class="link-btn" data-goto="grades">فتح الدرجات والتحليلات</button></div><p class="hint">مرتبة حسب المعدل العام والإشارات الأكاديمية.</p><div class="tablewrap"><table><thead><tr><th>الطالب</th><th>المعدل</th><th>السبب</th></tr></thead><tbody>${academicWeak.length ? academicWeak.map((row) => `<tr data-goto="grades"><td><b>${esc(row.student?.name || row.studentId)}</b><small class="daily-table-id">${esc(row.studentId)}</small></td><td>${row.overallPct == null ? "—" : `${formatPct(row.overallPct)}٪`}</td><td>${esc(row.reasons.join(" · "))}</td></tr>`).join("") : '<tr><td colspan="3" class="empty-cell">لا توجد إشارات أكاديمية حاليًا.</td></tr>'}</tbody></table></div></div>
        <div class="daily-inner-panel"><div class="card-head"><h2>أكثر مقررات معلّقة (مرفّع) — أعلى 10</h2><button class="link-btn" data-goto="promoted">فتح سجل المرفعين</button></div><p class="hint">الطلاب ذوو أكبر عدد من المقررات التي لم تُجتز بعد.</p><div class="tablewrap"><table><thead><tr><th>الطالب</th><th>العدد</th><th>المقررات</th></tr></thead><tbody>${promotedTop.length ? promotedTop.map((row) => `<tr data-goto="promoted"><td><b>${esc(row.student?.name || row.studentId)}</b><small class="daily-table-id">${esc(row.studentId)}</small></td><td>${row.subjects.length}</td><td>${esc(row.subjects.join("، "))}</td></tr>`).join("") : '<tr><td colspan="3" class="empty-cell">لا توجد مقررات مرفّع معلّقة حاليًا.</td></tr>'}</tbody></table></div></div>
      </div>
      </div>
    </section>

    <section class="daily-page" data-daily-page="plan" hidden>
    <div class="daily-section-title"><span>3</span><div><h2>شنو المطلوب مني إنجازه بناءً على خطة القسم؟</h2><p>${agenda.done} من ${agenda.total} إجراءً أُنجز · نسبة الإنجاز ${completionPct}%</p></div></div>

    <div class="grid g4 daily-stats" style="margin-bottom:16px;">
      <div class="card stat"><div class="label">نسبة الإنجاز</div><div class="value">${completionPct}%</div><div class="hint">${agenda.done} من ${agenda.total}</div></div>
      <div class="card stat"><div class="label">جارٍ التنفيذ</div><div class="value">${agenda.ongoing || 0}</div><div class="hint">بالحالة المسجلة في مسار</div></div>
      <div class="card stat"><div class="label">قادم خلال 14 يومًا</div><div class="value">${upcomingPlanCount}</div></div>
      <div class="card stat stat-warn"><div class="label">بلا جدول زمني</div><div class="value">${undatedPlanCount}</div><div class="hint">${agenda.total ? `${Math.round(undatedPlanCount / agenda.total * 100)}٪ من الإجراءات` : "—"}</div></div>
    </div>

    ${pillarRows.length ? `<div class="card daily-panel" style="margin-bottom:16px;"><div class="card-head"><h2>توزيع الإجراءات حسب المحور</h2><span class="pill pill-neutral">${planSummary.projectCount || 0} مشروعًا · ${agenda.total} إجراءً</span></div><div class="daily-pillar-grid">${pillarRows.map(([pillar, count]) => `<div><span>${esc(pillar)}</span><b>${count}</b></div>`).join("")}</div></div>` : ""}

    <div class="card daily-panel" style="margin-bottom:16px;">
      <div class="card-head"><h2>أولويات خطة القسم</h2><button class="link-btn" data-goto="agenda">فتح الأجندة التنفيذية</button></div>
      <div class="daily-plan-stack">
        <section class="daily-plan-group daily-plan-overdue"><div class="daily-plan-group-head"><div><span class="daily-plan-dot"></span><h3>متأخرة</h3></div><b>${overduePlanCount}</b></div>${planPriorities.overdue.length ? `<ul class="plain">${planPriorities.overdue.filter((entry) => isVisiblePriority(`plan:${entry.id}`)).slice(0, 6).map((entry) => planActionRow(entry, entry.period_end || entry.periodEnd || entry.period_start || entry.periodStart, "pill-critical", `plan:${entry.id}`)).join("")}</ul>` : '<p class="hint">لا توجد إجراءات متأخرة.</p>'}</section>
        <section class="daily-plan-group daily-plan-upcoming"><div class="daily-plan-group-head"><div><span class="daily-plan-dot"></span><h3>قادمة خلال 14 يومًا</h3></div><b>${upcomingPlanCount}</b></div>${planPriorities.upcoming.length ? `<ul class="plain">${planPriorities.upcoming.filter((entry) => isVisiblePriority(`plan:${entry.id}`)).slice(0, 6).map((entry) => planActionRow(entry, entry.period_start || entry.periodStart, "pill-warning", `plan:${entry.id}`)).join("")}</ul>` : '<p class="hint">لا توجد إجراءات قادمة خلال 14 يومًا.</p>'}</section>
        <section class="daily-plan-group daily-plan-undated"><div class="daily-plan-group-head"><div><span class="daily-plan-dot"></span><h3>بلا تاريخ</h3></div><b>${undatedPlanCount}</b></div>${planPriorities.undated.length ? `<ul class="plain">${planPriorities.undated.filter((entry) => isVisiblePriority(`plan:${entry.id}`)).slice(0, 6).map((entry) => planActionRow(entry, "بلا تاريخ", "pill-neutral", `plan:${entry.id}`)).join("")}</ul>` : '<p class="hint">كل الإجراءات مجدولة.</p>'}</section>
      </div>
      ${undatedPlanCount ? `<div class="daily-note daily-note-warning"><b>يحتاج قرارك: جدولة الإجراءات.</b> يوجد ${undatedPlanCount} إجراءً بلا تاريخ بداية أو نهاية؛ وهذا يمنع احتساب المتأخر والقادم بصورة موثوقة. افتح الأجندة وحدد موعدًا أو فترة تنفيذ لكل إجراء.</div>` : ""}
    </div>

    </section>

  </div>`;

  container.querySelectorAll("[data-goto]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const params = {};
      if (btn.dataset.studentId) params.studentId = btn.dataset.studentId;
      if (btn.dataset.caseId) params.caseId = btn.dataset.caseId;
      if (btn.dataset.planId) params.planId = btn.dataset.planId;
      onGoto(btn.dataset.goto, params);
    });
  });
  container.querySelectorAll("[data-daily-tab]").forEach((btn) => btn.addEventListener("click", () => {
    container.querySelectorAll("[data-daily-tab]").forEach((item) => { const active = item === btn; item.classList.toggle("active", active); item.setAttribute("aria-selected", String(active)); });
    container.querySelectorAll("[data-daily-page]").forEach((page) => { page.hidden = page.dataset.dailyPage !== btn.dataset.dailyTab; });
  }));

  container.querySelectorAll("[data-priority-review]").forEach((btn) => btn.addEventListener("click", async () => {
    markPriorityReviewed(btn.dataset.priorityReview); await mountDashboardView(container, { onGoto });
  }));
  container.querySelectorAll("[data-priority-snooze]").forEach((btn) => btn.addEventListener("click", async () => {
    const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
    const until = prompt("إلى أي تاريخ تريد التأجيل؟ (YYYY-MM-DD)", tomorrow.toISOString().slice(0,10));
    if (!until) return;
    const reason = prompt("اكتب سبب التأجيل");
    if (!reason) return;
    try { snoozePriority(btn.dataset.prioritySnooze, until, reason); await mountDashboardView(container, { onGoto }); } catch (error) { notify(error.message); }
  }));
  container.querySelectorAll("[data-priority-restore]").forEach((btn) => btn.addEventListener("click", async () => {
    clearPriorityDecision(btn.dataset.priorityRestore); await mountDashboardView(container, { onGoto });
  }));
  const reportHtml = dailyReportHtml(snapshot, new Intl.DateTimeFormat("ar-BH", { dateStyle: "full", timeStyle: "short", timeZone: "Asia/Bahrain" }).format(new Date()), dueReminders);
  container.querySelector("#daily-word").addEventListener("click", () => downloadAsWordDoc("تقرير أولويات اليوم", reportHtml, `أولويات-اليوم-${new Date().toISOString().slice(0,10)}`));
  container.querySelector("#daily-print").addEventListener("click", () => printDailyReport(reportHtml));

  await renderRemindersCard(container.querySelector("#dashboard-reminders"));
}
