-- مسار — تقوية بوابتي صور الطلبة والمعلمين.
--
-- 1) عمود subject في جدولي المحاولات: الدالتان student-photo وteacher-photo
--    تسجلان فيه بصمة SHA-256 للرقم الأكاديمي أو الرقم الشخصي، وتوقفان الرقم
--    بعد 5 محاولات خاطئة خلال 15 دقيقة مهما تغيّر الـIP. الحد القديم لكل IP
--    باقي، لكنه يعتمد على أول قيمة في x-forwarded-for، وقد يتحكم فيها المرسل.
--
-- 2) جداول المعلمين وحاويتهم انعملت قبل من لوحة التحكم بدون migration، فما
--    كان معروفًا إن RLS مفعّل عليها. هنا تنعرّف بنفس قواعد جداول الطلبة:
--    - teacherPhotoResponses: القراءة لأي مستخدم نشط، والكتابة للإدمن والمرشد
--      (نفس canReview في src/modules/forms/teacher-photo-review.js).
--    - teacherPhotoAttempts: بدون أي سياسة، فما يوصله إلا مفتاح الخادم داخل
--      الدالة.
--    - حاوية teacher-photos: خاصة، القراءة لأي مستخدم نشط، والرفع والاستبدال
--      للإدمن والمرشد (الواجهة ترفع current/<الرقم الشخصي>.jpg بـ x-upsert).
--    لو الجداول موجودة، create table if not exists ما يغيّر أعمدتها.
--
-- الترتيب: شغّل هذا الملف أولًا، ثم انشر الدالتين student-photo وteacher-photo.
-- لو انتشرت الدالتان قبله، تشتغلان عادي بالحد القديم لكل IP فقط.
--
-- تشغيله يدويًا عبر SQL Editor بلوحة تحكم مشروع Supabase — رفعه لـ GitHub
-- وحده لا يطبّقه.

begin;

-- ── جداول المعلمين ──────────────────────────────────────────────
create table if not exists public."teacherPhotoResponses" (
  id text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public."teacherPhotoResponses" enable row level security;
drop policy if exists "teacherPhotoResponses_read" on public."teacherPhotoResponses";
drop policy if exists "teacherPhotoResponses_write" on public."teacherPhotoResponses";
create policy "teacherPhotoResponses_read" on public."teacherPhotoResponses" for select using (public.masar_is_active_user());
create policy "teacherPhotoResponses_write" on public."teacherPhotoResponses" for all
  using (public.masar_current_role() in ('admin','counselor'))
  with check (public.masar_current_role() in ('admin','counselor'));

create table if not exists public."teacherPhotoAttempts" (
  id bigserial primary key,
  ip text,
  ok boolean,
  created_at timestamptz not null default now()
);
alter table public."teacherPhotoAttempts" enable row level security;
create index if not exists "teacherPhotoAttempts_ip_time" on public."teacherPhotoAttempts" (ip, created_at);

-- ── حد لكل رقم ──────────────────────────────────────────────────
alter table public."studentPhotoAttempts" add column if not exists subject text;
alter table public."teacherPhotoAttempts" add column if not exists subject text;
create index if not exists "studentPhotoAttempts_subject_time" on public."studentPhotoAttempts" (subject, created_at);
create index if not exists "teacherPhotoAttempts_subject_time" on public."teacherPhotoAttempts" (subject, created_at);
revoke all on public."studentPhotoAttempts", public."teacherPhotoAttempts" from anon, authenticated;

-- ── حاوية صور المعلمين ──────────────────────────────────────────
insert into storage.buckets (id, name, public)
values ('teacher-photos', 'teacher-photos', false)
on conflict (id) do update set public = false;

drop policy if exists teacher_photos_read on storage.objects;
create policy teacher_photos_read on storage.objects
  for select to authenticated
  using (bucket_id = 'teacher-photos' and public.masar_is_active_user());
drop policy if exists teacher_photos_insert on storage.objects;
create policy teacher_photos_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'teacher-photos' and public.masar_current_role() in ('admin','counselor'));
drop policy if exists teacher_photos_update on storage.objects;
create policy teacher_photos_update on storage.objects
  for update to authenticated
  using (bucket_id = 'teacher-photos' and public.masar_current_role() in ('admin','counselor'))
  with check (bucket_id = 'teacher-photos' and public.masar_current_role() in ('admin','counselor'));

commit;

-- مراجعة (قراءة فقط) بعد التشغيل:
-- 1) لازم تطلع true للثلاثة:
-- select relname, relrowsecurity from pg_class
--  where relname in ('teacherPhotoResponses','teacherPhotoAttempts','studentPhotoAttempts');
-- 2) السياسات الموجودة على جداول المعلمين وحاويتهم. أي سياسة غير اللي في هذا
--    الملف انعملت من اللوحة قبل؛ لو فيها using (true) أو to anon فاحذفها:
-- select tablename, policyname, roles, cmd, qual from pg_policies
--  where tablename in ('teacherPhotoResponses','teacherPhotoAttempts')
--     or (schemaname = 'storage' and (qual like '%teacher-photos%' or with_check like '%teacher-photos%'));
