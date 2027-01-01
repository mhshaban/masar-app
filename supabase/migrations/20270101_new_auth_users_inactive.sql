-- مسار — إصلاح أمني: الحساب الجديد في Supabase Auth ينشأ معطّلًا.
--
-- المشكلة: masar_handle_new_auth_user (راجع 20260804_masar_core_schema.sql)
-- كانت تنشئ صف profiles بـ is_active = true، والدور الافتراضي للعمود هو
-- counselor (20260823_roles_rls_and_audit.sql). يعني أي حساب ينشأ في Auth
-- بأي طريقة — مو بس من admin-users — يقرأ كل بيانات الطلاب ويكتب في جداول
-- المتابعة فورًا. الواجهة ما فيها تسجيل عام، لكن واجهة Auth نفسها تقبل
-- POST /auth/v1/signup بالمفتاح العام إذا كان «Allow new users to sign up»
-- مفعّلًا في لوحة Supabase.
--
-- بعد هذا الإصلاح: الحساب الجديد ينشأ is_active = false بدور read_only، فما
-- يوصل لأي بيانات حتى يفعّله الإدمن. admin-users (create_user) يكتب
-- is_active = true والدور المختار صراحةً بعد الإنشاء، فإنشاء الحسابات من شاشة
-- "إدارة المستخدمين" يشتغل مثل قبل. الحسابات الموجودة ما تتغيّر.
--
-- تشغيله يدويًا عبر SQL Editor بلوحة تحكم مشروع Supabase (نفس بقية ملفات
-- supabase/migrations/) — رفعه لـ GitHub وحده لا يطبّقه. ومع تطبيقه أقفل
-- «Allow new users to sign up» من Authentication بلوحة التحكم.

begin;

create or replace function public.masar_handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, role, is_admin, is_active)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name', ''), 'read_only', false, false)
  on conflict (id) do update set email = excluded.email;
  return new;
end;
$$;

commit;

-- مراجعة (قراءة فقط، ما تغيّر شي): حسابات نشطة ما أنشأتها admin-users حسب
-- audit_logs. حساب الإدمن الأول اللي انعمل يدويًا بيطلع هنا طبيعي؛ أي حساب
-- غيره راجعه وعطّله من شاشة "إدارة المستخدمين" إذا ما تعرفه.
-- select p.email, p.role, p.is_active, u.created_at, u.last_sign_in_at
--   from public.profiles p join auth.users u on u.id = p.id
--  where p.is_active
--    and not exists (select 1 from public.audit_logs a
--                     where a.action = 'create_user' and a.record_id = p.id::text)
--  order by u.created_at desc;
