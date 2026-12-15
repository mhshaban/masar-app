import { setActiveView } from "./core/store.js";
import {
  getSession,
  getCurrentProfile,
  refreshProfile,
  login,
  logout,
  consumeSessionExpiredNotice,
  requestPasswordReset,
  consumeRecoverySession,
  updateRecoveredPassword,
} from "./services/auth-service.js";

const VIEW_LOADERS = {
  dashboard: async () => (await import("./modules/dashboard/dashboard-ui.js?v=2026-12-01-review-fixes")).mountDashboardView,
  plan: async () => (await import("./modules/plan-hub/plan-hub-ui.js?v=2026-12-01-review-fixes")).mountPlanHubView,
  students: async () => (await import("./modules/students/students-ui.js?v=2026-12-15-student-photos-1")).mountStudentsView,
  locations: async () => (await import("./modules/schedule/section-locations-ui.js?v=2026-10-14-section-visits-1")).mountSectionLocationsView,
  grades: async () => (await import("./modules/grades/grades-ui.js?v=2026-12-03-task-1")).mountGradesView,
  cases: async () => (await import("./modules/cases/guidance-ui.js?v=2026-12-01-review-fixes")).mountCasesView,
  support: async () => (await import("./modules/support/support-ui.js?v=2026-12-01-review-fixes")).mountSupportView,
  stats: async () => (await import("./modules/stats/comprehensive-stats-ui.js?v=2026-12-01-review-fixes")).mountComprehensiveStatsView,
  career: async () => (await import("./modules/career/career-ui.js?v=2026-12-01-review-fixes")).mountCareerView,
  fieldTraining: async () => (await import("./modules/field-training/field-training-ui.js?v=2026-12-02-field-training-3")).mountFieldTrainingView,
  promoted: async () => (await import("./modules/promoted/promoted-ui.js?v=2026-09-30-followup-status-1")).mountPromotedView,
  forms: async () => (await import("./modules/forms/forms-ui.js?v=2026-12-09-teacher-photos-4")).mountFormsView,
  events: async () => (await import("./modules/forms/forms-ui.js?v=2026-12-09-teacher-photos-4")).mountFormsView,
  certificates: async () => (await import("./modules/forms/forms-ui.js?v=2026-12-09-teacher-photos-4")).mountFormsView,
  discipline: async () => (await import("./modules/forms/forms-ui.js?v=2026-12-09-teacher-photos-4")).mountFormsView,
  teachers: async () => (await import("./modules/forms/forms-ui.js?v=2026-12-09-teacher-photos-4")).mountTeachersView,
  users: async () => (await import("./modules/users/users-ui.js?v=2026-09-06-polish-1")).mountUsersView,
  audit: async () => (await import("./modules/audit/audit-ui.js?v=2026-09-07-academic-fix-1")).mountAuditView,
  imports: async () => (await import("./modules/imports/imports-ui.js?v=2026-12-01-nav-reorg")).mountImportsView,
};
// كل شاشة تحتاج تُقفز إليها مباشرة بمعلومة سياق (طالب/سجل محدَّد) تُسجَّل
// هنا بـonGoto — renderView يدمج معه أي params ممرَّرة فعليًا (studentId،
// caseId، planId، formId...) فتفتح الشاشة الهدف على السجل المطلوب مباشرة
// بدل قائمتها العامة (راجع mountCasesView/mountSupportView/mountCareerView
// وrenderDetail بـstudents-ui.js وmountFormsView).
const VIEW_OPTIONS = {
  dashboard: () => ({ onGoto: renderView }),
  students: () => ({ onGoto: renderView }),
  grades: () => ({ onGoto: renderView }),
  promoted: () => ({ onGoto: renderView }),
  cases: () => ({ onGoto: renderView }),
  support: () => ({ onGoto: renderView }),
  career: () => ({ onGoto: renderView }),
  forms: () => ({ onGoto: renderView, section: "forms" }),
  events: () => ({ onGoto: renderView, section: "events" }),
  certificates: () => ({ onGoto: renderView, section: "certificates" }),
  discipline: () => ({ onGoto: renderView, section: "discipline" }),
  fieldTraining: () => ({ onGoto: renderView }),
};
// روابط قديمة (‎#agenda، ‎#backup، أو onGoto("forms", {tab}) لتبويب انتقل
// لشاشة أخرى) تُحوَّل للشاشة الجديدة وتبويبها بدل ما ترجع للرئيسية.
const VIEW_ALIASES = {
  agenda: ["plan", { tab: "agenda" }],
  backup: ["imports", { tab: "backup" }],
};
const FORMS_TAB_VIEW = { approval: "events", events: "events", attendance: "events", candidates: "events", certificates: "certificates", policies: "discipline", pledges: "discipline" };
const ADMIN_VIEWS = new Set(["imports", "users", "audit"]);
const loadedViews = new Map();
let currentProfile = null;

