// جمع صور الطلبة الناقصة: الطالب المطلوب منه صورة يدخل الصفحة العامة
// student-photo.html (دالة student-photo) برقمه الأكاديمي ورقمه الشخصي ويرفع
// صورة 2:3، وهنا يراجع القسم الصور ويعتمدها أو يرفضها.
//
// الطلبة المطلوبون = صفوف جدول studentPhotoResponses (id = id الطالب = الرقم
// الأكاديمي)، status: requested | pending | approved | rejected.
// المرسلة: حاوية student-photo-uploads الخاصة (pending/<الرقم>-<وقت>.jpg).
// الاعتماد ينسخها إلى student-photos/<الرقم>/avatar.webp — المسار الذي يقرأ
// منه التطبيق صور الطلبة السحابية (ملف الطالب والبطاقات) — فتظهر مباشرة،
// ويُنزَّل ZIP بأسماء <الرقم الأكاديمي>.jpg لنسخها لمجلد «صور الطلاب».
import { SB_URL, SB_KEY, getAccessToken } from "../../services/supabase-config.js";
import { list as listAll, save } from "../../services/cloud-runtime.js?v=2026-08-31-egress-1";
import { getCurrentProfile } from "../../services/auth-service.js?v=2026-09-04-form-actor-1";
import { notify, confirmDialog } from "../shared/ui-states.js?v=2026-09-06-polish-1";
import { logAuditEvent } from "../audit/audit-service.js?v=2026-09-04-audit-1";
import { buildStoredZip } from "../forms/teacher-photo-review.js?v=2026-12-09-teacher-photos-4";
import { resetCloudStudentPhotoCache } from "./student-photo-cloud.js?v=2026-11-16-cloud-photos-1";

const UPLOADS = "student-photo-uploads";
const PHOTOS = "student-photos";
const RESPONSES = "studentPhotoResponses";
export const STUDENT_PHOTO_PAGE = "student-photo.html";

export const STUDENT_PHOTO_STATUS = {
  requested: { label: "لم يرفع بعد", tone: "muted" },
  pending: { label: "بانتظار الاعتماد", tone: "warn" },
  approved: { label: "معتمدة", tone: "ok" },
  rejected: { label: "مرفوضة", tone: "bad" },
};

const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function studentPhotoStatus(response) {
  return STUDENT_PHOTO_STATUS[response?.status] ? response.status : "requested";
}

// معتمدة جديدة = اعتُمدت ولم تُنزَّل بعد اعتمادها، فكل صورة تُنزَّل مرة واحدة.
export function isNewApprovedStudent(response) {
  if (response?.status !== "approved" || !response.approvedAt) return false;
  return !response.downloadedAt || response.downloadedAt < response.approvedAt;
}

export function buildStudentPhotoRows(responses) {
  const rows = responses.map((response) => ({
    id: String(response.id),
    name: response.studentName || "",
    section: response.section || "",
    response,
    status: studentPhotoStatus(response),
    when: response.approvedAt || response.rejectedAt || response.submittedAt || "",
  })).sort((a, b) => a.section.localeCompare(b.section, "ar") || a.name.localeCompare(b.name, "ar"));
  const counts = { all: rows.length, requested: 0, pending: 0, approved: 0, rejected: 0, newApproved: 0 };
  for (const row of rows) {
    counts[row.status]++;
    if (isNewApprovedStudent(row.response)) counts.newApproved++;
  }
  return { rows, counts };
}

export function filterStudentPhotoRows(rows, filter, query) {
  const q = String(query || "").trim().toLowerCase();
  return rows.filter((row) => {
    if (filter && filter !== "all" && row.status !== filter) return false;
    return !q || `${row.name} ${row.section} ${row.id}`.toLowerCase().includes(q);
  });
}

// ---------------- التخزين ----------------
function authHeaders(extra = {}) {
  const token = getAccessToken();
  if (!token) throw new Error("الجلسة منتهية — سجّل الدخول من جديد.");
  return { apikey: SB_KEY, Authorization: `Bearer ${token}`, ...extra };
}
const objectPath = (path) => path.split("/").map(encodeURIComponent).join("/");

