// «الخطة التنفيذية»: شاشة وحدة تجمع خطة القسم (حسب المحور / بند تقرير
// المتابعة) والأجندة التنفيذية (حسب الفترة / التاريخ) — كانتا شاشتين
// منفصلتين تعرضان نفس الإجراءات. كل تبويب يركّب الشاشة الأصلية كما هي داخل
// جسم الصفحة، وعنوانها الداخلي يُخفى بالـCSS (.plan-hub-body) لأن العنوان
// صار عنوان الشاشة الجامعة.
import { mountDepartmentPlanView } from "../department-plan/department-plan-ui.js?v=2026-10-16-followup-points-1";
import { mountAgendaView } from "../agenda/agenda-ui.js?v=2026-10-16-followup-points-1";

const TABS = [
  { key: "plan", label: "الخطة والمشاريع", mount: mountDepartmentPlanView },
  { key: "agenda", label: "الأجندة الزمنية", mount: mountAgendaView },
];

export async function mountPlanHubView(container, options = {}) {
  container.innerHTML = `
    <div class="topbar"><div><h1>الخطة التنفيذية</h1><div class="sub">خطة القسم للعام الدراسي 2026/2027 — المشاريع والإجراءات وتقدّم تنفيذها</div></div></div>
    <div class="tabs" role="tablist">${TABS.map((t) => `<button class="tab" role="tab" data-hub-tab="${t.key}">${t.label}</button>`).join("")}</div>
    <div class="plan-hub-body" id="plan-hub-body"></div>`;
  const body = container.querySelector("#plan-hub-body");
  const show = async (key) => {
    const tab = TABS.find((t) => t.key === key) || TABS[0];
    container.querySelectorAll("[data-hub-tab]").forEach((b) => {
      const on = b.dataset.hubTab === tab.key;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    body.innerHTML = '<div class="empty" role="status">جارٍ تحميل البيانات…</div>';
    await tab.mount(body);
  };
  container.querySelectorAll("[data-hub-tab]").forEach((b) => b.addEventListener("click", () => show(b.dataset.hubTab)));
  await show(options.tab);
}
