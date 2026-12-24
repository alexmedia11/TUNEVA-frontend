/* TUNEVA browser application.
   Prices, permissions, answers and balances are validated on the server.
   Keep secrets in .env. This file contains presentation and API calls only. */
const $ = (q, root = document) => root.querySelector(q);
const $$ = (q, root = document) => [...root.querySelectorAll(q)];
const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const money = (value, currencyCode) => {
  const code =
    currencyCode ||
    (typeof me !== "undefined" && me?.user?.currency) ||
    "NGN";
  const decimals = code === "XAF" ? 0 : 2;
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: code,
      maximumFractionDigits: decimals,
      minimumFractionDigits: decimals,
    }).format((value || 0) / (decimals === 0 ? 1 : 100));
  } catch {
    return code + " " + ((value || 0) / (decimals === 0 ? 1 : 100)).toLocaleString();
  }
};
const date = (value) =>
  new Date(value).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
const naira = (value) => Math.round(Number(value) * 100);
const isNigeriaUser = (u = me?.user) => {
  const c = String(u?.country || "NG").toUpperCase();
  const cur = String(u?.currency || "").toUpperCase();
  return c === "NG" || cur === "NGN";
};

const kinds = {
  quiz: { name: "Answer a Quiz", icon: "✳︎", color: "lilac" },
  language: { name: "Teach Your Language", icon: "Aa", color: "peach" },
  video: { name: "Watch a Video", icon: "▷", color: "lilac" },
};
let config = {},
  me = null,
  currentFilter = "all",
  timer = null,
  routeVersion = 0;
const modal = $("#modal");

// API base URL. In production this points to the Render backend.
// Locally it falls back to same-origin so existing development still works.
const API_BASE =
  (typeof window !== "undefined" && window.TUNEVA_API_BASE) ||
  (typeof window !== "undefined" &&
    window.location.hostname !== "localhost" &&
    window.location.hostname !== "127.0.0.1"
    ? "https://api.tunevaconnect.top"
    : "");

