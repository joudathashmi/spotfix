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
    sm.textContent = (ar ? "التفاصيل التقنية" : "Technical Details") + " (" + er.length + (ar ? " أخطاء، " : " page error" + (er.length === 1 ? "" : "s") + ", ") + fl.length + (ar ? " طلبات فاشلة)" : " failed request" + (fl.length === 1 ? "" : "s") + ")"); d.appendChild(sm);
    var row = function (k, v) { if (v === undefined || v === null || v === "") return; var p = document.createElement("div"); p.className = "trow"; var b = document.createElement("b"); b.textContent = k; var sp = document.createElement("span"); sp.textContent = String(v); sp.dir = "ltr"; p.appendChild(b); p.appendChild(sp); d.appendChild(p); };
    var sc = tech.screen || {};
    row(ar ? "نافذة العرض" : "Window", sc.vw && sc.vh ? sc.vw + " x " + sc.vh + (sc.dpr ? " @" + sc.dpr + "x" : "") : ""); row(ar ? "الشاشة" : "Screen", sc.w && sc.h ? sc.w + " x " + sc.h : "");
    row(ar ? "الجهاز" : "Device", (tech.touch ? (ar ? "لمس" : "Touch") : (ar ? "فأرة" : "Mouse")) + (tech.conn ? ", " + tech.conn : "") + (tech.online === false ? ", offline" : ""));
    row(ar ? "اللغة والمنطقة الزمنية" : "Language, Time Zone", [tech.lang, tech.tz].filter(Boolean).join(", ")); row(ar ? "تحميل الصفحة" : "Page Load", tech.load_ms ? (tech.load_ms / 1000).toFixed(1) + " s" : ""); row(ar ? "موضع التمرير" : "Scrolled To", tech.scroll_y ? tech.scroll_y + " px" : ""); row(ar ? "المتصفح" : "Browser", ua);
    var list = function (title, items, fmt) { if (!items.length) return; var h = document.createElement("div"); h.className = "th2"; h.textContent = title; d.appendChild(h); items.forEach(function (x) { var p = document.createElement("div"); p.className = "terr"; p.dir = "ltr"; p.textContent = fmt(x); d.appendChild(p); }); };
    list(ar ? "أخطاء الصفحة" : "Page Errors", er, function (x) { return x.m + (x.at ? "  (" + x.at + ")" : ""); });
    list(ar ? "طلبات فاشلة" : "Failed Requests", fl, function (x) { return (x.s ? x.s : (ar ? "فشل" : "failed")) + "  " + x.u + (x.k ? "  [" + x.k + "]" : ""); });
    return d; };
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
