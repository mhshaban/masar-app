// Runs the real student-photo / teacher-photo Edge Function code against an
// in-memory fake of the Supabase client. Local only: no network, fake data.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createHash } from "node:crypto";
import { stripTypeScriptTypes } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const canStrip = typeof stripTypeScriptTypes === "function";
const sha = (s) => createHash("sha256").update(s).digest("hex");

function fakeSupabase(tables, { subjectColumn = true } = {}) {
  const get = (row, col) => (col.startsWith("data->>") ? row.data?.[col.slice(7)] : row[col]);
  const missing = (cols) => !subjectColumn && cols.includes("subject");
  const from = (table) => {
    const rows = (tables[table] ||= []);
    const q = { filters: [], head: false, count: false, n: Infinity };
    const builder = {
      select(_cols, opts = {}) { q.head = !!opts.head; q.count = !!opts.count; return builder; },
      eq(col, val) { q.filters.push((r) => String(get(r, col)) === String(val)); q.cols = [...(q.cols || []), col]; return builder; },
      gte(col, val) { q.filters.push((r) => String(get(r, col)) >= String(val)); return builder; },
      limit(n) { q.n = n; return builder; },
      then(resolve, reject) {
        if (table.endsWith("PhotoAttempts") && missing(q.cols || [])) return Promise.resolve({ data: null, count: null, error: { message: "column subject does not exist" } }).then(resolve, reject);
        const hit = rows.filter((r) => q.filters.every((f) => f(r))).slice(0, q.n);
        return Promise.resolve(q.head ? { count: hit.length, error: null } : { data: hit, count: q.count ? hit.length : null, error: null }).then(resolve, reject);
      },
      insert(row) {
        if (table.endsWith("PhotoAttempts") && missing(Object.keys(row))) return Promise.resolve({ error: { message: "column subject does not exist" } });
        rows.push({ created_at: new Date().toISOString(), ...row });
        return Promise.resolve({ error: null });
      },
      upsert(row) {
        const i = rows.findIndex((r) => r.id === row.id);
        if (i >= 0) rows[i] = { ...rows[i], ...row }; else rows.push(row);
        return Promise.resolve({ error: null });
      },
    };
    return builder;
  };
  const storage = { from: () => ({
    createSignedUrl: async (p) => ({ data: { signedUrl: `https://signed.example.test/${p}` } }),
    upload: async () => ({ error: null }),
    list: async () => ({ data: [] }),
  }) };
  return { from, storage };
}

function loadFunction(name, tables, opts) {
  let src = fs.readFileSync(path.join(root, "supabase", "functions", name, "index.ts"), "utf8");
  src = src.replace(/^import .*$/m, "");
  let handler;
  const context = {
    createClient: () => fakeSupabase(tables, opts),
    Deno: { env: { get: () => "fake" }, serve: (h) => { handler = h; } },
    crypto: globalThis.crypto, TextEncoder, Response, Request, Date, JSON, Array, Object, String, Number, Math, Set, Uint8Array, Promise, atob, console,
  };
  vm.runInNewContext(stripTypeScriptTypes(src, { mode: "strip" }), context, { filename: `${name}/index.ts` });
  return async (body, ip) => {
    const res = await handler(new Request("https://fn.example.test/", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip }, body: JSON.stringify(body) }));
    return { status: res.status, body: await res.json() };
  };
}

const studentTables = () => ({
  students: [
    { id: "20259901", data: { civilId: "990000101", name: "طالب تجريبي أول", section: "١تلم١" } },
    { id: "20259902", data: { civilId: "990000102", name: "طالب تجريبي ثان", section: "١تلم٢" } },
    { id: "20259903", data: { civilId: "990000103", name: "طالب تجريبي ثالث", section: "١تلم٣" } },
  ],
  studentPhotoAttempts: [],
  studentPhotoResponses: [],
});
const teacherTables = () => ({
  schoolTeachers: [
    { id: "teacher-990000201", data: { personalNo: "990000201", phone: "39990201", name: "معلم تجريبي أول" } },
    { id: "teacher-990000202", data: { personalNo: "990000202", phone: "39990202", name: "معلم تجريبي ثان" } },
  ],
  teacherPhotoAttempts: [],
  teacherPhotoResponses: [],
});
const ip = (n) => `198.51.100.${n}`;