function isAdmin(profile) {
  return profile?.role === "admin" || profile?.is_admin === true;
}

// شاشة دخول حقيقية (Supabase Auth) — تحل محل قفل الـ PIN المحلي القديم.
// واجهة مستقلة تمامًا: تُبنى داخل #login-root (خارج #app-shell المخفي
// بـ hidden منذ التحميل الأول)، فلا تظهر أي عناصر من القائمة/المحتوى قبل
// نجاح الدخول ولا تقدر تستقبل تركيز أو نقر (hidden = خارج شجرة الوصولية
// تمامًا، ليس مجرد إخفاء بصري). تُرجع بروفايل المستخدم بعد دخول ناجح
// لحساب نشط (auth-service.login ترفض الحسابات المعطّلة تلقائيًا).
function showLoginScreen() {
  return new Promise((resolve) => {
    const root = document.getElementById("login-root");
    const sessionExpired = consumeSessionExpiredNotice();

    root.innerHTML = `
      <main class="login-screen" aria-labelledby="login-title">
        <form class="login-card" id="login-form" novalidate>
          <div class="login-mark" aria-hidden="true"><svg viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="15" fill="#c9a24a"/><g transform="translate(32 32) scale(.8) translate(-29 -31)"><circle cx="42" cy="38" r="8" fill="none" stroke="#14223d" stroke-width="6.5"/><path d="M35 42H16V19" fill="none" stroke="#14223d" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M8 24l8-9 8 9" fill="none" stroke="#14223d" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"/></g></svg></div>
          <h1 id="login-title">تسجيل الدخول</h1>
          <p class="login-sub">تابع أداء الطلبة، خطط الدعم، والحالات الأكاديمية من مساحة واحدة</p>
          ${sessionExpired ? `
            <div class="login-notice info" role="status">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16h.01"/></svg>
              <span>انتهت جلستك السابقة — سجّل الدخول من جديد للمتابعة.</span>
            </div>
          ` : ""}
          <div class="login-field">
            <label for="login-identifier">اسم المستخدم أو البريد الإلكتروني</label>
            <input id="login-identifier" name="identifier" type="text" autocomplete="username" required aria-describedby="login-error">
          </div>
          <div class="login-field">
            <label for="login-password">كلمة المرور</label>
            <div class="password-control">
              <input id="login-password" name="password" type="password" autocomplete="current-password" required aria-describedby="login-error">
              <button type="button" class="password-toggle" id="password-toggle" aria-label="إظهار كلمة المرور" aria-pressed="false">إظهار</button>
            </div>
          </div>
          <div id="login-error" class="login-notice error" role="status" aria-live="polite" hidden></div>
          <button type="submit" class="btn btn-primary login-submit" id="login-submit">دخول</button>
          <p class="login-forgot"><button type="button" class="link-btn" id="forgot-password">هل نسيت كلمة المرور؟</button></p>
        </form>
      </main>
    `;

    const form = root.querySelector("#login-form");
    const identifierInput = root.querySelector("#login-identifier");
    const passwordInput = root.querySelector("#login-password");
    const errorEl = root.querySelector("#login-error");
    const submitBtn = root.querySelector("#login-submit");
    const passwordToggle = root.querySelector("#password-toggle");
    const forgotPassword = root.querySelector("#forgot-password");
    identifierInput.focus();

    passwordToggle.addEventListener("click", () => {
      const show = passwordInput.type === "password";
      passwordInput.type = show ? "text" : "password";
      passwordToggle.textContent = show ? "إخفاء" : "إظهار";
      passwordToggle.setAttribute("aria-label", show ? "إخفاء كلمة المرور" : "إظهار كلمة المرور");
      passwordToggle.setAttribute("aria-pressed", show ? "true" : "false");
      passwordInput.focus();
    });

    const showError = (message) => {
      errorEl.classList.remove("info");
      errorEl.classList.add("error");
      errorEl.textContent = message;
      errorEl.hidden = false;
      identifierInput.setAttribute("aria-invalid", "true");
      passwordInput.setAttribute("aria-invalid", "true");
    };
    const clearError = () => {
      errorEl.classList.remove("info");
      errorEl.classList.add("error");
      errorEl.textContent = "";
      errorEl.hidden = true;
      identifierInput.removeAttribute("aria-invalid");
      passwordInput.removeAttribute("aria-invalid");
    };

    forgotPassword.addEventListener("click", async () => {
      const identifier = identifierInput.value.trim();
      if (!identifier) {
        showError("أدخل اسم المستخدم أو البريد الإلكتروني أولًا.");
        identifierInput.focus();
        return;
      }
      clearError();
      forgotPassword.disabled = true;
      try {
        await requestPasswordReset(identifier);
        errorEl.classList.remove("error");
        errorEl.classList.add("info");
        errorEl.textContent = "إذا كان الحساب مرتبطًا ببريد صالح فسيصلك رابط استرجاع كلمة المرور.";
        errorEl.hidden = false;
      } catch (error) {
        showError(error.message || "تعذر إرسال رابط الاسترجاع. حاول لاحقًا.");
      } finally {
        forgotPassword.disabled = false;
      }
    });

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (submitBtn.disabled) return; // يمنع إرسال متكرر لو ضُغط الزر أو Enter مرتين بسرعة
      const identifier = identifierInput.value.trim();
      const password = passwordInput.value;
      if (!identifier || !password) {
        showError("يرجى إدخال اسم المستخدم وكلمة المرور");
        return;
      }
      clearError();
      submitBtn.disabled = true;
      const originalLabel = submitBtn.textContent;
      submitBtn.textContent = "جارٍ تسجيل الدخول…";
      try {
        // لا نسجّل identifier ولا password هنا ولا بأي مكان آخر — لا console،
        // لا localStorage. التوكن نفسه يُخزَّن بـ sessionStorage فقط (راجع
        // supabase-config.js)، وكلمة المرور لا تُخزَّن إطلاقًا بعد هذي النقطة.
        const profile = await login(identifier, password);
        resolve(profile);
      } catch (err) {
        showError(err.message || "تعذر تسجيل الدخول. تحقق من بياناتك أو تواصل مع مسؤول النظام.");
        passwordInput.value = "";
        passwordInput.focus();
        submitBtn.disabled = false;
        submitBtn.textContent = originalLabel;
      }
    });
  });
}

