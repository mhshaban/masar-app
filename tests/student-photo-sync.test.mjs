import { test } from "node:test";
import assert from "node:assert/strict";

const store = new Map();
globalThis.sessionStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};

const { setAccessToken } = await import("../src/services/supabase-config.js");
const { planPhotoSync, listCloudPhotoIds } = await import("../src/modules/students/student-photo-sync.js");

test("uploads only students with a local photo and no cloud photo", () => {
  const students = [{ id: "20264134" }, { id: "20264022" }, { id: "20254617" }, { id: "20269999" }];
  const cloud = new Set(["20254617"]);
  const local = new Map([["20264134", { name: "20264134.jpg" }], ["20254617", { name: "20254617.jpg" }]]);
  const plan = planPhotoSync(students, cloud, local);
  assert.deepEqual(plan.upload.map((u) => u.student.id), ["20264134"]);
  assert.equal(plan.alreadyCloud, 1);
  assert.deepEqual(plan.noLocal.map((s) => s.id), ["20264022", "20269999"]);
});

test("lists cloud folders across pages", async () => {
  setAccessToken("t");
  const calls = [];
  const fake = async (url, init) => {
    const { offset } = JSON.parse(init.body);
    calls.push(offset);
    const names = offset === 0 ? Array.from({ length: 1000 }, (_, i) => `s${i}`) : ["last"];
    return { ok: true, json: async () => names.map((name) => ({ name, id: null })) };
  };
  const ids = await listCloudPhotoIds(fake);
  assert.deepEqual(calls, [0, 1000]);
  assert.equal(ids.size, 1001);
  assert.ok(ids.has("last"));
});
