/* Spotfix: Arabic for pages that were first written in English.
   The Arabic comes from a dictionary keyed by the English text.
   - SFI18N.add({ "English": "عربي" }) adds entries. Call it in the page's <head>, right after this file.
   - SFI18N.t("Explored {n} pages", { n: 3 }) gives a text in the current language, with its values filled in.
   - Text in the page is translated in place: a text node, or a placeholder, title, aria-label or alt,
     whose whole text (spaces aside) is a key. Anything inside translate="no" is never touched, so data stays as it is.
     Text the page adds later is translated as it arrives.
   - SFI18N.pat([[/^(\d+) pages$/, "{1} صفحة"], ...]) adds patterns for text with numbers or names in it; the Arabic
     can be a string with {1}, {2} for the captured parts, or a function that gets them.
   - SFI18N.n(3, ["صفحة واحدة", "صفحتان", "{n} صفحات", "{n} صفحة"]) picks the Arabic plural form for a number.
   - SFI18N.on(fn) runs fn after the language changes, so the page can draw its own text again.
   - A button with id="lang" and data-sfi18n switches the language; the Spotfix header uses it for its own switch.
   Loaded with data-lang, this file runs the page's language. Loaded without it, the page runs its own language and
   this file follows the page's <html lang>, so the shared entries below (the server's messages) are still translated. */
