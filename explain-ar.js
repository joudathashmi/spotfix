'use strict';
// Arabic for what the agents write. The agents record findings in English ("Page returns 502: /en/giga-projects").
// When a run is read in Arabic, this file rebuilds each title, detail and fix in Arabic from the same values, and
// gives explain.js its Arabic wording (what a check means, how a page is reached, how to check, the verdict).
// Anything it does not recognise stays in English, so nothing is ever lost. Text written by the AI reviewers
// (persona reviews, AI visual and language findings) is not translated: it is the reviewer's own words.

const RULE = require('./explain-ar-rules');

// ---------------------------------------------------------------- small helpers
// Arabic count with the right noun form: one, two, three to ten, eleven and more (0 uses the last form).
const N = (n, f) => { n = +n; const k = n === 1 ? 0 : n === 2 ? 1 : n >= 3 && n <= 10 ? 2 : 3; return f[k].replace('{n}', n); };
const PAGES = n => N(n, ['صفحة واحدة', 'صفحتين', '{n} صفحات', '{n} صفحة']);        // after a preposition: في صفحتين
const PAGES_N = n => N(n, ['صفحة واحدة', 'صفحتان', '{n} صفحات', '{n} صفحة']);       // as a subject: صفحتان
const VP = { desktop: 'الكمبيوتر المكتبي', laptop: 'الكمبيوتر المحمول', 'small laptop': 'المحمول الصغير', 'large screen': 'الشاشة الكبيرة', tablet: 'الجهاز اللوحي', phone: 'الهاتف', 'small phone': 'الهاتف الصغير' };
const vp = s => VP[String(s || '').toLowerCase().trim()] || s;
const EL = { header: 'رأس الصفحة', footer: 'تذييل الصفحة', 'tab bar': 'شريط التبويبات', menu: 'القائمة', 'pop-up': 'النافذة المنبثقة', 'sub-menu': 'القائمة الفرعية', breadcrumb: 'مسار التنقل', 'hero section': 'قسم الواجهة', 'cookie banner': 'شريط ملفات تعريف الارتباط', 'chat widget': 'نافذة المحادثة', notification: 'الإشعار', card: 'البطاقة', button: 'الزر', link: 'الرابط', image: 'الصورة', 'input field': 'حقل الإدخال', heading: 'العنوان', paragraph: 'الفقرة', 'list item': 'عنصر القائمة', text: 'النص', box: 'المربع', icon: 'الأيقونة', 'floating button': 'الزر العائم' };
const el = s => EL[String(s || '').toLowerCase().trim()] || s;
const LG = { English: 'الإنجليزية', Arabic: 'العربية', english: 'الإنجليزية', arabic: 'العربية' };
const lg = s => LG[s] || s;
const LANG_NAME = { en: 'الإنجليزية', ar: 'العربية' };
// "English menu", "Arabic phone menu" at the start of a menu title.
const where = (l, phone) => (phone ? 'قائمة الهاتف ' : 'القائمة ') + (l === 'Arabic' ? 'العربية' : 'الإنجليزية');
const PERSONA = { Accountant: 'المحاسب', CFO: 'المدير المالي', 'Tax And ZATCA Specialist': 'أخصائي الضريبة والزكاة', CEO: 'الرئيس التنفيذي', CTO: 'مدير التقنية', 'Chief Data Officer': 'مدير البيانات', Cybersecurity: 'الأمن السيبراني', Designer: 'المصمم', Developer: 'المطوّر' };
const persona = s => PERSONA[s] || s;
const TASK = {
  'A dashboard figure can be traced to its transactions': 'يمكن تتبع أي رقم في لوحة المؤشرات إلى معاملاته', 'A posted journal entry cannot be deleted': 'لا يمكن حذف قيد يومية مُرحّل',
  'An entry cannot be approved by the person who created it': 'لا يعتمد القيد من أنشأه', 'Balance sheet balances': 'الميزانية العمومية متوازنة',
  'Business health: margins, cash, collection, concentration, cost growth': 'صحة الأعمال: الهوامش والنقد والتحصيل والتركّز ونمو التكاليف', 'Changes are recorded in the audit trail': 'التغييرات مسجلة في سجل التدقيق',
  'Create a standard tax invoice (B2B)': 'إنشاء فاتورة ضريبية قياسية (B2B)', 'Credit note against the simplified invoice': 'إشعار دائن مقابل الفاتورة المبسطة',
  'Invoice with standard, zero-rated and exempt lines': 'فاتورة فيها بنود بالنسبة الأساسية وبنود بنسبة صفر وبنود معفاة', 'Post a balanced journal entry': 'ترحيل قيد يومية متوازن',
  'Posting into a closed period is refused': 'يُرفض الترحيل إلى فترة مقفلة', 'Profit and loss adds up': 'قائمة الأرباح والخسائر صحيحة الحساب',
  'Receivables aging agrees with the general ledger': 'أعمار الذمم المدينة تطابق دفتر الأستاذ العام', 'Record a part payment against the tax invoice': 'تسجيل دفعة جزئية مقابل الفاتورة الضريبية',
  'Revenue growth on the dashboard is calculated correctly': 'نمو الإيرادات في لوحة المؤشرات محسوب بشكل صحيح', 'Simplified tax invoice (B2C) carries a valid ZATCA QR code': 'الفاتورة الضريبية المبسطة (B2C) تحمل رمز QR صالحاً وفق متطلبات هيئة الزكاة والضريبة والجمارك',
  'The CEO account can view but not post': 'حساب الرئيس التنفيذي يعرض ولا يرحّل', 'The executive dashboard agrees with the financial reports': 'لوحة المؤشرات التنفيذية تطابق التقارير المالية',
  'Trial balance balances': 'ميزان المراجعة متوازن', 'Try to change a posted invoice (must be refused)': 'محاولة تعديل فاتورة مُرحّلة (يجب أن تُرفض)',
  'Try to post an unbalanced journal entry (must be refused)': 'محاولة ترحيل قيد يومية غير متوازن (يجب أن تُرفض)', 'VAT report agrees with the books': 'تقرير ضريبة القيمة المضافة يطابق الدفاتر',
  'A posted invoice cannot be deleted': 'لا يمكن حذف فاتورة مُرحّلة', 'Create the exempt test item': 'إنشاء صنف الاختبار المعفى', 'Create the test item taxed at 15%': 'إنشاء صنف اختبار خاضع لضريبة 15%',
  'Create the test taxes (15%, zero rated, exempt)': 'إنشاء ضرائب الاختبار (15%، نسبة صفر، معفاة)', 'Create the zero-rated test item': 'إنشاء صنف اختبار بنسبة صفر',
  'Posting into last year is refused (period close)': 'يُرفض الترحيل إلى السنة الماضية (إقفال الفترة)', 'The journal entry posted for the invoice balances': 'قيد اليومية المرحّل للفاتورة متوازن'
};
const task = s => TASK[s] || s;
// The CEO role's business figures and what each one means.
const METRIC = { 'Net profit margin': 'هامش صافي الربح', 'Current ratio (current assets / current liabilities)': 'نسبة التداول (الأصول المتداولة / الخصوم المتداولة)', 'Days to collect from customers (DSO)': 'أيام التحصيل من العملاء (DSO)', 'Cash runway at current monthly costs': 'مدة كفاية النقد بالتكاليف الشهرية الحالية', 'Revenue from the largest customer': 'الإيرادات من أكبر عميل', 'Cost growth compared with revenue growth': 'نمو التكاليف مقارنة بنمو الإيرادات' };
const RISK = { 'The business is losing money: costs are higher than revenue.': 'الأعمال تخسر: التكاليف أعلى من الإيرادات.', 'Margin is thin: a small fall in revenue would wipe out profit.': 'الهامش ضيق: انخفاض بسيط في الإيرادات يمحو الربح.', 'Short-term bills are larger than the assets available to pay them.': 'الالتزامات قصيرة الأجل أكبر من الأصول المتاحة لسدادها.', 'Customers take too long to pay, which ties up cash.': 'العملاء يتأخرون في الدفع، مما يحبس النقد.', 'Cash would run out soon if revenue stopped.': 'سينفد النقد قريباً لو توقفت الإيرادات.', 'Too dependent on one customer: losing it would hurt badly.': 'اعتماد كبير على عميل واحد: خسارته ستضر كثيراً.', 'Costs are growing faster than revenue, so margins are being squeezed.': 'التكاليف تنمو أسرع من الإيرادات، فتضيق الهوامش.' };
const units = s => String(s).replace(/(\d+) days\b/g, (m, n) => N(n, ['يوم واحد', 'يومان', '{n} أيام', '{n} يوماً'])).replace(/([\d.]+) months\b/g, '$1 شهر').replace(/^costs (.+), revenue (.+)$/, 'التكاليف $1، والإيرادات $2');
const ruleText = s => units(String(s).replace(/^at least (.+)$/, 'لا يقل عن $1').replace(/^at most (.+)$/, 'لا يزيد على $1').replace(/^costs not growing faster than revenue by more than (.+)$/, 'ألا تنمو التكاليف أسرع من الإيرادات بأكثر من $1').replace(/^costs not growing faster than revenue$/, 'ألا تنمو التكاليف أسرع من الإيرادات'));
const quoteList = s => String(s).replace(/" and "/g, '" و"').replace(/", "/g, '"، "');
const listAnd = s => String(s).replace(/, /g, '، ').replace(/ and /g, ' و');
const scroll = s => s ? ' أثناء التمرير' : '';
const HYGIENE = { 'Placeholder text (lorem ipsum)': 'نص مؤقت (lorem ipsum)', 'Programming value shown on the page ([object Object])': 'قيمة برمجية ظاهرة في الصفحة ([object Object])', 'Programming value shown on the page (undefined or NaN)': 'قيمة برمجية ظاهرة في الصفحة (undefined أو NaN)', 'Programming value shown on the page (null)': 'قيمة برمجية ظاهرة في الصفحة (null)', 'Template placeholder shown on the page': 'متغير قالب ظاهر في الصفحة', 'Unfinished marker (TODO or TBD) on the page': 'علامة عمل غير منتهٍ (TODO أو TBD) في الصفحة', 'Test or dummy content on the page': 'محتوى تجريبي أو وهمي في الصفحة', 'Dummy text (lorem ipsum) on the page': 'نص وهمي (lorem ipsum) في الصفحة', 'Program error text shown on the page': 'نص خطأ برمجي ظاهر في الصفحة', 'Space before punctuation': 'مسافة قبل علامة ترقيم', 'Repeated word': 'كلمة مكررة' };
const EXPOSED = { 'The source code history folder (.git) can be downloaded': 'مجلد سجل الشيفرة المصدرية (.git) يمكن تنزيله', 'The environment settings file (.env), which usually holds passwords and keys, can be downloaded': 'ملف إعدادات البيئة (.env)، الذي يحوي عادة كلمات المرور والمفاتيح، يمكن تنزيله', 'A .DS_Store file lists the folder contents': 'ملف .DS_Store يكشف محتويات المجلد', 'The web server status page is public': 'صفحة حالة خادم الويب عامة', 'A PHP information page shows server details': 'صفحة معلومات PHP تكشف تفاصيل الخادم', 'A backup of the WordPress settings file is public': 'نسخة احتياطية من ملف إعدادات ووردبريس متاحة للعامة', 'The server configuration file (web.config) can be downloaded': 'ملف إعدادات الخادم (web.config) يمكن تنزيله', 'The source code history folder (.svn) can be downloaded': 'مجلد سجل الشيفرة المصدرية (.svn) يمكن تنزيله', 'The application error log is public': 'سجل أخطاء التطبيق متاح للعامة', 'The application settings endpoint is public': 'واجهة إعدادات التطبيق متاحة للعامة' };
const HEADER_WHY = { 'tells browsers to always use the secure connection': 'يطلب من المتصفحات استخدام الاتصال الآمن دائماً', 'limits which scripts can run, the main defence against injected scripts': 'يحدد السكربتات المسموح بتشغيلها، وهو الدفاع الرئيسي ضد السكربتات المحقونة', 'stops other sites from showing this site inside a frame to trick visitors (clickjacking)': 'يمنع المواقع الأخرى من عرض هذا الموقع داخل إطار لخداع الزوار (clickjacking)', 'stops browsers from guessing file types': 'يمنع المتصفحات من تخمين أنواع الملفات', 'limits what addresses are shared with other sites': 'يحدّ من العناوين التي تُشارك مع المواقع الأخرى', 'turns off camera, microphone and location for scripts that do not need them': 'يوقف الكاميرا والميكروفون والموقع عن السكربتات التي لا تحتاجها' };
const LEGAL = { 'privacy policy': 'سياسة الخصوصية', 'terms of use': 'شروط الاستخدام', 'cookie policy': 'سياسة ملفات تعريف الارتباط' };

// Names of the accounting and e-invoicing checks, and the values they expect or find.
const CHECK = { 'Amount paid': 'المبلغ المدفوع', 'Assets equal liabilities plus equity': 'الأصول تساوي الخصوم مع حقوق الملكية', 'Balance due': 'الرصيد المستحق', 'Buyer VAT number shown on the tax invoice': 'الرقم الضريبي للمشتري ظاهر في الفاتورة الضريبية', 'Credit note amount before VAT': 'مبلغ الإشعار الدائن قبل الضريبة', 'Credit note refers to the original invoice': 'الإشعار الدائن يشير إلى الفاتورة الأصلية', 'Credit note total': 'إجمالي الإشعار الدائن', 'Debits equal credits': 'المدين يساوي الدائن', 'Invoice total unchanged after payment': 'إجمالي الفاتورة لم يتغير بعد الدفع', 'Issue date shown': 'تاريخ الإصدار ظاهر', 'Net profit equals income minus expenses': 'صافي الربح يساوي الإيرادات ناقص المصروفات', 'Original invoice balance after the credit note': 'رصيد الفاتورة الأصلية بعد الإشعار الدائن', 'QR VAT total matches the invoice VAT': 'إجمالي الضريبة في رمز QR يطابق ضريبة الفاتورة', 'QR code on the invoice can be read': 'رمز QR في الفاتورة قابل للقراءة', 'QR code uses ZATCA tag-length-value encoding (Base64)': 'رمز QR يستخدم ترميز TLV وفق متطلبات الهيئة (Base64)', 'QR date and time in ISO 8601 format': 'تاريخ ووقت رمز QR بصيغة ISO 8601', 'QR seller VAT number format': 'صيغة الرقم الضريبي للبائع في رمز QR', 'QR seller VAT number matches the invoice': 'الرقم الضريبي للبائع في رمز QR يطابق الفاتورة', 'QR total with VAT matches the invoice total': 'الإجمالي شامل الضريبة في رمز QR يطابق إجمالي الفاتورة', 'Reason for the credit note recorded': 'سبب الإشعار الدائن مسجل', 'Seller VAT number shown and valid': 'الرقم الضريبي للبائع ظاهر وصالح', 'Subtotal before VAT': 'المجموع قبل الضريبة', 'The action succeeded': 'نجح الإجراء', 'Total credit': 'إجمالي الدائن', 'Total debit': 'إجمالي المدين', 'Total debit equals total credit': 'إجمالي المدين يساوي إجمالي الدائن', 'Total equals subtotal plus VAT as shown': 'الإجمالي يساوي المجموع مع الضريبة كما هو ظاهر', 'Total with VAT': 'الإجمالي شامل الضريبة', 'Total': 'الإجمالي', 'VAT reversed on the credit note': 'عكس الضريبة في الإشعار الدائن', 'VAT (standard rated 15%, zero rated, exempt)': 'الضريبة (النسبة الأساسية 15%، نسبة صفر، معفاة)', 'Document numbers are unique and in sequence': 'أرقام المستندات فريدة ومتسلسلة', 'Every document number is unique': 'كل رقم مستند فريد', 'Numbers increase in the order documents were created': 'الأرقام تتزايد بترتيب إنشاء المستندات', 'The system refused a journal entry from the CEO account': 'النظام رفض قيد يومية من حساب الرئيس التنفيذي', 'The system refused an entry whose debits and credits differ': 'النظام رفض قيداً مدينه ودائنه مختلفان', 'The system refused posting into a closed period': 'النظام رفض الترحيل إلى فترة مقفلة', 'The system refused self-approval': 'النظام رفض الاعتماد الذاتي', 'The system refused the action': 'النظام رفض الإجراء', 'The system refused to change an issued invoice': 'النظام رفض تعديل فاتورة صادرة', 'The system refused to delete a posted entry': 'النظام رفض حذف قيد مُرحّل', 'The system refused to delete a posted invoice': 'النظام رفض حذف فاتورة مُرحّلة', 'The system refused to post an invoice dated last year': 'النظام رفض ترحيل فاتورة مؤرخة في السنة الماضية' };
const QR_TAG = { 'Seller name': 'اسم البائع', 'Seller VAT number': 'الرقم الضريبي للبائع', 'Invoice date and time': 'تاريخ الفاتورة ووقتها', 'Invoice total with VAT': 'إجمالي الفاتورة شامل الضريبة', 'VAT total': 'إجمالي الضريبة', 'Invoice hash': 'بصمة الفاتورة (hash)', 'Cryptographic signature': 'التوقيع التشفيري', 'Public key': 'المفتاح العام', 'ZATCA stamp': 'ختم الهيئة' };
const VALUE = { present: 'موجود', missing: 'ناقص', refused: 'رفض', accepted: 'قبول', equal: 'التساوي', 'a date': 'تاريخ', 'not shown': 'غير ظاهر', 'no title': 'بلا عنوان', yes: 'نعم', no: 'لا' };
const checkName = n => { let m; n = String(n).trim();
  if (CHECK[n]) return CHECK[n];
  if ((m = /^VAT at (\d+(?:\.\d+)?)%$/.exec(n))) return 'الضريبة بنسبة ' + m[1] + '%';
  if ((m = /^QR tag (\d+): (.+?)( \(Phase 2\))?$/.exec(n))) return 'وسم QR رقم ' + m[1] + ': ' + (QR_TAG[m[2]] || m[2]) + (m[3] ? ' (المرحلة الثانية)' : '');
  if ((m = /^Document is titled "(.+)"$/.exec(n))) return 'المستند بعنوان "' + m[1] + '"';
  return n; };
