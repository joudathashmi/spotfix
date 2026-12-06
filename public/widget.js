// Spotfix tester widget. Injected into every page served through the gateway.
(function () {
  "use strict";
  if (window.top !== window.self || window.__reviewWidget) return;
  window.__reviewWidget = true;
  var API = "/__review/api", TARGET = window.__REVIEW_TARGET || "";
  var T = {
    en: { report: "Report Issue", pick: "Click the part of the page that has the problem. Press Esc to cancel.", capturing: "Taking screenshot...", title: "New Issue", selected: "Selected Element",
      type: "Type", severity: "Severity", now: "What Is There Now", should: "What It Should Be (optional)", comment: "Comment", commentPh: "Describe the problem and what you expected.",
      save: "Save Issue", cancel: "Cancel", saving: "Saving...", saved: "Saved as ", needComment: "Write a comment before saving.", noShot: "The screenshot could not be taken. The issue will be saved without it.",
      onPage: "Issues On This Page", menu: "Menu", guide: "How It Works", files: "Files", homeTip: "Back to the testing platform home", tipReport: "Point at anything that is wrong", tipList: "What is already logged here", tipMenu: "Guide, exact screenshots, sign out", tipFiles: "Review images and data files", tipAdmin: "Issues, coverage, activity, users", tipHide: "Hide the toolbar", tipShow: "Show the testing toolbar", tipHelp: "Show the quick tour", drag: "Drag to move. Double-click to reset.", next: "Next", gotIt: "Got It", skip: "Skip", tour: [["You Are Testing This Site", "This is the real site, opened inside the testing platform. Browse it as you normally would."], ["Spot A Problem?", "Press the green button in the toolbar, then click the exact text, number, image or button that is wrong."], ["That Is All", "Describe it and save. A screenshot is attached for you. The toolbar can be dragged anywhere or hidden."]], exactOff: "Turn On Exact Screenshots", exactOn: "Exact Screenshots: On", exactHelp: "Your browser will ask you to share this tab. Choose this tab. Screenshots then match your screen exactly until the page is reloaded.", exactBad: "Exact screenshots need this tab to be shared, not a window or screen. Try again and choose this tab.", sent: "Your saved issues go to the administrator for review.", none: "No issues logged on this page yet.", signOut: "Sign Out", admin: "Admin Panel", repick: "Pick Again", offline: "Could not save. Check your connection and press Save again. Your text is kept.",
      signedOut: "Your session ended. Sign in again in a new tab, then press Save.", lang: "عربي", shot: "Screenshot",
      types: { content: "Content", data: "Data", design: "Design", functional: "Functional", translation: "Translation", other: "Other" },
      sev: { low: "Low", medium: "Medium", high: "High", critical: "Critical" },
      st: { new: "New", confirmed: "Confirmed", needs_clarification: "Needs Clarification", rejected: "Rejected", duplicate: "Duplicate", sent_to_dev: "Sent To Developers", fixed: "Fixed", retest_passed: "Retest Passed" } },
    ar: { report: "تسجيل ملاحظة", pick: "انقر على الجزء الذي فيه المشكلة. اضغط Esc للإلغاء.", capturing: "جارٍ التقاط الصورة...", title: "ملاحظة جديدة", selected: "العنصر المحدد",
      type: "النوع", severity: "الأهمية", now: "النص الحالي", should: "النص الصحيح (اختياري)", comment: "التعليق", commentPh: "اشرح المشكلة وما كنت تتوقعه.",
      save: "حفظ الملاحظة", cancel: "إلغاء", saving: "جارٍ الحفظ...", saved: "تم الحفظ برقم ", needComment: "اكتب تعليقاً قبل الحفظ.", noShot: "تعذر التقاط الصورة. سيتم حفظ الملاحظة بدونها.",
      onPage: "ملاحظات هذه الصفحة", menu: "القائمة", guide: "كيف تعمل المنصة", files: "الملفات", homeTip: "العودة إلى الصفحة الرئيسية للمنصة", tipReport: "أشر إلى أي شيء خاطئ", tipList: "ما سُجل هنا من قبل", tipMenu: "الدليل واللقطات المطابقة وتسجيل الخروج", tipFiles: "مراجعة الصور وملفات البيانات", tipAdmin: "الملاحظات والتغطية والنشاط والمستخدمون", tipHide: "إخفاء الشريط", tipShow: "إظهار شريط الاختبار", tipHelp: "عرض الجولة السريعة", drag: "اسحب للتحريك. انقر مرتين للإعادة.", next: "التالي", gotIt: "فهمت", skip: "تخطي", tour: [["أنت تختبر هذا الموقع", "هذا هو الموقع الحقيقي مفتوحاً داخل منصة الاختبار. تصفحه كالمعتاد."], ["وجدت مشكلة؟", "اضغط الزر الأخضر في الشريط ثم انقر على النص أو الرقم أو الصورة أو الزر الخاطئ تحديداً."], ["هذا كل شيء", "اشرح المشكلة واحفظ. تُرفق لقطة الشاشة تلقائياً. يمكن سحب الشريط إلى أي مكان أو إخفاؤه."]], exactOff: "تفعيل اللقطات المطابقة", exactOn: "اللقطات المطابقة: مفعلة", exactHelp: "سيطلب المتصفح مشاركة هذا التبويب. اختر هذا التبويب. بعدها تطابق اللقطات شاشتك تماماً حتى إعادة تحميل الصفحة.", exactBad: "اللقطات المطابقة تحتاج مشاركة هذا التبويب وليس نافذة أو شاشة. حاول مرة أخرى واختر هذا التبويب.", sent: "تصل ملاحظاتك المحفوظة إلى المدير للمراجعة.", none: "لا توجد ملاحظات مسجلة على هذه الصفحة.", signOut: "تسجيل الخروج", admin: "لوحة الإدارة", repick: "اختيار من جديد", offline: "تعذر الحفظ. تحقق من الاتصال واضغط حفظ مرة أخرى. النص محفوظ.",
      signedOut: "انتهت الجلسة. سجل الدخول في تبويب جديد ثم اضغط حفظ.", lang: "English", shot: "لقطة الشاشة",
      types: { content: "محتوى", data: "بيانات", design: "تصميم", functional: "وظيفي", translation: "ترجمة", other: "أخرى" },
      sev: { low: "منخفضة", medium: "متوسطة", high: "عالية", critical: "حرجة" },
      st: { new: "جديدة", confirmed: "مؤكدة", needs_clarification: "تحتاج توضيحاً", rejected: "مرفوضة", duplicate: "مكررة", sent_to_dev: "أرسلت للمطورين", fixed: "تم الإصلاح", retest_passed: "نجح إعادة الاختبار" } }
  };
  var lang = "en"; try { lang = localStorage.getItem("__review_lang") || ((document.documentElement.lang || "").indexOf("ar") === 0 ? "ar" : "en"); } catch (e) {}
  function t(k) { return T[lang][k]; }

  var host = document.createElement("div"); host.id = "__review_host";
  host.style.cssText = "position:fixed;inset:0;z-index:2147483647;pointer-events:none;";
  var root = host.attachShadow({ mode: "open" });
  var css = document.createElement("style");
  css.textContent =
    "*{box-sizing:border-box;font-family:'Segoe UI',Inter,Arial,Tahoma,sans-serif}" +
    "@keyframes drop{from{opacity:0;transform:translate(-50%,-18px) scale(.96)}to{opacity:1;transform:translate(-50%,0) scale(1)}}" +
    "@keyframes rise{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}" +
    "@keyframes riseC{from{opacity:0;transform:translate(-50%,8px)}to{opacity:1;transform:translate(-50%,0)}}" +
    "@keyframes slide{from{opacity:0;transform:translateX(24px)}to{opacity:1;transform:none}}" +
    "@keyframes glow{0%,100%{box-shadow:0 0 0 0 rgba(26,60,255,.45)}50%{box-shadow:0 0 0 7px rgba(26,60,255,0)}}" +
    "@keyframes pop{0%{transform:scale(.4);opacity:0}70%{transform:scale(1.15)}100%{transform:scale(1);opacity:1}}" +
    "@keyframes dots{0%,20%{opacity:.2}50%{opacity:1}100%{opacity:.2}}" +
    "@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}" +
    "button{font:inherit;cursor:pointer;border:0;background:none;color:inherit}" +
    "button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible{outline:2px solid #1a3cff;outline-offset:2px}" +
    /* floating toolbar */
    ".bar{position:fixed;top:10px;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:2px;padding:6px;border-radius:16px;pointer-events:auto;color:#0b1220;font-size:13.5px;max-width:calc(100vw - 16px);" +
      "background:rgba(255,255,255,.93);-webkit-backdrop-filter:blur(16px) saturate(1.6);backdrop-filter:blur(16px) saturate(1.6);border:1px solid rgba(11,18,32,.10);box-shadow:0 16px 44px rgba(11,18,32,.26),0 2px 6px rgba(11,18,32,.10);animation:drop .5s cubic-bezier(.2,.9,.3,1.15) both}" +
    ".bar.moved{animation:none;transform:none}" +
    ".grip{width:14px;align-self:stretch;cursor:grab;border-radius:8px;background-image:radial-gradient(rgba(11,18,32,.38) 1.2px,transparent 1.4px);background-size:6px 6px;background-position:center;opacity:.7;touch-action:none}.grip:active{cursor:grabbing}" +
    ".brand{display:flex;align-items:center;gap:8px;padding:6px 10px 6px 6px;border-radius:11px;font-weight:700;letter-spacing:.2px;white-space:nowrap}.brand:hover{background:rgba(11,18,32,.06)}" +
    ".mark{width:26px;height:26px;border-radius:8px;background:url(/__review/logo.svg) center/contain no-repeat;display:block;flex:none}.mark svg{display:none}" +
    ".site{font:700 11px ui-monospace,Menlo,Consolas,monospace;padding:4px 8px;border-radius:7px;background:rgba(11,18,32,.06);color:#3b4456;max-width:150px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}" +
    ".sep{width:1px;align-self:stretch;margin:4px 4px;background:rgba(11,18,32,.12)}" +
    ".tb{position:relative;display:flex;align-items:center;gap:7px;padding:8px 11px;border-radius:11px;font-weight:600;white-space:nowrap;transition:background .15s,transform .15s}" +
    ".tb:hover{background:rgba(11,18,32,.07);transform:translateY(-1px)}.tb svg,.mark svg{width:16px;height:16px;flex:none}" +
    ".tb.go{background:#1a3cff;color:#fff;padding:8px 14px;animation:none;box-shadow:none}.tb.go:hover{background:#0f2fe0}" +
    ".kbd{font:600 10.5px ui-monospace,Menlo,Consolas,monospace;padding:1px 5px;border-radius:5px;background:rgba(255,255,255,.18);border:1px solid rgba(255,255,255,.35)}" +
    ".tb[data-tip]:hover::after{content:attr(data-tip);position:absolute;top:calc(100% + 10px);left:50%;transform:translateX(-50%);background:#0b1220;color:#fff;font-weight:500;font-size:12px;padding:5px 9px;border-radius:7px;white-space:nowrap;box-shadow:0 6px 18px rgba(0,0,0,.35);pointer-events:none}" +
    ".mini{position:fixed;top:10px;left:50%;transform:translateX(-50%);pointer-events:auto;width:44px;height:44px;border-radius:14px;background:rgba(255,255,255,.95);border:1px solid rgba(11,18,32,.10);display:grid;place-items:center;box-shadow:0 12px 30px rgba(11,18,32,.25)}.mini.moved{transform:none}" +
    "@media (max-width:860px){.tb .lb,.brand .nm,.kbd,.site{display:none}.tb.go .lb{display:inline}.tb{padding:9px}}@media (max-width:480px){.bar{gap:0;padding:5px}.tb{padding:8px 7px}.brand{padding:4px 6px 4px 4px}.tb.go{padding:8px 10px}}" +
    /* first-use coach card */
    ".coach{position:fixed;top:68px;left:50%;transform:translateX(-50%);width:min(380px,calc(100vw - 24px));pointer-events:none;color:#0b1220;border-radius:16px;padding:14px 16px;background:#fff;border:1px solid rgba(26,60,255,.3);box-shadow:0 20px 50px rgba(11,18,32,.28);animation:riseC .4s .35s both;font-size:14px;line-height:1.45}" +
    ".coach:before{content:'';position:absolute;top:-7px;left:50%;margin-left:-7px;width:13px;height:13px;transform:rotate(45deg);background:#fff;border-left:1px solid rgba(26,60,255,.3);border-top:1px solid rgba(26,60,255,.3)}" +
    ".coach b{display:block;font-size:15px;margin-bottom:3px}.coach .row{display:flex;align-items:center;gap:10px;margin-top:10px}.coach .dots{display:flex;gap:5px;margin-inline-end:auto}.coach .dots i{width:7px;height:7px;border-radius:50%;background:rgba(11,18,32,.18)}.coach .dots i.on{background:#1a3cff}" +
    ".coach button{pointer-events:auto;padding:6px 14px;border-radius:9px;font-weight:700;font-size:13px}.coach .nx{background:#1a3cff;color:#fff}.coach .sk{color:#5b6475}.coach span{color:#3b4456}" +
    /* picking */
    ".hint{position:fixed;top:12px;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:10px;background:#fff;color:#0b1220;padding:10px 16px;border-radius:14px;font-size:14px;font-weight:600;border:1px solid rgba(26,60,255,.3);box-shadow:0 16px 40px rgba(11,18,32,.3);max-width:92vw;animation:drop .3s both}" +
    ".hint .pulse{width:9px;height:9px;border-radius:50%;background:#1a3cff;animation:none}.hint .ld i{display:inline-block;width:5px;height:5px;margin:0 2px;border-radius:50%;background:#1a3cff;animation:dots 1s infinite}.hint .ld i:nth-child(2){animation-delay:.15s}.hint .ld i:nth-child(3){animation-delay:.3s}" +
    ".hint .ok{width:22px;height:22px;border-radius:50%;background:#12b76a;color:#fff;display:grid;place-items:center;animation:pop .35s both}.hint .ok svg{width:14px;height:14px}" +
    ".box{position:fixed;border-radius:4px;pointer-events:none;transition:left .07s,top .07s,width .07s,height .07s;box-shadow:0 0 0 2.5px #1a3cff,0 0 0 9999px rgba(11,18,32,.5)}" +
    ".tag{position:fixed;pointer-events:none;background:#1a3cff;color:#fff;font:700 11.5px ui-monospace,Menlo,Consolas,monospace;padding:3px 8px;border-radius:6px;max-width:280px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
    /* side panel */
    ".panel{position:fixed;top:12px;bottom:12px;inset-inline-end:12px;width:min(410px,calc(100vw - 24px));background:#fff;color:#0b1220;pointer-events:auto;border-radius:18px;overflow:hidden;box-shadow:0 24px 60px rgba(0,0,0,.4);display:flex;flex-direction:column;font-size:14px;animation:slide .3s cubic-bezier(.2,.9,.3,1) both}" +
    ".ph{display:flex;justify-content:space-between;align-items:center;padding:14px 18px;color:#0b1220;background:#fff;border-bottom:1px solid #e3e7ef;border-top:4px solid #1a3cff}.ph h2{margin:0;font-size:16px}" +
    ".pb{padding:16px 18px;overflow:auto;flex:1;display:flex;flex-direction:column;gap:11px}" +
    ".pf{padding:12px 18px;border-top:1px solid #e3e7ef;display:flex;gap:8px;align-items:center;flex-wrap:wrap;background:#f7f9fc}" +
    ".panel button{border-radius:10px;font-weight:600}" +
    "button.p{background:#1a3cff;color:#fff;padding:9px 16px;font-size:14px;box-shadow:none}button.p:hover{background:#0f2fe0}button.p:disabled{opacity:.6;cursor:default}" +
    "button.s{padding:7px 11px;font-size:12.5px;border:1px solid #c5d0cc;color:#24353b;background:#fff}button.s:hover{border-color:#1a3cff}" +
    "label{font-size:12.5px;font-weight:600;color:#4a5b5f;display:block;margin-bottom:4px}" +
    "input,select,textarea{width:100%;font-size:14px;padding:8px 10px;border:1px solid #c5d0cc;border-radius:9px;background:#fff;color:#0b1220;transition:border-color .15s,box-shadow .15s}" +
    "input:focus,select:focus,textarea:focus{border-color:#1a3cff;box-shadow:0 0 0 3px rgba(26,60,255,.15);outline:0}" +
    "textarea{min-height:74px;resize:vertical}.two{display:grid;grid-template-columns:1fr 1fr;gap:10px}" +
    ".q{border-inline-start:3px solid #d92d20;background:#f4f6fb;padding:8px 11px;border-radius:0 9px 9px 0;max-height:84px;overflow:auto;overflow-wrap:anywhere;font-size:13px}" +
    ".thumb{max-width:100%;border:1px solid #d5dedb;border-radius:10px}" +
    ".msg{font-size:13px;color:#b42318;flex-basis:100%}.msg.ok{color:#1e7a45}" +
    ".it{border:1px solid #d5dedb;border-radius:10px;padding:9px 11px;font-size:13px}.it b{font-size:12px}.it small{color:#5d6b6f;display:block}" +
    ".who{font-size:12px;color:#5b6475}";
  root.appendChild(css);
  var ui = document.createElement("div"); root.appendChild(ui);
  function el(tag, props, kids) { var n = document.createElement(tag); for (var k in props || {}) { if (k === "text") n.textContent = props[k]; else if (k === "cls") n.className = props[k]; else n[k] = props[k]; } (kids || []).forEach(function (c) { if (c) n.appendChild(c); }); return n; }

  var IC = { flag: '<path d="M4 21V4m0 1h11l-1.5 4L15 13H4"/>', list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>', file: '<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8zM14 3v5h5"/>', gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18"/>', help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 1-1 1.7M12 17h.01"/>', up: '<path d="m6 15 6-6 6 6"/>', check: '<path d="m5 12 5 5 9-10"/>', mark: '<path d="M4 12a8 8 0 1 1 3 6.2L4 20l1-3.6A8 8 0 0 1 4 12zM9 12l2 2 4-4"/>' };
  function icon(n) { var s = document.createElement("span"); s.style.display = "contents"; s.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + IC[n] + "</svg>"; return s; }
  function tb(ic, label, tip, on, cls) { var b = el("button", { cls: "tb" + (cls ? " " + cls : ""), onclick: on }, [icon(ic), el("span", { cls: "lb", text: label })]); if (tip) b.setAttribute("data-tip", tip); b.setAttribute("aria-label", label); return b; }
  function store(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } }
  var pos = null; try { pos = JSON.parse(store("__review_pos") || "null"); } catch (e) {}
  var collapsed = store("__review_min") === "1", tourStep = store("__review_tour") === "1" ? -1 : 0;
  function place(n) { if (pos) { n.classList.add("moved"); n.style.left = Math.max(4, Math.min(window.innerWidth - 60, pos.x)) + "px"; n.style.top = Math.max(4, Math.min(window.innerHeight - 50, pos.y)) + "px"; } }
  function dragify(grip, bar) {
    var st = null;
    grip.addEventListener("pointerdown", function (e) { var r = bar.getBoundingClientRect(); st = { dx: e.clientX - r.left, dy: e.clientY - r.top }; try { grip.setPointerCapture(e.pointerId); } catch (x) {} e.preventDefault(); });
    grip.addEventListener("pointermove", function (e) { if (!st) return; pos = { x: e.clientX - st.dx, y: e.clientY - st.dy }; place(bar); });
    grip.addEventListener("pointerup", function () { if (st) { st = null; store("__review_pos", JSON.stringify(pos)); } });
    grip.addEventListener("dblclick", function () { pos = null; store("__review_pos", "null"); render(); });
  }
  var siteName = "";
  var alerts = 0;
  var me = null, state = "idle", picked = null, shot = null, draft = { type: "content", severity: "medium", should: "", comment: "" }, h2cLoading = null;

  function fetchJson(method, url, body) {
    return fetch(url, { method: method, credentials: "same-origin", headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var e = new Error(j.error || "Request failed"); e.status = r.status; throw e; } return j; }); });
  }
  function pagePath() { return location.pathname + location.search + location.hash; }
  function selectorOf(n) {
    if (n.id && /^[A-Za-z][\w-]*$/.test(n.id) && document.querySelectorAll("#" + n.id).length === 1) return "#" + n.id;
    var parts = [];
    while (n && n.nodeType === 1 && n !== document.body && parts.length < 14) {
      var tag = n.tagName.toLowerCase(), i = 1, s = n;
      while ((s = s.previousElementSibling)) if (s.tagName === n.tagName) i++;
      parts.unshift(tag + ":nth-of-type(" + i + ")"); n = n.parentElement;
    }
    return "body > " + parts.join(" > ");
  }
  function textOf(n) { var v = (n.tagName === "INPUT" || n.tagName === "TEXTAREA") ? (n.value || n.placeholder || "") : (n.innerText || n.textContent || ""); if (!v && n.tagName === "IMG") v = "[image] " + (n.alt || n.src); return v.replace(/\s+/g, " ").trim().slice(0, 4000); }

  function loadH2c() {
    if (window.html2canvas) return Promise.resolve();
    if (!h2cLoading) h2cLoading = new Promise(function (ok, bad) { var s = document.createElement("script"); s.src = "/__review/vendor/html2canvas-pro.min.js"; s.onload = ok; s.onerror = function () { h2cLoading = null; bad(new Error("load")); }; document.head.appendChild(s); });
    return h2cLoading;
  }
  // Screenshot of what the tester sees right now, with a red box around the selected element.
  function capture(rect) {
    var vw = window.innerWidth, vh = window.innerHeight;
    var work = loadH2c().then(function () {
      return window.html2canvas(document.documentElement, { x: window.scrollX, y: window.scrollY, width: vw, height: vh, windowWidth: vw, windowHeight: vh, scale: 1, useCORS: true, logging: false,
        ignoreElements: function (n) { return n === host; } });
    }).then(function (c) {
      var g = c.getContext("2d"), k = c.width / vw;
      g.lineWidth = 4 * k; g.strokeStyle = "#d92d20"; g.strokeRect(rect.x * k, rect.y * k, rect.w * k, rect.h * k);
      g.fillStyle = "rgba(217,45,32,.10)"; g.fillRect(rect.x * k, rect.y * k, rect.w * k, rect.h * k);
      var out = c;
      if (c.width > 1600) { out = document.createElement("canvas"); out.width = 1600; out.height = Math.round(c.height * 1600 / c.width); out.getContext("2d").drawImage(c, 0, 0, out.width, out.height); }
      return { data: out.toDataURL("image/jpeg", 0.82), w: out.width, h: out.height };
    });
    var timeout = new Promise(function (ok) { setTimeout(function () { ok(null); }, 20000); });
    return Promise.race([work, timeout]).catch(function () { return null; });
  }

  // Exact mode: the tester shares this tab once, and screenshots are real frames of the screen.
  var stream = null, video = null;
  function exactAvailable() { return !!(window.isSecureContext && navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia); }
  function stopExact() { if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); stream = null; video = null; }
  function startExact() {
    return navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: "browser" }, audio: false, preferCurrentTab: true, selfBrowserSurface: "include" }).then(function (s) {
      var track = s.getVideoTracks()[0], set = track.getSettings ? track.getSettings() : {};
      if (set.displaySurface && set.displaySurface !== "browser") { s.getTracks().forEach(function (t) { t.stop(); }); throw new Error("surface"); }
      stream = s; track.onended = function () { stream = null; video = null; };
      video = document.createElement("video"); video.muted = true; video.srcObject = s; return video.play();
    });
  }
  function captureExact(rect) {
    ui.style.visibility = "hidden";
    return new Promise(function (ok) { setTimeout(ok, 400); }).then(function () {
      var vw = window.innerWidth, c = document.createElement("canvas");
      if (!video || !video.videoWidth) throw new Error("no frame");
      var scale = Math.min(1, 1600 / video.videoWidth); c.width = Math.round(video.videoWidth * scale); c.height = Math.round(video.videoHeight * scale);
      var g = c.getContext("2d"), k = c.width / vw; g.drawImage(video, 0, 0, c.width, c.height);
      g.lineWidth = 4 * k; g.strokeStyle = "#d92d20"; g.strokeRect(rect.x * k, rect.y * k, rect.w * k, rect.h * k);
      g.fillStyle = "rgba(217,45,32,.10)"; g.fillRect(rect.x * k, rect.y * k, rect.w * k, rect.h * k);
      return { data: c.toDataURL("image/jpeg", 0.82), w: c.width, h: c.height, exact: true };
    }).then(function (r) { ui.style.visibility = ""; return r; }, function () { ui.style.visibility = ""; return null; });
  }

  // ----- pick mode -----
  var box = null, tagEl = null;
  function onMove(e) { var n = e.target; if (n === host || !(n instanceof Element)) return; var r = n.getBoundingClientRect(); box.style.cssText = "left:" + r.left + "px;top:" + r.top + "px;width:" + r.width + "px;height:" + r.height + "px";
    if (tagEl) { var tx = textOf(n).slice(0, 34); tagEl.textContent = n.tagName.toLowerCase() + (tx ? "  " + tx : ""); tagEl.style.display = "block"; tagEl.style.left = Math.max(4, Math.min(window.innerWidth - 290, r.left)) + "px"; tagEl.style.top = (r.top > 30 ? r.top - 26 : Math.min(window.innerHeight - 26, r.bottom + 6)) + "px"; } }
  // Block the site's own handlers while picking. Touch events are not cancelled, so the phone still produces the click we listen for.
  function swallow(e) { if (e.target === host) return; if (e.type.indexOf("touch") !== 0) e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); }
  function onClick(e) {
    if (e.target === host) return; swallow(e);
    var n = e.target; if (!(n instanceof Element)) return;
    var r = n.getBoundingClientRect();
    picked = { selector: selectorOf(n), tag: n.tagName.toLowerCase(), text: textOf(n), rect: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) },
      path: pagePath(), title: document.title, viewport: { w: window.innerWidth, h: window.innerHeight, scrollY: Math.round(window.scrollY), dpr: window.devicePixelRatio || 1 }, page_lang: document.documentElement.lang || "" };
    stopPick(); state = "capturing"; render();
    (stream ? captureExact(picked.rect).then(function (s) { return s || capture(picked.rect); }) : capture(picked.rect)).then(function (s) { shot = s; state = "form"; render(); });
  }
  function onKey(e) { if (e.key === "Escape") { stopPick(); state = "idle"; render(); } }
  var EVTS = ["mousedown", "mouseup", "pointerdown", "pointerup", "touchstart", "touchend", "dblclick", "contextmenu", "submit"];
  function startPick() { if (tourStep >= 0) { tourStep = -1; store("__review_tour", "1"); } state = "pick"; render(); document.addEventListener("mousemove", onMove, true); document.addEventListener("click", onClick, true); document.addEventListener("keydown", onKey, true); EVTS.forEach(function (n) { document.addEventListener(n, swallow, true); }); document.documentElement.style.cursor = "crosshair"; }
  function stopPick() { document.removeEventListener("mousemove", onMove, true); document.removeEventListener("click", onClick, true); document.removeEventListener("keydown", onKey, true); EVTS.forEach(function (n) { document.removeEventListener(n, swallow, true); }); document.documentElement.style.cursor = ""; }

  function field(label, control) { var w = el("div"); var l = el("label", { text: label }); w.appendChild(l); w.appendChild(control); return w; }
  function select(map, value, on) { var s = el("select"); Object.keys(map).forEach(function (k) { s.appendChild(el("option", { value: k, text: map[k] })); }); s.value = value; s.onchange = function () { on(s.value); }; return s; }

  function render() {
    ui.textContent = ""; ui.dir = lang === "ar" ? "rtl" : "ltr";
    if (!me) return;
    if (state === "idle") {
      if (collapsed) {
        var mini = el("button", { cls: "mini", onclick: function () { collapsed = false; store("__review_min", "0"); render(); } }, [el("span", { cls: "mark" }, [icon("mark")])]);
        mini.setAttribute("aria-label", t("tipShow")); mini.title = t("tipShow"); place(mini); ui.appendChild(mini); return;
      }
      var grip = el("div", { cls: "grip", title: t("drag") });
      var home = el("button", { cls: "brand", title: t("homeTip"), onclick: function () { location.href = "/__review/home"; } }, [el("span", { cls: "mark" }, [icon("mark")]), el("span", { cls: "nm", text: "Spotfix" })]);
      var b = tb("flag", t("report"), t("tipReport"), startPick, "go"); b.appendChild(el("span", { cls: "kbd", text: "Alt R" }));
      var l = tb("list", me.role === "admin" ? t("onPage") : t("menu"), me.role === "admin" ? t("tipList") : t("tipMenu"), function () { state = "list"; render(); });
      var fl = tb("file", t("files"), t("tipFiles"), function () { location.href = "/__review/files"; });
      var adm = me.role === "admin" ? tb("gear", t("admin"), t("tipAdmin"), function () { location.href = "/__review/admin"; }) : null;
      var g = tb("globe", t("lang"), null, function () { lang = lang === "ar" ? "en" : "ar"; try { localStorage.setItem("__review_lang", lang); } catch (e) {} render(); });
      var hp = tb("help", "", t("tipHelp"), function () { tourStep = 0; render(); }); hp.setAttribute("aria-label", t("tipHelp"));
      var hide = tb("up", "", t("tipHide"), function () { collapsed = true; store("__review_min", "1"); render(); }); hide.setAttribute("aria-label", t("tipHide"));
      var alertBtn = alerts > 0 ? el("button", { cls: "tb", title: "Alerts", onclick: function () { location.href = "/__review/work"; } }, [el("span", { cls: "lb", text: "Alerts", style: "display:inline" }), el("span", { text: String(alerts), style: "margin-inline-start:6px;display:inline-block;min-width:18px;padding:0 5px;border-radius:999px;background:#b42318;color:#fff;font:700 11.5px/18px sans-serif;text-align:center" })]) : null;
      var siteChip = siteName ? el("span", { cls: "site", text: siteName, title: siteName }) : null;
      var bar = el("div", { cls: "bar" }, [grip, home, siteChip, alertBtn, el("span", { cls: "sep" }), b, l, fl, adm, el("span", { cls: "sep" }), g, hp, hide]);
      bar.setAttribute("role", "toolbar"); place(bar); dragify(grip, bar); ui.appendChild(bar);
      if (tourStep >= 0 && !pos) {
        var steps = t("tour"), sx = steps[tourStep], dots = el("span", { cls: "dots" });
        steps.forEach(function (_, i) { dots.appendChild(el("i", { cls: i === tourStep ? "on" : "" })); });
        var done = function () { tourStep = -1; store("__review_tour", "1"); render(); };
        var last = tourStep === steps.length - 1;
        ui.appendChild(el("div", { cls: "coach" }, [el("b", { text: sx[0] }), el("span", { text: sx[1] }), el("div", { cls: "row" }, [dots,
          last ? null : el("button", { cls: "sk", text: t("skip"), onclick: done }),
          el("button", { cls: "nx", text: last ? t("gotIt") : t("next"), onclick: function () { if (last) done(); else { tourStep++; render(); } } })])]));
      }
    } else if (state === "pick") {
      box = el("div", { cls: "box" }); tagEl = el("div", { cls: "tag" }); tagEl.style.display = "none"; ui.appendChild(box); ui.appendChild(tagEl); ui.appendChild(el("div", { cls: "hint" }, [el("span", { cls: "pulse" }), el("span", { text: t("pick") })]));
    } else if (state === "capturing") {
      var ld = el("span", { cls: "ld" }, [el("i"), el("i"), el("i")]); ui.appendChild(el("div", { cls: "hint" }, [ld, el("span", { text: t("capturing") })]));
    } else if (state === "form") {
      var msg = el("div", { cls: "msg" });
      var now = el("div", { cls: "q", text: picked.text || "<" + picked.tag + ">" });
      var should = el("textarea", { value: draft.should, oninput: function () { draft.should = should.value; } }); should.style.minHeight = "52px";
      var comment = el("textarea", { value: draft.comment, placeholder: t("commentPh"), oninput: function () { draft.comment = comment.value; } });
      var save = el("button", { cls: "p", text: t("save") });
      save.onclick = function () {
        if (!draft.comment.trim()) { msg.className = "msg"; msg.textContent = t("needComment"); comment.focus(); return; }
        save.disabled = true; save.textContent = t("saving"); msg.textContent = "";
        fetchJson("POST", API + "/issues", { path: picked.path, title: picked.title, selector: picked.selector, tag: picked.tag, element_text: picked.text, expected_text: draft.should, comment: draft.comment,
          type: draft.type, severity: draft.severity, rect: picked.rect, viewport: picked.viewport, page_lang: picked.page_lang, screenshot: shot ? shot.data : null, shot_w: shot ? shot.w : 0, shot_h: shot ? shot.h : 0 })
          .then(function (j) { draft.should = ""; draft.comment = ""; picked = null; shot = null; state = "done"; render(j.code); })
          .catch(function (e) { save.disabled = false; save.textContent = t("save"); msg.className = "msg"; msg.textContent = e.status === 401 ? t("signedOut") : (e.status ? e.message : t("offline")); });
      };
      var body = [field(t("selected"), now),
        el("div", { cls: "two" }, [field(t("type"), select(T[lang].types, draft.type, function (v) { draft.type = v; })), field(t("severity"), select(T[lang].sev, draft.severity, function (v) { draft.severity = v; }))]),
        field(t("should"), should), field(t("comment"), comment)];
      if (shot) body.push(field(t("shot"), el("img", { cls: "thumb", src: shot.data, alt: "" }))); else body.push(el("div", { cls: "msg", text: t("noShot") }));
      ui.appendChild(el("div", { cls: "panel" }, [
        el("div", { cls: "ph" }, [el("h2", { text: t("title") }), el("span", { cls: "who", text: me.display_name })]),
        el("div", { cls: "pb" }, body),
        el("div", { cls: "pf" }, [save, el("button", { cls: "s", text: t("repick"), onclick: function () { startPick(); } }), el("button", { cls: "s", text: t("cancel"), onclick: function () { state = "idle"; render(); } }), msg])]));
      comment.focus();
    } else if (state === "done") {
      ui.appendChild(el("div", { cls: "hint" }, [el("span", { cls: "ok" }, [icon("check")]), el("span", { text: t("saved") + arguments[0] })]));
      setTimeout(function () { if (state === "done") { state = "idle"; render(); } }, 2200);
    } else if (state === "list") {
      var list = el("div", { cls: "pb" });
      var foot = [el("button", { cls: "s", text: t("cancel"), onclick: function () { state = "idle"; render(); } }),
        el("button", { cls: "s", text: t("files"), onclick: function () { window.open("/__review/files", "_blank"); } }),
        el("button", { cls: "s", text: t("guide"), onclick: function () { window.open("/__review/guide", "_blank"); } }),
        exactAvailable() ? el("button", { cls: "s", text: stream ? t("exactOn") : t("exactOff"), onclick: function () {
          if (stream) { stopExact(); render(); return; }
          startExact().then(function () { render(); }, function (e) { if (e && e.message === "surface") { list.appendChild(el("div", { cls: "msg", text: t("exactBad") })); } });
        } }) : null,
        el("button", { cls: "s", text: t("signOut"), onclick: function () { fetchJson("POST", API + "/logout").then(function () { location.href = "/__review/login"; }); } })];
      if (me.role === "admin") foot.push(el("button", { cls: "s", text: t("admin"), onclick: function () { window.open("/__review/admin", "_blank"); } }));
      ui.appendChild(el("div", { cls: "panel" }, [el("div", { cls: "ph" }, [el("h2", { text: me.role === "admin" ? t("onPage") : t("menu") }), el("span", { cls: "who", text: me.display_name })]), list, el("div", { cls: "pf" }, foot.filter(Boolean))]));
      if (exactAvailable() && !stream) list.appendChild(el("div", { cls: "who", text: t("exactHelp") }));
      if (me.role !== "admin") { list.appendChild(el("div", { text: t("sent") })); return; }
      fetchJson("GET", API + "/issues?path=" + encodeURIComponent(location.pathname)).then(function (j) {
        if (!j.issues.length) { list.appendChild(el("div", { text: t("none") })); return; }
        j.issues.forEach(function (i) {
          list.appendChild(el("div", { cls: "it" }, [el("b", { text: i.code + " · " + T[lang].st[i.status] + " · " + T[lang].sev[i.severity] }), el("div", { text: i.comment }), el("small", { text: i.tester + (i.element_text ? " · “" + i.element_text.slice(0, 80) + "”" : "") })]));
        });
      }).catch(function () {});
    }
  }

  // Forms that post to the real site's full address are sent through the gateway instead.
  document.addEventListener("submit", function (e) {
    if (state === "pick" || !window.__reviewFix) return;
    var f = e.target; if (f && f.getAttribute && f.getAttribute("action")) { var n = window.__reviewFix(f.action); if (n !== f.action) f.action = n; }
  }, true);
  // Alt+R starts reporting from anywhere on the page.
  document.addEventListener("keydown", function (e) { if (me && state === "idle" && e.altKey && !e.ctrlKey && !e.metaKey && (e.code === "KeyR")) { e.preventDefault(); startPick(); } }, true);
  // Keep links that point at the real site inside the gateway.
  document.addEventListener("click", function (e) {
    if (state === "pick" || !TARGET) return;
    var a = e.target && e.target.closest && e.target.closest("a[href]");
    if (a) { var n = window.__reviewFix ? window.__reviewFix(a.href) : a.href; if (n !== a.href) a.href = n; }
  }, true);

  function mount() { (document.body || document.documentElement).appendChild(host); }
  if (document.body) mount(); else document.addEventListener("DOMContentLoaded", mount);
  // Some single-page apps replace the whole body; put the widget back if that happens.
  setInterval(function () { if (!host.isConnected && document.body) mount(); }, 1500);
  // Tell the server which page is open, so the administrator can see what has been covered. One call per page change.
  var lastSeen = null;
  function reportVisit() { var pth = location.pathname; if (pth === lastSeen || pth.indexOf("/__review") === 0) return; lastSeen = pth; setTimeout(function () { fetchJson("POST", API + "/visit", { path: pth, title: document.title }).catch(function () {}); }, 900); }
  fetchJson("GET", API + "/me").then(function (j) { me = j.user; TARGET = j.target || TARGET; siteName = (j.site && j.site.name) || ""; render(); var pollAlerts = function () { fetchJson("GET", API + "/notifications").then(function (n) { if (n && n.unread !== alerts) { alerts = n.unread || 0; if (state === "idle" && tourStep < 0) render(); } }).catch(function () {}); }; pollAlerts(); setInterval(function () { if (document.visibilityState === "visible") pollAlerts(); }, 60000); if (j.track) { reportVisit(); setInterval(reportVisit, 1500); } }).catch(function () {});
})();