async function api(path, data) {
  const response = await fetch(API_BASE + "/api" + path, {
    method: data === undefined ? "GET" : "POST",
    credentials: "include",
    headers:
      data === undefined
        ? {}
        : {
            "Content-Type": "application/json",
            "X-CSRF-Token": me?.csrf || "",
          },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  const result = await response.json();
  if (!response.ok) {
    const error = new Error(result.error || "Please try again.");
    error.status = response.status;
    throw error;
  }
  return result;
}
function toast(message) {
  $("#toast").textContent = message;
  $("#toast").classList.add("show");
  clearTimeout(toast.timeout);
  toast.timeout = setTimeout(() => $("#toast").classList.remove("show"), 5500);
}
function badge(status) {
  const color = ["approved", "paid", "published", "active"].includes(status)
    ? "green"
    : ["pending", "started", "draft"].includes(status)
      ? "amber"
      : ["rejected", "disabled"].includes(status)
        ? "red"
        : "purple";
  return `<span class="pill ${color}">${esc(status || "available")}</span>`;
}
function field(label, name, type = "text", value = "", extra = "") {
  return `<label class="field"><span>${label}</span><input name="${name}" type="${type}" value="${esc(value)}" ${extra}></label>`;
}
function area(label, name, extra = "") {
  return `<label class="field"><span>${label}</span><textarea name="${name}" ${extra}></textarea></label>`;
}
function richArea(label, name, placeholder = "Write your content here...") {
  const id = `rich-${name}`;
  return `<div class="field rich-field"><span>${label}</span><div class="rich-toolbar" role="toolbar" aria-label="Content formatting">
    <button type="button" data-rich-command="bold" title="Bold"><b>B</b></button>
    <button type="button" data-rich-command="italic" title="Italic"><i>I</i></button>
    <button type="button" data-rich-command="insertUnorderedList" title="Bulleted list">• List</button>
    <button type="button" data-rich-image title="Insert image by URL">＋ Image URL</button>
  </div><div id="${id}" class="rich-editor" contenteditable="true" role="textbox" aria-multiline="true" data-placeholder="${esc(placeholder)}"></div><textarea class="rich-value" name="${name}" hidden></textarea><small class="fine">Write normally, then place your cursor where the image should appear. Use a public HTTPS image URL.</small></div>`;
}
function bindRichEditors(root = document) {
  $$(".rich-editor", root).forEach(editor => {
    if (editor.dataset.bound) return;
    editor.dataset.bound = "1";
    const field = editor.closest(".rich-field");
    const hidden = $(".rich-value", field);
    const sync = () => { hidden.value = editor.innerHTML; };
    editor.addEventListener("input", sync);
    field.querySelectorAll("[data-rich-command]").forEach(button => button.addEventListener("click", () => {
      editor.focus(); document.execCommand(button.dataset.richCommand, false); sync();
    }));
    $("[data-rich-image]", field).addEventListener("click", () => {
      const raw = window.prompt("Paste a public HTTPS image URL:");
      if (!raw) return;
      let url;
      try { url = new URL(raw.trim()); } catch { toast("Enter a valid image URL."); return; }
      if (url.protocol !== "https:") { toast("Image URLs must use HTTPS."); return; }
      editor.focus();
      const image = document.createElement("img");
      image.src = url.href; image.alt = ""; image.loading = "lazy";
      const selection = window.getSelection();
      if (selection && selection.rangeCount && editor.contains(selection.anchorNode)) {
        const range = selection.getRangeAt(0); range.deleteContents(); range.insertNode(image);
        range.setStartAfter(image); range.collapse(true); selection.removeAllRanges(); selection.addRange(range);
      } else editor.append(image);
      editor.append(document.createElement("p")); sync();
    });
    sync();
  });
}
function richHTML(value) {
  const doc = new DOMParser().parseFromString(String(value || ""), "text/html");
  const allowed = new Set(["P","BR","STRONG","B","EM","I","U","UL","OL","LI","BLOCKQUOTE","H2","H3","A","IMG"]);
  const clean = node => {
    [...node.childNodes].forEach(child => {
      if (child.nodeType === 1) {
        if (!allowed.has(child.tagName)) { child.replaceWith(...child.childNodes); return; }
        const original = child.getAttribute("src") || child.getAttribute("href");
        [...child.attributes].forEach(attr => child.removeAttribute(attr.name));
        if (child.tagName === "IMG" || child.tagName === "A") {
          try { const url = new URL(original); if (url.protocol !== "https:") throw Error(); child.setAttribute(child.tagName === "IMG" ? "src" : "href", url.href); }
          catch { child.remove(); return; }
          if (child.tagName === "IMG") { child.alt = ""; child.loading = "lazy"; }
          else { child.target = "_blank"; child.rel = "noopener noreferrer"; }
        }
        clean(child);
      }
    });
  };
  clean(doc.body);
  return doc.body.innerHTML;
}
function richPlain(value) { const el = document.createElement("div"); el.innerHTML = richHTML(value); return (el.textContent || "").trim(); }
function status() {
  return '<p class="error form-status" role="status"></p>';
}
function formData(form) {
  return Object.fromEntries(new FormData(form));
}
function bindForm(selector, handler) {
  const form = $(selector);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = $("button[type=submit]", form);
    const out = $(".form-status", form);
    if (button) button.disabled = true;
    if (out) out.textContent = "";
    try {
      await handler(formData(form), form);
    } catch (e) {
      if (out) out.textContent = e.message;
      else toast(e.message);
    } finally {
      if (button) button.disabled = false;
    }
  });
}
function openModal(title, html) {
  closeModal();
  $("#modal-content").innerHTML =
    `<div class="dialog-heading"><h2>${esc(title)}</h2><button class="close" aria-label="Close dialog">×</button></div>${html}`;
  $(".close", modal).onclick = closeModal;
  modal.showModal();
}
function closeModal() {
  clearInterval(timer);
  timer = null;
  const media = $("video,audio", modal);
  if (media) media.pause();
  modal.close();
}
modal.addEventListener("close", () => {
  clearInterval(timer);
  timer = null;
  const media = $("video,audio", modal);
  if (media) media.pause();
});
function initials(name) {
  return name
    .split(" ")
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
}
const icons = {
  dashboard:
    '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  tasks:
    '<path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5Z"/>',
  wallet:
    '<path d="M20 8V5H5a2 2 0 0 0 0 4h16v11H5a2 2 0 0 1-2-2V7"/><path d="M21 12h-6v5h6"/><circle cx="17" cy="14.5" r=".5"/>',
  activity: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  account:
    '<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>',
  reviews: '<path d="M8 4H5v17h14V4h-3M9 3h6v4H9Z"/><path d="m8 14 3 3 5-6"/>',
  bank: '<path d="m3 8 9-5 9 5H3Zm0 13h18M5 11v7m7-7v7m7-7v7"/>',
  members:
    '<circle cx="9" cy="8" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3M16 5a3 3 0 0 1 0 6m2 4a5 5 0 0 1 3 4v2"/>',
  system: '<path d="M4 4h16v12H4ZM8 21h8m-4-5v5"/>',
  arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  search: '<circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/>',
};
function icon(name) {
  return `<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] || icons.tasks}</svg>`;
}
const adminSections = [
  ["overview", "dashboard", "Overview"],
  ["tasks", "tasks", "Task library"],
  ["reviews", "reviews", "Review queue"],
  ["withdrawals", "bank", "Withdrawals"],
  ["payments", "wallet", "Payments"],
  ["verify-payments", "wallet", "Payment verification"],
  ["members", "members", "Members"],
  ["broadcast", "activity", "Broadcast"],
  ["subscribers", "members", "Email subscribers"],
  ["countries", "system", "Countries"],
  ["system", "system", "System"],
  ["audit", "activity", "Audit log"],
];
function shell(page, detail) {
  const adminView = page === "admin" && me.user.role === "admin";
  let links = [
    ["dashboard", "dashboard", "Overview"],
    ["tasks", "tasks", "Explore tasks"],
    ["spin", "tasks", "Spin & Win"],
    ["wallet", "wallet", "Wallet"],
    ["activity", "activity", "Activity"],
    ["account", "account", "Account"],
  ];
  if (me.user.role !== "admin" && (!me.user.active || !me.user.verified))
    links = [["account", "account", "Activate account"]];
  if (adminView)
    links = adminSections.map(([key, symbol, label]) => [
      "admin/" + key,
      symbol,
      label,
    ]);
  const selected = adminView ? "admin/" + (detail || "overview") : page;
  const navLink = ([key, symbol, label]) =>
    `<a class="nav-link ${selected === key ? "active" : ""}" href="#${key}" ${selected === key ? 'aria-current="page"' : ""}>${icon(symbol)}<span>${label}</span>${selected === key ? '<span class="nav-current" aria-hidden="true"></span>' : ""}</a>`;
  const quick = adminView
    ? links.filter(([key]) =>
        [
          "admin/overview",
          "admin/reviews",
          "admin/withdrawals",
          "admin/members",
        ].includes(key),
      )
    : links;
  $("#app").innerHTML =
    `<div class="shell ${adminView ? "admin-shell" : "member-shell"}"><button class="nav-shade" aria-label="Close navigation" tabindex="-1"></button><aside id="workspace-nav" class="sidebar"><a class="brand" href="/">TUNEVA<span class="brand-period">.</span></a><div class="workspace-chip">${icon(adminView ? "system" : "tasks")}<div><strong>${adminView ? "Management console" : "Member workspace"}</strong><small>${adminView ? "ADMINISTRATOR" : esc(me.user.plan.toUpperCase()) + " MEMBERSHIP"}</small></div></div><p class="nav-label">${adminView ? "PLATFORM" : "WORKSPACE"}</p><nav aria-label="Main navigation">${links.map(navLink).join("")}</nav><div class="sidebar-bottom">${me.user.role === "admin" ? `<a class="nav-link" href="#${adminView ? "tasks" : "admin/overview"}">${icon(adminView ? "tasks" : "system")}<span>${adminView ? "Member workspace" : "Management console"}</span></a>` : ""}<a class="profile-mini" href="#account"><span class="avatar">${esc(initials(me.user.name))}</span><div><strong>${esc(me.user.name)}</strong><small>${adminView ? "Manage your account" : "Your profile & settings"}</small></div>${icon("arrow")}</a></div></aside><main class="main"><header class="topbar"><div class="topbar-left"><button class="menu-button" aria-label="Open navigation" aria-controls="workspace-nav" aria-expanded="false">${icon("menu")}</button><div class="breadcrumb">${adminView ? "Console" : "Workspace"} <span>/</span> <strong>${esc(links.find((l) => l[0] === selected)?.[2] || "Account")}</strong></div></div><div class="top-right"><span class="top-date">${date(Date.now())}</span><span class="pill purple">${adminView ? "ADMIN" : esc(me.user.plan.toUpperCase())}</span><a class="avatar" href="#account" aria-label="Your account">${esc(initials(me.user.name))}</a></div></header><div id="view"></div><footer class="workspace-footer"><span>TUNEVA CONNECT</span><span>Your contribution. Your progress.</span></footer></main><nav class="mobile-dock" aria-label="Quick navigation">${quick.map(navLink).join("")}</nav></div>`;
  const closeNav = () => {
    $(".shell").classList.remove("nav-open");
    $(".menu-button").setAttribute("aria-expanded", "false");
  };
  $(".menu-button").onclick = () => {
    const open = $(".shell").classList.toggle("nav-open");
    $(".menu-button").setAttribute("aria-expanded", String(open));
  };
  $(".nav-shade").onclick = closeNav;
  $("#workspace-nav").onkeydown = (event) => {
    if (event.key === "Escape") {
      closeNav();
      $(".menu-button").focus();
    }
  };
}
function weekChart(rows, label) {
  const zone = { timeZone: "Africa/Lagos" };
  const key = (time) =>
    new Intl.DateTimeFormat("en-CA", zone).format(new Date(time));
  const days = Array.from(
    { length: 7 },
    (_, i) => Date.now() - (6 - i) * 86400000,
  );
  const totals = days.map((day) =>
    rows
      .filter((row) => key(row.created) === key(day))
      .reduce((sum, row) => sum + row.amount, 0),
  );
  const max = Math.max(...totals, 1);
  return `<div class="week-chart"><svg viewBox="0 0 560 180" role="img" aria-label="${esc(label)} for the last seven days in Nigeria time"><path d="M10 25H550M10 75H550M10 125H550" class="chart-grid"/>${totals
    .map((value, i) => {
      const height = (value / max) * 110;
      return `<g><rect x="${25 + i * 78}" y="${135 - height}" width="36" height="${value ? height : 3}" rx="5" class="chart-bar ${i === 6 ? "latest" : ""}"><title>${date(days[i])}: ${money(value)}</title></rect><text x="${43 + i * 78}" y="161" text-anchor="middle">${new Date(days[i]).toLocaleDateString("en-GB", { ...zone, weekday: "short" })}</text></g>`;
    })
    .join(
      "",
    )}</svg><details class="chart-data"><summary>View daily amounts</summary>${totals.map((v, i) => `<div class="row"><span>${date(days[i])}</span><strong>${money(v)}</strong></div>`).join("")}</details>${totals.every((x) => !x) ? '<p class="fine chart-empty">No recorded ' + esc(label.toLowerCase()) + " in this period.</p>" : ""}</div>`;
}
function bankPreview(bank) {
  return bank
    ? `<span class="bank-logo">${icon("bank")}</span><strong>${esc(bank.bank)}</strong><span class="bank-number">•••• •• ${esc(bank.account.slice(-4))}</span><small>${esc(bank.account_name)}</small>`
    : `<span class="bank-logo">${icon("bank")}</span><strong>Your bank, connected.</strong><p>Add an account for your withdrawal requests.</p>`;
}
function heading(kicker, title, subtitle) {
  return `<div class="page-heading"><span class="eyebrow">${kicker}</span><h1>${title}</h1><p>${subtitle}</p></div>`;
}
function stat(label, value, note, icon) {
  return `<article class="stat glass"><div class="stat-top">${label}<span class="stat-icon">${icon}</span></div><div class="stat-value">${value}</div><p>${note}</p></article>`;
}
function activationNotice() {
  if (!me.user.verified)
    return '<div class="notice">Verify your email to activate your plan and start earning. <a class="text-link" href="#account">Open account settings <span class="arrow" aria-hidden="true"></span></a></div>';
  if (!me.user.active)
    return (
      '<div class="notice">Your workspace is ready. Activate your ' +
      esc(me.user.plan.toUpperCase()) +
      ' plan to start eligible tasks. <a class="text-link" href="#account">Review activation <span class="arrow" aria-hidden="true"></span></a></div>'
    );
  return "";
}
function taskCard(t) {
  const k = kinds[t.type],
    reward = t[me.user.plan + "_reward"];
  const complete = t.attempt_status && t.attempt_status !== "started";
  return `<article class="task-card glass"><div class="row"><span class="task-symbol ${k.color}">${k.icon}</span>${t.attempt_status ? badge(t.attempt_status) : '<span class="pill">' + (t.source === "advertiser" ? "SPONSORED" : "COMMUNITY") + "</span>"}</div><div class="task-category">${k.name.toUpperCase()}</div><h3>${esc(t.title)}</h3><p>${esc(richPlain(t.description).slice(0, 150))}${richPlain(t.description).length > 150 ? "…" : ""}</p><div class="task-bottom"><strong>${money(reward)}<small>${esc(t.sponsor)}</small></strong><button class="button secondary task-open" data-id="${t.id}" ${!reward || complete ? "disabled" : ""}>${complete ? "Submitted" : t.attempt_status === "started" ? 'Continue <span class="arrow" aria-hidden="true"></span>' : 'Start task <span class="arrow" aria-hidden="true"></span>'}</button></div></article>`;
}
function bindTasks() {
  for (const b of $$(".task-open")) b.onclick = () => startTask(b.dataset.id);
}
function referralCardMarkup() {
  if (!me?.user?.active || !me?.user?.verified || !me?.referral?.code) return "";
  const publicOrigin = (window.TUNEVA_PUBLIC_ORIGIN || window.location.origin).replace(/\/+$/, "");
  const link = `${publicOrigin}/signup?ref=${encodeURIComponent(me.referral.code)}`;
  return `<section class="panel glass" style="margin-top:22px;padding:22px"><div class="section-title"><div><span class="eyebrow">INVITE &amp; EARN</span><h2>Your referral link</h2></div></div><p class="subtle">Share this link. When someone joins and activates a plan, you earn <strong>50%</strong> of their activation fee.</p><div class="mini-item" style="word-break:break-all"><strong id="referral-link-text">${esc(link)}</strong></div><div class="actions" style="margin-top:12px"><button class="button secondary small" id="copy-ref">Copy link</button></div><div class="mini-item" style="margin-top:16px"><strong>People referred</strong> ${me.referral.count || 0}</div><div class="mini-item"><strong>Commission earned</strong> ${money(me.referral.earned || 0)}</div></section>`;
}
function bindReferralCard() {
  const button = $("#copy-ref");
  if (!button) return;
  const link = $("#referral-link-text")?.textContent || "";
  button.onclick = async () => {
    try {
      await navigator.clipboard.writeText(link);
      toast("Referral link copied");
    } catch {
      toast("Copy failed. Select and copy the link manually.");
    }
  };
}
async function dashboard() {
  const [tasks, activity, wallet] = await Promise.all([
    api("/tasks"),
    api("/activity"),
    api("/wallet"),
  ]);
  const pending = activity.filter((a) => a.status === "pending").length;
  const available = tasks.filter(
    (t) =>
      !t.attempt_status &&
      t[me.user.plan + "_reward"] > 0 &&
      t.available >= t[me.user.plan + "_reward"],
  );
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Africa/Lagos",
      hour: "numeric",
      hourCycle: "h23",
    }).format(new Date()),
  );
  $("#view").innerHTML =
    `<div class="heading-actions">${heading("YOUR OVERVIEW", `${hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening"}, ${esc(me.user.name.split(" ")[0])}.`, "Here’s where you stand. Make your next contribution count.")}<a class="button" href="#tasks">Explore tasks ${icon("arrow")}</a></div>${activationNotice()}
  <div class="overview-metrics"><section class="balance-feature"><div class="row"><span>Available balance</span>${icon("wallet")}</div><strong class="balance-amount">${money(wallet.balance)}</strong><div class="balance-foot"><span>${esc(me.user.plan.toUpperCase())} membership</span><a href="#wallet">Open wallet ${icon("arrow")}</a></div></section>${stat("Total task rewards", money(wallet.earned), "All approved task credits", icon("tasks"))}${stat("Awaiting review", pending, "From your latest 200 submissions", icon("reviews"))}${stat("Withdrawal holds", money(wallet.held), "Pending and approved requests", icon("bank"))}</div>
  ${me.user.active && me.user.verified && me.user.plan === "pro" ? `<section class="panel glass" style="margin:18px 0;padding:22px;display:flex;gap:18px;align-items:center;justify-content:space-between;flex-wrap:wrap"><div><span class="eyebrow">UNLOCK MORE WITH TUNEVA</span><h2 style="margin:6px 0">Upgrade to Max</h2><p class="subtle" style="margin:0">Pay a one-time ₦6,000 upgrade fee and unlock Max membership features.</p></div><button class="button" id="upgrade-max" ${!config.paymentReady ? "disabled" : ""}>Upgrade to Max · ₦6,000 ${icon("arrow")}</button></section>` : ""}
  <div class="workspace-grid"><div class="primary-column"><section class="panel glass chart-panel"><div class="section-title"><div><span class="eyebrow">YOUR PROGRESS</span><h2>Rewards credited</h2></div><span class="period-label">Last 7 days</span></div>${weekChart(wallet.recentRewards, "Rewards")}</section><section><div class="section-title"><div><span class="eyebrow">MAKE YOUR NEXT MOVE</span><h2>Available for you <span class="count-chip">${available.length}</span></h2></div><a class="text-link" href="#tasks">All tasks ${icon("arrow")}</a></div><div class="task-grid">${available.slice(0, 2).map(taskCard).join("") || '<div class="empty panel glass">You’re all caught up. New funded tasks will appear here when published.</div>'}</div></section></div>
  <aside class="secondary-column"><section class="membership-card"><span class="eyebrow">YOUR MEMBERSHIP</span><div class="row"><h2>TUNEVA ${esc(me.user.plan.toUpperCase())}</h2>${icon("tasks")}</div><p>Choose from quizzes, language contributions, video tasks and Spin &amp; Win.</p><a href="#account" class="text-link">Membership details ${icon("arrow")}</a></section><section class="bank-preview panel glass">${bankPreview(wallet.bank)}<a href="#wallet" class="button secondary small">${wallet.bank ? "Manage bank account" : "Add bank account"} ${icon("arrow")}</a></section><section class="panel glass"><div class="section-title"><h3>Recent activity</h3><a href="#activity" class="text-link">View all</a></div>${
    activity
      .slice(0, 3)
      .map(
        (a) =>
          `<div class="activity-row"><span class="activity-icon">${icon(kinds[a.type] ? "tasks" : "activity")}</span><div><strong>${esc(a.title)}</strong><small>${date(a.created)}</small></div>${badge(a.status)}</div>`,
      )
      .join("") ||
    '<p class="subtle">Complete your first task to start your activity history.</p>'
  }</section></aside></div>${referralCardMarkup()}`;
  bindTasks();
  bindReferralCard();
  if ($("#upgrade-max")) $("#upgrade-max").onclick = beginMaxUpgrade;
}
async function taskList() {
  const tasks = await api("/tasks");
  $("#view").innerHTML =
    heading(
      "MAKE YOUR CONTRIBUTION",
      "Find your next task.",
      "Rewards are shown upfront. Each published task allows one attempt per member.",
    ) +
    activationNotice() +
    `<label class="search-field">${icon("search")}<input id="task-search" type="search" aria-label="Search tasks" placeholder="Search tasks by title or sponsor"></label><div class="filter-bar"><button class="filter ${currentFilter === "all" ? "active" : ""}" data-filter="all">All tasks</button>${Object.entries(
      kinds,
    )
      .map(
        ([key, k]) =>
          `<button class="filter ${currentFilter === key ? "active" : ""}" data-filter="${key}">${k.icon} ${k.name}</button>`,
      )
      .join("")}</div><div class="task-grid wide">${
      tasks
        .filter((t) => currentFilter === "all" || t.type === currentFilter)
        .map(taskCard)
        .join("") ||
      '<p class="empty">No tasks in this category yet. Check back soon.</p>'
    }</div>`;
  for (const b of $$(".filter"))
    b.onclick = () => {
      currentFilter = b.dataset.filter;
      taskList().catch((e) => toast(e.message));
    };
  $("#task-search").oninput = (event) => {
    const term = event.target.value.toLowerCase();
    $$(".task-card").forEach((card) => {
      card.hidden = !card.textContent.toLowerCase().includes(term);
    });
  };
  bindTasks();
}
async function startTask(taskId) {
  try {
    const a = await api("/tasks/" + taskId + "/start", {});
    if (a.status !== "started") {
      toast("This attempt is " + a.status + ". See your activity for details.");
      return;
    }
    const c = a.config;
    let content = `<div class="rich-content task-instructions">${richHTML(a.description || "")}</div><p class="modal-note">Reward: <strong>${money(a.reward)}</strong> · Finish by ${new Date(a.expires).toLocaleString()}. Your reward is reserved while you work.</p><form id="task-form">`;
    if (a.type === "quiz")
      content +=
        `<p class="modal-note">Pass mark: ${c.pass}%. Check your answers before submitting; this is your only attempt.</p>` +
        c.questions
          .map(
            (q, i) =>
              `<fieldset class="question"><legend>${i + 1}. ${esc(q.prompt)}</legend>${q.options.map((o, j) => `<label class="quiz-option"><input type="radio" name="q${i}" value="${j}" required> ${esc(o)}</label>`).join("")}</fieldset>`,
          )
          .join("");
    else if (a.type === "language")
      content +=
        field(
          "Language",
          "language",
          "text",
          "",
          'required minlength="2" maxlength="80"',
        ) +
        area(
          "Phrase in your language",
          "phrase",
          'required minlength="2" maxlength="2000"',
        ) +
        area(
          "English translation",
          "translation",
          'required minlength="2" maxlength="2000"',
        ) +
        area(
          "Meaning and when to use it",
          "explanation",
          'required minlength="2" maxlength="3000"',
        );
    else
      content +=
        `<p class="modal-note">Play for at least ${c.seconds} seconds at normal speed with this page visible. Then answer the question. Your submission will be reviewed.</p><${a.type === "music" ? "audio" : "video"} class="task-media" controls preload="metadata" src="${esc(c.url)}"></${a.type === "music" ? "audio" : "video"}><div class="media-progress"><span id="play-progress"></span></div><p id="play-time" class="fine">${a.seconds} / ${c.seconds} seconds recorded</p>` +
        area(
          esc(c.question),
          "answer",
          'required minlength="3" maxlength="3000"',
        );
    content +=
      status() +
      '<button class="button full" type="submit">Submit ' +
      (a.type === "quiz" ? "answers" : "for review") +
      ' <span class="arrow" aria-hidden="true"></span></button></form>';
    openModal(kinds[a.type].name, content);
    if (["music", "video"].includes(a.type)) {
      const player = $(".task-media");
      let busy = false;
      const ping = async (final = false) => {
        if (
          busy ||
          (!final && (player.paused || player.ended)) ||
          document.hidden ||
          player.playbackRate !== 1 ||
          player.seeking ||
          player.readyState < 2
        )
          return;
        busy = true;
        try {
          const r = await api("/attempts/" + a.id + "/heartbeat", {});
          $("#play-time").textContent =
            `${r.seconds} / ${r.required} seconds recorded`;
          $("#play-progress").style.width =
            (r.seconds / r.required) * 100 + "%";
        } catch (e) {
          toast(e.message);
        } finally {
          busy = false;
        }
      };
      player.addEventListener("play", () => ping());
      player.addEventListener("ended", () => ping(true));
      timer = setInterval(() => ping(), 3000);
      player.addEventListener("error", () =>
        toast("This media file could not load. Please try again later."),
      );
    }
    bindForm("#task-form", async (data) => {
      const payload =
        a.type === "quiz"
          ? { answers: c.questions.map((_, i) => Number(data["q" + i])) }
          : data;
      const result = await api("/attempts/" + a.id + "/submit", payload);
      closeModal();
      toast(
        result.status === "approved"
          ? "Quiz passed. Your reward is in your wallet."
          : result.status === "pending"
            ? "Submitted. You can track the review in Activity."
            : result.note || "Attempt completed.",
      );
      await render();
    });
  } catch (e) {
    toast(e.message);
  }
}
async function walletPage() {
  const w = await api("/wallet");
  $("#view").innerHTML =
    heading(
      "YOUR MONEY",
      "Wallet & withdrawals.",
      "Your approved rewards, withdrawal requests and saved bank account.",
    ) +
    `<div class="wallet-grid"><section class="balance-feature wallet-balance"><div class="row"><span>Available to withdraw</span>${icon("wallet")}</div><strong class="balance-amount">${money(w.balance)}</strong><p>Minimum withdrawal · ${money(w.minimum)}</p><button class="button light" id="withdraw" ${w.balance < w.minimum ? "disabled" : ""}>Request withdrawal ${icon("arrow")}</button><small>Withdrawal holds of ${money(w.held)} are already excluded.</small></section><section class="bank-preview panel glass"><div class="section-title"><span class="eyebrow">SAVED PAYOUT ACCOUNT</span>${w.bank ? '<span class="pill">Saved</span>' : ""}</div>${bankPreview(w.bank)}<button class="button secondary small" id="edit-bank">${w.bank ? "Edit bank details" : "Add bank account"}</button><p class="fine">Details you provide are reviewed for payout. Account names are not automatically verified with your bank.</p></section></div>
    <div class="withdrawal-guide"><span>${icon("reviews")} Request submitted</span>${icon("arrow")}<span>${icon("account")} Admin review</span>${icon("arrow")}<span>${icon("bank")} Bank transfer</span></div>
    <section class="panel glass"><div class="section-title"><h2>Withdrawal history</h2><span class="period-label">Latest 100 requests</span></div>${table(
      ["Requested", "Amount", "Destination", "Status"],
      w.withdrawals.map((x) => [
        date(x.created),
        `<strong>${money(x.amount)}</strong>`,
        esc(x.bank) +
          "<small>•••• " +
          esc(x.account.slice(-4)) +
          " · " +
          esc(x.account_name) +
          "</small>",
        badge(x.status) + "<small>" + esc(x.note || "") + "</small>",
      ]),
    )}</section><section class="panel glass"><div class="section-title"><h2>Wallet transactions</h2><span class="period-label">Latest 200 entries</span></div>${table(
      ["Date", "Description", "Amount"],
      w.ledger.map((x) => [
        date(x.created),
        esc(x.reason),
        `<strong class="${x.amount > 0 ? "positive" : ""}">${x.amount > 0 ? "+" : ""}${money(x.amount)}</strong>`,
      ]),
    )}</section>`;
  $("#edit-bank").onclick = () => editBank(w.bank);
  $("#withdraw").onclick = () => {
    if (!w.bank) {
      editBank(null);
      return;
    }
    const key = crypto.randomUUID();
    openModal(
      "Request a withdrawal",
      `<p class="modal-note">Available ${money(w.balance)} · Minimum ${money(w.minimum)}</p><div class="destination-review"><span class="eyebrow">CONFIRM YOUR DESTINATION</span><strong>${esc(w.bank.bank)} · ${esc(w.bank.account)}</strong><p>${esc(w.bank.account_name)}</p></div><form id="withdraw-form">${field("Amount (₦)", "amount", "number", "", `required min="${w.minimum / 100}" max="${w.balance / 100}" step="0.01"`)}<label class="check-field"><input type="checkbox" required> I have checked the bank details above.</label><p class="fine">Your request is reviewed before an administrator makes the transfer.</p>${status()}<button class="button full" type="submit">Confirm withdrawal request</button></form>`,
    );
    bindForm("#withdraw-form", async (data) => {
      await api("/withdrawals", {
        amount: naira(data.amount),
        key,
        use_saved: true,
        bank_version: w.bank.version,
      });
      closeModal();
      toast("Withdrawal requested. Your funds are reserved.");
      await walletPage();
    });
  };
}
function editBank(bank) {
  openModal(
    bank ? "Edit bank account" : "Add bank account",
    `<p class="modal-note">Save an account in your own name. These details will be used for future withdrawal requests.</p><form id="bank-form">${field("Bank name", "bank", "text", bank?.bank || "", 'required minlength="2" maxlength="100" autocomplete="off"')}${field("Account number", "account", "text", bank?.account || "", 'required pattern="[0-9]{10}" inputmode="numeric" maxlength="10" autocomplete="off"')}${field("Account holder name", "account_name", "text", bank?.account_name || "", 'required minlength="3" maxlength="150"')}${field("Confirm your TUNEVA password", "password", "password", "", 'required maxlength="128" autocomplete="current-password"')}<p class="fine">Changes apply to future requests. Existing withdrawals keep their original bank details.</p>${status()}<button class="button full" type="submit">Save bank account</button></form>`,
  );
  bindForm("#bank-form", async (data) => {
    await api("/wallet/bank", { ...data, version: bank?.version || null });
    closeModal();
    toast("Your bank account is saved.");
    await walletPage();
  });
}
function table(headers, rows) {
  return rows.length
    ? `<div class="table-wrap"><table class="table"><thead><tr>${headers.map((h) => `<th scope="col">${h}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => "<tr>" + row.map((v) => "<td>" + v + "</td>").join("") + "</tr>").join("")}</tbody></table></div>`
    : '<div class="empty">Nothing here yet.</div>';
}
async function activityPage() {
  const rows = await api("/activity");
  $("#view").innerHTML =
    heading(
      "EVERY CONTRIBUTION COUNTS",
      "Your activity, <em>at a glance.</em>",
      "Follow submissions from started to reviewed.",
    ) +
    `<section class="panel glass">${table(
      ["Task", "Submitted", "Reward", "Status", "Review note"],
      rows.map((a) => [
        "<strong>" +
          esc(a.title) +
          "</strong><small>" +
          kinds[a.type].name +
          "</small>",
        date(a.created),
        money(a.reward),
        badge(a.status),
        esc(a.note || "—"),
      ]),
    )}</section>`;
}
function goToSquad(checkout) {
  const url = new URL(checkout.checkout_url);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    !(url.hostname === "squadco.com" || url.hostname.endsWith(".squadco.com"))
  )
    throw Error("Unexpected checkout address. Please contact support.");
  location.assign(url.href);
}
const checkedPaymentReturns = new Set();
async function verifyPayment(ref) {
  await api("/payments/" + encodeURIComponent(ref) + "/verify", {});
  me = await api("/me");
  toast(me.user.plan === "max" ? "Payment confirmed. Your account is now Max." : "Payment verified. Your plan is active.");
  await render();
}
let squadCheckoutLocked = false;
function showSquadPaymentNotice(onContinue) {
  // Always show this notice before any Squad checkout (activation or Max upgrade).
  closeModal();
  const html = `
    <div class="dialog-heading">
      <h2>IMPORTANT PAYMENT NOTICE</h2>
      <button class="close" aria-label="Close dialog" type="button">×</button>
    </div>
    <div class="modal-note" style="line-height:1.7">
      <p style="font-size:22px;margin:0 0 12px" aria-hidden="true">⚠️</p>
      <p><strong>Dear TUNEVA Member,</strong></p>
      <p>We are currently experiencing payment restrictions with <strong>OPay</strong>. Some users may encounter security warnings or failed transactions when making payments to TUNEVA.</p>
      <p><strong>What should you do?</strong><br>
      If you are using OPay, we recommend using <strong>another bank account</strong> to complete your payment through Squad.</p>
      <p><strong>TUNEVA CONNECT</strong> remains our official payment connection channel through Squad.</p>
      <p>Please verify payment details before proceeding.</p>
      <p>We apologise for the inconvenience and appreciate your understanding.</p>
      <p style="margin-bottom:0"><strong>TUNEVA TEAM</strong></p>
    </div>
    <div class="actions dialog-footer" style="margin-top:20px;display:flex;gap:10px;flex-wrap:wrap;justify-content:flex-end">
      <button type="button" class="button secondary" id="squad-payment-cancel">Cancel Payment</button>
      <button type="button" class="button" id="squad-payment-continue">Proceed to pay</button>
    </div>`;
  $("#modal-content").innerHTML = html;
  const closeBtn = $(".close", modal);
  if (closeBtn) closeBtn.onclick = closeModal;
  const cancelBtn = $("#squad-payment-cancel");
  const continueBtn = $("#squad-payment-continue");
  if (cancelBtn) {
    cancelBtn.onclick = () => {
      closeModal();
    };
  }
  if (continueBtn) {
    continueBtn.onclick = async () => {
      if (squadCheckoutLocked) return;
      squadCheckoutLocked = true;
      continueBtn.disabled = true;
      cancelBtn && (cancelBtn.disabled = true);
      closeModal();
      try {
        await onContinue();
      } finally {
        squadCheckoutLocked = false;
      }
    };
  }
  if (typeof modal.showModal === "function") modal.showModal();
  else modal.setAttribute("open", "");
}
async function beginMaxUpgrade() {
  showSquadPaymentNotice(async () => {
    try {
      const checkout = await api("/payments/max-upgrade/create", {});
      goToSquad(checkout);
    } catch (error) {
      toast(error.message || "Could not start the Max upgrade. Please try again.");
    }
  });
}
async function accountPage() {
  const returnRef = new URL(location.href).searchParams.get("payment_ref");
  if (
    returnRef &&
    /^PAY[a-f0-9]{32}$/.test(returnRef) &&
    !checkedPaymentReturns.has(returnRef)
  ) {
    checkedPaymentReturns.add(returnRef);
    try {
      await api("/payments/" + encodeURIComponent(returnRef) + "/verify", {});
      me = await api("/me");
      const clean = new URL(location.href);
      clean.searchParams.delete("payment_ref");
      history.replaceState(
        null,
        "",
        clean.pathname + clean.search + clean.hash,
      );
      toast(me.user.plan === "max" ? "Payment confirmed. Your account is now Max." : "Payment verified. Your plan is active.");
    } catch (error) {
      toast(error.message + " Use Check existing payment if you have paid.");
    }
  }
  const pending = await api("/payments/pending");
  const pendingUpgrade = me.user.active && me.user.plan === "pro"
    ? await api("/payments/max-upgrade/pending")
    : null;
  $("#view").innerHTML =
    heading(
      "MAKE YOURSELF AT HOME",
      me.user.active && me.user.verified
        ? "Your <em>account.</em>"
        : "Activate your <em>account.</em>",
      me.user.active && me.user.verified
        ? "Manage your plan and account access."
        : "Verify your email and complete your plan payment to unlock your workspace.",
    ) +
    `<div class="wallet-grid"><section class="panel glass"><div class="row"><h2>${esc(me.user.name)}</h2><span class="avatar">${esc(initials(me.user.name))}</span></div><p class="subtle">${esc(me.user.email)}<br>${esc(me.user.phone)}</p><div class="mini-item"><strong>Email verification</strong>${badge(me.user.verified ? "approved" : "pending")}</div><div class="mini-item"><strong>${esc(config.plans[me.user.plan].name)}</strong>${badge(me.user.active ? "active" : "pending")}</div>${!me.user.verified ? '<button class="button secondary full" id="resend">Resend verification email</button>' : ""}<div class="actions dialog-footer"><button class="button secondary small" id="change-password">Change password</button><button class="button secondary small" id="logout-others">Sign out other devices</button><button class="button secondary small" id="logout">Sign out</button></div></section><section class="panel glass"><span class="eyebrow">YOUR MEMBERSHIP</span><h2>${esc(config.plans[me.user.plan].name)}</h2><p class="plan-price">${money(config.plans[me.user.plan].price)} <small>activation</small></p><p class="subtle">${me.user.active ? "Your membership payment is confirmed. Complete email verification to access tasks if you have not already done so." : "Activate your membership to begin eligible tasks. Payment activates access; task rewards depend on available work and successful completion."}</p>${me.user.active ? (me.user.verified ? '<a class="button" href="#tasks">Explore tasks <span class="arrow" aria-hidden="true"></span></a>' : '<p class="notice">Payment confirmed. Verify your email to unlock your workspace.</p>') : config.demo ? '<button class="button" id="demo-activate">Activate demo plan</button>' : `${!isNigeriaUser(me.user) ? '<div id="manual-pay-box"></div>' : ""}${config.paymentReady ? `<button class="button" id="pay" ${!me.user.verified ? "disabled" : ""}>${pending ? "Continue Squad payment" : "Pay with Squad"} <span class="arrow" aria-hidden="true"></span></button>` : ""}${!me.user.verified ? '<p class="fine">Verify your email before submitting payment.</p>' : ""}`}${me.user.active && me.user.verified && me.user.plan === "pro" ? `<div class="upgrade-panel" style="margin-top:22px;padding-top:18px;border-top:1px solid var(--line)"><span class="eyebrow">AVAILABLE UPGRADE</span><h3>Upgrade to Max</h3><p class="subtle">One-time upgrade fee: <strong>₦6,000</strong>. Your account automatically becomes Max after Squad confirms payment.</p><button class="button full" id="upgrade-max-account" ${!config.paymentReady ? "disabled" : ""}>${pendingUpgrade ? "Continue Max upgrade payment" : "Upgrade to Max · ₦6,000"}</button>${pendingUpgrade ? `<p class="fine">Pending reference: ${esc(pendingUpgrade.reference)}</p><button id="check-upgrade-payment" class="button secondary small">Check existing upgrade payment</button>` : ""}${!config.paymentReady ? '<p class="fine">Squad payments are temporarily unavailable.</p>' : ""}</div>` : ""}<p class="error" id="payment-message" role="status"></p>${pending ? `<p class="fine">Payment reference: ${esc(pending.reference)}</p><button id="check-payment" class="button secondary small">Check existing payment</button>${(pending.earlierReferences || []).map((ref) => `<p class="fine">Earlier reference: ${esc(ref)}</p><button type="button" class="button secondary small" data-earlier-payment="${esc(ref)}">Check earlier payment</button>`).join("")}` : ""}</section></div>`;
  $("#change-password").onclick = () => {
    openModal(
      "Change your password",
      `<p class="modal-note">Changing your password signs you out on all devices.</p><form id="password-form">${field("Current password", "currentPassword", "password", "", 'required autocomplete="current-password" maxlength="128"')}${field("New password", "password", "password", "", 'required autocomplete="new-password" minlength="12" maxlength="128"')}${field("Confirm new password", "confirmPassword", "password", "", 'required autocomplete="new-password" minlength="12" maxlength="128"')}${status()}<button class="button full" type="submit">Update password</button></form>`,
    );
    bindForm("#password-form", async (data) => {
      if (data.password !== data.confirmPassword)
        throw Error("Your new passwords do not match.");
      await api("/auth/password", {
        currentPassword: data.currentPassword,
        password: data.password,
      });
      closeModal();
      me = null;
      location.hash = "login";
      toast("Password updated. Sign in again.");
    });
  };
  $("#logout-others").onclick = async () => {
    try {
      await api("/auth/logout-others", {});
      toast("Other devices have been signed out.");
    } catch (e) {
      toast(e.message);
    }
  };
  $("#logout").onclick = async () => {
    try {
      await api("/auth/logout", {});
      me = null;
      location.hash = "login";
    } catch (e) {
      toast(e.message);
    }
  };

  // Manual bank payment instructions + receipt upload
  // Manual bank payment is for non-Nigeria only. Nigeria uses Squad.
  if ($("#manual-pay-box") && me.user.verified && !me.user.active && !isNigeriaUser(me.user)) {
    (async () => {
      try {
        const inst = await api("/payment-instructions");
        const subs = await api("/payment-submissions");
        const latest = (subs.submissions || [])[0];
        let body = `<div class="notice" style="margin-bottom:14px"><strong>Pay into the official ${esc(inst.country)} account</strong><br>
          Amount due: <strong>${money(inst.amount, inst.currency)}</strong> (${esc(inst.plan.toUpperCase())})<br>
          Bank / provider: <strong>${esc(inst.payment.bank || "—")}</strong><br>
          Account name: <strong>${esc(inst.payment.account_name || "—")}</strong><br>
          Account number: <strong>${esc(inst.payment.account_number || "—")}</strong><br>
          ${inst.instructions ? `<span class="fine">${esc(inst.instructions)}</span>` : ""}
        </div>`;
        if (latest && latest.status === "pending") {
          body += `<p class="notice success">Payment submitted ${date(latest.created)}. Status: <strong>pending verification</strong>. Reference: ${esc(latest.payment_reference || "—")}</p>`;
        } else if (latest && latest.status === "declined") {
          body += `<p class="notice error">Last submission declined. ${esc(latest.admin_note || "")} You may submit again.</p>`;
        }
        if (!latest || latest.status === "declined") {
          body += `<form id="manual-pay-form">
            <label class="field"><span>Payment reference / transaction ID</span>
              <input name="payment_reference" required minlength="2" maxlength="120" placeholder="Bank or wallet reference">
            </label>
            <label class="field"><span>Upload receipt (JPG, PNG, WebP or PDF · max 2 MB)</span>
              <input id="receipt-file" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" required>
            </label>
            <button class="button full" type="submit">Submit payment for verification</button>
            <p class="fine">An administrator will review your receipt. Your account activates only after approval.</p>
          </form>`;
        }
        $("#manual-pay-box").innerHTML = body;
        if ($("#manual-pay-form")) {
          $("#manual-pay-form").onsubmit = async (e) => {
            e.preventDefault();
            const file = $("#receipt-file").files?.[0];
            if (!file) return toast("Choose a receipt file");
            if (file.size > 2 * 1024 * 1024) return toast("Receipt must be 2 MB or smaller");
            const reader = new FileReader();
            reader.onload = async () => {
              try {
                await api("/payment-submissions", {
                  payment_reference: e.target.payment_reference.value.trim(),
                  receipt: { name: file.name, type: file.type, data: reader.result },
                });
                toast("Payment submitted for verification");
                await accountPage();
              } catch (err) {
                toast(err.message);
              }
            };
            reader.readAsDataURL(file);
          };
        }
      } catch (err) {
        $("#manual-pay-box").innerHTML = `<p class="fine">${esc(err.message)}</p>`;
      }
    })();
  }

  if ($("#resend"))
    $("#resend").onclick = async () => {
      try {
        await api("/auth/resend", {});
        toast(
          "Verification email requested. Check your inbox and spam folder.",
        );
      } catch (e) {
        toast(e.message);
      }
    };
  if ($("#demo-activate"))
    $("#demo-activate").onclick = async () => {
      await api("/demo/activate", {});
      await render();
    };
  if ($("#upgrade-max-account"))
    $("#upgrade-max-account").onclick = beginMaxUpgrade;
  if ($("#check-upgrade-payment"))
    $("#check-upgrade-payment").onclick = async () => {
      try {
        await verifyPayment(pendingUpgrade.reference);
      } catch (error) {
        $("#payment-message").textContent = error.message;
      }
    };
  if ($("#check-payment"))
    $("#check-payment").onclick = async () => {
      try {
        await verifyPayment(pending.reference);
      } catch (e) {
        $("#payment-message").textContent = e.message;
      }
    };
  $$("[data-earlier-payment]").forEach((button) => {
    button.onclick = async () => {
      button.disabled = true;
      try {
        await verifyPayment(button.dataset.earlierPayment);
      } catch (error) {
        $("#payment-message").textContent = error.message;
        button.disabled = false;
      }
    };
  });
  if ($("#pay"))
    $("#pay").onclick = (event) => {
      event.preventDefault();
      event.stopPropagation();
      showSquadPaymentNotice(async () => {
      const button = $("#pay");
      if (!button) return;
      button.disabled = true;
      try {
        const checkout = await api("/payments/create", {});
        if (checkout.busy) {
          throw Error(
            "Your checkout is still being prepared. Wait a moment, then continue payment.",
          );
        }
        if (checkout.needsReplacement) {
          button.disabled = false;
          openModal(
            "Your earlier payment",
            `${checkout.renewalDue ? "<p>Your checkout was opened at least 20 hours ago. If you have not paid, you can request fresh payment details.</p>" : "<p>Your earlier checkout is unavailable.</p>"}<p><strong>Already paid or debited?</strong> Close this message and select Check existing payment. Do not pay again.</p><p>Otherwise, open a new checkout and use only its payment details. Your earlier reference remains available for verification.</p><p class="error" id="replacement-error" role="status"></p><button type="button" class="button full" id="replace-checkout">I haven't paid — open new checkout</button>`,
          );
          $("#replace-checkout").onclick = async () => {
            const replaceButton = $("#replace-checkout");
            replaceButton.disabled = true;
            try {
              const next = await api("/payments/create", {
                replacePending: true,
                reference: checkout.transaction_ref,
              });
              if (!next.checkout_url)
                throw Error(
                  "Checkout is not ready. Close this message and check your existing payment.",
                );
              goToSquad(next);
            } catch (error) {
              $("#replacement-error").textContent = error.message;
              replaceButton.disabled = false;
            }
          };
          return;
        }
        goToSquad(checkout);
      } catch (e) {
        $("#payment-message").textContent = e.message;
        button.disabled = false;
      }
      });
    };


}
async function authPage(mode, detail) {
  const signup = mode === "signup",
    forgot = mode === "forgot",
    reset = mode === "reset",
    verify = mode === "verify";
  if (verify) {
    let emailHint = "";
    try {
      me = await api("/me");
      emailHint = me?.user?.email || "";
    } catch {}
    $("#app").innerHTML =
      `<div class="auth-wrap"><section class="auth-card glass" style="max-width:420px;margin:0 auto;text-align:center">
        <div style="width:56px;height:56px;margin:0 auto 16px;border-radius:14px;background:linear-gradient(135deg,#6d28d9,#8b5cf6);display:flex;align-items:center;justify-content:center;color:#fff;font-weight:800;font-size:20px">T</div>
        <h2 style="margin-bottom:8px">Verify Your Email Address</h2>
        <p class="subtle" style="line-height:1.6">${emailHint ? `You logged in as <strong>${esc(emailHint)}</strong>. ` : ""}Check your inbox for the 6-digit verification code. Also check spam if you do not see it.</p>
        <form id="verify-code-form" style="text-align:left;margin-top:22px">
          <label class="field"><span>Verification Code</span>
            <input name="code" type="text" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required placeholder="Enter your code" autocomplete="one-time-code" style="letter-spacing:0.2em;font-size:18px;text-align:center">
          </label>
          <button class="button full" type="submit">Verify</button>
        </form>
        <p class="error" id="verify-result" style="margin-top:12px"></p>
        <p class="fine" style="margin-top:18px">Expired code? <button type="button" class="text-link" id="resend-code" style="background:none;border:0;color:inherit;cursor:pointer;text-decoration:underline;padding:0">Resend Code</button></p>
        <p class="fine" style="margin-top:10px">You must verify this email before continuing to your account.</p>
      </section></div>`;
    bindForm("#verify-code-form", async (data) => {
      try {
        const payload = { code: String(data.code || "").trim() };
        if (detail && detail.length > 10) payload.token = detail;
        await api("/auth/verify", payload);
        toast("Your email is verified.");
        location.hash = "account";
      } catch (e) {
        $("#verify-result").textContent = e.message;
        throw e;
      }
    });
    if ($("#resend-code")) {
      $("#resend-code").onclick = async () => {
        try {
          await api("/auth/resend", {});
          toast("A new code was sent to your email");
        } catch (e) {
          toast(e.message);
        }
      };
    }
    if (detail && detail.length > 20) {
      try {
        await api("/auth/verify", { token: detail });
        toast("Your email is verified.");
        location.hash = "account";
        return;
      } catch {}
    }
    return;
  }
  if (signup && config.registrationOpen === false) {
    $("#app").innerHTML =
      `<div class="auth-wrap"><section class="auth-card glass"><a class="brand" href="/">tuneva.</a><h2>Registration opens soon.</h2><p>We’re getting everything ready. Please check back soon.</p><a class="button" href="#login">Sign in</a></section></div>`;
    return;
  }
  const title = signup
    ? "Your next chapter starts here."
    : forgot
      ? "Let’s get you back in."
      : reset
        ? "Choose a new password."
        : "Good to see you again.";
  $("#app").innerHTML =
    `<div class="auth-wrap"><section class="auth-copy"><a class="brand" href="/">TUNEVA<span class="brand-period">.</span></a><span class="eyebrow">YOUR EVERYDAY POTENTIAL</span><h1>A little curiosity.<br>A world of<br><em>possibility.</em></h1><p>Join a community that makes room<br>for your knowledge, language and perspective.</p><div class="auth-proof"><span>BUILT AROUND REAL CONTRIBUTIONS</span><strong>Knowledge has value.<br>Good work deserves recognition.</strong><p>Explore funded tasks, track approved rewards and manage your membership in one clear workspace.</p><div class="auth-proof-rule"><i></i><i></i><i></i></div></div></section><section class="auth-card glass"><h2>${title}</h2><p>${signup ? "Create your account and choose your starting point." : forgot ? "Enter your email to request a password reset link." : reset ? "Use a unique password with at least 12 characters." : "Sign in to your TUNEVA workspace."}</p><form id="auth-form">${signup ? field("Full name", "name", "text", "", 'required autocomplete="name" minlength="2" maxlength="100"') : ""}${!reset ? field("Email address", "email", "email", "", 'required autocomplete="email" maxlength="254"') : ""}${signup ? field("Phone number", "phone", "tel", "", 'required autocomplete="tel" minlength="7" maxlength="24"') : ""}${signup ? `<label class="field"><span>Country</span><select name="country" id="signup-country" required>${(config.countries || [{code:"NG",name:"Nigeria",currency:"NGN"}]).map(c => `<option value="${esc(c.code)}">${esc(c.name)} (${esc(c.currency)})</option>`).join("")}</select><p class="fine">Your account currency is set by country and cannot be changed later.</p></label>` : ""}${!forgot ? field("Password", "password", "password", "", 'required minlength="12" maxlength="128" autocomplete="' + (signup || reset ? "new-password" : "current-password") + '"') : ""}${signup ? `<div class="field plan-chooser"><span>Choose your plan</span><button type="button" class="button secondary full" id="plan-toggle" style="margin-top:8px">Select a membership plan</button><div id="plan-options" style="display:none;margin-top:14px;gap:12px;flex-direction:column"><label class="plan-card" style="display:flex;align-items:center;gap:12px;padding:14px 16px;border:1px solid #e5e0f0;border-radius:14px;cursor:pointer"><input type="radio" name="plan" value="pro" ${detail === "pro" ? "checked" : ""} required style="accent-color:#6d28d9"><div><strong>Pro</strong> · ₦9,000 activation</div></label><label class="plan-card recommended" style="display:flex;align-items:center;gap:12px;padding:14px 16px;border:2px solid #6d28d9;border-radius:14px;cursor:pointer;background:#f8f5ff;position:relative"><input type="radio" name="plan" value="max" ${detail === "max" || !detail ? "checked" : ""} required style="accent-color:#6d28d9"><div><span style="font-size:11px;font-weight:700;color:#6d28d9;text-transform:uppercase;letter-spacing:.04em">Recommended</span><br><strong>Max</strong> · ₦14,000 activation</div></label></div><p class="fine">Membership provides access to eligible funded tasks. Rewards vary by task; completing signup does not generate earnings.</p></div>` : ""}
${status()}<button type="submit" class="button">${signup ? 'Create account <span class="arrow" aria-hidden="true"></span>' : forgot ? "Send reset link" : reset ? "Update password" : 'Sign in <span class="arrow" aria-hidden="true"></span>'}</button></form><p class="auth-bottom">${signup ? 'Already a member? <a href="#login">Sign in</a>' : forgot || reset ? '<a href="#login">Back to sign in</a>' : 'New here? <a href="#signup">Create an account</a><br><br><a href="#forgot">Forgot your password?</a>'}</p>${config.demo && !signup && !forgot && !reset ? '<div class="demo-accounts">Try the demo · no real payments or money.<br><button data-demo="member">Use member account</button> · <button data-demo="admin">Use admin account</button><br>Password: TunevaDemo2026!</div>' : ""}</section></div>`;
  for (const b of $$("[data-demo]"))
    b.onclick = () => {
      $("[name=email]").value = b.dataset.demo + "@tuneva.demo";
      $("[name=password]").value = "TunevaDemo2026!";
    };
  const planToggle = $("#plan-toggle");
  const planOptions = $("#plan-options");
  if (planToggle && planOptions) {
    planToggle.onclick = () => {
      planOptions.style.display = planOptions.style.display === "none" ? "flex" : "none";
      planToggle.textContent = planOptions.style.display === "none" ? "Select a membership plan" : "Hide plans";
    };
  }
  bindForm("#auth-form", async (data) => {
    let referral_code = null;
    if (signup) {
      try {
        // Support clean /signup?ref=NAME links and legacy hash-based links.
        const hashQuery = location.hash.includes("?")
          ? location.hash.slice(location.hash.indexOf("?") + 1)
          : "";
        const params = new URLSearchParams(location.search);
        const hashParams = new URLSearchParams(hashQuery);
        const referralParam = params.get("ref") || hashParams.get("ref");
        referral_code = referralParam || localStorage.getItem("tuneva_ref") || null;
        if (referralParam) localStorage.setItem("tuneva_ref", referralParam);
      } catch {}
    }
    const result = await api("/auth/" + mode, {
      ...data,
      ...(reset ? { token: detail } : {}),
      ...(signup && referral_code ? { referral_code } : {}),
    });
    if (forgot) {
      $(".form-status").textContent = result.message;
      return;
    }
    if (reset) {
      toast("Password updated. Sign in with your new password.");
      location.hash = "login";
      return;
    }
    if (signup && !result.emailSent && !config.demo)
      toast("Account created, but the email was not sent. Use Resend Code on the verification screen.");
    if (!signup && result.verificationEmailSent)
      toast("A fresh verification code has been sent to your email.");
    if (signup) localStorage.removeItem("tuneva_ref");
    // Registration and sign-in both pass through email verification before
    // the member workspace can be opened.
    const current = await api("/me");
    if (current?.user?.role !== "admin" && !current?.user?.verified) {
      location.hash = "verify";
      return;
    }
    location.hash = "dashboard";
  });
}
function adminTabs(section) {
  return `<div class="filter-bar admin-tabs">${["overview", "tasks", "reviews", "withdrawals", "payments", "members", "broadcast", "system", "audit"].map((k) => `<a class="filter ${section === k ? "active" : ""}" href="#admin/${k}">${k[0].toUpperCase() + k.slice(1)}</a>`).join("")}</div>`;
}
async function adminPage(section = "overview") {
  if (me.user.role !== "admin") {
    location.hash = "dashboard";
    return;
  }
  $("#view").innerHTML =
    heading(
      "MANAGEMENT CONSOLE",
      section === "overview"
        ? "Your platform, at a glance."
        : esc(adminSections.find((x) => x[0] === section)?.[2] || "Overview") +
            ".",
      section === "overview"
        ? "A clear view of your members, commitments and next decisions."
        : "Manage your platform with every action accounted for.",
    ) +
    adminTabs(section) +
    '<div id="admin-content"></div>';
  const root = $("#admin-content");
  if (section === "overview") {
    const o = await api("/admin/overview");
    const b = o.budgets,
      remaining = Math.max(0, b.allocated - b.reserved - b.spent);
    const published =
      o.taskCounts.find((t) => t.status === "published")?.n || 0;
    root.innerHTML = `<div class="overview-metrics admin-metrics">${stat("Registered members", o.members, `${o.activeMembers} active and unrestricted`, icon("members"))}${stat("Confirmed receipts", money(o.confirmedReceipts), "All confirmed membership payments", icon("wallet"))}${stat("Review queue", o.pending, "Task submissions awaiting a decision", icon("reviews"))}${stat("Withdrawal queue", o.withdrawalQueue, money(o.held) + " reserved for payout", icon("bank"))}</div>
    <div class="workspace-grid"><div class="primary-column"><section class="panel glass chart-panel"><div class="section-title"><div><span class="eyebrow">PAYMENT ACTIVITY</span><h2>Confirmed receipts</h2></div><span class="period-label">Last 7 days</span></div>${weekChart(o.recentReceipts, "Receipts")}<p class="fine">Grouped by payment creation date. Receipts are not profit or a bank balance.</p></section>
    <section class="panel glass"><div class="section-title"><div><span class="eyebrow">YOUR COMMUNITY</span><h2>Newest members</h2></div><a class="text-link" href="#admin/members">Manage members ${icon("arrow")}</a></div>${table(
      ["Member", "Plan", "Joined", "Access"],
      o.recentMembers.map((u) => [
        `<div class="person-cell"><span class="avatar">${esc(initials(u.name))}</span><div><strong>${esc(u.name)}</strong><small>${esc(u.email)}</small></div></div>`,
        esc(u.plan.toUpperCase()),
        date(u.created),
        badge(u.disabled ? "disabled" : u.active ? "active" : "pending"),
      ]),
    )}</section></div>
    <aside class="secondary-column"><section class="action-center panel glass"><span class="eyebrow">NEEDS YOUR ATTENTION</span><h2>Next decisions</h2><a class="action-row" href="#admin/reviews"><span class="activity-icon">${icon("reviews")}</span><div><strong>Review submissions</strong><small>${o.pending} waiting for review</small></div>${icon("arrow")}</a><a class="action-row" href="#admin/withdrawals"><span class="activity-icon mint">${icon("bank")}</span><div><strong>Manage withdrawals</strong><small>${o.withdrawalQueue} awaiting completion</small></div>${icon("arrow")}</a><a class="action-row" href="#admin/tasks"><span class="activity-icon peach">${icon("tasks")}</span><div><strong>Publish opportunities</strong><small>${published} tasks currently published</small></div>${icon("arrow")}</a></section>
    <section class="panel glass budget-card"><div class="section-title"><span class="eyebrow">TASK BUDGETS</span>${icon("tasks")}</div><strong class="budget-total">${money(b.allocated)}</strong><p class="fine">Total allocated across all tasks</p><meter min="0" max="${Math.max(b.allocated, 1)}" value="${b.reserved + b.spent}" aria-label="Committed and spent task budget"></meter><dl class="finance-breakdown"><div><dt>Uncommitted</dt><dd>${money(remaining)}</dd></div><div><dt>Reserved for tasks</dt><dd>${money(b.reserved)}</dd></div><div><dt>Rewards credited</dt><dd>${money(b.spent)}</dd></div></dl><a href="#admin/tasks" class="button secondary full small">Manage budgets ${icon("arrow")}</a><p class="fine">Budget allocations do not represent money held in a bank account.</p></section>
    <section class="commitment-card"><span class="eyebrow">MEMBER COMMITMENTS</span><div class="row"><span>Available wallets</span><strong>${money(o.liability)}</strong></div><div class="row"><span>Withdrawal holds</span><strong>${money(o.held)}</strong></div><p>Keep both amounts covered when planning payouts.</p></section></aside></div>`;
  } else if (section === "tasks") {
    const tasks = await api("/admin/tasks");
    root.innerHTML = `<div class="section-title"><h2>Your task library</h2><button class="button small" id="create-task">＋ Create task</button></div><section class="panel glass">${table(
      ["Task", "Pro / Max reward", "Budget / available", "Status", "Manage"],
      tasks.map((t) => [
        "<strong>" +
          esc(t.title) +
          "</strong><small>" +
          kinds[t.type].name +
          " · " +
          esc(t.sponsor) +
          "</small>",
        money(t.pro_reward) + " / " + money(t.max_reward),
        money(t.budget) +
          "<small>" +
          money(t.budget - t.spent - t.reserved) +
          " available</small>",
        badge(t.status),
        `<div class="actions"><button class="button secondary" data-task-action="${t.status === "published" ? "pause" : "publish"}" data-id="${t.id}">${t.status === "published" ? "Pause" : "Publish"}</button><button class="button secondary" data-task-action="rewards" data-id="${t.id}">Rewards</button><button class="button secondary" data-task-action="fund" data-id="${t.id}">Add budget</button></div>`,
      ]),
    )}</section><p class="fine">Zero reward excludes that plan. Changes to rewards apply only to new starts. Started tasks keep their reserved amount. A published task permits one attempt per member; create a new task for a fresh round.</p>`;
    $("#create-task").onclick = createTaskModal;
    for (const b of $$("[data-task-action]"))
      b.onclick = () => {
        const t = tasks.find((t) => t.id === b.dataset.id),
          action = b.dataset.taskAction;
        if (action === "pause" || action === "publish") {
          api("/admin/tasks/" + t.id, { action })
            .then(() => adminPage("tasks"))
            .catch((e) => toast(e.message));
          return;
        }
        openModal(
          action === "fund" ? "Add task budget" : "Update task rewards",
          `<p class="modal-note">${esc(t.title)}. ${action === "fund" ? "Record money allocated from your available funding." : "Existing reservations keep their original reward."}</p><form id="task-edit">${action === "fund" ? field("Additional budget (₦)", "amount", "number", "", 'required min="0.01" step="0.01"') + field("Funding reference / note", "note", "text", "", 'required minlength="3" maxlength="300"') : field("Pro reward (₦; zero excludes Pro)", "pro_reward", "number", t.pro_reward / 100, 'required min="0" step="0.01"') + field("Max reward (₦; zero excludes Max)", "max_reward", "number", t.max_reward / 100, 'required min="0" step="0.01"')}${status()}<button class="button full" type="submit">Save changes</button></form>`,
        );
        bindForm("#task-edit", async (data) => {
          await api("/admin/tasks/" + t.id, {
            ...data,
            action,
            ...(action === "fund"
              ? { amount: naira(data.amount) }
              : {
                  pro_reward: naira(data.pro_reward),
                  max_reward: naira(data.max_reward),
                }),
          });
          closeModal();
          await adminPage("tasks");
        });
      };
  } else if (section === "reviews") {
    const rows = await api("/admin/reviews");
    root.innerHTML =
      rows
        .map((a) => {
          const submission = JSON.parse(a.submission);
          return `<article class="review-card glass"><div class="row"><div><h3>${esc(a.title)}</h3><p class="fine">${esc(a.name)} · ${esc(a.email)} · ${date(a.created)}</p></div><span class="pill purple">${money(a.reward)} reserved</span></div><div class="submission-data">${Object.entries(
            submission,
          )
            .map(
              ([k, v]) => `<div><span>${esc(k)}</span><p>${esc(v)}</p></div>`,
            )
            .join(
              "",
            )}</div><div class="actions"><button class="button small" data-review="${a.id}" data-approve="true">Approve reward</button><button class="button danger small" data-review="${a.id}" data-approve="false">Reject submission</button></div></article>`;
        })
        .join("") ||
      '<section class="glass empty">You’re all caught up. New submissions will appear here.</section>';
    for (const b of $$("[data-review]"))
      b.onclick = () => {
        const approve = b.dataset.approve === "true";
        decisionModal(
          approve ? "Approve this reward?" : "Reject this submission?",
          `Your note will be visible to the member. ${approve ? "Approval credits the reserved reward once." : "Rejection releases the reservation back to the task budget."}`,
          async (data) => {
            await api("/admin/reviews/" + b.dataset.review, {
              approve,
              ...data,
            });
            await adminPage("reviews");
          },
        );
      };
  } else if (section === "withdrawals") {
    const rows = await api("/admin/withdrawals");
    root.innerHTML =
      '<div class="notice">Approving reserves the request for payment. Make the bank transfer separately, then record its unique bank reference using “Mark transferred”. This application does not send bank transfers.</div>' +
      `<section class="panel glass">${table(
        ["Member", "Amount", "Bank details", "Status", "Action"],
        rows.map((w) => [
          "<strong>" +
            esc(w.name) +
            "</strong><small>" +
            esc(w.email) +
            "</small>",
          money(w.amount),
          esc(w.bank) +
            "<small>" +
            esc(w.account) +
            "<br>" +
            esc(w.account_name) +
            "</small>",
          badge(w.status) +
            "<small>" +
            esc(w.transfer_ref || w.note || "") +
            "</small>",
          w.status === "pending"
            ? `<div class="actions"><button class="button secondary" data-payout="${w.id}" data-action="approve">Approve</button><button class="button danger" data-payout="${w.id}" data-action="reject">Reject</button></div>`
            : w.status === "approved"
              ? `<button class="button secondary" data-payout="${w.id}" data-action="paid">Mark transferred</button>`
              : "—",
        ]),
      )}</section>`;
    for (const b of $$("[data-payout]"))
      b.onclick = () =>
        decisionModal(
          b.dataset.action === "paid"
            ? "Record completed bank transfer"
            : "Confirm withdrawal decision",
          b.dataset.action === "paid"
            ? "Only continue after the transfer has succeeded in your bank. Enter the unique bank transaction reference."
            : "Approval does not transfer money. Rejection returns the reserved amount to the member’s available balance.",
          async (data) => {
            await api("/admin/withdrawals/" + b.dataset.payout, {
              action: b.dataset.action,
              ...data,
            });
            await adminPage("withdrawals");
          },
          b.dataset.action === "paid",
        );

  } else if (section === "verify-payments") {
    const st = new URLSearchParams(location.hash.split("?")[1] || "");
    const status = st.get("status") || "pending";
    const data = await api("/admin/payment-submissions?status=" + encodeURIComponent(status));
    const rows = data.submissions || [];
    root.innerHTML = `<section class="panel glass">
      <div class="section-title"><div><span class="eyebrow">MANUAL PAYMENTS</span><h2>Payment verification</h2></div>
        <div class="actions">${["pending","approved","declined"].map(s => `<a class="filter ${status===s?"active":""}" href="#admin/verify-payments?status=${s}">${s}</a>`).join(" ")}</div>
      </div>
      <p class="subtle">Approve only after confirming the receipt matches the user and amount. Approval activates the member account.</p>
      ${rows.length === 0 ? '<p class="subtle">No submissions.</p>' : table(
        ["Member", "Country", "Plan / amount", "Reference", "Status", "Submitted", "Action"],
        rows.map(r => [
          `<strong>${esc(r.name)}</strong><small>${esc(r.email)}</small>`,
          esc(r.country) + " · " + esc(r.currency),
          esc((r.plan||"").toUpperCase()) + "<small>" + money(r.amount, r.currency) + "</small>",
          esc(r.payment_reference || "—"),
          badge(r.status),
          date(r.created),
          r.status === "pending"
            ? `<div class="actions"><button class="button secondary small" data-view-receipt="${r.id}">Receipt</button>
               <button class="button small" data-approve="${r.id}">Approve</button>
               <button class="button secondary small" data-decline="${r.id}">Decline</button></div>`
            : `<span class="fine">${esc(r.admin_note || "")}</span>`,
        ]),
      )}
    </section>`;
    for (const b of $$("[data-view-receipt]"))
      b.onclick = async () => {
        try {
          const rec = await api("/admin/payment-submissions/" + b.dataset.viewReceipt + "/receipt");
          openModal("Payment receipt", `<p class="fine">${esc(rec.name)} · ${esc(rec.type)}</p>${rec.type.startsWith("image/") ? `<img src="${rec.data}" alt="Receipt" style="max-width:100%;border-radius:12px">` : `<a class="button" href="${rec.data}" download="${esc(rec.name)}">Download receipt</a>`}`);
        } catch (e) { toast(e.message); }
      };
    for (const b of $$("[data-approve]"))
      b.onclick = () => decisionModal("Approve payment", "This will activate the member account.", async (data) => {
        await api("/admin/payment-submissions/" + b.dataset.approve, { action: "approve", note: data.note });
        toast("Payment approved — account activated");
        await adminPage("verify-payments");
      });
    for (const b of $$("[data-decline]"))
      b.onclick = () => decisionModal("Decline payment", "The member will stay inactive and can resubmit.", async (data) => {
        await api("/admin/payment-submissions/" + b.dataset.decline, { action: "decline", note: data.note });
        toast("Payment declined");
        await adminPage("verify-payments");
      });
  } else if (section === "countries") {
    const data = await api("/admin/country-settings");
    const countries = data.countries || {};
    root.innerHTML = `<section class="panel glass"><div class="section-title"><span class="eyebrow">CONFIGURATION</span><h2>Countries & payment accounts</h2></div>
      <p class="subtle">Set official bank details and package prices per country. Prices are stored in minor units (e.g. kobo for NGN, pesewas for GHS). XAF uses whole units.</p>
      ${Object.values(countries).map(c => `
        <form class="panel" data-country-form="${c.code}" style="margin-top:16px;padding:16px;border:1px solid var(--line);border-radius:16px">
          <h3>${esc(c.name)} · ${esc(c.currency)}</h3>
          <label class="check-field"><input type="checkbox" name="enabled" ${c.enabled !== false ? "checked" : ""}> Country enabled for registration</label>
          <div class="fields-two">
            ${field("Pro price (minor units)", "pro", "number", c.prices.pro, 'required min="0" step="1"')}
            ${field("Max price (minor units)", "max", "number", c.prices.max, 'required min="0" step="1"')}
          </div>
          <div class="fields-two">
            ${field("Max upgrade price", "max_upgrade", "number", c.prices.max_upgrade, 'min="0" step="1"')}
            ${field("Withdrawal minimum", "withdrawal_min", "number", c.prices.withdrawal_min, 'min="0" step="1"')}
          </div>
          ${field("Bank / payment provider", "bank", "text", c.payment.bank || "", 'maxlength="120"')}
          ${field("Account name", "account_name", "text", c.payment.account_name || "", 'maxlength="120"')}
          ${field("Account number / identifier", "account_number", "text", c.payment.account_number || "", 'maxlength="80"')}
          <label class="field"><span>Payment instructions</span><textarea name="instructions" rows="3" maxlength="2000">${esc(c.payment.instructions || "")}</textarea></label>
          <button class="button" type="submit">Save ${esc(c.code)}</button>
        </form>`).join("")}
    </section>`;
    for (const form of $$("[data-country-form]")) {
      form.onsubmit = async (e) => {
        e.preventDefault();
        const code = form.dataset.countryForm;
        const fd = new FormData(form);
        try {
          await api("/admin/country-settings", {
            country: code,
            enabled: form.querySelector('[name=enabled]').checked,
            prices: {
              pro: Number(fd.get("pro")),
              max: Number(fd.get("max")),
              max_upgrade: Number(fd.get("max_upgrade")),
              withdrawal_min: Number(fd.get("withdrawal_min")),
            },
            payment: {
              bank: fd.get("bank"),
              account_name: fd.get("account_name"),
              account_number: fd.get("account_number"),
              instructions: fd.get("instructions"),
            },
          });
          toast(code + " settings saved");
        } catch (err) { toast(err.message); }
      };
    }
  } else if (section === "subscribers") {
    const data = await api("/admin/email-subscribers");
    const t = data.totals || {};
    root.innerHTML = `<section class="panel glass">
      <div class="section-title"><span class="eyebrow">EMAIL</span><h2>Email subscribers</h2></div>
      <div class="overview-metrics">${stat("Total members", t.total || 0, "Registered members", icon("members"))}${stat("Subscribed", t.subscribed || 0, "Can receive marketing", icon("activity"))}${stat("Unsubscribed", t.unsubscribed || 0, "Excluded from broadcasts", icon("activity"))}</div>
      ${table(["Name", "Email", "Country", "Status", "Joined"],
        (data.users || []).map(u => [
          esc(u.name),
          esc(u.email),
          esc(u.country || "NG"),
          u.marketing_opt_in === 0 ? badge("disabled") : badge("active"),
          date(u.created),
        ]))}
      <p class="fine">Unsubscribed users are excluded from marketing broadcasts but still receive transactional emails (verification, payment status, password reset).</p>
    </section>`;
  } else if (section === "members") {
    const rows = await api("/admin/members");
    root.innerHTML = `<section class="panel glass">${table(
      ["Member", "Plan", "Balance", "Joined", "Status", "Manage"],
      rows.map((u) => [
        "<strong>" +
          esc(u.name) +
          "</strong><small>" +
          esc(u.email) +
          "</small>",
        esc((u.plan || "").toUpperCase()),
        u.role === "member" ? money(u.balance || 0) : "—",
        u.created ? date(u.created) : "—",
        badge(u.disabled ? "disabled" : u.active ? "active" : "pending") +
          " " +
          badge(u.verified ? "verified" : "pending"),
        u.id === me.user.id
          ? "You"
          : u.role === "admin"
            ? "Administrator"
            : `<div class="actions">${!u.active && !u.disabled ? `<button class="button" data-activate-member="${u.id}">Activate manually</button>` : ""}<button class="button secondary" data-adjust="${u.id}">Adjust balance</button><button class="button secondary" data-member="${u.id}" data-disabled="${!u.disabled}">${u.disabled ? "Enable" : "Disable"}</button></div>`,
      ]),
    )}</section>`;
    root.insertAdjacentHTML(
      "afterbegin",
      `<label class="search-field">${icon("search")}<input id="member-search" type="search" placeholder="Search members by name or email" aria-label="Search members"></label>`,
    );
    $("#member-search").oninput = (event) => {
      const term = event.target.value.toLowerCase();
      $$(".table tbody tr", root).forEach(
        (row) => (row.hidden = !row.textContent.toLowerCase().includes(term)),
      );
    };
    for (const b of $$("[data-member]"))
      b.onclick = () =>
        decisionModal(
          "Update member access",
          "Restricting an account signs the member out and blocks new submissions and withdrawals.",
          async (data) => {
            await api("/admin/members/" + b.dataset.member, {
              disabled: b.dataset.disabled === "true",
              note: data.note,
            });
            await adminPage("members");
          },
        );
    for (const b of $$("[data-adjust]"))
      b.onclick = () => {
        const member = rows.find((u) => u.id === b.dataset.adjust);
        openModal(
          "Adjust member balance",
          `<p class="modal-note">${esc(member.name)} · ${esc(member.email)}<br>Current balance: <strong>${money(member.balance || 0)}</strong></p><form id="adjust-balance-form">${field("Amount in Naira (use negative to deduct)", "amount_ngn", "number", "", 'required step="1"')}${field("Note", "note", "text", "Admin adjustment", 'required minlength="3" maxlength="200"')}${status()}<button class="button full" type="submit">Apply adjustment</button></form>`,
        );
        bindForm("#adjust-balance-form", async (data) => {
          await api("/admin/members/" + member.id + "/balance", {
            amount_ngn: Number(data.amount_ngn),
            note: data.note,
          });
          closeModal();
          toast("Balance updated");
          await adminPage("members");
        });
      };
    for (const button of $$("[data-activate-member]"))
      button.onclick = () => {
        const member = rows.find((u) => u.id === button.dataset.activateMember);
        const price = config.plans[member.plan].price;
        openModal(
          "Confirm direct payment",
          `<p class="modal-note">${esc(member.name)} · ${esc(member.email)}<br>${esc(config.plans[member.plan].name)} · <strong>${money(price)}</strong></p><form id="manual-activation-form"><label class="field"><span>Payment method</span><select name="method"><option value="bank_transfer">Bank transfer</option><option value="cash">Cash</option></select></label>${field("Bank reference or unique receipt number", "reference", "text", "", 'required minlength="4" maxlength="100"')}${area("Confirmation note", "note", 'required minlength="3" maxlength="500"')}<label class="field"><span><input type="checkbox" name="confirmed" required> I have confirmed receipt of ${money(price)}.</span></label><p class="fine">This records a direct payment and activates membership. Email verification remains required.</p>${status()}<button class="button full" type="submit">Confirm payment & activate</button></form>`,
        );
        bindForm("#manual-activation-form", async (data) => {
          await api("/admin/members/" + member.id + "/activate", {
            ...data,
            amount: price,
          });
          closeModal();
          toast("Payment recorded. Membership activated.");
          await adminPage("members");
        });
      };
  } else if (section === "payments") {
    let page = 1;
    const load = async () => {
      const result = await api("/admin/payments?page=" + page);
      root.innerHTML = `<section class="panel glass"><div class="section-title"><div><span class="eyebrow">PAYMENT RECORDS</span><h2>Membership payments</h2></div><span class="pill purple">${result.count} records</span></div><p class="subtle">Check pending payments directly with Squad. Squad payments activate after server verification. Direct payments are recorded through Members → Activate manually.</p>${table(
        [
          "Member",
          "Plan / amount",
          "Reference",
          "Status",
          "Last check",
          "Action",
        ],
        result.rows.map((p) => [
          esc(p.name) + "<small>" + esc(p.email) + "</small>",
          esc(p.plan.toUpperCase()) + "<small>" + money(p.amount) + "</small>",
          esc(p.reference),
          badge(p.status),
          p.checked_at
            ? date(p.checked_at) + "<small>" + esc(p.result) + "</small>"
            : "Not checked yet",
          ["pending", "superseded"].includes(p.status)
            ? `<button class="button secondary small" data-payment="${esc(p.reference)}">Check with Squad</button>`
            : p.status === "paid"
              ? "Verified"
              : esc(p.status),
        ]),
      )}<div class="actions dialog-footer"><button class="button secondary small" id="previous-payments" ${page === 1 ? "disabled" : ""}>Previous</button><span>Page ${page} of ${Math.max(1, Math.ceil(result.count / 25))}</span><button class="button secondary small" id="next-payments" ${page * 25 >= result.count ? "disabled" : ""}>Next</button></div></section>`;
      $("#previous-payments").onclick = () => {
        page--;
        load().catch((e) => toast(e.message));
      };
      $("#next-payments").onclick = () => {
        page++;
        load().catch((e) => toast(e.message));
      };
      $$("[data-payment]").forEach(
        (button) =>
          (button.onclick = async () => {
            button.disabled = true;
            try {
              await api(
                "/admin/payments/" +
                  encodeURIComponent(button.dataset.payment) +
                  "/verify",
                {},
              );
              toast("Payment verified. Membership activated.");
            } catch (e) {
              toast(e.message);
            } finally {
              await load().catch((e) => toast(e.message));
            }
          }),
      );
    };
    await load();
  } else if (section === "broadcast") {
    const data = await api("/admin/broadcast");
    const history = data.history || [];

    root.innerHTML = `
      <div class="workspace-grid">
        <div class="primary-column">
          <section class="panel glass">
            <div class="section-title">
              <div>
                <span class="eyebrow">COMMUNICATION</span>
                <h2>Send a broadcast</h2>
              </div>
            </div>
            <p class="subtle">Send an email to registered members or to a custom list of addresses. Messages are delivered through your Brevo account.</p>
            <form id="broadcast-form">
              <label class="field">
                <span>Audience</span>
                <select name="audience" id="broadcast-audience">
                  <option value="all">All registered members</option>
                  <option value="active">Active & verified members only</option>
                  <option value="verified">Verified members who have not activated (Inactive & verified)</option>
                  <option value="unverified">Unverified members (email not verified)</option>
                  <option value="custom">Custom email list</option>
                </select>
              </label>
              <div id="custom-emails-wrap" style="display:none">
                <label class="field">
                  <span>Email addresses (one per line, max 200)</span>
                  <textarea name="emails" rows="6" placeholder="person@example.com&#10;another@example.com" maxlength="12000"></textarea>
                </label>
              </div>
              <label class="field">
                <span>Subject</span>
                <input name="subject" type="text" required minlength="3" maxlength="180" placeholder="Important update from TUNEVA">
              </label>
              ${richArea("Message", "body", "Write your message here...")}
              <div class="field">
                <span>Photo attachment <span class="fine">(optional · JPG, PNG, WebP · max 2 MB)</span></span>
                <input id="broadcast-image" type="file" accept="image/jpeg,image/png,image/webp">
                <div id="broadcast-image-preview" class="fine" aria-live="polite" style="margin-top:10px"></div>
              </div>
              <p class="fine">Attached photos appear as real file attachments (paperclip in Gmail). Images linked in the message body stay inline with a View image link.</p>
              <div id="broadcast-status"></div>
              <button class="button" type="submit">Send broadcast</button>
            </form>
            <div class="notice" style="margin-top:16px">
              <strong>If sending fails:</strong> Check Admin → System for email status. 
              Make sure BREVO_API_KEY and EMAIL_FROM are set correctly on Render, 
              and that the sender address is verified in your Brevo account. 
              Always test first with a Custom list containing only your own email.
            </div>
          </section>
        </div>
        <aside class="secondary-column">
          <section class="panel glass">
            <div class="section-title">
              <span class="eyebrow">HISTORY</span>
              <h2>Recent broadcasts</h2>
            </div>
            ${
              history.length === 0
                ? '<p class="subtle">No broadcasts have been sent yet.</p>'
                : table(
                    ["When", "Subject", "Status", "Progress"],
                    history.map((h) => [
                      date(h.created),
                      esc(h.subject),
                      esc(h.status || "—"),
                      `${h.accepted || 0} sent · ${h.failed || 0} failed · ${h.pending || 0} pending / ${h.total || 0}`,
                    ]),
                  )
            }
          </section>
          <section class="panel glass">
            <p class="fine">Each campaign has a unique ID. Recipients already marked sent are never emailed again for that campaign. Use Retry only for failed addresses.</p>
          </section>
        </aside>
      </div>
    `;

    bindRichEditors(root);
    const audienceSelect = $("#broadcast-audience");
    const customWrap = $("#custom-emails-wrap");
    audienceSelect.addEventListener("change", () => {
      customWrap.style.display =
        audienceSelect.value === "custom" ? "block" : "none";
    });

    const imageInput = $("#broadcast-image");
    const imagePreview = $("#broadcast-image-preview");
    let broadcastImage = null;
    imageInput.addEventListener("change", () => {
      const file = imageInput.files?.[0];
      broadcastImage = null;
      imagePreview.replaceChildren();
      if (!file) return;
      const allowed = ["image/jpeg", "image/png", "image/webp"];
      if (!allowed.includes(file.type)) {
        imageInput.value = "";
        toast("Choose a JPG, PNG or WebP image.");
        return;
      }
      if (file.size > 2 * 1024 * 1024) {
        imageInput.value = "";
        toast("The image must be 2 MB or smaller.");
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        broadcastImage = {
          name: file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 100) || "photo",
          type: file.type,
          data: String(reader.result || ""),
        };
        const preview = document.createElement("div");
        preview.style.cssText = "display:flex;align-items:center;gap:12px;flex-wrap:wrap";
        const img = document.createElement("img");
        img.src = broadcastImage.data;
        img.alt = "Selected email attachment preview";
        img.style.cssText = "width:88px;height:72px;object-fit:cover;border-radius:8px";
        const info = document.createElement("span");
        info.textContent = `${file.name} · ${(file.size / 1024).toFixed(0)} KB`;
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "button secondary";
        remove.textContent = "Remove photo";
        remove.addEventListener("click", () => {
          broadcastImage = null;
          imageInput.value = "";
          imagePreview.replaceChildren();
        });
        preview.append(img, info, remove);
        imagePreview.replaceChildren(preview);
      };
      reader.onerror = () => toast("Could not read that image. Please try another.");
      reader.readAsDataURL(file);
    });

    $("#broadcast-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const form = e.target;
      const status = $("#broadcast-status");
      const btn = form.querySelector('button[type="submit"]');
      const audience = form.audience.value;
      const subject = form.subject.value.trim();
      const body = form.body.value.trim();

      let emails = [];
      if (audience === "custom") {
        emails = form.emails.value
          .split(/[\n,;]+/)
          .map((v) => v.trim())
          .filter(Boolean);
        if (emails.length === 0) {
          status.innerHTML =
            '<p class="notice error">Enter at least one valid email address.</p>';
          return;
        }
      }

      btn.disabled = true;
      btn.textContent = "Starting…";
      status.innerHTML =
        '<p class="notice">Creating campaign… Do not click Send again.</p>';

      try {
        const created = await api("/admin/broadcast", {
          audience,
          subject,
          body,
          emails,
          attachment: broadcastImage,
        });
        const campaignId = created.id;
        if (!campaignId) throw new Error("Campaign was not created.");
        status.innerHTML = `<p class="notice">Campaign started (${esc(campaignId.slice(0, 8))}…). Sending in the background.</p>`;
        btn.textContent = "Sending…";

        // Poll status — never create a second campaign on timeout
        const poll = async () => {
          const st = await api("/admin/broadcast/" + encodeURIComponent(campaignId));
          status.innerHTML = `<p class="notice">Status: <strong>${esc(st.status)}</strong> · ${st.accepted || 0} sent · ${st.failed || 0} failed · ${st.pending || 0} pending / ${st.total || 0}</p>`;
          if (st.pending > 0 || st.status === "queued" || st.status === "sending") {
            setTimeout(async () => {
              try {
                await poll();
              } catch (err) {
                status.innerHTML += `<p class="fine">Progress check paused: ${esc(err.message)}. Refresh Broadcast to see final status. Do not click Send again for this campaign.</p>`;
                btn.disabled = false;
                btn.textContent = "Send broadcast";
              }
            }, 2000);
            return;
          }
          const ok = (st.failed || 0) === 0;
          status.innerHTML = `<p class="notice ${ok ? "success" : "error"}">Campaign ${esc(st.status)}. ${st.accepted || 0} sent, ${st.failed || 0} failed out of ${st.total || 0}.${st.failures?.length ? " Failed: " + st.failures.map(esc).join(", ") : ""}</p>`;
          if ((st.failed || 0) > 0) {
            status.innerHTML += `<p class="fine"><button type="button" class="button secondary small" id="retry-failed">Retry failed only</button></p>`;
            const retryBtn = $("#retry-failed");
            if (retryBtn) {
              retryBtn.onclick = async () => {
                retryBtn.disabled = true;
                try {
                  await api("/admin/broadcast/" + encodeURIComponent(campaignId) + "/retry", {});
                  toast("Retrying failed recipients only");
                  btn.disabled = true;
                  btn.textContent = "Sending…";
                  await poll();
                } catch (err) {
                  toast(err.message);
                  retryBtn.disabled = false;
                }
              };
            }
          }
          toast(`Broadcast ${st.status} · ${st.accepted || 0} sent, ${st.failed || 0} failed`);
          btn.disabled = false;
          btn.textContent = "Send broadcast";
          setTimeout(() => adminPage("broadcast"), 2500);
        };
        await poll();
      } catch (err) {
        status.innerHTML = `<p class="notice error">${esc(err.message)}</p><p class="fine">If a campaign was already created, open Broadcast history and check status. Do not click Send again for the same message.</p>`;
        toast(err.message);
        btn.disabled = false;
        btn.textContent = "Send broadcast";
      }
    });
  } else if (section === "system") {
    const info = await api("/admin/system");
    root.innerHTML = `<section class="panel glass"><div class="section-title"><div><span class="eyebrow">PLATFORM SETUP</span><h2>Operating status</h2></div><span class="pill ${info.mode === "live" ? "green" : "amber"}">${esc(info.mode.toUpperCase())}</span></div><p class="subtle">These checks confirm configuration is present. Complete a real email and payment test before opening registration to customers.</p>${table(
      ["Setting", "Status", "Setup guidance"],
      info.checks.map((c) => [
        esc(c.label),
        badge(c.ok ? "configured" : "missing"),
        c.ok ? "Configuration present" : esc(c.detail),
      ]),
    )}<div class="notice">Payment recovery: ${info.backgroundChecks ? "Enabled while the server is awake — checks due payments in batches with retry delays." : "Inactive in demo or without payment credentials."}</div><p class="subtle">Database: <strong>${esc(info.database.engine)}</strong> · ${info.database.accounts} accounts<br>Email provider: <strong>${esc(info.emailDelivery?.status || "No attempt recorded")}</strong>${info.emailDelivery ? ` · ${date(info.emailDelivery.at)} · HTTP ${info.emailDelivery.httpStatus || "—"} · ${esc(info.emailDelivery.code || "—")}` : ""}<br><span class="fine">Accepted means Brevo accepted the request; check Brevo transactional logs for delivery.</span><br>Published tasks: <strong>${info.publishedTasks}</strong><br>Payout method: ${esc(info.payoutMethod)}.</p><p class="fine">API keys are managed in your server environment and are never displayed here. Backups need a scheduled job and an off-server copy. A configured path alone does not prove a backup exists.</p></section>`;
  } else if (section === "audit") {
    const rows = await api("/admin/audit");
    root.innerHTML = `<section class="panel glass">${table(
      ["When", "Action", "Target", "Details"],
      rows.map((a) => [
        date(a.created),
        esc(a.action),
        esc(a.target),
        esc(a.details),
      ]),
    )}</section>`;
  }
}
function decisionModal(title, description, action, reference = false) {
  openModal(
    title,
    `<p class="modal-note">${esc(description)}</p><form id="decision-form">${reference ? field("Bank transfer reference", "reference", "text", "", 'required minlength="4" maxlength="150"') : ""}${area("Decision note", "note", 'required minlength="3" maxlength="500"')}${status()}<button class="button full" type="submit">Confirm decision</button></form>`,
  );
  bindForm("#decision-form", async (data) => {
    await action(data);
    closeModal();
    toast("Decision saved.");
  });
}
function createTaskModal() {
  openModal(
    "Create a funded task",
    `<form id="create-form">${field("Task title", "title", "text", "", 'required minlength="3" maxlength="120"')}${richArea("Instructions for the member", "description", "Write the task instructions here...")}<div class="fields-two"><label class="field"><span>Task type</span><select name="type" id="task-type">${Object.entries(
      kinds,
    )
      .map(([key, k]) => `<option value="${key}">${k.name}</option>`)
      .join(
        "",
      )}</select></label><label class="field"><span>Funding source</span><select name="source"><option value="business">Business budget</option><option value="advertiser">Advertiser budget</option></select></label></div>${field("Budget owner / advertiser", "sponsor", "text", "", 'required minlength="2" maxlength="150"')}<div class="fields-two">${field("Pro reward (₦)", "pro_reward", "number", "", 'required min="0" step="0.01"')}${field("Max reward (₦)", "max_reward", "number", "", 'required min="0" step="0.01"')}</div>${field("Allocated task budget (₦)", "budget", "number", "", 'required min="0.01" step="0.01"')}<p class="fine">Zero reward excludes a plan. Allocate only money you have available to fund these rewards.</p><div id="type-fields"></div>${status()}<button class="button full" type="submit">Save draft</button></form>`,
  );
  bindRichEditors(modal);
  let count = 0;
  function addQuestion() {
    const i = count++;
    const box = document.createElement("div");
    box.className = "question";
    box.dataset.question = i;
    box.innerHTML =
      field(
        "Question " + (i + 1),
        "prompt" + i,
        "text",
        "",
        'required minlength="3" maxlength="500"',
      ) +
      [0, 1, 2]
        .map((n) =>
          field(
            "Option " + (n + 1),
            "option" + i + "_" + n,
            "text",
            "",
            'required maxlength="300"',
          ),
        )
        .join("") +
      `<label class="field"><span>Correct answer</span><select name="correct${i}"><option value="0">Option 1</option><option value="1">Option 2</option><option value="2">Option 3</option></select></label>`;
    $("#questions").append(box);
  }
  function typeFields() {
    count = 0;
    const type = $("#task-type").value;
    $("#type-fields").innerHTML =
      type === "quiz"
        ? field(
            "Passing score (%)",
            "pass",
            "number",
            70,
            'required min="1" max="100" step="1"',
          ) +
          '<div id="questions"></div><button id="add-question" class="button secondary small" type="button">＋ Add question</button><br><br>'
        : type === "language"
          ? '<p class="fine">Members will submit language, phrase, English translation and an explanation. You review each submission.</p>'
          : field(
              "Direct HTTPS media file URL",
              "url",
              "url",
              "",
              'required placeholder="https://…/video.mp4"',
            ) +
            field(
              "Required playback (seconds)",
              "seconds",
              "number",
              30,
              'required min="10" max="3600" step="1"',
            ) +
            field(
              "Question to answer after playback",
              "question",
              "text",
              "",
              'required minlength="5" maxlength="500"',
            ) +
            '<p class="fine">Use a direct MP4 / MP3 file URL that permits browser playback. YouTube and streaming-page links are not supported. You review the member’s answer before payment.</p>';
    if (type === "quiz") {
      addQuestion();
      $("#add-question").onclick = () => {
        if (count < 20) addQuestion();
        else toast("Maximum 20 questions.");
      };
    }
  }
  $("#task-type").onchange = typeFields;
  typeFields();
  bindForm("#create-form", async (data, form) => {
    const payload = {
      ...data,
      pro_reward: naira(data.pro_reward),
      max_reward: naira(data.max_reward),
      budget: naira(data.budget),
    };
    if (data.type === "quiz") {
      payload.pass = Number(data.pass);
      payload.questions = $$("[data-question]", form).map((q) => {
        const i = q.dataset.question;
        return {
          prompt: data["prompt" + i],
          options: [0, 1, 2].map((n) => data["option" + i + "_" + n]),
          correct: Number(data["correct" + i]),
        };
      });
    }
    if (data.type === "video") payload.seconds = Number(data.seconds);
    await api("/admin/tasks", payload);
    closeModal();
    toast("Draft saved. Publish it when you’re ready.");
    await adminPage("tasks");
  });
}
async function spinPage() {
  const info = await api("/spin");
  const isMax = info.plan === "max";
  // Labels around the wheel (visual only — actual prize is random on the server)
  const segments = isMax
    ? ["₦0", "₦50", "₦100", "₦150", "₦200", "₦250", "₦300", "₦75"]
    : ["₦0", "₦20", "₦40", "₦60", "₦80", "₦100", "₦120", "₦150"];
  const colors = ["#6d28d9", "#8b5cf6", "#a78bfa", "#f59e0b", "#10b981", "#3b82f6", "#ec4899", "#14b8a6"];
  const slice = 100 / segments.length;
  const gradient = segments
    .map((_, i) => `${colors[i % colors.length]} ${i * slice}% ${(i + 1) * slice}%`)
    .join(",");
  const labels = segments
    .map((label, i) => {
      const angle = (i + 0.5) * (360 / segments.length);
      return `<span style="position:absolute;left:50%;top:50%;transform:rotate(${angle}deg) translateY(-112px) rotate(-${angle}deg);font-size:12px;font-weight:700;color:#201637;text-shadow:0 1px 0 #fff">${label}</span>`;
    })
    .join("");
  $("#view").innerHTML =
    heading(
      "SPIN & WIN",
      "Try your <em>luck</em> today.",
      "One free spin every day. Any win is added to your wallet balance.",
    ) +
    `<div class="wallet-grid"><section class="panel glass" style="text-align:center;padding:36px 24px">
      <div style="position:relative;width:min(300px,85vw);height:min(300px,85vw);margin:0 auto 24px">
        <div style="position:absolute;left:50%;top:-6px;transform:translateX(-50%);width:0;height:0;border-left:10px solid transparent;border-right:10px solid transparent;border-top:16px solid #201637;z-index:2"></div>
        <div id="spin-wheel" style="width:100%;height:100%;border-radius:50%;background:conic-gradient(${gradient});box-shadow:0 12px 40px rgba(109,40,217,.35);display:flex;align-items:center;justify-content:center;transition:transform 3.2s cubic-bezier(.15,.85,.25,1);position:relative">
          ${labels}
          <div style="width:38%;height:38%;border-radius:50%;background:#201637;color:#fff;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:15px;letter-spacing:.06em;z-index:1;box-shadow:0 0 0 6px rgba(255,255,255,.85)">SPIN</div>
        </div>
      </div>
      <p class="subtle" id="spin-result">${info.spunToday ? (info.todayWin > 0 ? "You already spun today and won <strong>" + money(info.todayWin) + "</strong>." : "You already spun today. No prize that time — try again tomorrow.") : "Tap the button and spin once for today."}</p>
      <button class="button" id="spin-btn" ${info.spunToday ? "disabled" : ""}>${info.spunToday ? "Come back tomorrow" : "Spin now"}</button>
    </section></div>`;
  const btn = $("#spin-btn");
  if (btn && !info.spunToday) {
    btn.onclick = async () => {
      btn.disabled = true;
      btn.textContent = "Spinning…";
      const wheel = $("#spin-wheel");
      if (wheel) wheel.style.transform = "rotate(" + (1440 + Math.random() * 360) + "deg)";
      try {
        const result = await api("/spin", {});
        setTimeout(() => {
          $("#spin-result").innerHTML = result.amountNgn > 0
            ? `<span class="notice success">${esc(result.message)} Added to your balance.</span>`
            : `<span class="notice">${esc(result.message)}</span>`;
          btn.textContent = "Come back tomorrow";
          toast(result.message);
        }, 3200);
      } catch (e) {
        btn.disabled = false;
        btn.textContent = "Spin now";
        toast(e.message);
      }
    };
  }
}

