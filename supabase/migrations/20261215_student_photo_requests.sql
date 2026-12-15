-- جمع صور الطلبة الناقصة عبر الصفحة العامة student-photo.html (دالة
-- student-photo). الطالب يدخل برقمه الأكاديمي ورقمه الشخصي ويرفع صورة 2:3،
-- والقسم يعتمدها من «سجل الطلبة ← جمع صور الطلبة».
--
-- studentPhotoResponses: صف لكل طالب مطلوب منه صورة (id = id الطالب =
--   الرقم الأكاديمي). status: requested | pending | approved | rejected.
--   الطالب الذي ليس له صف هنا لا يستطيع الرفع (صورته موجودة لدى المدرسة).
-- studentPhotoAttempts: محاولات الدخول (للحد من التخمين: ١٠ فاشلة/IP/ربع ساعة).
-- حاوية student-photo-uploads الخاصة: pending/<الرقم الأكاديمي>-<وقت>.jpg.
-- عند الاعتماد تُنسخ الصورة إلى student-photos/<الرقم الأكاديمي>/avatar.webp
-- (المسار الذي يقرأ منه التطبيق صور الطلبة السحابية) — لذلك سياسة كتابة
-- للمرشدين والمدير على تلك الحاوية.
-- طُبّقت على مشروع GUIDE بتاريخ 2026-12-15 بطلب رئيس القسم.

create table if not exists public."studentPhotoResponses" (
  id text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public."studentPhotoResponses" enable row level security;
drop policy if exists "studentPhotoResponses_read" on public."studentPhotoResponses";
drop policy if exists "studentPhotoResponses_write" on public."studentPhotoResponses";
create policy "studentPhotoResponses_read" on public."studentPhotoResponses" for select using (public.masar_is_active_user());
create policy "studentPhotoResponses_write" on public."studentPhotoResponses" for all
  using (public.masar_current_role() in ('admin','counselor'))
  with check (public.masar_current_role() in ('admin','counselor'));

-- بلا سياسات: لا يصلها إلا مفتاح الخدمة (الدالة).
create table if not exists public."studentPhotoAttempts" (
  id bigserial primary key,
  ip text,
  ok boolean,
  created_at timestamptz not null default now()
);
alter table public."studentPhotoAttempts" enable row level security;
create index if not exists "studentPhotoAttempts_ip_time" on public."studentPhotoAttempts" (ip, created_at);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('student-photo-uploads', 'student-photo-uploads', false, 5242880, array['image/jpeg'])
on conflict (id) do nothing;

drop policy if exists student_photo_uploads_read on storage.objects;
create policy student_photo_uploads_read on storage.objects
  for select to authenticated
  using (bucket_id = 'student-photo-uploads' and public.masar_is_active_user());

-- رفع واستبدال فقط (لا حذف) — x-upsert يحتاج insert + update.
drop policy if exists student_photos_insert on storage.objects;
create policy student_photos_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'student-photos' and public.masar_current_role() in ('admin','counselor'));
drop policy if exists student_photos_update on storage.objects;
create policy student_photos_update on storage.objects
  for update to authenticated
  using (bucket_id = 'student-photos' and public.masar_current_role() in ('admin','counselor'))
  with check (bucket_id = 'student-photos' and public.masar_current_role() in ('admin','counselor'));
