import { buildBackup, downloadBackup, parseBackupFile, summarizeBackup, restoreBackup, listBackupSnapshots, fetchBackupSnapshot } from "../../services/backup-service.js?v=2026-09-24-scheduled-snapshots-1";
import { count, clear } from "../../services/cloud-runtime.js?v=2026-08-31-egress-1";
import { COLLECTIONS } from "../../core/config.js";
import { loadingHtml, errorHtml, showToast, confirmDialog } from "../shared/ui-states.js?v=2026-09-06-polish-1";
import { logAuditEvent } from "../audit/audit-service.js?v=2026-09-04-audit-1";

function esc(str) {
  return String(str ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

const COLLECTION_LABELS = {
  departmentPlanProjects: "مشاريع خطة القسم",
  agendaStatus: "بنود المتابعة المستوردة (تاريخي)",
  actionProgress: "حالة تنفيذ الإجراءات",
  followUpItems: "بنود تقرير المتابعة",
  reminders: "التذكيرات",
  students: "سجل الطلبة",
  academicFlags: "بيانات أكاديمية مجمَّعة (من تحليل Cowork)",
  termAverages: "المعدلات الفصلية الرسمية",
  guidanceCases: "الحالات الإرشادية",
  caseSessions: "جلسات متابعة الحالات",
  supportPlans: "خطط الدعم",
  supportPlanActions: "إجراءات خطط الدعم",
  careerSessions: "جلسات التوجيه المهني",
  promotedSubjects: "مقررات الطلاب المرفعين",
  promotedImportBatches: "دفعات استيراد المرفعين",
};

function renderSummary(counts) {
  const rows = Object.entries(counts).filter(([, n]) => n > 0);
  if (!rows.length) return '<p class="hint">لا توجد بيانات في هذه النسخة.</p>';
  return `
    <div class="tablewrap"><table>
      <tbody>
        ${rows.map(([key, n]) => `
          <tr><td>${esc(COLLECTION_LABELS[key] || key)}</td><td class="num">${n}</td></tr>
        `).join("")}
      </tbody>
    </table></div>
  `;
}

// كان فتح هذه الشاشة يجيب نسخة احتياطية كاملة (كل صفوف كل مجموعة، بما فيها
// جدول الدرجات الضخم — 22,982+ صفًا فعليًا) فقط لعرض جدول أعداد صغير، ثم
// الضغط على "تنزيل" يعيد نفس الجلب الكامل من جديد — فحصان كاملان بدون أي
// مؤشر تحميل أو رسالة خطأ لو صار عطل شبكة بالمنتصف، فيبدو التصدير "معلّقًا"
// أو "ما يشتغل" بصمت. الملخص الآن يستخدم count() (عدّ سريع من طرف الخادم،
// بدون تنزيل الصفوف نفسها) بدل بناء نسخة كاملة، والتنزيل الفعلي وحده يبني
// النسخة الكاملة — مع مؤشر تحميل ورسالة خطأ واضحة لو تعذّر.
async function renderExportSection(root) {
  root.innerHTML = `
    <div class="card">
      <h2>تصدير نسخة احتياطية</h2>
      <p class="hint">يحمّل ملف JSON واحد يحتوي كل بيانات مسار (الخطة، الأجندة، سجل الطلبة، الدرجات، التذكيرات...) — احتفظ به في مكان آمن (بريدك، قرص خارجي).</p>
      <div id="export-summary">${loadingHtml("جارٍ حساب أعداد السجلات…")}</div>
      <button class="btn btn-primary" id="export-btn" style="margin-top:12px;">تنزيل نسخة احتياطية الآن</button>
      <div id="export-status" style="margin-top:8px;"></div>
      <div id="historical-cleanup" style="margin-top:16px;"></div>
    </div>
  `;

  const summaryRoot = root.querySelector("#export-summary");
  const exportBtn = root.querySelector("#export-btn");
  const statusRoot = root.querySelector("#export-status");
  const cleanupRoot = root.querySelector("#historical-cleanup");

  exportBtn.addEventListener("click", async () => {
    exportBtn.disabled = true;
    const originalLabel = exportBtn.textContent;
    exportBtn.textContent = "جارٍ التحضير… قد يستغرق دقيقة مع البيانات الكبيرة";
    statusRoot.innerHTML = "";
    try {
      const fresh = await buildBackup({ force: true });
      downloadBackup(fresh);
      await logAuditEvent("export_backup", { tableName: "backup", count: Object.values(fresh.collections || {}).reduce((sum, rows) => sum + (Array.isArray(rows) ? rows.length : 0), 0) });
      showToast("تم تنزيل النسخة الاحتياطية بنجاح");
    } catch (err) {
      statusRoot.innerHTML = errorHtml(`تعذّر التصدير: ${err.message}`);
      showToast(`تعذّر التصدير: ${err.message}`, { type: "error" });
    } finally {
      exportBtn.disabled = false;
      exportBtn.textContent = originalLabel;
    }
  });

  try {
    let timer;
    const counts = await Promise.race([
      Promise.all(COLLECTIONS.map(async (name) => [name, await count(name)]))
        .then((entries) => Object.fromEntries(entries)),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("انتهت مهلة حساب السجلات. يمكنك تنزيل النسخة الاحتياطية مباشرة.")), 15000);
      }),
    ]).finally(() => clearTimeout(timer));
    summaryRoot.innerHTML = renderSummary(counts);
    const historicalCount = Number(counts.agendaStatus || 0);
    if (historicalCount > 0) {
      cleanupRoot.innerHTML = `
        <div class="sens">
          <div>
            <strong>تنظيف البيانات التاريخية:</strong>
            توجد ${historicalCount} بنود متابعة قديمة لا يعتمد عليها التطبيق في الإحصائيات أو التشغيل.
            <button class="btn" id="cleanup-agenda-status-btn" style="margin-top:10px; background:var(--critical); color:#fff;">تنظيف ${historicalCount} سجلًا تاريخيًا</button>
            <div id="cleanup-status" style="margin-top:8px;"></div>
          </div>
        </div>
      `;
      const cleanupBtn = cleanupRoot.querySelector("#cleanup-agenda-status-btn");
      const cleanupStatus = cleanupRoot.querySelector("#cleanup-status");
      cleanupBtn.addEventListener("click", async () => {
        if (!await confirmDialog(`سيتم حذف ${historicalCount} سجلًا تاريخيًا من agendaStatus فقط. لن تتأثر حالة تنفيذ الإجراءات الحالية. تأكد من تنزيل نسخة احتياطية أولًا. هل تريد المتابعة؟`)) return;
        cleanupBtn.disabled = true;
        cleanupBtn.textContent = "جارٍ التنظيف…";
        try {
          const before = await count("agendaStatus");
          await clear("agendaStatus");
          const after = await count("agendaStatus");
          if (after !== 0) throw new Error(`بقي ${after} سجلًا ولم يكتمل التنظيف`);
          await logAuditEvent("cleanup_historical_agenda_status", { tableName: "agendaStatus", count: before });
          cleanupRoot.innerHTML = '<p class="hint" role="status">تم تنظيف بيانات agendaStatus التاريخية بنجاح.</p>';
          showToast(`تم تنظيف ${before} سجلًا تاريخيًا بنجاح`);
        } catch (err) {
          cleanupBtn.disabled = false;
          cleanupBtn.textContent = `إعادة محاولة تنظيف ${historicalCount} سجلًا تاريخيًا`;
          cleanupStatus.innerHTML = errorHtml(`تعذّر التنظيف: ${err.message}`);
          showToast(`تعذّر التنظيف: ${err.message}`, { type: "error" });
        }
      });
    } else {
      cleanupRoot.innerHTML = '<p class="hint">لا توجد بيانات agendaStatus تاريخية تحتاج إلى تنظيف.</p>';
    }
  } catch (err) {
    summaryRoot.innerHTML = errorHtml(`تعذّر حساب أعداد السجلات: ${err.message}`);
  }
}