(function () {
  "use strict";
  var D = Object.create(null), PATS = [], lang = "en", subs = [], ATTRS = ["placeholder", "title", "aria-label", "alt"];
  var root = document.documentElement, me = document.currentScript, own = !!(me && me.hasAttribute("data-lang"));
  function two(l) { return (l || "").slice(0, 2) === "ar" ? "ar" : "en"; }
  if (own) {
    try { if (localStorage.getItem("__review_lang") === "ar") lang = "ar"; } catch (e) {}
    root.lang = lang; root.dir = lang === "ar" ? "rtl" : "ltr";
  } else lang = two(root.lang);

  function t(s, v) {
    var x = s == null ? "" : String(s);
    if (lang === "ar") { var a = ar(x); if (a != null) x = a; }
    if (v) x = x.replace(/\{(\w+)\}/g, function (m, k) { return v[k] == null ? "" : String(v[k]); });
    return x;
  }
  function plural(n, f) { n = Math.abs(+n); var m = n % 100; return String(n === 1 ? f[0] : n === 2 ? f[1] : m >= 3 && m <= 10 ? f[2] : f[3]).replace("{n}", n); }
  // The Arabic for a whole text: an entry, or else the first pattern that matches it.
  function ar(k) {
    if (k in D) return D[k];
    if (!/[A-Za-z]/.test(k)) return null;
    for (var i = 0; i < PATS.length; i++) {
      var m = PATS[i][0].exec(k);
      if (!m || m[0] !== k) continue;
      var r = PATS[i][1];
      return typeof r === "function" ? r.apply(null, m) : String(r).replace(/\{(\d)\}/g, function (x, j) { var v = m[+j]; return v == null ? "" : v in D ? D[v] : v; });
    }
    return null;
  }
  var SKIP = /^(SCRIPT|STYLE|TEXTAREA|PRE|CODE|SVG)$/i;
  function off(el) {
    for (; el && el.nodeType === 1; el = el.parentNode) {
      if (SKIP.test(el.tagName) || el.getAttribute("translate") === "no" || el.isContentEditable) return true;
    }
    return false;
  }
  function text(n) {
    if (n.__sfEn == null) {
      var k = n.nodeValue.trim(), a = k ? ar(k) : null;
      if (a == null) return;
      n.__sfEn = n.nodeValue; n.__sfKey = k; n.__sfAr = a;
    }
    var want = lang === "ar" ? n.__sfEn.replace(n.__sfKey, n.__sfAr) : n.__sfEn;
    if (n.nodeValue !== want) n.nodeValue = want;
  }
  function attrs(el) {
    for (var i = 0; i < ATTRS.length; i++) {
      var a = ATTRS[i];
      if (!el.hasAttribute(a)) continue;
      var v = el.getAttribute(a), st = el.__sfA || (el.__sfA = {}), s = st[a];
      if (!s || (v !== s.en && v !== s.set)) {
        var k = v.trim(), x = k ? ar(k) : null;
        if (x == null) { delete st[a]; continue; }
        s = st[a] = { en: v, key: k, ar: x };
      }
      s.set = lang === "ar" ? s.en.replace(s.key, s.ar) : s.en;
      if (v !== s.set) el.setAttribute(a, s.set);
    }
  }
  function label(b) { var want = lang === "ar" ? "English" : "عربي"; if (b.getAttribute("translate") !== "no") b.setAttribute("translate", "no"); if (b.textContent !== want) b.textContent = want; } // the switch names the other language, in that language, and is never translated
  var FILTER = { acceptNode: function (n) { return n.nodeType === 1 && (SKIP.test(n.tagName) || n.getAttribute("translate") === "no") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT; } };
  function walk(top) {
    if (!top) return;
    if (top.nodeType === 3) { if (!off(top.parentNode)) text(top); return; }
    if (top.nodeType !== 1 || off(top)) return;
    attrs(top); if (top.id === "lang" && top.hasAttribute("data-sfi18n")) label(top);
    var w = document.createTreeWalker(top, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, FILTER), n;
    while ((n = w.nextNode())) { if (n.nodeType === 3) { if (n.parentNode.getAttribute("translate") !== "no") text(n); } else { attrs(n); if (n.id === "lang" && n.hasAttribute("data-sfi18n")) label(n); } }
  }
  function changed() { walk(root); for (var i = 0; i < subs.length; i++) { try { subs[i](lang); } catch (e) { if (window.console) console.error(e); } } }
  new MutationObserver(function (ms) {
    for (var i = 0; i < ms.length; i++) {
      var m = ms[i];
      if (m.type === "attributes") {
        if (m.target === root) { if (m.attributeName === "lang" && two(root.lang) !== lang) { lang = two(root.lang); changed(); } continue; }
        if (!off(m.target)) attrs(m.target); continue;
      }
      for (var j = 0; j < m.addedNodes.length; j++) walk(m.addedNodes[j]);
    }
  }).observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ATTRS.concat("lang") });

  function set(l) {
    lang = l === "ar" ? "ar" : "en";
    try { localStorage.setItem("__review_lang", lang); } catch (e) {}
    root.lang = lang; root.dir = lang === "ar" ? "rtl" : "ltr";
    changed();
  }
  document.addEventListener("click", function (e) {
    var b = e.target && e.target.closest && e.target.closest("#lang");
    if (b && b.hasAttribute("data-sfi18n")) { e.preventDefault(); set(lang === "ar" ? "en" : "ar"); }
  });
  window.SFI18N = {
    add: function (d) { for (var k in d) D[k] = d[k]; if (lang === "ar") walk(root); },
    pat: function (list) { PATS = PATS.concat(list); if (lang === "ar") walk(root); },
    n: plural,
    t: t, on: function (f) { subs.push(f); }, set: set, walk: walk,
    lang: function () { return lang; }, ar: function () { return lang === "ar"; }
  };
  // What the Spotfix server says when something cannot be done, in Arabic.
  window.SFI18N.add({
    "Something went wrong.": "حدث خطأ ما.",
    "A WhatsApp template name uses lower-case letters, digits and underscores.": "اسم قالب واتساب يتكون من حروف إنجليزية صغيرة وأرقام وشرطات سفلية.",
    "A fix screenshot goes with marking the issue fixed.": "تُرفق لقطة الإصلاح عند تعليم الملاحظة كمُصلحة.",
    "A project with that name already exists.": "يوجد مشروع بهذا الاسم.",
    "A rule cannot move an issue to that status.": "لا يمكن لقاعدة نقل ملاحظة إلى هذه الحالة.",
    "A rule set off by a status change cannot change the status again.": "القاعدة التي يشغّلها تغيّر الحالة لا يمكنها تغيير الحالة مرة أخرى.",
    "Add your email address under My Details to get a preview.": "أضف بريدك الإلكتروني في «بياناتي» لتصلك المعاينة.",
    "An account with this email already exists. Sign in instead, or ask the administrator to reset your password.": "يوجد حساب بهذا البريد. سجّل الدخول بدلاً من ذلك، أو اطلب من المدير إعادة تعيين كلمة مرورك.",
    "An organization with this name already exists.": "توجد جهة بهذا الاسم.",
    "Attach a PNG or JPEG image of up to 5 MB.": "أرفق صورة PNG أو JPEG لا يزيد حجمها على 5 ميغابايت.",
    "Choose a day of the week.": "اختر يوماً من أيام الأسبوع.",
    "Choose a service, a model and a key first.": "اختر الخدمة والنموذج والمفتاح أولاً.",
    "Choose an hour between 0 and 23.": "اختر ساعة بين 0 و23.",
    "Choose at least one thing for the rule to do.": "اختر إجراءً واحداً على الأقل تنفذه القاعدة.",
    "Choose the issues to merge and the issue to keep.": "اختر الملاحظات التي تريد دمجها والملاحظة التي تبقى.",
    "Choose when the rule runs.": "اختر متى تعمل القاعدة.",
    "Choose which status sets the rule off.": "اختر الحالة التي تشغّل القاعدة.",
    "Choose who the issue is given to.": "اختر من تُسند إليه الملاحظة.",
    "Complete your profile first.": "أكمل بياناتك أولاً.",
    "Days to fix must be between 0 and 365.": "أيام الإصلاح يجب أن تكون بين 0 و365.",
    "Email is not set up on this Spotfix, so a reset link cannot be sent. Ask your administrator to reset your password.": "البريد غير مُعد في Spotfix هذه، لذلك لا يمكن إرسال رابط إعادة التعيين. اطلب من المدير إعادة تعيين كلمة مرورك.",
    "Enter a name for the organization.": "اكتب اسماً للجهة.",
    "Enter the email address to send the test to.": "اكتب عنوان البريد الذي تُرسل إليه الرسالة التجريبية.",
    "Enter your full name.": "اكتب اسمك الكامل.",
    "File not found.": "لم يُعثر على الملف.",
    "Give the project a name.": "اكتب اسماً للمشروع.",
    "Give the rule a name.": "اكتب اسماً للقاعدة.",
    "Give the task a title.": "اكتب عنواناً للمهمة.",
    "Give the website a name.": "اكتب اسماً للموقع.",
    "Issue not found.": "لم يُعثر على الملاحظة.",
    "Keep at least one website.": "أبقِ موقعاً واحداً على الأقل.",
    "No replay.": "لا توجد إعادة عرض.",
    "No screenshot.": "لا توجد لقطة شاشة.",
    "Not found.": "غير موجود.",
    "Nothing to change.": "لا يوجد ما يُغيَّر.",
    "Nothing to translate.": "لا يوجد ما يُترجَم.",
    "One of the values sent is not valid.": "إحدى القيم المرسلة غير صالحة.",
    "Only an administrator can add a new website. Ask them to add it for you.": "لا يضيف موقعاً جديداً إلا المدير. اطلب منه إضافته لك.",
    "Only an administrator can do this.": "هذا متاح للمدير فقط.",
    "Only an administrator can see logged issues.": "لا يرى الملاحظات المسجلة إلا المدير.",
    "Only an administrator can see this replay.": "لا يرى إعادة العرض هذه إلا المدير.",
    "Only an administrator can see this screenshot.": "لا يرى لقطة الشاشة هذه إلا المدير.",
    "Only developers and administrators assign issues.": "لا يسند الملاحظات إلا المطورون والمديرون.",
    "Only the owner of this issue or an administrator can add a fix screenshot.": "لا يضيف لقطة الإصلاح إلا مسؤول الملاحظة أو المدير.",
    "Only the owner or an administrator can release this issue.": "لا يستطيع ترك هذه الملاحظة إلا مسؤولها أو المدير.",
    "Only the platform owner can do this.": "هذا متاح لمالك المنصة فقط.",
    "Open Spotfix itself to do this.": "افتح Spotfix نفسها لتنفيذ هذا.",
    "Organization not found.": "لم يُعثر على الجهة.",
    "People have already answered. The questions can no longer be changed; create a new task instead.": "أجاب الناس بالفعل، فلم يعد ممكناً تغيير الأسئلة. أنشئ مهمة جديدة بدلاً من ذلك.",
    "Pick an active developer or administrator.": "اختر مطوّراً أو مديراً حسابه مفعّل.",
    "Project not found.": "لم يُعثر على المشروع.",
    "Rule not found.": "لم يُعثر على القاعدة.",
    "Say what is still wrong, so the developers can fix it.": "اذكر ما الذي ما زال خاطئاً، ليتمكن المطورون من إصلاحه.",
    "Set up an AI service in Admin Panel, Settings first.": "أعدّ خدمة ذكاء اصطناعي أولاً من لوحة الإدارة، قسم الإعدادات.",
    "Set up and switch on email first. The digest is sent by email.": "أعدّ البريد وفعّله أولاً، فالملخص يُرسل بالبريد.",
    "Set up and switch on email first.": "أعدّ البريد وفعّله أولاً.",
    "Setup is already complete. Sign in instead.": "اكتمل الإعداد بالفعل. سجّل الدخول بدلاً من ذلك.",
    "Sign in first.": "سجّل الدخول أولاً.",
    "Task not found.": "لم يُعثر على المهمة.",
    "Template language looks like en, ar or en_US.": "لغة القالب تُكتب مثل en أو ar أو en_US.",
    "That cell is not in the file.": "هذه الخلية ليست في الملف.",
    "That date does not look right.": "هذا التاريخ لا يبدو صحيحاً.",
    "That due date does not look right.": "تاريخ الاستحقاق هذا لا يبدو صحيحاً.",
    "That email address does not look right.": "عنوان البريد هذا لا يبدو صحيحاً.",
    "That email address has characters that cannot be used as a user name.": "يحتوي عنوان البريد على حروف لا تصلح لاسم المستخدم.",
    "That file is empty.": "هذا الملف فارغ.",
    "That person cannot be given issues. Pick an active user.": "لا يمكن إسناد ملاحظات إلى هذا الشخص. اختر مستخدماً حسابه مفعّل.",
    "That priority is not valid.": "هذه الأولوية غير صالحة.",
    "That service address does not look right.": "عنوان الخدمة هذا لا يبدو صحيحاً.",
    "That user name is already in use. Choose another for the new administrator.": "اسم المستخدم هذا مستخدم بالفعل. اختر اسماً آخر للمدير الجديد.",
    "That user name is already taken.": "اسم المستخدم هذا مأخوذ بالفعل.",
    "That website is no longer listed.": "لم يعد هذا الموقع مدرجاً.",
    "The \"from\" address does not look right.": "عنوان المرسل لا يبدو صحيحاً.",
    "The AI service address must be a public web address.": "يجب أن يكون عنوان خدمة الذكاء الاصطناعي عنواناً عاماً على الويب.",
    "The API version looks like v26.0.": "إصدار الواجهة يُكتب مثل v26.0.",
    "The General project cannot be removed.": "لا يمكن حذف المشروع العام.",
    "The General project cannot be switched off.": "لا يمكن إيقاف المشروع العام.",
    "The General project stays open to everyone.": "يبقى المشروع العام مفتوحاً للجميع.",
    "The Spotfix address does not look right.": "عنوان Spotfix لا يبدو صحيحاً.",
    "The WhatsApp phone number ID is a number from Meta, digits only.": "معرّف رقم هاتف واتساب رقم تعطيه Meta، ويتكون من أرقام فقط.",
    "The current password is wrong.": "كلمة المرور الحالية خاطئة.",
    "The email could not be sent. See the delivery log.": "تعذر إرسال البريد. راجع سجل الإرسال.",
    "The file did not arrive correctly. Try again.": "لم يصل الملف بشكل صحيح. حاول مرة أخرى.",
    "The mail server must be a public server name, for example smtp.example.com.": "يجب أن يكون خادم البريد اسم خادم عاماً، مثل smtp.example.com.",
    "The mail server must be a public server name.": "يجب أن يكون خادم البريد اسم خادم عاماً.",
    "The main organization cannot be switched off.": "لا يمكن إيقاف الجهة الرئيسية.",
    "The replay could not be read.": "تعذرت قراءة إعادة العرض.",
    "The user was created, but that email address does not look right, so no invite was emailed.": "أُنشئ المستخدم، لكن عنوان البريد لا يبدو صحيحاً، فلم تُرسل الدعوة بالبريد.",
    "There can be up to 50 rules. Remove one first.": "الحد الأقصى 50 قاعدة. احذف واحدة أولاً.",
    "There is no open suggestion for this issue.": "لا يوجد اقتراح مفتوح لهذه الملاحظة.",
    "This file has no corrected version.": "لا توجد نسخة مصححة لهذا الملف.",
    "This invite link is no longer valid. Ask the administrator for a new one.": "رابط الدعوة هذا لم يعد صالحاً. اطلب من المدير رابطاً جديداً.",
    "This issue is not waiting for a retest.": "هذه الملاحظة لا تنتظر إعادة اختبار.",
    "This join link is not active. Ask the administrator for a current one.": "رابط الانضمام هذا غير مفعّل. اطلب من المدير الرابط الحالي.",
    "This organization has no active administrator.": "ليس لهذه الجهة مدير حسابه مفعّل.",
    "This request did not come from Spotfix.": "هذا الطلب لم يأتِ من Spotfix.",
    "This request did not come from this page.": "هذا الطلب لم يأتِ من هذه الصفحة.",
    "This reset link is no longer valid. Ask for a new one.": "رابط إعادة التعيين هذا لم يعد صالحاً. اطلب رابطاً جديداً.",
    "This task is closed. Answers can no longer be changed.": "هذه المهمة مغلقة، ولم يعد ممكناً تغيير الإجابات.",
    "This task is closed.": "هذه المهمة مغلقة.",
    "This task is not on your list.": "هذه المهمة ليست في قائمتك.",
    "Too many attempts. Wait five minutes and try again.": "محاولات كثيرة. انتظر خمس دقائق ثم حاول مرة أخرى.",
    "Too many requests. Try again in an hour.": "طلبات كثيرة. حاول مرة أخرى بعد ساعة.",
    "Too many sign-ups from this network. Try again in an hour.": "تسجيلات كثيرة من هذه الشبكة. حاول مرة أخرى بعد ساعة.",
    "Turn WhatsApp on and fill in the token, phone number ID and template first.": "فعّل واتساب واملأ رمز الوصول ومعرّف رقم الهاتف والقالب أولاً.",
    "Turn email on and fill in the mail server and the \"from\" address first.": "فعّل البريد واملأ خادم البريد وعنوان المرسل أولاً.",
    "Type the corrected value, or write a comment.": "اكتب القيمة المصححة، أو اكتب تعليقاً.",
    "Unknown AI service.": "خدمة ذكاء اصطناعي غير معروفة.",
    "Unknown priority.": "أولوية غير معروفة.",
    "Unknown status. To mark a duplicate, use merge.": "حالة غير معروفة. لتعليم ملاحظة كمكررة استخدم الدمج.",
    "Up to 20 extra addresses.": "حتى 20 عنواناً إضافياً.",
    "Use a password of at least 10 characters.": "استخدم كلمة مرور من 10 أحرف على الأقل.",
    "Use a password of at least 8 characters, or leave it empty to create an invite link.": "استخدم كلمة مرور من 8 أحرف على الأقل، أو اتركها فارغة لإنشاء رابط دعوة.",
    "Use a password of at least 8 characters.": "استخدم كلمة مرور من 8 أحرف على الأقل.",
    "Use at least 8 characters.": "استخدم 8 أحرف على الأقل.",
    "Use mail port 587, 465, 2525 or 25.": "استخدم منفذ البريد 587 أو 465 أو 2525 أو 25.",
    "User names use letters, digits, dot, dash, underscore or @.": "اسم المستخدم يتكون من حروف وأرقام ونقطة وشرطة وشرطة سفلية أو @.",
    "User not found.": "لم يُعثر على المستخدم.",
    "Website not found.": "لم يُعثر على الموقع.",
    "Write a comment before saving.": "اكتب تعليقاً قبل الحفظ.",
    "Write a comment first.": "اكتب تعليقاً أولاً.",
    "Write the question you need answered.": "اكتب السؤال الذي تريد إجابته.",
    "Wrong user name or password.": "اسم المستخدم أو كلمة المرور غير صحيحة.",
    "You cannot move this issue to that status.": "لا يمكنك نقل هذه الملاحظة إلى هذه الحالة.",
    "You cannot remove your own admin access.": "لا يمكنك إزالة صلاحية الإدارة عن نفسك.",
    "You cannot replace your own password with an invite link.": "لا يمكنك استبدال كلمة مرورك برابط دعوة."
  });
})();
