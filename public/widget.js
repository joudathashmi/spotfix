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
      onPage: "Issues On This Page", menu: "Menu", guide: "How It Works", files: "Files", homeTip: "Back to the testing platform home", tipReport: "Point at anything that is wrong", tipList: "What is already logged here", tipMenu: "Guide, exact screenshots, sign out", tipFiles: "Review images and data files", tipAdmin: "Issues, coverage, activity, users", tipHide: "Hide the toolbar", tipShow: "Show the testing toolbar", tipHelp: "Show the quick tour", drag: "Drag to move. Double-click to reset.", next: "Next", gotIt: "Got It", skip: "Skip", tour: [["You Are Testing This Site", "This is the real site, opened inside the testing platform. Browse it as you normally would."], ["Spot A Problem?", "Press Report Issue in the toolbar, then click the exact text, number, image or button that is wrong."], ["That Is All", "Describe it and save. A screenshot is attached for you. The toolbar can be dragged anywhere or hidden."]], exactOff: "Turn On Exact Screenshots", exactOn: "Exact Screenshots: On", exactHelp: "Your browser will ask you to share this tab. Choose this tab. Screenshots then match your screen exactly until the page is reloaded.", exactBad: "Exact screenshots need this tab to be shared, not a window or screen. Try again and choose this tab.", sent: "Your saved issues go to the administrator for review.", none: "No issues logged on this page yet.", signOut: "Sign Out", admin: "Admin Panel", repick: "Pick Again", offline: "Could not save. Check your connection and press Save again. Your text is kept.",
      signedOut: "Your session ended. Sign in again in a new tab, then press Save.", lang: "عربي", shot: "Screenshot",
      types: { content: "Content", data: "Data", design: "Design", functional: "Functional", translation: "Translation", other: "Other" },
      sev: { low: "Low", medium: "Medium", high: "High", critical: "Critical" },
      st: { new: "New", confirmed: "Confirmed", needs_clarification: "Needs Clarification", rejected: "Rejected", duplicate: "Duplicate", sent_to_dev: "Sent To Developers", fixed: "Fixed", retest_passed: "Retest Passed" } },
    ar: { report: "تسجيل ملاحظة", pick: "انقر على الجزء الذي فيه المشكلة. اضغط Esc للإلغاء.", capturing: "جارٍ التقاط الصورة...", title: "ملاحظة جديدة", selected: "العنصر المحدد",
      type: "النوع", severity: "الأهمية", now: "النص الحالي", should: "النص الصحيح (اختياري)", comment: "التعليق", commentPh: "اشرح المشكلة وما كنت تتوقعه.",
      save: "حفظ الملاحظة", cancel: "إلغاء", saving: "جارٍ الحفظ...", saved: "تم الحفظ برقم ", needComment: "اكتب تعليقاً قبل الحفظ.", noShot: "تعذر التقاط الصورة. سيتم حفظ الملاحظة بدونها.",
      onPage: "ملاحظات هذه الصفحة", menu: "القائمة", guide: "كيف تعمل المنصة", files: "الملفات", homeTip: "العودة إلى الصفحة الرئيسية للمنصة", tipReport: "أشر إلى أي شيء خاطئ", tipList: "ما سُجل هنا من قبل", tipMenu: "الدليل واللقطات المطابقة وتسجيل الخروج", tipFiles: "مراجعة الصور وملفات البيانات", tipAdmin: "الملاحظات والتغطية والنشاط والمستخدمون", tipHide: "إخفاء الشريط", tipShow: "إظهار شريط الاختبار", tipHelp: "عرض الجولة السريعة", drag: "اسحب للتحريك. انقر مرتين للإعادة.", next: "التالي", gotIt: "فهمت", skip: "تخطي", tour: [["أنت تختبر هذا الموقع", "هذا هو الموقع الحقيقي مفتوحاً داخل منصة الاختبار. تصفحه كالمعتاد."], ["وجدت مشكلة؟", "اضغط «تسجيل ملاحظة» في الشريط ثم انقر على النص أو الرقم أو الصورة أو الزر الخاطئ تحديداً."], ["هذا كل شيء", "اشرح المشكلة واحفظ. تُرفق لقطة الشاشة تلقائياً. يمكن سحب الشريط إلى أي مكان أو إخفاؤه."]], exactOff: "تفعيل اللقطات المطابقة", exactOn: "اللقطات المطابقة: مفعلة", exactHelp: "سيطلب المتصفح مشاركة هذا التبويب. اختر هذا التبويب. بعدها تطابق اللقطات شاشتك تماماً حتى إعادة تحميل الصفحة.", exactBad: "اللقطات المطابقة تحتاج مشاركة هذا التبويب وليس نافذة أو شاشة. حاول مرة أخرى واختر هذا التبويب.", sent: "تصل ملاحظاتك المحفوظة إلى المدير للمراجعة.", none: "لا توجد ملاحظات مسجلة على هذه الصفحة.", signOut: "تسجيل الخروج", admin: "لوحة الإدارة", repick: "اختيار من جديد", offline: "تعذر الحفظ. تحقق من الاتصال واضغط حفظ مرة أخرى. النص محفوظ.",
      signedOut: "انتهت الجلسة. سجل الدخول في تبويب جديد ثم اضغط حفظ.", lang: "English", shot: "لقطة الشاشة",
      types: { content: "محتوى", data: "بيانات", design: "تصميم", functional: "وظيفي", translation: "ترجمة", other: "أخرى" },
      sev: { low: "منخفضة", medium: "متوسطة", high: "عالية", critical: "حرجة" },
      st: { new: "جديدة", confirmed: "مؤكدة", needs_clarification: "تحتاج توضيحاً", rejected: "مرفوضة", duplicate: "مكررة", sent_to_dev: "أرسلت للمطورين", fixed: "تم الإصلاح", retest_passed: "نجحت إعادة الاختبار" } }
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
    ".vv{position:fixed;left:0;top:0;width:var(--sfvw);height:var(--sfvh);transform:translate(var(--sfvx),var(--sfvy));pointer-events:none}" +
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
    // Small screens: counts sit on their icon, Report Issue shortens, and the bar scrolls sideways rather than running off the screen.
    ".tb.go .lbs{display:none}@media (max-width:860px){.tb .cnt{position:absolute;top:1px;inset-inline-end:0;margin:0!important;min-width:16px!important;padding:0 4px!important;font:700 10px/16px sans-serif!important}}" +
    "@media (max-width:480px){.bar{overflow-x:auto;scrollbar-width:none}.bar::-webkit-scrollbar{display:none}}@media (max-width:400px){.tb.go .lb{display:none}.tb.go .lbs{display:inline}}@media (max-width:370px){.tb.hp{display:none}}" +
    /* first-use coach card */
    ".coach{position:fixed;top:68px;left:50%;transform:translateX(-50%);width:min(380px,calc(100vw - 24px));pointer-events:none;color:#0b1220;border-radius:16px;padding:14px 16px;background:#fff;border:1px solid rgba(26,60,255,.3);box-shadow:0 20px 50px rgba(11,18,32,.28);animation:riseC .4s .35s both;font-size:14px;line-height:1.45}" +
    ".coach:before{content:'';position:absolute;top:-7px;left:50%;margin-left:-7px;width:13px;height:13px;transform:rotate(45deg);background:#fff;border-left:1px solid rgba(26,60,255,.3);border-top:1px solid rgba(26,60,255,.3)}" +
    ".coach b{display:block;font-size:15px;margin-bottom:3px}.coach .row{display:flex;align-items:center;gap:10px;margin-top:10px}.coach .dots{display:flex;gap:5px;margin-inline-end:auto}.coach .dots i{width:7px;height:7px;border-radius:50%;background:rgba(11,18,32,.18)}.coach .dots i.on{background:#1a3cff}" +
    ".coach button{pointer-events:auto;padding:6px 14px;border-radius:9px;font-weight:700;font-size:13px}.coach .nx{background:#1a3cff;color:#fff}.coach .sk{color:#5b6475}.coach span{color:#3b4456}" +
    /* picking */
    ".hint{position:fixed;top:12px;left:50%;transform:translateX(-50%);width:max-content;max-width:calc(100vw - 24px);display:flex;align-items:center;gap:10px;background:#fff;color:#0b1220;padding:10px 16px;border-radius:14px;font-size:14px;font-weight:600;border:1px solid rgba(26,60,255,.3);box-shadow:0 16px 40px rgba(11,18,32,.3);max-width:92vw;animation:drop .3s both}" +
    ".hint .pulse{width:9px;height:9px;border-radius:50%;background:#1a3cff;animation:none}.hint .ld i{display:inline-block;width:5px;height:5px;margin:0 2px;border-radius:50%;background:#1a3cff;animation:dots 1s infinite}.hint .ld i:nth-child(2){animation-delay:.15s}.hint .ld i:nth-child(3){animation-delay:.3s}" +
    ".hint .ok{width:22px;height:22px;border-radius:50%;background:#12b76a;color:#fff;display:grid;place-items:center;animation:pop .35s both}.hint .ok svg{width:14px;height:14px}" +
    ".hint.pk{pointer-events:none;transition:opacity .15s}.hint.pk.thru{opacity:.3}.hint.pk .hx{pointer-events:auto}" +
    ".hint .hx{border:1px solid #d5dbe8;background:#fff;color:#0b1220;border-radius:9px;padding:5px 12px;font-size:13px;font-weight:700;cursor:pointer}.hint .hx:hover{background:#f1f4fa}" +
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
    ".who{font-size:12px;color:#5b6475}" +
    "button.it{display:block;width:100%;text-align:start;background:#fff;color:#0b1220;cursor:pointer;font:inherit;font-size:13px}button.it:hover{border-color:#1a3cff;background:#f6f8fd}button.it.mine{border-inline-start:4px solid #1a3cff}" +
    ".it .cm{font-weight:600;margin:3px 0;overflow:hidden;text-overflow:ellipsis;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}" +
    ".pl{display:inline-block;padding:1px 8px;border-radius:999px;font-size:11px;font-weight:700;background:#e8ecf5;color:#33415c;margin-inline-end:5px}.pl.open{background:#fff3d6;color:#7a5200}.pl.done{background:#e4f5ea;color:#0a6b35}.pl.sev-critical,.pl.sev-high{background:#fde4e1;color:#a11a10}" +
    ".seg{display:flex;gap:6px}.seg button{flex:1;padding:6px 8px;font-size:12.5px;border:1px solid #c5d0cc;background:#fff;color:#24353b;border-radius:8px}.seg button[aria-pressed=true]{background:#1a3cff;border-color:#1a3cff;color:#fff}" +
    ".sec{border-top:1px solid #e3e7ef;padding-top:10px}.sec>b{display:block;font-size:11px;letter-spacing:.05em;text-transform:uppercase;color:#6a7385;margin-bottom:6px}" +
    ".rw{display:flex;gap:6px;flex-wrap:wrap;align-items:center}.rw select,.rw input{flex:1;min-width:120px;padding:7px 8px;border:1px solid #c5d0cc;border-radius:8px;font:inherit;font-size:13px;background:#fff;color:#0b1220}" +
    ".th{display:flex;gap:8px;flex-wrap:wrap}.th figure{margin:0;width:calc(50% - 4px)}.th img{width:100%;border:1px solid #d5dedb;border-radius:8px;cursor:zoom-in;display:block}.th figcaption{font-size:11px;color:#5d6b6f;margin-top:2px}" +
    ".cmt{font-size:12.5px;border-inline-start:3px solid #e3e7ef;padding-inline-start:8px}.cmt small{color:#5d6b6f;display:block}" +
    "button.go2{background:#1a3cff;color:#fff;border-color:#1a3cff}.kvs{font-size:12.5px;color:#33415c;line-height:1.6}" +
    ".pins{position:fixed;inset:0;pointer-events:none;z-index:1}.pin{position:fixed;pointer-events:auto;min-width:26px;height:26px;padding:0 6px;border-radius:13px 13px 13px 3px;border:2px solid #fff;background:#1a3cff;color:#fff;font:700 12px/22px -apple-system,Segoe UI,Arial,sans-serif;text-align:center;cursor:pointer;box-shadow:0 3px 10px rgba(0,0,0,.35);transition:transform .12s}.pin:hover{transform:scale(1.18)}.pin.s-critical,.pin.s-high{background:#d92d20}.pin.s-medium{background:#d97706}.pin.fixed{background:#12a150}.pin.mine{outline:2px solid #1a3cff;outline-offset:1px}" +
    ".tip2{position:fixed;pointer-events:none;max-width:260px;background:#0b1220;color:#fff;font:500 12.5px/1.4 -apple-system,Segoe UI,Arial,sans-serif;padding:7px 10px;border-radius:8px;box-shadow:0 8px 22px rgba(0,0,0,.35)}.tip2 b{display:block;font-size:11.5px;opacity:.8}" +
    ".draw{position:fixed;inset:0;background:rgba(11,18,32,.82);pointer-events:auto;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:12px}.draw canvas{max-width:100%;background:#fff;border-radius:8px;touch-action:none;cursor:crosshair;box-shadow:0 12px 40px rgba(0,0,0,.5)}" +
    ".dbar{display:flex;gap:6px;flex-wrap:wrap;justify-content:center;background:#fff;border-radius:12px;padding:8px}.dbar button{padding:8px 12px;font-size:13px;border:1px solid #c5d0cc;background:#fff;color:#24353b;border-radius:8px}.dbar button[aria-pressed=true]{background:#1a3cff;border-color:#1a3cff;color:#fff}.dbar button.p{background:#1a3cff;border-color:#1a3cff;color:#fff}.dbar .dh{color:#5d6b6f;font-size:12px;align-self:center;padding:0 6px}" +
    ".techline{font-size:12px;color:#5d6b6f}";
  root.appendChild(css);
  var pinLayer = document.createElement("div"); pinLayer.className = "pins"; root.appendChild(pinLayer);
  var ui = document.createElement("div"); root.appendChild(ui);
  // Phones: when a page is wider than the screen, the browser stretches the area that fixed elements are placed in,
  // and the toolbar, panels and tour would sit off screen. Then the whole layer is pinned to the visible part (the visual viewport).
  var vvOff = { x: 0, y: 0 }, vvProbe = document.createElement("div"), vvQ = 0;
  vvProbe.style.cssText = "position:fixed;left:0;top:0;right:0;bottom:0;visibility:hidden;pointer-events:none"; root.appendChild(vvProbe);
  function vvSync() { vvQ = 0; var v = window.visualViewport; if (!v) return; var r = vvProbe.getBoundingClientRect();
    if (Math.abs(r.width - v.width) > 2 || v.offsetLeft > 1 || v.scale > 1.01) {
      vvOff = { x: v.offsetLeft, y: v.offsetTop }; ui.classList.add("vv");
      ui.style.setProperty("--sfvx", v.offsetLeft + "px"); ui.style.setProperty("--sfvy", v.offsetTop + "px"); ui.style.setProperty("--sfvw", v.width + "px"); ui.style.setProperty("--sfvh", v.height + "px");
    } else if (ui.classList.contains("vv")) { vvOff = { x: 0, y: 0 }; ui.classList.remove("vv"); } }
  function vvSoon() { if (!vvQ) vvQ = window.requestAnimationFrame ? window.requestAnimationFrame(vvSync) : setTimeout(vvSync, 16); }
  if (window.visualViewport) { window.visualViewport.addEventListener("resize", vvSoon); window.visualViewport.addEventListener("scroll", vvSoon); }
  window.addEventListener("resize", vvSoon); window.addEventListener("load", vvSoon);
  // ----- technical details: what the browser saw, attached to each report so developers do not have to ask -----
  // The collection starts in the small script Spotfix adds at the very top of the page, so errors during page load are caught too.
  var TECH = window.__sfTech || { errors: [], failed: [], t0: Date.now() }, techEarly = !!window.__sfTech;
  if (!TECH.net) TECH.net = [];
  function techPush(arr, o) { try { o.t = Date.now() - TECH.t0; arr.push(o); if (arr.length > (arr === TECH.net ? 30 : 20)) arr.shift(); } catch (e) {} }
  var isOwn = function (u) { return String(u).indexOf("/__review/") >= 0; };
  if (!techEarly) try {
    window.addEventListener("error", function (e) {
      var tg = e.target; if (tg && tg !== window && tg.tagName && (tg.src || tg.href)) { if (!isOwn(tg.src || tg.href)) techPush(TECH.failed, { u: String(tg.src || tg.href), s: 0, k: String(tg.tagName).toLowerCase() }); }
      else if (e.message) techPush(TECH.errors, { m: String(e.message), at: (e.filename || "") + (e.lineno ? ":" + e.lineno : "") });
    }, true);
    window.addEventListener("unhandledrejection", function (e) { var r = e.reason; techPush(TECH.errors, { m: "Unhandled promise: " + String((r && r.message) || r), at: "" }); });
    var cerr = console.error; console.error = function () { try { techPush(TECH.errors, { m: Array.prototype.map.call(arguments, function (a) { return typeof a === "string" ? a : (a && a.message) || Object.prototype.toString.call(a); }).join(" ").slice(0, 300), at: "console" }); } catch (e) {} return cerr.apply(console, arguments); };
    if (window.fetch) { var of = window.fetch; window.fetch = function (input) { var u = ""; try { u = typeof input === "string" ? input : (input && input.url) || String(input); } catch (e) {}
      var t0 = Date.now(); var mm = (arguments[1] && arguments[1].method) || "GET"; var pr = of.apply(this, arguments); try { if (!isOwn(u)) pr.then(function (r) { techPush(TECH.net, { m: mm, u: u, s: r ? r.status : 0, ms: Date.now() - t0 }); if (r && !r.ok) techPush(TECH.failed, { u: u, s: r.status, k: "fetch" }); }, function () { techPush(TECH.net, { m: mm, u: u, s: 0, ms: Date.now() - t0 }); techPush(TECH.failed, { u: u, s: 0, k: "fetch" }); }); } catch (e) {} return pr; }; }
    var xo = XMLHttpRequest.prototype.open; XMLHttpRequest.prototype.open = function (m, u) { try { var x = this, uu = String(u), xm = String(m || "GET"), xt = Date.now(); if (!isOwn(uu)) x.addEventListener("loadend", function () { techPush(TECH.net, { m: xm, u: uu, s: x.status, ms: Date.now() - xt }); if (x.status === 0 || x.status >= 400) techPush(TECH.failed, { u: uu, s: x.status, k: "xhr" }); }); } catch (e) {} return xo.apply(this, arguments); };
  } catch (e) {}
  function techSnapshot() { var o = { errors: TECH.errors.slice(), failed: TECH.failed.slice(), net: (TECH.net || []).slice() };
    try { o.screen = { w: screen.width, h: screen.height, vw: window.innerWidth, vh: window.innerHeight, dpr: window.devicePixelRatio || 1 }; o.lang = navigator.language || ""; o.tz = (Intl.DateTimeFormat().resolvedOptions() || {}).timeZone || ""; o.online = navigator.onLine !== false; o.touch = ("ontouchstart" in window) || navigator.maxTouchPoints > 0;
      o.conn = (navigator.connection && navigator.connection.effectiveType) || ""; var nv = performance.getEntriesByType && performance.getEntriesByType("navigation")[0]; if (nv && nv.loadEventEnd) o.load_ms = Math.round(nv.loadEventEnd); o.scroll_y = Math.round(window.scrollY); o.ref = document.referrer || ""; } catch (e) {}
    return o; }
  // ----- session replay: record the last ~30 s of what the tester did, to attach to a report (rrweb) -----
  var RP = { events: [], on: false, loading: null, startedAt: 0 };
  function startReplay() {
    if (RP.on || RP.loading || !window.MutationObserver) return;
    RP.loading = new Promise(function (ok) { var sc = document.createElement("script"); sc.src = "/__review/vendor/rrweb-record.min.js"; sc.onload = ok; sc.onerror = function () { ok(); }; (document.head || document.documentElement).appendChild(sc); });
    RP.loading.then(function () {
      if (!window.rrweb || !window.rrweb.record) return;
      RP.startedAt = Date.now();
      try {
        window.rrweb.record({
          emit: function (ev, isCheckout) { if (isCheckout) { RP.events = []; RP.startedAt = Date.now(); } RP.events.push(ev); if (RP.events.length > 1400) RP.events.splice(0, RP.events.length - 1400); },
          checkoutEveryNms: 30000, recordCanvas: false, collectFonts: false, inlineStylesheet: true, sampling: { scroll: 200, media: 800, input: "last" },
          maskInputOptions: { password: true }, maskTextClass: "sf-mask"
        });
        RP.on = true;
      } catch (e) {}
    });
  }
  // The replay to send with a report: the rolling buffer, only if it has a real recording.
  function getReplay() { try { if (!RP.on || RP.events.length < 4) return null; var ev = RP.events.slice(); if (!ev.some(function (e) { return e.type === 2; })) return null; return { events: ev, duration_ms: Date.now() - RP.startedAt }; } catch (e) { return null; } }
  // ----- pins: every open issue on this page shows as a numbered dot on the element it is about -----
  var pinData = [], pinsOff = false, pinTip = null; try { pinsOff = localStorage.getItem("__review_pins") === "0"; } catch (e) {}
  function loadPins() { if (!me) return; fetchJson("GET", API + "/page-issues?path=" + encodeURIComponent(location.pathname)).then(function (j) {
      pinData = j.issues.filter(function (i) { return i.selector && ["rejected", "retest_passed", "duplicate"].indexOf(i.status) < 0; }).slice(0, 30); drawPins(); if (state === "idle" && tourStep < 0 && !collapsed) render(); }).catch(function () {}); }
  function drawPins() { pinLayer.textContent = ""; if (pinTip) { pinTip.remove(); pinTip = null; }
    if (pinsOff || !me) return;
    pinData.forEach(function (i) { var b = document.createElement("button"); b.className = "pin s-" + i.severity + (i.status === "fixed" ? " fixed" : "") + (me && i.assignee_id === me.id ? " mine" : ""); b.textContent = i.status === "fixed" ? "✓" : String(i.id); b.setAttribute("data-pin", String(i.id));
      b.setAttribute("aria-label", i.code + ": " + i.comment); b._issue = i;
      b.onclick = function (e) { e.stopPropagation(); if (pinTip) { pinTip.remove(); pinTip = null; } curIssue = i.id; state = "issue"; render(); };
      b.onmouseenter = function () { if (pinTip) pinTip.remove(); pinTip = document.createElement("div"); pinTip.className = "tip2"; var h = document.createElement("b"); h.textContent = i.code + " · " + stName(i.status) + (i.assignee ? " · " + i.assignee : ""); var c = document.createElement("span"); c.textContent = String(i.comment || "").slice(0, 140); pinTip.dir = "auto"; pinTip.appendChild(h); pinTip.appendChild(c);
        var r = b.getBoundingClientRect(); pinTip.style.top = Math.min(window.innerHeight - 80, r.bottom + 6) + "px"; pinTip.style.left = Math.max(8, Math.min(window.innerWidth - 270, r.left)) + "px"; pinLayer.appendChild(pinTip); };
      b.onmouseleave = function () { if (pinTip) { pinTip.remove(); pinTip = null; } };
      pinLayer.appendChild(b); });
    placePins(); }
  function placePins() { if (!pinLayer.firstChild) return; var show = state === "idle" || state === "issues" || state === "issue" || state === "done" || state === "list", used = {};
    Array.prototype.forEach.call(pinLayer.querySelectorAll(".pin"), function (b) { var i = b._issue, t = b._el;
      if (!t || !t.isConnected) { t = b._el = findEl(i); }
      var r = t && show ? t.getBoundingClientRect() : null;
      if (!r || (!r.width && !r.height) || r.bottom < 0 || r.top > window.innerHeight || r.right < 0 || r.left > window.innerWidth) { b.style.display = "none"; return; }
      var rtl = getComputedStyle(t).direction === "rtl", x = rtl ? r.left - 8 : r.right - 18, y = r.top - 12, key = Math.round(x / 8) + ":" + Math.round(y / 8), n = used[key] = (used[key] || 0) + 1;
      x += (n - 1) * (rtl ? 24 : -24); b.style.display = ""; b.style.left = Math.max(2, Math.min(window.innerWidth - 30, x)) + "px"; b.style.top = Math.max(2, Math.min(window.innerHeight - 30, y)) + "px"; }); }
  var pinRaf = 0, pinSoon = function () { if (pinRaf) return; pinRaf = requestAnimationFrame(function () { pinRaf = 0; placePins(); }); };
  window.addEventListener("scroll", pinSoon, true); window.addEventListener("resize", pinSoon); setInterval(placePins, 1200);
  function el(tag, props, kids) { var n = document.createElement(tag); for (var k in props || {}) { if (k === "text") n.textContent = props[k]; else if (k === "cls") n.className = props[k]; else n[k] = props[k]; } (kids || []).forEach(function (c) { if (c) n.appendChild(c); }); return n; }

  var IC = { flag: '<path d="M4 21V4m0 1h11l-1.5 4L15 13H4"/>', list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>', file: '<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8zM14 3v5h5"/>', gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18"/>', help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 1-1 1.7M12 17h.01"/>', up: '<path d="m6 15 6-6 6 6"/>', shield: '<path d="M12 3l7 3v5c0 5-3.5 8.5-7 10-3.5-1.5-7-5-7-10V6z"/><path d="m9 12 2 2 4-4"/>', bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0"/>', check: '<path d="m5 12 5 5 9-10"/>', mark: '<path d="M4 12a8 8 0 1 1 3 6.2L4 20l1-3.6A8 8 0 0 1 4 12zM9 12l2 2 4-4"/>' };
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
  var issueScope = "page", curIssue = null, teamCache = null;
  function L2(en, ar) { return lang === "ar" ? ar : en; }
  function stName(x) { return (T[lang].st && T[lang].st[x]) || (x === "in_progress" ? L2("In Progress", "قيد العمل") : String(x).replace(/_/g, " ")); }
  var me = null, state = "idle", picked = null, shot = null, draft = { type: "content", severity: "medium", should: "", comment: "" }, h2cLoading = null;

  function fetchJson(method, url, body) {
    return fetch(url, { method: method, credentials: "same-origin", headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var e = new Error(j.error || "Request failed"); e.status = r.status; throw e; } return j; }); });
  }
  function pagePath() { return location.pathname + location.search + location.hash; }
  // A selector that survives ordinary page changes: it starts from the nearest stable anchor (an id, a test attribute, a field name)
  // and only counts positions below that anchor, so content added elsewhere on the page does not shift it.
  var TEST_ATTRS = ["data-testid", "data-test-id", "data-test", "data-cy", "data-qa"];
  function cssEsc(v) { return window.CSS && CSS.escape ? CSS.escape(v) : String(v).replace(/[^\w-]/g, function (c) { return "\\" + c; }); }
  function attrSel(tag, a, v) { return tag + "[" + a + '="' + String(v).replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"]'; }
  function only(sel, n) { try { var m = document.querySelectorAll(sel); return m.length === 1 && m[0] === n; } catch (e) { return false; } }
  function stableId(v) { return v && v.length <= 60 && !/\d{4,}|^[:_]|[a-f0-9]{8,}|^(ember|react|radix|mui|headlessui|svelte|ng)-?/i.test(v) && !/\s/.test(v); }
  function anchorOf(n, leaf) {
    var tag = n.tagName.toLowerCase(), c, i, v;
    if (stableId(n.id) && only((c = "#" + cssEsc(n.id)), n)) return c;
    for (i = 0; i < TEST_ATTRS.length; i++) { v = n.getAttribute(TEST_ATTRS[i]); if (v && v.length <= 80 && only((c = attrSel("", TEST_ATTRS[i], v)), n)) return c; }
    if (!leaf) return "";
    var tries = [["name", 80], ["aria-label", 80], ["alt", 80], ["placeholder", 80], ["href", 160], ["src", 160], ["for", 60]];
    for (i = 0; i < tries.length; i++) { v = n.getAttribute(tries[i][0]); if (v && v !== "#" && v.length <= tries[i][1] && !/^(javascript|data|blob):/i.test(v) && only((c = attrSel(tag, tries[i][0], v)), n)) return c; }
    return "";
  }
  function fullPath(n) { var parts = []; while (n && n.nodeType === 1 && n !== document.body && n !== document.documentElement) { var i = 1, s = n; while ((s = s.previousElementSibling)) if (s.tagName === n.tagName) i++; parts.unshift(cssEsc(n.tagName.toLowerCase()) + ":nth-of-type(" + i + ")"); n = n.parentElement; } return "body > " + parts.join(" > "); }
  function selectorOf(n) {
    var parts = [], e = n, head = "";
    while (e && e.nodeType === 1 && e !== document.body && e !== document.documentElement) {
      head = anchorOf(e, e === n); if (head) break;
      var i = 1, s = e; while ((s = s.previousElementSibling)) if (s.tagName === e.tagName) i++;
      parts.unshift(cssEsc(e.tagName.toLowerCase()) + ":nth-of-type(" + i + ")"); e = e.parentElement;
    }
    var sel = [head || "body"].concat(parts).join(" > ");
    if (sel.length > 1900 || !only(sel, n)) sel = fullPath(n);
    return sel;
  }
  // Find the element of a saved issue again. The selector is tried first; when the page has changed, the saved tag and text are used to find where it went.
  function norm(v) { return String(v || "").replace(/\s+/g, " ").trim(); }
  function tail(sel) { return String(sel || "").split(" > ").reverse(); }
  function findEl(i) {
    if (!i || !i.selector) return null;
    var tag = String(i.element_tag || "").toLowerCase(), want = norm(i.element_text).slice(0, 300), q = null;
    try { q = document.querySelector(i.selector); } catch (e) {}
    if (q && (q === host || (tag && q.tagName.toLowerCase() !== tag))) q = null;
    if (!tag || !want) return q;
    if (q && norm(textOf(q)).slice(0, 300) === want) return q;
    var all; try { all = document.getElementsByTagName(tag); } catch (e) { return q; }
    if (all.length > 4000) return q;
    var hits = [], k; for (k = 0; k < all.length; k++) { if (host.contains(all[k])) continue; if (norm(textOf(all[k])).slice(0, 300) === want) { hits.push(all[k]); if (hits.length > 40) break; } }
    if (!hits.length) return q;            // the text itself was changed (often the fix): stay with the position
    if (hits.length === 1) return hits[0];
    if (hits.length > 40) return q;
    var mine = tail(i.selector), best = null, score = -1;
    hits.forEach(function (h) { var t = tail(fullPath(h)), n = 0; while (n < t.length && n < mine.length && t[n] === mine[n]) n++; if (n > score) { score = n; best = h; } });
    return score > 0 ? best : q;
  }
  window.__sfFind = findEl;
  function textOf(n) { var v = (n.tagName === "INPUT" || n.tagName === "TEXTAREA") ? (n.value || n.placeholder || "") : (n.innerText || n.textContent || ""); if (!v && n.tagName === "IMG") v = "[image] " + (n.alt || n.src); return v.replace(/\s+/g, " ").trim().slice(0, 4000); }

  function loadH2c() {
    if (window.html2canvas) return Promise.resolve();
    if (!h2cLoading) h2cLoading = new Promise(function (ok, bad) { var s = document.createElement("script"); s.src = "/__review/vendor/html2canvas-pro.min.js"; s.onload = ok; s.onerror = function () { h2cLoading = null; bad(new Error("load")); }; document.head.appendChild(s); });
    return h2cLoading;
  }
  // Screenshot of what the tester sees right now, with a red box around the selected element.
  // Flip cards: a card has a front and a back in the same place, and the browser shows only the side facing you. The screenshot
  // library draws both, so the hidden side came out as mirrored text on top of the visible one. Before capturing, work out which
  // sides face away and leave them out; sides that face you after a flip are drawn flat, the right way round.
  function markFaces() {
    var marked = [];
    try {
      var all = document.body.getElementsByTagName("*"), i, n, cs, m, chain, p, ps, back, flipped;
      for (i = 0; i < all.length && i < 20000; i++) {
        n = all[i]; if (n === host) continue; cs = getComputedStyle(n);
        if (cs.backfaceVisibility !== "hidden" && cs.webkitBackfaceVisibility !== "hidden") continue;
        m = new DOMMatrix(cs.transform === "none" ? "" : cs.transform); chain = [n]; flipped = m.m11 < 0 || m.m22 < 0; p = n.parentElement;
        while (p && p !== document.documentElement) { ps = getComputedStyle(p); if (ps.transformStyle !== "preserve-3d") break;
          if (ps.transform !== "none") { var pm = new DOMMatrix(ps.transform); if (pm.m11 < 0 || pm.m22 < 0) flipped = true; m = pm.multiply(m); } chain.push(p); p = p.parentElement; }
        back = m.m33 < 0;
        if (back) { n.setAttribute("data-sf-face", "back"); marked.push(n); }
        else if (flipped) chain.forEach(function (c) { if (getComputedStyle(c).transform !== "none") { c.setAttribute("data-sf-flat", "1"); marked.push(c); } });
      }
    } catch (e) {}
    return marked;
  }
  function capture(rect) {
    var vw = window.innerWidth, vh = window.innerHeight, faces = [], ox = 0, oy = 0, ww = vw, wh = vh;
    // A phone page wider than the screen stretches the window to the page's width. Photograph the part the tester sees,
    // laid out at the phone's own width, or the page reflows in the copy and the red box lands on the wrong element.
    var vv = window.visualViewport, de = document.documentElement;
    if (vv && de.clientWidth && vw - de.clientWidth > 40) { ox = vv.offsetLeft; oy = vv.offsetTop; vw = Math.round(vv.width); vh = Math.round(vv.height); ww = de.clientWidth; wh = de.clientHeight || vh; }
    var work = loadH2c().then(function () {
      faces = markFaces();
      return window.html2canvas(document.documentElement, { x: window.scrollX + ox, y: window.scrollY + oy, width: vw, height: vh, windowWidth: ww, windowHeight: wh, scale: 1, useCORS: true, logging: false,
        ignoreElements: function (n) { return n === host; },
        onclone: function (doc) { try {
          Array.prototype.forEach.call(doc.querySelectorAll('[data-sf-face="back"]'), function (e) { e.style.setProperty("opacity", "0", "important"); });
          Array.prototype.forEach.call(doc.querySelectorAll("[data-sf-flat]"), function (e) { e.style.setProperty("transform", "none", "important"); });
        } catch (e) {} } });
    }).then(function (c) {
      faces.forEach(function (e) { e.removeAttribute("data-sf-face"); e.removeAttribute("data-sf-flat"); }); faces = [];
      var g = c.getContext("2d"), k = c.width / vw;
      g.setTransform(1, 0, 0, 1, 0, 0);   // the capture leaves the canvas shifted by the scroll position; without this the red box lands in the wrong place on a scrolled page
      g.lineWidth = 4 * k; g.strokeStyle = "#d92d20"; g.strokeRect((rect.x - ox) * k, (rect.y - oy) * k, rect.w * k, rect.h * k);
      g.fillStyle = "rgba(217,45,32,.10)"; g.fillRect((rect.x - ox) * k, (rect.y - oy) * k, rect.w * k, rect.h * k);
      var out = c;
      if (c.width > 1600) { out = document.createElement("canvas"); out.width = 1600; out.height = Math.round(c.height * 1600 / c.width); out.getContext("2d").drawImage(c, 0, 0, out.width, out.height); }
      return { data: out.toDataURL("image/jpeg", 0.82), w: out.width, h: out.height };
    });
    var timeout = new Promise(function (ok) { setTimeout(function () { ok(null); }, 20000); });
    return Promise.race([work, timeout]).catch(function () { return null; }).then(function (r) { faces.forEach(function (e) { e.removeAttribute("data-sf-face"); e.removeAttribute("data-sf-flat"); }); return r; });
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
  var box = null, tagEl = null, pickHint = null;
  // With frames letting the pointer through, the element reported is whatever sits behind the frame. Put the frame back when the pointer is inside one.
  function frameAt(n, e) { if (!n.querySelector || typeof e.clientX !== "number") return n; var fs = n.matches("iframe,embed,object") ? [] : n.querySelectorAll("iframe,embed,object"), k, r;
    for (k = 0; k < fs.length && k < 60; k++) { r = fs[k].getBoundingClientRect(); if (r.width && r.height && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) return fs[k]; } return n; }
  function onMove(e) { var n = e.target; if (n === host || !(n instanceof Element)) return; n = frameAt(n, e); var r = n.getBoundingClientRect();
    if (pickHint) { var hr = pickHint.getBoundingClientRect(); pickHint.classList.toggle("thru", e.clientX >= hr.left && e.clientX <= hr.right && e.clientY >= hr.top && e.clientY <= hr.bottom); }
    box.style.cssText = "left:" + (r.left - vvOff.x) + "px;top:" + (r.top - vvOff.y) + "px;width:" + r.width + "px;height:" + r.height + "px";
    if (tagEl) { var tx = textOf(n).slice(0, 34); tagEl.textContent = n.tagName.toLowerCase() + (tx ? "  " + tx : ""); tagEl.style.display = "block"; tagEl.style.left = (Math.max(4, Math.min(window.innerWidth - 290, r.left)) - vvOff.x) + "px"; tagEl.style.top = ((r.top > 30 ? r.top - 26 : Math.min(window.innerHeight - 26, r.bottom + 6)) - vvOff.y) + "px"; } }
  // Block the site's own handlers while picking. Touch events are not cancelled, so the phone still produces the click we listen for.
  function swallow(e) { if (e.target === host) return; if (e.type.indexOf("touch") !== 0) e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); }
  function onClick(e) { if (e.target === host) return; swallow(e); if (e.target instanceof Element) pickEl(frameAt(e.target, e)); }
  // A disabled button or field never receives a click, so it is picked when the pointer is released over it.
  function onUp(e) { var n = e.target; if (n === host || !(n instanceof Element) || !n.matches) return; if (n.matches("button:disabled,input:disabled,select:disabled,textarea:disabled,fieldset:disabled *")) pickEl(n); }
  function pickEl(n) {
    if (state !== "pick" || !(n instanceof Element) || n === document.documentElement) return;
    var r = n.getBoundingClientRect();
    picked = { selector: selectorOf(n), tag: n.tagName.toLowerCase(), text: textOf(n), rect: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) },
      path: pagePath(), title: document.title, viewport: { w: window.innerWidth, h: window.innerHeight, scrollY: Math.round(window.scrollY), dpr: window.devicePixelRatio || 1 }, page_lang: document.documentElement.lang || "" };
    stopPick(); state = "capturing"; render();
    (stream ? captureExact(picked.rect).then(function (s) { return s || capture(picked.rect); }) : capture(picked.rect)).then(function (s) { shot = s; state = "form"; render(); });
  }
  function cancelPick() { stopPick(); state = "idle"; render(); }
  function onKey(e) { if (e.key === "Escape") cancelPick(); }
  var EVTS = ["mousedown", "mouseup", "pointerdown", "pointerup", "touchstart", "touchend", "dblclick", "contextmenu", "submit"];
  function startPick() { if (tourStep >= 0) { tourStep = -1; store("__review_tour", "1"); } state = "pick"; render(); frameGuard(true); document.addEventListener("mousemove", onMove, true); document.addEventListener("pointerup", onUp, true); document.addEventListener("click", onClick, true); document.addEventListener("keydown", onKey, true); EVTS.forEach(function (n) { document.addEventListener(n, swallow, true); }); document.documentElement.style.cursor = "crosshair"; }
  // While picking, embedded frames let the pointer through, so a frame can be picked as one element and cannot swallow the Esc key.
  var guard = null;
  function frameGuard(on) { if (on && !guard) { guard = document.createElement("style"); guard.textContent = "iframe,embed,object{pointer-events:none!important}"; (document.head || document.documentElement).appendChild(guard); } else if (!on && guard) { guard.remove(); guard = null; } }
  function stopPick() { frameGuard(false); document.removeEventListener("pointerup", onUp, true); document.removeEventListener("mousemove", onMove, true); document.removeEventListener("click", onClick, true); document.removeEventListener("keydown", onKey, true); EVTS.forEach(function (n) { document.removeEventListener(n, swallow, true); }); document.documentElement.style.cursor = ""; }

  function field(label, control) { var w = el("div"); var l = el("label", { text: label }); w.appendChild(l); w.appendChild(control); return w; }
  function select(map, value, on) { var s = el("select"); Object.keys(map).forEach(function (k) { s.appendChild(el("option", { value: k, text: map[k] })); }); s.value = value; s.onchange = function () { on(s.value); }; return s; }

  function render() {
    ui.textContent = ""; ui.dir = lang === "ar" ? "rtl" : "ltr"; vvSync();
    if (!me) return;
    placePins();
    if (state === "idle") {
      if (collapsed) {
        var mini = el("button", { cls: "mini", onclick: function () { collapsed = false; store("__review_min", "0"); render(); } }, [el("span", { cls: "mark" }, [icon("mark")])]);
        mini.setAttribute("aria-label", t("tipShow")); mini.title = t("tipShow"); place(mini); ui.appendChild(mini); return;
      }
      var grip = el("div", { cls: "grip", title: t("drag") });
      var home = el("button", { cls: "brand", title: t("homeTip"), onclick: function () { location.href = "/__review/home"; } }, [el("span", { cls: "mark" }, [icon("mark")]), el("span", { cls: "nm", text: "Spotfix" })]);
      var b = tb("flag", t("report"), t("tipReport"), startPick, "go"); b.appendChild(el("span", { cls: "lbs", text: L2("Report", "تسجيل") })); b.appendChild(el("span", { cls: "kbd", text: "Alt R" }));
      var l = tb("gear", t("menu"), t("tipMenu"), function () { state = "list"; render(); });
      var iss = tb("list", L2("Issues", "الملاحظات"), L2("See, assign and resolve the issues on this page without leaving it", "اعرض ملاحظات هذه الصفحة وأسندها وعالجها دون مغادرتها"), function () { state = "issues"; render(); }); iss.setAttribute("data-act", "issues"); if (pinData.length) iss.appendChild(el("span", { cls: "cnt", text: String(pinData.length), style: "margin-inline-start:6px;display:inline-block;min-width:18px;padding:0 5px;border-radius:999px;background:#1a3cff;color:#fff;font:700 11.5px/18px sans-serif;text-align:center" }));
      var fl = tb("file", t("files"), t("tipFiles"), function () { location.href = "/__review/files"; });
      var adm = me.role === "admin" ? tb("shield", t("admin"), t("tipAdmin"), function () { location.href = "/__review/admin"; }) : null;
      var g = tb("globe", t("lang"), null, function () { lang = lang === "ar" ? "en" : "ar"; try { localStorage.setItem("__review_lang", lang); } catch (e) {} render(); });
      var hp = tb("help", "", t("tipHelp"), function () { tourStep = 0; render(); }); hp.setAttribute("aria-label", t("tipHelp")); hp.classList.add("hp");
      var hide = tb("up", "", t("tipHide"), function () { collapsed = true; store("__review_min", "1"); render(); }); hide.setAttribute("aria-label", t("tipHide"));
      var alertBtn = alerts > 0 ? el("button", { cls: "tb", title: L2("Alerts", "التنبيهات"), onclick: function () { location.href = "/__review/work"; } }, [icon("bell"), el("span", { cls: "lb", text: L2("Alerts", "التنبيهات") }), el("span", { cls: "cnt", text: alerts > 99 ? "99+" : String(alerts), style: "margin-inline-start:4px;display:inline-block;min-width:18px;padding:0 5px;border-radius:999px;background:#b42318;color:#fff;font:700 11.5px/18px sans-serif;text-align:center" })]) : null;
      if (alertBtn) alertBtn.setAttribute("aria-label", L2("Alerts", "التنبيهات") + ": " + alerts);
      var siteChip = siteName ? el("span", { cls: "site", text: siteName, title: siteName }) : null;
      var bar = el("div", { cls: "bar" }, [grip, home, siteChip, alertBtn, el("span", { cls: "sep" }), b, iss, l, fl, adm, el("span", { cls: "sep" }), g, hp, hide]);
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
      box = el("div", { cls: "box" }); tagEl = el("div", { cls: "tag" }); tagEl.style.display = "none"; ui.appendChild(box); ui.appendChild(tagEl); pickHint = el("div", { cls: "hint pk" }, [el("span", { cls: "pulse" }), el("span", { text: t("pick") }), el("button", { cls: "hx", text: L2("Cancel", "إلغاء"), onclick: function (e) { e.stopPropagation(); cancelPick(); } })]); ui.appendChild(pickHint);
    } else if (state === "capturing") {
      var ld = el("span", { cls: "ld" }, [el("i"), el("i"), el("i")]); ui.appendChild(el("div", { cls: "hint" }, [ld, el("span", { text: t("capturing") })]));
    } else if (state === "form") {
      var msg = el("div", { cls: "msg" });
      var now = el("div", { cls: "q", text: picked.text || "<" + picked.tag + ">" }); now.dir = "auto";
      var should = el("textarea", { value: draft.should, oninput: function () { draft.should = should.value; } }); should.style.minHeight = "52px";
      var comment = el("textarea", { value: draft.comment, placeholder: t("commentPh"), oninput: function () { draft.comment = comment.value; } });
      var save = el("button", { cls: "p", text: t("save") });
      save.onclick = function () {
        if (!draft.comment.trim()) { msg.className = "msg"; msg.textContent = t("needComment"); comment.focus(); return; }
        save.disabled = true; save.textContent = t("saving"); msg.textContent = "";
        fetchJson("POST", API + "/issues", { path: picked.path, title: picked.title, selector: picked.selector, tag: picked.tag, element_text: picked.text, expected_text: draft.should, comment: draft.comment,
          type: draft.type, severity: draft.severity, rect: picked.rect, viewport: picked.viewport, page_lang: picked.page_lang, screenshot: shot ? shot.data : null, shot_w: shot ? shot.w : 0, shot_h: shot ? shot.h : 0, tech: techSnapshot(), replay: getReplay() })
          .then(function (j) { draft.should = ""; draft.comment = ""; picked = null; shot = null; state = "done"; render(j.code); loadPins(); })
          .catch(function (e) { save.disabled = false; save.textContent = t("save"); msg.className = "msg"; msg.textContent = e.status === 401 ? t("signedOut") : (e.status ? e.message : t("offline")); });
      };
      var body = [field(t("selected"), now),
        el("div", { cls: "two" }, [field(t("type"), select(T[lang].types, draft.type, function (v) { draft.type = v; })), field(t("severity"), select(T[lang].sev, draft.severity, function (v) { draft.severity = v; }))]),
        field(t("should"), should), field(t("comment"), comment)];
      if (shot) { body.push(field(t("shot"), el("img", { cls: "thumb", src: shot.data, alt: "" })));
        var mk = el("button", { cls: "s", text: L2("Draw On The Screenshot (arrow, box, blur)", "ارسم على اللقطة (سهم، مربع، تمويه)"), onclick: function () { state = "draw"; render(); } }); mk.setAttribute("data-act", "markup"); body.push(mk);
      } else body.push(el("div", { cls: "msg", text: t("noShot") }));
      var te = TECH.errors.length, tf = TECH.failed.length;
      body.push(el("div", { cls: "techline", text: L2("Attached automatically for the developer: screen size, browser" + (te ? ", " + te + " page error" + (te === 1 ? "" : "s") : "") + (tf ? ", " + tf + " failed request" + (tf === 1 ? "" : "s") : "") + ".", "يُرفق تلقائياً للمطوّر: حجم الشاشة والمتصفح" + (te ? "، أخطاء الصفحة: " + te : "") + (tf ? "، طلبات فاشلة: " + tf : "") + ".") }));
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
      ui.appendChild(el("div", { cls: "panel" }, [el("div", { cls: "ph" }, [el("h2", { text: t("menu") }), el("span", { cls: "who", text: me.display_name })]), list, el("div", { cls: "pf" }, foot.filter(Boolean))]));
      if (exactAvailable() && !stream) list.appendChild(el("div", { cls: "who", text: t("exactHelp") }));
      if (me.role !== "admin") list.appendChild(el("div", { text: t("sent") }));
      var pt = el("button", { cls: "s", text: pinsOff ? L2("Show Issue Pins On The Page", "أظهر علامات الملاحظات في الصفحة") : L2("Hide Issue Pins On The Page", "أخفِ علامات الملاحظات في الصفحة"), onclick: function () { pinsOff = !pinsOff; store("__review_pins", pinsOff ? "0" : "1"); drawPins(); render(); } }); pt.setAttribute("data-act", "pins"); list.appendChild(pt);
    } else if (state === "draw") {
      // Mark up the screenshot before sending: arrows and boxes to point, blur to hide private data.
      var cv = el("canvas"), tool = "arrow", ops = [], cur = null, base = new Image();
      var paint = function () { var g = cv.getContext("2d"), W = cv.width, H = cv.height, lw = Math.max(3, Math.round(W / 280)); g.drawImage(base, 0, 0, W, H);
        ops.concat(cur ? [cur] : []).forEach(function (o) { var x = Math.min(o.x1, o.x2), y = Math.min(o.y1, o.y2), w = Math.abs(o.x2 - o.x1), h = Math.abs(o.y2 - o.y1);
          if (o.k === "blur") { if (w < 4 || h < 4) return; var sw = Math.max(1, Math.round(w / 14)), sh = Math.max(1, Math.round(h / 14)), tmp = document.createElement("canvas"); tmp.width = sw; tmp.height = sh; tmp.getContext("2d").drawImage(cv, x, y, w, h, 0, 0, sw, sh); g.imageSmoothingEnabled = false; g.drawImage(tmp, 0, 0, sw, sh, x, y, w, h); g.imageSmoothingEnabled = true; return; }
          g.strokeStyle = "#d92d20"; g.fillStyle = "#d92d20"; g.lineWidth = lw; g.lineCap = "round"; g.lineJoin = "round";
          if (o.k === "box") { g.strokeRect(x, y, w, h); return; }
          var dx = o.x2 - o.x1, dy = o.y2 - o.y1, len = Math.sqrt(dx * dx + dy * dy); if (len < 6) return; var ux = dx / len, uy = dy / len, hd = Math.max(12, lw * 4.5);
          g.beginPath(); g.moveTo(o.x1, o.y1); g.lineTo(o.x2 - ux * hd * 0.6, o.y2 - uy * hd * 0.6); g.stroke();
          g.beginPath(); g.moveTo(o.x2, o.y2); g.lineTo(o.x2 - ux * hd - uy * hd * 0.5, o.y2 - uy * hd + ux * hd * 0.5); g.lineTo(o.x2 - ux * hd + uy * hd * 0.5, o.y2 - uy * hd - ux * hd * 0.5); g.closePath(); g.fill(); }); };
      var at = function (e) { var r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left) * cv.width / r.width, y: (e.clientY - r.top) * cv.height / r.height }; };
      cv.onpointerdown = function (e) { e.preventDefault(); try { cv.setPointerCapture(e.pointerId); } catch (x) {} var p = at(e); cur = { k: tool, x1: p.x, y1: p.y, x2: p.x, y2: p.y }; };
      cv.onpointermove = function (e) { if (!cur) return; var p = at(e); cur.x2 = p.x; cur.y2 = p.y; paint(); };
      cv.onpointerup = cv.onpointercancel = function () { if (!cur) return; if (Math.abs(cur.x2 - cur.x1) + Math.abs(cur.y2 - cur.y1) > 8) ops.push(cur); cur = null; paint(); cnt.textContent = ops.length ? ops.length + L2(" mark" + (ops.length === 1 ? "" : "s"), " علامة") : L2("Drag on the picture", "اسحب على الصورة"); };
      var cnt = el("span", { cls: "dh", text: L2("Drag on the picture", "اسحب على الصورة") }), tbs = {};
      var bar2 = el("div", { cls: "dbar" }, [["arrow", L2("Arrow", "سهم")], ["box", L2("Box", "مربع")], ["blur", L2("Blur", "تمويه")]].map(function (o) { var tbn = el("button", { text: o[1], onclick: function () { tool = o[0]; Object.keys(tbs).forEach(function (k) { tbs[k].setAttribute("aria-pressed", String(k === tool)); }); } }); tbn.setAttribute("aria-pressed", String(o[0] === tool)); tbn.setAttribute("data-tool", o[0]); tbs[o[0]] = tbn; return tbn; }));
      var undo = el("button", { text: L2("Undo", "تراجع"), onclick: function () { ops.pop(); paint(); cnt.textContent = ops.length ? ops.length + L2(" mark" + (ops.length === 1 ? "" : "s"), " علامة") : L2("Drag on the picture", "اسحب على الصورة"); } }); undo.setAttribute("data-act", "undo");
      var okb = el("button", { cls: "p", text: L2("Use This Picture", "استخدم هذه الصورة"), onclick: function () { cur = null; paint(); shot = { data: cv.toDataURL("image/jpeg", 0.86), w: cv.width, h: cv.height }; state = "form"; render(); } }); okb.setAttribute("data-act", "usepic");
      var cancel2 = el("button", { text: t("cancel"), onclick: function () { state = "form"; render(); } });
      bar2.appendChild(undo); bar2.appendChild(cnt); bar2.appendChild(okb); bar2.appendChild(cancel2);
      var wrapD = el("div", { cls: "draw" }, [bar2, cv]); ui.appendChild(wrapD);
      base.onload = function () { cv.width = base.naturalWidth; cv.height = base.naturalHeight; var k = Math.min((window.innerWidth - 24) / cv.width, (window.innerHeight - 110) / cv.height, 1); cv.style.width = Math.round(cv.width * k) + "px"; cv.style.height = Math.round(cv.height * k) + "px"; paint(); };
      base.src = shot.data;
    } else if (state === "issues") {
      // Issues on this page (or the whole website), by role: admins see all, developers their projects, testers their own.
      var ibody = el("div", { cls: "pb" });
      var seg = el("div", { cls: "seg" }, [["page", L2("This Page", "هذه الصفحة")], ["site", L2("Whole Website", "الموقع كله")]].map(function (o) { var sb = el("button", { text: o[1], onclick: function () { issueScope = o[0]; render(); } }); sb.setAttribute("aria-pressed", String(issueScope === o[0])); return sb; }));
      ibody.appendChild(seg);
      ui.appendChild(el("div", { cls: "panel" }, [el("div", { cls: "ph" }, [el("h2", { text: L2("Issues", "الملاحظات") }), el("span", { cls: "who", text: me.display_name + " · " + me.role })]), ibody,
        el("div", { cls: "pf" }, [el("button", { cls: "s", text: L2("Close", "إغلاق"), onclick: function () { state = "idle"; render(); } }), el("button", { cls: "s go2", text: t("report"), onclick: function () { startPick(); } }), el("button", { cls: "s", text: L2("My Work", "عملي"), onclick: function () { window.open("/__review/work", "_blank"); } })])]));
      fetchJson("GET", API + "/page-issues?scope=" + issueScope + "&path=" + encodeURIComponent(location.pathname)).then(function (j) {
        if (state !== "issues") return;
        if (!j.issues.length) { ibody.appendChild(el("div", { cls: "who", text: me.role === "tester" ? L2("You have not reported anything here yet. Press Report Issue to start.", "لم تسجل أي ملاحظة هنا بعد. اضغط تسجيل ملاحظة للبدء.") : L2("No issues here.", "لا توجد ملاحظات هنا.") })); return; }
        j.issues.forEach(function (i) { var done = ["fixed", "retest_passed", "rejected"].indexOf(i.status) >= 0;
          var row = el("button", { cls: "it" + (i.assignee_id === me.id ? " mine" : ""), onclick: function () { curIssue = i.id; state = "issue"; render(); } }, [
            el("div", {}, [el("b", { text: i.code + " " }), el("span", { cls: "pl " + (done ? "done" : "open"), text: stName(i.status) }), el("span", { cls: "pl sev-" + i.severity, text: T[lang].sev[i.severity] || i.severity })]),
            el("div", { cls: "cm", text: i.comment, dir: "auto" }),
            el("small", { text: (i.assignee ? L2("Owner: ", "المسؤول: ") + i.assignee : L2("No owner", "بلا مسؤول")) + " · " + L2("by ", "من ") + i.tester + (issueScope === "site" ? " · " + i.page_path : "") })]);
          row.setAttribute("data-issue", String(i.id)); ibody.appendChild(row); });
      }).catch(function (e) { ibody.appendChild(el("div", { cls: "msg", text: e.message })); });
    } else if (state === "issue") {
      // One issue, worked on in place: see it on the page, hand it to a teammate, change its status, resolve it with a screenshot.
      var dbody = el("div", { cls: "pb" }), dmsg = el("div", { cls: "msg" }), dfoot = el("div", { cls: "pf" }, [el("button", { cls: "s", text: L2("Back To List", "رجوع للقائمة"), onclick: function () { state = "issues"; render(); } }), el("button", { cls: "s", text: L2("Close", "إغلاق"), onclick: function () { state = "idle"; render(); } })]);
      var dh = el("h2", { text: "…" });
      ui.appendChild(el("div", { cls: "panel" }, [el("div", { cls: "ph" }, [dh, el("span", { cls: "who", text: me.display_name })]), dbody, dfoot]));
      var reopen = function () { loadPins(); if (state === "issue") render(); };
      fetchJson("GET", API + "/work/issues/" + curIssue).then(function (j) {
        if (state !== "issue") return; var i = j.issue, done = ["fixed", "retest_passed", "rejected"].indexOf(i.status) >= 0; dh.textContent = i.code;
        dbody.appendChild(el("div", {}, [el("span", { cls: "pl " + (done ? "done" : "open"), text: stName(i.status) }), el("span", { cls: "pl sev-" + i.severity, text: T[lang].sev[i.severity] || i.severity })]));
        dbody.appendChild(el("div", { text: i.comment, dir: "auto", style: "font-weight:600;font-size:14px" }));
        dbody.appendChild(el("div", { cls: "kvs", dir: "auto", text: L2("Reported by ", "سجّلها ") + i.tester + " · " + (i.assignee ? L2("Owner: ", "المسؤول: ") + i.assignee : L2("No owner yet", "بلا مسؤول بعد")) + (i.due_at ? " · " + L2("Due ", "الاستحقاق ") + new Date(i.due_at).toLocaleDateString() : "") }));
        // where it is
        var here = i.page_path === location.pathname, target = null; if (here && i.selector) target = findEl(i);
        var show = el("button", { cls: "s", text: here ? L2("Show On Page", "أظهرها في الصفحة") : L2("Open Its Page", "افتح صفحتها"), onclick: function () {
          if (!here) { store("__review_open_issue", String(i.id)); location.href = i.page_path || "/"; return; }
          if (!target) { dmsg.textContent = L2("That part of the page is not here any more. It may have been changed or removed.", "هذا الجزء لم يعد موجوداً في الصفحة. ربما تم تغييره أو حذفه."); return; }
          target.scrollIntoView({ block: "center", behavior: "smooth" }); var old = target.style.outline, oo = target.style.outlineOffset; target.style.outline = "4px solid #d92d20"; target.style.outlineOffset = "3px"; setTimeout(function () { target.style.outline = old; target.style.outlineOffset = oo; }, 3500); } });
        show.setAttribute("data-act", "show"); dbody.appendChild(el("div", { cls: "rw" }, [show]));
        // before and after
        if (i.has_shot || (j.fixes && j.fixes.length)) { var th = el("div", { cls: "th" });
          var fig = function (src, cap) { var im = el("img", { src: src, alt: cap }); im.onclick = function () { window.open(src, "_blank"); }; return el("figure", {}, [im, el("figcaption", { text: cap })]); };
          if (i.has_shot) th.appendChild(fig("/__review/shot/" + i.id, L2("When reported", "عند الإبلاغ")));
          (j.fixes || []).slice(-3).forEach(function (f) { th.appendChild(fig("/__review/fixshot/" + f.id, L2("After the fix", "بعد الإصلاح") + " · " + f.by)); });
          dbody.appendChild(el("div", { cls: "sec" }, [el("b", { text: L2("Before And After", "قبل وبعد") }), th])); }
        var note = el("textarea", { placeholder: L2("Note or question (optional)", "ملاحظة أو سؤال (اختياري)"), rows: 2 }); note.setAttribute("aria-label", "note");
        // hand to a teammate
        if (j.may_assign) { var sel = el("select"), give = el("button", { cls: "s go2", text: L2("Give", "إسناد") }); sel.setAttribute("aria-label", "teammate"); sel.setAttribute("data-act", "team"); give.setAttribute("data-act", "give");
          sel.appendChild(el("option", { value: "", text: L2("Choose a teammate…", "اختر زميلاً…") }));
          (teamCache ? Promise.resolve({ team: teamCache }) : fetchJson("GET", API + "/team")).then(function (tj) { teamCache = tj.team; tj.team.forEach(function (u) { sel.appendChild(el("option", { value: String(u.id), text: (u.id === me.id ? L2("Me", "أنا") : u.display_name) + " (" + u.role + ", " + u.open + L2(" open", " مفتوحة") + ")" })); }); if (i.assignee_id) sel.value = String(i.assignee_id); }).catch(function () {});
          give.onclick = function () { if (!sel.value) { sel.focus(); return; } give.disabled = true; fetchJson("POST", API + "/work/issues/" + i.id + "/assign", { user_id: +sel.value, note: note.value }).then(function () { teamCache = null; reopen(); }).catch(function (e) { give.disabled = false; dmsg.textContent = e.message; }); };
          dbody.appendChild(el("div", { cls: "sec" }, [el("b", { text: L2("Owner", "المسؤول") }), el("div", { cls: "rw" }, [sel, give])])); }
        // status moves, with proof when resolving
        var acts = el("div", { cls: "rw" }), withShot = null, moves = (j.moves || []).filter(function (x) { return !(x === "retest_passed" && me.role !== "admin"); });
        var canFix = moves.indexOf("fixed") >= 0;
        if (canFix) { var cb = el("input", { type: "checkbox", checked: true }); cb.setAttribute("data-act", "proofcb"); withShot = cb; }
        var proofOfPage = function () { var r = target ? target.getBoundingClientRect() : null; var rect = r && r.width ? { x: r.left, y: r.top, w: r.width, h: r.height } : { x: -20, y: -20, w: 1, h: 1 }; return capture(rect); };
        moves.forEach(function (to) { var mb = el("button", { cls: "s" + (to === "fixed" || to === "in_progress" ? " go2" : ""), text: to === "fixed" ? L2("Mark Fixed", "تم الإصلاح") : to === "in_progress" ? L2("Start Work", "بدء العمل") : stName(to) }); mb.setAttribute("data-to", to);
          mb.onclick = function () { if (to === "needs_clarification" && !note.value.trim()) { dmsg.textContent = L2("Write the question you need answered.", "اكتب السؤال الذي تحتاج إجابته."); note.focus(); return; }
            mb.disabled = true; dmsg.textContent = to === "fixed" && withShot && withShot.checked ? t("capturing") : "";
            (to === "fixed" && withShot && withShot.checked ? proofOfPage() : Promise.resolve(null)).then(function (sh) { var body = { status: to, note: note.value }; if (sh && sh.data) body.proof = sh.data; return fetchJson("POST", API + "/work/issues/" + i.id + "/status", body); })
              .then(reopen).catch(function (e) { mb.disabled = false; dmsg.textContent = e.message; }); };
          acts.appendChild(mb); });
        // the reporter (or an admin) confirms a fix here too
        if (i.status === "fixed" && (i.user_id === me.id || me.role === "admin")) [["pass", L2("Retest Passed", "نجحت إعادة الاختبار")], ["fail", L2("Retest Failed", "فشلت إعادة الاختبار")]].forEach(function (o) { var rb = el("button", { cls: "s" + (o[0] === "pass" ? " go2" : ""), text: o[1] }); rb.setAttribute("data-retest", o[0]);
          rb.onclick = function () { if (o[0] === "fail" && !note.value.trim()) { dmsg.textContent = L2("Say what is still wrong.", "اذكر ما الذي ما زال خاطئاً."); note.focus(); return; } rb.disabled = true; fetchJson("POST", API + "/retests/" + i.id, { result: o[0], note: note.value }).then(reopen).catch(function (e) { rb.disabled = false; dmsg.textContent = e.message; }); }; acts.appendChild(rb); });
        if (j.may_prove && !canFix) { var pb2 = el("button", { cls: "s", text: L2("Add Screenshot Of This Page As Proof", "أضف لقطة لهذه الصفحة كإثبات") }); pb2.setAttribute("data-act", "proof");
          pb2.onclick = function () { pb2.disabled = true; dmsg.textContent = t("capturing"); proofOfPage().then(function (sh) { if (!sh || !sh.data) throw new Error(L2("Could not take the screenshot.", "تعذر التقاط الصورة.")); return fetchJson("POST", API + "/work/issues/" + i.id + "/proof", { image: sh.data, note: note.value }); }).then(reopen).catch(function (e) { pb2.disabled = false; dmsg.textContent = e.message; }); }; acts.appendChild(pb2); }
        if (acts.childNodes.length || j.may_assign) { var sc = el("div", { cls: "sec" }, [el("b", { text: L2("Next Step", "الخطوة التالية") }), note, acts]);
          if (canFix) sc.appendChild(el("label", { style: "display:flex;gap:6px;align-items:center;font-size:12.5px;margin-top:8px" }, [withShot, el("span", { text: L2("Attach a screenshot of this page as proof of the fix", "أرفق لقطة لهذه الصفحة كإثبات للإصلاح") })]));
          dbody.appendChild(sc); }
        // comments
        var cs = el("div", { cls: "sec" }, [el("b", { text: L2("Comments", "التعليقات") + " (" + j.comments.length + ")" })]);
        j.comments.slice(-4).forEach(function (c) { cs.appendChild(el("div", { cls: "cmt", dir: "auto" }, [el("span", { text: c.body }), el("small", { text: c.by + " · " + new Date(c.at).toLocaleString() })])); });
        var ci = el("input", { type: "text", placeholder: L2("Write a comment…", "اكتب تعليقاً…") }), cbn = el("button", { cls: "s", text: L2("Send", "إرسال") }); ci.setAttribute("data-act", "comment"); cbn.setAttribute("data-act", "sendc");
        cbn.onclick = function () { if (!ci.value.trim()) return; cbn.disabled = true; fetchJson("POST", API + "/work/issues/" + i.id + "/comments", { body: ci.value }).then(reopen).catch(function (e) { cbn.disabled = false; dmsg.textContent = e.message; }); };
        cs.appendChild(el("div", { cls: "rw", style: "margin-top:6px" }, [ci, cbn])); dbody.appendChild(cs); dbody.appendChild(dmsg);
      }).catch(function (e) { dbody.appendChild(el("div", { cls: "msg", text: e.message })); });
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
  fetchJson("GET", API + "/me").then(function (j) { me = j.user; TARGET = j.target || TARGET; siteName = (j.site && j.site.name) || ""; render(); loadPins(); if (me) startReplay(); var pollAlerts = function () { fetchJson("GET", API + "/notifications").then(function (n) { if (n && n.unread !== alerts) { alerts = n.unread || 0; if (state === "idle" && tourStep < 0) render(); } }).catch(function () {}); }; pollAlerts(); setInterval(function () { if (document.visibilityState === "visible") pollAlerts(); }, 60000); if (j.track) { reportVisit(); setInterval(reportVisit, 1500); } }).catch(function () {});
})();
