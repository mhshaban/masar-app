-- comprehensiveStats: بيانات «الإحصائية الشاملة» لإدارة العمليات التعليمية.
-- سجل لكل صف بالاستمارة، وسجل واحد للإعدادات والأرقام اليدوية:
--   صف:  { "kind": "row", "sheet": "support|career|prep|meetings|participation",
--          "group": "low|mid|high | lecture|workshop|contest|visit|exhibition|media|other
--                    | national|ielts|imkan | internal|external",
--          "title": "...", "students": 40, "parents": 5, "progressed": 12,
--          "meetings": 1, "school": "...", "eventType": "...", "winners": 2,
--          "placements": "...", "actionId": "<إجراء الخطة المرتبط أو null>", "date": "YYYY-MM-DD" }
--   id = "act-<actionId>" للصف المرتبط بإجراء من الخطة (عدد الطلبة يُقرأ من
--   actionProgress.participantsCount ما لم يُكتب رقم خاص بالصف).
--   الإعدادات: id = "settings" { "kind": "settings", "schoolTotal", "promotedCount",
--          "partTimeCount", "sessions": {...}, "centers": {...} }
-- القراءة لكل مستخدم نشط، والكتابة للإدمن والمرشدين.

begin;

create table if not exists public."comprehensiveStats" (
  id text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public."comprehensiveStats" enable row level security;

drop policy if exists "comprehensiveStats_read" on public."comprehensiveStats";
drop policy if exists "comprehensiveStats_write" on public."comprehensiveStats";
create policy "comprehensiveStats_read" on public."comprehensiveStats" for select using (public.masar_is_active_user());
create policy "comprehensiveStats_write" on public."comprehensiveStats" for all
  using (public.masar_current_role() in ('admin','counselor'))
  with check (public.masar_current_role() in ('admin','counselor'));
grant select, insert, update, delete on public."comprehensiveStats" to authenticated;

drop trigger if exists "comprehensiveStats_touch_updated_at" on public."comprehensiveStats";
create trigger "comprehensiveStats_touch_updated_at" before update on public."comprehensiveStats"
  for each row execute function public.masar_touch_updated_at();

drop trigger if exists "comprehensiveStats_audit" on public."comprehensiveStats";
create trigger "comprehensiveStats_audit" after insert or update or delete on public."comprehensiveStats"
  for each row execute function public.masar_audit_sensitive_change();

commit;