function formatBytes(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n)) return "—";
  return `${(n / (1024 * 1024)).toFixed(1)} م.ب`;
}

// نسخ pg_cron الأسبوعية التلقائية (آخر 4 فقط) — للاطمئنان إنها فعلًا
// تعمل، وتنزيل أي منها عند الحاجة، بلا انتظار الضغط اليدوي على "تنزيل الآن".
async function renderScheduledSnapshotsSection(root) {
  root.innerHTML = `
    <div class="card" style="margin-top:16px;">
      <h2>النسخ التلقائية الأسبوعية</h2>
      <p class="hint">تُبنى تلقائيًا كل خميس بالليل (Supabase)، ويُحتفَظ بآخر 4 نسخ فقط. هذه إضافة للنسخة اليدوية أعلاه، لا بديل عنها.</p>
      <div id="scheduled-snapshots-list">${loadingHtml("جارٍ تحميل قائمة النسخ…")}</div>
    </div>
  `;
  const listRoot = root.querySelector("#scheduled-snapshots-list");
  try {
    const snapshots = await listBackupSnapshots();
    if (!snapshots.length) {
      listRoot.innerHTML = emptyHtml("لا توجد نسخة تلقائية بعد — أول نسخة تُبنى الخميس القادم.");
      return;
    }
    listRoot.innerHTML = `
      <div class="tablewrap"><table>
        <thead><tr><th>التاريخ</th><th>الحجم</th><th></th></tr></thead>
        <tbody>
          ${snapshots.map((s) => `
            <tr>
              <td>${esc(new Date(s.created_at).toLocaleString("ar-BH"))}</td>
              <td class="num">${esc(formatBytes(s.size_bytes))}</td>
              <td><button class="btn btn-ghost" data-download-snapshot="${esc(s.id)}">تنزيل</button></td>
            </tr>
          `).join("")}
        </tbody>
      </table></div>
      <div id="scheduled-snapshot-status" style="margin-top:8px;"></div>
    `;
    const statusRoot = listRoot.querySelector("#scheduled-snapshot-status");
    listRoot.querySelectorAll("[data-download-snapshot]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        btn.disabled = true;
        const original = btn.textContent;
        btn.textContent = "جارٍ التحضير…";
        statusRoot.innerHTML = "";
        try {
          const data = await fetchBackupSnapshot(btn.dataset.downloadSnapshot);
          downloadBackup(data);
          showToast("تم تنزيل النسخة التلقائية بنجاح");
        } catch (err) {
          statusRoot.innerHTML = errorHtml(`تعذّر التنزيل: ${err.message}`);
          showToast(`تعذّر التنزيل: ${err.message}`, { type: "error" });
        } finally {
          btn.disabled = false;
          btn.textContent = original;
        }
      });
    });
  } catch (err) {
    listRoot.innerHTML = errorHtml(`تعذّر تحميل قائمة النسخ التلقائية: ${err.message}`);
  }
}

