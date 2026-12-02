-- fieldTraining: التدريب الميداني «تكوين» لطلبة المستوى الثالث.
--   الإعدادات: id = "settings" { "kind": "settings", "batchName", "group", "from", "to", "institution" }
--   التوزيعة: id = "pl-<studentId>" { "kind": "placement", "studentId", "academicId", "studentName",
--          "section", "specialization", "gpa", "area", "organization", "orgLocation", "recommended",
--          "transportation", "iloName", "iloMobile", "busNo", "order", "notes",
--          "docs": { "<passport|cprCopy|photo|opportunityForm|pledge|preSurvey>": { "done", "date", "by" } },
--          "history": [ { "type": "assign|change|remove", "date", "at", "from", "to",
--                         "fromLocation", "toLocation", "reason", "by" } ] }
-- لا يُخزَّن هنا الرقم الشخصي ولا الهواتف (تُقرأ من سجل الطالب عند التصدير فقط).
-- القراءة لكل مستخدم نشط، والكتابة للإدمن والمرشدين.

begin;

create table if not exists public."fieldTraining" (
  id text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public."fieldTraining" enable row level security;

drop policy if exists "fieldTraining_read" on public."fieldTraining";
drop policy if exists "fieldTraining_write" on public."fieldTraining";
create policy "fieldTraining_read" on public."fieldTraining" for select using (public.masar_is_active_user());
create policy "fieldTraining_write" on public."fieldTraining" for all
  using (public.masar_current_role() in ('admin','counselor'))
  with check (public.masar_current_role() in ('admin','counselor'));
grant select, insert, update, delete on public."fieldTraining" to authenticated;

drop trigger if exists "fieldTraining_touch_updated_at" on public."fieldTraining";
create trigger "fieldTraining_touch_updated_at" before update on public."fieldTraining"
  for each row execute function public.masar_touch_updated_at();

drop trigger if exists "fieldTraining_audit" on public."fieldTraining";
create trigger "fieldTraining_audit" after insert or update or delete on public."fieldTraining"
  for each row execute function public.masar_audit_sensitive_change();

commit;
