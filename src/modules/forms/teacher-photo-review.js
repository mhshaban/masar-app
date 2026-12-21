// متابعة صور البطاقات التعريفية للمعلمين: المعلم يؤكد صورته أو يرفع صورة
// جديدة من الصفحة العامة teacher-photo.html (عبر دالة teacher-photo)، وهنا
// يراجع القسم الردود ويعتمد الصور الجديدة أو يرفضها.
//
// التخزين: حاوية teacher-photos الخاصة — current/<الرقم الشخصي>.jpg هي
// الصورة المعتمدة، وpending/<الرقم الشخصي>-<وقت>.jpg الصور المرسلة. الردود
// بجدول teacherPhotoResponses (id = id المعلم بجدول schoolTeachers).
import { SB_URL, SB_KEY, getAccessToken } from "../../services/supabase-config.js";
import { list as listAll, get as getRecord, save } from "../../services/cloud-runtime.js?v=2026-08-31-egress-1";
import { getCurrentProfile } from "../../services/auth-service.js?v=2026-09-04-form-actor-1";
import { listTeachers } from "./forms-service.js?v=2026-09-08-form-fields-1";
import { notify, confirmDialog } from "../shared/ui-states.js?v=2026-09-06-polish-1";
import { logAuditEvent } from "../audit/audit-service.js?v=2026-09-04-audit-1";

const BUCKET = "teacher-photos";
const RESPONSES = "teacherPhotoResponses";
export const TEACHER_PHOTO_PAGE = "teacher-photo.html";

export const PHOTO_STATUS = {
  none: { label: "لم يرد", tone: "muted" },
  confirmed: { label: "أكّد صورته", tone: "ok" },
  pending: { label: "بانتظار الاعتماد", tone: "warn" },
  approved: { label: "صورة جديدة معتمدة", tone: "ok" },
  rejected: { label: "مرفوضة", tone: "bad" },
};

const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const toLatin = (s) => String(s ?? "").replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660));

// نفس تطبيع دالة teacher-photo: أرقام فقط، مكمّلة إلى ٩ خانات.
export function normalizePersonalNo(value) {
  const d = toLatin(value).replace(/\D/g, "");
  return d ? d.padStart(9, "0") : "";
}

export function teacherPhotoStatus(response) {
  const status = response?.status;
  return PHOTO_STATUS[status] ? status : "none";
}

// يجمع المعلمين مع ردودهم ووجود صورة معتمدة، ويعدّ كل حالة.
// صورة «معتمدة جديدة» = اعتُمدت ولم تُنزَّل بعد اعتمادها (downloadedAt أقدم
// من approvedAt أو غير موجود)، فيُنزِّل القسم كل صورة مرة واحدة فقط.
export function isNewApproved(response) {
  if (response?.status !== "approved" || !response.approvedAt) return false;
  return !response.downloadedAt || response.downloadedAt < response.approvedAt;
}

export const hasPendingInfo = (response) => response?.infoRequest?.status === "pending";

// البطاقة تحتاج إعادة إصدار إذا تغيّرت صورتها أو بياناتها بعد آخر إصدار من
// هذه الشاشة. الصور المعتمدة قبل وجود cardChangedAt: تُحسب إن لم تُنزَّل بعد.
export function cardChangedAt(response) {
  return response?.cardChangedAt || (isNewApproved(response) ? response.approvedAt : "") || "";
}
export function needsCardReissue(response) {
  const changed = cardChangedAt(response);
  return !!changed && (!response.cardPrintedAt || response.cardPrintedAt < changed);
}

