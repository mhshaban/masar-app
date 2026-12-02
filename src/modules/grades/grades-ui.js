import { list as listAll } from "../../services/cloud-runtime.js";
import { computeStudentAchievement, computeSubjectAchievement, TIER_LABELS } from "./achievement-service.js?v=2026-11-03-exact-tiers-1";
import { formatPct } from "../shared/format-pct.js?v=2026-10-01-avg-decimals-1";
import { computeStudentGradeSummaries } from "./grade-flags-service.js?v=2026-11-03-grades-phones-1";
import { listStudents } from "../students/students-service.js?v=2026-08-31-record-edit-1";
import { ensureXlsx } from "../../services/vendor-loader.js?v=2026-09-07-academic-fix-1";
import { logAuditEvent } from "../audit/audit-service.js?v=2026-09-04-audit-1";
import { notify } from "../shared/ui-states.js?v=2026-09-06-polish-1";
import { mountCheckpointsTab } from "./checkpoints-ui.js?v=2026-12-02-multi-file-1";
import { mountFeederSchoolsTab } from "./feeder-schools-ui.js?v=2026-11-26-feeder-2";

function esc(str) {
  return String(str ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

// إحصائيات بسيطة من academicFlags (صف واحد لكل طالب، أرقام مجمَّعة جاهزة
// من تحليل Cowork) — بدل حساب معدل حسب المقرر من آلاف صفوف الدرجات الخام
// كما كان سابقًا. الآن مجرد متوسط على أرقام قليلة أصلًا.
async function getAcademicStats() {
  const [allFlags, students] = await Promise.all([listAll("academicFlags"), listStudents()]);
  const currentStudentIds = new Set(students.map((student) => String(student.id)));
  const flags = allFlags.filter((flag) => currentStudentIds.has(String(flag.studentId)));
  // finalCumulativeAverage (المعدل التراكمي الرسمي المطبوع بالشهادة) أولًا،
  // ثم overallPct كبديل فقط عند غيابه — نفس السبب الموثَّق بـ
  // achievement-service.js: overallPct وحده منحرف كثيرًا لأي طالب لم تُلتقَط
  // له سوى مواد قليلة من شهادته.
  const overallValues = flags.map((f) => f.finalCumulativeAverage ?? f.overallPct).filter((v) => v != null);
  const overallAvg = overallValues.length
    ? overallValues.reduce((sum, v) => sum + Number(v), 0) / overallValues.length
    : 0;

  const bySubject = new Map();
  for (const f of flags) {
    for (const s of f.subjects || []) {
      if (s.pct == null) continue;
      if (!bySubject.has(s.subject)) bySubject.set(s.subject, []);
      bySubject.get(s.subject).push(Number(s.pct));
    }
  }
  const subjectStats = [...bySubject.entries()]
    .map(([subject, pcts]) => ({ subject, count: pcts.length, avgPct: pcts.reduce((a, b) => a + b, 0) / pcts.length }))
    .sort((a, b) => a.avgPct - b.avgPct);

  return { studentCount: flags.length, overallAvg, subjectStats };
}

async function renderAnalyticsTab(root) {
  const stats = await getAcademicStats();
  if (!stats.studentCount) {
    root.innerHTML = '<div class="card"><div class="empty">لا توجد بيانات أكاديمية بعد — تُستورَد من تحليل Cowork لشهادات ودرجات الطلبة</div></div>';
    return;
  }
  root.innerHTML = `
    <div class="grid g4" style="margin-bottom:16px;">
      <div class="card stat"><div class="label">طلاب لديهم بيانات أكاديمية</div><div class="value">${stats.studentCount}</div></div>
      <div class="card stat"><div class="label">المعدل العام</div><div class="value">${formatPct(stats.overallAvg)}٪</div></div>
    </div>
    <div class="card">
      <h2>المعدل حسب المقرر</h2>
      <p class="hint">مرتبة من الأضعف إلى الأعلى لتحديد المقررات التي تحتاج دعمًا أولًا.</p>
      <div class="tablewrap"><table>
        <thead><tr><th>المقرر</th><th>عدد الطلاب</th><th>المعدل</th></tr></thead>
        <tbody>
          ${stats.subjectStats.map((s) => `
            <tr><td>${esc(s.subject)}</td><td class="num">${s.count}</td><td class="num">${formatPct(s.avgPct)}٪</td></tr>
          `).join("")}
        </tbody>
      </table></div>
    </div>
  `;
}

const phonesCell = (r) => ((r.phones || []).length ? `<span dir="ltr" style="unicode-bidi:isolate; white-space:nowrap;">${r.phones.map(esc).join(" · ")}</span>` : "—");

// تصدير القائمة المعروضة حاليًا (حسب البطاقة أو المادة المختارة) إلى Excel،
// بأرقام التواصل في أعمدة مستقلة لسهولة الاتصال أو الدمج.
async function exportListExcel(rows, { sheetName, fileName, scoreLabel, scoreOf, extra = () => ({}) }) {
  if (!rows.length) throw new Error("لا يوجد طلاب بهذه القائمة لتصديرهم");
  const XLSX = await ensureXlsx();
  const data = rows.map((r, i) => {
    const phones = r.phones || [];
    return {
      "م": i + 1,
      "اسم الطالب": r.studentName || "",
      "الرقم الأكاديمي": r.academicId || r.studentId || "",
      "المستوى": r.level || "",
      "الشعبة": r.section || "",
      "رقم التواصل ١": phones[0] || "",
      "رقم التواصل ٢": phones[1] || "",
      "رقم التواصل ٣": phones[2] || "",
      [scoreLabel]: scoreOf(r),
      "التقدير": r.rating || "",
      ...extra(r),
    };
  });
  const sheet = XLSX.utils.json_to_sheet(data);
  sheet["!cols"] = Object.keys(data[0]).map((key) => ({ wch: Math.min(45, Math.max(8, key.length + 3, ...data.map((row) => String(row[key] ?? "").length + 2))) }));
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, sheetName.slice(0, 31));
  workbook.Workbook = { Views: [{ RTL: true }] };
  XLSX.writeFile(workbook, `${fileName}-${new Date().toISOString().slice(0, 10)}.xlsx`.replace(/[\\/:*?"<>|]/g, "-"), { compression: true });
  await logAuditEvent("export_excel", { tableName: "academicFlags", count: rows.length });
}

const withBusy = async (button, task) => {
  const original = button.textContent;
  button.disabled = true;
  button.textContent = "جارٍ التصدير…";
  try { await task(); } catch (error) { notify(error.message || "تعذّر التصدير"); } finally { button.disabled = false; button.textContent = original; }
};

function tierPill(tier) {
  if (tier === "high") return "pill-success";
  if (tier === "medium") return "pill-warning";
  return "pill-critical";
}

function renderOverallClassification(root, achievement, needsSupport, onGoto) {
  const counts = { high: 0, medium: 0, low: 0 };
  for (const r of achievement) counts[r.tier] += 1;
  // "يحتاجون تدخل" يشمل طلابًا بلا معدل عام (محرومون بكل المواد مثلًا) فلا
  // صف لهم بقائمة التصنيف: يُكوَّن صفهم من ملخص الدرجات نفسه.
  const achievementById = new Map(achievement.map((r) => [String(r.studentId), r]));
  const needsSupportRows = needsSupport.map((s) => achievementById.get(String(s.studentId)) || {
    studentId: s.studentId, studentName: s.studentName, academicId: s.academicId, level: s.level, section: s.section, phones: s.phones,
    avgPct: s.avgPct, rating: "", tier: "low", weakSubjects: [], reasons: s.reasons,
  });

  // بطاقات علوية قابلة للضغط — هي نفسها الفلتر (ألغينا شريط الفلاتر
  // المكرَّر تحتها). "يحتاجون تدخل" هنا نفس مرشّحي القائمة التفصيلية أسفل
  // الصفحة (نفس معيار الحالات الإرشادية/خطط الدعم)، لا شريحة "متدني" —
  // طالب قد يظهر بالاثنين معًا أو بواحد فقط.
  const FILTERS = [
    { key: "", label: `الكل (${achievement.length})` },
    { key: "high", label: `${TIER_LABELS.high} (${counts.high})` },
    { key: "medium", label: `${TIER_LABELS.medium} (${counts.medium})` },
    { key: "low", label: `${TIER_LABELS.low} (${counts.low})` },
    { key: "needs-support", label: `يحتاجون تدخل (${needsSupport.length})` },
  ];

  root.innerHTML = `
    <div class="grid g5" style="margin-bottom:16px;" id="tier-cards">
      ${FILTERS.map((f) => `<div class="card stat selectable${f.key === "" ? " on" : ""}" data-tier="${f.key}"><div class="label">${esc(f.label)}</div><div class="value"${f.key === "needs-support" ? ' style="color:var(--critical);"' : ""}>${f.key === "needs-support" ? needsSupport.length : f.key === "" ? achievement.length : counts[f.key]}</div></div>`).join("")}
    </div>
    <div class="tier-toolbar">
      <input type="search" id="tier-search" placeholder="ابحث بالاسم أو الشعبة أو المادة…" aria-label="بحث في الطلبة">
      <select id="tier-level" aria-label="المستوى"><option value="">كل المستويات</option>${[...new Set(achievement.map((r) => r.level).filter(Boolean))].sort().map((l) => `<option value="${esc(l)}">${esc(l)}</option>`).join("")}</select>
      <button class="link-btn" type="button" data-goto="support">فتح شاشة خطط الدعم</button>
    </div>
    <div id="tier-table"></div>

  `;

  const PAGE_SIZE = 50;
  let currentTier = "";
  let page = 0;
  const drawTable = (tier = currentTier) => {
    if (tier !== currentTier) page = 0;
    currentTier = tier;
    const q = String(root.querySelector("#tier-search")?.value || "").trim();
    const level = root.querySelector("#tier-level")?.value || "";
    const rows = (tier === "needs-support" ? needsSupportRows
      : tier ? achievement.filter((r) => r.tier === tier)
      : achievement).filter((r) => (!level || r.level === level)
        && (!q || [r.studentName, r.section, r.level, r.academicId, ...(r.weakSubjects || []).map((w) => w.subject)].filter(Boolean).join(" ").includes(q)));
    const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
    if (page >= pages) page = pages - 1;
    const pageRows = rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
    const filter = FILTERS.find((f) => f.key === tier) || FILTERS[0];
    root.querySelector("#tier-table").innerHTML = `
      <div class="card">
        <div class="card-head"><h2>${esc(filter.label.replace(/\s*\(\d+\)$/, ""))} (${rows.length})</h2><button class="btn btn-ghost" type="button" id="tier-export">تصدير القائمة (Excel)</button></div>
        <div class="tablewrap"><table>
          <thead><tr><th>الطالب</th><th>الصف</th><th>أرقام التواصل</th><th>المعدل العام</th><th>التقدير</th><th>مواد ضعيفة (أقل من 50٪)</th></tr></thead>
          <tbody>
            ${pageRows.map((r) => `
              <tr data-goto-student="${esc(r.studentId)}">
                <td>${esc(r.studentName) || esc(r.studentId)}</td>
                <td>${esc(r.level) || "—"} ${esc(r.section) || ""}</td>
                <td>${phonesCell(r)}</td>
                <td class="num" style="font-weight:700;">${r.avgPct == null ? "—" : `${formatPct(r.avgPct)}٪`}</td>
                <td>${r.rating ? `<span class="pill ${tierPill(r.tier)}">${esc(r.rating)}</span>` : "—"}</td>
                <td>${r.weakSubjects.length ? esc(r.weakSubjects.map((w) => `${w.subject} (${w.pct}٪)`).join("، ")) : r.reasons ? esc(r.reasons.join(" · ")) : "—"}</td>
              </tr>
            `).join("")}
          </tbody>
        </table></div>
        ${rows.length ? "" : '<div class="empty">لا يوجد طلبة مطابقون</div>'}
        ${pages > 1 ? `<div class="pager"><button class="btn btn-ghost" type="button" data-page="-1" ${page === 0 ? "disabled" : ""}>السابق</button><span class="hint">صفحة ${page + 1} من ${pages}</span><button class="btn btn-ghost" type="button" data-page="1" ${page >= pages - 1 ? "disabled" : ""}>التالي</button></div>` : ""}
      </div>
    `;
    root.querySelectorAll("#tier-table [data-page]").forEach((btn) => btn.addEventListener("click", () => {
      page += Number(btn.dataset.page);
      drawTable();
      root.querySelector("#tier-table").scrollIntoView({ block: "start" });
    }));
    root.querySelectorAll("#tier-table [data-goto-student]").forEach((row) => {
      row.addEventListener("click", () => onGoto && onGoto("students", { studentId: row.dataset.gotoStudent }));
    });
    const listName = filter.label.replace(/\s*\(\d+\)$/, "");
    root.querySelector("#tier-export").addEventListener("click", (e) => withBusy(e.currentTarget, () => exportListExcel(rows, {
      sheetName: listName,
      fileName: `تصنيف-الطلاب-${listName}`,
      scoreLabel: "المعدل العام",
      scoreOf: (r) => (r.avgPct == null ? "" : Number(formatPct(r.avgPct))),
      extra: (r) => ({ "مواد ضعيفة (أقل من 50٪)": r.weakSubjects.length ? r.weakSubjects.map((w) => `${w.subject} (${w.pct}٪)`).join("، ") : (r.reasons || []).join(" · ") }),
    })));
  };
  drawTable("");
  root.querySelector("#tier-search").addEventListener("input", () => { page = 0; drawTable(); });
  root.querySelector("#tier-level").addEventListener("change", () => { page = 0; drawTable(); });

  root.querySelectorAll("#tier-cards .card").forEach((card) => {
    card.addEventListener("click", () => {
      root.querySelectorAll("#tier-cards .card").forEach((c) => c.classList.remove("on"));
      card.classList.add("on");
      drawTable(card.dataset.tier);
    });
  });

  root.querySelectorAll("[data-goto]").forEach((btn) => {
    btn.addEventListener("click", () => onGoto && onGoto(btn.dataset.goto));
  });
}

function renderSubjectClassification(root, subjectAchievement) {
  if (!subjectAchievement.length) {
    root.innerHTML = '<div class="card"><div class="empty">لا توجد بيانات أكاديمية بعد</div></div>';
    return;
  }

  root.innerHTML = `
    <div class="card" style="margin-bottom:16px;">
      <label class="hint" for="subject-select" style="display:block;margin-bottom:6px;">اختر مقررًا</label>
      <select id="subject-select" style="width:100%; max-width:320px; padding:9px 12px; border-radius:9px; border:1px solid var(--border); font-family:inherit; font-size:13px; background:var(--surface); color:inherit;">
        ${subjectAchievement.map((s) => `<option value="${esc(s.subject)}">${esc(s.subject)} (${s.students.length} طالبًا)</option>`).join("")}
      </select>
    </div>
    <div id="subject-detail"></div>
  `;

  const detailRoot = root.querySelector("#subject-detail");
  const drawSubject = (subjectName) => {
    const subject = subjectAchievement.find((s) => s.subject === subjectName) || subjectAchievement[0];
    detailRoot.innerHTML = `
      <div class="grid g3" style="margin-bottom:16px;">
        <div class="card stat"><div class="label">${TIER_LABELS.high} (90٪ فأكثر)</div><div class="value">${subject.counts.high}</div></div>
        <div class="card stat"><div class="label">${TIER_LABELS.medium} (60–90٪)</div><div class="value">${subject.counts.medium}</div></div>
        <div class="card stat"><div class="label">${TIER_LABELS.low} (أقل من 60٪)</div><div class="value">${subject.counts.low}</div></div>
      </div>
      <div class="card">
        <div class="card-head"><h2>${esc(subject.subject)}</h2><button class="btn btn-ghost" type="button" id="subject-export">تصدير القائمة (Excel)</button></div>
        <p class="hint">مرتبة من الأضعف إلى الأعلى.</p>
        <div class="tablewrap"><table>
          <thead><tr><th>الطالب</th><th>الصف</th><th>أرقام التواصل</th><th>الدرجة</th><th>التقدير</th></tr></thead>
          <tbody>
            ${subject.students.map((s) => `
              <tr>
                <td>${esc(s.studentName) || esc(s.studentId)}</td>
                <td>${esc(s.level) || "—"} ${esc(s.section) || ""}</td>
                <td>${phonesCell(s)}</td>
                <td class="num" style="font-weight:700;">${Number.isInteger(s.pct) ? s.pct : formatPct(s.pct)}٪</td>
                <td><span class="pill ${tierPill(s.tier)}">${esc(s.rating)}</span></td>
              </tr>
            `).join("")}
          </tbody>
        </table></div>
      </div>
    `;
    detailRoot.querySelector("#subject-export").addEventListener("click", (e) => withBusy(e.currentTarget, () => exportListExcel(subject.students, {
      sheetName: subject.subject,
      fileName: `درجات-${subject.subject}`,
      scoreLabel: "الدرجة",
      scoreOf: (r) => Number(r.pct),
    })));
  };
  drawSubject(subjectAchievement[0].subject);
  root.querySelector("#subject-select").addEventListener("change", (e) => drawSubject(e.target.value));
}

async function renderClassificationTab(root, onGoto) {
  const [achievement, subjectAchievement, needsSupport] = await Promise.all([
    computeStudentAchievement(),
    computeSubjectAchievement(),
    computeStudentGradeSummaries(),
  ]);
  if (!achievement.length) {
    root.innerHTML = '<div class="card"><div class="empty">لا توجد بيانات أكاديمية بعد</div></div>';
    return;
  }

  root.innerHTML = `
    <div class="chip-row" id="classification-mode-chips">
      <div class="chip on" data-mode="overall">حسب المعدل العام</div>
      <div class="chip" data-mode="subject">حسب المادة</div>
    </div>
    <div id="classification-content"></div>
  `;

  const contentRoot = root.querySelector("#classification-content");
  const drawMode = (mode) => {
    if (mode === "subject") renderSubjectClassification(contentRoot, subjectAchievement);
    else renderOverallClassification(contentRoot, achievement, needsSupport, onGoto);
  };
  drawMode("overall");

  root.querySelectorAll("#classification-mode-chips .chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      root.querySelectorAll("#classification-mode-chips .chip").forEach((c) => c.classList.remove("on"));
      chip.classList.add("on");
      drawMode(chip.dataset.mode);
    });
  });
}

export async function mountGradesView(container, { onGoto } = {}) {
  container.innerHTML = `
    <div class="topbar">
      <div><h1>الدرجات والتحليلات</h1></div>
    </div>
    <div class="tabs">
      <div class="tab active" data-tab="classification">تصنيف الطلاب</div>
      <div class="tab" data-tab="checkpoints">الوقفات التقويمية</div>
      <div class="tab" data-tab="feeder">المدارس الرافدة</div>
      <div class="tab" data-tab="analytics">التحليلات</div>
    </div>
    <div id="grades-classification-root"></div>
    <div id="grades-checkpoints-root" style="display:none;"></div>
    <div id="grades-feeder-root" style="display:none;"></div>
    <div id="grades-analytics-root" style="display:none;"></div>
  `;

  const analyticsRoot = container.querySelector("#grades-analytics-root");
  const classificationRoot = container.querySelector("#grades-classification-root");
  const checkpointsRoot = container.querySelector("#grades-checkpoints-root");
  const feederRoot = container.querySelector("#grades-feeder-root");
  const roots = { analytics: analyticsRoot, classification: classificationRoot, checkpoints: checkpointsRoot, feeder: feederRoot };

  await renderClassificationTab(classificationRoot, onGoto);

  container.querySelectorAll(".tab").forEach((tab) => {
    tab.addEventListener("click", async () => {
      container.querySelectorAll(".tab").forEach((t) => t.classList.remove("active"));
      tab.classList.add("active");
      const active = tab.dataset.tab;
      Object.entries(roots).forEach(([key, root]) => { root.style.display = key === active ? "" : "none"; });
      if (active === "analytics") await renderAnalyticsTab(analyticsRoot);
      if (active === "classification") await renderClassificationTab(classificationRoot, onGoto);
      if (active === "checkpoints") await mountCheckpointsTab(checkpointsRoot, { onGoto });
      if (active === "feeder") await mountFeederSchoolsTab(feederRoot, { onGoto });
    });
  });
}
