import './helpers/fake-cloud-backend.mjs';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { clear, list } from '../src/services/cloud-runtime.js';
import { parseCheckpointRows, buildCheckpointRecords, commitCheckpointRecords, compareCheckpoints, COLLECTION } from '../src/modules/grades/checkpoint-service.js';
import { buildAchievementReportHtml, adviceLines, parentMessage } from '../src/modules/grades/checkpoint-report.js';

beforeEach(async () => { await clear(COLLECTION); });

const students = [
  { id: 's1', academicId: '2025001', name: 'أحمد علي', level: 'الأول', section: '١صناعي١', email: 'a@x' },
  { id: 's2', academicId: '2025002', name: 'سالم حسن', level: 'الأول', section: '١صناعي١', email: 'b@x' },
];

test('long format: one row per student × subject; 0.5 is a real half mark, غ is absent', () => {
  const rows = [
    ['كشف درجات الوقفة التقويمية الأولى'],
    ['رقم الطالب', 'اسم الطالب', 'رمز المقرر', 'اسم المقرر', 'الدرجة', 'الدرجة النهائية'],
    ['2025001', 'أحمد علي', 'عرب101', 'اللغة العربية', 15, 20],
    ['2025001', 'أحمد علي', 'ريض101', 'الرياضيات', 'غ', 20],
    ['2025002', 'سالم حسن', 'ريض101', 'الرياضيات', 0.5, 20],
    ['2025002', 'سالم حسن', 'عرب101', 'اللغة العربية', 8, 20],
    ['9999999', 'غير مسجل', 'عرب101', 'اللغة العربية', 10, 20],
  ];
  const parsed = parseCheckpointRows(rows);
  assert.equal(parsed.size, 3);
  const ahmed = parsed.get('2025001');
  assert.equal(ahmed.subjects[0].pct, 75);
  assert.equal(ahmed.subjects[1].status, 'absent');
  assert.equal(parsed.get('2025002').subjects.find((s) => s.code === 'ريض101').pct, 2.5);
  const { records, unmatched } = buildCheckpointRecords(parsed, students, { checkpoint: 1, term: 'ف1' });
  assert.equal(records.length, 2);
  assert.equal(unmatched.length, 1);
  assert.equal(records.find((r) => r.studentId === '2025001').averagePct, 75);
});

test('wide format: one row per student with subject columns', () => {
  const rows = [
    ['م', 'الرقم الأكاديمي', 'اسم الطالب', 'الشعبة', 'اللغة العربية', 'الرياضيات'],
    [1, '2025001', 'أحمد علي', '١صناعي١', 80, 'غائب'],
  ];
  const parsed = parseCheckpointRows(rows);
  const subjects = parsed.get('2025001').subjects;
  assert.deepEqual(subjects.map((s) => s.name), ['اللغة العربية', 'الرياضيات']);
  assert.equal(subjects[0].pct, 80);
  assert.equal(subjects[1].status, 'absent');
});

test('compare two checkpoints per subject and overall', () => {
  const first = { id: 'a', checkpoint: 1, term: 'ف1', averagePct: 60, subjects: [{ code: 'A', name: 'عربي', pct: 70 }, { code: 'B', name: 'رياضيات', pct: 40 }] };
  const second = { id: 'b', checkpoint: 2, term: 'ف1', averagePct: 70, subjects: [{ code: 'A', name: 'عربي', pct: 69 }, { code: 'B', name: 'رياضيات', pct: 55 }] };
  const c = compareCheckpoints([second, first], 'ف1');
  assert.equal(c.delta, 10);
  assert.equal(c.trend, 'up');
  assert.equal(c.subjects.find((s) => s.code === 'A').trend, 'steady');
  assert.equal(c.subjects.find((s) => s.code === 'B').delta, 15);
  assert.equal(c.weakFirst, 1);
  assert.equal(c.weakSecond, 0);
  const html = buildAchievementReportHtml(students[0], c, { cumulative: 81.2, issuedAt: new Date('2026-11-18') });
  assert.match(html, /تقرير التحصيل الأكاديمي/);
  assert.match(html, /أحمد علي/);
  assert.doesNotMatch(html, /a@x/);
});