test("student-photo: correct details still work and attempts store a hash, not the academic number", { skip: !canStrip && "needs node:module stripTypeScriptTypes" }, async () => {
  const tables = studentTables();
  const call = loadFunction("student-photo", tables);
  const ok = await call({ action: "lookup", academicId: "20259901", civilId: "990000101" }, ip(1));
  assert.equal(ok.status, 200);
  assert.equal(ok.body.name, "طالب تجريبي أول");
  const [attempt] = tables.studentPhotoAttempts;
  assert.equal(attempt.ok, true);
  assert.equal(attempt.subject, sha("student:20259901"));
  assert.ok(!JSON.stringify(tables.studentPhotoAttempts).includes("20259901"));
});

test("student-photo: 5 wrong tries on one academic number lock it even from new IPs; other students unaffected", { skip: !canStrip }, async () => {
  const call = loadFunction("student-photo", studentTables());
  for (let i = 0; i < 5; i++) {
    assert.equal((await call({ action: "lookup", academicId: "20259901", civilId: `99000090${i}` }, ip(10 + i))).status, 401);
  }
  const locked = await call({ action: "lookup", academicId: "20259901", civilId: "990000101" }, ip(99));
  assert.equal(locked.status, 429);
  assert.equal(locked.body.error, "too_many_attempts");
  assert.equal((await call({ action: "lookup", academicId: "20259902", civilId: "990000102" }, ip(99))).status, 200);
});

test("student-photo: the per-IP limit still applies and old failures expire", { skip: !canStrip }, async () => {
  const tables = studentTables();
  const call = loadFunction("student-photo", tables);
  for (let i = 0; i < 10; i++) await call({ action: "lookup", academicId: `2025980${i}`, civilId: "990000999" }, ip(7));
  assert.equal((await call({ action: "lookup", academicId: "20259903", civilId: "990000103" }, ip(7))).status, 429);
  // Failures older than 15 minutes no longer count, for the IP or the academic number.
  const old = new Date(Date.now() - 20 * 60 * 1000).toISOString();
  for (const a of tables.studentPhotoAttempts) a.created_at = old;
  for (let i = 0; i < 5; i++) tables.studentPhotoAttempts.push({ ip: ip(8), ok: false, subject: sha("student:20259903"), created_at: old });
  assert.equal((await call({ action: "lookup", academicId: "20259903", civilId: "990000103" }, ip(7))).status, 200);
});

test("student-photo: before the migration adds subject, attempts are still logged by IP", { skip: !canStrip }, async () => {
  const tables = studentTables();
  const call = loadFunction("student-photo", tables, { subjectColumn: false });
  assert.equal((await call({ action: "lookup", academicId: "20259901", civilId: "990000999" }, ip(3))).status, 401);
  assert.deepEqual(Object.keys(tables.studentPhotoAttempts[0]).sort(), ["created_at", "ip", "ok"]);
  assert.equal((await call({ action: "lookup", academicId: "20259901", civilId: "990000101" }, ip(3))).status, 200);
});

test("teacher-photo: 5 wrong phones on one personal number lock it from any IP; others and correct logins unaffected", { skip: !canStrip }, async () => {
  const tables = teacherTables();
  const call = loadFunction("teacher-photo", tables);
  const ok = await call({ action: "lookup", personalNo: "990000202", phone: "39990202" }, ip(1));
  assert.equal(ok.status, 200);
  assert.equal(ok.body.name, "معلم تجريبي ثان");
  for (let i = 0; i < 5; i++) {
    assert.equal((await call({ action: "lookup", personalNo: "990000201", phone: `3999090${i}` }, ip(20 + i))).status, 401);
  }
  assert.equal((await call({ action: "lookup", personalNo: "990000201", phone: "39990201" }, ip(98))).status, 429);
  assert.equal((await call({ action: "lookup", personalNo: "990000202", phone: "39990202" }, ip(98))).status, 200);
  assert.ok(tables.teacherPhotoAttempts.every((a) => a.subject === sha("teacher:990000201") || a.subject === sha("teacher:990000202")));
  assert.ok(!JSON.stringify(tables.teacherPhotoAttempts).includes("990000201"));
});

test("photo gateways migration enables RLS on the teacher tables and adds the subject column", () => {
  const sql = fs.readFileSync(path.join(root, "supabase", "migrations", "20270101_photo_gateways_hardening.sql"), "utf8");
  for (const t of ["teacherPhotoResponses", "teacherPhotoAttempts"]) {
    assert.match(sql, new RegExp(`alter table public\\."${t}" enable row level security;`));
  }
  assert.match(sql, /add column if not exists subject text;[\s\S]*add column if not exists subject text;/);
  assert.match(sql, /on conflict \(id\) do update set public = false;/);
  assert.doesNotMatch(sql.replace(/^--.*$/gm, ""), /using \(true\)|to anon\b/i);
});
