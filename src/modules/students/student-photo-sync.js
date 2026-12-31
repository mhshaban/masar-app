// رفع الصور الناقصة للسحابة: صور الطلبة الموجودة في مجلد «صور الطلاب» على
// الجهاز وليس لها نسخة في حاوية student-photos (المسار <id>/avatar.webp)
// تُرفع مرة واحدة، فتظهر بعدها من أي جهاز أو متصفح بدون ربط المجلد.
// لا يستبدل صورة سحابية موجودة. الكتابة مسموحة للمدير والمرشدين فقط
// (سياستا student_photos_insert/update).
import { SB_URL, SB_KEY, getAccessToken } from "../../services/supabase-config.js";
import { findStudentPhotoFiles } from "./student-photo-local.js?v=2026-12-31-photo-folder-2";
import { getMasarFolderHandle, forgetMasarFolder } from "../dashboard/dashboard-local-folder.js?v=2026-11-16-photo-permission-1";
import { resetCloudStudentPhotoCache } from "./student-photo-cloud.js?v=2026-11-16-cloud-photos-1";

const BUCKET = "student-photos";
const LIST_PAGE = 1000;
const PHOTO_WIDTH = 600;

function authHeaders(extra = {}) {
  const token = getAccessToken();
  if (!token) throw new Error("الجلسة منتهية — سجّل الدخول من جديد.");
  return { apikey: SB_KEY, Authorization: `Bearer ${token}`, ...extra };
}

// مجلدات الطلبة الموجودة في الحاوية (اسم المجلد = id الطالب).
export async function listCloudPhotoIds(fetchImpl = fetch) {
  const ids = new Set();
  for (let offset = 0; ; offset += LIST_PAGE) {
    const res = await fetchImpl(`${SB_URL}/storage/v1/object/list/${BUCKET}`, {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ prefix: "", limit: LIST_PAGE, offset, sortBy: { column: "name", order: "asc" } }),
    });
    if (!res.ok) throw new Error("تعذّرت قراءة الصور المحفوظة في السحابة.");
    const page = await res.json();
    for (const entry of page || []) if (entry?.name) ids.add(String(entry.name));
    if (!page || page.length < LIST_PAGE) break;
  }
  return ids;
}

// من يُرفع: طالب بلا صورة سحابية وله صورة في المجلد.
export function planPhotoSync(students, cloudIds, localMatches) {
  const plan = { upload: [], alreadyCloud: 0, noLocal: [] };
  for (const student of students) {
    const id = String(student.id || "").trim();
    if (!id) continue;
    if (cloudIds.has(id)) { plan.alreadyCloud++; continue; }
    const match = localMatches.get(id);
    if (match) plan.upload.push({ student, match });
    else plan.noLocal.push(student);
  }
  return plan;
}

async function toJpeg(file) {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, PHOTO_WIDTH / bitmap.width);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
    if (blob) return blob;
  } catch { /* نرفع الملف كما هو */ }
  return file;
}

async function uploadPhoto(studentId, blob) {
  const path = `${encodeURIComponent(studentId)}/avatar.webp`;
  const res = await fetch(`${SB_URL}/storage/v1/object/${BUCKET}/${path}`, {
    method: "POST",
    // بدون x-upsert: لو وُجدت صورة سحابية في الأثناء لا تُستبدل.
    headers: authHeaders({ "Content-Type": blob.type || "image/jpeg", "cache-control": "60" }),
    body: blob,
  });
  if (res.ok || res.status === 409) return;
  const body = await res.text().catch(() => "");
  if (/already exists|Duplicate/i.test(body)) return;
  throw new Error(res.status === 403 ? "لا تملك صلاحية رفع صور الطلبة." : "تعذّر رفع الصورة.");
}

// يُستدعى أول شيء داخل النقرة: طلب صلاحية المجلد يحتاج نقرة حديثة، لذلك
// يسبق تحميل الطلبة. loadStudents() تُرجع كل الطلبة.
// onProgress({ phase, done, total }).
// pickFolder=true ينسى المجلد المحفوظ ويفتح نافذة اختيار مجلد جديد.
export async function syncMissingStudentPhotos(loadStudents, { onProgress = () => {}, concurrency = 4, pickFolder = false } = {}) {
  if (pickFolder) await forgetMasarFolder().catch(() => {});
  const folder = await getMasarFolderHandle({ prompt: true }).catch(() => null);
  if (!folder) return { connected: false };
  onProgress({ phase: "scan" });
  const students = await loadStudents();
  const local = await findStudentPhotoFiles(students, { prompt: false, refresh: true });
  if (!local.connected) return { connected: false };
  const cloudIds = await listCloudPhotoIds();
  const plan = planPhotoSync(students, cloudIds, local.matches);
  const failed = [];
  let done = 0;
  const queue = plan.upload.slice();
  onProgress({ phase: "upload", done, total: plan.upload.length });
  const worker = async () => {
    while (queue.length) {
      const { student, match } = queue.shift();
      try {
        await uploadPhoto(String(student.id), await toJpeg(await match.handle.getFile()));
      } catch (error) {
        failed.push({ student, error: error.message });
        if (/صلاحية|الجلسة/.test(error.message)) queue.length = 0;
      }
      done++;
      onProgress({ phase: "upload", done, total: plan.upload.length });
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker));
  resetCloudStudentPhotoCache();
  return {
    connected: true,
    folderName: folder.name,
    imageCount: local.imageCount ?? null,
    matched: local.matches.size,
    uploaded: plan.upload.length - failed.length,
    failed,
    alreadyCloud: plan.alreadyCloud,
    noLocal: plan.noLocal,
  };
}