// المسمى/القسم الإنجليزي للبطاقة: نفس ما يستخدمه بقية المعلمين بالقيمة العربية نفسها.
export function englishFor(teachers, field, value) {
  const enField = field === "department" ? "departmentEn" : "jobTitleEn";
  const counts = new Map();
  for (const t of teachers) {
    if (String(t[field] || "").trim() !== value || !t[enField]) continue;
    counts.set(t[enField], (counts.get(t[enField]) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || "";
}

export function buildPhotoRows(teachers, responses, currentNames) {
  const byId = new Map(responses.map((r) => [String(r.id), r]));
  const rows = teachers.map((teacher) => {
    const pn = normalizePersonalNo(teacher.personalNo);
    const response = byId.get(String(teacher.id)) || null;
    const status = teacherPhotoStatus(response);
    return {
      id: String(teacher.id), pn, name: teacher.name || "", department: teacher.department || "", jobTitle: teacher.jobTitle || "",
      response, status, hasPhoto: !!pn && currentNames.has(`${pn}.jpg`),
      when: response?.approvedAt || response?.rejectedAt || response?.submittedAt || response?.confirmedAt || "",
    };
  });
  const counts = { all: rows.length, none: 0, confirmed: 0, pending: 0, approved: 0, rejected: 0, nophoto: 0, newApproved: 0, info: 0, reissue: 0 };
  for (const row of rows) {
    counts[row.status]++;
    if (row.hasPhoto && isNewApproved(row.response)) counts.newApproved++;
    if (hasPendingInfo(row.response)) counts.info++;
    if (needsCardReissue(row.response)) counts.reissue++;
    if (!row.hasPhoto && row.status !== "pending") counts.nophoto++;
  }
  return { rows, counts };
}

export function filterPhotoRows(rows, filter, query) {
  const q = String(query || "").trim().toLowerCase();
  return rows.filter((row) => {
    if (filter === "nophoto") { if (row.hasPhoto || row.status === "pending") return false; }
    else if (filter === "info") { if (!hasPendingInfo(row.response)) return false; }
    else if (filter === "reissue") { if (!needsCardReissue(row.response)) return false; }
    else if (filter && filter !== "all" && row.status !== filter) return false;
    return !q || `${row.name} ${row.department} ${row.jobTitle} ${row.pn}`.toLowerCase().includes(q);
  });
}

// ---------------- التخزين ----------------
function authHeaders(extra = {}) {
  const token = getAccessToken();
  if (!token) throw new Error("الجلسة منتهية — سجّل الدخول من جديد.");
  return { apikey: SB_KEY, Authorization: `Bearer ${token}`, ...extra };
}

async function listCurrentPhotoNames() {
  const names = new Set();
  for (let offset = 0; ; offset += 1000) {
    const res = await fetch(`${SB_URL}/storage/v1/object/list/${BUCKET}`, {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ prefix: "current", limit: 1000, offset, sortBy: { column: "name", order: "asc" } }),
    });
    if (!res.ok) throw new Error("تعذّر قراءة صور المعلمين من التخزين.");
    const page = await res.json();
    page.forEach((item) => item?.name && names.add(item.name));
    if (page.length < 1000) return names;
  }
}

// cache: "no-store": الصورة المعتمدة تُستبدل بنفس الاسم، فبدونه يعرض
// المتصفح النسخة القديمة المخزّنة عنده (max-age ساعة) بعد الاعتماد.
export async function fetchPhotoBlob(path) {
  const res = await fetch(`${SB_URL}/storage/v1/object/authenticated/${BUCKET}/${path.split("/").map(encodeURIComponent).join("/")}`, { headers: authHeaders(), cache: "no-store" });
  if (!res.ok) throw new Error("تعذّر تنزيل الصورة.");
  return res.blob();
}

async function uploadCurrentPhoto(pn, blob) {
  const res = await fetch(`${SB_URL}/storage/v1/object/${BUCKET}/current/${encodeURIComponent(pn)}.jpg`, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "image/jpeg", "x-upsert": "true", "cache-control": "60" }),
    body: blob,
  });
  if (!res.ok) throw new Error("تعذّر حفظ الصورة المعتمدة.");
}