function showPasswordRecoveryScreen() {
  return new Promise((resolve) => {
    const root = document.getElementById("login-root");
    root.innerHTML = `
      <main class="login-screen" aria-labelledby="recovery-title">
        <form class="login-card" id="recovery-form" novalidate>
          <div class="login-mark" aria-hidden="true"><svg viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="15" fill="#c9a24a"/><g transform="translate(32 32) scale(.8) translate(-29 -31)"><circle cx="42" cy="38" r="8" fill="none" stroke="#14223d" stroke-width="6.5"/><path d="M35 42H16V19" fill="none" stroke="#14223d" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M8 24l8-9 8 9" fill="none" stroke="#14223d" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"/></g></svg></div>
          <h1 id="recovery-title">تعيين كلمة مرور جديدة</h1>
          <p class="login-sub">اختر كلمة مرور قوية لا تقل عن 8 أحرف.</p>
          <div class="login-field">
            <label for="recovery-password">كلمة المرور الجديدة</label>
            <input id="recovery-password" type="password" autocomplete="new-password" minlength="8" required>
          </div>
          <div class="login-field">
            <label for="recovery-confirm">تأكيد كلمة المرور</label>
            <input id="recovery-confirm" type="password" autocomplete="new-password" minlength="8" required>
          </div>
          <div id="recovery-error" class="login-notice error" role="status" aria-live="polite" hidden></div>
          <button type="submit" class="btn btn-primary login-submit">حفظ كلمة المرور</button>
        </form>
      </main>
    `;
    const form = root.querySelector("#recovery-form");
    const password = root.querySelector("#recovery-password");
    const confirm = root.querySelector("#recovery-confirm");
    const errorEl = root.querySelector("#recovery-error");
    const button = form.querySelector("button[type=submit]");
    password.focus();
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      errorEl.hidden = true;
      if (password.value.length < 8) {
        errorEl.textContent = "كلمة المرور يجب ألا تقل عن 8 أحرف.";
        errorEl.hidden = false;
        return;
      }
      if (password.value !== confirm.value) {
        errorEl.textContent = "كلمتا المرور غير متطابقتين.";
        errorEl.hidden = false;
        return;
      }
      button.disabled = true;
      button.textContent = "جارٍ الحفظ…";
      try {
        await updateRecoveredPassword(password.value);
        root.innerHTML = `
          <main class="login-screen"><div class="login-card recovery-success" role="status">
            <div class="login-mark" aria-hidden="true"><svg viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="15" fill="#c9a24a"/><g transform="translate(32 32) scale(.8) translate(-29 -31)"><circle cx="42" cy="38" r="8" fill="none" stroke="#14223d" stroke-width="6.5"/><path d="M35 42H16V19" fill="none" stroke="#14223d" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M8 24l8-9 8 9" fill="none" stroke="#14223d" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"/></g></svg></div>
            <h1>تم تحديث كلمة المرور</h1>
            <p>يمكنك الآن تسجيل الدخول باستخدام كلمة المرور الجديدة.</p>
            <button type="button" class="btn btn-primary" id="return-login">العودة لتسجيل الدخول</button>
          </div></main>`;
        root.querySelector("#return-login").addEventListener("click", resolve);
      } catch (error) {
        errorEl.textContent = error.message || "تعذر تحديث كلمة المرور.";
        errorEl.hidden = false;
        button.disabled = false;
        button.textContent = "حفظ كلمة المرور";
      }
    });
  });
}

