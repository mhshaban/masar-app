import test from "node:test";
import assert from "node:assert/strict";
import "./helpers/fake-cloud-backend.mjs";
import { buildStudentPhotoRows, filterStudentPhotoRows, isNewApprovedStudent, studentPhotoStatus } from "../src/modules/students/student-photo-review.js";

const responses = [
  { id: "20264001", studentName: "ب", section: "1/2", status: "requested" },
  { id: "20264002", studentName: "أ", section: "1/1", status: "pending", pendingPath: "pending/20264002-1.jpg" },
  { id: "20254003", studentName: "ج", section: "2/1", status: "approved", approvedAt: "2026-12-15T06:00:00Z" },
  { id: "20244004", studentName: "د", section: "3/1", status: "approved", approvedAt: "2026-12-15T06:00:00Z", downloadedAt: "2026-12-15T07:00:00Z" },
  { id: "20244005", studentName: "هـ", section: "3/1" },
];

test("missing status counts as requested", () => {
  assert.equal(studentPhotoStatus({}), "requested");
  assert.equal(studentPhotoStatus({ status: "weird" }), "requested");
});

test("rows are sorted by section and counted", () => {
  const { rows, counts } = buildStudentPhotoRows(responses);
  assert.deepEqual(rows.map((r) => r.id), ["20264002", "20264001", "20254003", "20244004", "20244005"]);
  assert.equal(counts.all, 5);
  assert.equal(counts.requested, 2);
  assert.equal(counts.pending, 1);
  assert.equal(counts.approved, 2);
  assert.equal(counts.newApproved, 1);
});

test("new approved = approved and not downloaded since approval", () => {
  assert.equal(isNewApprovedStudent(responses[2]), true);
  assert.equal(isNewApprovedStudent(responses[3]), false);
  assert.equal(isNewApprovedStudent({ status: "approved", approvedAt: "2026-12-16", downloadedAt: "2026-12-15" }), true);
  assert.equal(isNewApprovedStudent(responses[1]), false);
});

test("filters by status and search", () => {
  const { rows } = buildStudentPhotoRows(responses);
  assert.deepEqual(filterStudentPhotoRows(rows, "pending", "").map((r) => r.id), ["20264002"]);
  assert.deepEqual(filterStudentPhotoRows(rows, "all", "3/1").map((r) => r.id), ["20244004", "20244005"]);
  assert.deepEqual(filterStudentPhotoRows(rows, "all", "20264001").map((r) => r.id), ["20264001"]);
});

test("photos dir: uses the saved folder itself when it is «صور الطلاب», else its subfolder", async () => {
  const { photosDirFrom, LOCAL_PHOTOS_DIR } = await import("../src/modules/students/student-photo-review.js");
  const sub = { name: LOCAL_PHOTOS_DIR };
  const masar = { name: "masar", getDirectoryHandle: async (name, opts) => { assert.equal(name, LOCAL_PHOTOS_DIR); assert.equal(opts.create, true); return sub; } };
  assert.equal(await photosDirFrom(masar), sub);
  assert.equal(await photosDirFrom(sub), sub);
});