const thumbCache = new Map();
function photoUrl(path) {
  if (!thumbCache.has(path)) {
    thumbCache.set(path, fetchPhotoBlob(path).then((blob) => URL.createObjectURL(blob)).catch(() => { thumbCache.delete(path); return null; }));
  }
  return thumbCache.get(path);
}
function forgetPhoto(path) {
  const pending = thumbCache.get(path);
  thumbCache.delete(path);
  void pending?.then((url) => url && URL.revokeObjectURL(url));
}

// ---------------- ZIP (تخزين بلا ضغط — صور JPEG مضغوطة أصلًا) ----------------
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();
function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
export function buildStoredZip(files) {
  const enc = new TextEncoder();
  const parts = [];
  const central = [];
  let offset = 0;
  for (const file of files) {
    const name = enc.encode(file.name);
    const data = file.bytes;
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true);
    local.setUint32(14, crc, true); local.setUint32(18, data.length, true); local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true);
    parts.push(new Uint8Array(local.buffer), name, data);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true); cen.setUint16(8, 0x0800, true);
    cen.setUint32(16, crc, true); cen.setUint32(20, data.length, true); cen.setUint32(24, data.length, true);
    cen.setUint16(28, name.length, true); cen.setUint32(42, offset, true);
    central.push(new Uint8Array(cen.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const centralSize = central.reduce((sum, part) => sum + part.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: "application/zip" });
}

// ---------------- الواجهة ----------------
const FILTERS = [
  ["all", "الكل"], ["none", "لم يرد"], ["confirmed", "أكّد صورته"], ["pending", "بانتظار الاعتماد"],
  ["approved", "معتمدة جديدة"], ["rejected", "مرفوضة"], ["nophoto", "بلا صورة"],
  ["info", "تصحيح بيانات"], ["reissue", "بطاقات تحتاج إصدار"],
];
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
  const role = getCurrentProfile()?.role;
  return role === "admin" || role === "counselor" || getCurrentProfile()?.is_admin === true;
}

