// نمط موحّد لشاشات القوائم (الجلسات، خطط الدعم، التوجيه المهني): القائمة
// أولًا مع بحث، ونموذج الإضافة مطويّ خلف زر «+ جديد» في رأس الصفحة،
// و«المقترحون من الدرجات» تبويب بعدد بدل قائمة طويلة أسفل الصفحة.
// يُطبَّق بعد ما تبني الشاشة عناصرها الأصلية (#<prefix>-new-form،
// #<prefix>-table، #<prefix>-candidates) فلا يتغيّر منطقها الداخلي.
export function applyListFirst(container, { prefix, newLabel, listLabel, candidatesLabel, searchPlaceholder = "ابحث بالاسم أو الشعبة…", openNew = false }) {
  const newRoot = container.querySelector(`#${prefix}-new-form`);
  const tableRoot = container.querySelector(`#${prefix}-table`);
  const candRoot = container.querySelector(`#${prefix}-candidates`);
  const topbar = container.querySelector(".topbar");
  if (!newRoot || !tableRoot || !topbar) return () => {};

  let actions = topbar.querySelector(".forms-actions");
  if (!actions) {
    actions = document.createElement("div");
    actions.className = "forms-actions";
    topbar.appendChild(actions);
  }
  const newBtn = document.createElement("button");
  newBtn.type = "button";
  newBtn.className = "btn btn-primary";
  newBtn.textContent = newLabel;
  newBtn.setAttribute("aria-expanded", "false");
  actions.appendChild(newBtn);

  const reveal = (scroll = true) => {
    newRoot.hidden = false;
    newBtn.setAttribute("aria-expanded", "true");
    if (scroll) newRoot.scrollIntoView({ behavior: "smooth", block: "start" });
    newRoot.querySelector("input:not([type=hidden]), textarea, select")?.focus({ preventScroll: true });
  };
  newRoot.hidden = !openNew;
  if (openNew) newBtn.setAttribute("aria-expanded", "true");
  newBtn.addEventListener("click", () => {
    if (newRoot.hidden) reveal();
    else { newRoot.hidden = true; newBtn.setAttribute("aria-expanded", "false"); }
  });

  const rows = () => Array.from(tableRoot.querySelectorAll("tbody tr"));
  const candCount = Number((candRoot?.querySelector("h2")?.textContent.match(/\((\d+)\)/) || [])[1] || 0);
  const bar = document.createElement("div");
  bar.className = "list-first-bar";
  bar.innerHTML = `
    <div class="tabs" role="tablist">
      <button class="tab active" type="button" role="tab" aria-selected="true" data-lf="list">${listLabel} (${rows().length})</button>
      ${candRoot ? `<button class="tab" type="button" role="tab" aria-selected="false" data-lf="cand">${candidatesLabel} (${candCount})</button>` : ""}
    </div>
    <input type="search" class="list-first-search" placeholder="${searchPlaceholder}" aria-label="بحث في القائمة">`;
  tableRoot.before(bar);
  const search = bar.querySelector(".list-first-search");
  const show = (key) => {
    bar.querySelectorAll("[data-lf]").forEach((b) => {
      const on = b.dataset.lf === key;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    tableRoot.hidden = key !== "list";
    if (candRoot) candRoot.hidden = key !== "cand";
    search.hidden = key !== "list" || !rows().length;
    if (key !== "list") noMatch.hidden = true;
    else if (search.value.trim()) search.dispatchEvent(new Event("input"));
  };
  bar.querySelectorAll("[data-lf]").forEach((b) => b.addEventListener("click", () => show(b.dataset.lf)));
  const noMatch = document.createElement("div");
  noMatch.className = "empty empty-search";
  noMatch.hidden = true;
  noMatch.textContent = "لا توجد نتائج مطابقة لبحثك";
  tableRoot.after(noMatch);
  search.addEventListener("input", () => {
    const q = search.value.trim();
    let shown = 0;
    rows().forEach((tr) => { tr.hidden = q && !tr.textContent.includes(q); if (!tr.hidden) shown += 1; });
    const none = Boolean(q) && shown === 0;
    tableRoot.hidden = none;
    noMatch.hidden = !none;
  });
  // القائمة فاضية: زر يوديك للخطوة الجاية مباشرة بدل نص فقط.
  const empty = tableRoot.querySelector(".empty");
  if (empty && !rows().length) {
    const go = document.createElement("button");
    go.type = "button";
    go.className = "btn btn-primary empty-action";
    go.textContent = newLabel;
    go.addEventListener("click", () => reveal());
    empty.appendChild(go);
  }
  show("list");
  return reveal;
}