export function renderImportSection(root, onRestored) {
  root.innerHTML = `
    <div class="card" style="margin-top:16px;">
      <h2>استيراد نسخة احتياطية</h2>
      <div class="sens">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/></svg>
        <div><strong>تنبيه:</strong> البيانات مشتركة سحابيًا لكل الحسابات النشطة — هذا الاستيراد يستبدل بيانات الجميع (كل المرشدين، من أي جهاز)، وليس بيانات هذا الجهاز فقط. لا يوجد دمج. صدّر نسخة من البيانات الحالية أولًا إن أردت الاحتفاظ بها.</div>
      </div>
      <input type="file" id="import-file" aria-label="ملف النسخة الاحتياطية (JSON)" accept="application/json,.json" style="margin-bottom:12px;">
      <div id="import-preview"></div>
    </div>
  `;

  const fileInput = root.querySelector("#import-file");
  const previewRoot = root.querySelector("#import-preview");

  const MAX_BACKUP_BYTES = 100 * 1024 * 1024; // نسخة كاملة حقيقية بأكبر جدول حالي (~23 ألف صف درجات) أقل من هذا بكثير — أي ملف أكبر غالبًا تالف أو ليس نسخة مسار
  fileInput.addEventListener("change", async () => {
    const file = fileInput.files[0];
    if (!file) return;
    if (!/\.json$/i.test(file.name)) {
      previewRoot.innerHTML = errorHtml("الملف يجب أن يكون بصيغة JSON (.json)");
      fileInput.value = "";
      return;
    }
    if (file.size > MAX_BACKUP_BYTES) {
      previewRoot.innerHTML = errorHtml(`حجم الملف كبير جدًا (${(file.size / 1024 / 1024).toFixed(1)} م.ب) — تأكد أنه نسخة احتياطية حقيقية من مسار`);
      fileInput.value = "";
      return;
    }
    previewRoot.innerHTML = loadingHtml("جارٍ القراءة…");
    try {
      const text = await file.text();
      const data = parseBackupFile(text);
      const counts = summarizeBackup(data);
      previewRoot.innerHTML = `
        <p class="hint">من ${esc(data.exportedAt ? new Date(data.exportedAt).toLocaleString("ar-BH") : "تاريخ غير معروف")}:</p>
        ${renderSummary(counts)}
        <button class="btn btn-primary" id="restore-btn" style="margin-top:12px; background:var(--critical);">استبدال كل البيانات الحالية بهذه النسخة</button>
      `;
      previewRoot.querySelector("#restore-btn").addEventListener("click", async () => {
        if (!await confirmDialog("سيُستبدل كل بيانات مسار المشتركة (لكل المرشدين، وليس هذا الجهاز فقط) بمحتوى الملف نهائيًا. هل أنت متأكد؟")) return;
        previewRoot.innerHTML = loadingHtml("جارٍ الاستعادة…");
        try {
          await restoreBackup(data);
          previewRoot.innerHTML = '<p class="hint" role="status">تم الاستعادة بنجاح. جارٍ إعادة التحميل…</p>';
          await onRestored();
        } catch (err) {
          previewRoot.innerHTML = errorHtml(`تعذّرت الاستعادة: ${err.message}`);
          showToast(`تعذّرت الاستعادة: ${err.message}`, { type: "error" });
        }
      });
    } catch (err) {
      previewRoot.innerHTML = errorHtml(err.message);
    }
  });
}

// يُستخدم داخل تبويب «النسخ الاحتياطي» بشاشة الاستيراد (الشاشة المستقلة
// أُزيلت من القائمة لتجنّب التكرار؛ ‎#backup القديم يحوَّل لهذا التبويب).
export async function mountBackupSections(root) {
  root.innerHTML = '<div id="backup-export"></div><div id="backup-scheduled"></div>';
  await renderExportSection(root.querySelector("#backup-export"));
  await renderScheduledSnapshotsSection(root.querySelector("#backup-scheduled"));
}

export async function mountBackupView(container) {
  container.innerHTML = `
    <div class="topbar">
      <div><h1>النسخ الاحتياطي</h1><div class="sub">بيانات مسار مخزّنة سحابيًا ومشتركة لكل الحسابات النشطة — تصدير نسخة JSON للأرشفة (الاستيراد/الاستعادة صار من تبويب الاستيراد بالإدارة)</div></div>
    </div>
    <div id="backup-export"></div>
    <div id="backup-scheduled"></div>
  `;

  await renderExportSection(container.querySelector("#backup-export"));
  await renderScheduledSnapshotsSection(container.querySelector("#backup-scheduled"));
}