function loadView(viewName) {
  if (!loadedViews.has(viewName)) {
    const pending = VIEW_LOADERS[viewName]().catch((error) => {
      loadedViews.delete(viewName);
      throw error;
    });
    loadedViews.set(viewName, pending);
  }
  return loadedViews.get(viewName);
}

const main = document.getElementById("main-view");
const navButtons = Array.from(document.querySelectorAll(".navitem"));
const KNOWN_VIEWS = new Set(navButtons.map((b) => b.dataset.view));

// درج القائمة الجانبية على الهاتف: زر بالشريط العلوي يفتحه، وخلفية شفّافة
// (backdrop) خلفه — النقر عليها أو Escape أو اختيار صفحة يغلقه تلقائيًا.
// على سطح المكتب هذي العناصر مخفية بالـCSS أصلًا (.nav-toggle display:none
// خارج media query الهاتف)، فـtoggleMobileNav هنا بلا أي أثر مرئي هناك.
const navToggleBtn = document.getElementById("nav-toggle");
const navBackdrop = document.getElementById("nav-backdrop");
const mainNav = document.getElementById("main-nav");

function setMobileNavOpen(open) {
  mainNav.classList.toggle("open", open);
  navBackdrop.hidden = !open;
  navToggleBtn.setAttribute("aria-expanded", open ? "true" : "false");
}
function closeMobileNav() { setMobileNavOpen(false); }