async function fetchBlob(bucket, path) {
  const res = await fetch(`${SB_URL}/storage/v1/object/authenticated/${bucket}/${objectPath(path)}`, { headers: authHeaders(), cache: "no-store" });
  if (!res.ok) throw new Error("تعذّر تنزيل الصورة.");
  return res.blob();
}

async function uploadApproved(studentId, blob) {
  const res = await fetch(`${SB_URL}/storage/v1/object/${PHOTOS}/${objectPath(`${studentId}/avatar.webp`)}`, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "image/jpeg", "x-upsert": "true", "cache-control": "60" }),
    body: blob,
  });
  if (!res.ok) throw new Error("تعذّر حفظ الصورة المعتمدة.");
}

const thumbCache = new Map();
function thumbUrl(bucket, path) {
  const key = `${bucket}/${path}`;
  if (!thumbCache.has(key)) {
    thumbCache.set(key, fetchBlob(bucket, path).then((blob) => URL.createObjectURL(blob)).catch(() => { thumbCache.delete(key); return null; }));
  }
  return thumbCache.get(key);
}

// ---------------- الواجهة ----------------
const FILTERS = [["all", "الكل"], ["requested", "لم يرفع بعد"], ["pending", "بانتظار الاعتماد"], ["approved", "معتمدة"], ["rejected", "مرفوضة"]];
const TONE_STYLE = {
  ok: "background:#e5f4ec;color:#1f7a4d;",
  warn: "background:#fff4dc;color:#8a5a00;",
  bad: "background:#fbe9e8;color:#a8322d;",
  muted: "background:var(--surface-2);color:var(--ink-2);",
};
const fmtDate = (iso) => {
  if (!iso) return "";
  try { return new Date(iso).toLocaleDateString("ar-BH", { day: "numeric", month: "short", timeZone: "Asia/Bahrain" }); } catch { return ""; }
};
function canReview() {
  const profile = getCurrentProfile();
  return profile?.role === "admin" || profile?.role === "counselor" || profile?.is_admin === true;
}

