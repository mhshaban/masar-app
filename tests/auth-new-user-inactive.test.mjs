// New Supabase Auth users must not get data access until an admin activates them.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const migrationsDir = path.join(root, "supabase", "migrations");

// The definition that wins is the last one in migration (file name) order.
function latestDefinition(name) {
  const files = fs.readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort();
  let found = null;
  for (const file of files) {
    const sql = fs.readFileSync(path.join(migrationsDir, file), "utf8");
    const re = new RegExp(`create\\s+or\\s+replace\\s+function\\s+public\\.${name}\\s*\\([\\s\\S]*?\\$\\$([\\s\\S]*?)\\$\\$`, "gi");
    for (const m of sql.matchAll(re)) found = { file, body: m[1] };
  }
  assert.ok(found, `no definition of ${name}`);
  return found;
}

test("the new-auth-user trigger creates an inactive read_only profile", () => {
  const { file, body } = latestDefinition("masar_handle_new_auth_user");
  const insert = body.match(/insert\s+into\s+public\.profiles\s*\(([^)]*)\)\s*values\s*\(([\s\S]*?)\)\s*on\s+conflict/i);
  assert.ok(insert, `unexpected trigger shape in ${file}`);
  const cols = insert[1].split(",").map((c) => c.trim());
  // Split values on top-level commas only (coalesce(...) has its own commas).
  const vals = []; let depth = 0, cur = "";
  for (const ch of insert[2]) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) { vals.push(cur.trim()); cur = ""; } else cur += ch;
  }
  vals.push(cur.trim());
  const row = Object.fromEntries(cols.map((c, i) => [c, vals[i]]));
  assert.equal(row.is_active, "false", "new accounts must start inactive");
  assert.equal(row.role, "'read_only'", "new accounts must not default to counselor");
  assert.equal(row.is_admin, "false");
  // A re-run must not re-activate or change the role of an existing profile.
  assert.match(body, /on\s+conflict\s*\(id\)\s*do\s+update\s+set\s+email\s*=\s*excluded\.email\s*;/i);
});

test("admin-users still activates the accounts it creates", () => {
  const fn = fs.readFileSync(path.join(root, "supabase", "functions", "admin-users", "index.ts"), "utf8");
  const create = fn.slice(fn.indexOf("action === 'create_user'"), fn.indexOf("action === 'set_active'"));
  assert.match(create, /from\('profiles'\)\.upsert\(/);
  assert.match(create, /is_active:\s*true/);
  assert.match(create, /\brole,/);
});

test("README bootstrap activates the first admin and tells to close public sign-up", () => {
  const readme = fs.readFileSync(path.join(root, "README.md"), "utf8");
  assert.match(readme, /update public\.profiles set role = 'admin', is_admin = true, is_active = true where email/);
  assert.match(readme, /Allow new users to sign up/);
});