if (navToggleBtn) {
  navToggleBtn.addEventListener("click", () => setMobileNavOpen(!mainNav.classList.contains("open")));
  navBackdrop.addEventListener("click", closeMobileNav);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && mainNav.classList.contains("open")) closeMobileNav();
  });
}

// يحفظ الصفحة الحالية بـ location.hash: كل تنقّل لصفحة مختلفة يضيف خطوة
// بسجلّ المتصفح (pushState) عشان زر الرجوع — خصوصًا بالجوال — يرجّع للصفحة
// السابقة داخل مسار بدل ما يطلع من التطبيق. أول عرض والرجوع نفسه يستبدلون
// الخطوة الحالية فقط. ويبقى F5 يرجع لنفس الصفحة كما كان.
let navFromHistory = false;
let firstRender = true;
function historyParams(params) {
  return Object.fromEntries(Object.entries(params || {}).filter(([, v]) => ["string", "number", "boolean"].includes(typeof v)));
}
async function renderView(viewName, params = {}) {
  const requestedView = viewName;
  if (VIEW_ALIASES[viewName]) [viewName, params] = [VIEW_ALIASES[viewName][0], { ...VIEW_ALIASES[viewName][1], ...params }];
  if (viewName === "forms" && FORMS_TAB_VIEW[params.tab]) viewName = FORMS_TAB_VIEW[params.tab];
  if (!VIEW_LOADERS[viewName]) viewName = "dashboard";
  if (ADMIN_VIEWS.has(viewName) && !isAdmin(currentProfile)) viewName = "dashboard";
  navButtons.forEach((b) => {
    const active = b.dataset.view === viewName;
    b.classList.toggle("active", active);
    if (active) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  });
  setActiveView(viewName);
  const hash = `#${VIEW_ALIASES[requestedView] ? requestedView : viewName}`;
  const state = { view: requestedView, params: historyParams(params) };
  const sameEntry = location.hash === hash && JSON.stringify(history.state?.params || {}) === JSON.stringify(state.params);
  if (navFromHistory || firstRender || sameEntry) history.replaceState(state, "", hash);
  else history.pushState(state, "", hash);
  firstRender = false;
  main.setAttribute("aria-busy", "true");
  closeMobileNav();
  main.innerHTML = '<div class="empty view-loading" role="status">جارٍ تحميل الصفحة…</div>';

  try {
    const mount = await loadView(viewName);
    const options = { ...(VIEW_OPTIONS[viewName]?.() || {}), ...params };
    await mount(main, Object.keys(options).length ? options : undefined);
    if (currentProfile?.role === "read_only") {
      main.insertAdjacentHTML("afterbegin", '<div class="readonly-banner" role="status">أنت في وضع القراءة فقط — عمليات التعديل محمية من قاعدة البيانات.</div>');
    }
  } catch (error) {
    console.error("تعذر تحميل الصفحة", error);
    main.innerHTML = `
      <div class="card load-failure" role="alert">
        <h1>تعذر تحميل الصفحة</h1>
        <p>تحقق من اتصال الإنترنت ثم حاول مجددًا.</p>
        <button type="button" class="btn btn-primary" id="retry-view">إعادة المحاولة</button>
      </div>
    `;
    main.querySelector("#retry-view")?.addEventListener("click", () => renderView(viewName));
  }
  main.removeAttribute("aria-busy");
  window.scrollTo(0, 0);
  // يرجّع التركيز لأعلى المحتوى الرئيسي بعد كل تنقّل — يفيد مستخدمي لوحة
  // المفاتيح وقارئات الشاشة، بدل ما يضل التركيز على زر بالقائمة الجانبية
  // بعيدًا عن المحتوى الجديد فعليًا.
  main.focus({ preventScroll: true });
}