test('advice flags weak subjects in the latest checkpoint only', () => {
  const first = { id: 'a', checkpoint: 1, term: 'ف1', averagePct: 45, subjects: [{ code: 'B', name: 'رياضيات', pct: 40 }] };
  assert.match(adviceLines(compareCheckpoints([first], 'ف1'))[0], /رياضيات/);
});

test('re-importing a checkpoint replaces it and drops students no longer in the file', async () => {
  const mk = (ids) => ids.map((id) => ({ id: `cp-ف1-1-${id}`, studentId: id, checkpoint: 1, term: 'ف1', subjects: [] }));
  await commitCheckpointRecords(mk(['2025001', '2025002']), { checkpoint: 1, term: 'ف1' });
  const result = await commitCheckpointRecords(mk(['2025001']), { checkpoint: 1, term: 'ف1' });
  assert.equal(result.removed, 1);
  assert.equal((await list(COLLECTION)).length, 1);
});

test('parentMessage picks the tier from the latest checkpoint', () => {
  const mk = (pcts, avg) => ({ firstAvg: avg, subjects: pcts.map((p, i) => ({ name: `م${i}`, first: { pct: p } })) });
  assert.equal(parentMessage(mk([0, 0, 0], 0)).level, 'absentAll');
  assert.equal(parentMessage(mk([40, 45, 80], 55)).level, 'low');
  assert.equal(parentMessage(mk([40, 80, 90], 70)).level, 'oneWeak');
  assert.equal(parentMessage(mk([70, 80, 75], 75)).level, 'good');
  assert.equal(parentMessage(mk([95, 92, 98], 95)).level, 'top');
  assert.match(parentMessage(mk([40, 45, 80], 55)).lines.join(' '), /م0، م1/);
});

test('missingSectionCourses lists section courses the student has no grade in', async () => {
  const { missingSectionCourses } = await import('../src/modules/grades/checkpoint-service.js');
  const rec = (id, names) => ({ id, section: 'س1', term: 'ت', checkpoint: 1, subjects: names.map((name) => ({ name, code: '', pct: 50 })) });
  const me = rec('me', ['الرسم التقني', 'اللغة العربية']);
  const all = [me, rec('a', ['الرسم التقني', 'اللغة العربية', 'العلوم', 'الرياضيات']), rec('b', ['الرسم التقني', 'اللغة العربية', 'العلوم', 'الرياضيات']), rec('c', ['الرسم التقني', 'العلوم', 'نادر'])];
  assert.deepEqual(missingSectionCourses(all, me).map((m) => m.name).sort(), ['الرياضيات', 'العلوم']);
});

test('parentMessage mentions courses the student was absent from', () => {
  const c = { firstAvg: 18, subjects: [{ name: 'الرسم التقني', first: { pct: 0 } }, { name: 'اللغة العربية', first: { pct: 36 } }, { name: 'العلوم', first: { status: 'absent', missing: true, pct: null } }] };
  const m = parentMessage(c);
  assert.equal(m.level, 'low');
  assert.match(m.lines[0], /تغيّب عن الوقفة التقويمية في: العلوم/);
});

test('missingSectionCourses ignores the same course under another code', async () => {
  const { missingSectionCourses } = await import('../src/modules/grades/checkpoint-service.js');
  const rec = (id, subs) => ({ id, section: 'س1', term: 'ت', checkpoint: 1, subjects: subs.map(([name, code]) => ({ name, code, pct: 50 })) });
  const me = rec('me', [['اللغة الإنجليزية', 'انج 811'], ['المواد التجارية (محا 803)', '']]);
  const all = [me, rec('a', [['اللغة الإنجليزية', 'انج 801'], ['المواد التجارية (قصد 805)', '']]), rec('b', [['اللغة الإنجليزية', 'انج 801'], ['المواد التجارية (قصد 805)', '']])];
  assert.deepEqual(missingSectionCourses(all, me), []);
});