export async function renderStudentPhotoReview(root, { onBack } = {}) {
  root.innerHTML = '<div class="empty" role="status">جارٍ تحميل صور الطلبة…</div>';
  const state = { filter: "all", query: "", data: buildStudentPhotoRows(await listAll(RESPONSES)) };
  const reviewer = canReview();
  const pageUrl = new URL(STUDENT_PHOTO_PAGE, document.baseURI).href;

  root.innerHTML = `
    <div class="topbar"><div><h1>جمع صور الطلبة</h1><div class="sub">الطالب يدخل برقمه الأكاديمي ورقمه الشخصي ويرفع صورته، فتظهر هنا للاعتماد. الصورة المعتمدة تظهر مباشرة في ملف الطالب وبطاقته.</div></div>
      <div class="forms-actions">${onBack ? '<button class="btn btn-ghost" id="sp-back" type="button">رجوع لسجل الطلبة</button>' : ""}</div></div>
    <div class="card" style="margin-bottom:16px;"><div class="forms-toolbar"><div><h2>رابط الطلبة</h2><div class="hint" dir="ltr" style="text-align:right;">${esc(pageUrl)}</div></div>
      <div class="forms-actions"><button class="btn btn-ghost" id="sp-copy" type="button">نسخ الرابط</button><button class="btn btn-ghost" id="sp-copy-msg" type="button">نسخ رسالة للطلبة</button><button class="btn btn-ghost" id="sp-open" type="button">فتح الصفحة</button><button class="btn btn-primary" id="sp-zip" type="button"></button></div></div></div>
    <div class="grid g4" style="margin-bottom:16px;" id="sp-cards"></div>
    <div class="card"><div class="forms-toolbar"><div class="search"><input id="sp-search" type="search" placeholder="بحث بالاسم أو الشعبة أو الرقم..."></div><div class="hint" id="sp-count"></div></div><div id="sp-table"></div></div>`;

  const cards = root.querySelector("#sp-cards");
  const table = root.querySelector("#sp-table");

  function renderCards() {
    const c = state.data.counts;
    cards.innerHTML = FILTERS.map(([key, label]) => `<div class="card stat selectable${state.filter === key ? " on" : ""}" data-filter="${key}" role="button" tabindex="0"><div class="label">${esc(label)}</div><div class="value"${key === "pending" && c.pending ? ' style="color:#b07a00;"' : ""}>${c[key]}</div>${key === "all" ? `<div class="delta">رفع ${c.pending + c.approved + c.rejected} من ${c.all}</div>` : ""}</div>`).join("");
    cards.querySelectorAll("[data-filter]").forEach((card) => {
      const pick = () => { state.filter = card.dataset.filter; renderCards(); renderTable(); };
      card.addEventListener("click", pick);
      card.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); } });
    });
  }

  const thumb = (bucket, path, label) => `<div data-bucket="${esc(bucket)}" data-photo="${esc(path)}" title="${esc(label)}" style="width:60px;height:90px;border-radius:8px;overflow:hidden;background:var(--surface-2);display:grid;place-items:center;font-size:11px;color:var(--ink-2);">…</div>`;
  const noPhoto = '<div style="width:60px;height:90px;border-radius:8px;border:1.5px dashed var(--line);display:grid;place-items:center;font-size:11px;color:var(--ink-2);text-align:center;">بلا صورة</div>';

  function renderTable() {
    const rows = filterStudentPhotoRows(state.data.rows, state.filter, state.query);
    root.querySelector("#sp-count").textContent = `${rows.length} طالب`;
    if (!rows.length) { table.innerHTML = '<div class="empty">لا توجد بيانات مطابقة</div>'; return; }
    table.innerHTML = `<div class="tablewrap"><table><thead><tr><th>الصورة</th><th>الطالب</th><th>الشعبة</th><th>الحالة</th><th></th></tr></thead><tbody>${rows.map((row) => {
      const tone = STUDENT_PHOTO_STATUS[row.status].tone;
      const pendingPath = row.status === "pending" ? row.response?.pendingPath : "";
      const photo = pendingPath ? thumb(UPLOADS, pendingPath, "الصورة المرسلة") : row.status === "approved" ? thumb(PHOTOS, `${row.id}/avatar.webp`, "الصورة المعتمدة") : noPhoto;
      const actions = pendingPath && reviewer
        ? `<div class="forms-actions"><button class="btn btn-primary" data-approve="${esc(row.id)}" type="button">اعتماد</button><button class="link-btn forms-danger" data-reject="${esc(row.id)}" type="button">رفض</button></div>`
        : "";
      return `<tr><td>${photo}</td><td><strong>${esc(row.name)}</strong><div class="hint num">${esc(row.id)}</div></td><td>${esc(row.section) || "—"}</td><td><span style="display:inline-block;padding:3px 10px;border-radius:100px;font-size:12px;font-weight:700;${TONE_STYLE[tone]}">${esc(STUDENT_PHOTO_STATUS[row.status].label)}</span>${row.when ? `<div class="hint">${esc(fmtDate(row.when))}</div>` : ""}</td><td>${actions}</td></tr>`;
    }).join("")}</tbody></table></div>`;
    table.querySelectorAll("[data-photo]").forEach(async (node) => {
      const url = await thumbUrl(node.dataset.bucket, node.dataset.photo);
      if (node.isConnected) node.innerHTML = url ? `<img src="${url}" alt="${esc(node.title)}" style="width:100%;height:100%;object-fit:cover;display:block;">` : "تعذّر";
    });
    table.querySelectorAll("[data-approve]").forEach((btn) => btn.addEventListener("click", () => approve(btn.dataset.approve, btn)));
    table.querySelectorAll("[data-reject]").forEach((btn) => btn.addEventListener("click", () => reject(btn.dataset.reject, btn)));
  }

  async function refresh() {
    state.data = buildStudentPhotoRows(await listAll(RESPONSES));
    renderCards();
    renderTable();
    renderZipButton();
  }

  async function approve(id, btn) {
    const row = state.data.rows.find((r) => r.id === id);
    if (!row?.response?.pendingPath) return;
    btn.disabled = true;
    try {
      await uploadApproved(row.id, await fetchBlob(UPLOADS, row.response.pendingPath));
      const profile = getCurrentProfile();
      await save(RESPONSES, { ...row.response, id: row.id, status: "approved", approvedAt: new Date().toISOString(), approvedBy: profile?.full_name || profile?.name || "" });
      thumbCache.delete(`${PHOTOS}/${row.id}/avatar.webp`);
      resetCloudStudentPhotoCache();
      await logAuditEvent("approve_student_photo", { tableName: RESPONSES, recordId: row.id });
      notify(`تم اعتماد صورة ${row.name}`);
      await refresh();
    } catch (error) {
      btn.disabled = false;
      notify(error.message || "تعذّر اعتماد الصورة");
    }
  }

  async function reject(id, btn) {
    const row = state.data.rows.find((r) => r.id === id);
    if (!row?.response) return;
    if (!(await confirmDialog(`رفض صورة ${row.name}؟ يظهر له عند الدخول أن الصورة لم تُعتمد ليرفع غيرها.`))) return;
    btn.disabled = true;
    try {
      const profile = getCurrentProfile();
      await save(RESPONSES, { ...row.response, id: row.id, status: "rejected", rejectedAt: new Date().toISOString(), rejectedBy: profile?.full_name || profile?.name || "" });
      await logAuditEvent("reject_student_photo", { tableName: RESPONSES, recordId: row.id });
      notify(`تم رفض صورة ${row.name}`);
      await refresh();
    } catch (error) {
      btn.disabled = false;
      notify(error.message || "تعذّر رفض الصورة");
    }
  }

  const copy = async (text, done) => {
    try { await navigator.clipboard.writeText(text); notify(done); }
    catch { window.prompt("انسخ النص:", text); }
  };
  root.querySelector("#sp-back")?.addEventListener("click", () => onBack());
  root.querySelector("#sp-search").addEventListener("input", (e) => { state.query = e.target.value; renderTable(); });
  root.querySelector("#sp-open").addEventListener("click", () => window.open(pageUrl, "_blank", "noopener"));
  root.querySelector("#sp-copy").addEventListener("click", () => copy(pageUrl, "تم نسخ الرابط"));
  root.querySelector("#sp-copy-msg").addEventListener("click", () => copy(
    `عزيزي الطالب، لإصدار بطاقة الطالب يرجى رفع صورة شخصية حديثة بالزي المدرسي عبر الرابط التالي:\n${pageUrl}\nاسم المستخدم: رقمك الأكاديمي\nكلمة المرور: رقمك الشخصي (البطاقة الذكية)\nقسم الإرشاد الأكاديمي والتوجيه المهني`,
    "تم نسخ الرسالة",
  ));

  const zipBtn = root.querySelector("#sp-zip");
  const renderZipButton = () => {
    const n = state.data.counts.newApproved;
    zipBtn.textContent = `تنزيل المعتمدة الجديدة (${n})`;
    zipBtn.disabled = !n;
    zipBtn.title = "صور بأسماء الرقم الأكاديمي — انسخها لمجلد «صور الطلاب» داخل مجلد مسار";
  };
  zipBtn.addEventListener("click", async () => {
    const rows = state.data.rows.filter((r) => isNewApprovedStudent(r.response));
    if (!rows.length) return notify("لا توجد صور معتمدة جديدة");
    zipBtn.disabled = true;
    const files = [];
    const done = [];
    try {
      for (const r of rows) {
        zipBtn.textContent = `جارٍ التنزيل ${done.length + 1}/${rows.length}…`;
        try {
          files.push({ name: `${r.id}.jpg`, bytes: new Uint8Array(await (await fetchBlob(PHOTOS, `${r.id}/avatar.webp`)).arrayBuffer()) });
          done.push(r);
        } catch { /* تُتخطّى وتبقى «جديدة» للمرة القادمة */ }
      }
      if (!files.length) throw new Error("تعذّر تنزيل الصور");
      const link = document.createElement("a");
      link.href = URL.createObjectURL(buildStoredZip(files));
      link.download = `صور الطلبة المعتمدة ${new Date().toISOString().slice(0, 10)}.zip`;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 5000);
      const now = new Date().toISOString();
      for (const r of done) await save(RESPONSES, { ...r.response, id: r.id, downloadedAt: now });
      notify(`تم تنزيل ${files.length} صورة`);
      await refresh();
    } catch (error) {
      notify(error.message || "تعذّر تنزيل الصور");
      renderZipButton();
    }
  });

  renderCards();
  renderTable();
  renderZipButton();
}