navButtons.forEach((btn) => {
  btn.addEventListener("click", () => renderView(btn.dataset.view));
});

// زر الرجوع/التقدّم بالمتصفح: يعرض الصفحة المحفوظة بتلك الخطوة بدون إضافة خطوة جديدة.
window.addEventListener("popstate", (event) => {
  if (!currentProfile || document.getElementById("app-shell")?.hidden) return;
  const hashView = location.hash.slice(1);
  const view = event.state?.view || (KNOWN_VIEWS.has(hashView) || VIEW_ALIASES[hashView] ? hashView : "dashboard");
  navFromHistory = true;
  try { renderView(view, event.state?.params || {}); } finally { navFromHistory = false; }
});

function applyProfileToChrome(profile) {
  const role = profile.role || (profile.is_admin ? "admin" : "counselor");
  const admin = isAdmin(profile);
  document.documentElement.dataset.userRole = role;
  const nameEl = document.getElementById("current-user-name");
  if (nameEl) nameEl.textContent = profile.full_name || profile.email || "مساحة المرشد";
  const usersNavItem = document.getElementById("users-nav-item");
  if (usersNavItem) usersNavItem.style.display = admin ? "" : "none";
  const importsNavItem = document.getElementById("imports-nav-item");
  if (importsNavItem) importsNavItem.style.display = admin ? "" : "none";
  const auditNavItem = document.getElementById("audit-nav-item");
  if (auditNavItem) auditNavItem.style.display = admin ? "" : "none";
  const roleEl = document.getElementById("current-user-role");
  if (roleEl) roleEl.textContent = ({ admin: "إدمن", counselor: "مرشد", read_only: "قراءة فقط" })[role] || "مرشد";
}

async function boot() {
  if (consumeRecoverySession()) {
    await showPasswordRecoveryScreen();
  }
  let profile = getSession() ? getCurrentProfile() : null;
  // جلسة محفوظة من نفس التبويب (sessionStorage) — نتأكد إنها لسا صالحة
  // وإن الحساب لسا نشط قبل ما نثق فيها (لو تم تعطيله بالسحابة بالمنتصف).
  if (profile) {
    profile = await refreshProfile();
    if (!profile || !profile.is_active) profile = null;
  }
  if (!profile) {
    profile = await showLoginScreen();
  }
  currentProfile = profile;

  // دخول ناجح فعليًا من هنا — نظهر هيكل التطبيق (كان hidden منذ التحميل
  // الأول، خارج شجرة الوصولية تمامًا) ونحذف شاشة الدخول نهائيًا من الصفحة.
  document.getElementById("app-shell").hidden = false;
  document.getElementById("login-root").innerHTML = "";

  applyProfileToChrome(profile);

  const { seedIfEmpty } = await import("./services/seed-runtime.js");
  await seedIfEmpty();
  // يحافظ على الصفحة الحالية بعد تحديث المتصفح (F5) لو كان الهاش يطابق
  // صفحة معروفة فعليًا — وإلا يرجع للرئيسية كسلوك افتراضي آمن.
  const hashView = location.hash.slice(1);
  const initialView = KNOWN_VIEWS.has(hashView) || VIEW_ALIASES[hashView] ? hashView : "dashboard";
  await renderView(initialView);

  const logoutBtn = document.getElementById("logout-btn");
  if (logoutBtn) {
    logoutBtn.addEventListener("click", async () => {
      if (logoutBtn.disabled) return;
      logoutBtn.disabled = true;
      logoutBtn.textContent = "جارٍ تسجيل الخروج…";
      try {
        await logout();
      } finally {
        window.location.reload();
      }
    });
  }
}

boot();
import("./pwa.js?v=2026-09-09-import-fix-1").then(({ initPwa }) => initPwa()).catch(() => {});