export async function renderTeacherPhotoReview(root) {
  root.innerHTML = '<div class="empty" role="status">جارٍ تحميل صور المعلمين…</div>';
  const [teachers, responses, currentNames] = await Promise.all([listTeachers(), listAll(RESPONSES), listCurrentPhotoNames()]);
  const state = { filter: "all", query: "", data: buildPhotoRows(teachers, responses, currentNames), currentNames };
  const reviewer = canReview();
  const pageUrl = new URL(TEACHER_PHOTO_PAGE, document.baseURI).href;

  root.innerHTML = `
    <div class="card" style="margin-bottom:16px;">
      <div class="forms-toolbar"><div><h2>صور البطاقات التعريفية</h2><div class="hint">يدخل المعلم برقمه الشخصي ورقم هاتفه المسجّل، فيؤكد صورته وبياناته، أو يرفع صورة جديدة أو يصحّح المسمى والقسم، وتظهر هنا للاعتماد.</div></div>
      <div class="forms-actions"><button class="btn btn-primary" id="tp-reissue" type="button"></button><button class="btn btn-ghost" id="tp-copy" type="button">نسخ رابط المعلمين</button><button class="btn btn-ghost" id="tp-open" type="button">فتح الصفحة</button><button class="btn btn-ghost" id="tp-zip" type="button"></button><button class="link-btn" id="tp-zip-all" type="button" title="كل الصور الحالية لكل المعلمين">تنزيل كل الصور</button></div></div>
    </div>
    <div class="grid g4" style="margin-bottom:16px;" id="tp-cards"></div>
    <div class="card"><div class="forms-toolbar"><div class="search"><input id="tp-search" type="search" placeholder="بحث بالاسم أو القسم..."></div><div class="hint" id="tp-count"></div></div><div id="tp-table"></div></div>`;

  const cards = root.querySelector("#tp-cards");
  const table = root.querySelector("#tp-table");

  function renderCards() {
    const c = state.data.counts;
    const replied = c.confirmed + c.pending + c.approved + c.rejected;
    cards.innerHTML = FILTERS.map(([key, label]) => `<div class="card stat selectable${state.filter === key ? " on" : ""}" data-filter="${key}" role="button" tabindex="0"><div class="label">${esc(label)}</div><div class="value"${(key === "pending" || key === "info" || key === "reissue") && c[key] ? ' style="color:#b07a00;"' : ""}>${key === "all" ? c.all : c[key]}</div>${key === "all" ? `<div class="delta">ردّ ${replied} من ${c.all}</div>` : ""}</div>`).join("");
    cards.querySelectorAll("[data-filter]").forEach((card) => {
      const pick = () => { state.filter = card.dataset.filter; renderCards(); renderTable(); };
      card.addEventListener("click", pick);
      card.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); } });
    });
  }

  const thumb = (path, label) => `<div class="tp-thumb" data-photo="${esc(path)}" title="${esc(label)}" style="width:60px;height:90px;border-radius:8px;overflow:hidden;background:var(--surface-2);display:grid;place-items:center;font-size:11px;color:var(--ink-2);flex:0 0 auto;">…</div>`;
  const noPhoto = '<div style="width:60px;height:90px;border-radius:8px;border:1.5px dashed var(--line);display:grid;place-items:center;font-size:11px;color:var(--ink-2);text-align:center;">بلا صورة</div>';

  function renderTable() {
    const rows = filterPhotoRows(state.data.rows, state.filter, state.query);
    root.querySelector("#tp-count").textContent = `${rows.length} معلم`;
    if (!rows.length) { table.innerHTML = '<div class="empty">لا توجد بيانات مطابقة</div>'; return; }
    table.innerHTML = `<div class="tablewrap"><table><thead><tr><th>الصورة</th><th>المعلم</th><th>الحالة</th><th></th></tr></thead><tbody>${rows.map((row) => {
      const tone = PHOTO_STATUS[row.status].tone;
      const pendingPath = row.status === "pending" ? row.response?.pendingPath : "";
      const photos = `<div style="display:flex;gap:8px;align-items:flex-start;">${row.hasPhoto ? thumb(`current/${row.pn}.jpg`, "الصورة الحالية") : noPhoto}${pendingPath ? `<span style="align-self:center;color:var(--ink-2);">←</span>${thumb(pendingPath, "الصورة الجديدة")}` : ""}</div>`;
      const actions = pendingPath && reviewer
        ? `<div class="forms-actions"><button class="btn btn-primary" data-approve="${esc(row.id)}" type="button">اعتماد الجديدة</button><button class="link-btn forms-danger" data-reject="${esc(row.id)}" type="button">رفض</button></div>`
        : "";
      const req = row.response?.infoRequest;
      const infoBlock = hasPendingInfo(row.response)
        ? `<div style="margin-top:8px;padding:8px 10px;border-radius:8px;background:#fff4dc;font-size:12.5px;line-height:1.8;"><strong>طلب تصحيح البيانات</strong>${req.jobTitle !== (row.jobTitle || "") ? `<div>المسمى: ${esc(row.jobTitle || "—")} ← <strong>${esc(req.jobTitle)}</strong></div>` : ""}${req.department !== (row.department || "") ? `<div>القسم: ${esc(row.department || "—")} ← <strong>${esc(req.department)}</strong></div>` : ""}${reviewer ? `<div class="forms-actions" style="margin-top:6px;"><button class="btn btn-primary" data-approve-info="${esc(row.id)}" type="button">اعتماد التصحيح</button><button class="link-btn forms-danger" data-reject-info="${esc(row.id)}" type="button">رفض</button></div>` : ""}</div>`
        : "";
      const reissueTag = needsCardReissue(row.response) ? '<div><span style="display:inline-block;margin-top:4px;padding:2px 8px;border-radius:100px;font-size:11.5px;font-weight:700;background:#e8edf6;color:var(--brand);">تحتاج إعادة إصدار</span></div>' : "";
      return `<tr><td>${photos}</td><td><strong>${esc(row.name)}</strong><div class="hint">${esc([row.jobTitle, row.department].filter(Boolean).join(" · ")) || "—"}</div>${infoBlock}</td><td><span style="display:inline-block;padding:3px 10px;border-radius:100px;font-size:12px;font-weight:700;${TONE_STYLE[tone]}">${esc(PHOTO_STATUS[row.status].label)}</span>${row.when ? `<div class="hint">${esc(fmtDate(row.when))}</div>` : ""}${reissueTag}</td><td>${actions}</td></tr>`;
    }).join("")}</tbody></table></div>`;
    loadThumbs();
    table.querySelectorAll("[data-approve]").forEach((btn) => btn.addEventListener("click", () => approve(btn.dataset.approve, btn)));
    table.querySelectorAll("[data-reject]").forEach((btn) => btn.addEventListener("click", () => reject(btn.dataset.reject, btn)));
    table.querySelectorAll("[data-approve-info]").forEach((btn) => btn.addEventListener("click", () => approveInfo(btn.dataset.approveInfo, btn)));
    table.querySelectorAll("[data-reject-info]").forEach((btn) => btn.addEventListener("click", () => rejectInfo(btn.dataset.rejectInfo, btn)));
  }

  // الصور تُنزَّل عند ظهور صفها فقط (٢٠٠+ صورة دفعة وحدة ثقيلة على الجوال).
  const observer = "IntersectionObserver" in window ? new IntersectionObserver((entries) => {
    entries.forEach((entry) => { if (entry.isIntersecting) { observer.unobserve(entry.target); fillThumb(entry.target); } });
  }, { rootMargin: "200px" }) : null;
  async function fillThumb(node) {
    const url = await photoUrl(node.dataset.photo);
    if (!node.isConnected) return;
    node.innerHTML = url ? `<img src="${url}" alt="${esc(node.title)}" style="width:100%;height:100%;object-fit:cover;display:block;">` : "تعذّر";
  }
  function loadThumbs() {
    table.querySelectorAll("[data-photo]").forEach((node) => (observer ? observer.observe(node) : fillThumb(node)));
  }

  async function refresh() {
    const [fresh, names] = await Promise.all([listAll(RESPONSES), listCurrentPhotoNames()]);
    state.currentNames = names;
    state.data = buildPhotoRows(teachers, fresh, names);
    renderCards();
    renderTable();
    renderZipButton();
    renderReissueButton();
  }

  async function approve(id, btn) {
    const row = state.data.rows.find((r) => r.id === id);
    if (!row?.response?.pendingPath || !row.pn) return;
    btn.disabled = true;
    try {
      const blob = await fetchPhotoBlob(row.response.pendingPath);
      await uploadCurrentPhoto(row.pn, blob);
      const profile = getCurrentProfile();
      await save(RESPONSES, { ...row.response, id: row.id, status: "approved", approvedAt: new Date().toISOString(), cardChangedAt: new Date().toISOString(), approvedBy: profile?.full_name || profile?.name || "", previousHadPhoto: row.hasPhoto });
      forgetPhoto(`current/${row.pn}.jpg`);
      await logAuditEvent("approve_teacher_photo", { tableName: RESPONSES, recordId: row.id });
      notify(`تم اعتماد صورة ${row.name}`);
      await refresh();
    } catch (error) {
      btn.disabled = false;
      notify(error.message || "تعذّر اعتماد الصورة");
    }
  }

  async function approveInfo(id, btn) {
    const row = state.data.rows.find((r) => r.id === id);
    const req = row?.response?.infoRequest;
    if (!req) return;
    btn.disabled = true;
    try {
      const teacher = await getRecord("schoolTeachers", row.id);
      if (!teacher) throw new Error("المعلم غير موجود في السجل");
      const next = { ...teacher, jobTitle: req.jobTitle, department: req.department };
      if (req.department !== teacher.department) next.departmentEn = englishFor(teachers, "department", req.department) || teacher.departmentEn || "";
      if (req.jobTitle !== teacher.jobTitle) next.jobTitleEn = englishFor(teachers, "jobTitle", req.jobTitle) || "";
      delete next.hasPhoto;
      await save("schoolTeachers", next);
      const local = teachers.find((t) => String(t.id) === row.id);
      if (local) Object.assign(local, { jobTitle: next.jobTitle, department: next.department, departmentEn: next.departmentEn, jobTitleEn: next.jobTitleEn });
      const profile = getCurrentProfile();
      const now = new Date().toISOString();
      await save(RESPONSES, { ...row.response, id: row.id, department: next.department, cardChangedAt: now, infoRequest: { ...req, status: "approved", approvedAt: now, approvedBy: profile?.full_name || profile?.name || "" } });
      await logAuditEvent("approve_teacher_info", { tableName: "schoolTeachers", recordId: row.id });
      notify(`تم اعتماد تصحيح بيانات ${row.name}`);
      await refresh();
    } catch (error) {
      btn.disabled = false;
      notify(error.message || "تعذّر اعتماد التصحيح");
    }
  }

  async function rejectInfo(id, btn) {
    const row = state.data.rows.find((r) => r.id === id);
    const req = row?.response?.infoRequest;
    if (!req) return;
    if (!(await confirmDialog(`رفض تصحيح بيانات ${row.name}؟ يبقى المسمى والقسم كما هما في السجل.`))) return;
    btn.disabled = true;
    try {
      const profile = getCurrentProfile();
      await save(RESPONSES, { ...row.response, id: row.id, infoRequest: { ...req, status: "rejected", rejectedAt: new Date().toISOString(), rejectedBy: profile?.full_name || profile?.name || "" } });
      await logAuditEvent("reject_teacher_info", { tableName: RESPONSES, recordId: row.id });
      notify(`تم رفض تصحيح بيانات ${row.name}`);
      await refresh();
    } catch (error) {
      btn.disabled = false;
      notify(error.message || "تعذّر رفض التصحيح");
    }
  }

  async function reject(id, btn) {
    const row = state.data.rows.find((r) => r.id === id);
    if (!row?.response) return;
    if (!(await confirmDialog(`رفض الصورة الجديدة لـ${row.name}؟ تبقى صورته الحالية كما هي، ويظهر له عند الدخول أن الصورة لم تُعتمد ليرفع غيرها.`))) return;
    btn.disabled = true;
    try {
      const profile = getCurrentProfile();
      await save(RESPONSES, { ...row.response, id: row.id, status: "rejected", rejectedAt: new Date().toISOString(), rejectedBy: profile?.full_name || profile?.name || "" });
      await logAuditEvent("reject_teacher_photo", { tableName: RESPONSES, recordId: row.id });
      notify(`تم رفض صورة ${row.name}`);
      await refresh();
    } catch (error) {
      btn.disabled = false;
      notify(error.message || "تعذّر رفض الصورة");
    }
  }

  root.querySelector("#tp-search").addEventListener("input", (e) => { state.query = e.target.value; renderTable(); });
  root.querySelector("#tp-open").addEventListener("click", () => window.open(pageUrl, "_blank", "noopener"));
  root.querySelector("#tp-copy").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(pageUrl); notify("تم نسخ الرابط"); }
    catch { window.prompt("انسخ الرابط:", pageUrl); }
  });
  const zipBtn = root.querySelector("#tp-zip");
  const renderZipButton = () => {
    const n = state.data.counts.newApproved;
    zipBtn.textContent = `تنزيل المعتمدة الجديدة (${n})`;
    zipBtn.disabled = !n;
    zipBtn.title = n ? "الصور التي اعتُمدت ولم تُنزَّل بعد — كل صورة تُنزَّل مرة واحدة" : "لا توجد صور معتمدة جديدة منذ آخر تنزيل";
  };

  const reissueBtn = root.querySelector("#tp-reissue");
  const renderReissueButton = () => {
    const n = state.data.counts.reissue;
    reissueBtn.textContent = `إصدار البطاقات المعدّلة (${n})`;
    reissueBtn.disabled = !n;
    reissueBtn.title = n ? "بطاقات المعلمين الذين اعتُمدت لهم صورة أو بيانات جديدة بعد آخر إصدار" : "لا توجد بطاقات معدّلة منذ آخر إصدار";
  };
  reissueBtn.addEventListener("click", async () => {
    const rows = state.data.rows.filter((r) => needsCardReissue(r.response));
    if (!rows.length) return;
    const popup = window.open("", "_blank");
    if (!popup) return notify("اسمح بفتح نافذة الطباعة في المتصفح.");
    popup.document.body.textContent = "جارٍ تجهيز البطاقات المعدّلة…";
    reissueBtn.disabled = true;
    try {
      const ids = new Set(rows.map((r) => r.id));
      const fresh = (await listTeachers()).filter((t) => ids.has(String(t.id)));
      const { issueTeacherCards } = await import("./forms-ui.js?v=2026-12-21-skip-no-photo-1");
      await issueTeacherCards(fresh, popup);
      const now = new Date().toISOString();
      for (const r of rows) await save(RESPONSES, { ...r.response, id: r.id, cardPrintedAt: now });
      await refresh();
    } catch (error) {
      if (!popup.closed) popup.close();
      notify(error.message || "تعذّر إصدار البطاقات");
      renderReissueButton();
    }
  });

  async function downloadZip(rows, btn, fileLabel) {
    btn.disabled = true;
    const label = btn.textContent;
    const done = [];
    try {
      const files = [];
      for (let i = 0; i < rows.length; i += 6) {
        btn.textContent = `جارٍ التنزيل ${Math.min(i + 6, rows.length)}/${rows.length}…`;
        const batch = await Promise.all(rows.slice(i, i + 6).map(async (r) => {
          try { const file = { name: `${r.pn}.jpg`, bytes: new Uint8Array(await (await fetchPhotoBlob(`current/${r.pn}.jpg`)).arrayBuffer()) }; done.push(r); return file; }
          catch { return null; }
        }));
        files.push(...batch.filter(Boolean));
      }
      if (!files.length) throw new Error("تعذّر تنزيل الصور");
      const link = document.createElement("a");
      link.href = URL.createObjectURL(buildStoredZip(files));
      link.download = `${fileLabel} ${new Date().toISOString().slice(0, 10)}.zip`;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 5000);
      notify(`تم تنزيل ${files.length} صورة`);
      return done;
    } catch (error) {
      notify(error.message || "تعذّر تنزيل الصور");
      return [];
    } finally {
      btn.textContent = label;
      btn.disabled = false;
    }
  }

  zipBtn.addEventListener("click", async () => {
    const rows = state.data.rows.filter((r) => r.hasPhoto && r.pn && isNewApproved(r.response));
    if (!rows.length) return notify("لا توجد صور معتمدة جديدة");
    const done = await downloadZip(rows, zipBtn, "صور المعلمين المعتمدة الجديدة");
    if (!done.length) return renderZipButton();
    const now = new Date().toISOString();
    try {
      for (const r of done) await save(RESPONSES, { ...r.response, id: r.id, downloadedAt: now });
      await refresh();
    } catch (error) {
      notify(error.message || "نُزّلت الصور لكن تعذّر تعليمها كمنزّلة");
    }
  });

  root.querySelector("#tp-zip-all").addEventListener("click", async (event) => {
    const rows = state.data.rows.filter((r) => r.hasPhoto && r.pn);
    if (!rows.length) return notify("لا توجد صور");
    await downloadZip(rows, event.currentTarget, "صور المعلمين - الكل");
  });

  renderCards();
  renderTable();
  renderZipButton();
  renderReissueButton();
}