async function render() {
  const version = ++routeVersion;
  closeModal();
  const defaultRoute = location.pathname.replace(/\/+$/, "") === "/signup" ? "signup" : "dashboard";
  const hashRoute = (location.hash.slice(1) || defaultRoute).split("?", 1)[0];
  let [page, detail] = hashRoute.split("/");
  try {
    if (page === "unsubscribe") {
      const token = detail || "";
      $("#app").innerHTML = `<div class="auth-wrap"><section class="auth-card glass" style="max-width:420px;margin:0 auto;text-align:center">
        <h2>Unsubscribe</h2>
        <p class="subtle">Stop marketing emails from TUNEVA. You will still receive important account messages (verification, payments, security).</p>
        <button class="button full" id="confirm-unsub">Confirm unsubscribe</button>
        <p class="error" id="unsub-result" style="margin-top:12px"></p>
        <p class="fine" style="margin-top:16px"><a class="text-link" href="#login">Back to sign in</a></p>
      </section></div>`;
      $("#confirm-unsub").onclick = async () => {
        try {
          await api("/email/unsubscribe-token", { token });
          $("#unsub-result").textContent = "You have been unsubscribed from marketing emails.";
          $("#confirm-unsub").disabled = true;
        } catch (e) {
          try {
            await api("/email/unsubscribe", {});
            $("#unsub-result").textContent = "You have been unsubscribed from marketing emails.";
            $("#confirm-unsub").disabled = true;
          } catch (e2) {
            $("#unsub-result").textContent = e.message || e2.message;
          }
        }
      };
      return;
    }
    if (["login", "signup", "forgot", "reset", "verify"].includes(page)) {
      // An already signed-in, unverified member must not bypass the
      // verification screen by manually navigating to another auth route.
      if (page !== "verify") {
        try {
          const current = await api("/me");
          if (current?.user?.role !== "admin" && !current?.user?.verified) {
            location.hash = "verify";
            return;
          }
        } catch (e) {
          if (e.status !== 401) throw e;
        }
      }
      await authPage(page, detail);
      return;
    }
    try {
      me = await api("/me");
    } catch (e) {
      if (e.status === 401) {
        location.hash = "login";
        return;
      }
      throw e;
    }
    if (version !== routeVersion) return;
    if (
      ![
        "dashboard",
        "tasks",
        "spin",
        "wallet",
        "activity",
        "account",
        "admin",
      ].includes(page)
    )
      page = "dashboard";
    if (me.user.role !== "admin" && !me.user.verified) {
      location.hash = "verify";
      return;
    }
    // Verified but unpaid members may access the account/payment screen,
    // but the server continues to deny funded-task and earning endpoints.
    if (me.user.role !== "admin" && !me.user.active) {
      page = "account";
      if (location.hash !== "#account")
        history.replaceState(null, "", "#account");
    }
    if (me.user.role === "admin" && page === "dashboard") {
      page = "admin";
      detail = "overview";
    }
    shell(page, detail);
    await {
      dashboard,
      tasks: taskList,
      spin: spinPage,
      wallet: walletPage,
      activity: activityPage,
      account: accountPage,
      admin: () => adminPage(detail),
    }[page]();
  } catch (e) {
    if ($("#view"))
      $("#view").innerHTML =
        `<section class="glass panel"><h2>We couldn’t open this view.</h2><p class="error">${esc(e.message)}</p><button class="button secondary" id="retry">Try again</button></section>`;
    else $("#app").innerHTML = '<p class="loading">' + esc(e.message) + "</p>";
    if ($("#retry")) $("#retry").onclick = render;
  }
}
window.addEventListener("hashchange", render);
(async () => {
  try {
    config = await api("/config");
    if (config.demo) {
      $("#demo-banner").hidden = false;
      $("#demo-banner").textContent =
        "DEMO WORKSPACE · Sample tasks and simulated balances. No real payments or payouts.";
    }
    if (!config.demo && config.mode === "sandbox") {
      $("#demo-banner").hidden = false;
      $("#demo-banner").textContent =
        "SANDBOX · Test payments and balances. This is not the live platform.";
    }
    await render();
  } catch (e) {
    $("#app").innerHTML = '<p class="loading">' + esc(e.message) + "</p>";
  }
})();