// "Total: expected 1,150.00, the system shows 1,000.00; ..." and an optional " What Super Bot saw: ..." at the end.
function checks(t) {
  let s = String(t || ''), saw = '';
  const k = s.indexOf(' What Super Bot saw: '); if (k >= 0) { saw = ' ما رآه سوبر بوت: ' + s.slice(k + 21); s = s.slice(0, k); }
  const out = s.split('; ').map(p => { const m = /^([\s\S]+?): expected ([\s\S]*?), the system shows ([\s\S]*)$/.exec(p); return m ? checkName(m[1]) + ': المتوقع ' + (VALUE[m[2]] || m[2]) + '، والنظام يُظهر ' + (VALUE[m[3]] || m[3]) : p; });
  return out.join('؛ ') + saw;
}

// ---------------------------------------------------------------- finding titles
// Each entry: the rules it serves, the English title it matches, and the Arabic built from the parts it captured.
// The "many pages" form of a title comes before the one-page form of the same rule.
const L1 = ['English', 'Arabic'];
const TITLE = [
  ['soft-404', /^An address that does not exist shows a normal page instead of "page not found"$/, () => 'عنوان غير موجود يعرض صفحة عادية بدل "الصفحة غير موجودة"'],
  ['https-redirect', /^The insecure address \(http:\/\/\) does not move visitors to the secure site \(https:\/\/\)$/, () => 'العنوان غير الآمن (http://) لا ينقل الزوار إلى الموقع الآمن (https://)'],
  ['robots-blocks-all', /^robots\.txt blocks every crawler from the whole site$/, () => 'ملف robots.txt يحجب كل الزواحف عن الموقع كله'],
  ['robots-blocks-ai', /^robots\.txt blocks AI crawlers: (.+)$/, m => 'ملف robots.txt يحجب زواحف الذكاء الاصطناعي: ' + listAnd(m[1])],
  ['sitemap-missing', /^No XML sitemap at \/sitemap\.xml$/, () => 'لا توجد خريطة موقع XML في /sitemap.xml'],
  ['sitemap-broken', /^(\d+) sitemap address(?:e?s)? out of a sample of (\d+) do not open$/, m => 'عناوين لا تُفتح في خريطة الموقع: ' + m[1] + ' من عينة من ' + m[2]],
  ['llms-missing', /^No llms\.txt file for AI assistants$/, () => 'لا يوجد ملف llms.txt لمساعدات الذكاء الاصطناعي'],
  ['llms-test-content', /^llms\.txt lists (\d+) test pages?$/, m => 'ملف llms.txt يذكر ' + N(m[1], ['صفحة تجريبية واحدة', 'صفحتين تجريبيتين', '{n} صفحات تجريبية', '{n} صفحة تجريبية'])],
  ['page-error', /^Page did not open: (.+)$/, m => 'الصفحة لم تُفتح: ' + m[1]],
  ['page-error', /^Page returns (\d+): (.+)$/, m => 'الصفحة تعيد الخطأ ' + m[1] + ': ' + m[2]],
  ['missing-translation', /^(Arabic|English) version does not open \((.+?)\): (.+)$/, m => 'النسخة ' + lg(m[1]) + ' لا تُفتح (' + m[2] + '): ' + m[3]],
  ['redirect-temporary', /^(\d+) addresses use a temporary redirect \(302 or 307\) instead of 301$/, m => N(m[1], ['عنوان واحد يستخدم', 'عنوانان يستخدمان', '{n} عناوين تستخدم', '{n} عنواناً تستخدم']) + ' تحويلاً مؤقتاً (302 أو 307) بدل 301'],
  ['redirect-temporary', /^Temporary redirect \((\d+)\) instead of 301 for (.+)$/, m => 'تحويل مؤقت (' + m[1] + ') بدل 301 للعنوان ' + m[2]],
  ['redirect-chain', /^(\d+) addresses redirect more than once$/, m => N(m[1], ['عنوان واحد يُحوَّل', 'عنوانان يُحوَّلان', '{n} عناوين تُحوَّل', '{n} عنواناً تُحوَّل']) + ' أكثر من مرة'],
  ['redirect-chain', /^Address redirects (\d+) times before the page opens$/, m => 'العنوان يُحوَّل ' + N(m[1], ['مرة واحدة', 'مرتين', '{n} مرات', '{n} مرة']) + ' قبل أن تُفتح الصفحة'],
  ['overlay-large', /^Cookie banner covers (\d+)% of the (.+) screen on first visit$/, m => 'شريط ملفات تعريف الارتباط يغطي ' + m[1] + '% من شاشة ' + vp(m[2]) + ' في الزيارة الأولى'],
  ['empty-area', /^Large empty area \((\d+) px tall\) on (.+)$/, m => 'مساحة فارغة كبيرة (بارتفاع ' + m[1] + ' بكسل) على ' + vp(m[2])],
  ['broken-image', /^Image does not load(?:: "([\s\S]+)")?$/, m => 'الصورة لا تُحمَّل' + (m[1] ? ': "' + m[1] + '"' : '')],
  ['image-placeholder', /^(Placeholder image shown instead of the real picture|Empty image slot, no picture uploaded)(?:: "([\s\S]+)")?$/, m => (/^Placeholder/.test(m[1]) ? 'صورة بديلة مؤقتة تظهر بدل الصورة الحقيقية' : 'مكان صورة فارغ، لم تُرفع صورة') + (m[2] ? ': "' + m[2] + '"' : '')],
  ['image-duplicate', /^The same picture is used (\d+) times on one page(?: for different items \(([\s\S]+)\))?$/, m => 'الصورة نفسها مستخدمة ' + N(m[1], ['مرة واحدة', 'مرتين', '{n} مرات', '{n} مرة']) + ' في صفحة واحدة' + (m[2] ? ' لعناصر مختلفة (' + quoteList(m[2]) + ')' : '')],
  ['lang-attr', /^(Arabic|English) pages declare the language as "(.*)"$/, m => m[2] === 'none' ? 'الصفحات ' + lg(m[1]) + ' لا تحدد لغتها' : 'الصفحات ' + lg(m[1]) + ' تحدد لغتها بأنها "' + m[2] + '"'],
  ['rtl-dir', /^Arabic page is not set to right-to-left \(dir="(.*)"\)$/, m => 'الصفحة العربية ليست مضبوطة من اليمين إلى اليسار (dir="' + m[1] + '")'],
  ['untranslated', /^(\d+) English texts? left on the Arabic page(?:, e\.g\. "([\s\S]+)")?$/, m => N(m[1], ['نص إنجليزي واحد متروك', 'نصان إنجليزيان متروكان', '{n} نصوص إنجليزية متروكة', '{n} نصاً إنجليزياً متروكاً']) + ' في الصفحة العربية' + (m[2] ? '، مثل "' + m[2] + '"' : '')],
  ['wrong-script', /^(\d+) Arabic texts? on the English page(?:, e\.g\. "([\s\S]+)")?$/, m => N(m[1], ['نص عربي واحد', 'نصان عربيان', '{n} نصوص عربية', '{n} نصاً عربياً']) + ' في الصفحة الإنجليزية' + (m[2] ? '، مثل "' + m[2] + '"' : '')],
  ['heading-hierarchy', /^(H\d) headings look bigger than (H\d) headings \(([\d.]+) px against ([\d.]+) px\)$/, m => 'عناوين ' + m[1] + ' تبدو أكبر من عناوين ' + m[2] + ' (' + m[3] + ' بكسل مقابل ' + m[4] + ' بكسل)'],
  ['line-length', /^Lines of text are too long to read comfortably on (\d+) pages$/, m => 'أسطر النص أطول من أن تُقرأ بارتياح في ' + PAGES(m[1])],
  ['line-length', /^Lines of text are about (\d+) characters long$/, m => 'طول أسطر النص نحو ' + N(m[1], ['حرف واحد', 'حرفين', '{n} أحرف', '{n} حرفاً'])],
  ['line-height', /^Text lines are packed too tightly on (\d+) pages$/, m => 'أسطر النص متلاصقة جداً في ' + PAGES(m[1])],
  ['line-height', /^Text lines are packed too tightly \(line height ([\d.]+) times the text size\)$/, m => 'أسطر النص متلاصقة جداً (ارتفاع السطر ' + m[1] + ' من حجم النص)'],
  ['rtl-align', /^(\d+) Arabic text blocks? (written left to right|aligned left) on the Arabic page$/, m => 'نص عربي ' + (/written/.test(m[2]) ? 'مكتوب من اليسار إلى اليمين' : 'محاذى لليسار') + ' في الصفحة العربية (' + N(m[1], ['كتلة واحدة', 'كتلتان', '{n} كتل', '{n} كتلة']) + ')'],
  ['ar-punctuation', /^English punctuation inside Arabic text on (\d+) pages$/, m => 'علامات ترقيم إنجليزية داخل نص عربي في ' + PAGES(m[1])],
  ['ar-punctuation', /^English punctuation \("(.+)"\) inside Arabic text$/, m => 'علامة ترقيم إنجليزية ("' + m[1] + '") داخل نص عربي'],
  ['ar-broken', /^Arabic letters are not joined properly in (\d+) texts?$/, m => 'الحروف العربية غير متصلة كما يجب في ' + N(m[1], ['نص واحد', 'نصين', '{n} نصوص', '{n} نصاً'])],
  ['ar-mixed', /^English letters mixed into Arabic words, e\.g\. "([\s\S]+)"$/, m => 'حروف إنجليزية مختلطة بكلمات عربية، مثل "' + m[1] + '"'],
  ['anchor-missing', /^Link "([\s\S]+)" jumps to a section that does not exist \(#(.+)\)$/, m => 'الرابط "' + m[1] + '" يقفز إلى قسم غير موجود (#' + m[2] + ')'],
  ['mixed-content', /^Insecure \(http\) files on secure pages on (\d+) pages$/, m => 'ملفات غير آمنة (http) في صفحات آمنة في ' + PAGES(m[1])],
  ['mixed-content', /^(\d+) files? loaded over insecure http on a secure page$/, m => N(m[1], ['ملف واحد محمّل', 'ملفان محمّلان', '{n} ملفات محمّلة', '{n} ملفاً محمّلاً']) + ' عبر http غير الآمن في صفحة آمنة'],
  ['favicon-missing', /^No browser tab icon \(favicon\)$/, () => 'لا توجد أيقونة لتبويب المتصفح (favicon)'],
  ['sticky-tall', /^A fixed bar covers (\d+)% of the phone screen at the (top|bottom)$/, m => 'شريط ثابت يغطي ' + m[1] + '% من شاشة الهاتف في ' + (m[2] === 'top' ? 'الأعلى' : 'الأسفل')],
  ['offensive-word', /^Offensive word on the page: "([\s\S]+)"$/, m => 'كلمة مسيئة في الصفحة: "' + m[1] + '"'],
  ['reference-missing', /^The region (.+?) shows (\d+) of (\d+) regions; missing: ([\s\S]+)$/, m => ({ map: 'خريطة المناطق', list: 'قائمة المناطق' }[m[1]] || 'عرض المناطق ' + m[1]) + ' يعرض ' + m[2] + ' من ' + m[3] + ' منطقة، والناقص: ' + listAnd(m[4])],
  ['reference-wrong', /^Region name "(.+)" is not a region of Saudi Arabia; did you mean "(.+)"\?$/, m => 'اسم المنطقة "' + m[1] + '" ليس منطقة في المملكة العربية السعودية، هل تقصد "' + m[2] + '"؟'],
  ['legal-missing', /^No link to the (.+) on the (Arabic|English) home page$/, m => 'لا يوجد رابط إلى ' + m[1].split(', ').map(x => LEGAL[x] || x).join('، ') + ' في الصفحة الرئيسية ' + lg(m[2])],
  ['copyright-year', /^Copyright year shows (\d+) instead of (\d+)$/, m => 'سنة حقوق النشر تظهر ' + m[1] + ' بدل ' + m[2]],
  ['form-email-type', /^Email fields on (\d+) pages are not set as email fields$/, m => 'حقول البريد في ' + PAGES(m[1]) + ' غير مضبوطة كحقول بريد'],
  ['form-email-type', /^(\d+) email fields? not set as type="email" on (.+)$/, m => N(m[1], ['حقل بريد واحد غير مضبوط', 'حقلا بريد غير مضبوطين', '{n} حقول بريد غير مضبوطة', '{n} حقل بريد غير مضبوط']) + ' بـ type="email" في ' + m[2]],
  ['video-broken', /^Video does not play: (.+)$/, m => 'الفيديو لا يعمل: ' + (m[1] === 'video' ? 'فيديو' : m[1])],
  ['image-stretched', /^Image is stretched \(file ([\d.]+):1, shown ([\d.]+):1\)$/, m => 'الصورة ممطوطة (نسبة الملف ' + m[1] + ':1، والمعروضة ' + m[2] + ':1)'],
  ['image-blurry', /^Image looks blurry: file is ([\d×x]+) px, shown (\d+) px wide$/, m => 'الصورة تبدو ضبابية: عرض الملف ' + m[1] + ' بكسل، والمعروض ' + m[2] + ' بكسل'],
  ['spelling', /^Possible spelling mistake: "(.+?)"(?: \(did you mean "(.+)"\?\))?$/, m => 'خطأ إملائي محتمل: "' + m[1] + '"' + (m[2] ? ' (هل تقصد "' + m[2] + '"؟)' : '')],
  ['h1-missing', /^(\d+) pages have no main heading \(H1\)$/, m => N(m[1], ['صفحة واحدة بلا', 'صفحتان بلا', '{n} صفحات بلا', '{n} صفحة بلا']) + ' عنوان رئيسي (H1)'],
  ['h1-missing', /^No main heading \(H1\) on (.+)$/, m => 'لا يوجد عنوان رئيسي (H1) في ' + m[1]],
  ['h1-multiple', /^(\d+) pages have more than one main heading \(H1\)$/, m => N(m[1], ['صفحة واحدة فيها', 'صفحتان فيهما', '{n} صفحات فيها', '{n} صفحة فيها']) + ' أكثر من عنوان رئيسي (H1)'],
  ['h1-multiple', /^(\d+) main headings \(H1\) on (.+)$/, m => N(m[1], ['عنوان رئيسي واحد', 'عنوانان رئيسيان', '{n} عناوين رئيسية', '{n} عنواناً رئيسياً']) + ' (H1) في ' + m[2]],
  ['hreflang-missing', /^(\d+) pages have no language alternates \(hreflang\)$/, m => N(m[1], ['صفحة واحدة بلا', 'صفحتان بلا', '{n} صفحات بلا', '{n} صفحة بلا']) + ' بدائل لغوية (hreflang)'],
  ['hreflang-missing', /^No language alternates \(hreflang\) on (.+)$/, m => 'لا توجد بدائل لغوية (hreflang) في ' + m[1]],
  ['dead-link', /^Link goes nowhere: "([\s\S]+)"$/, m => 'رابط لا يقود إلى أي مكان: "' + (m[1] === 'no text' ? 'بلا نص' : m[1]) + '"'],
  ['tap-target', /^Tap targets smaller than 24 px on phone on (\d+) pages$/, m => 'عناصر لمس أصغر من 24 بكسل على الهاتف في ' + PAGES(m[1])],
  ['tap-target', /^(\d+) tap targets? smaller than 24 by 24 px on phone, e\.g\. "([\s\S]+)" \((\d+)×(\d+)\)$/, m => N(m[1], ['عنصر لمس واحد أصغر', 'عنصرا لمس أصغر', '{n} عناصر لمس أصغر', '{n} عنصر لمس أصغر']) + ' من 24 في 24 بكسل على الهاتف، مثل "' + m[2] + '" (' + m[3] + '×' + m[4] + ')'],
  ['small-text', /^Text under 12 px on phone on (\d+) pages$/, m => 'نص أصغر من 12 بكسل على الهاتف في ' + PAGES(m[1])],
  ['small-text', /^(\d+) text styles? under 12 px on phone, e\.g\. "([\s\S]+)" \(([\d.]+) px\)$/, m => N(m[1], ['نمط نص واحد أصغر', 'نمطا نص أصغر', '{n} أنماط نص أصغر', '{n} نمط نص أصغر']) + ' من 12 بكسل على الهاتف، مثل "' + m[2] + '" (' + m[3] + ' بكسل)'],
  ['lcp', /^Main content appears late on (.+) on (\d+) pages \(worst ([\d.]+) s\)$/, m => 'المحتوى الرئيسي يتأخر في الظهور على ' + vp(m[1]) + ' في ' + PAGES(m[2]) + ' (الأسوأ ' + m[3] + ' ث)'],
  ['lcp', /^Main content appears after ([\d.]+) s on (.+)$/, m => 'المحتوى الرئيسي يظهر بعد ' + m[1] + ' ث على ' + vp(m[2])],
  ['cls', /^Layout shifts while loading on (.+) on (\d+) pages$/, m => 'التخطيط يتحرك أثناء التحميل على ' + vp(m[1]) + ' في ' + PAGES(m[2])],
  ['cls', /^Layout shifts while loading \(CLS ([\d.]+)\) on (.+)$/, m => 'التخطيط يتحرك أثناء التحميل (CLS ' + m[1] + ') على ' + vp(m[2])],
  ['html-size', /^Page HTML over 0\.6 MB on (\d+) pages$/, m => 'شيفرة HTML تتجاوز 0.6 ميغابايت في ' + PAGES(m[1])],
  ['html-size', /^Page HTML is ([\d.]+) MB(?: \(([\d.]+) MB compressed\))?$/, m => 'حجم شيفرة HTML للصفحة ' + m[1] + ' ميغابايت' + (m[2] ? ' (' + m[2] + ' ميغابايت مضغوطة)' : '')],
  ['page-weight', /^Pages download over 5 MB on (.+) \((\d+) pages\)$/, m => 'صفحات تنزّل أكثر من 5 ميغابايت على ' + vp(m[1]) + ' (' + PAGES_N(m[2]) + ')'],
  ['page-weight', /^Page downloads ([\d.]+) MB on (.+) \((\d+) files\)$/, m => 'الصفحة تنزّل ' + m[1] + ' ميغابايت على ' + vp(m[2]) + ' (' + N(m[3], ['ملف واحد', 'ملفان', '{n} ملفات', '{n} ملفاً']) + ')'],
  ['big-image', /^Images over 400 KB on (\d+) pages$/, m => 'صور أكبر من 400 كيلوبايت في ' + PAGES(m[1])],
  ['big-image', /^(\d+) images? over 400 KB, largest (\d+) KB$/, m => N(m[1], ['صورة واحدة', 'صورتان', '{n} صور', '{n} صورة']) + ' أكبر من 400 كيلوبايت، أكبرها ' + m[2] + ' كيلوبايت'],
  ['slow-response', /^Server is slow to respond on (\d+) pages$/, m => 'الخادم بطيء الاستجابة في ' + PAGES(m[1])],
  ['slow-response', /^Server took ([\d.]+) s to start sending the page$/, m => 'استغرق الخادم ' + m[1] + ' ث ليبدأ إرسال الصفحة'],
  ['title-missing', /^(\d+) pages have no title$/, m => N(m[1], ['صفحة واحدة بلا عنوان', 'صفحتان بلا عنوان', '{n} صفحات بلا عنوان', '{n} صفحة بلا عنوان'])],
  ['title-missing', /^No page title in the HTML of (.+)$/, m => 'لا يوجد عنوان صفحة في شيفرة HTML لـ ' + m[1]],
  ['title-length', /^(\d+) pages have titles outside 50 to 60 characters$/, m => N(m[1], ['صفحة واحدة عنوانها', 'صفحتان عنواناهما', '{n} صفحات عناوينها', '{n} صفحة عناوينها']) + ' خارج نطاق 50 إلى 60 حرفاً'],
  ['title-length', /^Page title is (\d+) characters: "([\s\S]*)"$/, m => 'طول عنوان الصفحة ' + N(m[1], ['حرف واحد', 'حرفان', '{n} أحرف', '{n} حرفاً']) + ': "' + m[2] + '"'],
  ['description-missing', /^(\d+) pages have no meta description$/, m => N(m[1], ['صفحة واحدة بلا', 'صفحتان بلا', '{n} صفحات بلا', '{n} صفحة بلا']) + ' وصف تعريفي'],
  ['description-missing', /^No meta description on (.+)$/, m => 'لا يوجد وصف تعريفي في ' + m[1]],
  ['description-length', /^(\d+) pages have descriptions outside 120 to 155 characters$/, m => N(m[1], ['صفحة واحدة وصفها', 'صفحتان وصفاهما', '{n} صفحات أوصافها', '{n} صفحة أوصافها']) + ' خارج نطاق 120 إلى 155 حرفاً'],
  ['description-length', /^Meta description is (\d+) characters on (.+)$/, m => 'طول الوصف التعريفي ' + N(m[1], ['حرف واحد', 'حرفان', '{n} أحرف', '{n} حرفاً']) + ' في ' + m[2]],
  ['social-tags-missing', /^(\d+) pages are missing Open Graph or Twitter Card tags$/, m => N(m[1], ['صفحة واحدة تنقصها', 'صفحتان تنقصهما', '{n} صفحات تنقصها', '{n} صفحة تنقصها']) + ' وسوم Open Graph أو Twitter Card'],
  ['social-tags-missing', /^Missing (.+) tags on (.+)$/, m => 'وسوم ' + m[1].replace(' and ', ' و') + ' ناقصة في ' + m[2]],
  ['schema-invalid', /^Structured data \(JSON-LD\) does not parse on (\d+) pages$/, m => 'البيانات المنظمة (JSON-LD) لا تُقرأ في ' + PAGES(m[1])],
  ['schema-invalid', /^Structured data \(JSON-LD\) does not parse on (.+)$/, m => 'البيانات المنظمة (JSON-LD) لا تُقرأ في ' + m[1]],
  ['canonical-mismatch', /^The canonical address points to another page on (\d+) pages$/, m => 'العنوان المعتمد يشير إلى صفحة أخرى في ' + PAGES(m[1])],
  ['canonical-mismatch', /^Canonical address of (.+) points to (.+)$/, m => 'العنوان المعتمد لـ ' + m[1] + ' يشير إلى ' + m[2]],
  ['canonical-missing', /^(\d+) pages have no canonical address$/, m => N(m[1], ['صفحة واحدة بلا', 'صفحتان بلا', '{n} صفحات بلا', '{n} صفحة بلا']) + ' عنوان معتمد (canonical)'],
  ['canonical-missing', /^No canonical address on (.+)$/, m => 'لا يوجد عنوان معتمد (canonical) في ' + m[1]],
  ['schema-missing', /^(\d+) pages have no JSON-LD schema in their HTML$/, m => N(m[1], ['صفحة واحدة بلا', 'صفحتان بلا', '{n} صفحات بلا', '{n} صفحة بلا']) + ' بيانات JSON-LD في شيفرتها'],
  ['schema-missing', /^No JSON-LD schema in the HTML of (.+)$/, m => 'لا توجد بيانات JSON-LD في شيفرة HTML لـ ' + m[1]],
  ['noindex', /^(\d+) pages are marked noindex$/, m => N(m[1], ['صفحة واحدة موسومة', 'صفحتان موسومتان', '{n} صفحات موسومة', '{n} صفحة موسومة']) + ' بـ noindex'],
  ['noindex', /^Page is marked noindex: (.+)$/, m => 'الصفحة موسومة بـ noindex: ' + m[1]],
  ['csr-only', /^(\d+) pages show most of their text only after JavaScript runs$/, m => N(m[1], ['صفحة واحدة لا تُظهر', 'صفحتان لا تُظهران', '{n} صفحات لا تُظهر', '{n} صفحة لا تُظهر']) + ' معظم نصها إلا بعد تشغيل JavaScript'],
  ['csr-only', /^Only (\d+)% of the text is in the HTML crawlers receive: (.+)$/, m => m[1] + '% فقط من النص موجود في شيفرة HTML التي تتلقاها الزواحف: ' + m[2]],
  ['console-error', /^JavaScript error: ([\s\S]+)$/, m => 'خطأ JavaScript: ' + m[1]],
  ['failed-request', /^File failed to load \((.+?)\): (.+)$/, m => 'فشل تحميل ملف (' + m[1] + '): ' + m[2]],
  ['cache-missing', /^(\d+) of (\d+) files on the home page are not cached by browsers for a day or more$/, m => 'ملفات في الصفحة الرئيسية لا تحفظها المتصفحات يوماً أو أكثر: ' + m[1] + ' من ' + m[2]],
  ['compression-missing', /^(\d+) of (\d+) script and style files are sent without compression$/, m => 'ملفات سكربت وتنسيق تُرسل دون ضغط: ' + m[1] + ' من ' + m[2]],
  ['cdn-missing', /^No CDN detected for the site's pages and files$/, () => 'لم تُكتشف شبكة توزيع محتوى (CDN) لصفحات الموقع وملفاته'],
  ['image-format', /^(\d+) large images? served as JPEG or PNG instead of WebP or AVIF$/, m => N(m[1], ['صورة كبيرة واحدة مقدَّمة', 'صورتان كبيرتان مقدَّمتان', '{n} صور كبيرة مقدَّمة', '{n} صورة كبيرة مقدَّمة']) + ' بصيغة JPEG أو PNG بدل WebP أو AVIF'],
  ['unminified', /^(\d+) script or style files? not minified$/, m => N(m[1], ['ملف سكربت أو تنسيق واحد غير مصغّر', 'ملفا سكربت أو تنسيق غير مصغّرين', '{n} ملفات سكربت أو تنسيق غير مصغّرة', '{n} ملف سكربت أو تنسيق غير مصغّر'])],
  ['analytics-missing', /^No analytics tag was seen loading on the home page$/, () => 'لم يُرصد تحميل وسم تحليلات في الصفحة الرئيسية'],
  ['keyboard-none', /^Pressing Tab does not move to any link or button on the (Arabic|English) home page$/, m => 'الضغط على Tab لا ينتقل إلى أي رابط أو زر في الصفحة الرئيسية ' + lg(m[1])],
  ['keyboard-trap', /^Keyboard focus gets stuck on "([\s\S]+)" \((Arabic|English) home page\)$/, m => 'تركيز لوحة المفاتيح يعلق عند "' + m[1] + '" (الصفحة الرئيسية ' + lg(m[2]) + ')'],
  ['focus-invisible', /^(\d+) of (\d+) links and buttons show no visible focus when reached with Tab \((Arabic|English)\)$/, m => 'روابط وأزرار لا تُظهر تركيزاً مرئياً عند الوصول إليها بـ Tab: ' + m[1] + ' من ' + m[2] + ' (' + lg(m[3]) + ')'],
  ['menu-missing', /^No main menu found on the (.+) \((English|Arabic) menu\)$/, m => 'لم يُعثر على قائمة رئيسية على ' + vp(m[1]) + ' (' + where(m[2]) + ')'],
  ['menu-dead-item', /^(English|Arabic) menu: "([\s\S]+)" does nothing when hovered or clicked$/, m => where(m[1]) + ': "' + m[2] + '" لا يفعل شيئاً عند المرور عليه أو النقر'],
  ['menu-dropdown-broken', /^(English|Arabic) menu: the "([\s\S]+)" dropdown does not open$/, m => where(m[1]) + ': القائمة المنسدلة "' + m[2] + '" لا تُفتح'],
  ['menu-dead-child', /^(English|Arabic) menu: (\d+) links? under "([\s\S]+?)" have no real address, e\.g\. "([\s\S]+)"$/, m => where(m[1]) + ': ' + N(m[2], ['رابط واحد', 'رابطان', '{n} روابط', '{n} رابطاً']) + ' تحت "' + m[3] + '" بلا عنوان حقيقي، مثل "' + m[4] + '"'],
  ['menu-offscreen', /^(English|Arabic) menu: the "([\s\S]+)" dropdown runs (\d+) px off the screen$/, m => where(m[1]) + ': القائمة المنسدلة "' + m[2] + '" تخرج عن الشاشة بمقدار ' + m[3] + ' بكسل'],
  ['menu-duplicate', /^(English|Arabic) menu: "([\s\S]+?)" lists the same link twice: ([\s\S]+)$/, m => where(m[1]) + ': "' + m[2] + '" يذكر الرابط نفسه مرتين: ' + listAnd(m[3])],
  ['menu-empty-label', /^(English|Arabic) menu: (\d+) links? under "([\s\S]+)" have no text$/, m => where(m[1]) + ': ' + N(m[2], ['رابط واحد', 'رابطان', '{n} روابط', '{n} رابطاً']) + ' تحت "' + m[3] + '" بلا نص'],
  ['menu-too-many', /^(English|Arabic) menu has (\d+) top-level items$/, m => where(m[1]) + ' فيها ' + N(m[2], ['عنصر رئيسي واحد', 'عنصران رئيسيان', '{n} عناصر رئيسية', '{n} عنصراً رئيسياً'])],
  ['menu-label-clash', /^(English|Arabic) menu: (\d+) labels? lead to different pages, e\.g\. "([\s\S]+)"$/, m => where(m[1]) + ': ' + N(m[2], ['تسمية واحدة تقود', 'تسميتان تقودان', '{n} تسميات تقود', '{n} تسمية تقود']) + ' إلى صفحات مختلفة، مثل "' + m[3] + '"'],
  ['menu-untranslated', /^Arabic menu: (\d+) items? show English text, e\.g\. "([\s\S]*)"$/, m => 'القائمة العربية: ' + N(m[1], ['عنصر واحد يعرض', 'عنصران يعرضان', '{n} عناصر تعرض', '{n} عنصراً تعرض']) + ' نصاً إنجليزياً، مثل "' + m[2] + '"'],
  ['menu-mobile-missing', /^No menu button on phones \((Arabic|English)\)$/, m => 'لا يوجد زر قائمة على الهواتف (' + lg(m[1]) + ')'],
  ['menu-mobile-broken', /^(English|Arabic) phone menu opens only (\d+) links?$/, m => where(m[1], true) + ' لا تفتح إلا ' + N(m[2], ['رابطاً واحداً', 'رابطين', '{n} روابط', '{n} رابطاً'])],
  ['menu-mobile-small', /^(English|Arabic) phone menu: (\d+) links? under 24 px tall, e\.g\. ([\s\S]+)$/, m => where(m[1], true) + ': ' + N(m[2], ['رابط واحد', 'رابطان', '{n} روابط', '{n} رابطاً']) + ' بارتفاع أقل من 24 بكسل، مثل ' + m[3]],
  ['menu-link-broken', /^Menu link is broken \((.+?)\): ([\s\S]+) → (.+)$/, m => 'رابط القائمة معطوب (' + m[1] + '): ' + m[2] + ' ← ' + m[3]],
  ['menu-inconsistent', /^The (Arabic|English) menu is different on (\d+) pages?$/, m => 'القائمة ' + lg(m[1]) + ' مختلفة في ' + PAGES(m[2])],
  ['menu-parity', /^English and Arabic menus differ: ([\s\S]+)$/, m => 'القائمتان الإنجليزية والعربية مختلفتان: ' + m[1].replace(/^top-level items: English (\d+), Arabic (\d+)$/, 'العناصر الرئيسية: الإنجليزية $1، والعربية $2').replace(/^"([\s\S]+)": English (\d+) links, Arabic (\d+)$/, '"$1": الإنجليزية $2 روابط، والعربية $3')],
  ['reduced-motion', /^With "reduce motion" turned on, ([\s\S]+) \((.+?)\)$/, m => 'مع تفعيل "تقليل الحركة"، ' + m[1].split(' and ').map(p => p.replace(/^(\d+)% of the text does not appear$/, '$1% من النص لا يظهر').replace(/^the menu does not open$/, 'القائمة لا تُفتح').replace(/^the page is (\d+) px wider than the screen$/, 'الصفحة أعرض من الشاشة بمقدار $1 بكسل')).join('، و') + ' (' + m[2].replace(/^(\S+(?: \S+)?)( [A-Z]{2})?$/, (x, a, b) => vp(a) + (b || '')) + ')'],
  ['section-nav', /^Section link "([\s\S]+)" does not reach its section properly$/, m => 'رابط القسم "' + m[1] + '" لا يصل إلى قسمه كما يجب'],
  ['section-nav', /^Section link "([\s\S]+)" can be clicked$/, m => 'رابط القسم "' + m[1] + '" لا يمكن النقر عليه'],
  ['tab-broken', /^Tab "([\s\S]+)" does not open its panel$/, m => 'التبويب "' + m[1] + '" لا يفتح لوحته'],
  ['accordion-broken', /^Expandable item "([\s\S]+)" does not open$/, m => 'العنصر القابل للتوسيع "' + m[1] + '" لا يُفتح'],
  ['form-no-validation', /^Form "([\s\S]+)" sends with empty required fields$/, m => 'النموذج "' + m[1] + '" يُرسَل وحقوله المطلوبة فارغة'],
  ['form-email-validation', /^Form "([\s\S]+)" accepts an invalid email address$/, m => 'النموذج "' + m[1] + '" يقبل بريداً إلكترونياً غير صالح'],
  ['search-broken', /^Search for "([\s\S]+)" shows no results$/, m => 'البحث عن "' + m[1] + '" لا يعرض نتائج'],
  ['search-broken', /^Search opens when its button is clicked$/, () => 'البحث لا يُفتح عند النقر على زره'],
  ['search-empty-state', /^Search for a word with no matches gives no "no results" message$/, () => 'البحث عن كلمة بلا نتائج لا يعرض رسالة "لا توجد نتائج"'],
  ['overlay-covers', /^(.+?) covers (\d+) items? when the page opens on (.+)$/, m => el(m[1]) + ' يغطي ' + N(m[2], ['عنصراً واحداً', 'عنصرين', '{n} عناصر', '{n} عنصراً']) + ' عند فتح الصفحة على ' + vp(m[3])],
  [['covered', 'covered-scroll'], /^(.+?) covers (?:(\d+) items? in the (.+?)|"([\s\S]*)")( while scrolling)?$/, m => el(m[1]) + ' يغطي ' + (m[2] ? N(m[2], ['عنصراً واحداً', 'عنصرين', '{n} عناصر', '{n} عنصراً']) + ' في ' + el(m[3]) : '"' + m[4] + '"') + scroll(m[5])],
  ['stacked-overlap', /^(.+?) overlaps the (.+?) by (\d+) px( while scrolling)?$/, m => el(m[1]) + ' يتداخل مع ' + el(m[2]) + ' بمقدار ' + m[3] + ' بكسل' + scroll(m[4])],
  ['bars-misaligned', /^(.+?) and (.+?) do not line up \((\d+) px apart\)( while scrolling)?$/, m => el(m[1]) + ' و' + el(m[2]) + ' غير متحاذيين (الفرق ' + m[3] + ' بكسل)' + scroll(m[4])],
  ['stray-line', /^A line runs (\d+) px past the (.+?) edges( while scrolling)?$/, m => 'خط يمتد ' + m[1] + ' بكسل خارج حواف ' + el(m[2]) + scroll(m[3])],
  ['items-cut-off', /^(\d+) items? cut off at the edge of the (.+?): "([\s\S]*)"$/, m => N(m[1], ['عنصر واحد مقطوع', 'عنصران مقطوعان', '{n} عناصر مقطوعة', '{n} عنصراً مقطوعاً']) + ' عند حافة ' + el(m[2]) + ': "' + m[3] + '"'],
  ['text-clipped', /^Text cut off in the (.+?): "([\s\S]*)"$/, m => 'نص مقطوع في ' + el(m[1]) + ': "' + m[2] + '"'],
  ['horizontal-scroll', /^Page is (\d+) px wider than the (.+?) screen(?:; widest element: (.+))?$/, m => 'الصفحة أعرض من شاشة ' + vp(m[2]) + ' بمقدار ' + m[1] + ' بكسل' + (m[3] ? '، وأعرض عنصر: ' + el(m[3]) : '')],
  ['server-unstable', /^(\d+) page address(?:es)? failed at first and opened on a second, slower try$/, m => 'عناوين صفحات فشلت أولاً ثم فُتحت في محاولة ثانية أبطأ: ' + m[1]],
  [['broken-link', 'broken-link-external'], /^Link did not respond within 30 s: "([\s\S]*)" → (.+)$/, m => 'الرابط لم يستجب خلال 30 ثانية: "' + m[1] + '" ← ' + m[2]],
  [['broken-link', 'broken-link-external'], /^Broken link \((.+?)\): "([\s\S]*)" → (.+)$/, m => 'رابط معطوب (' + m[1] + '): "' + m[2] + '" ← ' + m[3]],
  ['claim-conflict', /^The same statement gives different figures: "…([\s\S]*?)" ([\s\S]+)$/, m => 'العبارة نفسها تعطي أرقاماً مختلفة: "…' + m[1] + '" ' + quoteList(m[2])],
  ['journey-broken', /^Journey "([\s\S]+)" breaks at "([\s\S]+)"$/, m => 'الرحلة "' + m[1] + '" تنقطع عند "' + m[2] + '"'],
  ['screen-parity', /^At (\d+) px \((.+?)\) (\S+) does not show ([\s\S]+?)(?: and (\d+) more)?, shown at (\d+) px$/, m => 'عند ' + m[1] + ' بكسل (' + vp(m[2]) + ') لا تعرض ' + m[3] + ' ' + m[4].replace(/\bthe heading "/g, 'العنوان "').replace(/\bthe map or chart\b/g, 'الخريطة أو الرسم البياني').replace(/" and /g, '" و').replace(/ and the /g, ' و') + (m[5] ? ' و' + N(m[5], ['عنصراً آخر', 'عنصرين آخرين', '{n} عناصر أخرى', '{n} عنصراً آخر']) : '') + '، وهي تظهر عند ' + m[6] + ' بكسل'],
  ['name-inconsistent', /^Name spelled in (\d+) ways: ([\s\S]+)$/, m => 'الاسم مكتوب بـ ' + N(m[1], ['طريقة واحدة', 'طريقتين', '{n} طرق', '{n} طريقة']) + ': ' + m[2].replace(/\((\d+) pages?\)/g, (x, n) => '(' + PAGES_N(n) + ')').replace(/\) and "/g, ') و"')],
  ['description-duplicate', /^(\d+) pages share the same meta description$/, m => N(m[1], ['صفحة واحدة تشترك', 'صفحتان تشتركان', '{n} صفحات تشترك', '{n} صفحة تشترك']) + ' في الوصف التعريفي نفسه'],
  ['contact-invalid', /^Malformed contact details: ([\s\S]+)$/, m => 'بيانات اتصال بصيغة خاطئة: ' + listAnd(m[1])],
  ['social-generic', /^(\d+) social media links? open the network's home page instead of the organisation's profile$/, m => N(m[1], ['رابط تواصل اجتماعي واحد يفتح', 'رابطا تواصل اجتماعي يفتحان', '{n} روابط تواصل اجتماعي تفتح', '{n} رابط تواصل اجتماعي تفتح']) + ' الصفحة الرئيسية للشبكة بدل حساب الجهة'],
  ['lang-parity', /^(Arabic|English) version of (\S+) has fewer ([\s\S]+)$/, m => 'النسخة ' + lg(m[1]) + ' من ' + m[2] + ' فيها عدد أقل من ' + m[3].replace(/\bsections\b/g, 'الأقسام').replace(/\bheadings\b/g, 'العناوين').replace(/\bimages\b/g, 'الصور').replace(/\blinks\b/g, 'الروابط').replace(/\bforms\b/g, 'النماذج').replace(/ vs /g, ' مقابل ').replace(/\), /g, ')، ')],
  ['design-fonts', /^(\d+) different fonts in use: ([\s\S]+)$/, m => 'خطوط مختلفة مستخدمة (' + m[1] + '): ' + listAnd(m[2])],
  ['design-sizes', /^(\d+) different text sizes in use$/, m => 'أحجام نص مختلفة مستخدمة: ' + m[1]],
  ['design-buttons', /^(\d+) different button styles in use$/, m => 'أنماط أزرار مختلفة مستخدمة: ' + m[1]],
  ['title-duplicate', /^(\d+) pages share the title "([\s\S]*)"$/, m => N(m[1], ['صفحة واحدة تشترك', 'صفحتان تشتركان', '{n} صفحات تشترك', '{n} صفحة تشترك']) + ' في العنوان "' + m[2] + '"'],
  [['content-placeholder', 'punctuation-spacing', 'repeated-word'], /^(.+?): "([\s\S]*)"$/, m => HYGIENE[m[1]] ? HYGIENE[m[1]] + ': "' + m[2] + '"' : null],
  ['sec-headers', /^(\d+) security headers? missing: (.+)$/, m => N(m[1], ['رأس أمان واحد ناقص', 'رأسا أمان ناقصان', '{n} رؤوس أمان ناقصة', '{n} رأس أمان ناقص']) + ': ' + listAnd(m[2])],
  ['sec-csp-weak', /^The Content-Security-Policy allows unsafe scripts \((.+)\)$/, m => 'سياسة أمان المحتوى (Content-Security-Policy) تسمح بسكربتات غير آمنة (' + listAnd(m[1]) + ')'],
  ['sec-version-leak', /^The server tells everyone its software versions: (.+)$/, m => 'الخادم يكشف للجميع إصدارات برمجياته: ' + listAnd(m[1])],
  ['sec-cert', /^The security certificate is not valid \((.+)\)$/, m => 'شهادة الأمان غير صالحة (' + m[1] + ')'],
  ['sec-cert', /^The security certificate expires in (\d+) days?$/, m => 'شهادة الأمان تنتهي خلال ' + N(m[1], ['يوم واحد', 'يومين', '{n} أيام', '{n} يوماً'])],
  ['sec-tls-old', /^The server uses an outdated encryption protocol \((.+)\)$/, m => 'الخادم يستخدم بروتوكول تشفير قديماً (' + m[1] + ')'],
  ['sec-cookies', /^(\d+) cookies? without full protection: (.+)$/, m => N(m[1], ['ملف تعريف ارتباط واحد', 'ملفا تعريف ارتباط', '{n} ملفات تعريف ارتباط', '{n} ملف تعريف ارتباط']) + ' دون حماية كاملة: ' + listAnd(m[2])],
  ['sec-cors', /^Any website can read this site's answers with the visitor's login \(open cross-site access\)$/, () => 'أي موقع يستطيع قراءة ردود هذا الموقع بتسجيل دخول الزائر (وصول مفتوح من مواقع أخرى)'],
  ['sec-exposed-file', /^([\s\S]+)$/, m => EXPOSED[m[1]] || null],
  ['sec-listing', /^The folder (.+) lists all its files to anyone$/, m => 'المجلد ' + m[1] + ' يعرض كل ملفاته لأي شخص'],
  ['sec-security-txt', /^No security\.txt, so researchers do not know where to report a security problem$/, () => 'لا يوجد ملف security.txt، فلا يعرف الباحثون أين يبلّغون عن مشكلة أمنية'],
  ['sec-sri', /^(\d+) scripts? loaded from public CDNs without an integrity check$/, m => N(m[1], ['سكربت واحد محمّل', 'سكربتان محمّلان', '{n} سكربتات محمّلة', '{n} سكربتاً محمّلاً']) + ' من شبكات توزيع عامة دون فحص سلامة'],
  ['sec-form-http', /^(\d+) forms? send data over an insecure connection \(http:\/\/\)$/, m => N(m[1], ['نموذج واحد يرسل', 'نموذجان يرسلان', '{n} نماذج ترسل', '{n} نموذجاً ترسل']) + ' البيانات عبر اتصال غير آمن (http://)'],
  ['tech-slow-server', /^The server is slow to answer on (\d+) pages$/, m => 'الخادم بطيء الرد في ' + PAGES(m[1])],
  ['tech-slow-server', /^The server takes ([\d.]+) s to start answering$/, m => 'الخادم يستغرق ' + m[1] + ' ث ليبدأ الرد'],
  ['tech-heavy-page', /^(\d+) pages download more than 5 MB$/, m => N(m[1], ['صفحة واحدة تنزّل', 'صفحتان تنزّلان', '{n} صفحات تنزّل', '{n} صفحة تنزّل']) + ' أكثر من 5 ميغابايت'],
  ['tech-heavy-page', /^The page downloads ([\d.]+) MB$/, m => 'الصفحة تنزّل ' + m[1] + ' ميغابايت'],
  ['tech-many-requests', /^(\d+) pages make more than 150 requests$/, m => N(m[1], ['صفحة واحدة ترسل', 'صفحتان ترسلان', '{n} صفحات ترسل', '{n} صفحة ترسل']) + ' أكثر من 150 طلباً'],
  ['tech-many-requests', /^The page makes (\d+) network requests$/, m => 'الصفحة ترسل ' + N(m[1], ['طلب شبكة واحداً', 'طلبي شبكة', '{n} طلبات شبكة', '{n} طلب شبكة'])],
  ['tech-no-compression', /^Text files sent without compression on (\d+) pages$/, m => 'ملفات نصية تُرسل دون ضغط في ' + PAGES(m[1])],
  ['tech-no-compression', /^(\d+) text files? sent without compression$/, m => N(m[1], ['ملف نصي واحد يُرسل', 'ملفان نصيان يُرسلان', '{n} ملفات نصية تُرسل', '{n} ملفاً نصياً تُرسل']) + ' دون ضغط'],
  ['tech-no-cache', /^Static files are not cached on (\d+) pages$/, m => 'الملفات الثابتة لا تُحفظ في ' + PAGES(m[1])],
  ['tech-no-cache', /^(\d+) static files? \(scripts, styles, images\) are not cached by browsers$/, m => N(m[1], ['ملف ثابت واحد', 'ملفان ثابتان', '{n} ملفات ثابتة', '{n} ملفاً ثابتاً']) + ' (سكربتات وتنسيقات وصور) لا تحفظها المتصفحات'],
  ['consent-before-tracking', /^Analytics and advertising trackers load before the visitor agrees, and no consent banner is shown \((.+)\)$/, m => 'أدوات التتبع التحليلية والإعلانية تُحمَّل قبل موافقة الزائر، ولا يظهر شريط موافقة (' + listAnd(m[1]) + ')'],
  ['consent-before-tracking', /^Trackers load before the visitor answers the consent banner \((.+)\)$/, m => 'أدوات التتبع تُحمَّل قبل أن يجيب الزائر في شريط الموافقة (' + listAnd(m[1]) + ')'],
  ['privacy-notice-missing', /^No link to a privacy notice was found on the pages checked$/, () => 'لم يُعثر على رابط لإشعار الخصوصية في الصفحات التي فُحصت'],
  ['task-login', /^Super Bot could not sign in as (.+) in the test environment$/, m => 'لم يستطع سوبر بوت تسجيل الدخول بدور ' + persona(m[1]) + ' في بيئة الاختبار'],
  ['task-blocked', /^(.+?) could not complete: ([\s\S]+)$/, m => persona(m[1]) + ' لم يستطع إكمال: ' + task(m[2])],
  [['acct-wrong', 'acct-control', 'acct-zatca'], /^(.+?): (.+?) failed\. ([\s\S]*)$/, m => persona(m[1]) + ': فشلت مهمة ' + task(m[2]) + '. ' + checks(m[3])],
  ['acct-zatca', /^(.+?): document numbering is not unique and sequential\. ([\s\S]*)$/, m => persona(m[1]) + ': ترقيم المستندات ليس فريداً ومتسلسلاً. ' + m[2]],
  ['biz-risk', /^(.+?) business risk: (.+) is (.+) \((.+)\)$/, m => METRIC[m[2]] ? 'خطر عمل لدى ' + persona(m[1]) + ': ' + METRIC[m[2]] + ' = ' + units(m[3]) + ' (' + ruleText(m[4]) + ')' : null],
  ['ai-image-relevance', /^Picture does not fit its content: ([\s\S]+)$/, m => 'الصورة لا تناسب محتواها: ' + m[1]],
  ['ai-link-label', /^Link "([\s\S]+)" opens a different page than its label says$/, m => 'الرابط "' + m[1] + '" يفتح صفحة غير التي تقولها تسميته'],
  ['ai-page-incomplete', /^Page is missing (\d+) of (\d+) parts of the content framework$/, m => 'أجزاء إطار المحتوى الناقصة في الصفحة: ' + m[1] + ' من ' + m[2]],
  ['claim-unverified', /^(\d+) figures? could not be confirmed by an official source \(needs a business owner to verify\)$/, m => 'أرقام لم يؤكدها مصدر رسمي (تحتاج تحقق مالك المحتوى): ' + m[1]],
  [['claim-wrong', 'claim-outdated'], /^(Figure differs from the official source|Figure is out of date): "([\s\S]*)"$/, m => (/differs/.test(m[1]) ? 'الرقم يختلف عن المصدر الرسمي' : 'الرقم قديم') + ': "' + m[2] + '"'],
];
const BY_RULE = new Map();
for (const t of TITLE) for (const r of [].concat(t[0])) { if (!BY_RULE.has(r)) BY_RULE.set(r, []); BY_RULE.get(r).push(t); }
// The Arabic title of a finding, or null when its wording is not known (it then stays in English).
function title(f) {
  const s = String((f && f.title) || '').trim(); if (!s) return null;
  if (/^axe-/.test(f.rule || '')) {
    // axe titles are the axe rule's own help line, plus " (N pages)" when it repeats.
    const id = f.rule.slice(4), head = (AXE[id] && AXE[id][0]) || AXE_HEAD[id]; if (!head) return null;
    const m = / \((\d+) pages\)$/.exec(s);
    return head + (m ? ' (' + PAGES_N(+m[1]) + ')' : '');
  }
  if (f.rule === 'persona-review') {
    // "CFO, CEO: <remark>": the roles are Spotfix's names, the remark is the AI reviewer's own words and stays as written.
    const remark = String((f.evidence && f.evidence.remark) || '');
    if (!remark || !s.endsWith(': ' + remark)) return null;
    return s.slice(0, s.length - remark.length - 2).split(', ').map(persona).join('، ') + ': ' + remark;
  }
  for (const [, re, fn] of BY_RULE.get(f.rule) || []) { const m = re.exec(s); if (m) { const out = fn(m); if (out) return out; } }
  return null;
}

// ---------------------------------------------------------------- details and custom fixes
const DETAIL = [
  [/^This looks like a development address, where blocking is normal\. Make sure the live site does not copy this robots\.txt\.$/, () => 'يبدو هذا عنوان تطوير، والحجب فيه طبيعي. تأكد ألا ينسخ الموقع الحي ملف robots.txt هذا.'],
  [/^Search engines and AI crawlers are told to stay away from every page\.$/, () => 'محركات البحث وزواحف الذكاء الاصطناعي مطلوب منها الابتعاد عن كل الصفحات.'],
  [/^No answer within 45 seconds, also on a second, slower try\.$/, () => 'لا استجابة خلال 45 ثانية، حتى في محاولة ثانية أبطأ.'],
  [/^The server answered with an error, also on a second, slower try\.$/, () => 'ردّ الخادم بخطأ، حتى في محاولة ثانية أبطأ.'],
  [/^Measured from Spotfix's server, without network throttling; real visitors on mobile networks will usually wait longer\.$/, () => 'قيس من خادم Spotfix دون إبطاء للشبكة، والزوار الحقيقيون على شبكات الهاتف ينتظرون عادة أطول.'],
  [/^Checked for Google Analytics, Tag Manager, Microsoft Clarity, Adobe, Meta, LinkedIn and others, after declining non-essential cookies\. Analytics that waits for cookie consent would not load in this test\.$/, () => 'فُحص وجود Google Analytics وTag Manager وMicrosoft Clarity وAdobe وMeta وLinkedIn وغيرها بعد رفض ملفات تعريف الارتباط غير الضرورية، والتحليلات التي تنتظر الموافقة على ملفات تعريف الارتباط لن تُحمَّل في هذا الاختبار.'],
  [/^The agents use at most three browsers at a time\. A server that fails under that light load is likely to fail when real visitors arrive together\.$/, () => 'يستخدم الوكلاء ثلاثة متصفحات على الأكثر في الوقت نفسه، والخادم الذي يفشل تحت هذا الضغط الخفيف سيفشل على الأرجح حين يصل الزوار الحقيقيون معاً.'],
  [/^The link "([\s\S]+)" opens (.+), which answers (.+)\.$/, m => 'الرابط "' + m[1] + '" يفتح ' + m[2] + '، الذي يرد بـ ' + m[3] + '.'],
  [/^(.+?) starts (\d+) px under the (.+?)\. Upper: ([\s\S]+) \(z-index (.+?)\)\. Lower: ([\s\S]+) \(z-index (.+?)\)\.$/, m => el(m[1]) + ' يبدأ على بعد ' + m[2] + ' بكسل تحت ' + el(m[3]) + '. العلوي: ' + m[4] + ' (z-index ' + m[5] + '). السفلي: ' + m[6] + ' (z-index ' + m[7] + ').'],
  [/^The (line element|(\w+) border) of ([\s\S]+) extends beyond the floating (.+?) \((\d+) px on the left, (\d+) px on the right\)\.$/, m => (m[2] ? 'الحد ' + ({ top: 'العلوي', bottom: 'السفلي', left: 'الأيسر', right: 'الأيمن' }[m[2]] || m[2]) : 'عنصر الخط') + ' في ' + m[3] + ' يمتد خارج ' + el(m[4]) + ' العائم (' + m[5] + ' بكسل يساراً، و' + m[6] + ' بكسل يميناً).'],
  [/^The link could not be clicked \(hidden or covered\)\.$/, () => 'تعذّر النقر على الرابط (مخفي أو مغطّى).'],
  [/^The section did not come into view \(it stayed (-?\d+) px from the top of a (\d+) px screen\)\.$/, m => 'لم يظهر القسم في الشاشة (بقي على بعد ' + m[1] + ' بكسل من أعلى شاشة ارتفاعها ' + m[2] + ' بكسل).'],
  [/^The section heading ends up (-?\d+) px behind the sticky bar\.$/, m => 'ينتهي عنوان القسم مختفياً ' + m[1] + ' بكسل خلف الشريط الثابت.'],
  [/^The tab could not be clicked\.$/, () => 'تعذّر النقر على التبويب.'],
  [/^Clicking it changed nothing: it was not marked selected and no panel changed\.$/, () => 'لم يغيّر النقر عليه شيئاً: لم يُحدَّد ولم تتغير أي لوحة.'],
  [/^It could not be clicked\.$/, () => 'تعذّر النقر عليه.'],
  [/^Clicking it changed nothing: its expanded state and the page height stayed the same\.$/, () => 'لم يغيّر النقر عليه شيئاً: بقيت حالة التوسيع وارتفاع الصفحة كما هما.'],
  [/^With every field empty, the form tried to send \((\d+) requests?, blocked by Spotfix so nothing was sent\) and showed no error message\.$/, m => 'والحقول كلها فارغة، حاول النموذج الإرسال (' + N(m[1], ['طلب واحد', 'طلبان', '{n} طلبات', '{n} طلباً']) + '، حجبها Spotfix فلم يُرسل شيء) ولم يعرض أي رسالة خطأ.'],
  [/^With the email "not-an-email", the form tried to send \(blocked by Spotfix, nothing was sent\) and showed no error\.$/, () => 'مع البريد "not-an-email" حاول النموذج الإرسال (حجبه Spotfix فلم يُرسل شيء) ولم يعرض أي خطأ.'],
  [/^The search button was found but no search box appeared after clicking it\.$/, () => 'وُجد زر البحث، لكن لم يظهر مربع بحث بعد النقر عليه.'],
  [/^The search said there were no results for a common word\.$/, () => 'قال البحث إنه لا توجد نتائج لكلمة شائعة.'],
  [/^No result links appeared after searching\.$/, () => 'لم تظهر روابط نتائج بعد البحث.'],
  [/^Searching for a nonsense word gave no "no results" message, so visitors cannot tell whether search worked\.$/, () => 'البحث عن كلمة لا معنى لها لم يعرض رسالة "لا توجد نتائج"، فلا يعرف الزوار إن كان البحث قد عمل.'],
  [/^([\s\S]+?) This is a business risk for management to discuss, not a defect in the system\.$/, m => RISK[m[1]] ? RISK[m[1]] + ' هذا خطر عمل تناقشه الإدارة، وليس عيباً في النظام.' : null],
  [/^Missing: ([\s\S]+)\.$/, m => 'الناقص: ' + m[1].replace(/; /g, '؛ ') + '.'],
  [/^Covered: ([\s\S]+?)\. Covering element: ([\s\S]+?)(?: \(z-index (.+?)\))?\.$/, m => 'العناصر المغطّاة: ' + m[1].replace(/", "/g, '"، "') + '. العنصر الذي يغطيها: ' + m[2] + (m[3] ? ' (z-index ' + m[3] + ')' : '') + '.'],
  [/^Visible text with normal motion: (\d+) characters; with reduce motion: (\d+)\. Content that only appears through an animation stays hidden for these visitors\.$/, m => 'النص الظاهر مع الحركة العادية: ' + m[1] + ' حرف، ومع تقليل الحركة: ' + m[2] + ' حرف. المحتوى الذي لا يظهر إلا بحركة يبقى مخفياً عن هؤلاء الزوار.'],
];
// Rule-specific details that are lists built from the page.
function detail(f) {
  const s = String((f && f.detail) || '').trim(); if (!s) return null;
  if (f.rule === 'sec-headers') { let t = s; for (const [en, ar] of Object.entries(HEADER_WHY)) t = t.split(': ' + en + '.').join(': ' + ar + '.'); t = t.replace(' (or CSP frame-ancestors)', ' (أو frame-ancestors في CSP)'); return Object.keys(HEADER_WHY).some(en => t.includes(en)) ? null : t; }
  if (/^acct-/.test(f.rule) && /: expected [\s\S]*?, the system shows /.test(s)) return checks(s);
  if (/^claim-(wrong|outdated)$/.test(f.rule)) { const m = /^On the site: "([\s\S]*)"\. Official: ([\s\S]*?)\. ([\s\S]*)$/.exec(s); if (m) return 'في الموقع: "' + m[1] + '". الرسمي: ' + (m[2] === 'see source' ? 'راجع المصدر' : m[2]) + '. ' + m[3]; }
  if (f.rule === 'claim-unverified') return s;
  if (f.rule === 'sec-cookies') return s.replace(/readable by scripts \(no HttpOnly\)/g, 'تقرؤه السكربتات (بلا HttpOnly)').replace(/not Secure/g, 'ليس Secure').replace(/no SameSite protection/g, 'بلا حماية SameSite').replace(/; /g, '؛ ').replace(/, /g, '، ');
  if (f.rule === 'reduced-motion') { const out = s.split(/(?<=\.)\s+(?=[A-Z])/).map(x => { let m;
      if ((m = /^Visible text with normal motion: (\d+) characters; with reduce motion: (\d+) characters, so content that only appears through an animation stays hidden\.$/.exec(x))) return 'النص الظاهر مع الحركة العادية: ' + m[1] + ' حرف، ومع تقليل الحركة: ' + m[2] + ' حرف، فالمحتوى الذي لا يظهر إلا بحركة يبقى مخفياً.';
      if ((m = /^The phone menu button opens (\d+) links normally, but almost none with reduce motion on\.$/.exec(x))) return 'زر قائمة الهاتف يفتح ' + N(m[1], ['رابطاً واحداً', 'رابطين', '{n} روابط', '{n} رابطاً']) + ' عادةً، لكنه لا يفتح شيئاً تقريباً مع تقليل الحركة.';
      if ((m = /^With reduce motion on, the page is (\d+) px wider than the screen\.$/.exec(x))) return 'مع تقليل الحركة تصبح الصفحة أعرض من الشاشة بمقدار ' + m[1] + ' بكسل.';
      return null; }); if (out.every(Boolean)) return out.join(' '); }
  for (const [re, fn] of DETAIL) { const m = re.exec(s); if (m) { const out = fn(m); if (out) return out; } }
  return null;
}
// A fix written for this one finding (spelling, region name, AI suggestion), or the rule's own fix.
function fix(f) {
  const s = String((f && f.fix) || '').trim(); let m;
  if ((m = /^Change "([\s\S]+)" to "([\s\S]+)" \((.+) \/ (.+)\)\.$/.exec(s))) return 'غيّر "' + m[1] + '" إلى "' + m[2] + '" (' + m[3] + ' / ' + m[4] + ').';
  if ((m = /^Change "([\s\S]+)" to "([\s\S]+)"\.$/.exec(s))) return 'غيّر "' + m[1] + '" إلى "' + m[2] + '".';
  if ((m = /^Change to: "([\s\S]*)"$/.exec(s))) return 'غيّره إلى: "' + m[1] + '"';
  const r = ruleAr(f.rule); return r ? r[1] : null;
}
function why(f) { const r = ruleAr(f.rule); return r ? r[0] : null; }
const PERSONA_RULE = ['أثارتها مراجعة الأدوار: شخص في هذا الدور سيطلب إصلاحها قبل الإطلاق.', 'راجع التفاصيل، فالدور يذكر المكان بدقة والسؤال.'];
function ruleAr(id) { id = String(id || ''); return RULE[id] || (id.startsWith('axe-') ? RULE.axe : id.startsWith('persona-') && id !== 'persona-review' ? PERSONA_RULE : null); }

// ---------------------------------------------------------------- the explanation layer (explain.js reads these when ctx.ar)
const AREA = { nav: 'القوائم والتنقل', visual: 'المظهر والتجاوب', content: 'العربية واتجاه الكتابة والمحتوى', links: 'الروابط والأخطاء', seo: 'البحث وظهور الموقع للذكاء الاصطناعي', a11y: 'إمكانية الوصول', perf: 'السرعة', security: 'الأمان والخصوصية', business: 'سير العمل', accuracy: 'دقة المحتوى' };
const OWNER = { mgmt: 'الرئيس التنفيذي والقيادة المالية', server: 'فريق الخوادم والاستضافة', dev: 'مطور الموقع', content: 'فريق المحتوى', seo: 'فريق تحسين محركات البحث والتسويق', design: 'فريق التصميم', security: 'فريق الأمن', finance: 'مطور النظام المالي والفريق المالي', data: 'مالك البيانات وفريق المحتوى', privacy: 'مسؤول حماية البيانات ومطور الموقع' };

// What a check means, in words anyone can follow. Keyed like MEANING in explain.js.
const MEANING = {
  'sec-headers': 'رؤوس الأمان تعليمات قصيرة يرسلها الخادم مع كل صفحة، تخبر المتصفح كيف يحمي الزائر: استخدام الاتصال المشفر دائماً، ورفض السكربتات من أماكن مجهولة، ومنع المواقع الأخرى من عرض هذا الموقع داخل إطار.',
  'sec-exposed-file': 'بعض الملفات على خادم الويب للخادم وحده: الإعدادات وكلمات المرور وسجل الشيفرة المصدرية، ويجب ألا تكون قابلة للتنزيل أبداً. وهنا يجيب أحدها لأي شخص يطلب عنوانه.',
  'sec-cookies': 'ملفات تعريف الارتباط ملاحظات صغيرة يحفظها الموقع في متصفح الزائر، مثل جلسة تسجيل الدخول. وتحميها ثلاثة إعدادات: Secure (لا تُرسل إلا عبر التشفير)، وHttpOnly (لا تقرؤها السكربتات)، وSameSite (لا تستخدمها المواقع الأخرى).',
  'sec-cert': 'شهادة الأمان تثبت أن الموقع هو من يقول إنه هو، وتجعل الاتصال مشفراً. والمتصفحات تحجب المواقع التي شهاداتها غير صالحة أو منتهية.',
  'consent-before-tracking': 'أدوات التحليلات والإعلانات تسجل ما يفعله الزوار. ونظام حماية البيانات الشخصية في المملكة (PDPL) يتوقع موافقة الزوار قبل بدء أي تتبع غير ضروري.',
  'privacy-notice-missing': 'إشعار الخصوصية يخبر الزوار بالبيانات الشخصية التي يجمعها الموقع، وسبب جمعها، وكيف يتواصلون مع الجهة بشأنها. ونظام حماية البيانات الشخصية يشترطه.',
  'claim-wrong': 'بحث سوبر بوت عن هذا الرقم على الإنترنت، بدءاً بالمصادر الرسمية (المواقع الحكومية السعودية، والهيئة العامة للإحصاء، والبنك المركزي السعودي، وصندوق النقد الدولي، والبنك الدولي). والمصدر الرسمي يعطي قيمة مختلفة للشيء نفسه.',
  'claim-outdated': 'وجد سوبر بوت مصدراً رسمياً لهذا الرقم، لكن قيمة رسمية أحدث نُشرت بعده.',
  'claim-unverified': 'بحث سوبر بوت عن مصدر رسمي لكل رقم من هذه الأرقام ولم يجد. وهذا لا يعني أنها خاطئة، بل يعني أن شخصاً يجب أن يؤكدها.',
  'acct-wrong': 'نفّذ سوبر بوت هذه المهمة كما يفعل صاحب الدور في بيئة الاختبار، ثم قارن ما أظهره النظام بالإجابة الصحيحة المحسوبة بقواعد محاسبية ثابتة (لا بالذكاء الاصطناعي).',
  'biz-risk': 'قرأ دور الرئيس التنفيذي الأرقام الرئيسية من النظام المحاسبي (الإيرادات والتكاليف والنقد والذمم المدينة والأصول والخصوم المتداولة وأكبر عميل)، وحسبت الشيفرة نسب الأعمال. والنسبة الخارجة عن النطاق الإداري المعتاد تُذكر هنا خطراً على الأعمال، منفصلة عن مشكلات النظام.',
  'acct-zatca': 'فحص سوبر بوت الفاتورة وفق قواعد الفوترة الإلكترونية السعودية (هيئة الزكاة والضريبة والجمارك). قُرئ رمز QR بالشيفرة لا بالذكاء الاصطناعي، وقورن كل حقل فيه بالفاتورة: اسم البائع، ورقمه الضريبي، والتاريخ والوقت، والإجمالي شامل الضريبة، وإجمالي الضريبة. والأرقام الضريبية يجب أن تكون 15 رقماً تبدأ وتنتهي بالرقم 3، والإشعارات الدائنة يجب أن تشير إلى الفاتورة الأصلية.',
  'acct-control': 'النظام المحاسبي يجب أن يرفض بعض الإجراءات: القيود التي يختلف مدينها عن دائنها، واعتماد المرء قيده بنفسه، والترحيل إلى فترة مقفلة. وقد جرّب سوبر بوت أحدها فسمح به النظام.',
  'task-blocked': 'حاول سوبر بوت تنفيذ مهمة عادية لهذا الدور خطوة بخطوة كما يفعل الشخص، ولم يستطع إنهاءها.',
  'ai-link-label': 'تسمية الرابط وعد بوجهته. وقد فتح سوبر بوت الرابط وقارن تسميته بعنوان الصفحة التي يفتحها فعلاً وعنوانها الرئيسي.',
  'ai-image-relevance': 'نظر سوبر بوت إلى الصورة وإلى العنوان أو النص المجاور لها، والصورة لا تُظهر موضوع القسم.',
  'ai-page-incomplete': 'الصفحات من هذا النوع يجب أن تغطي مجموعة أجزاء معتادة (نظرة عامة، وأرقام رئيسية، وفرص، وحوافز، وخطوة تالية، وغيرها). وقد فحص سوبر بوت الصفحة مقابل هذه القائمة.',
  'page-error': 'حين يفتح شخص عنوان ويب، يجب أن يعيد خادم الموقع الصفحة. وهنا أرسل الخادم خطأً (أو لم يرسل شيئاً) بدل الصفحة.',
  'missing-translation': 'لكل صفحة إنجليزية نظيرة عربية في العنوان نفسه مع ‎/ar بدل ‎/en. وهنا ترسل النظيرة العربية خطأً بدل الصفحة.',
  'failed-request': 'صفحة الويب تُبنى من ملفات منفصلة كثيرة: صور وملفات برامج وتنسيقات وبيانات، وتطلب الصفحة كل ملف من الخادم. وهنا عاد أحد هذه الملفات بخطأ.',
  'broken-image': 'الصورة في الصفحة تشير إلى ملف صورة، وهنا تعذّر تحميل ذلك الملف فغابت الصورة.',
  'broken-link': 'الرابط ينقل الزائر إلى عنوان آخر عند النقر عليه، وهنا العنوان الذي يشير إليه لا يعمل.',
  'broken-link-external': 'الرابط ينقل الزائر إلى صفحة في موقع آخر، وهنا تلك الصفحة لم تعد تعمل.',
  'menu-link-broken': 'كل عنصر في القائمة يفتح صفحة، وهنا الصفحة التي يفتحها لا تعمل.',
  'menu-dead-child': 'رابط القائمة العادي خلفه عنوان ويب حقيقي (مثل https://site/en/economy). وهذه العناصر ليس لها عنوان: تستجيب للنقر فقط عبر شيفرة برمجية. ما زالت تبدو روابط، لكن لا يستطيع الناس فتحها في تبويب جديد أو نسخها أو مشاركتها، ولا تستطيع Google تتبعها.',
  'menu-dead-item': 'عنصر القائمة يجب أن يفتح صفحة أو قائمة منسدلة، وهذا العنصر لا يفعل شيئاً عند الإشارة إليه أو النقر عليه.',
  'menu-dropdown-broken': 'عنصر القائمة الذي له قائمة منسدلة يجب أن يُظهر روابطها عند الإشارة إليه أو النقر عليه، وهذه القائمة المنسدلة لا تُفتح.',
  'menu-untranslated': 'في الموقع العربي يجب أن يكون كل عنصر في القائمة بالعربية، وبعض العناصر ما زالت تعرض النص الإنجليزي.',
  'menu-parity': 'القائمتان الإنجليزية والعربية يجب أن تقدما العناصر نفسها، وهما مختلفتان.',
  'menu-inconsistent': 'القائمة الرئيسية يجب أن تكون واحدة في كل الصفحات، وهي مختلفة في بعضها.',
  untranslated: 'في النسخة العربية من الصفحة يجب أن يكون كل نص ظاهر بالعربية، وبقي بعض النص بالإنجليزية.',
  'wrong-script': 'في النسخة الإنجليزية من الصفحة يجب أن يكون كل نص ظاهر بالإنجليزية، ويظهر فيها نص عربي.',
  'reduced-motion': '"تقليل الحركة" إعداد في الهواتف والحواسيب لمن يشعرون بالدوار من الحركة. وحين يكون مفعّلاً يجب أن يعرض الموقع كل شيء، فقط بلا حركة.',
  covered: 'عنصر يجب أن يكون ظاهراً وقابلاً للنقر رُسم فوقه عنصر آخر (شريط ثابت أو زر أو لافتة).',
  'covered-scroll': 'أثناء تمرير الزائر للصفحة، ينزلق شريط أو زر ثابت على الشاشة فوق محتوى آخر ويخفيه.',
  'stray-line': 'حد أو خط فاصل يبرز خارج حافة الشريط الذي ينتمي إليه، ويبدو خطأً في الرسم.',
  'bars-misaligned': 'شريطان أحدهما فوق الآخر (مثل رأس الصفحة وشريط القائمة) يجب أن تتطابق حوافهما، وهما منزاحان.',
  'horizontal-scroll': 'الصفحة يجب أن تتسع في عرض الشاشة، وهذه أعرض منها، فيضطر الزوار إلى التمرير جانبياً.',
  'screen-parity': 'الصفحة نفسها يجب أن تعرض المحتوى نفسه على كل أحجام الشاشات، وبعض المحتوى غائب في أحد الأحجام.',
  'image-blurry': 'ملف الصورة أصغر من المساحة التي يُعرض فيها، فيمطّه المتصفح فيبدو ناعماً أو مبكسلاً.',
  'image-stretched': 'الصورة معروضة بشكل يختلف عن شكل ملفها، فتبدو مضغوطة أو ممطوطة.',
  'overlay-large': 'في الزيارة الأولى يظهر شريط ملفات تعريف الارتباط أو إشعار، وهذا الشريط يغطي جزءاً كبيراً من الشاشة.',
  'video-broken': 'في الصفحة مشغّل فيديو، لكن ملف الفيديو خلفه لا يمكن تحميله.',
  'console-error': 'المواقع تشغّل شيفرة برمجية (JavaScript) في المتصفح، وهذه الشيفرة توقفت بخطأ في الصفحة.',
  'image-placeholder': 'كل مكان صورة يجب أن يعرض صورة حقيقية مرفوعة. وهنا يعرض المكان صورة بديلة مؤقتة (مثل "لا توجد صورة") أو لا شيء، وهذا يعني عادة أن الصورة لم تُرفع أصلاً.',
  'image-duplicate': 'لكل عنصر في الصفحة (شخص أو مشروع أو خبر) صورته الخاصة عادة. وهنا يتكرر ملف صورة واحد عدة مرات في الصفحة نفسها.',
  'offensive-word': 'الكلمة المسيئة شتيمة أو إهانة أو لغة بذيئة، بالإنجليزية أو العربية.',
  'name-inconsistent': 'اسم المكان أو الشخص أو الجهة يجب أن يُكتب بالطريقة نفسها في كل الموقع، وهنا يُكتب الاسم الواحد بطرق مختلفة في صفحات مختلفة.',
  'content-placeholder': 'النص المؤقت نص يتركه المصممون أو المطورون مؤقتاً (مثل "lorem ipsum" أو "TODO" أو "{{name}}" أو "undefined") ويجب ألا يصل إلى الزوار أبداً.',
  'server-unstable': 'الموقع الموثوق يفتح كل صفحة من المحاولة الأولى. وهنا أعادت بعض الصفحات خطأً أو لم تجب أولاً، ثم فُتحت حين أعاد الوكلاء المحاولة بعد قليل.',
  'heading-hierarchy': 'للعناوين مستويات: H1 عنوان الصفحة، وH2 قسم رئيسي، وH3 قسم فرعي. ويجب أن يبدو كل مستوى أصغر من الذي فوقه، ليرى القراء الأهم أولاً.',
  'line-length': 'طول السطر هو عدد الأحرف في سطر واحد من الفقرة. ومن 60 إلى 90 حرفاً تقريباً مريح، والأسطر الأطول بكثير يصعب تتبعها.',
  'line-height': 'ارتفاع السطر هو المسافة بين أسطر الفقرة، ونحو مرة ونصف من حجم النص مريح للقراءة.',
  'sticky-tall': 'بعض الأشرطة (رأس الصفحة والقائمة والإشعارات) تبقى ثابتة على الشاشة أثناء التمرير، وعلى الهاتف يجب ألا تأخذ إلا جزءاً صغيراً من الشاشة.',
  'rtl-align': 'العربية تُكتب وتُقرأ من اليمين إلى اليسار، فيجب أن تبدأ الفقرات العربية من الحافة اليمنى.',
  'ar-punctuation': 'للعربية علامات ترقيم خاصة: ؟ للاستفهام، و، للفاصلة.',
  'ar-broken': 'الحروف العربية تتصل ببعضها داخل الكلمة. وحين تظهر منفصلة أو بينها مسافات لا يمكن قراءة الكلمة كما يجب.',
  'ar-mixed': 'الكلمة العربية يجب أن تحوي حروفاً عربية فقط، وهنا حروف إنجليزية مختلطة بكلمات عربية.',
  'ai-translation': 'الصفحة العربية يجب أن تقول ما تقوله الصفحة الإنجليزية. وقد قارن المترجم الآلي بينهما ووجد مقطعاً عربيته خاطئة أو ناقصة أو تبدو ترجمة آلية ضعيفة.',
  'anchor-missing': 'بعض الروابط تقفز إلى قسم أسفل الصفحة نفسها (ينتهي عنوانها بـ ‎#name)، ويجب أن يكون القسم الذي تشير إليه موجوداً.',
  'mixed-content': 'الصفحة الآمنة (https) يجب أن تحمّل كل ملفاتها بأمان أيضاً، والملفات المحمّلة عبر http العادي تكسر أمان الصفحة.',
  'https-redirect': 'لكل موقع عنوان غير آمن (http://) وعنوان آمن (https://)، والزوار الذين يستخدمون غير الآمن يجب نقلهم إلى الآمن تلقائياً.',
  'soft-404': 'حين يفتح شخص عنواناً غير موجود، يجب أن يجيب الموقع بـ"الصفحة غير موجودة" (خطأ 404). وهنا يعرض صفحة عادية بدلاً منها.',
  'favicon-missing': 'أيقونة الموقع (favicon) هي الشعار الصغير الظاهر في تبويب المتصفح والمفضلة والسجل.',
  spelling: 'كلمة في الصفحة ليست في القاموس، وقد تكون خطأ كتابة، أو اسماً صحيحاً لا يعرفه القاموس.',
  'repeated-word': 'الكلمة نفسها تظهر مرتين متتاليتين، مثل "the the".',
  'punctuation-spacing': 'في الإنجليزية لا توجد مسافة قبل علامة الاستفهام أو الفاصلة أو النقطة.',
  'reference-missing': 'قائمة يجب أن تعرض مناطق المملكة العربية السعودية الثلاث عشرة كلها تعرض بعضها فقط.',
  'reference-wrong': 'اسم منطقة في الصفحة ليس من المناطق الرسمية الثلاث عشرة.',
  lcp: 'هذا يقيس الوقت الذي تستغرقه أكبر صورة أو عنوان حتى يظهر، وأقل من 2.5 ثانية جيد.',
  cls: 'هذا يقيس مقدار قفز الصفحة أثناء تحميلها، والعناصر يجب أن تبقى حيث ظهرت أولاً.',
  'html-size': 'قبل أن يعرض المتصفح الصفحة، ينزّل شيفرتها، وهذه الشيفرة كبيرة جداً.',
  'page-weight': 'هذا إجمالي البيانات التي ينزّلها الزائر ليرى الصفحة.',
  'big-image': 'ملفات الصور يجب أن تُضغط للويب، وهذه ملفات كبيرة جداً.',
  'image-format': 'صيغ الصور الحديثة (WebP وAVIF) أصغر بكثير من JPEG أو PNG بالجودة نفسها.',
  'slow-response': 'هذا هو الوقت الذي يستغرقه الخادم قبل أن يبدأ إرسال الصفحة.',
  'title-missing': 'لكل صفحة عنوان: الاسم الظاهر في تبويب المتصفح وعنواناً أزرق في نتائج Google، وهذه الصفحات بلا عنوان.',
  'title-length': 'عنوان الصفحة يظهر في نتائج Google، ونحو 50 إلى 60 حرفاً يتسع دون أن يُقطع.',
  'description-missing': 'الوصف التعريفي هو الملخص القصير الذي تعرضه Google تحت عنوان الصفحة في نتائج البحث.',
  'description-length': 'الوصف التعريفي هو الملخص القصير تحت العنوان في نتائج Google، ونحو 120 إلى 155 حرفاً يتسع.',
  'description-duplicate': 'كل صفحة يجب أن يكون لها ملخصها الخاص في Google، وهذه الصفحات تشترك في الملخص نفسه.',
  'title-duplicate': 'كل صفحة يجب أن يكون لها عنوانها الخاص، وهذه الصفحات تشترك في العنوان نفسه.',
  'h1-missing': 'كل صفحة يجب أن يكون لها عنوان رئيسي واحد (H1) يقول ما موضوعها، وتعتمد عليه Google وقارئات الشاشة.',
  'h1-multiple': 'الصفحة يجب أن يكون لها عنوان رئيسي واحد (H1)، وفي هذه الصفحة عدة عناوين.',
  'canonical-missing': 'وسم العنوان المعتمد (canonical) يخبر Google أي عنوان هو الرئيسي للصفحة، حتى لا تُحسب النسخ منفصلة.',
  noindex: 'وسم "noindex" يطلب من Google ألا تُدرج الصفحة في نتائج البحث.',
  'robots-blocks-all': 'ملف robots.txt يخبر محركات البحث بالصفحات المسموح لها بزيارتها، وهذا الملف يحجب الموقع كله.',
  'social-tags-missing': 'هذه الوسوم تحدد الصورة والنص الظاهرين حين تُشارك الصفحة على LinkedIn أو WhatsApp أو X.',
  'redirect-temporary': 'حين ينتقل عنوان، يجب أن يحوّل العنوان القديم تحويلاً دائماً (الرمز 301). وهذه تحوّل "مؤقتاً" (302)، فتعاملها Google كأنها لم تنتقل.',
  'legal-missing': 'المواقع الرسمية يجب أن تربط سياسة الخصوصية والشروط وإشعار ملفات تعريف الارتباط، عادة في التذييل.',
  'contact-invalid': 'أرقام الهواتف وعناوين البريد في الصفحة يجب أن تُكتب بصيغة تستطيع الهواتف وتطبيقات البريد استخدامها.',
  'social-generic': 'أيقونات وسائل التواصل يجب أن تفتح حساب الجهة نفسها، لا الصفحة الرئيسية للشبكة.',
  'lang-parity': 'النسختان الإنجليزية والعربية من الصفحة يجب أن تحملا المحتوى نفسه، وإحداهما فيها محتوى أقل بوضوح.',
  'analytics-missing': 'وسوم التحليلات (مثل Google Analytics) تحصي الزوار ليرى الفريق كيف يُستخدم الموقع.',
  'small-text': 'النص على الهواتف يجب ألا يقل عن 12 بكسل ليُقرأ دون تكبير.',
  'tap-target': 'على الهواتف، الأزرار والروابط يجب أن تكون كبيرة بما يكفي لإصبع.',
};
const AXE_MEANING = {
  'color-contrast': 'التباين هو مدى بروز النص عن خلفيته، فالنص الرمادي الفاتح على الأبيض مثلاً تباينه منخفض.',
  'label-content-name-mismatch': 'قارئات الشاشة (برامج تقرأ الصفحة بصوت عالٍ للمكفوفين) تستخدم اسماً مخفياً لكل زر، ويجب أن يطابق هذا الاسم الكلمات المكتوبة على الزر.',
  'role-img-alt': 'المكفوفون يستخدمون قارئات شاشة تقرأ الصفحة بصوت عالٍ، والرسوم البيانية والصور تحتاج وصفاً نصياً قصيراً يقرؤه القارئ.',
  'image-alt': 'النص البديل وصف قصير للصورة، يُقرأ بصوت عالٍ للمكفوفين وتستخدمه Google.',
  'target-size': 'الأزرار والروابط يجب أن تكون كبيرة بما يكفي للمسها بالإصبع: 24 في 24 بكسل على الأقل.',
  listitem: 'للقوائم في شيفرة الصفحة بنية ثابتة، وهنا عناصر قائمة خارج قائمة، ولا يلاحظ ذلك إلا قارئات الشاشة.',
  'document-title': 'لكل صفحة عنوان يظهر في تبويب المتصفح وتقرؤه قارئات الشاشة أولاً.',
  'button-name': 'كل زر يحتاج اسماً (نصاً أو تسمية مخفية) لتقول قارئات الشاشة ما يفعله.',
  'link-name': 'كل رابط يحتاج نصاً لتقول قارئات الشاشة إلى أين يقود.',
};

// Accessibility checks with a plain headline, why it matters and how to fix it (owner comes from explain.js).
const AXE = {
  'color-contrast': ['النص باهت جداً مقابل خلفيته', 'بعض النصوص أو الأزرار لا تبرز بما يكفي عن اللون خلفها، فلا يستطيع ضعاف البصر وكبار السن ومن يستخدم الهاتف تحت الشمس قراءتها.', 'اجعل النص أغمق أو الخلفية أفتح حتى تبلغ نسبة التباين 4.5 إلى 1 على الأقل (3 إلى 1 للنص الكبير)، ويستطيع فريق التصميم فحص الألوان بأي أداة لقياس التباين.'],
  'label-content-name-mismatch': ['قارئات الشاشة تنطق بعض الأزرار باسم غير الظاهر', 'المكفوفون ومستخدمو التحكم الصوتي يسمعون أو يجب أن يقولوا كلمة غير التسمية الظاهرة، فلا يجدون الزر ولا يضغطونه.', 'اجعل الاسم الذي تقرؤه قارئات الشاشة (aria-label) يبدأ بالنص الظاهر، أو احذف aria-label ليُستخدم النص الظاهر.'],
  'role-img-alt': ['رسوم بيانية أو صور بلا وصف نصي للمكفوفين', 'قارئات الشاشة لا تقول شيئاً عن هذه الرسوم، فيفوت المكفوفين ما تحمله من معلومات.', 'أضف aria-label أو ملخصاً نصياً قصيراً يصف ما يُظهره كل رسم أو صورة.'],
  'image-alt': ['صور بلا وصف نصي (نص بديل)', 'المكفوفون ومحركات البحث لا يعرفون ما تُظهره هذه الصور.', 'أضف نصاً بديلاً قصيراً يصف كل صورة، واستخدم alt="" للصور الزخرفية فقط.'],
  'target-size': ['أزرار أو روابط أصغر من أن تُلمس بسهولة', 'على الهواتف يلمس الزوار العنصر الخطأ أو لا يستطيعون ضغط هذه العناصر أصلاً.', 'اجعل كل عنصر قابل للمس 24 في 24 بكسل على الأقل (ويُنصح بـ 44 بكسل)، أو اترك مسافة حوله.'],
  listitem: ['قوائم مكتوبة برمجياً بشكل خاطئ', 'قارئات الشاشة لا تعلن هذه العناصر قائمةً، مما يربك المكفوفين، أما المبصرون فلا يرون فرقاً.', 'ضع كل <li> داخل <ul> أو <ol>.'],
  'document-title': ['صفحة بلا عنوان (تبويب متصفح فارغ)', 'تبويب المتصفح ونتائج البحث لا تُظهر اسماً للصفحة، ولا يعرف مستخدمو قارئات الشاشة في أي صفحة هم.', 'أعطِ كل صفحة <title> فريداً.'],
  'button-name': ['أزرار بلا اسم لقارئات الشاشة', 'المكفوفون لا يسمعون إلا "زر" ولا يعرفون ما يفعله.', 'أضف نصاً ظاهراً أو aria-label لكل زر.'],
  'link-name': ['روابط بلا اسم لقارئات الشاشة', 'المكفوفون لا يسمعون إلا "رابط" ولا يعرفون إلى أين يقود.', 'أضف نصاً أو aria-label لكل رابط.'],
  'nested-interactive': ['عناصر قابلة للنقر داخل عناصر أخرى قابلة للنقر', 'مستخدمو لوحة المفاتيح وقارئات الشاشة لا يصلون إلى العنصر الداخلي.', 'لا تضع أزراراً أو روابط داخل أزرار أو روابط أخرى.'],
  'definition-list': ['قائمة مصطلحات مكتوبة برمجياً بشكل خاطئ', 'قارئات الشاشة تقرأ المصطلحات وقيمها بغير ترتيبها.', 'لا تضع داخل <dl> إلا أزواج <dt> و<dd> (أو حاويات <div>).'],
  'aria-required-children': ['قوائم أو عناصر ينقصها في شيفرتها أجزاء مطلوبة', 'قارئات الشاشة لا تستطيع إعلان هذه العناصر بشكل صحيح.', 'أعطِ كل دور ARIA الأدوار الفرعية التي يحتاجها (مثل التبويبات داخل tablist).'],
  'aria-required-parent': ['تبويبات أو عناصر قائمة ليست داخل الحاوية التي تنتمي إليها', 'قارئات الشاشة لا تستطيع إعلان هذه العناصر بشكل صحيح.', 'ضع كل عنصر داخل الدور الأب المطلوب (مثل role="tab" داخل role="tablist").'],
  'heading-order': ['العناوين تتخطى مستويات', 'مستخدمو قارئات الشاشة يتنقلون بالعناوين، والمستويات المتخطاة تجعل بنية الصفحة مربكة.', 'استخدم العناوين بالترتيب: H1 واحد، ثم H2، ثم H3.'],
  'aria-hidden-focus': ['عناصر مخفية ما زالت تُبلغ بلوحة المفاتيح', 'مستخدمو لوحة المفاتيح يصلون إلى أشياء لا يرونها.', 'أخرج العناصر المخفية من ترتيب التنقل (tabindex="-1") أو أظهرها.'],
  'scrollable-region-focusable': ['مربعات قابلة للتمرير لا تُمرر بلوحة المفاتيح', 'مستخدمو لوحة المفاتيح لا يستطيعون قراءة المحتوى داخل هذه المربعات.', 'اجعل المناطق القابلة للتمرير قابلة للتركيز (tabindex="0").'],
  'frame-title': ['إطارات مضمّنة بلا عنوان', 'مستخدمو قارئات الشاشة لا يعرفون ما يحويه الإطار المضمّن.', 'أضف سمة title لكل iframe.'],
};
// Headlines for other accessibility rules the agents may report (the rest of the text uses the general accessibility wording).
const AXE_HEAD = {
  'aria-allowed-attr': 'عناصر تستخدم سمات ARIA غير مسموحة لها', 'aria-valid-attr-value': 'سمات ARIA بقيم غير صالحة', 'aria-prohibited-attr': 'سمات ARIA ممنوعة على هذه العناصر', 'aria-command-name': 'أزرار ARIA بلا اسم لقارئات الشاشة', 'aria-input-field-name': 'حقول إدخال ARIA بلا اسم لقارئات الشاشة', 'aria-toggle-field-name': 'مفاتيح تبديل ARIA بلا اسم لقارئات الشاشة',
  'duplicate-id-aria': 'معرّفات مكررة تستخدمها سمات ARIA', 'duplicate-id': 'معرّفات مكررة في الصفحة', 'html-has-lang': 'الصفحة لا تحدد لغتها', 'html-lang-valid': 'لغة الصفحة محددة برمز غير صالح', 'valid-lang': 'رموز لغة غير صالحة في أجزاء من الصفحة',
  'landmark-one-main': 'الصفحة بلا منطقة رئيسية (main) واحدة', 'landmark-unique': 'مناطق في الصفحة بالاسم نفسه', region: 'محتوى خارج المناطق الرئيسية للصفحة', 'meta-viewport': 'الصفحة تمنع التكبير على الهاتف',
  'select-name': 'قوائم اختيار بلا اسم لقارئات الشاشة', label: 'حقول نماذج بلا تسمية', 'input-image-alt': 'أزرار صور بلا نص بديل', 'svg-img-alt': 'رسوم SVG بلا وصف نصي', 'empty-heading': 'عناوين فارغة', 'page-has-heading-one': 'الصفحة بلا عنوان رئيسي (H1)',
  'link-in-text-block': 'روابط داخل النص لا تتميز إلا باللون', list: 'قوائم مكتوبة برمجياً بشكل خاطئ', 'image-redundant-alt': 'نص بديل للصور يكرر النص المجاور', tabindex: 'عناصر بترتيب تنقل يتجاوز الترتيب الطبيعي', 'video-caption': 'مقاطع فيديو بلا ترجمة نصية', 'autocomplete-valid': 'قيم إكمال تلقائي غير صالحة في حقول النماذج', bypass: 'لا توجد طريقة لتخطي القوائم المتكررة إلى المحتوى',
};

// What an HTTP status means, for people who do not know the numbers.
function statusText(s, H) {
  const n = +s;
  if (!n) { const t = String(s || ''); return /timeout|timed out/i.test(t) || !t ? 'لم تستجب في الوقت المحدد (استغرق الخادم وقتاً طويلاً فتوقف المتصفح)' : 'تعذّر الوصول إليها (' + t + ')'; }
  const M = { 400: 'رفضها الخادم لأنها طلب خاطئ (خطأ 400)، وعادة بسبب رابط ملف معطوب أو متغير ناقص', 401: 'تطلب تسجيل الدخول (خطأ 401)', 403: 'محجوبة، والوصول مرفوض (خطأ 403)', 404: 'غير موجودة، الصفحة غير موجودة (خطأ 404)', 405: 'رفضها الخادم (خطأ 405)', 408: 'انتهت مهلتها على الخادم (خطأ 408)', 410: 'أُزيلت (خطأ 410)', 429: 'رُفضت بسبب كثرة الطلبات (خطأ 429)',
    500: 'تعطلت على الخادم، خطأ داخلي في الخادم (خطأ 500)', 502: 'متوقفة: لم يستطع خادم الويب جلب الصفحة من التطبيق الذي خلفه (خطأ 502، Bad Gateway)، وهذا يعني عادة أن تطبيق الموقع أو نظام إدارة المحتوى توقف أو مُثقل', 503: 'غير متاحة مؤقتاً، الخادم متوقف أو قيد الصيانة (خطأ 503)', 504: 'انتهت مهلتها: التطبيق خلف خادم الويب استغرق وقتاً طويلاً للرد (خطأ 504)' };
  return M[n] || (n >= 500 ? 'فشلت على الخادم (خطأ ' + n + ')' : 'فشلت (خطأ ' + n + ')');
}

// Rule -> Arabic headline and what was found (owner and cause stay with explain.js).
const fileKind = { image: 'صورة', script: 'ملف برنامج (JavaScript)', stylesheet: 'ملف تنسيق (CSS)', font: 'خط', fetch: 'بيانات تطلبها الصفحة', xhr: 'بيانات تطلبها الصفحة', document: 'صفحة', media: 'ملف فيديو أو صوت' };
const RULES = {
  'page-error': (f, ctx, H) => { const st = (f.evidence || {}).status || (/Timeout/i.test(f.detail || '') ? 0 : ''); return { many: true, head: n => n + ' لا تُفتح', what: () => 'الصفحة ' + statusText(st) + '. يرى الزوار صفحة خطأ بدل المحتوى، وتُسقط محركات البحث الصفحة.' }; },
  'missing-translation': (f) => { const st = (f.evidence || {}).status; return { many: true, head: n => n + ' لا تُفتح', what: () => 'النسخة العربية من هذه الصفحة ' + statusText(st) + '. الزوار الذين يبدّلون إلى العربية يصلون إلى خطأ.' }; },
  'failed-request': (f, ctx, H) => { const e = f.evidence || {}; const kind = fileKind[e.type] || 'ملف'; return { head: () => 'فشل تحميل ' + kind + ' في ' + PAGES((f.pages || []).length), what: () => kind + ' في ' + H.full(ctx, String(e.url || '').split('?')[0]) + ' ' + statusText(e.status) + '. وما تبنيه الصفحة منه (صور أو أقسام أو أرقام) يبقى فارغاً أو معطوباً.' }; },
  'broken-image': f => ({ head: () => 'الصورة لا تظهر' + ((f.title.match(/"(.+)"/) || [])[1] ? ': "' + f.title.match(/"(.+)"/)[1] + '"' : ''), what: () => 'صورة في الصفحة لا تُحمَّل، فيرى الزوار مربعاً فارغاً أو رمز صورة معطوبة.' + ((f.evidence || {}).src ? ' الملف: ' + String(f.evidence.src).split('?')[0] : '') }),
  'broken-link': f => { const e = f.evidence || {}, slow = /did not respond/.test(f.title); return { head: () => 'الرابط "' + (e.linkText || '').slice(0, 50) + '" ' + (slow ? 'لا يستجيب' : 'معطوب'), what: () => 'الرابط "' + (e.linkText || '') + '" يشير إلى ' + (e.href || '') + '، الذي ' + statusText(slow ? 0 : e.status) + '. والزوار الذين ينقرون عليه يصلون إلى طريق مسدود.' }; },
  'broken-link-external': f => { const e = f.evidence || {}; return { head: () => 'رابط إلى موقع آخر معطوب: "' + (e.linkText || '').slice(0, 50) + '"', what: () => 'الرابط يشير إلى ' + (e.href || '') + '، الذي ' + statusText(e.status) + '.' }; },
  'menu-link-broken': f => { const e = f.evidence || {}; return { head: () => 'رابط القائمة "' + (e.menu || '') + '" معطوب', what: () => 'النقر على ' + (e.menu || 'رابط القائمة هذا') + ' يفتح ' + (e.href || '') + '، الذي ' + statusText(e.status) + '.' }; },
  'video-broken': f => ({ head: () => 'الفيديو لا يعمل: ' + ((f.evidence || {}).src ? String(f.evidence.src).split('?')[0].split('/').pop() : f.title.replace(/^Video does not play:\s*/, '')), what: () => 'ملف الفيديو ' + ((f.evidence || {}).src || '') + ' لا يُحمَّل، فيرى الزوار مشغّلاً فارغاً.' }),
  'console-error': () => ({ head: () => 'يحدث خطأ برمجي في الصفحة', what: () => 'شيفرة JavaScript في الصفحة تتوقف بخطأ، فقد لا تعمل أجزاء الصفحة التي تعتمد عليها (القوائم وأشرطة العرض والنماذج والرسوم البيانية).' }),
  'reduced-motion': () => ({ what: () => 'الزوار الذين فعّلوا "تقليل الحركة" في إعدادات الهاتف أو الحاسوب (وهو شائع لدى من يشعرون بالدوار من الحركة) يحصلون على تجربة معطوبة.' }),
  'menu-dead-child': f => { const m = /^(English|Arabic) menu: .* under "([^"]+)"/.exec(f.title) || [], ex = (f.evidence || {}).samples || (f.evidence || {}).labels || []; return { head: () => (m[1] ? where(m[1]) : 'القائمة') + ': روابط تحت "' + (m[2] || '') + '" بلا عنوان حقيقي', what: () => 'في ' + (m[1] ? where(m[1]) : 'القائمة') + ' الرئيسية، تحت "' + (m[2] || '') + '": ' + (ex.length ? ex.slice(0, 8).map(x => '"' + (typeof x === 'string' ? x : x.label || '') + '"').join('، ') : f.title.replace(/^.*e\.g\. /, '')) + '.' }; },
  'menu-untranslated': () => ({ what: () => 'بعض عناصر القائمة العربية ما زالت تعرض نصاً إنجليزياً.' }),
  untranslated: () => ({ what: () => 'بقي نص إنجليزي في الصفحة العربية.' }),
  'wrong-script': () => ({ what: () => 'يظهر نص عربي في الصفحة الإنجليزية.' }),
  'image-placeholder': f => ({ what: () => ((f.evidence || {}).kind === 'placeholder' ? 'تظهر صورة بديلة مؤقتة بدل الصورة الحقيقية' : 'مكان الصورة فارغ') + ((f.evidence || {}).alt ? ' للعنصر "' + f.evidence.alt + '"' : '') + ((f.evidence || {}).src && f.evidence.src !== '(no file)' ? '. الملف: ' + String(f.evidence.src).split('?')[0] : '') + '.' }),
  'image-duplicate': f => ({ what: () => 'الصورة ' + String((f.evidence || {}).src || '').split('?')[0] + ' تظهر ' + ((f.evidence || {}).times ? N((f.evidence || {}).times, ['مرة واحدة', 'مرتين', '{n} مرات', '{n} مرة']) : 'عدة مرات') + ' في الصفحة' + (((f.evidence || {}).alts || []).length > 1 ? '، لعناصر مختلفة: ' + f.evidence.alts.map(a => '"' + a + '"').join('، ') : '') + '.' }),
  'offensive-word': f => ({ what: () => 'الكلمة "' + ((f.evidence || {}).word || '') + '" تظهر في: "' + ((f.evidence || {}).text || '').slice(0, 140) + '".' }),
  'name-inconsistent': (f, ctx, H) => ({ what: () => (((f.evidence || {}).forms) || []).map(x => '"' + x.word + '" في ' + PAGES(x.pages.length) + ' (مثل ' + x.pages.slice(0, 2).map(p => H.full(ctx, p)).join('، ') + ')').join('؛ ') + '.' }),
  lcp: () => ({ what: () => 'الصورة أو العنوان الرئيسي يتأخر في الظهور، فتبدو الصفحة بطيئة ويغادر بعض الزوار.' }),
  cls: () => ({ what: () => 'المحتوى يقفز أثناء تحميل الصفحة، فيفقد الزوار موضعهم أو ينقرون الشيء الخطأ.' }),
  'html-size': () => ({ what: () => 'شيفرة الصفحة نفسها كبيرة جداً، مما يبطئ أول عرض، خاصة على الهواتف.' }),
  'page-weight': () => ({ what: () => 'الصفحة تنزّل بيانات كثيرة، وهذا بطيء ومكلف على شبكات الهاتف.' }),
  'slow-response': () => ({ what: () => 'الخادم يتأخر في بدء إرسال الصفحة.' }),
  'title-missing': () => ({ what: () => 'هذه الصفحات بلا عنوان، فلا يُظهر تبويب المتصفح ونتائج Google اسماً مناسباً لها.' }),
};

// Groups of findings that share one cause: headline, what happened, what to do.
const CAUSE = {
  'down-server': ['صفحات لا تُفتح (الخادم متوقف)', 'أعاد الخادم خطأً أو لم يجب لهذه الصفحات، فيرى الزوار صفحة خطأ بدل المحتوى.', 'افحص تطبيق الموقع ونظام إدارة المحتوى خلف خادم الويب (السجلات والذاكرة وإعادة التشغيل) وأصلح ما يمنعه من الرد، ثم افتح كل عنوان أدناه للتأكد.'],
  'down-404': ['صفحات غير موجودة', 'هذه العناوين مربوطة من الموقع لكنها تُظهر "الصفحة غير موجودة".', 'أنشئ الصفحات، أو أصلح الروابط التي تشير إليها، أو حوّل كل عنوان إلى الصفحة الصحيحة.'],
  'files-server': ['ملفات وبيانات لا تُحمَّل بسبب أخطاء الخادم', 'الصفحات تطلب من الخادم صوراً أو بيانات أو ملفات برامج فتعود بخطأ، فتبقى أجزاء منها فارغة.', 'أصلح نقاط الخادم المذكورة أدناه (ومعظمها بسبب واحد)، ثم أعد الاختبار حين يجيب الخادم.'],
  images: ['صور لا تظهر', 'صور في هذه الصفحات لا تُحمَّل، فيرى الزوار مربعات فارغة.', 'تأكد أن كل ملف صورة موجود، وأن خادم الصور أو مكتبة الوسائط في نظام إدارة المحتوى يجيب.'],
  'links-slow': ['روابط لم تستجب وجهتها', 'الصفحات التي تفتحها هذه الروابط لم تجب خلال 30 ثانية حين فحصها الوكلاء.', 'عادة هي مشكلة الخادم نفسها التي تمنع الصفحات من الفتح. أصلح الخادم ثم أعد الفحص.'],
  'links-broken': ['روابط معطوبة', 'هذه الروابط تقود إلى صفحات غير موجودة أو تفشل.', 'صحّح كل رابط أو أنشئ الصفحة الناقصة.'],
  'links-external': ['روابط معطوبة إلى مواقع أخرى', 'هذه الروابط ترسل الزوار إلى صفحات في مواقع أخرى لم تعد موجودة.', 'حدّث كل رابط أو احذفه.'],
  spelling: ['أخطاء إملائية محتملة', 'الأخطاء الإملائية تبدو إهمالاً في موقع رسمي، وبعضها قد يكون أسماء أو مصطلحات تقنية صحيحة.', 'راجع كل كلمة مع فريق المحتوى، وصحّح الأخطاء الحقيقية وتجاهل البقية في Spotfix.'],
  'images-missing': ['صور لم تُرفع أصلاً', MEANING['image-placeholder'], 'ارفع الصورة الحقيقية لكل عنصر مذكور أدناه في نظام إدارة المحتوى، أو احذف أماكن الصور الفارغة.'],
  'menu-dead': ['روابط قائمة بلا عنوان ويب حقيقي', MEANING['menu-dead-child'], 'أعطِ كل رابط في القائمة عنواناً حقيقياً (<a href="https://...">) بدل معالج النقر، وحيث يجب أن يفتح العنصر قسماً من الصفحة فقط، اربطه بذلك القسم (#economy).'],
  covered: ['عناصر تغطيها عناصر أخرى', 'شريط ثابت أو زر أو لافتة مرسومة فوق هذه العناصر، فلا يستطيع الزوار قراءتها أو ضغطها.', 'أصلح ترتيب الطبقات (z-index) أو أضف مسافة حتى لا يعلو شيء المحتوى.'],
};

// A page's name in Arabic: its menu label when it has one, otherwise its address turned into words.
function pageName(ctx, p, H) {
  const path = H.normPath(p), L = H.langOfPath(path);
  if (/^\/(en|ar)?$/i.test(path)) return 'الصفحة الرئيسية' + (L === 'ar' ? ' العربية' : L === 'en' ? ' الإنجليزية' : '');
  if (/\.(txt|xml)$/.test(path)) return path.slice(1);
  if (L === 'ar') { const en = path.replace(/^\/ar/i, '/en'); const m = ctx.menuIndex.get(en), me = ctx.menuIndex.get(path); if (m || !me) return baseName(ctx, en, m, H) + ' (النسخة العربية)'; return 'صفحة "' + me.label + '" (العربية)'; }
  return baseName(ctx, path, ctx.menuIndex.get(path), H);
}
function baseName(ctx, path, m, H) {
  const parts = path.split('/').filter(Boolean).filter(x => !/^(en|ar)$/i.test(x));
  const last = parts[parts.length - 1] || 'page', parent = parts.length > 1 ? parts[parts.length - 2] : '';
  let name = m && m.label ? m.label.replace(/\s+\?$/, '?').trim() : H.titleCase(decodeURIComponent(last));
  name = name.replace(/\s+page$/i, '');
  if (/sector/i.test(parent)) return 'صفحة قطاع ' + name; if (/opportunit/i.test(parent)) return 'صفحة فرصة ' + name; if (/region|cit/i.test(parent)) return 'صفحة منطقة ' + name;
  return 'صفحة ' + name;
}
// The menu trail in Arabic, for makeCtx: "القائمة الرئيسية (الإنجليزية) > Sectors > Automotive".
const trail = (lgCode, phone) => (phone ? 'قائمة الهاتف' : 'القائمة الرئيسية') + (LANG_NAME[lgCode] ? ' (' + LANG_NAME[lgCode] + ')' : '');
// How a visitor gets to a page.
function reachedFrom(ctx, p, f, H) {
  const path = H.normPath(p), m = ctx.menuIndex.get(path);
  if (/^\/(en|ar)?$/i.test(path)) return 'الصفحة الرئيسية: العنوان الذي يكتبه الزوار أو ينقرونه لدخول الموقع';
  if (m) return m.trail;
  const ev = (f && f.evidence) || {};
  const pi = ctx.pageInfo[path];
  if (pi && pi.from) return 'الرابط "' + (pi.text || 'رابط').slice(0, 60) + '" في ' + H.full(ctx, pi.from);
  const L = H.langOfPath(path);
  if (L && L !== 'en') { const en = path.replace(/^\/(ar)/i, '/en'); const me = ctx.menuIndex.get(en); return 'زر تبديل اللغة إلى العربية من ' + H.full(ctx, en) + (me ? ' (' + me.trail + ')' : ''); }
  if (ev.foundOn && ev.foundOn.length) return 'مربوطة من ' + ev.foundOn.slice(0, 3).map(x => H.full(ctx, x)).join('، ');
  if (path === ctx.start) return 'عنوان بداية الاختبار';
  return 'وجدها الوكلاء أثناء استكشاف الموقع (في رابط بصفحة أو في خريطة الموقع)';
}
// The broken thing itself, when it is not the page.
function targetOf(f, ctx, H) {
  const e = f.evidence || {};
  if (f.rule === 'failed-request' && e.url) return { label: 'الملف الذي يفشل', url: H.full(ctx, String(e.url).split('?')[0]), status: e.status };
  if (/broken-link|menu-link-broken/.test(f.rule) && e.href) return { label: 'الرابط يشير إلى', url: H.full(ctx, e.href), status: e.status, text: e.linkText || e.menu || '' };
  if (f.rule === 'broken-image' && e.src) return { label: 'ملف الصورة', url: H.full(ctx, String(e.src).split('?')[0]), text: e.alt ? 'الصورة "' + e.alt + '"' : '' };
  if (f.rule === 'image-placeholder' && e.src) return { label: 'مكان الصورة', url: e.src === '(no file)' ? '' : H.full(ctx, String(e.src).split('?')[0]), text: e.alt ? 'الصورة "' + e.alt + '"' : '' };
  if (f.rule === 'video-broken' && e.src) return { label: 'ملف الفيديو', url: H.full(ctx, e.src) };
  if (f.rule === 'page-error' || f.rule === 'missing-translation') return { label: 'رد الخادم', status: e.status || 0, url: '' };
  return null;
}
// How to check, step by step.
function stepsFor(f, ctx, row, target, screens, langs, H) {
  if (!row) return [];
  const scr = screens ? screens.split('، ')[0] : VP.desktop, out = [];
  if (/^(القائمة الرئيسية|قائمة الهاتف)/.test(row.from)) out.push('افتح ' + H.full(ctx, H.langOfPath(row.path) === 'ar' ? '/ar' : '/en') + '، ثم استخدم ' + row.from + '.');
  else if (/^الرابط "/.test(row.from)) out.push('افتح الصفحة التي تربط إليها وانقر ' + row.from.replace(/ في (https?:\S+)$/, ' ($1)') + '.');
  out.push('أو افتح ' + row.url + ' مباشرة على شاشة ' + scr + (langs ? ' (' + langs.split('، ')[0] + ')' : '') + '.');
  if (target && target.url && f.rule === 'failed-request') out.push('افتح أدوات المطور في المتصفح، تبويب Network: ' + target.url + ' يعيد ' + (target.status || 'لا استجابة') + '.');
  else if (target && target.url && /link/.test(f.rule)) out.push('انقر "' + (target.text || 'الرابط') + '": يفتح ' + target.url + '، الذي يفشل.');
  else if (f.rule === 'page-error' || f.rule === 'missing-translation') out.push('المتوقع: محتوى الصفحة. الفعلي: صفحة خطأ (' + (+target.status ? 'خطأ ' + target.status : 'لا استجابة خلال 45 ثانية') + ').');
  else if (f.selector) out.push('ابحث عن العنصر الذي تشير إليه لقطة الشاشة (المحدد التقني في التفاصيل).');
  return out;
}
// Why a finding is not counted (the English reason from explain.js, in Arabic).
const NOISE = [
  [/^Did not happen again when Super Bot re-checked it: ([\s\S]*)$/, m => 'لم تتكرر حين أعاد سوبر بوت فحصها: ' + (m[1] === 'not reproduced' ? 'لم تتكرر' : m[1])],
  [/^Rejected by a reviewer: ([\s\S]*)$/, m => 'رفضها مراجع: ' + m[1]],
  [/^Rejected by a reviewer\.$/, () => 'رفضها مراجع.'],
  [/^Normal on a test site \((.+)\)\. Check it again on the live site\.$/, m => 'أمر طبيعي في موقع اختبار (' + m[1] + '). افحصها مجدداً في الموقع الحي.'],
  [/^A design consistency observation, not a fault visitors run into\.$/, () => 'ملاحظة على اتساق التصميم، وليست عطلاً يواجهه الزوار.'],
  [/^These are short service numbers \(for example 112, 999, 998 are Saudi emergency numbers\), which are valid\.$/, () => 'هذه أرقام خدمات قصيرة (مثل 112 و999 و998، وهي أرقام طوارئ سعودية)، وهي صالحة.'],
  [/^The word is part of a web address, an acronym or a code, not a spelling mistake\.$/, () => 'الكلمة جزء من عنوان ويب أو اختصار أو رمز، وليست خطأً إملائياً.'],
  [/^Not reliable: the page showed all its text with reduce motion on, and the menu check ran while the server was failing\.$/, () => 'غير موثوقة: أظهرت الصفحة كل نصها مع تقليل الحركة، وجرى فحص القائمة بينما كان الخادم يفشل.'],
  [/^Not confirmed: this link sits in a tab bar or card grid that scripts usually handle, so the missing section id alone does not prove the link is dead\. Click it to confirm\.$/, () => 'غير مؤكدة: هذا الرابط في شريط تبويبات أو شبكة بطاقات تديرها السكربتات عادة، فغياب معرّف القسم وحده لا يثبت أن الرابط معطل. انقره للتأكد.'],
  [/^These are different words \(for example a country and its adjective, or a brand\), not two spellings of one name\.$/, () => 'هذه كلمات مختلفة (مثل اسم بلد وصفته، أو علامة تجارية)، وليست كتابتين لاسم واحد.'],
  [/^An Arabic prefix joined to an English acronym or brand \(for example "وESG"\) is normal in Arabic writing, not a typing mistake\.$/, () => 'حرف عربي متصل باختصار أو علامة تجارية إنجليزية (مثل "وESG") أمر طبيعي في الكتابة العربية، وليس خطأ كتابة.'],
  [/^A correct English word that the spelling dictionary does not know\.$/, () => 'كلمة إنجليزية صحيحة لا يعرفها قاموس الإملاء.'],
  [/^The AI reviewer was not confident enough \((\d+)%\)\.$/, m => 'المراجع الآلي لم يكن واثقاً بما يكفي (' + m[1] + '%).'],
];
function noise(en) { if (!en) return en; for (const [re, fn] of NOISE) { const m = re.exec(en); if (m) return fn(m); } return en; }
// The run's verdict (built in English by explain.js), in Arabic.
function verdict(v) {
  let m; v = String(v || '');
  if ((m = /^Not ready, and this test needs repeating\. The website's server stopped answering for (\d+) of (\d+) page addresses during the test\. About (\d+) of the (\d+) findings \(pages, files, images and links that failed\) are side effects of that outage, not separate problems\. Fix the server first, then run the test again to see the real picture\.$/.exec(v))) return 'غير جاهز، ويجب إعادة هذا الاختبار. توقف خادم الموقع عن الاستجابة لـ ' + m[1] + ' من ' + m[2] + ' عنوان صفحة أثناء الاختبار. ونحو ' + m[3] + ' من أصل ' + m[4] + ' نتيجة (صفحات وملفات وصور وروابط فشلت) آثار جانبية لهذا الانقطاع وليست مشكلات منفصلة. أصلح الخادم أولاً، ثم أعد الاختبار لترى الصورة الحقيقية.';
  if ((m = /^Not ready\. The server is unreliable: (\d+) page addresses failed at first and only opened on a second, slower try\. They were tested on the second try, so the results below are complete, but visitors would see these errors\. Fix the server and load-test it before launch\.(?: There are also (\d+) critical problems?\.)?$/.exec(v))) return 'غير جاهز. الخادم غير مستقر: ' + N(m[1], ['فشل عنوان صفحة واحد', 'فشل عنوانا صفحتين', 'فشلت {n} عناوين صفحات', 'فشل {n} عنوان صفحة']) + ' في المحاولة الأولى ولم يُفتح إلا في محاولة ثانية أبطأ. اختُبرت في المحاولة الثانية، لذا النتائج أدناه كاملة، لكن الزوار سيرون هذه الأخطاء. أصلح الخادم واختبر تحمّله للضغط قبل الإطلاق.' + (m[2] ? ' وهناك أيضاً ' + N(m[2], ['مشكلة حرجة واحدة', 'مشكلتان حرجتان', '{n} مشكلات حرجة', '{n} مشكلة حرجة']) + '.' : '');
  if ((m = /^Not ready for launch\. (\d+) problems? stop visitors from using parts of the site and must be fixed first\.$/.exec(v))) return 'غير جاهز للإطلاق. ' + N(m[1], ['مشكلة واحدة تمنع الزوار من استخدام أجزاء من الموقع ويجب إصلاحها', 'مشكلتان تمنعان الزوار من استخدام أجزاء من الموقع ويجب إصلاحهما', '{n} مشكلات تمنع الزوار من استخدام أجزاء من الموقع ويجب إصلاحها', '{n} مشكلة تمنع الزوار من استخدام أجزاء من الموقع ويجب إصلاحها']) + ' أولاً.';
  if ((m = /^Close to ready\. (\d+) serious problems? should be fixed before launch\.$/.exec(v))) return 'قريب من الجاهزية. ' + N(m[1], ['مشكلة جسيمة واحدة يجب إصلاحها', 'مشكلتان جسيمتان يجب إصلاحهما', '{n} مشكلات جسيمة يجب إصلاحها', '{n} مشكلة جسيمة يجب إصلاحها']) + ' قبل الإطلاق.';
  if (v === 'Ready. Only minor polish was found.') return 'جاهز. لم يُعثر إلا على تحسينات بسيطة.';
  return v;
}
// The section an export covers, in words (the same filters as the run screen).
const SEV_AR = { critical: 'حرجة', high: 'عالية', medium: 'متوسطة', low: 'منخفضة' };
function describeFilter(q) {
  q = q || {}; const p = [];
  if (q.lens) p.push(AREA[q.lens] || q.lens); if (q.sev) p.push('الأهمية ' + (SEV_AR[q.sev] || q.sev));
  if (q.state && q.state !== 'open' && q.state !== 'all') p.push({ filed: 'سُجّلت في اللوحة', ignored: 'متجاهَلة', fixed: 'أُصلحت' }[q.state] || q.state);
  if (q.trend) p.push(q.trend === 'new' ? 'جديدة منذ الجولة السابقة' : 'ما زالت موجودة منذ الجولة السابقة'); if (q.vp) p.push('شاشة ' + vp(q.vp)); if (q.lang) p.push(LANG_NAME[q.lang] || q.lang.toUpperCase());
  if (q.q) p.push('تطابق "' + q.q + '"'); if (q.persona) p.push('نظرة ' + persona(q.persona)); if (q.review === 'approved') p.push('المعتمدة فقط'); if (q.verified) p.push('أكدتها إعادة الفحص');
  return p.join('، ');
}

module.exports = { N, PAGES, PAGES_N, vp, el, lg, persona, task, LANG_NAME, title, detail, fix, why, ruleAr, checks, checkName, METRIC, RISK, units, ruleText, TITLE, BY_RULE,
  AREA, OWNER, MEANING, AXE_MEANING, AXE, AXE_HEAD, RULES, CAUSE, SEV_AR, statusText, pageName, trail, reachedFrom, targetOf, stepsFor, noise, verdict, describeFilter };
