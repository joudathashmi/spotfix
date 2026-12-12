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
    h.setAttribute("data-home", "1"); h.setAttribute("role", "link"); h.tabIndex = 0; h.style.cursor = "pointer"; h.title = (document.documentElement.lang || "").slice(0, 2) === "ar" ? "الرئيسية" : "Home";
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
      "#spotfixAlerts a{display:block;padding:9px 12px;border-bottom:1px solid #eef1f6;color:inherit;text-decoration:none;overflow-wrap:anywhere}#spotfixAlerts a:hover{background:#f3f6ff}#spotfixAlerts a.un{background:#f3f6ff;font-weight:600}#spotfixAlerts small{display:table;color:#5b6475;font-weight:400;font-size:12px;margin-top:2px}#spotfixAlerts .em{padding:22px 12px;color:#5b6475;text-align:center}";
    document.head.appendChild(st);
    var wrap = document.createElement("span"); wrap.style.cssText = "position:relative;display:inline-flex";
    var btn = document.createElement("button"); btn.id = "spotfixBell"; btn.type = "button"; btn.setAttribute("aria-haspopup", "true"); btn.setAttribute("aria-expanded", "false"); btn.hidden = true;
    btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10 20a2 2 0 0 0 4 0"/></svg><span></span><b hidden></b>';
    var panel = document.createElement("div"); panel.id = "spotfixAlerts"; panel.hidden = true; wrap.appendChild(btn); wrap.appendChild(panel);
    var ref = document.getElementById("lang"); if (ref && ref.parentNode === hd) hd.insertBefore(wrap, ref); else hd.appendChild(wrap);
    var items = [], last = null;
    function paint(j) { last = j; ar = document.documentElement.lang === "ar"; items = j.items; btn.hidden = false; btn.querySelector("span").textContent = T("Alerts", "التنبيهات"); btn.setAttribute("aria-label", T("Alerts", "التنبيهات") + (j.unread ? ": " + j.unread : "")); var c = btn.querySelector("b"); c.hidden = !j.unread; c.textContent = j.unread > 99 ? "99+" : j.unread;
      panel.textContent = ""; var h = document.createElement("div"); h.className = "ah"; var t = document.createElement("span"); t.textContent = T("Alerts", "التنبيهات"); var ra = document.createElement("button"); ra.type = "button"; ra.textContent = T("Mark All Read", "تعليم الكل كمقروء"); ra.hidden = !j.unread;
      ra.onclick = function () { fetch("/__review/api/notifications/read", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).then(load); }; h.appendChild(t); h.appendChild(ra); panel.appendChild(h);
      if (!items.length) { var e = document.createElement("div"); e.className = "em"; e.textContent = T("No alerts yet.", "لا تنبيهات بعد."); panel.appendChild(e); }
      items.forEach(function (n) { var a = document.createElement("a"); a.href = n.link || (n.issue_id ? "/__review/work#i=" + n.issue_id : "/__review/work"); if (!n.read_at) a.className = "un"; a.dir = "auto"; a.textContent = n.text; var s = document.createElement("small"); s.dir = ar ? "rtl" : "ltr"; s.textContent = new Date(n.at).toLocaleString(ar ? "ar-SA-u-ca-gregory-nu-latn" : "en-GB", { dateStyle: "medium", timeStyle: "short" }); a.appendChild(s);
        a.addEventListener("click", function () { if (location.pathname === "/__review/work" && n.issue_id && !n.link) setTimeout(function () { location.reload(); }, 30); }); panel.appendChild(a); }); }
    // A page can switch to Arabic after the alerts arrive: paint them again in its language.
    new MutationObserver(function () { if (last) paint(last); }).observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
    function load() { return fetch("/__review/api/notifications").then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(paint).catch(function () {}); }
    btn.onclick = function () { panel.hidden = !panel.hidden; btn.setAttribute("aria-expanded", String(!panel.hidden)); if (!panel.hidden) load(); };
    document.addEventListener("click", function (e) { if (!wrap.contains(e.target)) { panel.hidden = true; btn.setAttribute("aria-expanded", "false"); } });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") { panel.hidden = true; btn.setAttribute("aria-expanded", "false"); } });
    load(); setInterval(function () { if (document.visibilityState === "visible") load(); }, 60000); window.spotfixBell = load;
  }
  document.addEventListener("DOMContentLoaded", bell); bell();
})();
// ---------- The Spotfix header ----------
// Three zones: brand, primary navigation, utilities and account. The same on every signed-in page.
// The page's own header items stay in the page (out of sight) so its scripts keep working; page actions that are
// not navigation (for example the run picker on a report) move into the breadcrumb band under the header.
(function () {
  var P = "/__review";
  var PRIMARY = [
    { k: "home", href: "/home", en: "Home", ar: "الرئيسية", re: /^\/__review\/home$/ },
    { k: "workspace", en: "Workspace", ar: "مساحة العمل", re: /^\/__review\/(work|tasks|retest)$/, menu: [
      { k: "work", href: "/work", en: "My Work", ar: "عملي", den: "Issues assigned to you, and your updates", dar: "الملاحظات المسندة إليك وتحديثاتك", re: /^\/__review\/work$/ },
      { k: "tasks", href: "/tasks", en: "My Tasks", ar: "مهامي", den: "Tests and data requests with a due date", dar: "طلبات الاختبار والبيانات بموعد محدد", re: /^\/__review\/tasks$/ },
      { k: "retest", href: "/retest", en: "Check What Was Fixed", ar: "التحقق مما أُصلح", den: "Confirm the fixes on issues you reported", dar: "أكّد إصلاح الملاحظات التي سجّلتها", re: /^\/__review\/retest$/ }] },
    { k: "files", href: "/files", en: "Files", ar: "الملفات", re: /^\/__review\/files$/ },
    { k: "workshops", href: "/workshops", en: "Workshops", ar: "ورش العمل", re: /^\/__review\/(workshops|ws)$/ },
    { k: "agents", href: "/agents", en: "AI Agents", ar: "الوكلاء الآليون", re: /^\/__review\/(agents|report\/.*)$/, admin: 1 }
  ];
  var OTHER = { profile: ["My Details", "بياناتي"], platform: ["Organizations", "الجهات"], guide: ["How Spotfix Works", "كيف تعمل المنصة"], docs: ["User Manual", "دليل المستخدم"], admin: ["Admin Panel", "لوحة الإدارة"] };
  var SVG = function (d, extra) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"' + (extra || "") + ">" + d + "</svg>"; };
  var I = {
    menu: SVG('<path d="M4 7h16M4 12h16M4 17h16"/>'), close: SVG('<path d="M6 6l12 12M18 6L6 18"/>'),
    chev: SVG('<path d="M6 9l6 6 6-6"/>', ' class="sfchev"'), sep: SVG('<path d="M9 6l6 6-6 6"/>', ' class="sfsep"'),
    open: SVG('<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>'),
    help: SVG('<circle cx="12" cy="12" r="9"/><path d="M9.6 9.3a2.5 2.5 0 0 1 4.8 1c0 1.7-2.4 2.1-2.4 3.7M12 17.2h.01"/>'),
    shield: SVG('<path d="M12 3l7 3v5c0 4.6-3 8.3-7 10-4-1.7-7-5.4-7-10V6z"/><path d="M9 12l2 2 4-4"/>'),
    home: SVG('<path d="M3 11l9-7 9 7M5 9.5V20h5v-6h4v6h5V9.5"/>'),
    globe: SVG('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z"/>')
  };
  var me = null, known = false, counts = { tasks: 0, retest: 0 }, hd, row, nav, ul, moreLi, moreMenu, util, sheet, mb, openA, admA, helpA, langB, pageLang, acct, ab, am, bar, ol, acts, orig;
  var openDd = null;
  function ar() { return (document.documentElement.lang || "").slice(0, 2) === "ar"; }
  function L(en, a) { return ar() ? a : en; }
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function isAdmin() { return !!(me && me.user && me.user.role === "admin"); }
  function path() { return location.pathname.replace(/\/+$/, ""); }
  function visible(it) { return !it.admin || isAdmin(); }
  function active(it) { return it.re.test(path()); }

  // ----- one dropdown behaviour for every menu: click, keyboard, escape, click outside, one open at a time -----
  function items(menu) { return Array.prototype.slice.call(menu.querySelectorAll("[role=menuitem]")); }
  function closeAll(except) {
    if (openDd && openDd !== except) { openDd.menu.hidden = true; openDd.trigger.setAttribute("aria-expanded", "false"); openDd.wrap.classList.remove("sfopen"); openDd = null; }
    var bp = document.getElementById("spotfixAlerts"), bb = document.getElementById("spotfixBell");
    if (bp && !bp.hidden && (!except || except.kind !== "bell")) { bp.hidden = true; if (bb) bb.setAttribute("aria-expanded", "false"); }
  }
  function place(dd) { // keep the menu inside the viewport
    var m = dd.menu; m.style.insetInlineStart = ""; m.style.insetInlineEnd = ""; m.classList.remove("sfflip");
    if (window.innerWidth <= 640) return;
    var r = m.getBoundingClientRect(), vw = document.documentElement.clientWidth;
    if (r.right > vw - 8 || r.left < 8) m.classList.add("sfflip");
  }
  function dropdown(wrap, trigger, menu, kind) {
    var dd = { wrap: wrap, trigger: trigger, menu: menu, kind: kind };
    trigger.setAttribute("aria-haspopup", "menu"); trigger.setAttribute("aria-expanded", "false");
    if (!menu.id) menu.id = "sfm-" + kind; trigger.setAttribute("aria-controls", menu.id); menu.setAttribute("role", "menu"); menu.hidden = true;
    function open(focus) { closeAll(dd); menu.hidden = false; wrap.classList.add("sfopen"); trigger.setAttribute("aria-expanded", "true"); openDd = dd; place(dd);
      var its = items(menu); if (focus === "first" && its[0]) its[0].focus(); if (focus === "last" && its.length) its[its.length - 1].focus(); }
    function close(back) { if (openDd === dd) openDd = null; menu.hidden = true; wrap.classList.remove("sfopen"); trigger.setAttribute("aria-expanded", "false"); if (back) trigger.focus(); }
    dd.close = close;
    trigger.addEventListener("click", function (e) { e.stopPropagation(); if (menu.hidden) open(e.detail === 0 ? "first" : null); else close(false); });
    trigger.addEventListener("keydown", function (e) { if (e.key === "ArrowDown") { e.preventDefault(); open("first"); } else if (e.key === "ArrowUp") { e.preventDefault(); open("last"); } });
    menu.addEventListener("keydown", function (e) {
      var its = items(menu), i = its.indexOf(document.activeElement);
      if (e.key === "ArrowDown") { e.preventDefault(); (its[i + 1] || its[0]).focus(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); (its[i - 1] || its[its.length - 1]).focus(); }
      else if (e.key === "Home") { e.preventDefault(); its[0].focus(); }
      else if (e.key === "End") { e.preventDefault(); its[its.length - 1].focus(); }
      else if (e.key === "Escape") { e.preventDefault(); close(true); }
      else if (e.key === "Tab") close(false);
    });
    menu.addEventListener("click", function (e) { if (e.target.closest("[role=menuitem]")) close(false); });
    return dd;
  }
  document.addEventListener("click", function (e) { if (openDd && !openDd.wrap.contains(e.target)) closeAll(); if (sheet && !sheet.hidden && !sheet.contains(e.target) && !mb.contains(e.target)) toggleSheet(false); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") { if (openDd) openDd.close(true); if (sheet && !sheet.hidden) { toggleSheet(false); mb.focus(); } } });

  function menuItem(href, label, desc, count, current) {
    var a = el("a", "sfmi"); a.href = href; a.setAttribute("role", "menuitem"); a.tabIndex = -1;
    var t = el("span", "sfmt"); t.appendChild(el("span", "sfml", label)); if (count) { var c = el("span", "sfcnt", count > 99 ? "99+" : String(count)); c.setAttribute("aria-label", count + " " + L("waiting", "بانتظارك")); t.appendChild(c); } a.appendChild(t);
    if (desc) a.appendChild(el("span", "sfmd", desc));
    if (current) a.setAttribute("aria-current", "page");
    return a;
  }

  function build() {
    hd = document.querySelector("body>header"); if (!hd || hd.classList.contains("sfh")) return;
    hd.classList.add("sfh");
    // the page's own language switch (a button, in the header or the admin side rail); found before the header is emptied
    pageLang = document.getElementById("lang"); if (pageLang && !(pageLang.tagName === "BUTTON" || pageLang.tagName === "A")) pageLang = null;
    orig = el("div", "sforig"); orig.hidden = true;
    Array.prototype.slice.call(hd.childNodes).forEach(function (n) { orig.appendChild(n); });
    var skip = el("a", "sfskip"); skip.href = "#"; skip.onclick = function (e) { e.preventDefault(); var t = document.querySelector("main") || document.getElementById("side") || hd.nextElementSibling; if (t) { if (!t.hasAttribute("tabindex")) t.setAttribute("tabindex", "-1"); t.focus(); } };
    row = el("div", "sfrow");
    mb = el("button", "sfmb"); mb.type = "button"; mb.setAttribute("aria-expanded", "false"); mb.setAttribute("aria-controls", "sfsheet"); mb.innerHTML = I.menu;
    var brand = el("a", "sfbrand"); brand.href = P + "/home"; brand.innerHTML = '<img src="/__review/logo.svg" alt="" width="28" height="28"><span>Spotfix</span>';
    nav = el("nav", "sfnav"); ul = el("ul", "sfnl"); ul.setAttribute("role", "list"); nav.appendChild(ul);
    util = el("div", "sfutil");
    openA = el("a", "sfopenb"); openA.href = "/"; openA.target = "_blank"; openA.rel = "noopener"; openA.innerHTML = I.open + "<span></span>";
    admA = el("a", "sfic sfadm"); admA.href = P + "/admin"; admA.innerHTML = I.shield + '<span class="sflbl"></span>';
    helpA = el("a", "sfic sftip"); helpA.href = P + "/docs"; helpA.innerHTML = I.help;
    langB = el("button", "sfic sflang"); langB.type = "button"; langB.setAttribute("translate", "no"); langB.innerHTML = I.globe + '<span class="sflbl"></span>'; langB.hidden = !pageLang;
    langB.onclick = function () { if (pageLang) { pageLang.click(); setTimeout(paint, 40); } };
    acct = el("div", "sfacct sfdd"); ab = el("button", "sfab"); ab.type = "button"; ab.innerHTML = '<span class="sfav" aria-hidden="true"></span><span class="sfan"></span>' + I.chev; am = el("div", "sfmenu sfend"); acct.appendChild(ab); acct.appendChild(am);
    var bellWrap = orig.querySelector("#spotfixBell"); bellWrap = bellWrap && bellWrap.parentNode;
    util.appendChild(openA); util.appendChild(admA); util.appendChild(helpA); if (bellWrap) { bellWrap.classList.add("sfbell"); util.appendChild(bellWrap); } util.appendChild(langB); util.appendChild(acct);
    var signA = el("a", "sfsignin"); signA.href = P + "/login"; signA.hidden = true; util.appendChild(signA);
    row.appendChild(mb); row.appendChild(brand); row.appendChild(nav); row.appendChild(util);
    sheet = el("div", "sfsheet"); sheet.id = "sfsheet"; sheet.hidden = true;
    bar = el("div", "sfcrumbs"); ol = el("ol"); acts = el("div", "sfacts");
    var cn = el("nav", "sfcn"); cn.appendChild(ol);
    var h1 = orig.querySelector("h1"); if (h1) { h1.classList.add("sfsr"); bar.appendChild(h1); }
    bar.appendChild(cn); bar.appendChild(acts);
    Array.prototype.slice.call(orig.children).forEach(function (c) { // page actions that are not links to other pages
      if (c === h1 || c.id === "who" || c.classList.contains("who") || c.id === "out" || c.id === "spotfixOut" || c.id === "back" || c.id === "site" || c === pageLang) return;
      if (c.tagName === "A" && c.getAttribute("href")) return;
      if (c.tagName === "SPAN" && !c.children.length) return;
      acts.appendChild(c);
    });
    hd.appendChild(skip); hd.appendChild(row); hd.appendChild(sheet); hd.appendChild(bar); hd.appendChild(orig);
    if (pageLang && !hd.contains(pageLang)) pageLang.classList.add("sfdup"); // the admin side rail keeps its button for its own script, out of sight
    new MutationObserver(function (ms) { ms.forEach(function (m) { Array.prototype.forEach.call(m.addedNodes, function (n) {
      if (!n || n.nodeType !== 1 || n === row || n === bar || n === orig || n === sheet || n === skip) return;
      if (n.querySelector && n.querySelector("#spotfixBell")) { n.classList.add("sfbell"); util.insertBefore(n, langB); return; }
      orig.appendChild(n); }); }); }).observe(hd, { childList: true });
    // the bell joins the one-open-at-a-time rule
    document.addEventListener("click", function (e) { var bb = document.getElementById("spotfixBell"); if (bb && bb.contains(e.target)) { if (openDd) openDd.close(false); if (!sheet.hidden) toggleSheet(false); } }, true);
    mb.onclick = function (e) { e.stopPropagation(); toggleSheet(sheet.hidden); };
    dropdown(acct, ab, am, "account");
    window.addEventListener("hashchange", crumbs);
    var side = document.getElementById("side"); if (side) new MutationObserver(crumbs).observe(side, { attributes: true, subtree: true, attributeFilter: ["aria-selected"] });
    ["site", "title", "back", "top"].forEach(function (id) { var n = document.getElementById(id); if (n) new MutationObserver(function () { setTimeout(crumbs, 30); }).observe(n, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["hidden"] }); });
    document.addEventListener("click", function () { setTimeout(crumbs, 80); });
    if (window.ResizeObserver) new ResizeObserver(function () { fit(); size(); }).observe(row); else window.addEventListener("resize", function () { fit(); size(); });
    paint();
    fetch(P + "/api/me").then(function (r) { return r.ok ? r.json() : null; }).then(function (j) { me = j; known = true; paint(); if (j) loadCounts(); }).catch(function () { known = true; paint(); });
  }
  function size() { if (hd) document.documentElement.style.setProperty("--sfh", hd.offsetHeight + "px"); }
  function loadCounts() {
    fetch(P + "/api/tasks").then(function (r) { return r.ok ? r.json() : null; }).then(function (d) { if (d && d.pending) { counts.tasks = d.pending; paint(); } }).catch(function () {});
    fetch(P + "/api/retests").then(function (r) { return r.ok ? r.json() : null; }).then(function (d) { if (d && d.issues && d.issues.length) { counts.retest = d.issues.length; paint(); } }).catch(function () {});
  }
  function toggleSheet(on) { if (on) closeAll(); sheet.hidden = !on; mb.setAttribute("aria-expanded", String(!!on)); hd.classList.toggle("sfsheeton", !!on); mb.innerHTML = on ? I.close : I.menu; mb.setAttribute("aria-label", on ? L("Close menu", "إغلاق القائمة") : L("Open menu", "فتح القائمة")); if (on) { var f = sheet.querySelector("a,button"); if (f) f.focus(); } }

  function paint() {
    if (!hd) return;
    var signed = !!me;
    // primary navigation
    ul.textContent = ""; nav.setAttribute("aria-label", L("Main", "القائمة الرئيسية"));
    PRIMARY.forEach(function (it, idx) {
      if (!signed || !visible(it)) return;
      var li = el("li", "sfli"); li.setAttribute("data-i", idx);
      var lab = L(it.en, it.ar), on = active(it);
      if (it.menu) {
        li.classList.add("sfdd");
        var b = el("button", "sfi"); b.type = "button"; b.innerHTML = '<span class="t" data-l=""></span><span class="sfdot" hidden></span>' + I.chev;
        b.querySelector(".t").textContent = lab; b.querySelector(".t").setAttribute("data-l", lab);
        var n = counts.tasks + counts.retest; if (n) { var d = b.querySelector(".sfdot"); d.hidden = false; d.textContent = n > 99 ? "99+" : n; d.setAttribute("aria-label", n + " " + L("waiting for you", "بانتظارك")); }
        if (on) { b.classList.add("sfon"); b.setAttribute("aria-current", "page"); }
        var m = el("div", "sfmenu sfstart"); m.id = "sfm-workspace";
        it.menu.forEach(function (s) { m.appendChild(menuItem(P + s.href, L(s.en, s.ar), L(s.den, s.dar), s.k === "tasks" ? counts.tasks : s.k === "retest" ? counts.retest : 0, active(s))); });
        li.appendChild(b); li.appendChild(m); dropdown(li, b, m, "workspace");
      } else {
        var a = el("a", "sfi"); a.href = P + it.href; a.innerHTML = '<span class="t"></span>'; a.querySelector(".t").textContent = lab; a.querySelector(".t").setAttribute("data-l", lab);
        if (on) { a.classList.add("sfon"); a.setAttribute("aria-current", "page"); }
        li.appendChild(a);
      }
      ul.appendChild(li);
    });
    // overflow menu for items that do not fit
    moreLi = el("li", "sfli sfdd sfmore"); moreLi.hidden = true;
    var mbn = el("button", "sfi"); mbn.type = "button"; mbn.innerHTML = '<span class="t"></span>' + I.chev; mbn.querySelector(".t").textContent = L("More", "المزيد"); mbn.querySelector(".t").setAttribute("data-l", L("More", "المزيد"));
    moreMenu = el("div", "sfmenu sfend"); moreMenu.id = "sfm-more"; moreLi.appendChild(mbn); moreLi.appendChild(moreMenu); ul.appendChild(moreLi); dropdown(moreLi, mbn, moreMenu, "more");
    // utilities
    var t;
    openA.hidden = !signed; openA.querySelector("span").textContent = L("Open Site", "فتح الموقع");
    openA.setAttribute("aria-label", L("Open Site (opens the website under test in a new tab)", "فتح الموقع (يفتح الموقع الخاضع للاختبار في تبويب جديد)"));
    openA.classList.add("sftipc"); openA.setAttribute("data-tip", L("Open Site", "فتح الموقع")); admA.classList.add("sftipc"); admA.setAttribute("data-tip", L("Admin Panel", "لوحة الإدارة"));
    admA.hidden = !isAdmin(); admA.querySelector(".sflbl").textContent = L("Admin", "الإدارة"); admA.setAttribute("aria-label", L("Admin Panel", "لوحة الإدارة"));
    if (/^\/__review\/admin$/.test(path())) admA.setAttribute("aria-current", "page"); else admA.removeAttribute("aria-current");
    helpA.setAttribute("aria-label", L("Help and user manual", "المساعدة ودليل المستخدم")); helpA.setAttribute("data-tip", L("Help", "المساعدة")); helpA.hidden = !known;
    if (/^\/__review\/docs$/.test(path())) helpA.setAttribute("aria-current", "page"); else helpA.removeAttribute("aria-current");
    var sk = hd && hd.querySelector(".sfskip"); if (sk) sk.textContent = L("Skip to content", "انتقل إلى المحتوى");
    var hh = document.querySelector("[data-home]"); if (hh) hh.title = L("Home", "الرئيسية");
    if (pageLang) { t = (pageLang.textContent || "").trim(); langB.querySelector(".sflbl").textContent = t || (ar() ? "English" : "عربي"); langB.querySelector(".sflbl").setAttribute("lang", /[؀-ۿ]/.test(t) ? "ar" : "en"); langB.setAttribute("aria-label", ar() ? "Switch the language to English" : "التبديل إلى العربية"); }
    var bb = document.getElementById("spotfixBell"); if (bb) { bb.setAttribute("data-tip", L("Alerts", "التنبيهات")); }
    // account
    acct.hidden = !signed;
    var si = util.querySelector(".sfsignin"); si.hidden = !known || signed; si.textContent = L("Sign In", "تسجيل الدخول");
    if (signed && me.user) {
      var nm = me.user.display_name || me.user.username || "", ini = nm.split(/\s+/).filter(Boolean).slice(0, 2).map(function (w) { return w[0]; }).join("").toUpperCase() || "?";
      ab.querySelector(".sfav").textContent = ini; ab.querySelector(".sfan").textContent = nm; ab.setAttribute("aria-label", L("Account menu for ", "قائمة حساب ") + nm);
      var role = { admin: L("Administrator", "مدير"), developer: L("Developer", "مطوّر"), tester: L("Tester", "مختبر") }[me.user.role] || me.user.role || "";
      am.textContent = "";
      var mh = el("div", "sfmh"); mh.appendChild(el("b", "", nm)); mh.appendChild(el("span", "", role + (me.org && me.org.name ? ", " + me.org.name : ""))); am.appendChild(mh);
      am.appendChild(menuItem(P + "/profile", L("My Details", "بياناتي"), "", 0, /\/profile$/.test(path())));
      if (isAdmin()) am.appendChild(menuItem(P + "/admin", L("Admin Panel", "لوحة الإدارة"), "", 0, /\/admin$/.test(path())));
      if (me.platform) am.appendChild(menuItem(P + "/platform", L("Organizations", "الجهات"), "", 0, /\/platform$/.test(path())));
      am.appendChild(menuItem(P + "/docs", L("User Manual", "دليل المستخدم"), "", 0, /\/docs$/.test(path())));
      var out = el("button", "sfmi sfout"); out.type = "button"; out.setAttribute("role", "menuitem"); out.tabIndex = -1; out.appendChild(el("span", "sfml", L("Sign Out", "تسجيل الخروج")));
      out.onclick = function () { fetch(P + "/api/logout", { method: "POST" }).then(function () { location.href = P + "/login"; }); };
      am.appendChild(out);
    }
    // phone sheet: everything in the header, in one list
    sheet.textContent = ""; mb.hidden = !signed; mb.setAttribute("aria-label", sheet.hidden ? L("Open menu", "فتح القائمة") : L("Close menu", "إغلاق القائمة"));
    if (signed) {
      var sl = el("nav", "sfsl"); sl.setAttribute("aria-label", L("Main", "القائمة الرئيسية"));
      PRIMARY.forEach(function (it) { if (!visible(it)) return;
        if (it.menu) { sl.appendChild(el("div", "sfsh", L(it.en, it.ar))); it.menu.forEach(function (s) { var a = menuItem(P + s.href, L(s.en, s.ar), "", s.k === "tasks" ? counts.tasks : s.k === "retest" ? counts.retest : 0, active(s)); a.removeAttribute("role"); a.removeAttribute("tabindex"); a.classList.add("sfsub"); sl.appendChild(a); }); }
        else { var a = menuItem(P + it.href, L(it.en, it.ar), "", 0, active(it)); a.removeAttribute("role"); a.removeAttribute("tabindex"); sl.appendChild(a); } });
      sl.appendChild(el("div", "sfsdiv"));
      var o2 = menuItem("/", L("Open Site", "فتح الموقع"), "", 0, false); o2.target = "_blank"; o2.rel = "noopener"; o2.removeAttribute("role"); o2.removeAttribute("tabindex"); sl.appendChild(o2);
      if (isAdmin()) { var a2 = menuItem(P + "/admin", L("Admin Panel", "لوحة الإدارة"), "", 0, /\/admin$/.test(path())); a2.removeAttribute("role"); a2.removeAttribute("tabindex"); sl.appendChild(a2); }
      var h2 = menuItem(P + "/docs", L("Help And Manual", "المساعدة والدليل"), "", 0, false); h2.removeAttribute("role"); h2.removeAttribute("tabindex"); sl.appendChild(h2);
      if (pageLang) { var l2 = el("button", "sfmi"); l2.type = "button"; l2.appendChild(el("span", "sfml", ar() ? "English" : "عربي")); l2.onclick = function () { pageLang.click(); setTimeout(function () { paint(); toggleSheet(false); }, 40); }; sl.appendChild(l2); }
      sheet.appendChild(sl);
    }
    fit(); crumbs(); size();
  }
  // priority navigation: items that do not fit move into More, the active one stays visible as long as possible
  function fit() {
    if (!ul || !moreLi) return;
    var lis = Array.prototype.filter.call(ul.children, function (x) { return x !== moreLi; });
    lis.forEach(function (x) { x.hidden = false; }); moreLi.hidden = true; moreMenu.textContent = "";
    if (window.innerWidth <= 768 || !lis.length) return;
    if (ul.scrollWidth <= nav.clientWidth + 1) return;
    moreLi.hidden = false;
    var order = lis.slice().reverse().filter(function (x) { return !x.querySelector(".sfon"); }).concat(lis.filter(function (x) { return x.querySelector(".sfon"); }));
    var hidden = [];
    for (var k = 0; k < order.length && ul.scrollWidth > nav.clientWidth + 1; k++) { if (order[k] === lis[0]) continue; order[k].hidden = true; hidden.push(order[k]); }
    lis.forEach(function (x) { if (!x.hidden) return; var it = PRIMARY[+x.getAttribute("data-i")];
      if (it.menu) it.menu.forEach(function (s) { moreMenu.appendChild(menuItem(P + s.href, L(s.en, s.ar), "", s.k === "tasks" ? counts.tasks : s.k === "retest" ? counts.retest : 0, active(s))); });
      else moreMenu.appendChild(menuItem(P + it.href, L(it.en, it.ar), "", 0, active(it))); });
    moreLi.querySelector(".sfi").classList.toggle("sfon", hidden.some(function (x) { return PRIMARY[+x.getAttribute("data-i")] && active(PRIMARY[+x.getAttribute("data-i")]); }));
  }
  function crumbs() {
    if (!ol) return;
    var p = path(), seg = p.split("/")[2] || "home", list = [], navLabel = function (k) { for (var i = 0; i < PRIMARY.length; i++) { if (PRIMARY[i].k === k) return L(PRIMARY[i].en, PRIMARY[i].ar); if (PRIMARY[i].menu) for (var j = 0; j < PRIMARY[i].menu.length; j++) if (PRIMARY[i].menu[j].k === k) return L(PRIMARY[i].menu[j].en, PRIMARY[i].menu[j].ar); } return ""; };
    var first = me ? { t: L("Home", "الرئيسية"), href: P + "/home", home: 1 } : { t: L("Sign In", "تسجيل الدخول"), href: P + "/login" };
    if (seg === "home") list.push({ t: first.t, home: 1 });
    else {
      list.push(first);
      if (seg === "work" || seg === "tasks" || seg === "retest") { list.push({ t: L("Workspace", "مساحة العمل") }); list.push({ t: navLabel(seg) }); }
      else if (seg === "ws") { list.push({ t: navLabel("workshops"), href: P + "/workshops" }); var wn = document.querySelector("#top h2, #top h1, #top .ttl"); list.push({ t: wn && wn.textContent.trim() ? wn.textContent.trim() : L("Workshop", "ورشة العمل") }); }
      else if (seg === "report") { list.push({ t: navLabel("agents"), href: P + "/agents" }); var id = (p.match(/\/run\/(\d+)/) || [])[1], site = document.getElementById("site"); if (site && site.textContent.trim() && !/Loading|…/.test(site.textContent)) list.push({ t: site.textContent.trim() }); list.push({ t: L("Run", "الجولة") + " #" + (id || "") }); }
      else if (seg === "agents") { var m = location.hash.match(/run=(\d+)/); if (m) { list.push({ t: navLabel("agents"), href: P + "/agents" }); list.push({ t: L("Run", "الجولة") + " #" + m[1] }); } else list.push({ t: navLabel("agents") }); }
      else if (seg === "docs") { var dt = document.querySelector("#art h1"); list.push({ t: L(OTHER.docs[0], OTHER.docs[1]), href: dt ? P + "/docs" : null }); if (dt && dt.textContent.trim()) list.push({ t: dt.textContent.trim() }); }
      else if (seg === "admin") { var tab = document.querySelector('#side [role=tab][aria-selected=true]'); list.push({ t: L(OTHER.admin[0], OTHER.admin[1]), href: tab ? P + "/admin" : null }); if (tab) list.push({ t: tab.textContent.trim() }); }
      else if (seg === "files") { var back = document.getElementById("back"), ttl = document.getElementById("title"); if (back && !back.hidden && ttl && ttl.textContent.trim()) { list.push({ t: navLabel("files"), click: back }); list.push({ t: ttl.textContent.trim() }); } else list.push({ t: navLabel("files") }); }
      else if (navLabel(seg)) list.push({ t: navLabel(seg) });
      else if (OTHER[seg]) list.push({ t: L(OTHER[seg][0], OTHER[seg][1]) });
    }
    var key = JSON.stringify(list.map(function (c) { return [c.t, c.href || "", !!c.click]; })) + ar();
    if (ol.getAttribute("data-k") === key) return; ol.setAttribute("data-k", key);
    ol.parentNode.setAttribute("aria-label", L("Breadcrumb", "مسار التنقل"));
    ol.textContent = "";
    list.forEach(function (c, i) {
      var li = el("li"), last = i === list.length - 1;
      if (i) li.insertAdjacentHTML("beforeend", I.sep);
      if (last) { var s = el("span", "sfcur", c.t); s.setAttribute("aria-current", "page"); if (c.home) s.insertAdjacentHTML("afterbegin", I.home); li.appendChild(s); }
      else if (c.click) { var b = el("button", "sfcl", c.t); b.type = "button"; b.onclick = function () { c.click.click(); }; li.appendChild(b); }
      else if (c.href) { var a = el("a", "", c.t); a.href = c.href; if (c.home) a.insertAdjacentHTML("afterbegin", I.home); li.appendChild(a); }
      else li.appendChild(el("span", "sfmid", c.t));
      ol.appendChild(li);
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", build); else build();
})();
