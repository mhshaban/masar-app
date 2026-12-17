import test from "node:test";
import assert from "node:assert/strict";
import "./helpers/fake-cloud-backend.mjs";
import { normalizePersonalNo, buildPhotoRows, filterPhotoRows, buildStoredZip, isNewApproved, needsCardReissue, englishFor, hasPendingInfo } from "../src/modules/forms/teacher-photo-review.js";

const teachers = [
  { id: "teacher-1", name: "أ", personalNo: "٨٥٠١٠١٢٣٤", department: "الرياضيات" },
  { id: "teacher-2", name: "ب", personalNo: "12345678", department: "العلوم" },
  { id: "teacher-3", name: "ج", personalNo: "900000001", department: "العلوم" },
  { id: "teacher-4", name: "د", personalNo: "900000002", department: "اللغة العربية" },
];
const responses = [
  { id: "teacher-1", status: "confirmed", confirmedAt: "2026-12-09T06:00:00Z" },
  { id: "teacher-2", status: "pending", pendingPath: "pending/012345678-1.jpg" },
  { id: "teacher-3", status: "rejected" },
];
const current = new Set(["850101234.jpg", "012345678.jpg"]);

test("personal numbers normalise like the edge function (Arabic digits, 9 digits)", () => {
  assert.equal(normalizePersonalNo("٨٥٠١٠١٢٣٤"), "850101234");
  assert.equal(normalizePersonalNo("12345678"), "012345678");
  assert.equal(normalizePersonalNo(""), "");
});

test("rows carry status, photo presence and counts", () => {
  const { rows, counts } = buildPhotoRows(teachers, responses, current);
  assert.deepEqual(rows.map((r) => r.status), ["confirmed", "pending", "rejected", "none"]);
  assert.deepEqual(rows.map((r) => r.hasPhoto), [true, true, false, false]);
  assert.equal(counts.all, 4);
  assert.equal(counts.none, 1);
  assert.equal(counts.pending, 1);
  assert.equal(counts.nophoto, 2);
});

test("filters by status, missing photo and search text", () => {
  const { rows } = buildPhotoRows(teachers, responses, current);
  assert.deepEqual(filterPhotoRows(rows, "pending", "").map((r) => r.id), ["teacher-2"]);
  assert.deepEqual(filterPhotoRows(rows, "nophoto", "").map((r) => r.id), ["teacher-3", "teacher-4"]);
  assert.deepEqual(filterPhotoRows(rows, "all", "العلوم").map((r) => r.id), ["teacher-2", "teacher-3"]);
});

test("stored zip has valid signatures and entry count", async () => {
  const zip = buildStoredZip([{ name: "1.jpg", bytes: new Uint8Array([1, 2, 3]) }, { name: "2.jpg", bytes: new Uint8Array([4]) }]);
  const bytes = new Uint8Array(await zip.arrayBuffer());
  const view = new DataView(bytes.buffer);
  assert.equal(view.getUint32(0, true), 0x04034b50);
  const end = bytes.length - 22;
  assert.equal(view.getUint32(end, true), 0x06054b50);
  assert.equal(view.getUint16(end + 10, true), 2);
});

test("new approved = approved and not downloaded since approval", () => {
  assert.equal(isNewApproved({ status: "approved", approvedAt: "2026-12-09T10:00:00Z" }), true);
  assert.equal(isNewApproved({ status: "approved", approvedAt: "2026-12-09T10:00:00Z", downloadedAt: "2026-12-09T11:00:00Z" }), false);
  assert.equal(isNewApproved({ status: "approved", approvedAt: "2026-12-10T10:00:00Z", downloadedAt: "2026-12-09T11:00:00Z" }), true);
  assert.equal(isNewApproved({ status: "pending" }), false);
  const { counts } = buildPhotoRows(teachers, [{ id: "teacher-1", status: "approved", approvedAt: "2026-12-09T10:00:00Z" }], current);
  assert.equal(counts.newApproved, 1);
});

test("card reissue: after a photo or info change, until printed", () => {
  assert.equal(needsCardReissue({ status: "confirmed" }), false);
  assert.equal(needsCardReissue({ cardChangedAt: "2026-12-17T08:00:00Z" }), true);
  assert.equal(needsCardReissue({ cardChangedAt: "2026-12-17T08:00:00Z", cardPrintedAt: "2026-12-17T09:00:00Z" }), false);
  assert.equal(needsCardReissue({ status: "approved", approvedAt: "2026-12-10T10:00:00Z" }), true);
  assert.equal(needsCardReissue({ status: "approved", approvedAt: "2026-12-09T09:00:00Z", downloadedAt: "2026-12-09T09:31:18Z" }), false);
});

test("pending info requests are counted and filtered", () => {
  const { rows, counts } = buildPhotoRows(teachers, [{ id: "teacher-4", infoRequest: { status: "pending", jobTitle: "معلم أول", department: "العلوم" } }], current);
  assert.equal(counts.info, 1);
  assert.equal(hasPendingInfo(rows[3].response), true);
  assert.deepEqual(filterPhotoRows(rows, "info", "").map((r) => r.id), ["teacher-4"]);
});

test("english department/job comes from other teachers with the same arabic value", () => {
  const list = [{ department: "العلوم", departmentEn: "SCIENCES" }, { department: "العلوم", departmentEn: "SCIENCES" }, { department: "العلوم", departmentEn: "SCIENCE" }, { jobTitle: "معلم", jobTitleEn: "TEACHER" }];
  assert.equal(englishFor(list, "department", "العلوم"), "SCIENCES");
  assert.equal(englishFor(list, "jobTitle", "معلم"), "TEACHER");
  assert.equal(englishFor(list, "jobTitle", "جديد"), "");
});
