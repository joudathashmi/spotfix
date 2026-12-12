// Shared behaviour for Spotfix pages: label every table cell with its column heading,
// so tables can turn into stacked cards on a phone instead of scrolling sideways.
(function () {
  function label(table) {
    var heads = Array.prototype.map.call(table.querySelectorAll("thead th"), function (th) { return th.textContent.trim(); });
    if (!heads.length) return;
    table.querySelectorAll("tbody tr").forEach(function (tr) {
      Array.prototype.forEach.call(tr.children, function (td, i) { if (td.tagName === "TD" && td.getAttribute("data-l") !== heads[i]) td.setAttribute("data-l", heads[i] || ""); });
    });
  }
  function all() { document.querySelectorAll("table:not(.g)").forEach(label); }
  var t; new MutationObserver(function () { clearTimeout(t); t = setTimeout(all, 60); }).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  document.addEventListener("DOMContentLoaded", all); all();
  // The logo and name in the header always lead back to Home.
  function goHome() {
    var h = document.querySelector("body>header h1"); if (!h || h.getAttribute("data-home")) return;
    h.setAttribute("data-home", "1"); h.setAttribute("role", "link"); h.tabIndex = 0; h.style.cursor = "pointer"; h.title = "Home";
    h.addEventListener("click", function () { location.href = "/__review/home"; });
    h.addEventListener("keydown", function (e) { if (e.key === "Enter") location.href = "/__review/home"; });
  }
  document.addEventListener("DOMContentLoaded", goHome); goHome();
  // Read a picture the person chose or pasted; large ones are scaled down so uploads stay small.
  window.spotfixImage = function (file) { return new Promise(function (ok, no) {
    if (!file || !/^image\//.test(file.type)) return no(new Error("Choose an image file (PNG or JPEG)."));
    var fr = new FileReader(); fr.onerror = function () { no(new Error("Could not read that file.")); };
    fr.onload = function () { var im = new Image(); im.onerror = function () { no(new Error("That file is not a picture.")); };
      im.onload = function () { var k = Math.min(1, 1800 / Math.max(im.width, im.height)), c = document.createElement("canvas"); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
        var g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height); ok(c.toDataURL("image/jpeg", 0.86)); };
      im.src = fr.result; };
    fr.readAsDataURL(file); }); };
  // Before and after: the screenshot from the report beside the screenshot(s) of the fix.
  window.spotfixFixes = function (fixes, lang) { var ar = lang === "ar", box = document.createElement("div"); box.className = "fixes";
    var h = document.createElement("h3"); h.textContent = ar ? "بعد الإصلاح" : "After The Fix"; box.appendChild(h);
    (fixes || []).forEach(function (f) { var fg = document.createElement("figure"), im = document.createElement("img"); im.src = "/__review/fixshot/" + f.id; im.alt = ar ? "لقطة بعد الإصلاح" : "Screenshot after the fix"; im.loading = "lazy"; im.onclick = function () { window.open(im.src, "_blank"); };
      var cp = document.createElement("figcaption"); cp.dir = "auto"; cp.textContent = f.by + " \u00b7 " + new Date(f.at).toLocaleString() + (f.note ? " \u00b7 " + f.note : ""); fg.appendChild(im); fg.appendChild(cp); box.appendChild(fg); });
    return box; };
  // Technical details captured with a report: page errors, failed requests, screen and device. Shown folded, for developers.
  window.spotfixTech = function (tech, ua, lang) { if (!tech) return null; var ar = lang === "ar", d = document.createElement("details"); d.className = "tech";
    var er = (tech.errors || []), fl = (tech.failed || []), sm = document.createElement("summary");
    sm.textContent = (ar ? "التفاصيل التقنية" : "Technical Details") + " (" + er.length + (ar ? " أخطاء، " : " page error" + (er.length === 1 ? "" : "s") + ", ") + fl.length + (ar ? " طلبات فاشلة، " : " failed request" + (fl.length === 1 ? "" : "s") + ", ") + (tech.net || []).length + (ar ? " طلب شبكة)" : " network request" + ((tech.net || []).length === 1 ? "" : "s") + ")"); d.appendChild(sm);
    var row = function (k, v) { if (v === undefined || v === null || v === "") return; var p = document.createElement("div"); p.className = "trow"; var b = document.createElement("b"); b.textContent = k; var sp = document.createElement("span"); sp.textContent = String(v); sp.dir = "ltr"; p.appendChild(b); p.appendChild(sp); d.appendChild(p); };
    var sc = tech.screen || {};
    row(ar ? "نافذة العرض" : "Window", sc.vw && sc.vh ? sc.vw + " x " + sc.vh + (sc.dpr ? " @" + sc.dpr + "x" : "") : ""); row(ar ? "الشاشة" : "Screen", sc.w && sc.h ? sc.w + " x " + sc.h : "");
    row(ar ? "الجهاز" : "Device", (tech.touch ? (ar ? "لمس" : "Touch") : (ar ? "فأرة" : "Mouse")) + (tech.conn ? ", " + tech.conn : "") + (tech.online === false ? ", offline" : ""));
    row(ar ? "اللغة والمنطقة الزمنية" : "Language, Time Zone", [tech.lang, tech.tz].filter(Boolean).join(", ")); row(ar ? "تحميل الصفحة" : "Page Load", tech.load_ms ? (tech.load_ms / 1000).toFixed(1) + " s" : ""); row(ar ? "موضع التمرير" : "Scrolled To", tech.scroll_y ? tech.scroll_y + " px" : ""); row(ar ? "المتصفح" : "Browser", ua);
    var list = function (title, items, fmt) { if (!items.length) return; var h = document.createElement("div"); h.className = "th2"; h.textContent = title; d.appendChild(h); items.forEach(function (x) { var p = document.createElement("div"); p.className = "terr"; p.dir = "ltr"; p.textContent = fmt(x); d.appendChild(p); }); };
    list(ar ? "أخطاء الصفحة" : "Page Errors", er, function (x) { return x.m + (x.at ? "  (" + x.at + ")" : ""); });
    list(ar ? "طلبات فاشلة" : "Failed Requests", fl, function (x) { return (x.s ? x.s : (ar ? "فشل" : "failed")) + "  " + x.u + (x.k ? "  [" + x.k + "]" : ""); });
    var nt = (tech.net || []); list(ar ? "سجل الشبكة" : "Network Log", nt, function (x) { return (x.m || "GET") + "  " + (x.s || 0) + "  " + (x.ms != null ? x.ms + "ms  " : "") + x.u; });
    return d; };
  // ----- session replay: a button that opens a player of the rrweb events recorded before the report -----
  var rrwebLoad = null;
  function loadRrwebPlayer() { if (rrwebLoad) return rrwebLoad; rrwebLoad = new Promise(function (ok, bad) {
    var css = document.createElement("link"); css.rel = "stylesheet"; css.href = "/__review/vendor/rrweb-player.css"; document.head.appendChild(css);
    var sc = document.createElement("script"); sc.src = "/__review/vendor/rrweb-player.min.js"; sc.onload = ok; sc.onerror = function () { rrwebLoad = null; bad(new Error("load")); }; document.head.appendChild(sc); }); return rrwebLoad; }
  window.spotfixReplay = function (issueId, lang) {
    var ar = lang === "ar", b = document.createElement("button"); b.className = "btn"; b.type = "button"; b.style.cssText = "margin:8px 0";
    b.innerHTML = '<span aria-hidden="true">▶</span> ' + (ar ? "مشاهدة الجلسة (آخر ثوانٍ)" : "Watch Session Replay");
    b.onclick = function () {
      b.disabled = true; b.textContent = ar ? "جارٍ التحميل..." : "Loading...";
      Promise.all([loadRrwebPlayer(), fetch("/__review/api/replay/" + issueId).then(function (r) { if (!r.ok) throw new Error("replay"); return r.json(); })]).then(function (res) {
        var events = res[1]; if (!window.rrwebPlayer || !events || events.length < 2) throw new Error("replay");
        var ov = document.createElement("div"); ov.style.cssText = "position:fixed;inset:0;background:rgba(11,18,32,.85);z-index:3000;display:flex;align-items:center;justify-content:center;padding:20px";
        var box = document.createElement("div"); box.style.cssText = "background:#fff;border-radius:12px;padding:14px;max-width:96vw;max-height:94vh;overflow:auto;position:relative";
        var x = document.createElement("button"); x.className = "btn"; x.textContent = ar ? "إغلاق" : "Close"; x.style.cssText = "position:absolute;top:10px;" + (ar ? "left" : "right") + ":12px;z-index:2";
        x.onclick = function () { ov.remove(); }; ov.onclick = function (e) { if (e.target === ov) ov.remove(); };
        var mount = document.createElement("div"); box.appendChild(x); box.appendChild(mount); ov.appendChild(box); document.body.appendChild(ov);
        var w = Math.min(window.innerWidth - 90, 1100);
        try { new window.rrwebPlayer({ target: mount, props: { events: events, width: w, height: Math.round(w * 0.6), autoPlay: true, showController: true, speedOption: [1, 2, 4, 8] } }); }
        catch (e) { mount.textContent = ar ? "تعذّر تشغيل الجلسة." : "The replay could not be played."; }
        b.disabled = false; b.innerHTML = '<span aria-hidden="true">▶</span> ' + (ar ? "مشاهدة الجلسة (آخر ثوانٍ)" : "Watch Session Replay");
      }).catch(function () { b.disabled = false; b.textContent = ar ? "تعذّر تحميل الجلسة" : "Replay unavailable"; });
    };
    return b;
  };
  // ----- translate: a small link that translates a piece of text with the configured AI service -----
  window.spotfixTranslate = function (text, lang) {
    if (!text || !String(text).trim()) return null;
    var ar = lang === "ar", wrap = document.createElement("span");
    var a = document.createElement("button"); a.type = "button"; a.className = "lnk"; a.style.cssText = "background:none;border:0;color:#1a3cff;cursor:pointer;font-size:12px;padding:0;margin-inline-start:8px";
    a.textContent = ar ? "ترجمة" : "Translate"; wrap.appendChild(a);
    a.onclick = function () {
      a.disabled = true; var was = a.textContent; a.textContent = "..."; var to = /[؀-ۿ]/.test(text) ? "en" : "ar";
      fetch("/__review/api/translate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: String(text).slice(0, 6000), to: to }) })
        .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || "error"); return j; }); })
        .then(function (j) { a.remove(); var out = document.createElement("div"); out.dir = "auto"; out.style.cssText = "margin-top:4px;padding:6px 8px;background:#eef2ff;border-radius:7px;font-size:13px";
          var tag = document.createElement("b"); tag.style.cssText = "font-size:10.5px;color:#5b6475;display:block;margin-bottom:2px"; tag.textContent = (j.to === "ar" ? "العربية" : "English") + " · AI"; out.appendChild(tag); out.appendChild(document.createTextNode(j.translation)); wrap.appendChild(out); })
        .catch(function (e) { a.disabled = false; a.textContent = was; a.title = e.message; });
    };
    return wrap;
  };
  // ----- copy for AI: assemble the full issue context into a prompt for Cursor or Claude Code -----
  window.spotfixCopyForAI = function (i, lang) {
    var ar = lang === "ar", b = document.createElement("button"); b.className = "btn"; b.type = "button"; b.style.cssText = "margin:8px 6px 8px 0";
    b.textContent = ar ? "نسخ للذكاء الاصطناعي" : "Copy for AI (Cursor / Claude Code)";
    b.onclick = function () {
      var t = i.tech || {}, lines = [];
      lines.push("Fix this issue found while testing a website.");
      lines.push(""); lines.push("Page: " + (i.page_url || i.page_path || ""));
      if (i.selector) lines.push("Element (CSS selector): " + i.selector);
      if (i.element_text) lines.push("Text shown now: " + i.element_text);
      if (i.expected_text) lines.push("What it should be: " + i.expected_text);
      lines.push("Type: " + (i.type || "") + " · Severity: " + (i.severity || ""));
      lines.push(""); lines.push("Report: " + (i.comment || ""));
      if (i.viewport && i.viewport.w) lines.push("Screen: " + i.viewport.w + "x" + i.viewport.h);
      if (i.user_agent) lines.push("Browser: " + i.user_agent);
      var er = (t.errors || []); if (er.length) { lines.push(""); lines.push("Console errors:"); er.slice(0, 8).forEach(function (x) { lines.push("  - " + x.m + (x.at ? " (" + x.at + ")" : "")); }); }
      var fl = (t.failed || []); if (fl.length) { lines.push(""); lines.push("Failed requests:"); fl.slice(0, 8).forEach(function (x) { lines.push("  - " + (x.s || "failed") + " " + x.u); }); }
      lines.push(""); lines.push("Find the cause in the codebase and propose a fix. Explain what was wrong.");
      var text = lines.join("\n");
      var done = function () { b.textContent = ar ? "تم النسخ ✓" : "Copied ✓"; setTimeout(function () { b.textContent = ar ? "نسخ للذكاء الاصطناعي" : "Copy for AI (Cursor / Claude Code)"; }, 1800); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, function () { window.prompt(ar ? "انسخ النص:" : "Copy:", text); });
      else window.prompt(ar ? "انسخ النص:" : "Copy:", text);
    };
    return b;
  };
  // Sign Out: on every page's header for anyone who is signed in (pages that already have their own button keep it).
  function signOut() {
    var hd = document.querySelector("body>header"); if (!hd || document.getElementById("out") || document.getElementById("spotfixOut")) return;
    fetch("/__review/api/me").then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (!j || !j.user || document.getElementById("out") || document.getElementById("spotfixOut")) return;
      var b = document.createElement("button"); b.className = "btn"; b.id = "spotfixOut"; b.type = "button";
      b.textContent = document.documentElement.lang === "ar" ? "تسجيل الخروج" : "Sign Out";
      b.onclick = function () { fetch("/__review/api/logout", { method: "POST" }).then(function () { location.href = "/__review/login"; }); };
      hd.appendChild(b);
    }).catch(function () {});
  }
  document.addEventListener("DOMContentLoaded", signOut); signOut();
  // Alerts: a bell with the unread count in the header of every page, for anyone who is signed in.
  function bell() {
    var hd = document.querySelector("body>header"); if (!hd || document.getElementById("spotfixBell")) return;
    var ar = document.documentElement.lang === "ar", T = function (en, a) { return document.documentElement.lang === "ar" ? a : en; };
    var st = document.createElement("style"); st.textContent = "#spotfixBell{position:relative;padding:6px 10px;border:1px solid #e3e7ef;border-radius:7px;background:#fff;cursor:pointer;font:600 13px inherit;color:#0b1220;display:inline-flex;gap:6px;align-items:center}#spotfixBell svg{width:16px;height:16px}#spotfixBell b{min-width:18px;padding:0 5px;border-radius:999px;background:#b42318;color:#fff;font-size:11.5px;line-height:18px;text-align:center}" +
      "#spotfixAlerts{position:absolute;z-index:80;top:calc(100% + 6px);inset-inline-end:0;width:min(380px,92vw);max-height:70vh;overflow:auto;background:#fff;border:1px solid #d7dde9;border-radius:10px;box-shadow:0 12px 30px rgba(11,18,32,.16);text-align:start;font:14px/1.4 \"Segoe UI\",Inter,Arial,Tahoma,sans-serif;color:#0b1220}" +
      "#spotfixAlerts .ah{display:flex;justify-content:space-between;align-items:center;padding:9px 12px;border-bottom:1px solid #e3e7ef;font-weight:700}#spotfixAlerts .ah button{border:0;background:none;color:#1a3cff;font:600 12.5px inherit;cursor:pointer}" +
      "#spotfixAlerts a{display:block;padding:9px 12px;border-bottom:1px solid #eef1f6;color:inherit;text-decoration:none;overflow-wrap:anywhere}#spotfixAlerts a:hover{background:#f3f6ff}#spotfixAlerts a.un{background:#f3f6ff;font-weight:600}#spotfixAlerts small{display:block;color:#5b6475;font-weight:400;font-size:12px;margin-top:2px}#spotfixAlerts .em{padding:22px 12px;color:#5b6475;text-align:center}";
    document.head.appendChild(st);
    var wrap = document.createElement("span"); wrap.style.cssText = "position:relative;display:inline-flex";
    var btn = document.createElement("button"); btn.id = "spotfixBell"; btn.type = "button"; btn.setAttribute("aria-haspopup", "true"); btn.setAttribute("aria-expanded", "false"); btn.hidden = true;
    btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10 20a2 2 0 0 0 4 0"/></svg><span></span><b hidden></b>';
    var panel = document.createElement("div"); panel.id = "spotfixAlerts"; panel.hidden = true; wrap.appendChild(btn); wrap.appendChild(panel);
    var ref = document.getElementById("lang"); if (ref && ref.parentNode === hd) hd.insertBefore(wrap, ref); else hd.appendChild(wrap);
    var items = [];
    function paint(j) { items = j.items; btn.hidden = false; btn.querySelector("span").textContent = T("Alerts", "التنبيهات"); btn.setAttribute("aria-label", T("Alerts", "التنبيهات") + (j.unread ? ": " + j.unread : "")); var c = btn.querySelector("b"); c.hidden = !j.unread; c.textContent = j.unread;
      panel.textContent = ""; var h = document.createElement("div"); h.className = "ah"; var t = document.createElement("span"); t.textContent = T("Alerts", "التنبيهات"); var ra = document.createElement("button"); ra.type = "button"; ra.textContent = T("Mark All Read", "تعليم الكل كمقروء"); ra.hidden = !j.unread;
      ra.onclick = function () { fetch("/__review/api/notifications/read", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).then(load); }; h.appendChild(t); h.appendChild(ra); panel.appendChild(h);
      if (!items.length) { var e = document.createElement("div"); e.className = "em"; e.textContent = T("No alerts yet.", "لا تنبيهات بعد."); panel.appendChild(e); }
      items.forEach(function (n) { var a = document.createElement("a"); a.href = n.link || (n.issue_id ? "/__review/work#i=" + n.issue_id : "/__review/work"); if (!n.read_at) a.className = "un"; a.dir = "auto"; a.textContent = n.text; var s = document.createElement("small"); s.textContent = new Date(n.at).toLocaleString(ar ? "ar-SA-u-ca-gregory-nu-latn" : "en-GB", { dateStyle: "medium", timeStyle: "short" }); a.appendChild(s);
        a.addEventListener("click", function () { if (location.pathname === "/__review/work" && n.issue_id && !n.link) setTimeout(function () { location.reload(); }, 30); }); panel.appendChild(a); }); }
    function load() { return fetch("/__review/api/notifications").then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(paint).catch(function () {}); }
    btn.onclick = function () { panel.hidden = !panel.hidden; btn.setAttribute("aria-expanded", String(!panel.hidden)); if (!panel.hidden) load(); };
    document.addEventListener("click", function (e) { if (!wrap.contains(e.target)) { panel.hidden = true; btn.setAttribute("aria-expanded", "false"); } });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") { panel.hidden = true; btn.setAttribute("aria-expanded", "false"); } });
    load(); setInterval(function () { if (document.visibilityState === "visible") load(); }, 60000); window.spotfixBell = load;
  }
  document.addEventListener("DOMContentLoaded", bell); bell();
})();
// One header on every signed-in page: the same menu in the same order, the page you are on, and breadcrumbs.
// The page's own header items stay in the page (out of sight) so its scripts keep working; page actions that are
// not navigation (for example the run picker on a report) move into the breadcrumb bar.
(function () {
  var P = "/__review";
  var NAV = [
    ["home", "/home", "Home", "الرئيسية", /^\/__review\/home$/, 0],
    ["work", "/work", "My Work", "عملي", /^\/__review\/work$/, 0],
    ["tasks", "/tasks", "My Tasks", "مهامي", /^\/__review\/tasks$/, 0],
    ["files", "/files", "Files", "الملفات", /^\/__review\/files$/, 0],
    ["workshops", "/workshops", "Workshops", "ورش العمل", /^\/__review\/(workshops|ws)$/, 0],
    ["agents", "/agents", "AI Agents", "الوكلاء الآليون", /^\/__review\/(agents|report\/.*)$/, 1],
    ["admin", "/admin", "Admin Panel", "لوحة الإدارة", /^\/__review\/admin$/, 1]
  ];
  var OTHER = { profile: ["My Details", "بياناتي"], platform: ["Organizations", "الجهات"], guide: ["How Spotfix Works", "كيف تعمل المنصة"], retest: ["Check What Was Fixed", "التحقق مما أُصلح"], docs: ["User Manual", "دليل المستخدم"] };
  var ICON = {
    menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
    help: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.6 9.3a2.5 2.5 0 0 1 4.8 1c0 1.7-2.4 2.1-2.4 3.7M12 17.2h.01"/></svg>',
    open: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
    chev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
    sep: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>',
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11l9-7 9 7M5 9.5V20h5v-6h4v6h5V9.5"/></svg>'
  };
  var me = null, known = false, hd, row, nav, right, bar, ol, acts, orig, acct, am, mb, openA, helpA, signA;
  function ar() { return (document.documentElement.lang || "").slice(0, 2) === "ar"; }
  function L(en, a) { return ar() ? a : en; }
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function navLabel(k) { for (var i = 0; i < NAV.length; i++) if (NAV[i][0] === k) return L(NAV[i][2], NAV[i][3]); return ""; }
  function isAdmin() { return !!(me && me.user && me.user.role === "admin"); }
  function rehome(n) { // items other scripts add to the header later
    if (!n || n.nodeType !== 1 || n === row || n === bar || n === orig) return;
    if (n.querySelector && n.querySelector("#spotfixBell")) { right.insertBefore(n, acct); n.classList.add("sfbell"); return; }
    orig.appendChild(n);
  }
  function build() {
    hd = document.querySelector("body>header"); if (!hd || hd.classList.contains("sfh")) return;
    hd.classList.add("sfh");
    orig = el("div", "sforig"); orig.hidden = true;
    Array.prototype.slice.call(hd.childNodes).forEach(function (n) { orig.appendChild(n); });
    row = el("div", "sfrow");
    var brand = el("a", "sfbrand"); brand.href = P + "/home"; brand.innerHTML = '<img src="/__review/logo.svg" alt=""><span>Spotfix</span>';
    mb = el("button", "sfmb"); mb.type = "button"; mb.setAttribute("aria-expanded", "false"); mb.innerHTML = ICON.menu + "<span></span>";
    nav = el("nav", "sfnav"); nav.id = "sfnav"; mb.setAttribute("aria-controls", "sfnav");
    right = el("div", "sfright");
    openA = el("a", "sfopen"); openA.href = "/"; openA.target = "_blank"; openA.rel = "noopener"; openA.innerHTML = ICON.open + "<span></span>";
    helpA = el("a", "sfhelp"); helpA.href = P + "/guide"; helpA.innerHTML = ICON.help;
    signA = el("a", "sfsign"); signA.href = P + "/login";
    acct = el("div", "sfacct"); acct.hidden = true;
    var ab = el("button", "sfab"); ab.type = "button"; ab.setAttribute("aria-haspopup", "menu"); ab.setAttribute("aria-expanded", "false"); ab.innerHTML = '<span class="sfav"></span><span class="sfan"></span>' + ICON.chev;
    am = el("div", "sfam"); am.hidden = true; am.setAttribute("role", "menu");
    acct.appendChild(ab); acct.appendChild(am);
    var lang = orig.querySelector("#lang");
    right.appendChild(openA); right.appendChild(helpA);
    var bellWrap = orig.querySelector("#spotfixBell"); if (bellWrap && bellWrap.parentNode) { right.appendChild(bellWrap.parentNode); bellWrap.parentNode.classList.add("sfbell"); }
    if (lang) { lang.classList.add("sflang"); right.appendChild(lang); lang.addEventListener("click", function () { setTimeout(paint, 40); }); }
    right.appendChild(signA); right.appendChild(acct);
    row.appendChild(brand); row.appendChild(mb); row.appendChild(nav); row.appendChild(right);
    bar = el("div", "sfcrumbs"); ol = el("ol"); acts = el("div", "sfacts");
    var navc = el("nav"); navc.setAttribute("aria-label", "Breadcrumb"); navc.appendChild(ol);
    var h1 = orig.querySelector("h1"); if (h1) { h1.classList.add("sfsr"); bar.appendChild(h1); }
    bar.appendChild(navc); bar.appendChild(acts);
    // page actions that are not links to other pages
    Array.prototype.slice.call(orig.children).forEach(function (c) {
      if (c === h1 || c.id === "who" || c.classList.contains("who") || c.id === "out" || c.id === "spotfixOut" || c.id === "back" || c.id === "site") return;
      if (c.tagName === "A" && c.getAttribute("href")) return;
      if (c.tagName === "SPAN" && !c.children.length) return;
      acts.appendChild(c);
    });
    hd.appendChild(row); hd.appendChild(bar); hd.appendChild(orig);
    new MutationObserver(function (ms) { ms.forEach(function (m) { Array.prototype.forEach.call(m.addedNodes, rehome); }); }).observe(hd, { childList: true });
    // menus open and close
    mb.onclick = function () { var o = !hd.classList.contains("sfmenu"); hd.classList.toggle("sfmenu", o); mb.setAttribute("aria-expanded", String(o)); };
    ab.onclick = function (e) { e.stopPropagation(); am.hidden = !am.hidden; ab.setAttribute("aria-expanded", String(!am.hidden)); };
    document.addEventListener("click", function (e) { if (!acct.contains(e.target)) { am.hidden = true; ab.setAttribute("aria-expanded", "false"); } if (!row.contains(e.target)) { hd.classList.remove("sfmenu"); mb.setAttribute("aria-expanded", "false"); } setTimeout(crumbs, 80); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") { am.hidden = true; ab.setAttribute("aria-expanded", "false"); hd.classList.remove("sfmenu"); mb.setAttribute("aria-expanded", "false"); } });
    window.addEventListener("hashchange", crumbs);
    var sideTabs = document.getElementById("side"); if (sideTabs) new MutationObserver(crumbs).observe(sideTabs, { attributes: true, subtree: true, attributeFilter: ["aria-selected"] });
    ["site", "title", "back", "top"].forEach(function (id) { var n = document.getElementById(id); if (n) new MutationObserver(function () { setTimeout(crumbs, 30); }).observe(n, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["hidden"] }); });
    function size() { document.documentElement.style.setProperty("--sfh", hd.offsetHeight + "px"); }
    window.addEventListener("resize", size); setTimeout(size, 0); setTimeout(size, 600);
    paint();
    fetch(P + "/api/me").then(function (r) { return r.ok ? r.json() : null; }).then(function (j) { me = j; known = true; paint(); size(); }).catch(function () { known = true; paint(); });
  }
  function paint() {
    if (!hd) return;
    var path = location.pathname.replace(/\/+$/, "");
    nav.textContent = "";
    if (me) NAV.forEach(function (n) {
      if (n[5] && !isAdmin()) return;
      var a = el("a", "", L(n[2], n[3])); a.href = P + n[1]; if (n[4].test(path)) a.setAttribute("aria-current", "page"); nav.appendChild(a);
    });
    nav.setAttribute("aria-label", L("Main", "القائمة الرئيسية"));
    mb.querySelector("span").textContent = L("Menu", "القائمة"); mb.hidden = !me;
    openA.hidden = !me; openA.querySelector("span").textContent = L("Open Site", "فتح الموقع"); openA.title = L("Open the website under test with the Spotfix toolbar", "فتح الموقع الخاضع للاختبار مع شريط Spotfix");
    helpA.title = L("Help: how Spotfix works", "المساعدة: كيف تعمل المنصة"); helpA.setAttribute("aria-label", helpA.title);
    signA.hidden = !known || !!me; signA.textContent = L("Sign In", "تسجيل الدخول");
    acct.hidden = !me;
    if (me && me.user) {
      var nm = me.user.display_name || me.user.username || "", ini = nm.split(/\s+/).filter(Boolean).slice(0, 2).map(function (w) { return w[0]; }).join("").toUpperCase() || "?";
      acct.querySelector(".sfav").textContent = ini; acct.querySelector(".sfan").textContent = nm;
      acct.querySelector(".sfab").setAttribute("aria-label", L("Account: ", "الحساب: ") + nm);
      var role = { admin: L("Administrator", "مدير"), developer: L("Developer", "مطوّر"), tester: L("Tester", "مختبر") }[me.user.role] || me.user.role || "";
      am.textContent = "";
      var mh = el("div", "sfmh"); mh.appendChild(el("b", "", nm)); mh.appendChild(el("span", "", role + (me.org && me.org.name ? " · " + me.org.name : ""))); am.appendChild(mh);
      var items = [[L("My Details", "بياناتي"), P + "/profile"], [L("How Spotfix Works", "كيف تعمل المنصة"), P + "/guide"]];
      if (me.platform) items.push([L("Organizations", "الجهات"), P + "/platform"]);
      items.forEach(function (it) { var a = el("a", "", it[0]); a.href = it[1]; a.setAttribute("role", "menuitem"); am.appendChild(a); });
      var out = el("button", "sfout", L("Sign Out", "تسجيل الخروج")); out.type = "button"; out.setAttribute("role", "menuitem");
      out.onclick = function () { fetch(P + "/api/logout", { method: "POST" }).then(function () { location.href = P + "/login"; }); };
      am.appendChild(out);
    }
    crumbs();
  }
  function crumbs() {
    if (!ol) return;
    var path = location.pathname.replace(/\/+$/, ""), seg = path.split("/")[2] || "home", list = [];
    var first = me ? { t: L("Home", "الرئيسية"), href: P + "/home", home: 1 } : { t: L("Sign In", "تسجيل الدخول"), href: P + "/login" };
    if (seg === "home") list.push({ t: first.t, home: 1 });
    else {
      list.push(first);
      if (seg === "ws") { list.push({ t: navLabel("workshops"), href: P + "/workshops" }); var wn = document.querySelector("#top h2, #top h1, #top .ttl"); list.push({ t: wn && wn.textContent.trim() ? wn.textContent.trim() : L("Workshop", "ورشة العمل") }); }
      else if (seg === "report") { list.push({ t: navLabel("agents"), href: P + "/agents" }); var id = (path.match(/\/run\/(\d+)/) || [])[1], site = document.getElementById("site"); if (site && site.textContent.trim() && !/Loading|…/.test(site.textContent)) list.push({ t: site.textContent.trim() }); list.push({ t: L("Run", "الجولة") + " #" + (id || "") }); }
      else if (seg === "agents") { var m = location.hash.match(/run=(\d+)/); if (m) { list.push({ t: navLabel("agents"), href: P + "/agents" }); list.push({ t: L("Run", "الجولة") + " #" + m[1] }); } else list.push({ t: navLabel("agents") }); }
      else if (seg === "admin") { var tab = document.querySelector('#side [role=tab][aria-selected=true]'); list.push({ t: navLabel("admin"), href: tab ? P + "/admin" : null }); if (tab) list.push({ t: tab.textContent.trim() }); }
      else if (seg === "files") { var back = document.getElementById("back"), ttl = document.getElementById("title"); if (back && !back.hidden && ttl && ttl.textContent.trim()) { list.push({ t: navLabel("files"), click: back }); list.push({ t: ttl.textContent.trim() }); } else list.push({ t: navLabel("files") }); }
      else if (navLabel(seg)) list.push({ t: navLabel(seg) });
      else if (OTHER[seg]) list.push({ t: L(OTHER[seg][0], OTHER[seg][1]) });
    }
    var key = JSON.stringify(list.map(function (c) { return [c.t, c.href || "", !!c.click]; })) + ar();
    if (ol.getAttribute("data-k") === key) return; ol.setAttribute("data-k", key);
    ol.textContent = "";
    list.forEach(function (c, i) {
      var li = el("li"), last = i === list.length - 1;
      if (i) li.insertAdjacentHTML("beforeend", ICON.sep);
      if (last) { var s = el("span", "sfcur", c.t); s.setAttribute("aria-current", "page"); if (c.home) s.insertAdjacentHTML("afterbegin", ICON.home); li.appendChild(s); }
      else if (c.click) { var b = el("button", "sfcl", c.t); b.type = "button"; b.onclick = function () { c.click.click(); }; li.appendChild(b); }
      else if (c.href) { var a = el("a", "", c.t); a.href = c.href; if (c.home) a.insertAdjacentHTML("afterbegin", ICON.home); li.appendChild(a); }
      else li.appendChild(el("span", "sfmid", c.t));
      ol.appendChild(li);
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", build); else build();
})();
