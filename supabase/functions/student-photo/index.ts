import { createClient } from "npm:@supabase/supabase-js@2.45.4";

// Public endpoint for students to upload a missing ID-card photo.
// Auth = academic number + personal (civil) number, checked server-side.
// Only students with a row in studentPhotoResponses (the "requested" list)
// may upload; everyone else is told their photo is already on file.
const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const UPLOADS = "student-photo-uploads";
const PHOTOS = "student-photos";
const RESPONSES = "studentPhotoResponses";
const MAX_FAILS = 10; // per IP per 15 minutes

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const digits = (s: unknown) => String(s ?? "").replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0)).replace(/\D/g, "");
const normCivil = (s: unknown) => { const d = digits(s); return d ? d.padStart(9, "0") : ""; };

async function verify(req: Request, body: any) {
  const ip = (req.headers.get("x-forwarded-for") ?? "unknown").split(",")[0].trim();
  const since = new Date(Date.now() - 15 * 60 * 1000).toISOString();
  const { count } = await sb.from("studentPhotoAttempts").select("id", { count: "exact", head: true }).eq("ip", ip).eq("ok", false).gte("created_at", since);
  if ((count ?? 0) >= MAX_FAILS) return { error: json({ error: "too_many_attempts" }, 429) };
  const academicId = digits(body.academicId);
  const civil = normCivil(body.civilId);
  let student: any = null;
  if (academicId.length >= 6 && civil.length === 9) {
    const { data } = await sb.from("students").select("id,data").eq("id", academicId).limit(1);
    const row = data?.[0];
    if (row && normCivil(row.data?.civilId) === civil) student = row;
  }
  await sb.from("studentPhotoAttempts").insert({ ip, ok: !!student });
  if (!student) return { error: json({ error: "not_found" }, 401) };
  return { student };
}

async function signed(bucket: string, path: string) {
  const { data } = await sb.storage.from(bucket).createSignedUrl(path, 600);
  return data?.signedUrl ?? null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  let body: any;
  try { body = await req.json(); } catch { return json({ error: "bad_json" }, 400); }
  const v = await verify(req, body);
  if (v.error) return v.error;
  const s = v.student;
  const d = s.data ?? {};
  const now = new Date().toISOString();
  const { data: respRows } = await sb.from(RESPONSES).select("data").eq("id", s.id).limit(1);
  const prev = respRows?.[0]?.data ?? null;
  const requested = !!prev;
  const status = prev?.status ?? null;

  if (body.action === "lookup") {
    return json({
      name: d.name ?? "", section: d.section ?? "", department: d.department ?? "", level: d.level ?? "",
      requested, status,
      pendingUrl: status === "pending" && prev?.pendingPath ? await signed(UPLOADS, prev.pendingPath) : null,
      approvedUrl: status === "approved" ? await signed(PHOTOS, `${s.id}/avatar.webp`) : null,
    });
  }

  if (body.action === "upload") {
    if (!requested) return json({ error: "not_requested" }, 403);
    if (status === "approved") return json({ error: "already_approved" }, 409);
    const b64 = String(body.image ?? "").replace(/^data:image\/\w+;base64,/, "");
    let bytes: Uint8Array;
    try { bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); } catch { return json({ error: "bad_image" }, 400); }
    if (bytes.length < 5000 || bytes.length > 5 * 1024 * 1024) return json({ error: "bad_size" }, 400);
    if (!(bytes[0] === 0xff && bytes[1] === 0xd8)) return json({ error: "not_jpeg" }, 400);
    const path = `pending/${s.id}-${Date.now()}.jpg`;
    const { error } = await sb.storage.from(UPLOADS).upload(path, bytes, { contentType: "image/jpeg", upsert: false });
    if (error) return json({ error: "upload_failed" }, 500);
    const data = { ...prev, id: s.id, studentId: s.id, studentName: d.name ?? "", section: d.section ?? "", status: "pending", pendingPath: path, submittedAt: now, source: "student" };
    await sb.from(RESPONSES).upsert({ id: s.id, data, updated_at: now });
    return json({ ok: true, status: "pending" });
  }

  return json({ error: "bad_action" }, 400);
});