test('old course name «الرسم الفني» is imported as «الرسم التقني»', () => {
  const rows = [
    ['م', 'الرقم الأكاديمي', 'اسم الطالب', 'الرسم الفني'],
    [1, '2025001', 'أحمد علي', 8],
  ];
  const parsed = parseCheckpointRows(rows);
  assert.equal(parsed.get('2025001').subjects[0].name, 'الرسم التقني');
});

// ── كشوف المعلمين + الرفع المتعدد + الدمج (2026-12-02) ─────────────────────
import { parseGradebookRows, isGradebookSheet, combineParsed, mergeCheckpointRecords, mergeAndCommitCheckpointRecords } from '../src/modules/grades/checkpoint-service.js';

const gradebook = (rows) => [
  ['م', 'الرقم الأكاديمي', 'اسم الطالب', 'الملاحظة المنظمة', null, 'الاختبارات', null, null],
  [null, null, null, 'وقفة 1', 'وقفة 2', 'اختبار\n 1', 'اختبار\n 2', 'المجموع'],
  [null, null, null, 'سلوك', 'أداء', null, null, null],
  [null, null, null, 4, 4, 25, 25, 50],
  ...rows,
];

test('teacher gradebook: picks «اختبار N» for the checkpoint; blank = not entered, 0 = absent', () => {
  const rows = gradebook([
    [1, 2025001, 'أحمد علي', 4, 4, 15, 20, 35],
    [2, 2025002, 'سالم حسن', 4, 4, 10, 0, 10],
    [3, 2025003, 'فارغ', 4, 4, 12, null, 12],
  ]);
  assert.ok(isGradebookSheet(rows));
  const p2 = parseGradebookRows(rows, { checkpoint: 2, subjectName: 'التربية الإسلامية' });
  assert.equal(p2.size, 2);
  assert.deepEqual(p2.get('2025001').subjects[0], { code: '', name: 'التربية الإسلامية', score: 20, maxScore: 25, pct: 80, status: null });
  assert.equal(p2.get('2025002').subjects[0].status, 'absent');
  const p1 = parseGradebookRows(rows, { checkpoint: 1, subjectName: 'التربية الإسلامية' });
  assert.equal(p1.get('2025003').subjects[0].pct, 48);
  assert.throws(() => parseGradebookRows(rows, { checkpoint: 2 }), /المقرر/);
});

test('combineParsed joins many files; merge keeps other subjects + send fields and fills code', () => {
  const a = parseGradebookRows(gradebook([[1, 2025001, 'أحمد علي', 4, 4, 15, 20, 35]]), { checkpoint: 2, subjectName: 'التربية الإسلامية' });
  const b = parseGradebookRows(gradebook([[1, 2025001, 'أحمد علي', 4, 4, 15, 15, 30], [2, 2025002, 'سالم حسن', 4, 4, 1, 25, 26]]), { checkpoint: 2, subjectName: 'اللغة العربية' });
  const parsed = combineParsed([a, b]);
  assert.equal(parsed.get('2025001').subjects.length, 2);
  const { records } = buildCheckpointRecords(parsed, students, { checkpoint: 2, term: 'ف1' });
  const existing = [
    { id: records[0].id.replace('-2-', '-1-'), studentId: '2025001', checkpoint: 1, term: 'ف1', subjects: [{ code: 'دين 801', name: 'التربية الإسلامية', score: 10, maxScore: 25, pct: 40 }] },
    { id: records.find((r) => r.studentId === '2025002').id, studentId: '2025002', checkpoint: 2, term: 'ف1', reportSentAt: 'x', subjects: [{ code: 'ريض 801', name: 'الرياضيات', score: 20, maxScore: 25, pct: 80 }] },
  ];
  const { records: merged, added } = mergeCheckpointRecords(records, existing);
  const ahmed = merged.find((r) => r.studentId === '2025001');
  assert.equal(ahmed.subjects.find((s) => s.name === 'التربية الإسلامية').code, 'دين 801');
  const salem = merged.find((r) => r.studentId === '2025002');
  assert.equal(salem.subjects.length, 2);
  assert.equal(salem.reportSentAt, 'x');
  assert.equal(salem.averagePct, 90);
  assert.equal(added, 3);
});

