import { createClient } from "npm:@supabase/supabase-js@2.45.4";

// Public endpoint for teachers to confirm or replace their ID-card photo, and to
// request a correction of their job title / department (reviewed in Masar).
// Auth = personal number + full registered phone number (checked server-side).
const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const BUCKET = "teacher-photos";
const MAX_FAILS = 10; // per IP per 15 minutes (best effort: the first x-forwarded-for entry may come from the caller)
const MAX_SUBJECT_FAILS = 5; // per personal number per 15 minutes, whatever the IP

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const digits = (s: unknown) => String(s ?? "").replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/\D/g, "");
const normPn = (s: unknown) => digits(s).padStart(9, "0");
const normPhone = (s: unknown) => { let d = digits(s); if (d.startsWith("00973")) d = d.slice(5); else if (d.startsWith("973") && d.length > 8) d = d.slice(3); return d; };
const cleanText = (s: unknown) => String(s ?? "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 80);

// Attempts are keyed by a hash of the personal number, so guessing one teacher's
// phone is capped even when every try comes from a different IP.
async function subjectKey(kind: string, id: string) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${kind}:${id}`)));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

// Until the subject column exists (migration 20270101_photo_gateways_hardening.sql),
// keep logging by IP instead of losing the attempt.
async function logAttempt(table: string, row: Record<string, unknown>) {
  const { error } = await sb.from(table).insert(row);
  if (error && "subject" in row) { const { subject: _s, ...rest } = row; await sb.from(table).insert(rest); }
}

async function verify(req: Request, body: any) {
  const ip = (req.headers.get("x-forwarded-for") ?? "unknown").split(",")[0].trim();
  const since = new Date(Date.now() - 15 * 60 * 1000).toISOString();
  const { count } = await sb.from("teacherPhotoAttempts").select("id", { count: "exact", head: true }).eq("ip", ip).eq("ok", false).gte("created_at", since);
  if ((count ?? 0) >= MAX_FAILS) return { error: json({ error: "too_many_attempts" }, 429) };
  const pn = normPn(body.personalNo);
  const phone = normPhone(body.phone);
  const subject = pn !== "000000000" ? await subjectKey("teacher", pn) : null;
  if (subject) {
    const { count: subjectFails } = await sb.from("teacherPhotoAttempts").select("id", { count: "exact", head: true }).eq("subject", subject).eq("ok", false).gte("created_at", since);
    if ((subjectFails ?? 0) >= MAX_SUBJECT_FAILS) return { error: json({ error: "too_many_attempts" }, 429) };
  }
  let teacher: any = null;
  if (pn !== "000000000" && phone.length >= 7) {
    const { data } = await sb.from("schoolTeachers").select("id,data").eq("data->>personalNo", pn).limit(1);
    let row = data?.[0];
    if (!row) {
      const { data: d2 } = await sb.from("schoolTeachers").select("id,data").eq("id", `teacher-${pn}`).limit(1);
      row = d2?.[0];
    }
    if (row && normPn(row.data?.personalNo) === pn && normPhone(row.data?.phone) === phone && phone) teacher = { ...row, pn };
  }
  await logAttempt("teacherPhotoAttempts", subject ? { ip, ok: !!teacher, subject } : { ip, ok: !!teacher });
  if (!teacher) return { error: json({ error: "not_found" }, 401) };
  return { teacher };
}

async function signed(path: string) {
  const { data } = await sb.storage.from(BUCKET).createSignedUrl(path, 600);
  return data?.signedUrl ?? null;
}

// Distinct department / job-title values already used in the school list, so
// a teacher picks the official wording instead of typing a new variant.
async function options() {
  const { data } = await sb.from("schoolTeachers").select("data->>department, data->>jobTitle");
  const dep = new Set<string>(), job = new Set<string>();
  for (const r of (data ?? []) as any[]) {
    const d = cleanText(r.department), j = cleanText(r.jobTitle);
    if (d) dep.add(d);
    if (j) job.add(j);
  }
  const sort = (s: Set<string>) => [...s].sort((a, b) => a.localeCompare(b, "ar"));
  return { departments: sort(dep), jobTitles: sort(job) };
}

const base = (t: any, prev: any) => ({ ...prev, id: t.id, teacherId: t.id, teacherName: t.data?.name ?? "", department: t.data?.department ?? "" });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  let body: any;
  try { body = await req.json(); } catch { return json({ error: "bad_json" }, 400); }
  const v = await verify(req, body);
  if (v.error) return v.error;
  const t = v.teacher;
  const now = new Date().toISOString();
  const { data: respRows } = await sb.from("teacherPhotoResponses").select("data").eq("id", t.id).limit(1);
  const prev = respRows?.[0]?.data ?? {};
  const info = prev.infoRequest ?? null;

  if (body.action === "lookup") {
    const currentPath = `current/${t.pn}.jpg`;
    const { data: list } = await sb.storage.from(BUCKET).list("current", { search: `${t.pn}.jpg` });
    const hasPhoto = !!list?.some((f) => f.name === `${t.pn}.jpg`);
    return json({
      name: t.data?.name ?? "", department: t.data?.department ?? "", jobTitle: t.data?.jobTitle ?? "",
      photoUrl: hasPhoto ? await signed(currentPath) : null,
      pendingUrl: prev.status === "pending" && prev.pendingPath ? await signed(prev.pendingPath) : null,
      status: prev.status ?? null,
      infoRequest: info ? { jobTitle: info.jobTitle ?? "", department: info.department ?? "", status: info.status ?? "pending" } : null,
      options: await options(),
    });
  }

  if (body.action === "confirm") {
    const data = { ...base(t, prev), status: prev.status === "approved" ? "approved" : "confirmed", confirmedAt: now, source: "teacher" };
    await sb.from("teacherPhotoResponses").upsert({ id: t.id, data, updated_at: now });
    return json({ ok: true, status: data.status });
  }

  if (body.action === "info") {
    const jobTitle = cleanText(body.jobTitle);
    const department = cleanText(body.department);
    if (!jobTitle || !department) return json({ error: "bad_info" }, 400);
    const oldJob = cleanText(t.data?.jobTitle), oldDep = cleanText(t.data?.department);
    if (jobTitle === oldJob && department === oldDep) return json({ error: "no_change" }, 400);
    const data = { ...base(t, prev), infoRequest: { jobTitle, department, oldJobTitle: oldJob, oldDepartment: oldDep, status: "pending", submittedAt: now } };
    await sb.from("teacherPhotoResponses").upsert({ id: t.id, data, updated_at: now });
    return json({ ok: true, status: "pending" });
  }

  if (body.action === "upload") {
    const b64 = String(body.image ?? "").replace(/^data:image\/\w+;base64,/, "");
    let bytes: Uint8Array;
    try { bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); } catch { return json({ error: "bad_image" }, 400); }
    if (bytes.length < 5000 || bytes.length > 5 * 1024 * 1024) return json({ error: "bad_size" }, 400);
    if (!(bytes[0] === 0xff && bytes[1] === 0xd8)) return json({ error: "not_jpeg" }, 400);
    const path = `pending/${t.pn}-${Date.now()}.jpg`;
    const { error } = await sb.storage.from(BUCKET).upload(path, bytes, { contentType: "image/jpeg", upsert: false });
    if (error) return json({ error: "upload_failed" }, 500);
    const data = { ...base(t, prev), status: "pending", pendingPath: path, submittedAt: now, source: "teacher" };
    await sb.from("teacherPhotoResponses").upsert({ id: t.id, data, updated_at: now });
    return json({ ok: true, status: "pending" });
  }

  return json({ error: "bad_action" }, 400);
});