test('mergeAndCommit never deletes records and updates an existing subject in place', async () => {
  const first = parseGradebookRows(gradebook([[1, 2025001, 'أحمد علي', 4, 4, 15, 20, 35], [2, 2025002, 'سالم حسن', 4, 4, 1, 25, 26]]), { checkpoint: 2, subjectName: 'التربية الإسلامية' });
  await mergeAndCommitCheckpointRecords(buildCheckpointRecords(first, students, { checkpoint: 2, term: 'ف1' }).records, { checkpoint: 2, term: 'ف1' });
  const second = parseGradebookRows(gradebook([[1, 2025001, 'أحمد علي', 4, 4, 15, 22, 37]]), { checkpoint: 2, subjectName: 'التربية الإسلامية' });
  const res = await mergeAndCommitCheckpointRecords(buildCheckpointRecords(second, students, { checkpoint: 2, term: 'ف1' }).records, { checkpoint: 2, term: 'ف1' });
  assert.equal(res.updated, 1);
  const all = await list(COLLECTION);
  assert.equal(all.length, 2);
  const ahmed = all.find((r) => r.studentId === '2025001');
  assert.equal(ahmed.subjects.length, 1);
  assert.equal(ahmed.subjects[0].score, 22);
  assert.equal(ahmed.subjects[0].prev.score, 20);
});

// ── المهمة: 1 بكل المجالات = لم يُنجز المهمة (2026-12-03) ─────────────────
import { buildAchievementReportHtml as reportHtml2, parentMessage as parentMsg2, adviceLines as advice2 } from '../src/modules/grades/checkpoint-report.js';
test('gradebook task columns: all 1 = missing task, shown in report, advice and parent letter', () => {
  const rows = [
    ['م', 'الرقم الأكاديمي', 'اسم الطالب', 'المهمة', null, null, null, null, 'الاختبارات', null, null],
    [null, null, null, 'مجال 1', 'مجال 2', 'مجال 3', 'المجموع', 'الدرجة المستحقة', 'اختبار\n 1', 'اختبار\n 2', 'المجموع'],
    [null, null, null, null, null, null, null, null, null, null, null],
    [null, null, null, 4, 4, 4, 12, 15, 25, 25, 50],
    [1, 2025001, 'أحمد علي', 1, 1, 1, 3, 3.75, 15, 20, 35],
    [2, 2025002, 'سالم حسن', 4, 3, 3, 10, 12.5, 15, 22, 37],
    [3, 2025003, 'بدون', null, null, null, null, null, 15, 22, 37],
    [4, '2025 /004', 'تجاري', 4, 4, 4, 12, 15, 18, 19, 37],
  ];
  const p = parseGradebookRows(rows, { checkpoint: 2, subjectName: 'التربية الإسلامية' });
  assert.equal(p.get('2025001').subjects[0].task, 'missing');
  assert.equal(p.get('2025002').subjects[0].task, 'done');
  assert.equal(p.get('2025003').subjects[0].task, undefined);
  assert.equal(p.get('2025004').subjects[0].score, 19); // رقم تجاري بمسافة وشرطة
  const { records } = buildCheckpointRecords(p, students, { checkpoint: 2, term: 'ف1' });
  const first = { checkpoint: 1, term: 'ف1', subjects: [{ name: 'التربية الإسلامية', score: 15, maxScore: 25, pct: 60 }], averagePct: 60 };
  const c = compareCheckpoints([first, records.find((r) => r.studentId === '2025001')], 'ف1');
  const html = reportHtml2(students[0], c);
  assert.match(html, />المهمة</);
  assert.match(html, /لم يُنجزها/);
  assert.ok(advice2(c).some((l) => l.includes('لم تُنجز المهمة')));
  assert.ok(parentMsg2(c).lines.some((l) => l.includes('لم يُنجز المهمة')));
  const c2 = compareCheckpoints([first], 'ف1');
  assert.doesNotMatch(reportHtml2(students[0], c2), />المهمة</);
});
