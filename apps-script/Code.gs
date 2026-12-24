/**
 * متابعة المتروكات — مراسي (Google Apps Script)
 * البيانات في Google Sheet، والصور في فولدرات خاصة على Google Drive.
 *
 * ⚙️ SETUP_CODE: كود بيتطلب مرة واحدة بس علشان تعمل أول حساب "المكتب الرئيسي".
 *    غيّره لأي كلمة تختارها قبل ما تعمل Deploy.
 */
const SETUP_CODE = 'CHANGE-ME';

const TZ = 'Africa/Cairo';
// أقصى وقت يستنى فيه الطلب لحد ما اللي قبله يخلص (لو مشرفين كتير بيسجّلوا في نفس اللحظة)
const LOCK_WAIT = 45000;
const TOKEN_DAYS = 30;

const ENTRIES_SHEET = 'القيود';
const PATROLS_SHEET = 'المرور الدوري';
const AUDITS_SHEET = 'زيارات إعمار';
const EDITS_SHEET = 'سجل التعديلات';
const USERS_SHEET = 'المستخدمين';
const LISTS_SHEET = 'القوائم';
const SETTINGS_SHEET = 'الإعدادات';
const VISITS_SHEET = 'لقطات الكاميرات';
const EMPTY_SHEET = 'وحدات بدون متروكات';
const X_HEADERS = ['القطاع', 'الوحدة', 'بواسطة', 'الحساب', 'التاريخ', 'السبب', 'ملاحظات'];
// سبب «مفيش متروكات» (القديم من غير سبب = مفيش متروكات)
const EMPTY_REASONS = ['وجود مالك دائم', 'وجود مستأجر', 'وجود مفوض دائم', 'الوحدة تابعة لـ EMAAR'];
// «مفيش متروكات» اتشال كاختيار (٢٠/١٢): العلامات القديمة اللي من غير سبب أو بيه بتتعرض بالاسم ده
const EMPTY_LEGACY = 'مفيش متروكات';
// أسباب قديمة (قبل ١٩/١٢) بتفضل متسجلة زي ما هي: وجود المالك · وجود المفوض · وجود تصريح أعمال

const E_HEADERS = ['رقم القيد', 'رقم الوحدة', 'القطاع', 'الصنف', 'الكمية', 'ملاحظات فرد الأمن', 'فرد الأمن', 'حساب فرد الأمن', 'تاريخ الحصر',
  'حالة المشرف', 'المشرف', 'تاريخ المراجعة', 'حالة المطابقة', 'تاريخ المطابقة',
  'الحالة الميدانية', 'آخر مرور', 'آخر مرور بواسطة', 'آخر تعديل', 'محذوف', 'صورة (Drive ID)'];
const EC = {}; E_HEADERS.forEach(function (h, i) { EC[h] = i; });
const P_HEADERS = ['رقم القيد', 'الوحدة', 'القطاع', 'الصنف', 'التاريخ', 'بواسطة', 'الحساب', 'الدور', 'الشركة', 'الحالة', 'الإجراء المتخذ', 'العدد'];
const A_HEADERS = ['التاريخ', 'مشرف أمن إعمار', 'الحساب', 'القطاع', 'الوحدة', 'التقييم', 'ملاحظات', 'المشرف اللي سجّل', 'عدد البنود'];
const L_HEADERS = ['التاريخ', 'الحساب', 'رقم القيد', 'الحقل', 'من', 'إلى'];
const U_HEADERS = ['اسم المستخدم', 'الاسم', 'الدور', 'الشركة', 'نشط', 'آخر دخول', 'تاريخ الإنشاء', 'الإيميل', 'salt', 'hash', 'ver', 'القطاعات', 'الوردية', 'إجازة لحد'];
// ورديات مشرفين الأمن: الصبح من ٨ الصبح لـ ٨ بالليل، والليل من ٨ بالليل لـ ٨ الصبح
const SHIFTS = { day: 'صبح', night: 'ليل' };
const SHIFT_START = { day: 8, night: 20 };
const LIST_HEADERS = ['القائمة', 'القيمة', 'نشط', 'صورة (Drive ID)', 'مصغّرة', 'الشركة'];
const V_HEADERS = ['المفتاح', 'اليوم', 'الوحدة', 'القطاع', 'الشخص', 'حساب الشخص', 'الدور', 'لقطة الكاميرا (Drive ID)', 'رفعها', 'تاريخ الرفع', 'ملاحظات'];

const ROLES = {
  sec_sup: 'مشرف الأمن', shift_officer: 'ظابط الوردية', general_supervisor: 'المشرف العام',
  emaar: 'مشرف أمن إعمار', cctv: 'مراقب CCTV', admin: 'المكتب الرئيسي'
};
// الأدوار القديمة بتتحوّل تلقائيًا للجديدة.
// ظابط الوردية اتلغى: حساباته بتتحوّل لـ «المشرف العام» على قطاعات شركته (شوف users_).
// ظابط الوردية رجع دور لوحده (ديسمبر ٢٠٢٦): بيمر على وحدتين في كل قطاع كل وردية
const OLD_ROLES = { guard: 'sec_sup', supervisor: 'sec_sup', company_manager: 'general_supervisor',
  'فرد الأمن': 'sec_sup', 'المشرف': 'sec_sup', 'مدير شركة الأمن': 'general_supervisor' };
const SHIFT_LABELS = ['company_manager', 'مدير شركة الأمن'];
// مرور المتابعة: كل وردية — ظابط الوردية وحدة في ٤ قطاعات بيختارهم هو، والمشرف العام وحدة في كل قطاعاته
// (بيتسجل لوحده زي التدقيق)
const OVERSEE_UNITS = { shift_officer: 1, general_supervisor: 1 };
const OVERSEE_PICK = { shift_officer: 4 };   // عدد القطاعات اللي بيختارها في بداية الوردية (المشرف العام: كل قطاعاته)
const PICKS_SHEET = 'قطاعات مرور ظابط الوردية';
const PK_HEADERS = ['بداية الوردية', 'الحساب', 'الاسم', 'القطاعات', 'وقت الاختيار'];
function picksSheet_() { return ensureSheet_(PICKS_SHEET, PK_HEADERS); }
/** القطاعات اللي اختارها للوردية دي (أو null لو لسه). */
function overseePicks_(u, start) {
  const rows = memo_('picks', function () {
    const sh = picksSheet_(), last = sh.getLastRow();
    if (last < 2) return [];
    const from = Math.max(2, last - 1999);
    return sh.getRange(from, 1, last - from + 1, PK_HEADERS.length).getValues();
  });
  let hit = null;
  rows.forEach(function (r) {
    if (String(fmt_(r[0])).replace(/^'/, '') === start && String(r[1]).trim().toLowerCase() === u.username) hit = String(r[3]).split(/\s*،\s*/).filter(String);
  });
  return hit;
}
/** ظابط الوردية بيختار قطاعات المرور بتاعته للوردية دي (مرة واحدة في الوردية). */
function pickOverseeSectors(token, sectors) {
  const u = auth_(token, 'patrol'), need = OVERSEE_PICK[u.role];
  if (!need) throw new Error('اختيار القطاعات لظابط الوردية بس.');
  const cs = currentShift_(u);
  const ok = lists_().sectors.filter(function (s) { return inScope_(u, s) && patrolActive_(s); });
  sectors = (sectors || []).map(function (x) { return String(x).trim(); }).filter(function (x, i, a) { return ok.indexOf(x) >= 0 && a.indexOf(x) === i; });
  const want = Math.min(need, ok.length);
  if (sectors.length !== want) throw new Error('اختار ' + want + ' قطاعات بالظبط.');
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    if (overseePicks_(u, cs.start)) throw new Error('إنت اخترت قطاعات الوردية دي خلاص.');
    picksSheet_().appendRow(["'" + cs.start, u.username, u.name, sectors.join(' ، '), "'" + stamp_(new Date())]); forget_('picks');
  } finally { lock.releaseLock(); }
  const ck = 'sch|' + u.username + '|' + cs.start;
  try { CacheService.getScriptCache().remove(ck); } catch (e) {}
  forget_(ck);
  return mySchedule(token);
}
/** الدور ده مروره «متابعة» (مش بيتحسب لمشرف الأمن)؟ role = اسم الدور بالعربي زي ما في الشيت */
function overseer_(role) { role = String(role || '').trim(); return role === ROLES.emaar || role === ROLES.shift_officer || role === ROLES.general_supervisor; }
// الأدوار اللي بتدخل الوحدات (ومراقب الكاميرات بيرفعلها لقطات).
const VISITORS = ['sec_sup', 'general_supervisor', 'emaar', 'admin'];
const SUP = { pending: 'قيد المراجعة', approved: 'معتمد', rejected: 'مرفوض' };
const HO = { waiting: 'بانتظار المطابقة', done: 'تمت المطابقة', none: '—' };
const FIELD = ['موجود', 'مفقود', 'تالف'];
const RATINGS = ['ملتزم', 'يحتاج متابعة', 'غير ملتزم'];

// الصلاحيات: المكتب الرئيسي بيتحكم فيها من التطبيق (دي القيم الافتراضية بس).
const PERMS = {
  add: 'تسجيل حصر جديد',
  patrol: 'المرور الدوري',
  dash: 'لوحة المتابعة والتنبيهات',
  events: 'سجل كل جولات المرور (في تاب المرور الدوري)',
  auditsView: 'عرض زيارات التدقيق',
  audit: 'تسجيل زيارة تدقيق',
  export: 'تحميل Excel',
  edit: 'تعديل ومسح القيود',
  cctv: 'رفع لقطات الكاميرات (CCTV)',
  units: 'بيانات الوحدات',
  mine: 'عرض وحدات القطاع',
  cases: 'قفل بلاغات المفقود'
};
const DEFAULT_CAN = {
  add: ['sec_sup'],
  patrol: ['sec_sup', 'shift_officer', 'general_supervisor', 'emaar'],
  dash: ['general_supervisor', 'emaar'],
  events: ['general_supervisor', 'emaar'],
  auditsView: ['general_supervisor', 'emaar'],
  audit: ['emaar'],
  export: ['emaar'],
  edit: [],
  cctv: ['cctv'],
  units: ['general_supervisor', 'emaar'],
  mine: ['sec_sup', 'shift_officer', 'general_supervisor', 'emaar'],
  cases: []   // الإدارة بس (وتقدر تديها للمشرف العام من الصلاحيات)
};
const PERMS_KEY = 'الصلاحيات (الأدوار الجديدة)';

// القطاعات = تابات شيت MSA Units - By Parcel (ووحداتها في ملف Units.gs)
const DEFAULT_SECTORS = ['Arezzo', 'Verona', 'Isola', 'Veneto', 'Catania', 'Greek & Riva Lagoons', 'Lea & Faya', 'Riva Views', 'Skaia & Altea',
  'Riva & Salerno', 'Blanca', 'Valencia', 'Vectoria', 'Verdi', 'Marassi Bay', 'Safi Sands', 'Celia', 'Marina Residences', 'Marina 2 & Marina West',
  'Marina Front & Marina Views'];
// القطاعات القديمة ← الجديدة (القيود والمرور والزيارات والمستخدمين بيتنقلوا مرة واحدة)
const OLD_SECTORS = { '1-AREZZO': 'Arezzo', 'AREZZO': 'Arezzo', 'VERONA': 'Verona', 'ISOLA': 'Isola', 'VENETO': 'Veneto', 'VERDI': 'Verdi', 'VECTORIA': 'Vectoria',
  'VICTORIA': 'Vectoria', 'BLANCA': 'Blanca', 'BLANCA 1': 'Blanca', 'BLANCA 2': 'Blanca', 'BLANCA 3': 'Blanca', 'BLANCA 4': 'Blanca', 'BLANCA 4-3': 'Blanca',
  'VALENCIA': 'Valencia', 'SAFI': 'Safi Sands', 'SAFI 2-1': 'Safi Sands', 'SAFI SANDS': 'Safi Sands', 'CELIA': 'Celia', 'CATANIA': 'Catania', 'CATANIA 1': 'Catania',
  'CATANIA 2': 'Catania', 'MARINA R1': 'Marina Residences', 'MARINA R2': 'Marina Residences', 'GREEK': 'Greek & Riva Lagoons', 'RIVA GREEK': 'Greek & Riva Lagoons',
  'RIVA LAGOONS': 'Greek & Riva Lagoons', 'SALERNO': 'Riva & Salerno', 'RIVA': 'Riva & Salerno', 'LEA': 'Lea & Faya', 'FAYA': 'Lea & Faya',
  'SKAYA': 'Skaia & Altea', 'SKAIA': 'Skaia & Altea', 'ALTIA': 'Skaia & Altea', 'ALTEA': 'Skaia & Altea', 'RIVA VIEWS': 'Riva Views', 'MARASSI BAY': 'Marassi Bay',
  'MARINA S1': 'Marina 2 & Marina West', 'MARINA S2': 'Marina Front & Marina Views', 'MARINA FRONT & VIEWS': 'Marina Front & Marina Views',
  'MARINA FRONT': 'Marina Front & Marina Views', 'MARINA VIEWS': 'Marina Front & Marina Views', 'MARINA VIEWS & FRONT': 'Marina Front & Marina Views',
  'MARINA WEST': 'Marina 2 & Marina West', 'MARINA 2': 'Marina 2 & Marina West', 'SAFI 1': 'Safi Sands', 'SAFI 2': 'Safi Sands',
  'FAYA & LEA': 'Lea & Faya', 'LEA & FAYA': 'Lea & Faya', 'SKAIA & ALTEA': 'Skaia & Altea', 'GREEK & RIVA LAGOONS': 'Greek & Riva Lagoons' };
// شركة الأمن لكل قطاع جديد (بتتحط بس لو الخانة فاضية)
const SECTOR_COMPANY = { 'Celia': 'ليدز', 'Safi Sands': 'ليدز', 'Marina Residences': 'ليدز', 'Marina 2 & Marina West': 'ليدز', 'Marina Front & Marina Views': 'ليدز' };
const DEFAULT_ITEMS = ['لوحة رقم الوحدة', 'باب غرفة السيول', 'انتركم', 'بوابة لاند سكيب حديد او خشب', 'ابليك', 'كشاف سقف', 'كشاف علوي', 'جهاز تكييف',
  'طابات تكيف النحاس', 'لوحة ري', 'لوحة كهرباء', 'دلفه سلك شباك وتراس', 'مروحه سقف', 'برجوله', 'طبق دش', 'ماتور مياه', 'خرطوم مياه', 'حنفيه',
  'غطاء غرف الري', 'غطاء غرف الصرف', 'فيشه كهرباء', 'مفتاح كهرباء', 'كشاف حربه لاند سكيب', 'كشاف عمودي صغير', 'كشاف عمودي كبير', 'كشاف صغير',
  'كشاف كوره', 'اطقم انتريه', 'مكنسة', 'مساحة', 'جردل بلاستك', 'جردل قمامه', 'سلسه حديد', 'قفل', 'كاميرات مراقبه', 'شريط ليد', 'لعب اطفال',
  'بيم باجز', 'براوز', 'فاظه كبيره', 'فاظه صغيره', 'كرسي خشب', 'كرسي بلاستك', 'سلم خشب', 'سلم حديد', 'كوره', 'شباشب', 'مشايات ارضيه', 'سجاده',
  'بوتاجاز', 'خلاط حوض', 'خلاط شور', 'ماتور نافوره', 'ماتور شلال', 'ماتور حمام سباحه', 'حوض بار استلستين', 'كشاف دفن في الرخام', 'جولف كار',
  'غطاء جولف كار', 'بطاريه للجولف كار', 'كاسيت الجولف كار', 'بيتش كار', 'دراجة هوائية', 'دراجه ناريه', 'اسكوتر كهرباء', 'جيت سكى', 'جلايد'];
const DEFAULT_COMPANIES = ['فورسيز', 'ليدز'];
const KIND = { sector: 'قطاع', item: 'صنف', company: 'شركة', empty: 'سبب مفيش متروكات' };

// ================================================================ web app

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('متابعة المتروكات')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/** شغّلها من المحرر بعد أي تحديث: بتجهز الشيت والفولدرات. */
function setup() {
  const ss = ss_();
  entriesSheet_(); patrolsSheet_(); auditsSheet_(); editsSheet_(); usersSheet_(); listsSheet_(); settingsSheet_();
  folder_('CCTV_FOLDER', CCTV_FOLDER_NAME); visitsSheet_();
  const keep = [ENTRIES_SHEET, PATROLS_SHEET, AUDITS_SHEET, EDITS_SHEET, USERS_SHEET, LISTS_SHEET, SETTINGS_SHEET];
  ss.getSheets().forEach(function (s) {
    if (keep.indexOf(s.getName()) < 0 && s.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(s);
  });
  Logger.log('الشيت جاهز: ' + ss.getUrl());
  Logger.log(needsSetup() ? 'لسه مفيش حساب للمكتب الرئيسي: افتح التطبيق واعمل أول حساب بـ SETUP_CODE.' : 'حسابات المكتب الرئيسي موجودة.');
}

function ss_() {
  let ss = null;
  try { ss = SpreadsheetApp.getActive(); } catch (e) {}
  if (ss) return ss;
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('SHEET_ID');
  if (id) return SpreadsheetApp.openById(id);
  ss = SpreadsheetApp.create('متابعة المتروكات');
  props.setProperty('SHEET_ID', ss.getId());
  return ss;
}

function folder_(key, name) {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty(key);
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) {} }
  const f = DriveApp.createFolder(name);
  props.setProperty(key, f.getId());
  return f;
}

// ================================================================ sheets

const _sheets = {};
function ensureSheet_(name, headers, init) {
  if (_sheets[name]) return _sheets[name];
  const ss = ss_();
  let sh = ss.getSheetByName(name);
  const style = function (r) { r.setFontWeight('bold').setBackground('#16233F').setFontColor('#FFFFFF'); };
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, sh.getMaxRows(), headers.length).setNumberFormat('@');
    style(sh.getRange(1, 1, 1, headers.length).setValues([headers]));
    sh.setFrozenRows(1);
    sh.setRightToLeft(true);
    if (init) init(sh);
  } else {
    const w = sh.getLastColumn();
    if (w < headers.length) style(sh.getRange(1, w + 1, 1, headers.length - w).setValues([headers.slice(w)]));
  }
  _sheets[name] = sh;
  return sh;
}
function entriesSheet_() { return ensureSheet_(ENTRIES_SHEET, E_HEADERS, function (sh) { sh.hideColumns(EC['حساب فرد الأمن'] + 1, 1); sh.hideColumns(EC['صورة (Drive ID)'] + 1, 1); }); }
function patrolsSheet_() { return ensureSheet_(PATROLS_SHEET, P_HEADERS); }
// الوحدات اللي المشرف ما قدرش يمر عليها (معلّقة) وسببها
const HOLDS_SHEET = 'وحدات معلّقة في المرور';
const H_HEADERS = ['التاريخ', 'الوحدة', 'القطاع', 'السبب', 'ملاحظات', 'بواسطة', 'الحساب', 'الدور', 'الشركة'];
const HOLD_REASONS = ['وجود المالك', 'وجود المفوض', 'الوحدة بها مستأجر'];
// «الوحدة بها تصريح عمل» اتشال (٢١/١٢): التعليقات القديمة بيه بتفضل زي ما هي وبتتعد في «أسباب قديمة»
// التعليقات القديمة كانت «وجود المالك أو المفوض» — بتتعرض زي ما هي
function holdsSheet_() { return ensureSheet_(HOLDS_SHEET, H_HEADERS); }
// تعليق متروكات وحدة اتحصرت (من «وحدات القطاع»): بيفضل شغال لحد ما حد يفكّه بإيده.
// وهي متعلّقة: بتتحسب «اتعملت» في جدول المرور، ومش بتبقى متأخرة، ومش بتتحسب على المشرف في التقييم.
const SUSP_SHEET = 'وحدات متعلّقة المتروكات';
const SU_HEADERS = ['التاريخ', 'الوحدة', 'القطاع', 'السبب', 'ملاحظات', 'بواسطة', 'الحساب', 'الدور', 'فك التعليق', 'فكّها'];
function suspSheet_() { return ensureSheet_(SUSP_SHEET, SU_HEADERS); }
/** التعليقات الشغالة: {sector|UNIT: {unit, sector, reason, note, by, at, row}} */
function suspended_() { return memo_('susp', function () {
  const out = {}, sh = suspSheet_(), last = sh.getLastRow();
  if (last < 2) return out;
  sh.getRange(2, 1, last - 1, SU_HEADERS.length).getValues().forEach(function (r, i) {
    if (String(r[8] || '').trim()) return;
    const unit = String(r[1]).trim().replace(/^'/, ''), sector = String(r[2]).trim(); if (!unit || !sector) return;
    out[sector + '|' + unit.toUpperCase()] = { unit: unit, sector: sector, reason: String(r[3]), note: String(r[4] || ''), by: String(r[5]), at: String(fmt_(r[0])).replace(/^'/, ''), row: i + 2 };
  });
  return out;
}); }
function suspendUnit(token, sector, unit, reason, note) {
  const u = auth_(token, ['add', 'admin']);
  sector = clean_(sector); mustScope_(u, sector);
  if (HOLD_REASONS.indexOf(reason) < 0) throw new Error('اختار السبب.');
  const want = String(unit || '').trim().toUpperCase();
  unit = patrolUnits_(sector).filter(function (x) { return x.toUpperCase() === want; })[0];
  if (!unit) throw new Error('الوحدة دي مفيهاش متروكات متسجلة في القطاع.');
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    forget_('susp');
    if (suspended_()[sector + '|' + want]) throw new Error('الوحدة دي متعلّقة بالفعل.');
    suspSheet_().appendRow(["'" + stamp_(new Date()), "'" + unit, sector, reason, clean_(note, 300), u.name, u.username, ROLES[u.role], '', '']);
    forget_('susp'); holdsChanged_(); countChanged_();
  } finally { lock.releaseLock(); }
  return { ok: true };
}
function releaseUnit(token, sector, unit) {
  const u = auth_(token, ['add', 'admin']);
  sector = clean_(sector); mustScope_(u, sector);
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    forget_('susp');
    const hit = suspended_()[sector + '|' + String(unit || '').trim().toUpperCase()];
    if (!hit) throw new Error('الوحدة دي مش متعلّقة.');
    suspSheet_().getRange(hit.row, 9, 1, 2).setValues([["'" + stamp_(new Date()), u.name]]);
    forget_('susp'); holdsChanged_(); countChanged_();
  } finally { lock.releaseLock(); }
  return { ok: true };
}
function auditsSheet_() { return ensureSheet_(AUDITS_SHEET, A_HEADERS); }
function editsSheet_() { return ensureSheet_(EDITS_SHEET, L_HEADERS); }
function usersSheet_() { return ensureSheet_(USERS_SHEET, U_HEADERS, function (sh) { sh.hideColumns(9, 3); }); }
function listsSheet_() {
  return ensureSheet_(LISTS_SHEET, LIST_HEADERS, function (sh) {
    const rows = DEFAULT_SECTORS.map(function (v) { return [KIND.sector, v, 'نعم', '', '', '']; })
      .concat(DEFAULT_ITEMS.map(function (v) { return [KIND.item, v, 'نعم', '', '', '']; }))
      .concat(DEFAULT_COMPANIES.map(function (v) { return [KIND.company, v, 'نعم', '', '', '']; }));
    sh.getRange(2, 1, rows.length, LIST_HEADERS.length).setValues(rows);
    sh.hideColumns(4, 2);
  });
}
function emptySheet_() { return ensureSheet_(EMPTY_SHEET, X_HEADERS); }
function visitsSheet_() { return ensureSheet_(VISITS_SHEET, V_HEADERS, function (sh) { sh.hideColumns(1, 1); sh.hideColumns(8, 1); }); }
function settingsSheet_() {
  return ensureSheet_(SETTINGS_SHEET, ['الإعداد', 'القيمة'], function (sh) { sh.getRange(2, 1, 1, 2).setValues([['أيام المرور الدوري', '7']]); });
}

function fmt_(x) { return x instanceof Date ? Utilities.formatDate(x, TZ, 'yyyy-MM-dd HH:mm') : x; }
function values_(sh, width, from) {
  const last = sh.getLastRow();
  const start = Math.max(2, from || 2);
  if (last < start) return [];
  return sh.getRange(start, 1, last - start + 1, width).getValues().map(function (r) { return r.map(fmt_); });
}

// ذاكرة داخل الطلب الواحد: كل قيمة بتتقري مرة واحدة بس (بدل مرة لكل قيد)
let _memo = {};
function memo_(k, fn) { if (!Object.prototype.hasOwnProperty.call(_memo, k)) _memo[k] = fn(); return _memo[k]; }
function forget_(k) {
  delete _memo[k];
  if (k === 'entries' || k === 'empty') delete _memo.doneUnits;
  if (k === 'entries') { delete _memo.punits; Object.keys(_memo).forEach(function (x) { if (x.indexOf('wplan|') === 0) delete _memo[x]; }); }
}

function overdueDays_() { return memo_('overdue', overdueDaysRaw_); }
function overdueDaysRaw_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('overdue');
  if (hit) return Number(hit);
  let n = 7;
  values_(settingsSheet_(), 2).forEach(function (r) { if (String(r[0]).trim() === 'أيام المرور الدوري') n = Number(r[1]) || 7; });
  cache.put('overdue', String(n), 300);
  return n;
}

// ================================================================ users & auth

function users_() { return memo_('users', usersRaw_); }
function usersRaw_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('users');
  if (hit) return JSON.parse(hit);
  const out = [];
  const sh = usersSheet_(), fix = [];
  let secComp = null;
  values_(sh, U_HEADERS.length).forEach(function (r, i) {
    if (!r[0]) return;
    if (SHIFT_LABELS.indexOf(String(r[2]).trim()) >= 0) {
      // ظابط وردية قديم: يبقى مشرف عام على قطاعات شركته، ولو شركته مالهاش قطاعات يتوقف
      secComp = secComp || lists_().sectorCompany;
      const comp = String(r[3] || '').trim();
      const secs = Object.keys(secComp).filter(function (k) { return comp && secComp[k] === comp; });
      r[11] = secs.join(' ، '); if (!secs.length) r[4] = 'لا';
      try { sh.getRange(i + 2, 12).setValue(r[11]); sh.getRange(i + 2, 5).setValue(r[4]); } catch (e) {}
    }
    if (String(r[2]).trim() !== ROLES[roleKey_(r[2])]) fix.push([i + 2, ROLES[roleKey_(r[2])]]);
    out.push({ row: i + 2, username: String(r[0]).trim().toLowerCase(), name: String(r[1]), role: roleKey_(r[2]), company: String(r[3] || ''),
      active: String(r[4]).trim() !== 'لا', lastLogin: String(r[5] || ''), created: String(r[6] || ''), email: String(r[7] || '').trim(),
      salt: String(r[8]), hash: String(r[9]), ver: Number(r[10]) || 1,
      sectors: String(r[11] || '').split(/\s*،\s*/).map(function (x) { return x.trim(); }).filter(String),
      shift: String(r[12] || '').trim() === SHIFTS.night ? 'night' : String(r[12] || '').trim() === SHIFTS.day ? 'day' : '',
      leave: (function (v) { v = v instanceof Date ? Utilities.formatDate(v, TZ, 'yyyy-MM-dd') : String(v || '').trim().replace(/^'/, ''); return v; })(r[13]) });
  });
  // الأدوار القديمة: نكتب الاسم الجديد في الشيت مرة واحدة.
  fix.forEach(function (f) { try { sh.getRange(f[0], 3).setValue(f[1]); } catch (e) {} });
  cache.put('users', JSON.stringify(out), 300);
  return out;
}
/** المشرف في إجازة النهارده؟ */
function onLeave_(u) {
  const v = String(u && u.leave || '');
  if (!v) return false;
  if (v === '*') return true;
  return /^\d{4}-\d{2}-\d{2}$/.test(v) && dayKey_(new Date()) <= v;
}
/** مين موجود في كل قطاع: {sector: {day: n, night: n}} — مشرفين الأمن الشغالين ومش في إجازة. اللي مالوش وردية بيتحسب في الاتنين. */
function coverage_() { return memo_('coverage', function () {
  const m = {};
  users_().forEach(function (u) {
    if (u.role !== 'sec_sup' || !u.active || onLeave_(u)) return;
    (u.sectors || []).forEach(function (s) {
      const c = m[s] = m[s] || { day: 0, night: 0 };
      if (u.shift !== 'night') c.day++;
      if (u.shift !== 'day') c.night++;
    });
  });
  return m;
}); }
/** وحدات الوردية في اليوم ده بعد التغطية: لو الوردية التانية مفيهاش مشرف (إجازة/مفيش)، اللي موجود بيشيل وحداتها كمان. */
function shiftPlan_(s, day, sh) {
  const p = weekPlan_(s, day)[weekPos_(day).dow], other = sh === 'day' ? 'night' : 'day';
  const cv = coverage_()[s] || { day: 0, night: 0 };
  if (!cv[sh] && cv[other]) return [];                        // الوردية دي مفيهاش حد: وحداتها راحت للتانية
  const all = cv[sh] && !cv[other] ? p[sh].concat(p[other]) : p[sh];   // هو لوحده في القطاع: ياخد الكل
  // وحدات تصاريح الأعمال ليها مرور يومي لوحده (permitUnits_)، فمتتكررش في الجدول العادي في الأيام اللي التصريح شغال فيها
  const pm = {}; permitUnits_(s, day).forEach(function (x) { pm[x.toUpperCase()] = 1; });
  return all.filter(function (x) { return !pm[String(x).toUpperCase()]; });
}
// ---------------------------------------------------------------- وحدات فيها تصاريح أعمال (مرور يومي لحد نهاية التصريح)
const PERMITS_SHEET = 'وحدات فيها تصاريح أعمال';
const PM_HEADERS = ['التاريخ', 'الوحدة', 'القطاع', 'لحد تاريخ', 'ملاحظات', 'بواسطة', 'الحساب', 'الدور', 'اتشالت', 'شالها'];
function permitsSheet_() { return ensureSheet_(PERMITS_SHEET, PM_HEADERS); }
const dstr_ = function (v) { return v instanceof Date ? Utilities.formatDate(v, TZ, 'yyyy-MM-dd') : String(v || '').trim().replace(/^'/, '').slice(0, 10); };
/** كل سطور التصاريح: [{unit, sector, from, until, note, by, at, removed, row}] */
function permitRows_() { return memo_('permits', function () {
  const sh = permitsSheet_(), last = sh.getLastRow(); if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, PM_HEADERS.length).getValues().map(function (r, i) {
    const at = String(fmt_(r[0])).replace(/^'/, '');
    return { unit: String(r[1]).trim().replace(/^'/, ''), sector: String(r[2]).trim(), from: at.slice(0, 10), until: dstr_(r[3]), note: String(r[4] || ''), by: String(r[5]), at: at,
      removed: String(fmt_(r[8]) || '').replace(/^'/, ''), row: i + 2 };
  }).map(function (x) { if (!/^\d{4}-\d{2}-\d{2}$/.test(x.until)) x.until = '9999-12-31'; return x; })   // من غير تاريخ = لحد ما يتنهي بإيد
    .filter(function (x) { return x.unit && x.sector; });
}); }
/** الوحدات اللي عليها تصريح أعمال شغال في اليوم ده (ومن وحدات المرور، يعني عليها متروكات). */
function permitUnits_(s, day) {
  return memo_('pu|' + s + '|' + day, function () {
    const live = {}; patrolUnits_(s).forEach(function (x) { live[x.toUpperCase()] = x; });
    const out = {};
    permitRows_().forEach(function (x) {
      if (x.sector !== s || x.from > day || x.until < day || (x.removed && x.removed.slice(0, 10) <= day)) return;
      const K = x.unit.toUpperCase(); if (live[K]) out[K] = live[K];
    });
    return Object.keys(out).map(function (K) { return out[K]; });
  });
}
/** الوحدة كان عليها تصريح أعمال شغال في اليوم ده؟ (لشاشة الكاميرات) */
function permitOn_(sector, unit, day) {
  const K = String(unit).toUpperCase(); day = String(day).slice(0, 10);
  return permitRows_().some(function (x) { return x.sector === sector && x.unit.toUpperCase() === K && x.from <= day && x.until >= day && !(x.removed && x.removed.slice(0, 10) <= day); });
}
/** التصاريح الشغالة النهارده في القطاع: {UNIT: {unit, until, note, by, at}} */
function activePermits_(s) {
  const today = currentShift_({}).day, out = {};
  permitRows_().forEach(function (x) {
    if (x.sector !== s || x.removed || x.until < today) return;
    out[x.unit.toUpperCase()] = { unit: x.unit, until: x.until, note: x.note, by: x.by, at: x.at, row: x.row };
  });
  return out;
}
function permitsChanged_() { try { PropertiesService.getScriptProperties().setProperty('P_VER', String(Date.now())); } catch (e) {} countChanged_(); forget_('permits'); Object.keys(_memo).forEach(function (k) { if (k.indexOf('pu|') === 0) delete _memo[k]; }); }
/** المشرف بيعلّم إن الوحدة فيها تصريح أعمال لحد تاريخ (ولو موجودة بيتعدّل التاريخ/الملاحظة). */
function setPermit(token, sector, unit, until, note) {
  const u = auth_(token, ['add', 'admin']);
  sector = clean_(sector); mustScope_(u, sector);
  // التصريح من غير تاريخ نهاية: بيفضل شغال لحد ما حد يدوس «إنهاء التصريح»
  until = '';
  const want = String(unit || '').trim().toUpperCase();
  unit = sectorUnits_(sector).filter(function (x) { return x.toUpperCase() === want; })[0] || patrolUnits_(sector).filter(function (x) { return x.toUpperCase() === want; })[0];
  if (!unit) throw new Error('الوحدة دي مش من وحدات القطاع.');
  note = clean_(note, 300);
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    forget_('permits');
    const cur = activePermits_(sector)[want], sh = permitsSheet_();
    if (cur) sh.getRange(cur.row, 5).setValue(note);
    else sh.appendRow(["'" + stamp_(new Date()), "'" + unit, sector, '', note, u.name, u.username, ROLES[u.role], '', '']);
    permitsChanged_();
  } finally { lock.releaseLock(); }
  return { ok: true };
}
function removePermit(token, sector, unit) {
  const u = auth_(token, ['add', 'admin']);
  sector = clean_(sector); mustScope_(u, sector);
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    forget_('permits');
    const cur = activePermits_(sector)[String(unit || '').trim().toUpperCase()];
    if (!cur) throw new Error('الوحدة دي مفيهاش تصريح أعمال شغال.');
    permitsSheet_().getRange(cur.row, 9, 1, 2).setValues([["'" + stamp_(new Date()), u.name]]);
    permitsChanged_();
  } finally { lock.releaseLock(); }
  return { ok: true };
}
function covSig_(s) { const c = coverage_()[s] || {}; return (c.day ? 'd' : '') + (c.night ? 'n' : ''); }
function dropCache_(k) { CacheService.getScriptCache().remove(k); forget_(k); }
function findUser_(username) {
  username = String(username || '').trim().toLowerCase();
  return users_().filter(function (u) { return u.username === username; })[0] || null;
}
function roleKey_(v) {
  v = String(v || '').trim();
  for (const k in ROLES) if (k === v || ROLES[k] === v) return k;
  return OLD_ROLES[v] || 'sec_sup';
}
function publicUser_(u) {
  return { username: u.username, name: u.name, role: u.role, roleLabel: ROLES[u.role], company: u.company, active: u.active,
    lastLogin: u.lastLogin, created: u.created, email: u.email, sectors: u.role === 'admin' ? [] : (u.sectors || []), shift: u.shift || '', leave: u.leave || '', onLeave: onLeave_(u) };
}

function hash_(salt, pw) {
  let h = String(pw);
  for (let i = 0; i < 50; i++) h = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + '|' + h, Utilities.Charset.UTF_8));
  return h;
}
function secret_() {
  const p = PropertiesService.getScriptProperties();
  let s = p.getProperty('TOKEN_SECRET');
  if (!s) { s = Utilities.getUuid() + Utilities.getUuid(); p.setProperty('TOKEN_SECRET', s); }
  return s;
}
function sign_(payload) { return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(payload, secret_())); }
function makeToken_(u) {
  const p = u.username + '|' + (Date.now() + TOKEN_DAYS * 864e5) + '|' + u.ver;
  return Utilities.base64EncodeWebSafe(p) + '.' + sign_(p);
}

/** بيرجع المستخدم أو بيرمي AUTH. need اختياري: صلاحية (أو أكتر) من PERMS، أو ['admin']. */
function auth_(token, need) {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) throw new Error('AUTH');
  let p;
  try { p = Utilities.newBlob(Utilities.base64DecodeWebSafe(parts[0])).getDataAsString(); } catch (e) { throw new Error('AUTH'); }
  if (sign_(p) !== parts[1]) throw new Error('AUTH');
  const f = p.split('|');
  if (Number(f[1]) < Date.now()) throw new Error('AUTH');
  const u = findUser_(f[0]);
  if (!u || !u.active || String(u.ver) !== f[2]) throw new Error('AUTH');
  if (need) {
    const list = [].concat(need);
    const ok = list.some(function (k) { return k === 'admin' ? u.role === 'admin' : can_(u, k); });
    if (!ok) throw new Error('مش مسموح لحسابك بالعملية دي.');
  }
  return u;
}

// ---------------------------------------------------------------- permissions & sectors

function perms_() { return memo_('perms', permsRaw_); }
function permsRaw_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('perms');
  if (hit) return JSON.parse(hit);
  let saved = null;
  values_(settingsSheet_(), 2).forEach(function (r) { if (String(r[0]).trim() === PERMS_KEY) { try { saved = JSON.parse(String(r[1])); } catch (e) {} } });
  const out = {};
  Object.keys(PERMS).forEach(function (k) {
    const list = saved && Array.isArray(saved[k]) ? saved[k] : DEFAULT_CAN[k];
    out[k] = list.filter(function (r) { return ROLES[r] && r !== 'admin'; });
  });
  // ظابط الوردية دور جديد: لو الصلاحيات محفوظة قبل ما يتضاف، ياخد المرور وعرض وحدات القطاع مرة واحدة
  if (saved && !saved.__so) ['patrol', 'mine'].forEach(function (k) { if (out[k].indexOf('shift_officer') < 0) out[k].push('shift_officer'); });
  cache.put('perms', JSON.stringify(out), 300);
  return out;
}
/** المكتب الرئيسي معاه كل الصلاحيات دايمًا. */
function can_(u, k) { return u.role === 'admin' || (perms_()[k] || []).indexOf(u.role) >= 0; }

/** القطاعات المسموحة للمستخدم، أو null = كل القطاعات. */
function scope_(u) {
  if (u.role === 'admin') return null;
  return !u.sectors || !u.sectors.length ? null : u.sectors;
}
function inScope_(u, sector) { const s = scope_(u); return !s || s.indexOf(String(sector)) >= 0; }
function scopedEntries_(u) { return entries_().filter(function (e) { return inScope_(u, e.sector); }); }
function mustScope_(u, sector) { if (!inScope_(u, sector)) throw new Error('القطاع ده مش ضمن القطاعات بتاعتك.'); }

function savePerms(token, map) {
  auth_(token, ['admin']);
  const out = {};
  Object.keys(PERMS).forEach(function (k) {
    out[k] = (map && Array.isArray(map[k]) ? map[k] : []).filter(function (r) { return ROLES[r] && r !== 'admin'; });
  });
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const sh = settingsSheet_();
    let r = -1;
    values_(sh, 1).forEach(function (x, i) { if (String(x[0]).trim() === PERMS_KEY) r = i + 2; });
    out.__so = 1;
    if (r > 0) sh.getRange(r, 2).setValue(JSON.stringify(out)); else sh.appendRow([PERMS_KEY, JSON.stringify(out)]);
    dropCache_('perms');
  } finally { lock.releaseLock(); }
  return adminData(token);
}

function lists_() { return memo_('lists', listsRaw_); }
function listsRaw_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('lists');
  if (hit) return JSON.parse(hit);
  const out = { sectors: [], items: [], companies: [], emptyReasons: [], all: [], sectorCompany: {} };
  values_(listsSheet_(), LIST_HEADERS.length).forEach(function (r, i) {
    const kind = String(r[0]).trim(), val = String(r[1]).trim(), on = String(r[2]).trim() !== 'لا';
    if (!val) return;
    const k = kind === KIND.sector ? 'sector' : kind === KIND.company ? 'company' : kind === KIND.empty ? 'empty' : 'item';
    const comp = k === 'sector' ? String(r[5] || '').trim() : '';
    out.all.push({ kind: k, value: val, active: on, hasPhoto: !!String(r[3] || '').trim(), row: i + 2, company: comp });
    if (comp) out.sectorCompany[val] = comp;
    if (on) out[k === 'sector' ? 'sectors' : k === 'company' ? 'companies' : k === 'empty' ? 'emptyReasons' : 'items'].push(val);
  });
  cache.put('lists', JSON.stringify(out), 300);
  return out;
}

// المراجعة اتلغت (تسجيل المشرف هو الاعتماد): أي قيد قديم لسه «قيد المراجعة» بيتعتمد مرة واحدة ويدخل المرور الدوري.
function autoApprove_() {
  const p = PropertiesService.getScriptProperties();
  if (p.getProperty('AUTO_APPROVED_V1')) return;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return;
  try {
    if (p.getProperty('AUTO_APPROVED_V1')) return;
    const sh = entriesSheet_(), last = sh.getLastRow();
    if (last >= 2) {
      const n = last - 1, rows = values_(sh, E_HEADERS.length), now = "'" + stamp_(new Date());
      const cols = ['حالة المشرف', 'المشرف', 'تاريخ المراجعة', 'حالة المطابقة', 'تاريخ المطابقة'], data = {};
      cols.forEach(function (h) { data[h] = sh.getRange(2, EC[h] + 1, n, 1).getValues(); });
      let changed = 0;
      for (let i = 0; i < n; i++) {
        if (!rows[i] || !liveRow_(rows[i])) continue;
        const st = String(data['حالة المشرف'][i][0] || '').trim();
        if (st && st !== SUP.pending) continue;
        data['حالة المشرف'][i][0] = SUP.approved; data['المشرف'][i][0] = 'اعتماد تلقائي'; data['تاريخ المراجعة'][i][0] = now;
        data['حالة المطابقة'][i][0] = HO.done; data['تاريخ المطابقة'][i][0] = now; changed++;
      }
      if (changed) cols.forEach(function (h) { sh.getRange(2, EC[h] + 1, n, 1).setValues(data[h]); });
    }
    entriesChanged_(); p.setProperty('AUTO_APPROVED_V1', '1');
  } finally { lock.releaseLock(); }
}

// صور البنود اتلغت: فولدر الصور بيتنقل للسلة (يرجع منها لحد ٣٠ يوم) والعمود بيتفضّى، مرة واحدة.
function dropPhotos_() {
  const p = PropertiesService.getScriptProperties();
  if (p.getProperty('PHOTOS_DROPPED_V1')) return;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return;
  try {
    if (p.getProperty('PHOTOS_DROPPED_V1')) return;
    const id = p.getProperty('PHOTOS_FOLDER');
    if (id) { try { DriveApp.getFolderById(id).setTrashed(true); } catch (e) {} p.deleteProperty('PHOTOS_FOLDER'); }
    const sh = entriesSheet_(), n = sh.getLastRow() - 1;
    if (n > 0) sh.getRange(2, EC['صورة (Drive ID)'] + 1, n, 1).clearContent();
    entriesChanged_(); p.setProperty('PHOTOS_DROPPED_V1', '1');
  } finally { lock.releaseLock(); }
}

function boot_(u) {
  autoApprove_();
  dropPhotos_();
  migrateSectors_();
  migrateSectorsV3_();
  const l = lists_();
  const can = {};
  Object.keys(PERMS).forEach(function (k) { can[k] = can_(u, k); });
  return { me: publicUser_(u), can: can, sectors: l.sectors.filter(function (s) { return inScope_(u, s); }), items: l.items, companies: l.companies,
    overdueDays: overdueDays_(), sup: SUP, ho: HO, ratings: RATINGS, emptyReasons: emptyReasons_() };
}

/** أسباب «مفيش متروكات» (الإدارة بتضيف وتوقف من شاشة القوايم). لو القايمة لسه ما اتعملتش: الأسباب الأساسية. */
function emptyReasons_() {
  const l = lists_();
  return l.all.some(function (x) { return x.kind === 'empty'; }) ? l.emptyReasons.slice() : EMPTY_REASONS.slice();
}
/** أول مرة: الأسباب الأساسية بتتحط في شيت القوايم علشان تظهر في الإدارة وتتعدّل. */
function seedEmptyReasons_() {
  if (lists_().all.some(function (x) { return x.kind === 'empty'; })) return;
  const sh = listsSheet_();
  EMPTY_REASONS.forEach(function (v) { sh.appendRow([KIND.empty, v, 'نعم', '', '', '']); });
  dropCache_('lists');
}

// ================================================================ قايمة الوحدات (ملف Units.gs)

function sectorUnits_(sector) {
  if (typeof UNITS_BY_SECTOR === 'undefined') return [];
  if (UNITS_BY_SECTOR[sector]) return UNITS_BY_SECTOR[sector];
  const a = sectorAlias_()[sector];   // قطاع اسمه اتغيّر من الإدارة: وحداته من الاسم القديم
  return (a && UNITS_BY_SECTOR[a]) || [];
}
function sectorAlias_() { return memo_('secAlias', function () { try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('SEC_ALIAS') || '{}'); } catch (e) { return {}; } }); }
function unitsFor(token, sector) {
  const u = auth_(token);
  mustScope_(u, sector);
  return sectorUnits_(sector);
}

// نقل القطاعات القديمة للجديدة (مرة واحدة)
function migrateSectors_() {
  const p = PropertiesService.getScriptProperties();
  if (p.getProperty('SECTORS_V2')) return;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return;
  try {
    if (p.getProperty('SECTORS_V2')) return;
    const to = function (v) { const k = String(v || '').trim(); return OLD_SECTORS[k.toUpperCase()] || k; };
    const fixCol = function (sh, col) {
      const n = sh.getLastRow() - 1; if (n < 1) return;
      const r = sh.getRange(2, col, n, 1), v = r.getValues(); let ch = 0;
      v.forEach(function (x) { const y = to(x[0]); if (y !== String(x[0])) { x[0] = y; ch++; } });
      if (ch) r.setValues(v);
    };
    fixCol(entriesSheet_(), EC['القطاع'] + 1); fixCol(patrolsSheet_(), 3); fixCol(auditsSheet_(), 4); fixCol(visitsSheet_(), 4);
    const us = usersSheet_(), un = us.getLastRow() - 1;
    if (un > 0) {
      const r = us.getRange(2, 12, un, 1), v = r.getValues();
      v.forEach(function (x) { const list = String(x[0] || '').split(/\s*،\s*/).filter(String).map(to); x[0] = list.filter(function (s, i) { return list.indexOf(s) === i; }).join(' ، '); });
      r.setValues(v);
    }
    // القوايم: القطاعات القديمة تتوقف، والجديدة تتضاف
    const ls = listsSheet_(), have = {};
    values_(ls, LIST_HEADERS.length).forEach(function (r, i) {
      if (String(r[0]).trim() !== KIND.sector) return;
      const v = String(r[1]).trim(); have[v] = 1;
      if (DEFAULT_SECTORS.indexOf(v) < 0 && OLD_SECTORS[v.toUpperCase()]) ls.getRange(i + 2, 3).setValue('لا');
    });
    DEFAULT_SECTORS.forEach(function (v) { if (!have[v]) ls.appendRow([KIND.sector, v, 'نعم', '', '', '']); });
    dropCache_('lists'); dropCache_('users');
    entriesChanged_(); p.setProperty('SECTORS_V2', '1');
  } finally { lock.releaseLock(); }
}

// اسم الوحدة القديم (رقم بس، أو G1/11NAVY، أو 11DM.G1 ...) ← اسمها في قايمة الوحدات. لو مفيش تطابق واحد أكيد بيرجع null.
function canonUnit_(sector, raw) {
  const list = sectorUnits_(sector); if (!list.length) return null;
  let s = String(raw == null ? '' : raw).trim(); if (!s) return null;
  s = s.replace(/[٠-٩]/g, function (d) { return String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)); }).replace(/¹/g, '1');
  if (/^\d+\.0$/.test(s)) s = s.slice(0, -2);
  const up = function (x) { return String(x).toUpperCase(); };
  const exact = list.filter(function (u) { return up(u) === up(s); });
  if (exact.length === 1) return exact[0];
  const clean = up(s).replace(/[؀-ۿ]+/g, ' ').replace(/^[.\s]+|[.\s]+$/g, '').trim();
  const ends = function (t, tail) { return t.slice(-tail.length) === tail; };
  let m, c = [];
  if ((m = clean.match(/^(\d+)$/))) {                                         // 28  ← Vectoria P1 V-V-28
    const re = new RegExp('[- ]' + m[1] + '$'); c = list.filter(function (u) { return re.test(u); });
  } else if ((m = clean.match(/^G\s*(\d+)[\s\/\\.]*(\d+)\s*([A-Z]{3})/))) {     // G1/11NAVY ← Marina-Front-11-Navy-G-1
    const key = '-' + m[2] + '-' + m[3], tail = '-G-' + m[1];
    c = list.filter(function (u) { const t = up(u); return t.indexOf(key) >= 0 && ends(t, tail); });
  } else if ((m = clean.match(/^(\d+)\s*([A-Z]{3})[A-Z]*\s*(G|\d+)[\s\-\/\\.]*(\d+)$/))) { // 1TEAL 1-1 ← Marina-Front-1-Teal-1-1
    const key = '-' + m[1] + '-' + m[2], tail = '-' + m[3] + '-' + m[4];
    c = list.filter(function (u) { const t = up(u); return t.indexOf(key) >= 0 && ends(t, tail); });
  } else if ((m = clean.match(/^(\d+[A-Z]+?)[.\-]?(G|\d+)[.\-]?(\d+)$/))) {      // 11DM.G1 ← Marina Residences-11DM-G-1
    const tail = '-' + m[1] + '-' + m[2] + '-' + m[3];
    c = list.filter(function (u) { return ends(up(u), tail); });
  }
  return c.length === 1 ? c[0] : null;
}
// القطاع + الوحدة الصح: الأول في نفس القطاع، ولو مش موجودة فيه ندوّر في كل القطاعات (لو لقيناها في قطاع واحد بس)
function placeUnit_(sector, unit) {
  const here = canonUnit_(sector, unit);
  if (here) return { sector: sector, unit: here };
  if (/^\s*[\d٠-٩]+(\.0)?\s*$/.test(String(unit))) return { sector: sector, unit: String(unit).replace(/\.0$/, '') };
  const hits = [];
  DEFAULT_SECTORS.forEach(function (s) { if (s === sector) return; const u = canonUnit_(s, unit); if (u) hits.push({ sector: s, unit: u }); });
  return hits.length === 1 ? hits[0] : { sector: sector, unit: String(unit) };
}

// القطاعات القديمة بتتمسح من القوايم، وكل اللي اتسجل عليها بيتنقل للقطاع الجديد ووحدته من القايمة (مرة واحدة)
function migrateSectorsV3_() {
  const p = PropertiesService.getScriptProperties();
  if (p.getProperty('SECTORS_V3')) return;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) return;
  try {
    if (p.getProperty('SECTORS_V3')) return;
    const byUpper = {}; DEFAULT_SECTORS.forEach(function (s) { byUpper[s.toUpperCase()] = s; });
    const to = function (v) { const k = String(v || '').trim(), K = k.toUpperCase(); return byUpper[K] || OLD_SECTORS[K] || k; };
    let moved = 0, fixed = 0;
    // uCol و sCol بيبدأوا من 1
    const fix = function (sh, uCol, sCol) {
      const n = sh.getLastRow() - 1; if (n < 1) return;
      const w = Math.max(uCol, sCol), r = sh.getRange(2, 1, n, w), v = r.getValues();
      const uOut = [], sOut = []; let ch = false;
      v.forEach(function (x) {
        const s0 = String(x[sCol - 1] || '').trim(), u0 = x[uCol - 1];
        let s = to(s0), u = u0;
        if (String(u0).trim() !== '') { const pl = placeUnit_(s, u0); if (pl.unit !== String(u0)) fixed++; s = pl.sector; u = pl.unit; }
        if (s !== s0) moved++;
        if (s !== s0 || u !== u0) ch = true;
        uOut.push([u]); sOut.push([s]);
      });
      if (!ch) return;
      sh.getRange(2, uCol, n, 1).setNumberFormat('@').setValues(uOut);
      sh.getRange(2, sCol, n, 1).setValues(sOut);
    };
    fix(entriesSheet_(), EC['رقم الوحدة'] + 1, EC['القطاع'] + 1);
    fix(patrolsSheet_(), 2, 3); fix(auditsSheet_(), 5, 4); fix(visitsSheet_(), 3, 4);
    // قطاعات المستخدمين: الأسماء الجديدة، + أي قطاع اتنقلت له وحدات سجّلها المشرف (علشان تفضل ظاهرة عنده في «وحداتي»)
    const owned = {};
    const es = entriesSheet_(), en = es.getLastRow() - 1;
    if (en > 0) es.getRange(2, 1, en, E_HEADERS.length).getValues().forEach(function (r) {
      const acc = String(r[EC['حساب فرد الأمن']] || '').trim().toLowerCase(), s = String(r[EC['القطاع']] || '').trim();
      if (acc && s) (owned[acc] = owned[acc] || {})[s] = 1;
    });
    const us = usersSheet_(), un = us.getLastRow() - 1;
    if (un > 0) {
      const r = us.getRange(2, 1, un, 12), v = r.getValues(), out = [];
      v.forEach(function (x) {
        let list = String(x[11] || '').split(/\s*،\s*/).filter(String).map(to);
        if (list.length) list = list.concat(Object.keys(owned[String(x[0]).trim().toLowerCase()] || {}));
        out.push([list.filter(function (s, i) { return list.indexOf(s) === i; }).join(' ، ')]);
      });
      us.getRange(2, 12, un, 1).setValues(out);
    }
    // القوايم: أي قطاع مش من الجديد يتمسح، والجديد يتأكد إنه موجود ونشط وليه شركة
    const ls = listsSheet_(), rows = values_(ls, LIST_HEADERS.length), have = {}, del = [];
    rows.forEach(function (r, i) {
      if (String(r[0]).trim() !== KIND.sector) return;
      const v = String(r[1]).trim();
      if (DEFAULT_SECTORS.indexOf(v) < 0 || have[v]) { del.push(i + 2); return; }
      have[v] = i + 2;
    });
    del.reverse().forEach(function (row) { ls.deleteRow(row); });
    const rows2 = values_(ls, LIST_HEADERS.length);
    rows2.forEach(function (r, i) {
      if (String(r[0]).trim() !== KIND.sector) return;
      const v = String(r[1]).trim();
      if (String(r[2]).trim() === 'لا') ls.getRange(i + 2, 3).setValue('نعم');
      if (!String(r[5] || '').trim()) ls.getRange(i + 2, 6).setValue(SECTOR_COMPANY[v] || 'فورسيز');
    });
    DEFAULT_SECTORS.forEach(function (v) { if (!have[v]) ls.appendRow([KIND.sector, v, 'نعم', '', '', SECTOR_COMPANY[v] || 'فورسيز']); });
    editsSheet_().appendRow(["'" + stamp_(new Date()), 'system', '—', 'نقل القطاعات القديمة', del.length + ' قطاع قديم اتمسح',
      moved + ' سجل اتنقل لقطاع جديد · ' + fixed + ' وحدة اتظبط اسمها على القايمة']);
    dropCache_('lists'); dropCache_('users'); forget_('entries');
    entriesChanged_(); p.setProperty('SECTORS_V3', '1');
  } finally { lock.releaseLock(); }
}

// ---------------------------------------------------------------- login

function needsSetup() { return !users_().some(function (u) { return u.role === 'admin' && u.active; }); }

function setupAdmin(code, username, name, password, email) {
  if (SETUP_CODE === 'CHANGE-ME') throw new Error('غيّر SETUP_CODE في أول ملف Code.gs واعمل Deploy بنسخة جديدة الأول.');
  if (String(code || '').trim() !== SETUP_CODE) throw new Error('كود التفعيل غلط.');
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    if (!needsSetup()) throw new Error('حساب المكتب الرئيسي معمول قبل كده. سجّل دخول.');
    writeUser_({ username: username, name: name, role: 'admin', active: true, password: password, email: email }, true);
  } finally { lock.releaseLock(); }
  return login(username, password);
}

/** كلمة السر زي ما المشرف بيكتبها: من غير مسافات في الأول/الآخر، والأرقام العربي (٠١٢) بتتحول إنجليزي. */
function normPw_(p) { return String(p || '').trim().replace(/[٠-٩]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(d); }).replace(/[۰-۹]/g, function (d) { return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d); }); }
function login(username, password) {
  username = normPw_(username).toLowerCase();
  const cache = CacheService.getScriptCache(), key = 'fail:' + username;
  const fails = Number(cache.get(key)) || 0;
  if (fails >= 5) throw new Error('محاولات كتير غلط. استنى ١٠ دقايق وجرّب تاني.');
  const u = findUser_(username);
  // بنجرّب كلمة السر زي ما اتكتبت، وبعد تنضيفها (مسافة زيادة من الكيبورد أو أرقام عربي)
  const okPw = u && [String(password || ''), normPw_(password)].some(function (p) { return hash_(u.salt, p) === u.hash; });
  if (!u || !u.active || !okPw) {
    cache.put(key, String(fails + 1), 600);
    throw new Error(u && !u.active ? 'الحساب ده متوقف. كلّم المكتب الرئيسي.' : 'اسم المستخدم أو كلمة السر غلط.');
  }
  cache.remove(key);
  try { usersSheet_().getRange(u.row, 6).setValue(stamp_(new Date())); dropCache_('users'); } catch (e) {}
  const out = boot_(u); out.token = makeToken_(u);
  return out;
}

function whoami(token) { return boot_(auth_(token)); }

function changeMyPassword(token, oldPw, newPw) {
  const u = auth_(token);
  if (hash_(u.salt, oldPw) !== u.hash) throw new Error('كلمة السر الحالية غلط.');
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try { writeUser_({ username: u.username, name: u.name, role: u.role, company: u.company, active: true, password: newPw, email: u.email, sectors: u.sectors }, false); }
  finally { lock.releaseLock(); }
  return makeToken_(findUser_(u.username));
}

// ---------------------------------------------------------------- admin: users, lists, settings

function adminData(token) {
  auth_(token, ['admin']);
  seedEmptyReasons_();
  const l = lists_();
  return { users: users_().map(publicUser_), roles: ROLES, lists: l.all.map(function (x) { const o = Object.assign({}, x); delete o.row; return o; }),
    companies: l.companies, sectorCompany: l.sectorCompany, sectors: l.all.filter(function (x) { return x.kind === 'sector'; }).map(function (x) { return x.value; }),
    overdueDays: overdueDays_(), perms: perms_(), permLabels: PERMS,
    patrol: l.sectors.map(function (s) { return Object.assign({ mode: patrolMode_(s), cctv: cctvMode_(s) }, sectorProgress_(s)); }), patrolModes: PATROL_MODES, shifts: SHIFTS,
    itemUsage: itemUsage_() };
}

function saveUser(token, d) {
  const me = auth_(token, ['admin']);
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const target = findUser_(d.username);
    if (!d.isNew && target && target.role === 'admin' && (roleKey_(d.role) !== 'admin' || d.active === false)) lastAdminGuard_(target);
    writeUser_(d, !!d.isNew);
  } finally { lock.releaseLock(); }
  return adminData(token);
}

function deleteUser(token, username) {
  const me = auth_(token, ['admin']);
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const t = findUser_(username);
    if (!t) throw new Error('المستخدم مش موجود.');
    if (t.username === me.username) throw new Error('مينفعش تمسح حسابك.');
    if (t.role === 'admin') lastAdminGuard_(t);
    usersSheet_().deleteRow(t.row);
    dropCache_('users');
  } finally { lock.releaseLock(); }
  return adminData(token);
}

function lastAdminGuard_(target) {
  const others = users_().filter(function (u) { return u.role === 'admin' && u.active && u.username !== target.username; });
  if (!others.length) throw new Error('لازم يفضل حساب واحد على الأقل للمكتب الرئيسي شغال.');
}

function writeUser_(d, isNew) {
  const username = String(d.username || '').trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,30}$/.test(username)) throw new Error('اسم المستخدم لازم يكون ٣ حروف على الأقل، إنجليزي صغير أو أرقام (مثال: ahmed.g1).');
  const name = clean_(d.name) || username;
  const role = roleKey_(d.role);
  const active = d.active !== false;
  const company = '';
  const email = String(d.email || '').trim().toLowerCase();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('الإيميل مش مظبوط.');
  const existing = findUser_(username);
  if (isNew && existing) throw new Error('اسم المستخدم ده موجود قبل كده.');
  if (!isNew && !existing) throw new Error('المستخدم مش موجود.');
  const pw = normPw_(d.password);
  if (pw) CacheService.getScriptCache().remove('fail:' + String(d.username || '').trim().toLowerCase());   // كلمة سر جديدة = نفك أي قفل من المحاولات الغلط
  if ((isNew || pw) && pw.length < 6) throw new Error('كلمة السر لازم تبقى ٦ حروف أو أرقام على الأقل.');
  const known = lists_().all.filter(function (x) { return x.kind === 'sector'; }).map(function (x) { return x.value; });
  let sectors = d.sectors === undefined && existing ? existing.sectors : (Array.isArray(d.sectors) ? d.sectors : []);
  sectors = role === 'admin' ? [] : sectors.map(function (x) { return String(x).trim(); }).filter(function (x, i, a) { return known.indexOf(x) >= 0 && a.indexOf(x) === i; });
  let salt = existing ? existing.salt : '', hash = existing ? existing.hash : '', ver = existing ? existing.ver : 1;
  if (pw) { salt = Utilities.getUuid(); hash = hash_(salt, pw); if (existing) ver++; }
  if (existing && existing.active && !active) ver++;
  if (existing && existing.role !== role) ver++;
  const row = [username, name, ROLES[role], company, active ? 'نعم' : 'لا', existing ? existing.lastLogin : '', existing ? existing.created : stamp_(new Date()),
    d.email === undefined && existing ? existing.email : email, salt, hash, String(ver), sectors.join(' ، '),
    SHIFTS[d.shift === undefined && existing ? existing.shift : d.shift] || '',
    // إجازة: '' = شغال · '*' = إجازة مفتوحة · تاريخ = إجازة لحد اليوم ده (وبعده بيرجع لوحده)
    d.leave === undefined && existing ? existing.leave : (d.leave === '*' ? '*' : /^\d{4}-\d{2}-\d{2}$/.test(String(d.leave || '')) ? "'" + d.leave : '')];
  const sh = usersSheet_();
  if (existing) sh.getRange(existing.row, 1, 1, row.length).setValues([row]); else sh.appendRow(row);
  dropCache_('users');
}

function saveListValue(token, kind, value, active) {
  auth_(token, ['admin']);
  value = clean_(value);
  if (!value) throw new Error('اكتب القيمة.');
  if (!KIND[kind]) throw new Error('قائمة غير صحيحة.');
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const sh = listsSheet_();
    const hit = lists_().all.filter(function (x) { return x.kind === kind && x.value === value; })[0];
    if (hit && kind === 'empty' && active === false && hit.active && lists_().all.filter(function (x) { return x.kind === 'empty' && x.active; }).length <= 1) throw new Error('لازم يفضل سبب واحد على الأقل.');
    if (hit) sh.getRange(hit.row, 3).setValue(active === false ? 'لا' : 'نعم');
    else sh.appendRow([KIND[kind], value, 'نعم', '', '', '']);
    dropCache_('lists');
  } finally { lock.releaseLock(); }
  return adminData(token);
}

/** تعديل اسم صنف: بيتغيّر في القايمة وفي كل القيود والمرور الدوري اللي عليه، ويتسجل في سجل التعديلات. */
function renameItem(token, from, to) {
  const u = auth_(token, ['admin']);
  from = clean_(from); to = clean_(to);
  if (!to) throw new Error('اكتب الاسم الجديد.');
  if (from === to) return adminData(token);
  const lock = LockService.getScriptLock(); lock.waitLock(LOCK_WAIT);
  try {
    const all = lists_().all, hit = all.filter(function (x) { return x.kind === 'item' && x.value === from; })[0];
    if (!hit) throw new Error('الصنف ده مش موجود.');
    if (all.some(function (x) { return x.kind === 'item' && x.value === to; })) throw new Error('فيه صنف بالاسم ده بالفعل.');
    listsSheet_().getRange(hit.row, 2).setValue(to);
    let n = 0;
    const fix = function (sh, col) {
      const k = sh.getLastRow() - 1; if (k < 1) return;
      const r = sh.getRange(2, col, k, 1), v = r.getValues(); let ch = false;
      v.forEach(function (x) { if (String(x[0]).trim() === from) { x[0] = to; ch = true; if (sh === es) n++; } });
      if (ch) r.setValues(v);
    };
    const es = entriesSheet_();
    fix(es, EC['الصنف'] + 1); fix(patrolsSheet_(), 4); entriesChanged_();
    editsSheet_().appendRow(["'" + stamp_(new Date()), u.username, '—', 'تعديل اسم صنف', from, to + ' (' + n + ' قيد)']);
    dropCache_('lists'); forget_('entries');
  } finally { lock.releaseLock(); }
  return adminData(token);
}
/** تعديل اسم قطاع: بيتغيّر في القايمة وفي كل الشيتات (القيود والمرور والزيارات والتدقيق والتعليق) وحسابات المستخدمين وإعدادات المرور. */
function renameSector(token, from, to) {
  const u = auth_(token, ['admin']);
  from = clean_(from); to = clean_(to);
  if (!to) throw new Error('اكتب الاسم الجديد.');
  if (from === to) return adminData(token);
  const lock = LockService.getScriptLock(); lock.waitLock(LOCK_WAIT);
  try {
    const all = lists_().all, hit = all.filter(function (x) { return x.kind === 'sector' && x.value === from; })[0];
    if (!hit) throw new Error('القطاع ده مش موجود.');
    if (all.some(function (x) { return x.kind === 'sector' && x.value === to; })) throw new Error('فيه قطاع بالاسم ده بالفعل.');
    listsSheet_().getRange(hit.row, 2).setValue(to);
    let n = 0;
    const fix = function (sh, col) {
      const k = sh.getLastRow() - 1; if (k < 1) return 0;
      return sh.getRange(2, col, k, 1).createTextFinder(from).matchEntireCell(true).matchCase(true).replaceAllWith(to);
    };
    n = fix(entriesSheet_(), EC['القطاع'] + 1);
    fix(patrolsSheet_(), 3); fix(auditsSheet_(), 4); fix(emptySheet_(), 1); fix(visitsSheet_(), 4); fix(holdsSheet_(), 3); fix(fbSheet_(), 4);
    // حسابات المستخدمين
    const us = usersSheet_(), uc = U_HEADERS.indexOf('القطاعات') + 1, k = us.getLastRow() - 1;
    if (k > 0) {
      const r = us.getRange(2, uc, k, 1), v = r.getValues(); let ch = false;
      v.forEach(function (x) { const l = String(x[0] || '').split(/\s*،\s*/).map(function (s) { return s.trim(); }); const i = l.indexOf(from); if (i >= 0) { l[i] = to; x[0] = l.join(' ، '); ch = true; } });
      if (ch) { r.setValues(v); dropCache_('users'); forget_('users'); }
    }
    // إعدادات المرور والكاميرا حسب القطاع
    const ss = settingsSheet_(), sv = values_(ss, 2);
    sv.forEach(function (row, i) {
      if (String(row[0]).trim() !== PATROL_KEY && String(row[0]).trim() !== CCTV_KEY) return;
      try { const m = JSON.parse(String(row[1])); if (m && from in m) { m[to] = m[from]; delete m[from]; ss.getRange(i + 2, 2).setValue(JSON.stringify(m)); } } catch (e) {}
    });
    const p = PropertiesService.getScriptProperties();
    ['SEC_DONE|', 'SEC_OPEN|', 'PSTART|'].forEach(function (pre) { const v = p.getProperty(pre + from); if (v !== null) { p.setProperty(pre + to, v); p.deleteProperty(pre + from); } });
    const al = sectorAlias_(); al[to] = al[from] || from; delete al[from]; p.setProperty('SEC_ALIAS', JSON.stringify(al));
    editsSheet_().appendRow(["'" + stamp_(new Date()), u.username, '—', 'تعديل اسم قطاع', from, to + ' (' + n + ' قيد)']);
    dropCache_('lists'); dropCache_('perms'); forget_('entries'); forget_('secAlias'); entriesChanged_();
  } finally { lock.releaseLock(); }
  return adminData(token);
}
/** مسح قطاع من القايمة: بيترفض لو عليه قيود أو مستخدمين (أوقفه بدل المسح). */
function deleteSector(token, value) {
  const u = auth_(token, ['admin']);
  value = clean_(value);
  const lock = LockService.getScriptLock(); lock.waitLock(LOCK_WAIT);
  try {
    const hit = lists_().all.filter(function (x) { return x.kind === 'sector' && x.value === value; })[0];
    if (!hit) throw new Error('القطاع ده مش موجود.');
    const n = entries_().filter(function (e) { return e.sector === value; }).length;
    const us = users_().filter(function (x) { return (x.sectors || []).indexOf(value) >= 0; }).map(function (x) { return x.name; });
    if (n || us.length) throw new Error('القطاع ده عليه ' + (n ? n + ' قيد' : '') + (n && us.length ? ' و' : '') + (us.length ? 'مستخدمين: ' + us.join('، ') : '') + '. استخدم «إيقاف» بدل المسح، أو شيله من المستخدمين الأول.');
    listsSheet_().deleteRow(hit.row);
    editsSheet_().appendRow(["'" + stamp_(new Date()), u.username, '—', 'مسح قطاع من القايمة', value, '']);
    dropCache_('lists');
  } finally { lock.releaseLock(); }
  return adminData(token);
}
/** مسح صنف من القايمة. القيود القديمة بتفضل باسمها زي ما هي. */
function deleteItem(token, value) {
  const u = auth_(token, ['admin']);
  value = clean_(value);
  const lock = LockService.getScriptLock(); lock.waitLock(LOCK_WAIT);
  try {
    const hit = lists_().all.filter(function (x) { return x.kind === 'item' && x.value === value; })[0];
    if (!hit) throw new Error('الصنف ده مش موجود.');
    listsSheet_().deleteRow(hit.row);
    editsSheet_().appendRow(["'" + stamp_(new Date()), u.username, '—', 'مسح صنف من القايمة', value, '']);
    dropCache_('lists');
  } finally { lock.releaseLock(); }
  return adminData(token);
}
/** مسح سبب من أسباب «مفيش متروكات». الوحدات اللي متعلّمة بيه بتفضل بسببها زي ما هي. */
function deleteEmptyReason(token, value) {
  const u = auth_(token, ['admin']);
  value = clean_(value);
  const lock = LockService.getScriptLock(); lock.waitLock(LOCK_WAIT);
  try {
    const hit = lists_().all.filter(function (x) { return x.kind === 'empty' && x.value === value; })[0];
    if (!hit) throw new Error('السبب ده مش موجود.');
    if (lists_().all.filter(function (x) { return x.kind === 'empty' && x.active; }).length <= 1 && hit.active) throw new Error('لازم يفضل سبب واحد على الأقل.');
    listsSheet_().deleteRow(hit.row);
    editsSheet_().appendRow(["'" + stamp_(new Date()), u.username, '—', 'مسح سبب «مفيش متروكات» من القايمة', value, '']);
    dropCache_('lists');
  } finally { lock.releaseLock(); }
  return adminData(token);
}
/** عدد القيود اللي على كل صنف (علشان الإدارة تعرف قبل المسح أو التعديل). */
function itemUsage_() {
  const m = {};
  entries_().forEach(function (e) { m[e.item] = (m[e.item] || 0) + 1; });
  return m;
}

/** الشركة المسؤولة عن القطاع (ظابط الوردية بيشوف قطاعات شركته). */
function saveSectorCompany(token, sector, company) {
  auth_(token, ['admin']);
  const l = lists_();
  company = clean_(company);
  if (company && l.companies.indexOf(company) < 0) throw new Error('اختار شركة من القايمة.');
  const hit = l.all.filter(function (x) { return x.kind === 'sector' && x.value === sector; })[0];
  if (!hit) throw new Error('القطاع ده مش موجود.');
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try { listsSheet_().getRange(hit.row, 6).setValue(company); dropCache_('lists'); } finally { lock.releaseLock(); }
  return adminData(token);
}

function saveOverdueDays(token, days) {
  auth_(token, ['admin']);
  days = Math.round(Number(days));
  if (!(days >= 1 && days <= 90)) throw new Error('اكتب عدد أيام من ١ لـ ٩٠.');
  const sh = settingsSheet_();
  let r = -1;
  values_(sh, 1).forEach(function (x, i) { if (String(x[0]).trim() === 'أيام المرور الدوري') r = i + 2; });
  if (r > 0) sh.getRange(r, 2).setValue(String(days)); else sh.appendRow(['أيام المرور الدوري', String(days)]);
  dropCache_('overdue');
  return adminData(token);
}


// ================================================================ entries

function rowToEntry_(r, row) {
  return {
    row: row, id: String(r[EC['رقم القيد']]), unit: String(r[EC['رقم الوحدة']]), sector: String(r[EC['القطاع']]), item: String(r[EC['الصنف']]),
    qty: Number(r[EC['الكمية']]) || 0, notes: String(r[EC['ملاحظات فرد الأمن']] || ''),
    guardName: String(r[EC['فرد الأمن']]), guardUser: String(r[EC['حساب فرد الأمن']] || ''), guardDate: String(r[EC['تاريخ الحصر']] || ''),
    supStatus: String(r[EC['حالة المشرف']] || SUP.pending), supName: String(r[EC['المشرف']] || ''), supDate: String(r[EC['تاريخ المراجعة']] || ''),
    hoStatus: String(r[EC['حالة المطابقة']] || HO.waiting), hoDate: String(r[EC['تاريخ المطابقة']] || ''),
    flag: String(r[EC['الحالة الميدانية']] || ''), lastCheck: String(r[EC['آخر مرور']] || ''), lastCheckBy: String(r[EC['آخر مرور بواسطة']] || ''),
    edited: String(r[EC['آخر تعديل']] || ''), hasPhoto: !!String(r[EC['صورة (Drive ID)']] || '').trim(), photoId: String(r[EC['صورة (Drive ID)']] || '')
  };
}
function liveRow_(r) { return r[EC['رقم القيد']] && !String(r[EC['محذوف']] || '').trim(); }

/** كل القيود (غير الممسوحة)، الأحدث الأول. */
function entries_() { return memo_('entries', entriesRaw_); }
// السرعة: قراية شيت القيود كله (عشرات الآلاف من السطور) بتاخد ثواني، ولو اتعملت مع كل طلب بتملّى أماكن السيرفر
// (حد ~٣٠ طلب شغالين في نفس اللحظة) فالتسجيل يترفض. فبنحفظ نسخة مضغوطة منه في الكاش:
// - أي تسجيل/تعديل/مسح/مرور بيعلّم إن النسخة قدمت (E_VER) من غير ما يمسحها.
// - النسخة القديمة بتفضل تتستخدم لحد دقيقة من وقت ما اتعملت، وبعدها طلب واحد بس بيقرا الشيت ويجددها،
//   والباقيين بيستخدموا القديمة لحد ما يخلص. يعني أقصى حاجة قراية كاملة واحدة في الدقيقة.
// - التسجيل والمرور والتعديل وبنود الوحدة بيقروا ويكتبوا في الشيت مباشرة، فمش بيتأثروا بالتأخير ده.
const ENTRIES_FRESH_MS = 60000, ENTRIES_SOFT_MS = 300000;
function entriesRaw_() {
  const props = PropertiesService.getScriptProperties();
  const ver = props.getProperty('E_VER') || '0', soft = Number(props.getProperty('E_SOFT') || 0);
  const c = CacheService.getScriptCache();
  let meta = null; try { meta = JSON.parse(c.get('erows|meta') || 'null'); } catch (e) {}
  let rows = null;
  // المرور العادي (موجود/تالف) بيغيّر «آخر مرور» بس: النسخة بتفضل تتستخدم لحد ٥ دقايق بعده، مش دقيقة،
  // فوقت المرور الكتير الشيت كله بيتقري مرة كل ٥ دقايق بدل كل دقيقة
  const age = Date.now() - (meta && meta.at || 0);
  const fresh = meta && ((meta.tag === ver && (soft <= (meta.at || 0) || age < ENTRIES_SOFT_MS)) || age < ENTRIES_FRESH_MS);
  const busyBuild = !fresh && meta && c.get('erows|building');
  if (fresh || busyBuild) rows = cacheGetBig_('erows', meta.tag);
  if (!rows) {
    c.put('erows|building', '1', 60);
    rows = [];
    const all = values_(entriesSheet_(), E_HEADERS.length);
    for (let i = all.length - 1; i >= 0; i--) if (liveRow_(all[i])) rows.push([i + 2].concat(all[i]));
    cachePutBig_('erows', ver, rows);
    c.remove('erows|building');
  }
  return rows.map(function (r) { return rowToEntry_(r.slice(1), r[0]); });
}
/** مرور عادي غيّر «آخر مرور» بس على البنود: تغيير خفيف (النسخة بتتجدد خلال ٥ دقايق). */
function entriesTouched_() {
  PropertiesService.getScriptProperties().setProperty('E_SOFT', String(Date.now()));
  forget_('entries');
}
/** بعد أي كتابة في شيت القيود: بنعلّم إن النسخة اللي في الكاش قدمت (بتتجدد خلال دقيقة). */
function entriesChanged_() {
  PropertiesService.getScriptProperties().setProperty('E_VER', String(Date.now()) + Math.floor(Math.random() * 1000));
  forget_('entries');
}
const BIG_CHUNK = 90000;
function cachePutBig_(name, tag, data) {
  try {
    const b64 = Utilities.base64Encode(Utilities.gzip(Utilities.newBlob(JSON.stringify(data), 'application/json')).getBytes());
    const n = Math.ceil(b64.length / BIG_CHUNK), obj = {};
    for (let i = 0; i < n; i++) obj[name + '|' + i] = b64.substr(i * BIG_CHUNK, BIG_CHUNK);
    obj[name + '|meta'] = JSON.stringify({ tag: tag, n: n, at: Date.now() });
    CacheService.getScriptCache().putAll(obj, 21600);   // ٦ ساعات: فيه دايمًا نسخة (ولو قديمة شوية) بدل ما الكل يقرا الشيت مع بعض
  } catch (e) {}
}
function cacheGetBig_(name, tag) {
  try {
    const c = CacheService.getScriptCache(), meta = c.get(name + '|meta');
    if (!meta) return null;
    const m = JSON.parse(meta);
    if (m.tag !== tag) return null;
    const keys = []; for (let i = 0; i < m.n; i++) keys.push(name + '|' + i);
    const got = c.getAll(keys); let b64 = '';
    for (let i = 0; i < keys.length; i++) { if (!got[keys[i]]) return null; b64 += got[keys[i]]; }
    return JSON.parse(Utilities.ungzip(Utilities.newBlob(Utilities.base64Decode(b64), 'application/x-gzip')).getDataAsString());
  } catch (e) { return null; }
}
function rowOfId_(sh, id) {
  id = String(id || '').trim();
  if (!id || sh.getLastRow() < 2) return 0;
  const hit = sh.getRange(2, 1, sh.getLastRow() - 1, 1).createTextFinder(id).matchEntireCell(true).findNext();
  return hit ? hit.getRow() : 0;
}
function entry_(id) {
  const sh = entriesSheet_(), row = rowOfId_(sh, id);
  if (!row) return null;
  const r = sh.getRange(row, 1, 1, E_HEADERS.length).getValues()[0].map(fmt_);
  return liveRow_(r) ? rowToEntry_(r, row) : null;
}
function clientEntry_(e) {
  const o = Object.assign({}, e); delete o.row; delete o.photoId;
  o.verified = e.hoStatus === HO.done;
  // العدّ بيبدأ من آخر مرور، أو من يوم ما المرور اتفتح في القطاع (أيهما أحدث)، مش من يوم التسجيل
  const active = patrolActive_(e.sector), since = active ? patrolOpenSince_(e.sector) : '';
  let base = String(e.lastCheck || e.hoDate || '');
  if (since && base.slice(0, 10) < since) base = since;
  o.daysSince = daysSince_(base);
  // «متأخر عليه مرور» بيتحسب بس في القطاعات اللي المرور فيها شغال (مش مقفول ولا مستني اكتمال الحصر)
  const hold = holdsCached_()[e.sector + '|' + String(e.unit).toUpperCase()];
  o.held = hold ? hold.reason : '';
  // «متأخر عليها مرور» يوم بيوم في الأسبوع الحالي: ميعادها في الجدول عدّى ومحدش من مشرفين الأمن مرّ عليها من ساعتها.
  // بتيجي من نسخة جاهزة (كل ٣ دقايق) بدل ما كل بند يحسب الكمبوند كله؛ ولو البند عليه مرور أحدث من ميعاده يبقى مش متأخر على طول.
  let late = lateMapCached_()[e.sector + '|' + String(e.unit).toUpperCase()];
  if (late && late.from && String(e.lastCheck || '') >= late.from) late = null;
  o.lateDays = late ? late.days : 0; o.lateFrom = late ? late.day : '';
  o.overdue = !!late && o.verified && active && !hold;
  return o;
}
/** الوحدات المتأخرة في الأسبوع الحالي (من السبت ٨ الصبح): لكل وردية خلصت، وحدات جدولها اللي محدش من مشرفين الأمن
 *  مرّ عليها (ولا علّقها) من أول الوردية دي. {sector|UNIT: {day: أول يوم كانت فيه في الجدول وفاتت, days: عدد الأيام من ساعتها}} */
function lateMap_() {
  return memo_('lateMap', function () {
    const today = currentShift_({}).day, pos = weekPos_(today), now = stamp_(new Date()), days = [];
    for (let i = pos.dow; i >= 0; i--) days.push(dayKey_(new Date(new Date(today + 'T12:00:00Z').getTime() - i * 864e5)));
    const start = shiftWindows_(days[0]).day[0], last = {};
    const touch = function (k, at) { if (!last[k] || at > last[k]) last[k] = at; };
    patrolsSince_(start).forEach(function (p) { if (!overseer_(p.role)) touch(p.sector + '|' + p.unit, p.at); });
    holdsSince_(start).forEach(function (h) { if (!overseer_(h.role)) touch(h.sector + '|' + h.unit, h.at); });
    const su = suspended_(), out = {};
    lists_().sectors.filter(function (s) { return patrolActive_(s); }).forEach(function (s) {
      days.forEach(function (d) {
        const w = shiftWindows_(d);
        ['day', 'night'].forEach(function (sh) {
          if (w[sh][1] > now) return;                                       // الوردية لسه ما خلصتش
          shiftPlan_(s, d, sh).forEach(function (x) {
            const k = s + '|' + x.toUpperCase();
            if (out[k] || su[k] || (last[k] && last[k] >= w[sh][0])) return;   // اتمر عليها من أول ورديتها (أو متعلّقة)
            out[k] = { day: d, days: daysSince_(d), from: w[sh][0] };
          });
        });
      });
    });
    return out;
  });
}
// السرعة (ديسمبر ٢٠٢٦): فتح وحدة أو بند كان بياخد ١٧-٢٦ ثانية لأن كل بند كان بيحسب «متأخر» والمعلّقة
// للكمبوند كله (كل القيود + مرور الأسبوع). دلوقتي النتيجة بتتحسب مرة وبتتحفظ في الكاش وكل الطلبات بتقراها.
const LATE_MAX_MS = 3 * 60000, HOLDS_MAX_MS = 60000;
function smallCache_(key, maxMs, build, force) {
  const c = CacheService.getScriptCache();
  let hit = null; try { const raw = c.get(key); hit = raw === 'big' ? cacheGetBig_(key, 'big') : JSON.parse(raw || 'null'); } catch (e) {}
  if (!force && hit && Date.now() - hit.at < maxMs) return hit.v;
  // حد تاني بيحسبها دلوقتي: نستخدم آخر نسخة بدل ما كله يحسب مع بعض (أول الوردية مثلًا)
  if (!force && c.get(key + '|b')) { if (hit) return hit.v; let last = null; try { last = JSON.parse(c.get(key.split('@')[0] + '|last') || 'null'); } catch (e) {} if (last) return last.v; }
  try { c.put(key + '|b', '1', 90); } catch (e) {}
  try {
    const v = build(), js = JSON.stringify({ at: Date.now(), v: v });
    if (js.length < 95000) { try { c.put(key, js, 21600); c.put(key.split('@')[0] + '|last', js, 21600); } catch (e) {} }
    else { cachePutBig_(key, 'big', { at: Date.now(), v: v }); try { c.put(key, 'big', 21600); } catch (e) {} }   // كبيرة: على أجزاء
    return v;
  } finally { try { c.remove(key + '|b'); } catch (e) {} }
}
function lateMapCached_() {
  return memo_('lateMapC', function () { const cs = currentShift_({}); return smallCache_('late3@' + cs.day + cs.shift, LATE_MAX_MS, lateMap_); });
}
function holdsCached_() {
  return memo_('aholdsC', function () {
    const v = PropertiesService.getScriptProperties().getProperty('H_VER') || '0';
    return smallCache_('ahold3@' + currentShift_({}).start + '#' + v, HOLDS_MAX_MS, activeHolds_);
  });
}
/** تعليق/فك تعليق/متعلّقة: النسخة الجاهزة من المعلّقة بتتلغي على طول (والمتأخر بيتحسب تاني). */
function holdsChanged_() {
  try { PropertiesService.getScriptProperties().setProperty('H_VER', String(Date.now())); } catch (e) {}
  try { const cs = currentShift_({}); CacheService.getScriptCache().remove('late3@' + cs.day + cs.shift); } catch (e) {}
  forget_('aholds'); forget_('aholdsC'); forget_('lateMapC'); forget_('lateMap');
  countChanged_();   // كروت «بيانات الوحدات» (معلّقة/متأخر) بتتحسب تاني
}

/** يوم ما المرور اتفتح في القطاع (yyyy-MM-dd). لو مش متسجل، بيتسجل النهارده أول مرة نلاقي المرور فيه شغال. */
function patrolOpenSince_(sector) {
  const m = memo_('popen', function () { return PropertiesService.getScriptProperties().getProperties(); });
  const k = 'SEC_OPEN|' + sector;
  if (!m[k]) { m[k] = dayKey_(new Date()); try { PropertiesService.getScriptProperties().setProperty(k, m[k]); } catch (e) {} }
  return m[k];
}
function patrolActive_(sector) {
  const m = memo_('pactive', function () { return {}; });
  if (!(sector in m)) { const mode = patrolMode_(sector); m[sector] = mode === 'open' || (mode === 'auto' && sectorProgress_(sector).complete); }
  return m[sector];
}
function daysSince_(stamp) {
  const m = String(stamp || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const t = dayKey_(new Date()).split('-').map(Number);
  return Math.round((Date.UTC(t[0], t[1] - 1, t[2]) - Date.UTC(+m[1], +m[2] - 1, +m[3])) / 864e5);
}

function nextId_() {
  const props = PropertiesService.getScriptProperties();
  let n = Number(props.getProperty('ENTRY_SEQ'));
  if (!n) {
    n = 0;
    values_(entriesSheet_(), 1).forEach(function (r) { const k = Number(String(r[0]).replace(/\D/g, '')); if (k > n) n = k; });
  }
  // العداد لوحده كفاية (بيزيد جوه القفل)، من غير ما ندوّر في الشيت كله مع كل تسجيل
  n++;
  props.setProperty('ENTRY_SEQ', String(n));
  return 'MT-' + ('000000' + n).slice(-6);
}

function mustUnit_(unit, sector) {
  const list = sectorUnits_(sector);
  if (list.length && !list.some(function (x) { return x.toUpperCase() === String(unit).toUpperCase(); })) throw new Error('اختار الوحدة من القايمة.');
}
function addEntry(token, d) {
  forget_('entries');
  const u = auth_(token, 'add');
  const l = lists_();
  const sector = clean_(d.sector), item = clean_(d.item), qty = Math.round(Number(d.qty));
  const unit = canonUnit_(sector, d.unit) || clean_(d.unit).toUpperCase();   // نفس اسم الوحدة اللي في القايمة
  if (!unit) throw new Error('اكتب رقم الوحدة.');
  if (l.sectors.indexOf(sector) < 0) throw new Error('اختار القطاع.');
  mustScope_(u, sector);
  if (l.items.indexOf(item) < 0) throw new Error('اختار الصنف.');
  if (!(qty >= 1 && qty <= 9999)) throw new Error('اكتب الكمية (رقم من ١ أو أكتر).');
  mustUnit_(unit, sector);
  const notes = clean_(d.notes, 1000);
  // نفس الضغطة لو وصلت مرتين (إعادة محاولة بعد ما السيرفر يكون سجّلها فعلًا) ما تتسجلش تاني ولا تضيف الكمية مرتين
  const rc = CacheService.getScriptCache(), rk = /^[\w-]{8,60}$/.test(String(d.req || '')) ? 'req|' + d.req : '';
  if (rk) { const done = rc.get(rk); if (done) return JSON.parse(done); }
  const mode = d.mode === 'add' || d.mode === 'set' ? d.mode : '';
  return addEntryLocked_(u, sector, unit, item, qty, notes, rk, mode);
}
// mode: '' = لو الصنف موجود في الوحدة ما نكتبش حاجة ونرجّع للمشرف يختار ·
//       'add' = الكمية تتضاف على الموجود · 'set' = الكمية دي هي الكمية كلها (لو كان ناسي إنه سجّله)
function addEntryLocked_(u, sector, unit, item, qty, notes, rk, mode) {
  const rc = CacheService.getScriptCache();
  const remember = function (res) { if (rk) rc.put(rk, JSON.stringify(res), 3600); return res; };
  // بنود كل وحدة موحّدة: لو نفس الصنف متسجل في نفس الوحدة، الكمية بتتضاف عليه بدل قيد جديد.
  // البحث والكتابة برّه القفل (القفل بيتمسك بس لحظة أخد رقم القيد): البحث في الشيت وهو مزحوم ممكن ياخد ثواني،
  // ولو اتعمل جوه القفل كل اللي وراه بيستنوا لحد ما يترفضوا (ده اللي كان بيحصل: 45 ثانية وبعدين فشل).
  {
    const now = stamp_(new Date());
    const ex = unitItem_(sector, unit, item);
    if (ex && !mode) return { exists: true, id: ex.id, qty: ex.qty, by: ex.guardName, date: String(ex.guardDate).slice(0, 10) };
    if (ex) {
      const sh = entriesSheet_(), after = mode === 'set' ? qty : ex.qty + qty;
      sh.getRange(ex.row, EC['الكمية'] + 1).setValue(String(after));
      if (notes) sh.getRange(ex.row, EC['ملاحظات فرد الأمن'] + 1).setValue(clean_(ex.notes ? ex.notes + ' | ' + notes : notes, 1000));
      sh.getRange(ex.row, EC['آخر تعديل'] + 1).setValue(u.username + ' ' + now);
      // «إضافة كمية» حقل لوحده في سجل التعديلات (مش «الكمية»)، علشان ما يتحسبش تعديل غلط في التقارير
      editsSheet_().appendRow(mode === 'set'
        ? ["'" + now, u.username, ex.id, 'تصحيح كمية', String(ex.qty), String(after)]
        : ["'" + now, u.username, ex.id, 'إضافة كمية', String(ex.qty), String(after) + ' (+' + qty + ')']);
      entriesChanged_();
      return remember({ id: ex.id, merged: true, mode: mode, before: ex.qty, added: qty, after: after });
    }
    const lock = LockService.getScriptLock(); lock.waitLock(LOCK_WAIT);
    let id;
    try { id = nextId_(); } finally { lock.releaseLock(); }
    const row = new Array(E_HEADERS.length).fill('');
    row[EC['رقم القيد']] = id; row[EC['رقم الوحدة']] = unit; row[EC['القطاع']] = sector; row[EC['الصنف']] = item; row[EC['الكمية']] = String(qty);
    row[EC['ملاحظات فرد الأمن']] = notes; row[EC['فرد الأمن']] = u.name; row[EC['حساب فرد الأمن']] = u.username;
    // مشرف الأمن هو اللي بيسجّل، فالقيد بيتعتمد ويدخل المرور الدوري على طول.
    row[EC['تاريخ الحصر']] = "'" + now; row[EC['حالة المشرف']] = SUP.approved; row[EC['المشرف']] = u.name; row[EC['تاريخ المراجعة']] = "'" + now;
    row[EC['حالة المطابقة']] = HO.done; row[EC['تاريخ المطابقة']] = "'" + now;
    entriesSheet_().appendRow(row);   // appendRow آمنة لو اتنين كتبوا في نفس اللحظة
    entriesChanged_();
    return remember({ id: id });
  }
}

/** القيد اللي عليه الصنف ده في الوحدة دي (غير الممسوح). لو فيه أكتر من واحد (تكرار قديم) بيرجّع الأقدم. */
function unitItem_(sector, unit, item, exceptId) {
  const sh = entriesSheet_(), last = sh.getLastRow();
  if (last < 2) return null;
  const U = String(unit).trim().toUpperCase();
  let hit = null;
  sh.getRange(2, EC['رقم الوحدة'] + 1, last - 1, 1).createTextFinder(String(unit).trim()).matchEntireCell(true).findAll().forEach(function (c) {
    if (hit && hit.row < c.getRow()) return;
    const r = sh.getRange(c.getRow(), 1, 1, E_HEADERS.length).getValues()[0].map(fmt_);
    if (!liveRow_(r) || String(r[EC['القطاع']]).trim() !== sector || String(r[EC['رقم الوحدة']]).trim().toUpperCase() !== U) return;
    if (String(r[EC['الصنف']]).trim() !== item || String(r[EC['رقم القيد']]) === String(exceptId || '')) return;
    hit = rowToEntry_(r, c.getRow());
  });
  return hit;
}

/** آخر قيود مشرف الأمن ده. */
function myEntries(token, f) {
  const u = auth_(token);
  f = f || {};
  const unit = String(f.unit || '').trim().toUpperCase();
  return entries_().filter(function (e) { return e.guardUser === u.username && (!unit || (e.unit.toUpperCase() === unit && e.sector === f.sector)); })
    .slice(0, 1500).map(clientEntry_);
}

// كل اللي اتسجل في القطاع (من مشرف النهار ومشرف الليل) علشان كل واحد يعرف إيه اللي اتسجل وإيه اللي لسه
function sectorEntries(token, f) {
  const u = auth_(token);
  f = f || {};
  const sector = String(f.sector || '').trim();
  if (sector) mustScope_(u, sector);
  if (!sector && !scope_(u)) return { needSector: true, list: [] };
  const unit = String(f.unit || '').trim().toUpperCase();
  const list = entries_().filter(function (e) {
    return (sector ? e.sector === sector : inScope_(u, e.sector)) && (!unit || e.unit.toUpperCase() === unit);
  }).slice(0, 4000).map(clientEntry_);
  const empty = sector ? emptyUnits_().filter(function (x) { return x.sector === sector; }) : emptyUnits_().filter(function (x) { return inScope_(u, x.sector); });
  return { needSector: false, list: list, empty: empty };
}

/** بنود وحدة واحدة: بحث في عمود «رقم الوحدة» بس وقراية الصفوف اللي اتلقت، من غير قراية شيت القيود كله ومن غير ما نلمس الكاش. */
function unitEntries(token, sector, unit) {
  const u = auth_(token);
  sector = String(sector || '').trim();
  mustScope_(u, sector);
  const key = String(unit || '').trim();
  const sh = entriesSheet_(), last = sh.getLastRow();
  if (!key || last < 2) return { needSector: false, list: [] };
  const KEY = key.toUpperCase();
  const out = [];
  // السرعة: رقم وحدة قصير (زي 5) بيتلاقي في مئات الصفوف في قطاعات تانية؛ بدل ما نقرا كل صف لوحده،
  // نقرا عمود القطاع مرة واحدة ونجيب صفوف القطاع ده بس
  let rowsHit = sh.getRange(2, EC['رقم الوحدة'] + 1, last - 1, 1).createTextFinder(key).matchEntireCell(true).findAll().map(function (c) { return c.getRow(); });
  if (rowsHit.length > 8) {
    const sec = sh.getRange(2, EC['القطاع'] + 1, last - 1, 1).getValues();
    rowsHit = rowsHit.filter(function (row) { return String(sec[row - 2][0]).trim() === sector; });
  }
  rowsHit.forEach(function (row) {
    const r = sh.getRange(row, 1, 1, E_HEADERS.length).getValues()[0].map(fmt_);
    if (!liveRow_(r) || String(r[EC['القطاع']]).trim() !== sector || String(r[EC['رقم الوحدة']]).trim().toUpperCase() !== KEY) return;
    out.push(rowToEntry_(r, row));
  });
  out.sort(function (a, b) { return b.row - a.row; });   // الأحدث الأول (زي باقي البرنامج)
  return { needSector: false, list: out.map(clientEntry_) };
}

/** ملخص القطاع بالوحدة (من غير حد أقصى): كل وحدة عليها كام بند ومين سجّلها. البنود نفسها بتتجاب لما الوحدة تتفتح. */
function sectorSummary(token, sector) {
  const u = auth_(token);
  sector = String(sector || '').trim();
  mustScope_(u, sector);
  const m = {}, order = [];
  entries_().forEach(function (e) {
    if (e.sector !== sector) return;
    const k = String(e.unit).toUpperCase();
    let g = m[k];
    if (!g) { g = m[k] = { unit: e.unit, n: 0, qty: 0, flags: 0, users: {}, last: '' }; order.push(g); }
    g.n++; g.qty += Number(e.qty) || 0; if (e.flag) g.flags++;
    g.users[e.guardUser] = e.guardName;
    if (String(e.guardDate) > g.last) g.last = String(e.guardDate);
  });
  return {
    units: order.map(function (g) { return { unit: g.unit, n: g.n, qty: g.qty, flags: g.flags, last: g.last,
      users: Object.keys(g.users).map(function (k) { return { user: k, name: g.users[k] }; }) }; }),
    empty: emptyUnits_().filter(function (x) { return x.sector === sector; }).map(function (x) { return { unit: x.unit, by: x.by, user: x.user, date: x.date, reason: x.reason, note: x.note }; }),
    held: (function () { const h = countHolds_()[sector] || {}; return Object.keys(h).map(function (K) { return h[K]; }); })(),
    permits: (function () { const m = activePermits_(sector); return Object.keys(m).map(function (K) { const x = m[K]; return { unit: x.unit, until: x.until, note: x.note, by: x.by, at: x.at }; }); })(),
    susp: (function () { const m = suspended_(), o = {}; Object.keys(m).forEach(function (k) { if (m[k].sector === sector) { const x = m[k]; o[x.unit.toUpperCase()] = { reason: x.reason, note: x.note, by: x.by, at: x.at }; } }); return o; })()
  };
}

// ---------------------------------------------------------------- حصر القطاع (المرور الدوري بيتفتح بعد ما كل الوحدات تتحصر)
function emptyUnits_() { return memo_('empty', function () {
  return values_(emptySheet_(), X_HEADERS.length).filter(function (r) { return String(r[0]).trim() && String(r[1]).trim(); })
    .map(function (r, i) { return { sector: String(r[0]).trim(), unit: String(r[1]).trim(), by: String(r[2]), user: String(r[3]), date: String(r[4]), reason: String(r[5] || '').trim() || EMPTY_LEGACY, note: String(r[6] || ''), row: i + 2 }; });
}); }
/** {total, done, left}: الوحدة بتتحسب محصورة لو عليها بند أو اتعلّم عليها «مفيش متروكات». */
// الوحدات المحصورة لكل قطاع (بتتحسب مرة واحدة في الطلب بدل مرة لكل قطاع)
function realDoneUnits_() { return memo_('realDone', function () {
  const m = {};
  entries_().forEach(function (e) { (m[e.sector] = m[e.sector] || {})[String(e.unit).toUpperCase()] = 1; });
  emptyUnits_().forEach(function (x) { (m[x.sector] = m[x.sector] || {})[x.unit.toUpperCase()] = 1; });
  return m;
}); }
/** وحدات اتعلّقت وقت الحصر (المالك/المفوض موجود أو فيها تصريح عمل) ولسه محدش سجّل فيها بنود ولا علّمها فاضية.
 *  {sector: {UNIT: {reason, note, by, at}}} */
function countHolds_() { return memo_('countHolds', function () {
  const real = realDoneUnits_(), m = {};
  const sh = holdsSheet_(), last = sh.getLastRow();
  if (last < 2) return m;
  const from = Math.max(2, last - 4999);
  sh.getRange(from, 1, last - from + 1, H_HEADERS.length).getValues().forEach(function (r) {
    // تعليق وقت الحصر بيتحسب من أي حد بيحصر (غير مشرف إعمار)
    if (String(r[7]).trim() === ROLES.emaar) return;
    const s = String(r[2]).trim(), K = String(r[1]).trim().toUpperCase();
    if (!s || !K || (real[s] && real[s][K])) return;
    const h = { unit: String(r[1]).trim(), reason: String(r[3]), note: String(r[4] || ''), by: String(r[5]), at: String(fmt_(r[0])) };
    const g = m[s] = m[s] || {};
    if (!g[K] || h.at >= g[K].at) g[K] = h;
  });
  return m;
}); }
// الوحدة المعلّقة وقت الحصر بتتحسب «اتحصرت» لحد ما حد يسجّل فيها أو يعلّمها فاضية
function doneUnits_() { return memo_('doneUnits', function () {
  const real = realDoneUnits_(), held = countHolds_(), m = {};
  Object.keys(real).forEach(function (s) { m[s] = Object.assign({}, real[s]); });
  Object.keys(held).forEach(function (s) { m[s] = m[s] || {}; Object.keys(held[s]).forEach(function (K) { m[s][K] = 1; }); });
  return m;
}); }
function sectorProgress_(sector) {
  const list = sectorUnits_(sector), have = doneUnits_()[sector] || {};
  if (!list.length) return { sector: sector, total: 0, done: 0, left: 0, complete: true };
  let done = 0; list.forEach(function (u) { if (have[u.toUpperCase()]) done++; });
  return { sector: sector, total: list.length, done: done, left: list.length - done, complete: done >= list.length };
}
// مشرف الأمن (اللي بيسجّل) هو اللي بيستنى لحد ما القطاع يخلص (في الوضع التلقائي)
function patrolGated_(u) { return u.role !== 'admin' && can_(u, 'add'); }

// تحكم الإدارة في المرور الدوري لكل قطاع: auto = بعد اكتمال الحصر · open = مفتوح · closed = مقفول
const PATROL_KEY = 'المرور الدوري حسب القطاع';
const PATROL_MODES = { auto: 'تلقائي', open: 'مفتوح', closed: 'مقفول' };
function patrolModes_() { return memo_('pmodes', function () {
  let m = {};
  values_(settingsSheet_(), 2).forEach(function (r) { if (String(r[0]).trim() === PATROL_KEY) { try { m = JSON.parse(String(r[1])) || {}; } catch (e) {} } });
  return m;
}); }
function patrolMode_(sector) { const m = patrolModes_()[sector]; return PATROL_MODES[m] ? m : 'auto'; }
/** {open, mode, why, ...progress} للمستخدم ده في القطاع ده. */
// القطاع لما يكمل حصره بيتحفظ إنه مكتمل، علشان المرور ما يقراش شيت القيود كله مع كل ضغطة
function sectorDoneSaved_(sector) { return PropertiesService.getScriptProperties().getProperty('SEC_DONE|' + sector) === '1'; }
function patrolState_(u, sector, fast) {
  const mode = patrolMode_(sector);
  if (mode === 'auto' && u.role !== 'admin' && sectorDoneSaved_(sector)) return { open: true, mode: mode, why: '', sector: sector, complete: true };
  // السرعة: وقت تسجيل المرور، لو القطاع مفتوح أو مقفول من الإدارة (أو اللي بيسجّل أدمن)، مش محتاجين نسبة الحصر،
  // فمش بنقرا شيت القيود كله (عشرات الآلاف من السطور) مع كل ضغطة
  if (fast && (u.role === 'admin' || mode === 'open' || mode === 'closed')) {
    const open = u.role === 'admin' || mode === 'open';
    return { open: open, mode: mode, why: open ? '' : 'closed', sector: sector };
  }
  const p = sectorProgress_(sector);
  if (p.complete && p.total) { try { PropertiesService.getScriptProperties().setProperty('SEC_DONE|' + sector, '1'); } catch (e) {} }
  let open, why = '';
  if (u.role === 'admin') open = true;
  else if (mode === 'closed') { open = false; why = 'closed'; }
  else if (mode === 'open') open = true;
  else { open = !patrolGated_(u) || p.complete; if (!open) why = 'progress'; }
  return Object.assign({ open: open, mode: mode, why: why }, p);
}
function patrolLocks(token) {
  const u = auth_(token, 'patrol');
  const st = lists_().sectors.filter(function (s) { return inScope_(u, s); }).map(function (s) { return patrolState_(u, s, true); });
  return { gated: st.some(function (x) { return !x.open; }), sectors: st };
}
/** مرة واحدة: البلاغات القديمة اللي كانت فاضلة معلّقة على البنود بتتشال (إجراءها متسجل في شيت المرور). */
function clearOldFlagsOnce_() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('FLAGS_RESET_V1')) return;
  const lock = LockService.getScriptLock(); if (!lock.tryLock(5000)) return;
  try {
    if (props.getProperty('FLAGS_RESET_V1')) return;
    const sh = entriesSheet_(), last = sh.getLastRow();
    if (last >= 2) {
      const rg = sh.getRange(2, EC['الحالة الميدانية'] + 1, last - 1, 1), v = rg.getValues();
      let n = 0;
      v.forEach(function (r) { if (String(r[0]).trim()) { r[0] = ''; n++; } });
      if (n) { rg.setValues(v); entriesChanged_(); }
    }
    props.setProperty('FLAGS_RESET_V1', stamp_(new Date()));
  } finally { lock.releaseLock(); }
}

function savePatrolModes(token, map) {
  auth_(token, ['admin']);
  const out = {};
  Object.keys(map || {}).forEach(function (k) { if (PATROL_MODES[map[k]] && map[k] !== 'auto') out[k] = map[k]; });
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const sh = settingsSheet_();
    let r = -1;
    values_(sh, 1).forEach(function (x, i) { if (String(x[0]).trim() === PATROL_KEY) r = i + 2; });
    // القطاع اللي اتقفل: يتشال يوم الفتح، فلما يتفتح تاني العدّ يبدأ من جديد
    const before = patrolModes_(), props = PropertiesService.getScriptProperties();
    Object.keys(map || {}).forEach(function (k) {
      const was = before[k] || 'auto', now = map[k];
      if (now === 'closed' && was !== 'closed') props.deleteProperty('SEC_OPEN|' + k);
      if (now === 'open' && was !== 'open') props.setProperty('SEC_OPEN|' + k, dayKey_(new Date()));
    });
    if (r > 0) sh.getRange(r, 2).setValue(JSON.stringify(out)); else sh.appendRow([PATROL_KEY, JSON.stringify(out)]);
    forget_('pmodes'); forget_('pactive'); forget_('popen');
  } finally { lock.releaseLock(); }
  return adminData(token);
}

// ---------------------------------------------------------------- لقطات الكاميرا: نفس التحكم بتاع المرور لكل قطاع
const CCTV_KEY = 'لقطات الكاميرا حسب القطاع';
function cctvModes_() { return memo_('cmodes', function () {
  let m = {};
  values_(settingsSheet_(), 2).forEach(function (r) { if (String(r[0]).trim() === CCTV_KEY) { try { m = JSON.parse(String(r[1])) || {}; } catch (e) {} } });
  return m;
}); }
function cctvMode_(sector) { const m = cctvModes_()[sector]; return PATROL_MODES[m] ? m : 'auto'; }
/** لقطات الكاميرا في القطاع: تلقائي = بعد اكتمال الحصر · مفتوح · مقفول. */
function cctvState_(u, sector) {
  const mode = cctvMode_(sector), p = sectorProgress_(sector);
  let open, why = '';
  // الإدارة كمان بتمشي على نفس التحكم هنا (تفتحها من «التحكم في المرور ولقطات الكاميرا»)
  if (mode === 'closed') { open = false; why = 'closed'; }
  else if (mode === 'open') open = true;
  else { open = p.complete; if (!open) why = 'progress'; }
  return Object.assign({ open: open, mode: mode, why: why }, p);
}
function saveCctvModes(token, map) {
  auth_(token, ['admin']);
  const out = {};
  Object.keys(map || {}).forEach(function (k) { if (PATROL_MODES[map[k]] && map[k] !== 'auto') out[k] = map[k]; });
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const sh = settingsSheet_();
    let r = -1;
    values_(sh, 1).forEach(function (x, i) { if (String(x[0]).trim() === CCTV_KEY) r = i + 2; });
    if (r > 0) sh.getRange(r, 2).setValue(JSON.stringify(out)); else sh.appendRow([CCTV_KEY, JSON.stringify(out)]);
    forget_('cmodes');
  } finally { lock.releaseLock(); }
  return adminData(token);
}

// ---------------------------------------------------------------- جدول مرور المشرفين
// وحدات القطاع اللي عليها بنود بيتمر عليها مرة واحدة في الأسبوع (من السبت للجمعة): تلتين الوحدات لمشرف النهار
// وتلت لمشرف الليل، وكل نصيب بيتقسم على ٧ أيام. الترتيب والتقسيمة بيتغيّروا كل أسبوع.
// وحدات العمارة الواحدة بتفضل مع بعض في نفس اليوم ونفس الوردية.
const WEEK_DAYS = ['السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'];
function hash32_(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function seededShuffle_(arr, seed) {
  const a = arr.slice(); let x = seed || 1;
  const rnd = function () { x = (x + 0x6D2B79F5) | 0; let t = Math.imul(x ^ (x >>> 15), 1 | x); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; }
  return a;
}
/** التاريخ (yyyy-MM-dd) → رقم اليوم في الأسبوع (السبت = 0) ورقم الأسبوع. */
function weekPos_(day) {
  const d = new Date(String(day).slice(0, 10) + 'T12:00:00Z');
  const sat0 = Date.UTC(2026, 0, 3);                       // ٣ يناير ٢٠٢٦ كان سبت
  const n = Math.floor((d.getTime() - Date.UTC(2026, 0, 3, 12)) / 864e5) ;
  return { week: Math.floor(n / 7), dow: ((n % 7) + 7) % 7, sat: sat0 };
}
/** الوحدات اللي عليها بنود في القطاع (اللي المرور بيتعمل عليها). */
// السرعة: وحدات المرور لكل القطاعات بتتحسب مرة واحدة في الطلب (بدل لفّة على كل البنود مع كل قطاع ويوم ووردية)
function patrolUnits_(sector) {
  const all = memo_('punits', function () {
    const m = {}, seen = {};
    entries_().forEach(function (e) {
      if (e.hoStatus !== HO.done || !(Number(e.qty) > 0)) return;   // البند اللي كله مفقود (كمية ٠) مش في المرور
      const k = e.sector + '|' + String(e.unit).toUpperCase(); if (seen[k]) return; seen[k] = 1;
      (m[e.sector] = m[e.sector] || []).push(e.unit);
    });
    Object.keys(m).forEach(function (s) { m[s].sort(); });
    return m;
  });
  return (all[sector] || []).slice();
}
/** جدول الأسبوع اللي فيه اليوم ده للقطاع: [{dow, day:[...], night:[...]}] */
/** العمارة والدور من رقم الوحدة: «Verdi P1 10E-1-2» ← عمارة «Verdi P1 10E» دور 1.
 *  الفيلات والتاون هاوس (TH-TH-10 / V-V-5) كل وحدة لوحدها. */
function unitBuilding_(unit) {
  const p = String(unit).trim().split('-');
  if (p.length >= 3 && /^\d+$/.test(p[p.length - 1].trim()) && /^(G|GF|B\d?|R|RF|\d{1,2})$/i.test(p[p.length - 2].trim()))
    return { key: p.slice(0, -2).join('-').trim().toUpperCase(), floor: p[p.length - 2].trim().toUpperCase() };
  return { key: String(unit).trim().toUpperCase(), floor: '' };
}
const MIN_BLOCK = 8;   // أقل حجم مجموعة: العمارة اللي ٨ وحدات أو أقل عمرها ما بتتقسم
function natCmp_(a, b) { return String(a).localeCompare(String(b), 'en', { numeric: true, sensitivity: 'base' }); }
/** ترتيب المرور: العمارة، وبعدين الدور من الأرضي لفوق، وبعدين رقم الوحدة. */
function walkCmp_(a, b) {
  const x = unitBuilding_(a), y = unitBuilding_(b);
  if (x.key !== y.key) return natCmp_(x.key, y.key);
  const fl = function (f) { return /^G/.test(f) ? 0 : /^B/.test(f) ? -1 : /^R/.test(f) ? 999 : Number(f) || 0; };
  return (fl(x.floor) - fl(y.floor)) || natCmp_(a, b);
}

/** جدول الأسبوع اللي فيه اليوم ده للقطاع: [{dow, day:[...], night:[...]}]
 *  وحدات العمارة الواحدة بتتمر في نفس اليوم ونفس الوردية، علشان المشرف يخلّص العمارة كلها مرة واحدة. */
// جدول الأسبوع بيتثبّت: أول مرة يتحسب في الأسبوع بيتحفظ (شيت «جداول المرور الأسبوعية») ومن الوحدات اللي كانت
// متسجلة قبل بداية الأسبوع (السبت ٨ص). قبل كده كان بيتحسب من أول وجديد مع كل طلب، فأي وحدة تتسجل أو تتشال
// في نص الأسبوع كانت بتقلب توزيع الأسبوع كله (حتى الأيام اللي فاتت) والمترحّل يزيد فجأة.
// - وحدة اتشالت (اتمسحت بنودها / كلها مفقود): بتختفي من الجدول بس، والباقي زي ما هو.
// - وحدة جديدة اتسجلت في نص الأسبوع: بتدخل جدول نفس الوردية في اليوم اللي بعد تسجيلها (لو لسه في نفس الأسبوع).
const WPLAN_SHEET = 'جداول المرور الأسبوعية', WPLAN_HEADERS = ['الأسبوع', 'القطاع', 'الجدول', 'اتعمل'];
function wplanSheet_() { return ensureSheet_(WPLAN_SHEET, WPLAN_HEADERS); }
function weekPlan_(sector, day) {
  return memo_('wplan|' + sector + '|' + weekPos_(day).week, function () { return weekPlanFixed_(sector, day); });
}
/** الوردية بتاعة وقت تسجيل: {day, sh} (الليل بعد نص الليل تابع لليوم اللي قبله). */
function shiftOfTs_(ts) {
  ts = String(ts || '').replace(/^'/, ''); const d = ts.slice(0, 10), h = Number(ts.slice(11, 13)) || 0;
  if (h < SHIFT_START.day) return { day: dayKey_(new Date(new Date(d + 'T12:00:00Z').getTime() - 864e5)), sh: 'night' };
  return { day: d, sh: h < SHIFT_START.night ? 'day' : 'night' };
}
/** أول تسجيل لكل وحدة: {'قطاع|وحدة': 'yyyy-MM-dd HH:mm'} */
function unitFirstReg_() {
  return memo_('ufirst', function () {
    const m = {};
    entries_().forEach(function (e) {
      const k = e.sector + '|' + String(e.unit).toUpperCase(), t = String(e.guardDate || '').replace(/^'/, '');
      if (t && (!m[k] || t < m[k])) m[k] = t;
    });
    return m;
  });
}
function savedWeekPlan_(sector, week) {
  const ck = 'wpl|' + week + '|' + sector, c = CacheService.getScriptCache();
  const hit = c.get(ck); if (hit) { try { return JSON.parse(hit); } catch (e) {} }
  const idx = memo_('wplanIdx', function () {
    const sh = wplanSheet_(), last = sh.getLastRow(), o = {};
    if (last < 2) return o;
    sh.getRange(2, 1, last - 1, 2).getValues().forEach(function (r, i) { const k = String(r[0]) + '|' + String(r[1]).trim(); if (!o[k]) o[k] = i + 2; });
    return o;
  });
  const row = idx[week + '|' + sector]; if (!row) return null;
  try { const v = JSON.parse(String(wplanSheet_().getRange(row, 3).getValue())); try { c.put(ck, JSON.stringify(v), 21600); } catch (e) {} return v; } catch (e) { return null; }
}
function weekPlanFixed_(sector, day) {
  const wp = weekPos_(day), live = patrolUnits_(sector), L = {};
  live.forEach(function (u) { L[u.toUpperCase()] = u; });
  const sat = dayKey_(new Date(new Date(String(day).slice(0, 10) + 'T12:00:00Z').getTime() - wp.dow * 864e5));
  const wStart = sat + ' ' + pad_(SHIFT_START.day) + ':00', first = unitFirstReg_();
  let base = savedWeekPlan_(sector, wp.week);
  if (!base) {
    const before = live.filter(function (u) { const t = first[sector + '|' + u.toUpperCase()]; return !t || t < wStart; });
    base = weekPlanRaw_(sector, day, before).map(function (x) { return { d: x.day, n: x.night }; });
    try {
      const js = JSON.stringify(base);
      if (js.length < 49000) { wplanSheet_().appendRow([String(wp.week), sector, js, "'" + stamp_(new Date())]); forget_('wplanIdx'); }
      CacheService.getScriptCache().put('wpl|' + wp.week + '|' + sector, js, 21600);
    } catch (e) {}
  }
  const out = [], inPlan = {};
  for (let d = 0; d < 7; d++) {
    const o = { dow: d, day: [], night: [] };
    ((base[d] || {}).d || []).forEach(function (u) { const K = String(u).toUpperCase(); if (L[K] && !inPlan[K]) { inPlan[K] = 1; o.day.push(L[K]); } });
    ((base[d] || {}).n || []).forEach(function (u) { const K = String(u).toUpperCase(); if (L[K] && !inPlan[K]) { inPlan[K] = 1; o.night.push(L[K]); } });
    out.push(o);
  }
  // الوحدات اللي مش في الجدول المحفوظ: الجديدة بتروح لليوم اللي بعد تسجيلها في نفس ورديتها،
  // والقديمة (رجعت بعد ما كانت اتشالت) يوم ثابت حسب رقمها
  live.forEach(function (u) {
    const K = u.toUpperCase(); if (inPlan[K]) return;
    const t = first[sector + '|' + K];
    if (t && t >= wStart) {
      const so = shiftOfTs_(t), p = weekPos_(so.day);
      if (p.week !== wp.week || p.dow >= 6) return;          // اتسجلت آخر يوم في الأسبوع: تدخل جدول الأسبوع الجاي
      out[p.dow + 1][so.sh].push(u);
    } else out[hash32_(K + '|' + wp.week) % 7].day.push(u);
  });
  out.forEach(function (o) { o.day.sort(walkCmp_); o.night.sort(walkCmp_); });
  return out;
}
function weekPlanRaw_(sector, day, unitsIn) {
  const wp = weekPos_(day), units = unitsIn || patrolUnits_(sector);
  const groups = {}, order = [];
  units.forEach(function (u) {
    const k = unitBuilding_(u).key;
    if (!groups[k]) { groups[k] = []; order.push(k); }
    groups[k].push(u);
  });
  // العمارة الكبيرة (أكبر من نصيب يوم) بتتقسم بالأدوار: كل دور بيفضل كامل، والأدوار اللي ورا بعض بتتجمع لحد نصيب اليوم
  const cap = Math.max(MIN_BLOCK, Math.ceil(units.length / 21));      // نصيب الوردية الواحدة في اليوم تقريبًا
  const blocks = [];
  seededShuffle_(order, hash32_(sector + '|' + wp.week)).forEach(function (k) {
    const g = groups[k].slice().sort(walkCmp_);
    if (g.length <= cap) { blocks.push(g); return; }
    const floors = [];
    g.forEach(function (u) {
      const f = unitBuilding_(u).floor, last = floors[floors.length - 1];
      if (last && last.f === f) last.u.push(u); else floors.push({ f: f, u: [u] });
    });
    let cur = [];
    floors.forEach(function (fl) {
      if (cur.length && cur.length + fl.u.length > cap) { blocks.push(cur); cur = []; }
      cur = cur.concat(fl.u);
    });
    if (cur.length) blocks.push(cur);
  });
  // الترتيب بيتغيّر كل أسبوع، والمجموعات الكبيرة بتتوزع الأول علشان الأيام تتوزن
  const list = blocks;
  list.sort(function (a, b) { return b.length - a.length; });
  const total = units.length, dayTarget = total * 2 / 3, nightTarget = total - dayTarget;
  const dayChunks = [[], [], [], [], [], [], []], nightChunks = [[], [], [], [], [], [], []];
  let nDay = 0, nNight = 0;
  const lightest = function (chunks, off) {
    let best = -1;
    for (let k = 0; k < 7; k++) { const d = (k + off) % 7; if (best < 0 || chunks[d].length < chunks[best].length) best = d; }
    return best;
  };
  list.forEach(function (g) {
    // تلتين الوحدات لمشرف النهار وتلت لمشرف الليل (بالعمارة كاملة)
    const toDay = nightTarget <= 0 || (nDay + g.length) / dayTarget <= (nNight + g.length) / nightTarget;
    if (toDay) { const d = lightest(dayChunks, 0); dayChunks[d].push.apply(dayChunks[d], g); nDay += g.length; }
    else { const d = lightest(nightChunks, 3); nightChunks[d].push.apply(nightChunks[d], g); nNight += g.length; }
  });
  return dayChunks.map(function (c, d) { return { dow: d, day: dayChunks[d].slice().sort(walkCmp_), night: nightChunks[d].slice().sort(walkCmp_) }; });
}
/** الوردية الحالية ويوم الجدول بتاعها (الليل بعد نص الليل تابع لليوم اللي قبله). */
function currentShift_(u) {
  const now = new Date(), h = Number(Utilities.formatDate(now, TZ, 'H'));
  const byClock = h >= SHIFT_START.day && h < SHIFT_START.night ? 'day' : 'night';
  const shift = u.shift || byClock;
  let day = dayKey_(now);
  if (shift === 'night' && h < SHIFT_START.day) day = dayKey_(new Date(now.getTime() - 864e5));
  const start = day + ' ' + pad_(SHIFT_START[shift]) + ':00';
  return { shift: shift, day: day, start: start, fromUser: !!u.shift };
}
/** «الوحدة معلّقة»: المشرف وصل الوحدة وما قدرش يمر على البنود (المالك/المفوض موجود أو فيها تصريح عمل).
 *  بتتحسب «اتعملت» في جدول ورديته، بس «آخر مرور» على البنود مش بيتغيّر. */
function holdUnit(token, sector, unit, reason, note, counting) {
  const u = auth_(token, counting ? 'add' : 'patrol');
  if (!counting) noEmaarPatrol_(u);
  sector = clean_(sector); mustScope_(u, sector);
  if (HOLD_REASONS.indexOf(reason) < 0) throw new Error('اختار السبب.');
  const want = String(unit || '').trim().toUpperCase();
  if (counting) {
    // تعليق وقت الحصر: وحدة من وحدات القطاع لسه ما اتحصرتش
    unit = sectorUnits_(sector).filter(function (x) { return x.toUpperCase() === want; })[0];
    if (!unit) throw new Error('الوحدة دي مش من وحدات القطاع.');
    if ((realDoneUnits_()[sector] || {})[want]) throw new Error('الوحدة دي اتحصرت خلاص.');
  } else {
    unit = patrolUnits_(sector).filter(function (x) { return x.toUpperCase() === want; })[0];
    if (!unit) throw new Error('الوحدة دي مفيهاش بنود معتمدة في القطاع.');
    const ps = patrolState_(u, sector, true);
    if (!ps.open) throw new Error(ps.why === 'closed' ? 'الإدارة قافلة المرور الدوري في القطاع ده دلوقتي.' : 'المرور الدوري في القطاع ده هيتفتح بعد ما كل وحداته تتحصر.');
  }
  const now = stamp_(new Date());
  holdsSheet_().appendRow(["'" + now, "'" + unit, sector, reason, clean_(note, 300), u.name, u.username, ROLES[u.role], u.company || '']);
  if (counting) countChanged_(); else holdsChanged_();
  return { ok: true, at: now, reason: reason };
}
/** الوحدات المعلّقة دلوقتي: آخر تعليق (من مشرفين الأمن) ومفيش مرور فعلي على الوحدة بعده.
 *  الوحدة المعلّقة بتتحسب كأنها مفيهاش متروكات: مش متأخر عليها، ومتعلّمة «اتعملت» في الجدول، لحد ما حد يمر عليها. */
// تعليق المرور بيتحسب للوردية اللي اتعمل فيها بس (ديسمبر ٢٠٢٦): لو الوحدة جت في الجدول تاني،
// المشرف لازم يمر عليها أو يعلّقها من جديد. (تعليق وقت الحصر ليه حساب لوحده في countHolds_ ومش متأثر.)
function activeHolds_() {
  return memo_('aholds', function () {
    const sh = holdsSheet_(), last = sh.getLastRow(), latest = {}, out = {};
    if (last < 2) return out;
    const from = Math.max(2, last - 4999), shiftStart = currentShift_({}).start;
    sh.getRange(from, 1, last - from + 1, H_HEADERS.length).getValues().forEach(function (r) {
      if (overseer_(r[7])) return;
      const h = { unit: String(r[1]).trim().toUpperCase(), sector: String(r[2]).trim(), reason: String(r[3]), note: String(r[4] || ''), by: String(r[5]), at: String(fmt_(r[0])) };
      if (h.at < shiftStart) return;   // تعليق من وردية فاتت: خلص
      const k = h.sector + '|' + h.unit;
      if (!latest[k] || h.at >= latest[k].at) latest[k] = h;
    });
    const lastP = {};
    entries_().forEach(function (e) {
      const k = e.sector + '|' + String(e.unit).toUpperCase(), lc = String(e.lastCheck || '') > String(e.guardDate || '') ? String(e.lastCheck || '') : String(e.guardDate || '');
      if (lc > (lastP[k] || '')) lastP[k] = lc;
    });
    Object.keys(latest).forEach(function (k) { if (latest[k].at > (lastP[k] || '')) out[k] = latest[k]; });
    // الوحدات المتعلّقة من «وحدات القطاع» (لحد ما تتفك بإيد)
    const su = suspended_(); Object.keys(su).forEach(function (k) { const x = su[k]; out[k] = { unit: x.unit.toUpperCase(), sector: x.sector, reason: 'متعلّقة: ' + x.reason, note: x.note, by: x.by, at: x.at, susp: true }; });
    return out;
  });
}
/** التعليقات من وقت معيّن (من آخر الشيت لورا). */
function holdsSince_(start) {
  return memo_('hsince|' + start, function () {
    const sh = holdsSheet_(), last = sh.getLastRow(), out = [];
    if (last < 2) return out;
    const from = Math.max(2, last - 2999);
    sh.getRange(from, 1, last - from + 1, H_HEADERS.length).getValues().forEach(function (r) {
      const at = String(fmt_(r[0]));
      if (at < start) return;
      out.push({ unit: String(r[1]).trim().toUpperCase(), sector: String(r[2]).trim(), reason: String(r[3]), note: String(r[4] || ''), by: String(r[5]), at: at, role: String(r[7]).trim(), user: String(r[6] || '').trim().toLowerCase(), unitRaw: String(r[1]).trim() });
    });
    return out;
  });
}

/** سطور المرور من وقت معيّن لحد دلوقتي (بيقرا من آخر الشيت لورا لحد ما يعدّي الوقت ده). */
// ---------------------------------------------------------------- كاش المرور الدوري (ديسمبر ٢٠٢٦)
// شيت المرور بيكبر ~١٥ ألف سطر في اليوم، وكل شاشة مرور كانت بتقراه من تحت لفوق (أسبوع = ~١٠٠ ألف سطر).
// دلوقتي التسخين (كل ٥ دقايق) بيحفظ آخر PC_DAYS يوم من الشيت في الكاش، والطلب بيقرا من الكاش + السطور اللي اتضافت بعده بس.
// المرور بيتضاف في آخر الشيت بس (مفيش تعديل ولا مسح من البرنامج)، فالسطور الجديدة دايمًا تحت.
// الأمان: لو آخر سطر في الكاش مش هو نفس السطر في الشيت (أرشيف/مسح بإيد) الكاش بيتلغي والطلب بيقرا الشيت زي الأول.
// وكل نص ساعة التسخين بيبني الكاش من الأول، فأي تعديل بإيد في الشيت بيظهر خلال نص ساعة (أو فورًا بـ patrolCacheClear).
const PC_DAYS = 8, PC_FULL_MS = 30 * 60e3, PC_RECENT_MS = 6 * 3600e3, PC_MAX_TAIL = 20000;
function pcVer_() { try { return PropertiesService.getScriptProperties().getProperty('PC_VER') || '0'; } catch (e) { return '0'; } }
function pcBase_() { return dayKey_(new Date(Date.now() - PC_DAYS * 864e5)) + ' 00:00'; }
function pcSig_(r) { return [r[0], fmt_(r[4]), r[6]].join('|'); }
/** يلغي كاش المرور (بعد الأرشيف، أو لو حد عدّل شيت المرور بإيده). */
function patrolCacheReset_() {
  try { PropertiesService.getScriptProperties().setProperty('PC_VER', String(Date.now()) + Math.floor(Math.random() * 1000)); } catch (e) {}
  forget_('pcache'); delete _memo.pbase;
}
/** ▶ تشغيل يدوي من المحرر: لو عدّلت أو مسحت سطور في شيت المرور بإيدك وعايزها تظهر على طول. */
function patrolCacheClear() { patrolCacheReset_(); Logger.log('تمام: كاش المرور اتمسح، وأول طلب أو تسخين هيبنيه من الشيت.'); }
/** الكاش + السطور الجديدة من الشيت: {base, last, sig, rows: [سطور الشيت بالترتيب]} أو null (الطلب يقرا الشيت). */
function pcLoad_() {
  return memo_('pcache', function () {
    const c = cacheGetBig_('pcache', pcVer_());
    if (!c || !c.rows || !c.last) return null;
    const sh = patrolsSheet_(), last = sh.getLastRow();
    if (last < c.last || last - c.last > PC_MAX_TAIL) return null;
    if (pcSig_(sh.getRange(c.last, 1, 1, P_HEADERS.length).getValues()[0]) !== c.sig) return null;   // الشيت اتغير من فوق (أرشيف/مسح)
    if (last > c.last) {
      const tail = sh.getRange(c.last + 1, 1, last - c.last, P_HEADERS.length).getValues().map(function (r) { return r.map(fmt_); });
      c.rows = c.rows.concat(tail); c.last = last; c.sig = pcSig_(tail[tail.length - 1]); c.added = tail.length;
    }
    return c;
  });
}
/** الكاش لو بيغطي الوقت ده. الأوقات القريبة (آخر ٦ ساعات) أسرع من الشيت مباشرة (دفعة أو اتنين). */
function pcFor_(start) {
  const recent = Utilities.formatDate(new Date(Date.now() - PC_RECENT_MS), TZ, 'yyyy-MM-dd HH:mm');
  if (String(start) >= recent) return null;
  const pc = pcLoad_();
  return pc && String(start) >= pc.base ? pc : null;
}
/** التسخين: كل ٥ دقايق بيضيف السطور الجديدة للكاش، وكل نص ساعة بيبنيه من الشيت من الأول. */
function warmPatrols_() {
  const c = CacheService.getScriptCache(), ver = pcVer_();
  if (c.get('pcache|building')) return;
  let meta = null; try { meta = JSON.parse(c.get('pcache|meta') || 'null'); } catch (e) {}
  const full = Number(c.get('pcache|full') || 0), base = pcBase_();
  c.put('pcache|building', '1', 120);
  try {
    if (meta && meta.tag === ver && Date.now() - full < PC_FULL_MS) {
      const pc = pcLoad_();
      if (pc) {
        let k = 0; while (k < pc.rows.length && String(pc.rows[k][4]) < base) k++;   // اللي عدّى عليه أكتر من PC_DAYS يوم بيخرج
        if (pc.added || k) { cachePutBig_('pcache', ver, { base: base, last: pc.last, sig: pc.sig, rows: k ? pc.rows.slice(k) : pc.rows }); }
        return;
      }
    }
    const sh = patrolsSheet_(), last = sh.getLastRow(), out = [], STEP = 6000;
    if (last < 2) return;
    for (let end = last; end >= 2; end -= STEP) {
      const from = Math.max(2, end - STEP + 1);
      const vals = sh.getRange(from, 1, end - from + 1, P_HEADERS.length).getValues().map(function (r) { return r.map(fmt_); });
      let older = false;
      for (let i = vals.length - 1; i >= 0; i--) { if (String(vals[i][4]) < base) { older = true; break; } out.push(vals[i]); }
      if (older) break;
    }
    out.reverse();
    // آخر سطر في الشيت (حتى لو قديم) هو العلامة اللي الطلبات بتتأكد منها
    const lastRow = out.length ? out[out.length - 1] : sh.getRange(last, 1, 1, P_HEADERS.length).getValues()[0].map(fmt_);
    cachePutBig_('pcache', ver, { base: base, last: last, sig: pcSig_(lastRow), rows: out });
    c.put('pcache|full', String(Date.now()), 21600);
    forget_('pcache');
  } finally { c.remove('pcache|building'); }
}
// السرعة: شيت المرور بيكبر ~١٣ ألف سطر في اليوم. القراية بتحصل مرة واحدة في الطلب (من أقدم وقت محتاجينه)،
// وأي طلب لوقت أحدث بيتفلتر منها بدل ما يقرا الشيت تاني. اللوحة كانت بتقرا الشيت كله ~٤ مرات.
function patrolsSince_(start) {
  return memo_('psince|' + start, function () {
    const base = _memo.pbase;
    if (base && base.start <= start) return base.rows.filter(function (p) { return p.at >= start; });
    const rows = patrolsRead_(start);
    if (!base || start < base.start) _memo.pbase = { start: start, rows: rows };
    return rows;
  });
}
/** تحميل مسبق لمرور الأسبوع اللي فيه اليوم ده (من السبت ٨ الصبح) قبل الحسابات اللي بتطلب أوقات كتير. */
function patrolsPreload_(day) {
  const sat = dayKey_(new Date(new Date(String(day).slice(0, 10) + 'T12:00:00Z').getTime() - weekPos_(day).dow * 864e5));
  patrolsSince_(shiftWindows_(sat).day[0]);
}
function patrolsRead_(start) {
  const pc = pcFor_(start);
  if (pc) {
    const out = [];
    for (let i = pc.rows.length - 1; i >= 0; i--) {
      const r = pc.rows[i], at = String(r[4]);
      if (at < start) break;
      out.push({ unit: String(r[1]).trim().toUpperCase(), sector: String(r[2]).trim(), at: at, role: String(r[7]).trim(), status: String(r[9]).trim(),
        id: String(r[0]), item: String(r[3]), by: String(r[5]), user: String(r[6] || '').trim().toLowerCase(), action: String(r[10] || ''), unitRaw: String(r[1]).trim(), count: r[11] === '' || r[11] == null ? '' : Number(r[11]) });
    }
    return out;
  }
  {
    const sh = patrolsSheet_(), last = sh.getLastRow(), out = [], STEP = 6000;
    for (let end = last; end >= 2; end -= STEP) {
      const from = Math.max(2, end - STEP + 1);
      const vals = sh.getRange(from, 1, end - from + 1, P_HEADERS.length).getValues();
      let older = false;
      for (let i = vals.length - 1; i >= 0; i--) {
        const r = vals[i], at = String(fmt_(r[4]));
        if (at < start) { older = true; continue; }
        out.push({ unit: String(r[1]).trim().toUpperCase(), sector: String(r[2]).trim(), at: at, role: String(r[7]).trim(), status: String(r[9]).trim(),
          id: String(r[0]), item: String(r[3]), by: String(r[5]), user: String(r[6] || '').trim().toLowerCase(), action: String(r[10] || ''), unitRaw: String(r[1]).trim(), count: r[11] === '' || r[11] == null ? '' : Number(r[11]) });
      }
      if (older) break;
    }
    return out;
  }
}
/** جدول المرور بتاع المشرف دلوقتي: الوحدات المطلوبة في ورديته في كل قطاع، واللي اتعمل منها. */
function mySchedule(token) {
  const u = auth_(token, 'patrol');
  const cs0 = currentShift_(u), ck = 'sch|' + u.username + '|' + cs0.start;
  return memo_(ck, function () {
    const hit = CacheService.getScriptCache().get(ck);
    if (hit) return JSON.parse(hit);
    const r = mySchedule_(u);
    try { CacheService.getScriptCache().put(ck, JSON.stringify(r), 60); } catch (e) {}   // دقيقة: المرور بيتعلّم أخضر على الموبايل على طول
    return r;
  });
}
function mySchedule_(u) {
  if (OVERSEE_UNITS[u.role]) return overseeSchedule_(u);
  const cs = currentShift_(u), dow = weekPos_(cs.day).dow;
  // كل القطاعات اللي في نطاق الحساب (مشرف إعمار والمشرف العام من غير قطاعات محددة = كل القطاعات)
  const secs = lists_().sectors.filter(function (s) { return inScope_(u, s); });
  // الوحدة «اتعملت» لو اتعمل عليها مرور في الوردية دي من نفس الجهة:
  // مشرف أمن إعمار بيتحسبله مروره هو بس، ومشرفين الأمن مرورهم بس (مرور إعمار مش بيتحسبلهم)
  const emaar = false, doneSet = {};   // الكل (حتى مشرف إعمار) بيشوف مرور مشرفين الأمن
  patrolsSince_(cs.start).forEach(function (p) {
    if (overseer_(p.role) === emaar) doneSet[p.sector + '|' + p.unit] = 1;
  });
  const heldSet = {};
  if (emaar) holdsSince_(cs.start).forEach(function (h) { if (h.role === ROLES.emaar) heldSet[h.sector + '|' + h.unit] = h.reason; });
  else { const ah = activeHolds_(); Object.keys(ah).forEach(function (k) { heldSet[k] = ah[k].reason; }); }
  return { shift: cs.shift, shiftLabel: SHIFTS[cs.shift], fromUser: cs.fromUser, day: cs.day, dayName: WEEK_DAYS[dow], start: cs.start,
    sectors: secs.map(function (s) {
      // وحدات الجدول + المترحّلة من أيام قبل كده ما اتمرش عليها (لمشرفين الأمن بس)
      const carry = !emaar && patrolActive_(s) ? carried_(s, cs.day, cs.shift) : [];
      const units = shiftPlan_(s, cs.day, cs.shift).concat(carry);
      const held = {};
      units.forEach(function (x) { const r = heldSet[s + '|' + x.toUpperCase()]; if (r && !doneSet[s + '|' + x.toUpperCase()]) held[x.toUpperCase()] = r; });
      const done = units.filter(function (x) { return doneSet[s + '|' + x.toUpperCase()] || held[x.toUpperCase()]; });
      // لو الوردية دي مفيهاش مشرف (إجازة/مفيش): وحداتها راحت للوردية التانية — بنقول مين شايلها
      const cv = coverage_()[s] || { day: 0, night: 0 }, other = cs.shift === 'day' ? 'night' : 'day';
      const cover = !cv[cs.shift] && cv[other] ? users_().filter(function (x) { return x.role === 'sec_sup' && x.active && !onLeave_(x) && x.shift !== cs.shift && (x.sectors || []).indexOf(s) >= 0; }).map(function (x) { return x.name; }) : [];
      const away = users_().filter(function (x) { return x.role === 'sec_sup' && x.active && onLeave_(x) && (x.sectors || []).indexOf(s) >= 0 && (!x.shift || x.shift === cs.shift); }).map(function (x) { return x.name; });
      // مرور تصاريح الأعمال: لوحده، كل يوم في الورديتين (لمشرفين الأمن)
      const pu = emaar ? [] : permitUnits_(s, cs.day), pDone = pu.filter(function (x) { const K = s + '|' + x.toUpperCase(); return doneSet[K] || heldSet[K]; });
      return { sector: s, open: patrolState_(u, s, true).open, units: units, done: done, held: held, carried: carry, permits: pu, permitsDone: pDone,
        movedTo: cover.length ? other : '', coverBy: cover, away: away, noSup: !cv.day && !cv.night };
    }) };
}
/** جدول ظابط الوردية / المشرف العام: في كل قطاع من قطاعاته، عينة وحدات (٢ أو ٣) عشوائية من اللي مشرفين الأمن
 *  مرّوا عليها في الوردية اللي فاتت (ولو مفيش، آخر ٣ أيام، ولو مفيش أي وحدة عليها متروكات).
 *  العينة ثابتة طول الوردية، و«اتعملت» = هو بنفسه مرّ عليها أو علّقها في الوردية دي. */
function overseeSchedule_(u, cs, end) {
  cs = cs || currentShift_(u); end = end || '9999';
  const dow = weekPos_(cs.day).dow, n = OVERSEE_UNITS[u.role];
  const prevStart = cs.shift === 'day' ? shiftWindows_(dayKey_(new Date(new Date(cs.day + 'T12:00:00Z').getTime() - 864e5))).night[0] : shiftWindows_(cs.day).day[0];
  const back3 = dayKey_(new Date(new Date(cs.day + 'T12:00:00Z').getTime() - 3 * 864e5)) + ' 00:00';
  const back7 = dayKey_(new Date(new Date(cs.day + 'T12:00:00Z').getTime() - 7 * 864e5)) + ' 00:00';
  // الوحدات اللي هو نفسه مرّ عليها في آخر ٧ أيام (قبل الوردية دي) ما تطلعلوش تاني طول ما فيه غيرها
  const mine = {};
  patrolsSince_(back7).forEach(function (p) { if (p.user === u.username && p.at < cs.start) mine[p.sector + '|' + p.unit] = 1; });
  const doneSet = {}, heldSet = {};
  patrolsSince_(cs.start).forEach(function (p) { if (p.user === u.username && p.at < end) doneSet[p.sector + '|' + p.unit] = 1; });
  holdsSince_(cs.start).forEach(function (h) { if (h.user === u.username && h.at < end) heldSet[h.sector + '|' + h.unit] = h.reason; });
  const secPat = patrolsSince_(back3).filter(function (p) { return !overseer_(p.role) && p.at < cs.start; });
  let secs = lists_().sectors.filter(function (s) { return inScope_(u, s) && patrolActive_(s); });
  const base = { shift: cs.shift, shiftLabel: SHIFTS[cs.shift], fromUser: cs.fromUser, day: cs.day, dayName: WEEK_DAYS[dow], start: cs.start, oversee: n };
  const need = OVERSEE_PICK[u.role];
  if (need && secs.length > need) {
    const picked = overseePicks_(u, cs.start);
    if (!picked) return Object.assign(base, { needPick: need, choices: secs, sectors: [] });
    secs = secs.filter(function (s) { return picked.indexOf(s) >= 0; });
    base.picked = true;
  }
  return Object.assign(base, {
    sectors: secs.map(function (s) {
      const live = {}; patrolUnits_(s).forEach(function (x) { live[x.toUpperCase()] = x; });
      const fresh = function (a) { return a.filter(function (x) { return !mine[s + '|' + x.toUpperCase()]; }); };
      const pick = function (since) { const m = {}; secPat.forEach(function (p) { if (p.sector === s && p.at >= since && live[p.unit]) m[p.unit] = live[p.unit]; }); return Object.keys(m).sort().map(function (k) { return m[k]; }); };
      const allLive = Object.keys(live).sort().map(function (k) { return live[k]; });
      // الأول: اللي مشرفين الأمن مرّوا عليها الوردية اللي فاتت وهو ما مرّش عليها الأسبوع ده، وبعدين آخر ٣ أيام، وبعدين أي وحدة
      let pool = fresh(pick(prevStart)); if (pool.length < n) pool = fresh(pick(back3)); if (pool.length < n) pool = fresh(allLive);
      if (pool.length < n) pool = pick(prevStart); if (pool.length < n) pool = pick(back3); if (pool.length < n) pool = allLive;
      const units = seededShuffle_(pool, hash32_(s + '|' + cs.start + '|' + u.username)).slice(0, n).sort(walkCmp_);
      const held = {};
      units.forEach(function (x) { const K = x.toUpperCase(), r = heldSet[s + '|' + K]; if (r && !doneSet[s + '|' + K]) held[K] = r; });
      const done = units.filter(function (x) { const K = x.toUpperCase(); return doneSet[s + '|' + K] || held[K]; });
      return { sector: s, open: patrolState_(u, s, true).open, units: units, done: done, held: held, carried: [], movedTo: '', coverBy: [], away: [], noSup: false };
    }) });
}
/** متابعة مرور ظابط الوردية والمشرف العام ليوم (الإدارة بس): لكل واحد في كل وردية المطلوب واللي اتعمل واللي فاته. */
function overseeReport(token, day) {
  auth_(token, ['admin']);
  day = /^\d{4}-\d{2}-\d{2}$/.test(String(day || '')) ? String(day) : currentShift_({}).day;
  const w = shiftWindows_(day), now = stamp_(new Date()), out = [];
  patrolsSince_(dayKey_(new Date(new Date(day + 'T12:00:00Z').getTime() - 7 * 864e5)) + ' 00:00');   // العينة بتبص ٧ أيام لورا
  users_().filter(function (x) { return x.active && OVERSEE_UNITS[x.role]; }).forEach(function (x) {
    (x.shift ? [x.shift] : ['day', 'night']).forEach(function (sh) {
      const a = w[sh][0], b = w[sh][1];
      if (a > now) return;
      const r = overseeSchedule_(x, { shift: sh, day: day, start: a, fromUser: !!x.shift }, b);
      const req = [], done = [], miss = [], held = [];
      (r.sectors || []).forEach(function (g) {
        const d = {}; g.done.forEach(function (u) { d[u.toUpperCase()] = 1; });
        g.units.forEach(function (u) {
          const K = u.toUpperCase(), o = { sector: g.sector, unit: u };
          req.push(o);
          if (g.held[K]) held.push(Object.assign({ reason: g.held[K] }, o)); else if (d[K]) done.push(o); else miss.push(o);
        });
      });
      // وحدات زيادة مرّ عليها برّه العينة
      const inReq = {}; req.forEach(function (o) { inReq[o.sector + '|' + o.unit.toUpperCase()] = 1; });
      const extra = {}; patrolsSince_(a).forEach(function (p) { if (p.user === x.username && p.at < b && !inReq[p.sector + '|' + p.unit]) extra[p.sector + '|' + p.unit] = 1; });
      out.push({ name: x.name, user: x.username, role: x.role, roleLabel: ROLES[x.role], shift: sh, live: now < b,
        needPick: !!r.needPick, picked: r.picked ? (r.sectors || []).map(function (g) { return g.sector; }) : null,
        required: req, done: done, held: held, missed: miss, extra: Object.keys(extra).length });
    });
  });
  out.sort(function (p, q) { return p.role === q.role ? (p.shift === q.shift ? p.name.localeCompare(q.name) : p.shift === 'day' ? -1 : 1) : p.role === 'shift_officer' ? -1 : 1; });
  return { day: day, rows: out };
}
/** أول مرة المرور اتلاحظ شغال في القطاع (الترحيل ما بيرجعش لقبلها). */
function patrolStart_(sector) {
  const m = memo_('pstartProps', function () { return PropertiesService.getScriptProperties().getProperties(); });
  const k = 'PSTART|' + sector;
  if (!m[k]) { m[k] = currentShift_({}).day + ' 00:00'; try { PropertiesService.getScriptProperties().setProperty(k, m[k]); } catch (e) {} }
  return m[k];
}
/** الوحدات المترحّلة لوردية (يوم + نهار/ليل): كانت في جدول نفس الوردية في آخر ٦ أيام ومحدش من مشرفين الأمن
 *  مرّ عليها ولا علّقها من ساعة ورديتها لحد بداية الوردية دي. بتفضل تترحّل يوم ورا يوم لحد ما حد يمر عليها. */
function carried_(s, day, sh) {
  const ck = 'carry3|' + s + '|' + day + '|' + sh + '|' + covSig_(s) + '|' + (PropertiesService.getScriptProperties().getProperty('P_VER') || ''), cache = CacheService.getScriptCache(), hit = cache.get(ck);
  if (hit) return JSON.parse(hit);
  const w0 = shiftWindows_(day)[sh][0], since = patrolStart_(s), base = new Date(day + 'T12:00:00Z').getTime(), days = [];
  // الترحيل جوه نفس أسبوع المرور بس (السبت → الجمعة): الأسبوع الجديد بيمر على القطاع كله من الأول
  const wk = weekPos_(day).week;
  for (let i = 1; i <= 6; i++) { const d = new Date(base - i * 864e5).toISOString().slice(0, 10); if (weekPos_(d).week === wk) days.push(d); }
  if (!days.length) return [];
  const first = shiftWindows_(days[days.length - 1])[sh][0], touched = {};
  const add = function (x) { if (x.sector === s && !overseer_(x.role) && x.at < w0) (touched[x.unit] = touched[x.unit] || []).push(x.at); };
  patrolsSince_(first).forEach(add); holdsSince_(first).forEach(add);
  const today = {}; shiftPlan_(s, day, sh).forEach(function (x) { today[x.toUpperCase()] = 1; });
  const out = [], seen = {};
  days.forEach(function (d) {
    const st = shiftWindows_(d)[sh][0];
    if (st < since) return;
    shiftPlan_(s, d, sh).forEach(function (x) {
      const K = x.toUpperCase();
      if (today[K] || seen[K]) return;
      if ((touched[K] || []).some(function (a) { return a >= st; })) return;
      seen[K] = 1; out.push(x);
    });
  });
  if (w0 <= stamp_(new Date())) cache.put(ck, JSON.stringify(out), 21600);
  return out;
}

/** الوحدات المترحّلة دلوقتي في كل قطاع: من أنهي يوم ووردية، مين كان المفروض يمر عليها، والسبب:
 *  «إجازة» = الوحدة أصلاً من جدول وردية مفيهاش مشرف (إجازة/مفيش) فراحت للوردية التانية ·
 *  «تأخير في المرور» = كانت في جدول مشرف موجود وما مرّش عليها في ورديتها. */
function carryReport(token, fresh) {
  const u = auth_(token, ['dash', 'events']);
  return (fresh ? freshCalc_ : cachedSWR_)('carry2|' + scopeSig_(u), 0, function () { return carryReport_(u); });
}
function carryReport_(u) {
  const today = currentShift_({}).day, now = stamp_(new Date());
  return (function () {
    patrolsPreload_(today);
    const out = [];
    lists_().sectors.filter(function (s) { return inScope_(u, s) && patrolActive_(s); }).forEach(function (s) {
      const cv = coverage_()[s] || { day: 0, night: 0 };
      const names = function (sh, leave) { return users_().filter(function (x) { return x.role === 'sec_sup' && x.active && (x.sectors || []).indexOf(s) >= 0 && (!x.shift || x.shift === sh) && (leave ? onLeave_(x) : !onLeave_(x)); }).map(function (x) { return x.name; }); };
      ['day', 'night'].forEach(function (sh) {
        if (shiftWindows_(today)[sh][0] > now) return;
        const list = carried_(s, today, sh); if (!list.length) return;
        const K = {}; list.forEach(function (x) { K[x.toUpperCase()] = x; });
        // يوم الأصل: أقدم يوم في آخر ٦ أيام كانت الوحدة فيه في جدول الوردية دي، وورديتها الأصلية في الجدول
        const origin = {};
        for (let i = 6; i >= 1; i--) {
          const d = dayKey_(new Date(new Date(today + 'T12:00:00Z').getTime() - i * 864e5));
          const p = weekPlan_(s, d)[weekPos_(d).dow];
          shiftPlan_(s, d, sh).forEach(function (x) {
            const k = x.toUpperCase(); if (!K[k] || origin[k]) return;
            origin[k] = { day: d, native: p[sh].some(function (y) { return y.toUpperCase() === k; }) ? sh : (sh === 'day' ? 'night' : 'day') };
          });
        }
        const groups = {};
        Object.keys(K).forEach(function (k) {
          const o = origin[k] || { day: '', native: sh };
          const leave = o.native !== sh || !cv[o.native];
          const g = groups[leave ? 'leave' : 'late'] = groups[leave ? 'leave' : 'late'] || { reason: leave ? 'إجازة' : 'تأخير في المرور', units: [], from: '' };
          g.units.push(K[k]); if (o.day && (!g.from || o.day < g.from)) g.from = o.day;
        });
        Object.keys(groups).forEach(function (r) {
          const g = groups[r], leave = r === 'leave';
          out.push({ sector: s, shift: sh, reason: g.reason, from: g.from, units: g.units.sort(walkCmp_),
            responsible: leave ? names(sh, false) : names(sh, false),
            away: leave ? names(sh === 'day' ? 'night' : 'day', true).concat(names(sh, true)).filter(function (x, i, a) { return a.indexOf(x) === i; }) : [] });
        });
      });
    });
    return { day: today, asOf: stamp_(new Date()), rows: out.sort(function (a, b) { return b.units.length - a.units.length; }) };
  })();
}
/** جدول الأسبوع كامل لقطاع (للإدارة والمتابعة). week: 0 = الأسبوع ده، 1 = الجاي، -1 = اللي فات */
function weekSchedule(token, sector, week) {
  const u = auth_(token, ['admin', 'dash', 'units']);
  mustScope_(u, sector);
  const today = dayKey_(new Date()), wp = weekPos_(today);
  const satMs = Date.UTC(2026, 0, 3, 12) + ((wp.week + (Number(week) || 0)) * 7) * 864e5;
  const plan = weekPlan_(sector, new Date(satMs).toISOString().slice(0, 10));
  return { sector: sector, total: patrolUnits_(sector).length, days: plan.map(function (p, i) {
    const dt = new Date(satMs + i * 864e5).toISOString().slice(0, 10);
    return { date: dt, name: WEEK_DAYS[i], today: dt === today, day: p.day, night: p.night };
  }) };
}
/** الوحدة اتحصرت ومفيهاش متروكات (أو شيل العلامة). */
function markEmpty(token, sector, unit, on, reason, note) {
  const u = auth_(token, 'add');
  if (on) { reason = String(reason || '').trim(); if (emptyReasons_().indexOf(reason) < 0) throw new Error('اختار السبب.'); }
  sector = clean_(sector); mustScope_(u, sector);
  unit = canonUnit_(sector, unit) || clean_(unit);
  mustUnit_(unit, sector);
  const lock = LockService.getScriptLock(); lock.waitLock(LOCK_WAIT);
  try {
    forget_('empty');
    const hit = emptyUnits_().filter(function (x) { return x.sector === sector && x.unit.toUpperCase() === unit.toUpperCase(); });
    if (on && !hit.length) emptySheet_().appendRow([sector, unit, u.name, u.username, "'" + stamp_(new Date()), reason, clean_(note, 300)]);
    if (!on) hit.reverse().forEach(function (x) { emptySheet_().deleteRow(x.row); });
    forget_('empty'); countChanged_();
  } finally { lock.releaseLock(); }
  return sectorProgress_(sector);
}

/** تعديل سبب «مفيش متروكات» (اللي علّمها أو اللي معاه صلاحية التعديل). */
function setEmptyReason(token, sector, unit, reason, note) {
  const u = auth_(token, 'add');
  sector = clean_(sector); mustScope_(u, sector);
  reason = String(reason || '').trim();
  if (emptyReasons_().indexOf(reason) < 0) throw new Error('اختار السبب.');
  forget_('empty');
  const hit = emptyUnits_().filter(function (x) { return x.sector === sector && x.unit.toUpperCase() === String(unit || '').trim().toUpperCase(); })[0];
  if (!hit) throw new Error('الوحدة دي مش متعلّمة «مفيش متروكات».');
  if (hit.user !== u.username && !can_(u, 'edit')) throw new Error('مش مسموح لحسابك تعدّل علامة حد تاني.');
  note = clean_(note, 300);
  if (hit.reason === reason && hit.note === note) return { ok: true };
  emptySheet_().getRange(hit.row, X_HEADERS.indexOf('السبب') + 1, 1, 2).setValues([[reason, note]]);
  editsSheet_().appendRow(["'" + stamp_(new Date()), u.username, '—', 'سبب «مفيش متروكات» — ' + hit.unit, hit.reason, reason]);
  forget_('empty'); countChanged_();
  return { ok: true };
}

function reviewList(token) {
  const u = auth_(token, 'review');
  const all = scopedEntries_(u);
  return {
    pending: all.filter(function (e) { return e.supStatus === SUP.pending; }).slice(0, 300).map(clientEntry_),
    done: all.filter(function (e) { return e.supStatus !== SUP.pending && e.supDate; })
      .sort(function (a, b) { return a.supDate < b.supDate ? 1 : -1; }).slice(0, 20).map(clientEntry_)
  };
}

/** اعتماد المشرف = المطابقة النهائية (زي النموذج التجريبي). */
function review(token, id, approve) {
  const u = auth_(token, 'review');
  const lock = LockService.getScriptLock(); lock.waitLock(LOCK_WAIT);
  try {
    const e = entry_(id);
    if (!e) throw new Error('القيد ده مش موجود.');
    mustScope_(u, e.sector);
    if (e.supStatus !== SUP.pending) throw new Error('القيد ده اتراجع قبل كده (' + e.supStatus + ').');
    const sh = entriesSheet_(), now = stamp_(new Date());
    const set = function (h, v) { sh.getRange(e.row, EC[h] + 1).setValue(v); };
    set('حالة المشرف', approve ? SUP.approved : SUP.rejected); set('المشرف', u.name); set('تاريخ المراجعة', "'" + now);
    set('حالة المطابقة', approve ? HO.done : HO.none); set('تاريخ المطابقة', approve ? "'" + now : ''); entriesChanged_();
  } finally { lock.releaseLock(); }
  return reviewList(token);
}

/** العناصر المعتمدة للمرور عليها، الأقدم مرور الأول. */
function patrolList(token, sector, unit, mineOnly) {
  const u = auth_(token, 'patrol');
  // مشرف الأمن بيمر على وحدات قطاعاته كلها (اللي سجّلها هو أو زميله في الوردية التانية)
  if (!sector && !mineOnly) throw new Error('اختار القطاع الأول.');
  if (sector) mustScope_(u, sector);
  unit = String(unit || '').trim().toLowerCase();
  const open = {};
  lists_().sectors.forEach(function (s) { if (inScope_(u, s) && patrolState_(u, s, true).open) open[s] = 1; });
  let pool = entries_().filter(function (e) {
    return e.hoStatus === HO.done && Number(e.qty) > 0 && (!sector || e.sector === sector) && inScope_(u, e.sector) && (!mineOnly || !!scope_(u) || e.guardUser === u.username);
  }).filter(function (e) { return open[e.sector] || u.role === 'admin'; });
  if (unit) pool = matchUnit_(pool, unit);
  const list = pool.map(clientEntry_);
  list.sort(function (a, b) { return (b.daysSince === null ? 1e9 : b.daysSince) - (a.daysSince === null ? 1e9 : a.daysSince); });
  return list.slice(0, 1500);
}

/** البحث برقم الوحدة: الوحدة نفسها بالظبط لو موجودة (6 مش بتجيب 64 ولا 60).
 *  لو مكتوب جزء: الوحدات اللي آخر رقم فيها = المكتوب (TH-TH-6)، وإلا أي وحدة فيها المكتوب. */
function matchUnit_(pool, unit) {
  const q = String(unit || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const low = function (e) { return String(e.unit).trim().toLowerCase().replace(/\s+/g, ' '); };
  const exact = pool.filter(function (e) { return low(e) === q; });
  if (exact.length) return exact;
  const tail = pool.filter(function (e) { const v = low(e); return v.slice(-q.length - 1) === '-' + q || v.slice(-q.length - 1) === ' ' + q; });
  if (tail.length) return tail;
  return pool.filter(function (e) { return low(e).indexOf(q) >= 0; });
}

/** تاب المرور في طلب واحد بدل ٣ (كلهم بيستخدموا نفس قراية القيود جوه الطلب). */
function patrolBundle(token, sector, unit, mineOnly, withSchedule, schOnly) {
  const u = auth_(token, 'patrol'), cs = currentShift_(u), holds = {}, ah = activeHolds_();
  // تعليق الوردية دي بيتشال لو حد من مشرفين الأمن مرّ فعلاً على الوحدة بعده
  const lastP = {};
  patrolsSince_(cs.start).forEach(function (p) { if (!overseer_(p.role) || p.user === u.username) { const k = p.sector + '|' + p.unit; if (p.at > (lastP[k] || '')) lastP[k] = p.at; } });
  holdsSince_(cs.start).forEach(function (h) { const k = h.sector + '|' + h.unit; if (inScope_(u, h.sector) && h.role === ROLES[u.role] && !(lastP[k] >= h.at)) holds[k] = h; });
  Object.keys(ah).forEach(function (k) { if (inScope_(u, ah[k].sector)) holds[k] = ah[k]; });
  // «وحدات جدولي بس»: الفلترة على السيرفر، فبيوصل الموبايل بنود الجدول بس بدل كل بنود القطاع
  const needSch = withSchedule || (schOnly && !String(unit || '').trim());
  const sch = needSch ? mySchedule(token) : null;
  let list = patrolList(token, sector, unit, mineOnly);
  if (schOnly && !String(unit || '').trim() && sch) {
    const inSch = {}, set = {};
    sch.sectors.forEach(function (x) { inSch[x.sector] = 1; x.units.concat(x.permits || []).forEach(function (n) { set[x.sector + '|' + n.toUpperCase()] = 1; }); });
    list = list.filter(function (e) { return !inSch[e.sector] || set[e.sector + '|' + String(e.unit).toUpperCase()]; });
  }
  return { list: list, locks: patrolLocks(token), sched: withSchedule ? sch : null, holds: holds, holdReasons: HOLD_REASONS };
}

// المرور من غير قفل: السطر في شيت المرور بيتضاف بـ appendRow (آمنة لو اتنين كتبوا في نفس اللحظة)،
// والخانات اللي بتتكتب في صف البند نفسه (رقم الصف ثابت لأن المسح بيعلّم بس، مش بيشيل الصف).
// مشرف أمن إعمار بيتابع المرور زي الإدارة ومش بيمر على وحدات بنفسه
function noEmaarPatrol_(u) { if (u.role === 'emaar') throw new Error('مشرف أمن إعمار بيتابع المرور بس، ومش بيسجّل مرور على الوحدات.'); }
function patrol(token, id, status, action, count) {
  forget_('entries');
  const u = auth_(token, 'patrol'); noEmaarPatrol_(u);
  const fx = { qty: false, flags: [] };
  patrolOne_(u, id, status, action, count, stamp_(new Date()), {}, fx);
  patrolAfter_(fx);
  return { ok: true };
}
/** السرعة: الموبايل بيجمّع ضغطات المرور (كل ~ثانية) ويبعتها في طلب واحد بدل طلب لكل بند،
 *  فلو مشرفين كتير بيمروا في نفس الوقت السيرفر بيشتغل على طلبات أقل بكتير. النتيجة لكل بند لوحدها. */
function patrolBatch(token, items) {
  forget_('entries');
  const u = auth_(token, 'patrol'); noEmaarPatrol_(u);
  items = (items || []).slice(0, 100);
  const now = stamp_(new Date()), states = {}, fx = { qty: false, flags: [] };
  const out = items.map(function (it) {
    try { patrolOne_(u, String(it && it.id || ''), it && it.status, it && it.action, it && it.count, clientAt_(it && it.at, now), states, fx); return { ok: true }; }
    catch (e) { return { ok: false, err: e.message || String(e) }; }
  });
  if (out.some(function (x) { return x.ok; })) patrolAfter_(fx);
  return out;
}
/** وقت الضغطة الحقيقي من الموبايل (المرور اللي اتحفظ لما النت كان فاصل): بيتقبل لو مش في المستقبل ومش أقدم من ١٢ ساعة. */
function clientAt_(at, now) {
  at = String(at || '').trim();
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(at) || at > now) return now;
  return at >= stamp_(new Date(Date.now() - 12 * 3600e3)) ? at : now;
}
/** بعد التسجيل: الكاش مرة واحدة للطلب كله، والإيميلات في الآخر بعد ما كل حاجة اتسجلت. */
function patrolAfter_(fx) {
  if (fx.qty) entriesChanged_(); else entriesTouched_();
  recentPatrolsChanged_();
  if (fx.flags.length) { flagsChanged_(); fx.flags.forEach(function (f) { alertMissing_.apply(null, f); }); }
}
function patrolOne_(u, id, status, action, count, now, states, fx) {
  if (FIELD.indexOf(status) < 0) throw new Error('حالة غير صحيحة.');
  action = status === 'موجود' ? '' : clean_(action, 500);
  if (status !== 'موجود' && !action) throw new Error('اكتب الإجراء المتخذ.');
  const e = entry_(id);
  if (!e) throw new Error('القيد ده مش موجود.');
  mustScope_(u, e.sector);
  if (e.hoStatus !== HO.done) throw new Error('القيد ده لسه ما اتعتمدش.');
  if (!(e.sector in states)) states[e.sector] = patrolState_(u, e.sector, true);
  const ps = states[e.sector];
  if (!ps.open) throw new Error(ps.why === 'closed' ? 'الإدارة قافلة المرور الدوري في القطاع ده دلوقتي.' : 'المرور الدوري في القطاع ده هيتفتح بعد ما كل وحداته تتحصر.');
  // البند فيه كمية: المشرف بيحدد كام واحد منها مفقود/تالف (مثال: ٤ من ١١)
  const total = Number(e.qty) || 1;
  let n = status === 'موجود' ? '' : Math.round(Number(count) || total);
  if (n !== '' && (n < 1 || n > total)) throw new Error('العدد لازم يبقى من ١ لـ ' + total + '.');
  if (!writePatrol_(e, status, action, u, now, n)) return;   // نفس المرور اتسجل من شوية (إعادة محاولة): ما يتكررش ولا يفتح بلاغ تاني
  // مفقود: الكمية بتقل بالعدد المفقود، والبلاغ بيفضل مفتوح لحد ما الإدارة تقفله (اتلقوا = الكمية ترجع)
  if (status === 'مفقود' && !overseer_(ROLES[u.role])) { openCase_(e, n, action, u, now); fx.qty = true; }   // الكمية اتغيرت
  if (status !== 'موجود') fx.flags.push([e, status, u, action, n]);
}
// المرور المتكرر (ديسمبر ٢٠٢٦): حوالي ٣% من سطور المرور كانت نفس البند ونفس المشرف ونفس الحالة في نفس الدقيقة —
// الطلب بيتأخر، الموبايل بيعيد المحاولة، والسيرفر يكون كتب السطر أصلًا. دلوقتي نفس المرور خلال ٣ دقايق بيتعدّى من غير ما يتكتب تاني.
const PATROL_DUP_SEC = 180;
function writePatrol_(e, status, action, u, now, count) {
  const dk = 'pw|' + e.id + '|' + u.username + '|' + status, c = CacheService.getScriptCache();
  try { if (c.get(dk)) return false; c.put(dk, '1', PATROL_DUP_SEC); } catch (x) {}
  patrolsSheet_().appendRow([e.id, e.unit, e.sector, e.item, "'" + now, u.name, u.username, ROLES[u.role], u.company || '', status, action || '', count === undefined ? '' : count]);
  // مرور مشرف أمن إعمار بيتحسب لوحده: بيتسجل في شيت المرور (والسجل ولقطات الكاميرات)،
  // بس مش بيغيّر «آخر مرور» على البند، علشان ما يتحسبش لمشرف الأمن ولا يمسح تأخيره.
  if (overseer_(ROLES[u.role])) return true;   // مرور المتابعة (إعمار / ظابط الوردية / المشرف العام) بيتسجل لوحده
  // الحالة الميدانية + آخر مرور + آخر مرور بواسطة: جنب بعض، فكتابة واحدة بدل ٣
  entriesSheet_().getRange(e.row, EC['الحالة الميدانية'] + 1, 1, 3)
    // البلاغ (مفقود/تالف) بيتاخد فيه الإجراء وقت التسجيل، فمش بيفضل معلّق على البند:
    // بيتسجل في شيت المرور بالإجراء، والبند بيرجع عادي ويظهر في المرور الجاي من جديد
    .setValues([['', "'" + now, u.name + ' (' + ROLES[u.role] + ')']]);
  return true;
}
/** «كل البنود لسه موجودة»: كل بنود الوحدة في طلب واحد. */
function patrolMany(token, ids) {
  forget_('entries');
  const u = auth_(token, 'patrol'); noEmaarPatrol_(u);
  ids = (ids || []).map(String).filter(function (x, i, a) { return x && a.indexOf(x) === i; }).slice(0, 300);
  if (!ids.length) return { ok: true, n: 0 };
  const first = entry_(ids[0]);
  if (!first) throw new Error('القيد ده مش موجود.');
  // بحث واحد على الوحدة بدل بحث لكل بند
  const sh = entriesSheet_(), last = sh.getLastRow(), byId = {};
  sh.getRange(2, EC['رقم الوحدة'] + 1, last - 1, 1).createTextFinder(first.unit).matchEntireCell(true).findAll().forEach(function (c) {
    const r = sh.getRange(c.getRow(), 1, 1, E_HEADERS.length).getValues()[0].map(fmt_);
    if (liveRow_(r)) byId[String(r[EC['رقم القيد']])] = rowToEntry_(r, c.getRow());
  });
  const states = {}, now = stamp_(new Date());
  let n = 0;
  ids.forEach(function (id) {
    const e = byId[id] || entry_(id);
    if (!e || e.hoStatus !== HO.done || !inScope_(u, e.sector)) return;
    if (!(e.sector in states)) states[e.sector] = patrolState_(u, e.sector, true);
    if (!states[e.sector].open) return;
    writePatrol_(e, 'موجود', '', u, now); n++;
  });
  if (!n) { const s0 = states[first.sector]; if (s0 && !s0.open) throw new Error(s0.why === 'closed' ? 'الإدارة قافلة المرور الدوري في القطاع ده دلوقتي.' : 'المرور الدوري في القطاع ده هيتفتح بعد ما كل وحداته تتحصر.'); }
  entriesTouched_(); recentPatrolsChanged_();
  return { ok: true, n: n };
}

/** إيميل فوري للمكتب الرئيسي والمشرفين (اللي عليهم إيميل) لما حاجة تتسجل مفقودة أو تالفة. */
function alertMissing_(e, status, u, action, count) {
  const cnt = count && Number(e.qty) > 1 ? ' ' + count + ' من ' + e.qty : '';
  try {
    let to = users_().filter(function (x) { return x.active && x.email && (x.role === 'admin' || x.role === 'general_supervisor') && inScope_(x, e.sector); }).map(function (x) { return x.email; });
    if (!to.length) { try { to = [Session.getEffectiveUser().getEmail()]; } catch (err) {} }
    if (!to.length || !to[0]) return;
    const body = '<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif">' +
      '<h3 style="color:#A93D28">⚠ بلاغ: ' + esc_(e.item) + ' — ' + esc_(status) + esc_(cnt) + '</h3>' +
      '<p>الوحدة <b>' + esc_(e.unit) + '</b> (' + esc_(e.sector) + ') · الكمية ' + e.qty + ' · قيد ' + esc_(e.id) + '</p>' +
      (action ? '<p><b>الإجراء المتخذ:</b> ' + esc_(action) + '</p>' : '') +
      '<p>سجّله: ' + esc_(u.name) + ' (' + esc_(ROLES[u.role]) + (u.company ? ' — ' + esc_(u.company) : '') + ') · ' + stamp_(new Date()) + '</p>' +
      '<p>افتح تطبيق متابعة المتروكات للمتابعة.</p></div>';
    MailApp.sendEmail({ to: to.join(','), subject: '⚠ متروكات: ' + e.item + ' ' + status + cnt + ' — وحدة ' + e.unit, htmlBody: body,
      body: e.item + ' — ' + status + cnt + ' — وحدة ' + e.unit + ' (' + e.sector + ')' + (action ? ' — الإجراء المتخذ: ' + action : '') });
  } catch (err) {}
}

// «جولاتي الأخيرة»: آخر ٨٠٠ مرور بتتقري مرة وتتحفظ لكل المشرفين (لحد ما حد يسجّل مرور جديد، أو ٥ دقايق)،
// بدل ما كل مشرف يقرا شيت المرور لوحده كل شوية
function recentPatrolsChanged_() { try { CacheService.getScriptCache().put('precent|ver', String(Date.now()) + Math.random(), 21600); } catch (e) {} }
function recentPatrolRows_() {
  let v = ''; try { v = CacheService.getScriptCache().get('precent|ver') || ''; } catch (e) {}
  const tag = v + '|' + Math.floor(Date.now() / 300000);
  const hit = cacheGetBig_('precent', tag);
  if (hit) return hit;
  const sh = patrolsSheet_(), last = sh.getLastRow();
  const rows = last < 2 ? [] : values_(sh, P_HEADERS.length, Math.max(2, last - 799));
  cachePutBig_('precent', tag, rows);
  return rows;
}
// «جولاتي الأخيرة»: آخر ٨٠٠ سطر مرور كانوا بيغطوا أقل من ساعة شغل (كل المشرفين)، فجولات المشرف كانت بتختفي.
// دلوقتي: لو مالقاش ٣٠ سطر ليه في الآخر، بيدوّر على اسمه في عمود الحساب ويجيب آخر ٣٠ سطر ليه.
function myPatrols(token) {
  const u = auth_(token, 'patrol');
  const mine = recentPatrolRows_().slice().reverse().filter(function (r) { return r[6] === u.username; });
  if (mine.length >= 30) return mine.slice(0, 30).map(function (r) { return patrolObj_(r); });
  const sh = patrolsSheet_(), last = sh.getLastRow();
  if (last < 2) return [];
  const hits = sh.getRange(2, 7, last - 1, 1).createTextFinder(u.username).matchEntireCell(true).findAll();
  return hits.slice(-30).reverse().map(function (c) { return patrolObj_(sh.getRange(c.getRow(), 1, 1, P_HEADERS.length).getValues()[0].map(fmt_)); });
}
function patrolObj_(r, row) {
  return { id: String(r[0]), unit: String(r[1]), sector: String(r[2]), item: String(r[3]), date: String(r[4]), by: String(r[5]), role: String(r[7]), company: String(r[8] || ''), status: String(r[9]),
    action: String(r[10] || ''), user: String(r[6] || ''), row: row || 0, count: r[11] === '' || r[11] == null ? '' : Number(r[11]) };
}

// ================================================================ متابعة الالتزام بجدول المرور
/** ورديات «يوم المرور»: النهار ٨ص–٨م، والليل ٨م لحد ٨ص اليوم اللي بعده. */
function shiftWindows_(day) {
  const next = dayKey_(new Date(new Date(day + 'T12:00:00Z').getTime() + 864e5));
  return { day: [day + ' ' + pad_(SHIFT_START.day) + ':00', day + ' ' + pad_(SHIFT_START.night) + ':00'],
           night: [day + ' ' + pad_(SHIFT_START.night) + ':00', next + ' ' + pad_(SHIFT_START.day) + ':00'] };
}
/** لكل قطاع (المرور فيه شغال) ولكل وردية في اليوم ده: الوحدات المطلوبة في الجدول، اللي اتعملت، المعلّقة، اللي ما اتمرش عليها، ومين مرّ.
 *  مرور مشرفين إعمار مش بيتحسب هنا (بيتحسب لوحده). rows/holds: سطور المرور والتعليقات من بداية اليوم أو قبل كده. */
function compliance_(u, day, rows, holds) {
  const w = shiftWindows_(day), now = stamp_(new Date()), ah = activeHolds_(), dow = weekPos_(day).dow;
  return lists_().sectors.filter(function (s) { return inScope_(u, s) && patrolActive_(s); }).map(function (s) {
    const plan = { day: shiftPlan_(s, day, 'day'), night: shiftPlan_(s, day, 'night') }, out = { sector: s }, cv = coverage_()[s] || { day: 0, night: 0 };
    ['day', 'night'].forEach(function (sh) {
      const a = w[sh][0], b = w[sh][1];
      if (a > now) { out[sh] = null; return; }                        // الوردية لسه ما بدأتش
      const did = {}, names = {}, heldIn = {};
      rows.forEach(function (p) {
        if (p.sector !== s || overseer_(p.role) || p.at < a || p.at >= b) return;
        did[p.unit] = 1; (names[p.by] = names[p.by] || {})[p.unit] = 1;
      });
      holds.forEach(function (h) { if (h.sector === s && !overseer_(h.role) && h.at >= a && h.at < b) heldIn[h.unit] = h.reason; });
      const carry = carried_(s, day, sh), isC = {};
      carry.forEach(function (x) { isC[x.toUpperCase()] = 1; });
      const r = { planned: plan[sh].length + carry.length, carried: carry.length, done: 0, held: 0, missing: [], missingCarried: [], live: now < b, noSup: !cv[sh], mergedTo: !cv[sh] && cv[sh === 'day' ? 'night' : 'day'] ? (sh === 'day' ? 'night' : 'day') : '',
        names: Object.keys(names).map(function (n) { return { name: n, units: Object.keys(names[n]).length }; }) };
      plan[sh].concat(carry).forEach(function (x) {
        const K = x.toUpperCase(), act = ah[s + '|' + K];
        if (did[K]) r.done++;
        else if (heldIn[K] || (act && act.at < b)) r.held++;
        else { r.missing.push(x); if (isC[K]) r.missingCarried.push(x); }
      });
      out[sh] = r;
    });
    return out;
  });
}
/** شاشة «مين مرّ ومين ما مرّش» ليوم معيّن. */
function patrolCompliance(token, day, fresh) {
  const u = auth_(token, ['dash', 'events']);
  day = /^\d{4}-\d{2}-\d{2}$/.test(String(day || '')) ? String(day) : currentShift_({}).day;
  const w = shiftWindows_(day);
  return (fresh ? freshCalc_ : cachedSWR_)('pcomp2|' + day + '|' + scopeSig_(u), 0, function () { return patrolCompliance_(u, day); });
}
function patrolCompliance_(u, day) {
  const w = shiftWindows_(day);
  patrolsPreload_(day);
  return { day: day, asOf: stamp_(new Date()), sectors: compliance_(u, day, patrolsSince_(w.day[0]), holdsSince_(w.day[0])) };
}
/** نسبة الالتزام بالجدول في آخر ٧ أيام (الورديات اللي خلصت بس). */
/** الالتزام بجدول الأسبوع الحالي (من السبت ٨ الصبح): كل وحدة بتتحسب مرة واحدة —
 *  الوحدات اللي ميعادها في الجدول جه وخلص لحد دلوقتي، وكام منها مشرف أمن مرّ عليها (أو علّقها) في الأسبوع ده. */
function complianceWeek_(u) {
  const today = currentShift_({}).day, pos = weekPos_(today), now = stamp_(new Date()), days = [];
  for (let i = pos.dow; i >= 0; i--) days.push(dayKey_(new Date(new Date(today + 'T12:00:00Z').getTime() - i * 864e5)));
  const start = shiftWindows_(days[0]).day[0];
  patrolsSince_(start);
  const did = {};
  patrolsSince_(start).forEach(function (p) { if (!overseer_(p.role)) did[p.sector + '|' + p.unit] = 1; });
  holdsSince_(start).forEach(function (h) { if (!overseer_(h.role)) did[h.sector + '|' + h.unit] = 1; });
  Object.keys(suspended_()).forEach(function (k) { did[k] = 1; });
  const due = {}; let shifts = 0;
  lists_().sectors.filter(function (s) { return inScope_(u, s) && patrolActive_(s); }).forEach(function (s) {
    days.forEach(function (d) {
      const w = shiftWindows_(d);
      ['day', 'night'].forEach(function (sh) {
        if (w[sh][1] > now) return;                                   // الوردية لسه ما خلصتش
        const pl = shiftPlan_(s, d, sh); if (!pl.length) return;
        shifts++; pl.forEach(function (x) { due[s + '|' + x.toUpperCase()] = 1; });
      });
    });
  });
  const K = Object.keys(due), ok = K.filter(function (k) { return did[k]; }).length;
  return { planned: K.length, ok: ok, shifts: shifts, from: days[0], pct: K.length ? Math.round(ok / K.length * 100) : null };
}

/** سجل جولات المرور بالزيارة (الوحدة ككل): فلتر باليوم والقطاع والوحدة. اليوم = من ٨ص لـ ٨ص اليوم اللي بعده. */
function patrolVisits(token, f) {
  const u = auth_(token, 'events');
  f = f || {};
  return cachedFor_('pvis|' + scopeSig_(u) + '|' + JSON.stringify(f), 60, function () { return patrolVisits_(u, f); });   // دقيقة
}
function patrolVisits_(u, f) {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(f.day || '')) ? String(f.day) : currentShift_({}).day;
  const w = shiftWindows_(day), a = w.day[0], b = w.night[1];
  const sec = String(f.sector || '').trim(), uq = String(f.unit || '').trim().toUpperCase();
  const keep = function (x) { return x.at >= a && x.at < b && inScope_(u, x.sector) && (!sec || x.sector === sec) && (!uq || x.unit.indexOf(uq) >= 0); };
  const map = {}, order = [];
  const visit = function (x) {
    const k = x.sector + '|' + x.unit + '|' + x.user;
    let v = map[k];
    if (!v) { v = map[k] = { sector: x.sector, unit: x.unitRaw || x.unit, by: x.by, user: x.user, role: x.role, first: x.at, last: x.at, n: 0, missing: 0, damaged: 0, items: [], hold: null }; order.push(v); }
    if (x.at < v.first) v.first = x.at;
    if (x.at > v.last) v.last = x.at;
    return v;
  };
  patrolsSince_(a).forEach(function (p) {
    if (!keep(p)) return;
    const v = visit(p);
    v.n++; if (p.status === 'مفقود') v.missing++; if (p.status === 'تالف') v.damaged++;
    const fb = (p.status === 'مفقود' || p.status === 'تالف') ? fbMap_()[flagKey_(p)] : null;
    v.items.push({ item: p.item, status: p.status + (p.count ? ' ' + p.count : ''), action: p.action, at: p.at, fb: fb ? fb.result + (fb.note ? ' — ' + fb.note : '') : (p.status === 'موجود' ? '' : 'لسه مفيش رد') });
  });
  holdsSince_(a).forEach(function (h) { if (keep(h)) visit(h).hold = { reason: h.reason, note: h.note, at: h.at }; });
  const cams = camMap_();
  order.sort(function (x, y) { return x.first < y.first ? 1 : -1; });
  return { day: day, archivedBefore: PropertiesService.getScriptProperties().getProperty('ARCH_BEFORE') || '', visits: order.slice(0, 400).map(function (v) { return withCam_(v, v.first, v.unit, v.user, cams); }) };
}

function patrolEvents(token, limit) {
  const u = auth_(token, 'events');
  const sh = patrolsSheet_(), last = sh.getLastRow();
  limit = Math.min(Number(limit) || 40, 500);
  const span = scope_(u) ? limit * 10 : limit, from = Math.max(2, last - span + 1);
  const cams = camMap_();
  return values_(sh, P_HEADERS.length, from).map(function (r, i) { return patrolObj_(r, from + i); }).reverse()
    .filter(function (p) { return inScope_(u, p.sector); }).slice(0, limit).map(function (p) { return withCam_(p, p.date, p.unit, p.user, cams); });
}

/** لوحة المتابعة: الأرقام، الالتزام، التوزيع، والتنبيهات. */
// لوحة المتابعة تقيلة (بتعدّي على كل القيود والمرور بتاع أسبوع): النتيجة بتتحفظ ٥ دقايق لكل نطاق (الإدارة / قطاعات المستخدم)،
// فلو أكتر من حد فتحها أو عمل تحديث، مش كل مرة السيرفر يعيد الحساب ويبطّأ المشرفين اللي بيسجّلوا
function scopeSig_(u) { return u.role === 'admin' ? 'all' : u.role + ':' + (u.sectors || []).slice().sort().join(','); }
function cachedFor_(name, seconds, fn) {
  const tag = String(Math.floor(Date.now() / (seconds * 1000)));
  const hit = cacheGetBig_(name, tag);
  if (hit) return hit;
  const v = fn();
  cachePutBig_(name, tag, v);
  return v;
}
// لوحة المتابعة: النسخة الجاهزة بتتستخدم لحد ١٠ دقايق، والتسخين (warmCache) بيجددها في الخلفية كل ~٥ دقايق
// للإدارة ولكل نطاقات الحسابات اللي معاها اللوحة، فمحدش بيستنى الحساب التقيل وهو فاتح.
const DASH_MAX_AGE = 10 * 60000;
// fresh: الصفحة بتطلب النسخة الجاهزة الأول (فورًا) وبعدها fresh=true فتتحسب من جديد (إلا لو اتحسبت في آخر ٣٠ ثانية)
function dashboard(token, fresh) {
  const u = auth_(token, 'dash');
  try { CacheService.getScriptCache().put('dseen|' + scopeSig_(u), '1', 3600); } catch (e) {}   // التسخين بيجهّز اللوحة للنطاقات اللي اتفتحت آخر ساعة بس
  if (fresh) return freshCalc_('dash2|' + scopeSig_(u), function () { return dashboard_(u); });
  return cachedSWR_('dash2|' + scopeSig_(u), DASH_MAX_AGE, function () { return dashboard_(u); });
}
const FRESH_MS = 30000;
function freshCalc_(name, a, b) {
  const fn = typeof a === 'function' ? a : b;   // نفس شكل cachedSWR_(name, maxAge, fn)
  let meta = null; try { meta = JSON.parse(CacheService.getScriptCache().get(name + '|meta') || 'null'); } catch (e) {}
  if (meta && Date.now() - (meta.at || 0) < FRESH_MS) { const hit = cacheGetBig_(name, meta.tag); if (hit) return hit; }
  const v = fn();
  cachePutBig_(name, dataVer_() + '#' + Date.now(), v);
  return v;
}
// النسخة الجاهزة بتتلغي لو الحصر اتغيّر (بند اتسجل/اتعدّل/اتمسح، «مفيش متروكات»، تعليق وقت الحصر) — المرور العادي مش بيلغيها
function dataVer_() { const p = PropertiesService.getScriptProperties(); return (p.getProperty('E_VER') || '0') + '.' + (p.getProperty('X_VER') || '0'); }
function countChanged_() { try { PropertiesService.getScriptProperties().setProperty('X_VER', String(Date.now())); } catch (e) {} }
// اللي فاتح اللوحة عمره ما بيستنى الحساب التقيل طول ما فيه نسخة عمرها أقل من ٤٥ دقيقة (حتى لو البيانات اتغيرت بعدها):
// التسخين (warmCache كل ٥ دقايق) هو اللي بيجدد النسخة في الخلفية أول ما البيانات تتغير.
// (قبل كده أي بند يتسجل أو كمية تتغير كانت بتلغي النسخة، فكل فتحة للوحة كانت بتتحسب من الأول.)
const SWR_STALE_MAX = 45 * 60000;
function cachedSWR_(name, maxAge, fn) {
  let meta = null; try { meta = JSON.parse(CacheService.getScriptCache().get(name + '|meta') || 'null'); } catch (e) {}
  if (meta && Date.now() - (meta.at || 0) < SWR_STALE_MAX) { const hit = cacheGetBig_(name, meta.tag); if (hit) return hit; }
  const v = fn();
  cachePutBig_(name, dataVer_() + '#' + Date.now(), v);
  return v;
}
function swrAge_(name) {
  try { const m = JSON.parse(CacheService.getScriptCache().get(name + '|meta') || 'null'); return m && String(m.tag).split('#')[0] === dataVer_() ? Date.now() - (m.at || 0) : Infinity; } catch (e) { return Infinity; }
}
/** تسخين لوحة المتابعة: نطاق لكل حساب شغال معاه اللوحة (الإدارة = كل القطاعات). */
// التسخين كان بياخد ٤-٦ دقايق كل ٥ دقايق (وبيقف ٢٧% من المرات) لأنه كان بيحسب اللوحة لكل نطاق حساب.
// دلوقتي: الإدارة + النطاقات اللي حد فتح لوحتها آخر ساعة بس، وكل نسخة تتجدد كل ١٠ دقايق، والتسخين كله ميعدّيش ~٣ دقايق.
const WARM_DASH_EVERY = 10 * 60000;
function warmDash_(t0) {
  const seen = {}, c = CacheService.getScriptCache();
  users_().filter(function (x) { return x.active && can_(x, 'dash'); })
    .sort(function (a, b) { return (a.role === 'admin' ? 0 : 1) - (b.role === 'admin' ? 0 : 1); })
    .forEach(function (x) {
      const sig = scopeSig_(x); if (seen[sig]) return; seen[sig] = 1;
      if (x.role !== 'admin' && !c.get('dseen|' + sig)) return;          // محدش فاتح اللوحة دي
      if (Date.now() - t0 > 150000) return;                              // ميعدّيش دقيقتين ونص
      if (swrAge_('dash2|' + sig) < WARM_DASH_EVERY) return;
      try { const ver = dataVer_(); cachePutBig_('dash2|' + sig, ver + '#' + Date.now(), dashboard_(x)); } catch (e) {}
    });
  // تفاصيل الكروت التقيلة للإدارة: مين مرّ النهارده + الوحدات المترحّلة
  const admin = users_().filter(function (x) { return x.active && x.role === 'admin'; })[0];
  if (!admin) return;
  const day = currentShift_({}).day;
  [['pcomp2|' + day + '|all', function () { return patrolCompliance_(admin, day); }], ['carry2|all', function () { return carryReport_(admin); }]].forEach(function (j) {
    if (Date.now() - t0 > 190000 || swrAge_(j[0]) < WARM_DASH_EVERY) return;
    try { cachePutBig_(j[0], dataVer_() + '#' + Date.now(), j[1]()); } catch (e) {}
  });
}
function dashboard_(u) {
  const asOf = stamp_(new Date());
  return Object.assign(dashboardCalc_(u), { asOf: asOf });
}
function dashboardCalc_(u) {
  clearOldFlagsOnce_();
  const all = scopedEntries_(u).map(clientEntry_);
  const verified = all.filter(function (e) { return e.verified; });
  const overdue = verified.filter(function (e) { return e.overdue; });
  const activeVerified = verified.filter(function (e) { return patrolActive_(e.sector) && !e.held; });   // المعلّقة كأنها مفيهاش متروكات
  const cw = complianceWeek_(u);   // الالتزام = الوحدات اللي اتمر عليها في ورديتها حسب الجدول
  // الوحدات (في القطاعات اللي المرور فيها شغال): اتمر عليها خلال آخر ٧ أيام ولا لأ — المعلّقة محسوبة اتعمل
  const wk = stamp_(new Date(Date.now() - 7 * 864e5)), uLast = {}, uHeld = {};
  verified.forEach(function (e) {
    if (!patrolActive_(e.sector) || !(Number(e.qty) > 0)) return;
    const k = e.sector + '|' + String(e.unit).toUpperCase(), lc = String(e.lastCheck || '');
    if (!(k in uLast) || lc > uLast[k]) uLast[k] = lc;
    if (e.held) uHeld[k] = 1;
  });
  // «متأخر عليها مرور» بنفس تعريف بيانات الوحدات: فيها بند متأخر (من آخر مرور أو من يوم فتح المرور في القطاع)
  const lateU = {}; overdue.forEach(function (e) { lateU[e.sector + '|' + String(e.unit).toUpperCase()] = 1; });
  let wkDone = 0, wkLate = 0;
  Object.keys(uLast).forEach(function (k) { if (lateU[k]) wkLate++; else if (uHeld[k] || uLast[k] >= wk) wkDone++; });
  let openCases = 0; try { openCases = cases_().filter(function (x) { return x.status === 'مفتوح' && inScope_(u, x.sector); }).length; } catch (err) {}
  // بلاغات آخر ٧ أيام من شيت المرور (للعدد بس — مش تنبيه، لأن الإجراء بيتاخد وقت البلاغ)
  const weekAgo = dayKey_(new Date(Date.now() - 6 * 864e5)) + ' 00:00';
  const flagged = patrolsSince_(weekAgo).filter(function (p) { return (p.status === 'مفقود' || p.status === 'تالف') && inScope_(u, p.sector); });
  const fbm = fbMap_(), flagNoFb = flagged.filter(function (p) { return !fbm[flagKey_(p)]; }).length;
  // إنجاز الحصر: الوحدات اللي اتحصرت (عليها بنود أو «مفيش متروكات») من وحدات كل قطاع
  const progress = lists_().sectors.filter(function (s) { return inScope_(u, s) && sectorUnits_(s).length; }).map(sectorProgress_);
  const unitsTotal = progress.reduce(function (n, p) { return n + p.total; }, 0), unitsDone = progress.reduce(function (n, p) { return n + p.done; }, 0);
  return {
    unitsTotal: unitsTotal, unitsDone: unitsDone, unitsLeft: unitsTotal - unitsDone,
    progress: progress.sort(function (a, b) { return (b.done / b.total) - (a.done / a.total) || b.done - a.done; }),
    total: all.length,
    pending: all.filter(function (e) { return e.supStatus === SUP.pending; }).length,
    approved: all.filter(function (e) { return e.supStatus === SUP.approved; }).length,
    rejected: all.filter(function (e) { return e.supStatus === SUP.rejected; }).length,
    verified: verified.length, flagged: flagged.length, overdueCount: overdue.length, wkDone: wkDone, wkLate: wkLate, openCases: openCases,
    activeVerified: activeVerified.length,
    coverage: cw.pct, covPlanned: cw.planned, covOk: cw.ok, covShifts: cw.shifts, covFrom: cw.from,
    overdueDays: overdueDays_(),
    flaggedList: [], flagNoFb: flagNoFb,
    overdueList: overdue.sort(function (a, b) { return b.daysSince - a.daysSince; }).slice(0, 60),
    overdueUnits: overdueBySector_(overdue)
  };
}

/** المتأخر متجمّع: قطاع ← وحداته (كل وحدة: عدد البنود المتأخرة وأقدم مرور). */
function overdueBySector_(list) {
  const secs = {}, order = [];
  list.forEach(function (e) {
    let s = secs[e.sector]; if (!s) { s = secs[e.sector] = { sector: e.sector, units: {}, list: [] }; order.push(s); }
    const k = String(e.unit).toUpperCase();
    let u = s.units[k]; if (!u) { u = s.units[k] = { unit: e.unit, items: 0, days: 0 }; s.list.push(u); }
    u.items++; if ((e.lateDays || 0) > u.days) u.days = e.lateDays || 0;
  });
  return order.map(function (s) {
    return { sector: s.sector, units: s.list.sort(function (a, b) { return b.days - a.days; }) };
  }).sort(function (a, b) { return b.units.length - a.units.length; });
}

function matches_(e, f) {
  f = f || {};
  if (f.sector && e.sector !== f.sector) return false;
  if (f.status) {
    if (f.status === 'flagged') { if (!e.flag) return false; }
    else if (e.supStatus !== f.status && e.hoStatus !== f.status && e.flag !== f.status) return false;
  }
  if (f.q) {
    const q = String(f.q).toLowerCase();
    if ([e.id, e.unit, e.sector, e.item, e.guardName].join(' ').toLowerCase().indexOf(q) < 0) return false;
  }
  return true;
}
function searchEntries(token, f, offset) {
  const u = auth_(token, 'units');
  const rows = scopedEntries_(u).filter(function (e) { return matches_(e, f); });
  offset = Number(offset) || 0;
  return { total: rows.length, items: rows.slice(offset, offset + 50).map(clientEntry_) };
}

/** بيانات الوحدات: كل وحدة وبنودها متجمّعة. */
function unitsList(token, f) {
  const u = auth_(token, 'units');
  f = f || {};
  const map = {}, out = [], od = overdueDays_();
  scopedEntries_(u).forEach(function (e) {
    if (f.sector && e.sector !== f.sector) return;
    const k = e.sector + '|' + String(e.unit).trim().toUpperCase().replace(/\s+/g, '');
    let g = map[k];
    if (!g) { g = map[k] = { unit: String(e.unit).trim(), sector: e.sector, items: [] }; out.push(g); }
    const c = clientEntry_(e);
    g.items.push({ id: c.id, item: c.item, qty: c.qty, supStatus: c.supStatus, hoStatus: c.hoStatus, flag: c.flag, overdue: c.overdue,
      lastCheck: c.lastCheck || '', lastCheckBy: c.lastCheckBy || '', guardName: c.guardName, guardDate: c.guardDate, hasPhoto: c.hasPhoto, notes: c.notes || '' });
  });
  let list = out;
  if (f.q) {
    const q = String(f.q).toLowerCase();
    list = list.filter(function (g) { return [g.unit, g.sector].concat(g.items.map(function (x) { return x.item + ' ' + x.id + ' ' + x.guardName; })).join(' ').toLowerCase().indexOf(q) >= 0; });
  }
  if (f.status === 'flagged') list = list.filter(function (g) { return g.items.some(function (x) { return x.flag; }); });
  if (f.status === 'overdue') list = list.filter(function (g) { return g.items.some(function (x) { return x.overdue; }); });
  if (f.status === 'pending') list = list.filter(function (g) { return g.items.some(function (x) { return x.supStatus === SUP.pending; }); });
  list.sort(function (a, b) { return a.sector === b.sector ? (a.unit < b.unit ? -1 : 1) : (a.sector < b.sector ? -1 : 1); });
  return { total: list.length, overdueDays: od, units: list.slice(0, 1500), stats: unitStats_(u, f.sector) };
}
/** تصنيف وحدات القطاع (أو كل القطاعات في نطاق الحساب): {list: [{sector, unit, cat, reason}], late, held, missing, damaged} */
// «بيانات الوحدات»: الكروت والقوايم بتاخد من نسخة جاهزة لحد دقيقتين (بتتلغي لو «مفيش متروكات» أو التعليق أو التصاريح اتغيّروا)
const USETS_MAX_MS = 120000;
function unitSets_(u, sector) {
  return memo_('usets|' + scopeSig_(u) + '|' + (sector || ''), function () {
    const name = 'usets2|' + scopeSig_(u) + '|' + (sector || ''), xv = PropertiesService.getScriptProperties().getProperty('X_VER') || '0';
    let meta = null; try { meta = JSON.parse(CacheService.getScriptCache().get(name + '|meta') || 'null'); } catch (e) {}
    if (meta && String(meta.tag).split('#')[0] === xv && Date.now() - (meta.at || 0) < USETS_MAX_MS) { const hit = cacheGetBig_(name, meta.tag); if (hit) return hit; }
    const v = unitSetsRaw_(u, sector);
    cachePutBig_(name, xv + '#' + Date.now(), v);
    return v;
  });
}
function unitSetsRaw_(u, sector) {
  return (function () {
    const secs = lists_().sectors.filter(function (s) { return inScope_(u, s) && (!sector || s === sector); }), inSec = {};
    secs.forEach(function (s) { inSec[s] = 1; });
    const real = {}, empty = {}, late = {}, name = {};
    entries_().forEach(function (e) {
      if (!inSec[e.sector]) return;
      const k = e.sector + '|' + String(e.unit).toUpperCase(); real[k] = 1; name[k] = name[k] || String(e.unit);
      if (!late[k] && e.hoStatus === HO.done && Number(e.qty) > 0 && clientEntry_(e).overdue) late[k] = 1;
    });
    emptyUnits_().forEach(function (x) { if (inSec[x.sector]) empty[x.sector + '|' + x.unit.toUpperCase()] = x.reason; });
    // المعلّقة: وقت الحصر (لسه ما اتحصرتش) + وقت المرور (لسه محدش مرّ بعد التعليق)
    const held = {}, ch = countHolds_(), ah = activeHolds_();
    secs.forEach(function (s) { const g = ch[s] || {}; Object.keys(g).forEach(function (K) { held[s + '|' + K] = g[K].reason; }); });
    Object.keys(ah).forEach(function (k) { if (inSec[ah[k].sector]) held[k] = ah[k].reason; });
    const list = [];
    secs.forEach(function (s) {
      sectorUnits_(s).forEach(function (x) {
        const k = s + '|' + x.toUpperCase(); name[k] = x;
        list.push({ sector: s, unit: x, cat: real[k] ? 'counted' : empty[k] ? 'empty' : held[k] ? 'heldc' : 'notYet', reason: real[k] ? '' : empty[k] || '' });
      });
    });
    const wk = dayKey_(new Date(Date.now() - 6 * 864e5)) + ' 00:00', missing = {}, damaged = {};
    patrolsSince_(wk).forEach(function (p) {
      if (!inSec[p.sector]) return;
      const k = p.sector + '|' + p.unit, m = p.status === 'مفقود' ? missing : p.status === 'تالف' ? damaged : null;
      if (m) m[k] = (m[k] || 0) + 1;
      if (!name[k]) name[k] = p.unitRaw || p.unit;
    });
    const permits = {}; secs.forEach(function (s) { const m = activePermits_(s); Object.keys(m).forEach(function (K) { permits[s + '|' + K] = m[K].note || ''; name[s + '|' + K] = m[K].unit; }); });
    return { secs: secs, list: list, late: late, held: held, missing: missing, damaged: damaged, name: name, permits: permits };
   })();
}
/** أرقام كروت «بيانات الوحدات». */
function unitStats_(u, sector) {
  const S = unitSets_(u, sector), c = { counted: 0, empty: 0, heldc: 0, notYet: 0 }, er = {};
  S.list.forEach(function (x) { c[x.cat]++; if (x.cat === 'empty') er[x.reason] = (er[x.reason] || 0) + 1; });
  const reasons = { owner: 0, agent: 0, tenant: 0, old: 0, susp: 0 };
  Object.keys(S.held).forEach(function (k) {
    let r = String(S.held[k] || '');
    // الوحدات المتعلّقة سببها جاي بـ «متعلّقة: …» — بتتحسب على سببها الحقيقي (مش «أسباب قديمة»)
    if (r.indexOf('متعلّقة: ') === 0) { reasons.susp++; r = r.slice('متعلّقة: '.length); }
    if (r === HOLD_REASONS[0]) reasons.owner++; else if (r === HOLD_REASONS[1]) reasons.agent++; else if (r === HOLD_REASONS[2]) reasons.tenant++; else reasons.old++;
  });
  const sum = function (m) { return Object.keys(m).reduce(function (n, k) { return n + m[k]; }, 0); };
  return { total: S.list.length, counted: c.counted, empty: c.empty, emptyReasons: er, notYet: c.notYet, heldc: c.heldc, held: Object.keys(S.held).length, reasons: reasons,
    missing: sum(S.missing), damaged: sum(S.damaged), late: Object.keys(S.late).length, permits: Object.keys(S.permits).length };
}
/** كروت «بيانات الوحدات» من غير قايمة الوحدات (خفيفة). */
function unitsOverview(token, sector) {
  const u = auth_(token, 'units');
  sector = String(sector || '').trim(); if (sector) mustScope_(u, sector);
  return { stats: unitStats_(u, sector) };
}
/** أرقام الوحدات في تصنيف واحد (لما الكارت يتداس). cat: all · counted · empty · notYet · held · missing · damaged · late */
function unitsCategory(token, sector, cat) {
  const u = auth_(token, 'units');
  sector = String(sector || '').trim(); if (sector) mustScope_(u, sector);
  const S = unitSets_(u, sector), out = [];
  const fromMap = function (m, val) { Object.keys(m).forEach(function (k) { const i = k.indexOf('|'); out.push({ sector: k.slice(0, i), unit: S.name[k] || k.slice(i + 1), note: val ? val(m[k]) : '' }); }); };
  if (cat === 'all') S.list.forEach(function (x) { out.push({ sector: x.sector, unit: x.unit, note: '' }); });
  else if (['counted', 'empty', 'notYet'].indexOf(cat) >= 0) S.list.forEach(function (x) { if (x.cat === cat) out.push({ sector: x.sector, unit: x.unit, note: cat === 'empty' && x.reason !== EMPTY_LEGACY ? x.reason : '' }); });
  else if (cat === 'held') fromMap(S.held, function (r) { return r; });
  else if (cat === 'missing' || cat === 'damaged') fromMap(S[cat], function (n) { return n > 1 ? n + ' بلاغ' : ''; });
  else if (cat === 'late') fromMap(S.late);
  else if (cat === 'permits') fromMap(S.permits, function (n) { return n; });
  else throw new Error('تصنيف غير معروف.');
  out.sort(function (a, b) { return a.sector === b.sector ? walkCmp_(a.unit, b.unit) : (a.sector < b.sector ? -1 : 1); });
  return { cat: cat, list: out };
}

function getEntry(token, id) {
  const u = auth_(token);
  const e = entry_(id);
  if (!e) throw new Error('القيد ده مش موجود.');
  mustSee_(u, e);
  const psh = patrolsSheet_();
  let checks = psh.getLastRow() < 2 ? [] : psh.getRange(2, 1, psh.getLastRow() - 1, 1).createTextFinder(e.id).matchEntireCell(true).findAll()
    .map(function (c) { return patrolObj_(psh.getRange(c.getRow(), 1, 1, P_HEADERS.length).getValues()[0].map(fmt_), c.getRow()); }).reverse();
  let edits = [];
  if (u.role === 'admin') {
    const esh = editsSheet_();
    edits = esh.getLastRow() < 2 ? [] : esh.getRange(2, 3, esh.getLastRow() - 1, 1).createTextFinder(e.id).matchEntireCell(true).findAll()
      .map(function (c) { const r = esh.getRange(c.getRow(), 1, 1, L_HEADERS.length).getValues()[0].map(fmt_); return { at: r[0], by: r[1], field: r[3], from: r[4], to: r[5] }; }).reverse();
  }
  const cams = camMapUnit_(e.unit);   // لقطات زيارات الوحدة دي بس، مش شيت اللقطات كله
  checks = checks.map(function (c) { return withCam_(c, c.date, c.unit, c.user, cams); });
  return { entry: withCam_(clientEntry_(e), e.guardDate, e.unit, e.guardUser, cams), checks: checks, edits: edits };
}

/** مين يقدر يفتح القيد: لازم يكون في قطاعاته، واللي معندوش صلاحية عرض بيشوف قيوده أو المعتمد بس. */
function mustSee_(u, e) {
  const deny = function () { throw new Error('مش مسموح لحسابك تشوف القيد ده.'); };
  if (!inScope_(u, e.sector) && e.guardUser !== u.username) deny();
  if (['units', 'dash', 'edit', 'events', 'cctv'].some(function (k) { return can_(u, k); })) return;
  if (e.guardUser !== u.username && e.hoStatus !== HO.done) deny();
}
function entryPhoto(token, id) {
  const u = auth_(token);
  const e = entry_(id);
  return '';   // صور البنود اتلغت
  if (!e || !e.photoId) return '';
  mustSee_(u, e);
  return 'data:image/jpeg;base64,' + Utilities.base64Encode(DriveApp.getFileById(e.photoId).getBlob().getBytes());
}

/** تعديل كامل من المكتب الرئيسي، وكل تغيير بيتسجل في سجل التعديلات. */
function updateEntry(token, id, d) {
  forget_('entries');
  const u = auth_(token);
  const l = lists_();
  // التعديل من غير قفل: كله كتابة في صف القيد نفسه + سطور في سجل التعديلات
  {
    const e = entry_(id);
    if (!e) throw new Error('القيد ده مش موجود.');
    const full = can_(u, 'edit');
    if (!full && e.guardUser !== u.username) throw new Error('مش مسموح لحسابك تعدّل القيد ده.');
    if (!full) { d.supStatus = e.supStatus; d.hoStatus = e.hoStatus; d.flag = e.flag; }   // صاحب القيد بيعدّل بياناته بس
    mustScope_(u, e.sector);
    const next = {
      'رقم الوحدة': canonUnit_(clean_(d.sector), d.unit) || clean_(d.unit).toUpperCase(), 'القطاع': clean_(d.sector), 'الصنف': clean_(d.item), 'الكمية': String(Math.round(Number(d.qty))),
      'ملاحظات فرد الأمن': clean_(d.notes, 1000), 'حالة المشرف': d.supStatus, 'حالة المطابقة': d.hoStatus, 'الحالة الميدانية': d.flag || ''
    };
    if (!next['رقم الوحدة']) throw new Error('اكتب رقم الوحدة.');
    if (!(Number(next['الكمية']) >= 1)) throw new Error('اكتب الكمية.');
    if (next['القطاع'] !== e.sector && l.sectors.indexOf(next['القطاع']) < 0) throw new Error('اختار القطاع.');
    mustScope_(u, next['القطاع']);
    if (next['رقم الوحدة'] !== e.unit || next['القطاع'] !== e.sector) mustUnit_(next['رقم الوحدة'], next['القطاع']);
    if (next['الصنف'] !== e.item && l.items.indexOf(next['الصنف']) < 0) throw new Error('اختار الصنف.');
    if (next['الصنف'] !== e.item || next['رقم الوحدة'] !== e.unit || next['القطاع'] !== e.sector) {
      const dup = unitItem_(next['القطاع'], next['رقم الوحدة'], next['الصنف'], e.id);
      if (dup) throw new Error('«' + next['الصنف'] + '» متسجل قبل كده في الوحدة دي (' + dup.id + ') بكمية ' + dup.qty + '. عدّل الكمية عليه وامسح القيد ده.');
    }
    if ([SUP.pending, SUP.approved, SUP.rejected].indexOf(next['حالة المشرف']) < 0) throw new Error('حالة المشرف غير صحيحة.');
    if ([HO.waiting, HO.done, HO.none].indexOf(next['حالة المطابقة']) < 0) throw new Error('حالة المطابقة غير صحيحة.');
    if (['', 'مفقود', 'تالف'].indexOf(next['الحالة الميدانية']) < 0) throw new Error('الحالة الميدانية غير صحيحة.');
    const cur = { 'رقم الوحدة': e.unit, 'القطاع': e.sector, 'الصنف': e.item, 'الكمية': String(e.qty), 'ملاحظات فرد الأمن': e.notes,
      'حالة المشرف': e.supStatus, 'حالة المطابقة': e.hoStatus, 'الحالة الميدانية': e.flag };
    const sh = entriesSheet_(), now = stamp_(new Date()), log = editsSheet_();
    let changed = 0;
    Object.keys(next).forEach(function (h) {
      if (String(next[h]) === String(cur[h])) return;
      sh.getRange(e.row, EC[h] + 1).setValue(next[h]);
      log.appendRow(["'" + now, u.username, e.id, h, String(cur[h]), String(next[h])]);
      changed++;
    });
    if (next['حالة المطابقة'] === HO.done && e.hoStatus !== HO.done) sh.getRange(e.row, EC['تاريخ المطابقة'] + 1).setValue("'" + now);
    if (changed) sh.getRange(e.row, EC['آخر تعديل'] + 1).setValue(u.username + ' ' + now);
    entriesChanged_();
  }
  return getEntry(token, id);
}

// المسح من غير قفل: بيكتب خانة واحدة في صف القيد نفسه + سطر في سجل التعديلات (appendRow آمنة)
function deleteEntry(token, id) {
  forget_('entries');
  const u = auth_(token);
  const e = entry_(id);
  if (!e) throw new Error('القيد ده مش موجود.');
  if (!can_(u, 'edit') && e.guardUser !== u.username) throw new Error('مش مسموح لحسابك تمسح القيد ده.');
  mustScope_(u, e.sector);
  const now = stamp_(new Date());
  entriesSheet_().getRange(e.row, EC['محذوف'] + 1).setValue(u.username + ' ' + now);
  entriesChanged_();
  editsSheet_().appendRow(["'" + now, u.username, e.id, 'مسح القيد', '', 'محذوف']);
  return { ok: true };
}

// ================================================================ Emaar audits

function addAudit(token, d) {
  const u = auth_(token, 'audit');
  const sector = clean_(d.sector), rating = RATINGS.indexOf(d.rating) >= 0 ? d.rating : '';
  if (lists_().sectors.indexOf(sector) < 0) throw new Error('اختار القطاع.');
  mustScope_(u, sector);
  if (!rating) throw new Error('اختار تقييم تسجيل المشرف.');
  // الزيارة على وحدة بعينها: بنتأكد إن عليها متروكات، وبنسجل مين سجّلها وعدد بنودها
  const items = unitEntries(token, sector, d.unit).list;
  if (!items.length) throw new Error('اختار وحدة عليها متروكات في القطاع ده.');
  const sups = []; items.forEach(function (e) { if (e.guardName && sups.indexOf(e.guardName) < 0) sups.push(e.guardName); });
  auditsSheet_().appendRow(["'" + stamp_(new Date()), u.name, u.username, sector, "'" + String(items[0].unit).toUpperCase(), rating, clean_(d.notes, 1000), sups.join(' / '), items.length]);
  return listAudits(token);
}
function listAudits(token) {
  const u = auth_(token, ['auditsView', 'audit']);
  const sh = auditsSheet_(), last = sh.getLastRow(), from = Math.max(2, last - (scope_(u) ? 1999 : 199));
  return values_(sh, A_HEADERS.length, from).map(function (r, i) { return { r: r, row: from + i }; }).reverse()
    .filter(function (x) { return inScope_(u, x.r[3]); }).slice(0, 200)
    .map(function (x) { const r = x.r; return { row: x.row, key: auditKey_(r), date: String(r[0]), by: String(r[1]), sector: String(r[3]), unit: String(r[4]), rating: String(r[5]), notes: String(r[6]), sup: String(r[7] || ''), n: r[8] || '',
      mine: String(r[2] || '').trim().toLowerCase() === u.username || u.role === 'admin' }; });
}
function auditKey_(r) { return String(r[0]) + '|' + String(r[2] || '').trim().toLowerCase() + '|' + String(r[4]); }
/** الزيارة نفسها (رقم الصف + المفتاح علشان لو الصفوف اتحركت). صاحب الزيارة أو الإدارة بس. */
function auditRow_(u, row, key) {
  const sh = auditsSheet_();
  row = Number(row);
  if (!(row >= 2 && row <= sh.getLastRow())) throw new Error('الزيارة دي مش موجودة. حدّث الصفحة.');
  const r = sh.getRange(row, 1, 1, A_HEADERS.length).getValues()[0].map(fmt_);
  if (auditKey_(r) !== String(key)) throw new Error('السجل اتغيّر. حدّث الصفحة وجرّب تاني.');
  if (u.role !== 'admin' && String(r[2] || '').trim().toLowerCase() !== u.username) throw new Error('تقدر تعدّل أو تمسح زياراتك إنت بس.');
  mustScope_(u, r[3]);
  return r;
}
function updateAudit(token, row, key, rating, notes) {
  const u = auth_(token, ['audit', 'admin']);
  if (RATINGS.indexOf(rating) < 0) throw new Error('اختار التقييم.');
  notes = clean_(notes, 1000);
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const r = auditRow_(u, row, key);
    auditsSheet_().getRange(Number(row), 6, 1, 2).setValues([[rating, notes]]);
    editsSheet_().appendRow(["'" + stamp_(new Date()), u.username, '—', 'تعديل زيارة تدقيق — ' + r[3] + ' ' + r[4] + ' (' + r[0] + ')', r[5] + (r[6] ? ' / ' + r[6] : ''), rating + (notes ? ' / ' + notes : '')]);
  } finally { lock.releaseLock(); }
  return listAudits(token);
}
function deleteAudit(token, row, key) {
  const u = auth_(token, ['audit', 'admin']);
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const r = auditRow_(u, row, key);
    auditsSheet_().deleteRow(Number(row));
    editsSheet_().appendRow(["'" + stamp_(new Date()), u.username, '—', 'مسح زيارة تدقيق', r[0] + ' · ' + r[1] + ' · ' + r[3] + ' ' + r[4] + ' · ' + r[5] + (r[6] ? ' · ' + r[6] : ''), 'ممسوحة']);
  } finally { lock.releaseLock(); }
  return listAudits(token);
}

// ================================================================ التقييم الأسبوعي لمشرفين الأمن (الإدارة بس)
// كل أسبوع مرور (سبت → جمعة) البرنامج بيقيّم مشرف الأمن في كل قطاع ووردية من:
// ١) نسبة الالتزام بجدول المرور (اتعملت + معلّقة ÷ المطلوب، الورديات اللي خلصت بس)
// ٢) تقييمات زيارات تدقيق مشرفين إعمار في نفس القطاع والوردية والأسبوع
const EVAL_RULES = { reward: 95, penalty: 80, badAudits: 2 };   // ٪ للمكافأة، ٪ أقل منها جزا، عدد «غير ملتزم» اللي يجيب جزا
function evalVerdict_(pct, bad, mid) {
  if (pct === null) return 'لا يوجد مرور';
  if (pct < EVAL_RULES.penalty || bad >= EVAL_RULES.badAudits) return 'جزاء';
  if (pct >= EVAL_RULES.reward && !bad && mid <= 1) return 'مكافأة';
  return 'عادي';
}
/** ago = ٠ الأسبوع الحالي (لسه شغال)، ١ الأسبوع اللي فات، …
 *  التقييم لكل مشرف لوحده: وحدات كل وردية بتتقسم بالتساوي على مشرفين القطاع في الوردية دي (نصيبه)،
 *  والمحسوب له = الوحدات اللي هو بنفسه مرّ عليها أو علّقها من وحدات الجدول. */
function weeklyEval(token, ago) {
  const u = auth_(token, ['admin']);
  ago = Math.max(0, Math.min(12, Math.round(Number(ago) || 0)));
  const today = currentShift_({}).day, pos = weekPos_(today);
  const sat = dayKey_(new Date(new Date(today + 'T12:00:00Z').getTime() - (pos.dow + 7 * ago) * 864e5));
  const days = []; for (let i = 0; i < 7; i++) days.push(dayKey_(new Date(new Date(sat + 'T12:00:00Z').getTime() + i * 864e5)));
  const run = function () {
    const a = shiftWindows_(days[0]).day[0], b = shiftWindows_(days[6]).night[1], now = stamp_(new Date());
    const rows = patrolsSince_(a), holds = holdsSince_(a);
    const sups = users_().filter(function (x) { return x.role === 'sec_sup' && x.active; });
    const byName = {}; sups.forEach(function (x) { byName[String(x.name).trim()] = x; });
    const acc = {};
    const person = function (user, name) {
      return acc[user] = acc[user] || { user: user, name: name, sectors: {}, shifts: {}, target: 0, done: 0, shiftsN: 0, good: 0, mid: 0, bad: 0 };
    };
    const onDuty = function (s, sh) { return sups.filter(function (x) { return !onLeave_(x) && (x.sectors || []).indexOf(s) >= 0 && (!x.shift || x.shift === sh); }); };
    days.forEach(function (d) {
      const w = shiftWindows_(d);
      lists_().sectors.filter(function (s) { return patrolActive_(s); }).forEach(function (s) {
        ['day', 'night'].forEach(function (sh) {
          const ws = w[sh][0], we = w[sh][1];
          if (we > now) return;                                        // الوردية لسه ما خلصتش
          const su = suspended_(), plan = {}; shiftPlan_(s, d, sh).concat(carried_(s, d, sh)).forEach(function (x) { if (!su[s + '|' + x.toUpperCase()]) plan[x.toUpperCase()] = 1; });
          const n = Object.keys(plan).length; if (!n) return;
          const mine = {};
          const add = function (x) { if (x.sector === s && !overseer_(x.role) && x.at >= ws && x.at < we && plan[x.unit] && x.user) (mine[x.user] = mine[x.user] || { name: x.by, u: {} }).u[x.unit] = 1; };
          rows.forEach(add); holds.forEach(add);
          const duty = onDuty(s, sh), share = duty.length ? n / duty.length : 0;
          duty.forEach(function (x) { const p = person(x.username, x.name); p.target += share; p.shiftsN++; p.sectors[s] = 1; p.shifts[sh] = 1; });
          Object.keys(mine).forEach(function (usr) {
            const p = person(usr, mine[usr].name); p.done += Object.keys(mine[usr].u).length; p.sectors[s] = 1; p.shifts[sh] = 1;
          });
        });
      });
    });
    // زيارات التدقيق: بتتحسب للمشرف اللي سجّل بنود الوحدة، ولو مش معروف لمشرفين القطاع في وردية الزيارة
    values_(auditsSheet_(), A_HEADERS.length).forEach(function (r) {
      const at = String(r[0]); if (at < a || at >= b || !r[5]) return;
      const h = Number(at.slice(11, 13)), sh = h >= SHIFT_START.day && h < SHIFT_START.night ? 'day' : 'night', s = String(r[3]);
      let who = String(r[7] || '').split(/\s*\/\s*/).map(function (x) { return byName[x.trim()]; }).filter(function (x) { return x && (x.sectors || []).indexOf(s) >= 0; });
      if (!who.length) who = onDuty(s, sh);
      who.forEach(function (x) {
        const p = person(x.username, x.name);
        if (r[5] === RATINGS[0]) p.good++; else if (r[5] === RATINGS[2]) p.bad++; else p.mid++;
      });
    });
    return Object.keys(acc).map(function (k) {
      const p = acc[k], t = Math.round(p.target), done = Math.min(p.done, t || p.done), pct = t ? Math.min(100, Math.round(p.done / p.target * 100)) : null;
      const sh = Object.keys(p.shifts);
      return { name: p.name, user: p.user, sectors: Object.keys(p.sectors).sort(), shift: sh.length === 1 ? sh[0] : 'both',
        target: t, done: done, shifts: p.shiftsN, pct: pct, audits: { good: p.good, mid: p.mid, bad: p.bad }, verdict: evalVerdict_(pct, p.bad, p.mid) };
    }).filter(function (x) { return x.target || x.done; })
      .sort(function (x, y) { return (x.sectors[0] || '').localeCompare(y.sectors[0] || '') || (({ day: 0, both: 1, night: 2 })[x.shift] - ({ day: 0, both: 1, night: 2 })[y.shift]) || x.name.localeCompare(y.name); });
  };
  const list = ago ? cachedFor_('weval2|' + sat, 6 * 3600, run) : run();
  const ab = PropertiesService.getScriptProperties().getProperty('ARCH_BEFORE') || '';
  return { from: days[0], to: days[6], done: ago > 0, rules: EVAL_RULES, list: list, archived: !!(ab && days[0] + ' 08:00' < ab) };
}

// ================================================================ CCTV

const CCTV_FOLDER_NAME = 'متروكات - لقطات الكاميرات';

/*
 * زيارة الوحدة = كل اللي عمله شخص واحد في وحدة واحدة في نفس اليوم (تسجيل بنود أو مرور عليها).
 * مراقب الكاميرات بيرفع لقطة واحدة للزيارة كلها، مش لكل بند.
 */
function visitKey_(date, unit, user) { return String(date || '').slice(0, 10) + '|' + String(unit || '').trim().toUpperCase() + '|' + String(user || '').trim().toLowerCase(); }

function camMap_() {
  const out = {};
  values_(visitsSheet_(), V_HEADERS.length).forEach(function (r, i) {
    const id = String(r[7] || '').trim();
    if (r[0] && id) out[String(r[0])] = { row: i + 2, id: id, by: String(r[8] || ''), at: String(r[9] || ''), note: String(r[10] || '') };
  });
  return out;
}
/** لقطات زيارات وحدة واحدة: بحث في عمود «الوحدة» بشيت اللقطات بدل قرايته كله. */
function camMapUnit_(unit) {
  const out = {}, sh = visitsSheet_(), last = sh.getLastRow();
  if (last < 2 || !String(unit || '').trim()) return out;
  sh.getRange(2, 3, last - 1, 1).createTextFinder(String(unit).trim()).matchEntireCell(true).findAll().forEach(function (c) {
    const r = sh.getRange(c.getRow(), 1, 1, V_HEADERS.length).getValues()[0].map(fmt_), id = String(r[7] || '').trim();
    if (r[0] && id) out[String(r[0])] = { row: c.getRow(), id: id, by: String(r[8] || ''), at: String(r[9] || ''), note: String(r[10] || '') };
  });
  return out;
}
function withCam_(o, date, unit, user, cams) {
  const k = visitKey_(date, unit, user), c = cams[k];
  o.camKey = k; o.hasCam = !!c; o.camBy = c ? c.by : ''; o.camAt = c ? c.at : ''; o.camNote = c ? c.note : '';
  return o;
}

/** كل زيارات الوحدات من يوم since لحد النهارده. */
/** سطور المرور (زي ما هي في الشيت) من يوم معيّن لحد دلوقتي: بيقرا من تحت لفوق على دفعات لحد ما يعدّي اليوم ده. */
function patrolRowsSince_(sinceDay) {
  return memo_('prows|' + sinceDay, function () {
    const pc = pcFor_(sinceDay + ' 00:00');
    if (pc) return pc.rows.filter(function (r) { return String(r[4]).slice(0, 10) >= sinceDay; });
    const sh = patrolsSheet_(), last = sh.getLastRow(), out = [], STEP = 6000;
    for (let end = last; end >= 2; end -= STEP) {
      const from = Math.max(2, end - STEP + 1);
      const vals = sh.getRange(from, 1, end - from + 1, P_HEADERS.length).getValues().map(function (r) { return r.map(fmt_); });
      let older = false;
      for (let i = vals.length - 1; i >= 0; i--) { if (String(vals[i][4]).slice(0, 10) < sinceDay) older = true; else out.push(vals[i]); }
      if (older) break;
    }
    return out.reverse();
  });
}
function visits_(since) {
  const roleOf = {};
  users_().forEach(function (x) { roleOf[x.username] = x; });
  const map = {}, order = [];
  const touch = function (date, unit, sector, user, name, role, company) {
    const k = visitKey_(date, unit, user);
    let v = map[k];
    if (!v) {
      v = map[k] = { key: k, day: String(date).slice(0, 10), unit: String(unit).toUpperCase(), sector: sector, user: user, by: name, role: role, company: company,
        first: date, last: date, added: [], checked: 0, missing: 0, damaged: 0 };
      order.push(v);
    }
    if (date < v.first) v.first = date;
    if (date > v.last) v.last = date;
    return v;
  };
  entries_().forEach(function (e) {
    if (String(e.guardDate).slice(0, 10) < since) return;
    const x = roleOf[e.guardUser];
    const v = touch(e.guardDate, e.unit, e.sector, e.guardUser, e.guardName, x ? ROLES[x.role] : ROLES.sec_sup, x ? x.company : '');
    v.added.push(e.item + (e.qty > 1 ? ' × ' + e.qty : ''));
  });
  // كان بيقرا آخر ١٠ آلاف سطر مرور بس، والمرور بقى ~١٥ ألف سطر في اليوم، فزيارات الصبح كانت بتختفي من «لقطات الكاميرات».
  // دلوقتي بيقرا لحد أول الفترة المطلوبة.
  patrolRowsSince_(since).forEach(function (r) {
    if (String(r[4]).slice(0, 10) < since) return;
    const v = touch(String(r[4]), r[1], String(r[2]), String(r[6]), String(r[5]), String(r[7]), String(r[8] || ''));
    v.checked++;
    const at = String(r[4]);
    if (!v.pFirst || at < v.pFirst) v.pFirst = at;
    if (!v.pLast || at > v.pLast) v.pLast = at;
    if (r[9] === 'مفقود') v.missing++;
    if (r[9] === 'تالف') v.damaged++;
  });
  return order;
}

function cctvFeed(token, f) {
  const u = auth_(token, 'cctv');
  f = f || {};
  const days = Math.min(Math.max(Number(f.days) || 3, 1), 31);
  // لو اتحدد تاريخ معيّن: زيارات اليوم ده بس، وإلا الفترة (آخر كام يوم)
  const oneDay = /^\d{4}-\d{2}-\d{2}$/.test(String(f.day || '')) ? String(f.day) : '';
  const since = oneDay || dayKey_(new Date(Date.now() - (days - 1) * 864e5));
  const unit = String(f.unit || '').trim().toUpperCase(), sector = String(f.sector || ''), missing = !!f.missing;
  const cams = camMap_();
  const st = {}; lists_().sectors.forEach(function (s) { if (inScope_(u, s)) st[s] = cctvState_(u, s); });
  // اللقطات للمرور الدوري بس (المرور على بنود متسجلة قبل كده)، مش لتسجيل البنود الجديدة
  let out = visits_(since).filter(function (v) {
    return v.checked > 0 && (!oneDay || String(v.day).slice(0, 10) === oneDay) && inScope_(u, v.sector) && (!st[v.sector] || st[v.sector].open) && (!sector || v.sector === sector) && (!unit || v.unit.indexOf(unit) >= 0);
  }).map(function (v) { v.first = v.pFirst; v.last = v.pLast; v.added = []; v.permit = permitOn_(v.sector, v.unit, v.day); return withCam_(v, v.day, v.unit, v.user, cams); })
    // فلتر «اعرض»: زيارات المرور العادي، أو زيارات وحدات تصاريح الأعمال لوحدها
    .filter(function (v) { return f.kind === 'permit' ? v.permit : f.kind === 'regular' ? !v.permit : true; });
  out.sort(function (a, b) { return a.last < b.last ? 1 : a.last > b.last ? -1 : 0; });
  const done = out.filter(function (x) { return x.hasCam; }).length;
  const list = missing ? out.filter(function (x) { return !x.hasCam; }) : out;
  const locked = Object.keys(st).map(function (k) { return st[k]; }).filter(function (x) { return !x.open && (!sector || x.sector === sector); });
  return { total: out.length, done: done, shown: list.length, items: list.slice(0, 200), locked: locked };
}

function saveCctv(token, key, photo, note) {
  const u = auth_(token, 'cctv');
  if (!photo) throw new Error('اختار صورة اللقطة.');
  const v = visits_(String(key || '').slice(0, 10)).filter(function (x) { return x.key === key; })[0];
  if (!v) throw new Error('الزيارة دي مش موجودة. حدّث الصفحة.');
  mustScope_(u, v.sector);
  const cst = cctvState_(u, v.sector);
  if (!cst.open) throw new Error(cst.why === 'closed' ? 'الإدارة قافلة لقطات الكاميرا في القطاع ده دلوقتي.' : 'لقطات الكاميرا في القطاع ده هتتفتح بعد ما كل وحداته تتحصر.');
  // رفع الصورة للدرايف بياخد وقت، فبيحصل برّه القفل
  const id = savePhoto_(photo, 'CCTV_FOLDER', CCTV_FOLDER_NAME, v.day + '_' + v.unit + '_' + v.user);
  if (!id) throw new Error('الصورة مش مقروءة. جرّب صورة تانية.');
  const lock = LockService.getScriptLock(); lock.waitLock(LOCK_WAIT);
  try {
    const old = camMap_()[key];
    const row = [key, v.day, v.unit, v.sector, v.by, v.user, v.role, id, u.name + ' (' + ROLES[u.role] + ')', "'" + stamp_(new Date()), clean_(note, 300)];
    const sh = visitsSheet_();
    if (old) sh.getRange(old.row, 1, 1, row.length).setValues([row]); else sh.appendRow(row);
    if (old) { try { DriveApp.getFileById(old.id).setTrashed(true); } catch (err) {} }
  } finally { lock.releaseLock(); }
  return { ok: true };
}

// ---------------------------------------------------------------- رد مراقب الكاميرات على بلاغات المفقود والتالف
const FB_SHEET = 'رد الكاميرات على البلاغات';
const FB_HEADERS = ['البلاغ', 'وقت الرد', 'الوحدة', 'القطاع', 'الصنف', 'الحالة', 'النتيجة', 'ملاحظات', 'صورة', 'بواسطة', 'الحساب', 'وقت البلاغ', 'المشرف اللي بلّغ'];
const FB_RESULTS = ['اتأكد: البند خرج من الوحدة', 'مفيش حاجة خرجت في الكاميرا', 'الكاميرا مش بتغطي المكان', 'التلف ظاهر في الكاميرا'];
function fbSheet_() { return ensureSheet_(FB_SHEET, FB_HEADERS); }
function flagKey_(p) { return String(p.id) + '|' + String(p.at) + '|' + String(p.user || '').toLowerCase(); }
/** آخر رد على كل بلاغ: key → {result, note, photo, by, at} */
function fbMap_() { return memo_('fbmap', function () {
  const m = {};
  values_(fbSheet_(), FB_HEADERS.length).forEach(function (r) {
    const k = String(r[0]).trim(); if (!k) return;
    m[k] = { result: String(r[6]), note: String(r[7] || ''), photo: String(r[8] || ''), by: String(r[9]), at: String(fmt_(r[1])) };
  });
  return m;
}); }
/** بلاغات المفقود/التالف من المرور + رد الكاميرات عليها. f: {days, day, sector, pending} */
// البلاغات بتتحفظ دقيقتين لكل نطاق وفلتر. أي بلاغ جديد أو رد كاميرات أو قفل بلاغ بيغيّر F_VER فالقايمة بتتحدّث على طول.
function flagsChanged_() { try { PropertiesService.getScriptProperties().setProperty('F_VER', String(Date.now())); } catch (e) {} }
function cctvFlags(token, f) {
  const u = auth_(token, ['cctv', 'dash', 'events']);
  f = f || {};
  const fv = PropertiesService.getScriptProperties().getProperty('F_VER') || '0';
  return cachedFor_('cflags|' + scopeSig_(u) + '|' + fv + '|' + JSON.stringify(f), 120, function () { return cctvFlags_(u, f); });
}
function cctvFlags_(u, f) {
  const days = Math.min(Math.max(Number(f.days) || 7, 1), 31);
  const oneDay = /^\d{4}-\d{2}-\d{2}$/.test(String(f.day || '')) ? String(f.day) : '';
  const since = (oneDay || dayKey_(new Date(Date.now() - (days - 1) * 864e5))) + ' 00:00';
  const sec = String(f.sector || '').trim(), fb = fbMap_(), qty = {}, reg = {};
  entries_().forEach(function (e) { qty[e.id] = e.qty; reg[e.id] = e.guardDate ? { at: String(e.guardDate), by: String(e.guardName || '') } : null; });
  // المرور اللي قبل البلاغ على نفس الوحدة (لحد أسبوعين قبل الفترة) — علشان المراقب يعرف يدوّر في الكاميرات من إمتى لإمتى
  const back = dayKey_(new Date(new Date(since.slice(0, 10) + 'T12:00:00Z').getTime() - 14 * 864e5)) + ' 00:00';
  const all = patrolsSince_(back), byUnit = {};
  all.forEach(function (p) { (byUnit[p.sector + '|' + p.unit] = byUnit[p.sector + '|' + p.unit] || []).push(p); });
  const prevOf = function (p) {
    const l = byUnit[p.sector + '|' + p.unit] || [];
    let unitPrev = null, itemPrev = null;
    l.forEach(function (x) {
      if (x.at >= p.at.slice(0, 10) + ' 00:00' && x.at >= p.at) return;          // نفس الجولة أو بعدها
      if (x.at.slice(0, 13) === p.at.slice(0, 13) && x.user === p.user) return;   // نفس الزيارة
      if (x.at >= p.at) return;
      if (!unitPrev || x.at > unitPrev.at) unitPrev = x;
      if (x.id === p.id && (!itemPrev || x.at > itemPrev.at)) itemPrev = x;
    });
    return { unit: unitPrev ? { at: unitPrev.at, by: unitPrev.by } : null, item: itemPrev ? { at: itemPrev.at, by: itemPrev.by, status: itemPrev.status } : null,
      reg: reg[p.id] || null };   // لو مفيش مرور قبل كده: تاريخ حصر البند هو البداية
  };
  const caseBefore = {}; try { cases_().forEach(function (x) { caseBefore[x.key.toLowerCase()] = x.before; }); } catch (err) {}   // الكمية قبل البلاغ (المفقود بيقلّلها)
  let list = all.filter(function (p) {
    return p.at >= since && (p.status === 'مفقود' || p.status === 'تالف') && inScope_(u, p.sector) && (!sec || p.sector === sec) && (!oneDay || p.at.slice(0, 10) === oneDay);
  }).map(function (p) {
    const k = flagKey_(p);
    return { key: k, id: p.id, unit: p.unitRaw || p.unit, sector: p.sector, item: p.item, qty: (p.status === 'مفقود' && caseBefore[k.toLowerCase()]) || qty[p.id] || '', count: p.count, status: p.status, action: p.action, by: p.by, role: p.role, at: p.at, fb: fb[k] || null, prev: prevOf(p) };
  });
  list.sort(function (a, b) { return a.at < b.at ? 1 : -1; });
  const done = list.filter(function (x) { return x.fb; }).length, total = list.length;
  if (f.pending) list = list.filter(function (x) { return !x.fb; });
  return { total: total, done: done, items: list.slice(0, 300), results: FB_RESULTS };
}
function saveFlagFeedback(token, key, result, note, photo) {
  const u = auth_(token, 'cctv');
  if (FB_RESULTS.indexOf(result) < 0) throw new Error('اختار النتيجة.');
  key = String(key || '');
  const at = key.split('|')[1] || '';
  const p = patrolsSince_(at).filter(function (x) { return flagKey_(x) === key; })[0];
  if (!p) throw new Error('البلاغ ده مش موجود. حدّث الصفحة.');
  mustScope_(u, p.sector);
  const id = photo ? savePhoto_(photo, 'FB_FOLDER', 'متروكات - رد الكاميرات على البلاغات', p.at.slice(0, 10) + '_' + p.unit + '_' + p.id) : '';
  if (photo && !id) throw new Error('الصورة مش مقروءة. جرّب صورة تانية.');
  note = clean_(note, 500);
  const now = stamp_(new Date());
  fbSheet_().appendRow([key, "'" + now, "'" + (p.unitRaw || p.unit), p.sector, p.item, p.status, result, note, id, u.name, u.username, "'" + p.at, p.by]);
  flagsChanged_();
  alertFeedback_(p, result, note, u, !!id);
  return { ok: true, fb: { result: result, note: note, photo: id, by: u.name, at: now } };
}
/** إيميل الرد لنفس الناس اللي بيوصلهم إيميل البلاغ. */
function alertFeedback_(p, result, note, u, hasPhoto) {
  try {
    let to = users_().filter(function (x) { return x.active && x.email && (x.role === 'admin' || x.role === 'general_supervisor') && inScope_(x, p.sector); }).map(function (x) { return x.email; });
    if (!to.length) { try { to = [Session.getEffectiveUser().getEmail()]; } catch (err) {} }
    if (!to.length || !to[0]) return;
    const body = '<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif">' +
      '<h3 style="color:#16233F">📷 رد الكاميرات على بلاغ: ' + esc_(p.item) + ' — ' + esc_(p.status) + '</h3>' +
      '<p>الوحدة <b>' + esc_(p.unitRaw || p.unit) + '</b> (' + esc_(p.sector) + ') · البلاغ من ' + esc_(p.by) + ' · ' + esc_(p.at) + '</p>' +
      (p.action ? '<p><b>الإجراء المتخذ وقت البلاغ:</b> ' + esc_(p.action) + '</p>' : '') +
      '<p><b>النتيجة:</b> ' + esc_(result) + '</p>' + (note ? '<p><b>ملاحظات المراقب:</b> ' + esc_(note) + '</p>' : '') +
      '<p>الرد من: ' + esc_(u.name) + ' · ' + stamp_(new Date()) + (hasPhoto ? ' · فيه صورة من الكاميرا في التطبيق' : '') + '</p></div>';
    MailApp.sendEmail({ to: to.join(','), subject: '📷 رد الكاميرات: ' + p.item + ' ' + p.status + ' — وحدة ' + (p.unitRaw || p.unit), htmlBody: body,
      body: p.item + ' — ' + p.status + ' — وحدة ' + (p.unitRaw || p.unit) + ' — النتيجة: ' + result + (note ? ' — ' + note : '') });
  } catch (err) {}
}
function flagFbPhoto(token, key) {
  const u = auth_(token, ['cctv', 'dash', 'events', 'edit']);
  const f = fbMap_()[String(key || '')];
  if (!f || !f.photo) return '';
  const at = String(key).split('|')[1] || '', p = patrolsSince_(at).filter(function (x) { return flagKey_(x) === key; })[0];
  if (p) mustScope_(u, p.sector);
  return 'data:image/jpeg;base64,' + Utilities.base64Encode(DriveApp.getFileById(f.photo).getBlob().getBytes());
}

function cctvPhoto(token, key) {
  const u = auth_(token, ['cctv', 'units', 'events', 'dash', 'edit']);
  const sh = visitsSheet_(), c = camMap_()[key];
  if (!c) return '';
  mustScope_(u, String(sh.getRange(c.row, 4).getValue()));
  return 'data:image/jpeg;base64,' + Utilities.base64Encode(DriveApp.getFileById(c.id).getBlob().getBytes());
}

// ================================================================ exports (CSV)

function exportEntries(token, f) {
  const u = auth_(token, 'export');
  const head = ['رقم القيد', 'رقم الوحدة', 'القطاع', 'الصنف', 'الكمية', 'فرد الأمن', 'تاريخ الحصر', 'حالة المشرف', 'اسم المشرف', 'تاريخ المراجعة',
    'حالة المطابقة', 'تاريخ المطابقة', 'الحالة الميدانية', 'آخر مرور', 'آخر مرور بواسطة', 'له صورة', 'ملاحظات مشرف الأمن', 'لقطة كاميرا لزيارة التسجيل'];
  const cams = camMap_();
  return [head].concat(scopedEntries_(u).filter(function (e) { return matches_(e, f); }).map(function (e) {
    return [e.id, e.unit, e.sector, e.item, e.qty, e.guardName, e.guardDate, e.supStatus, e.supName, e.supDate, e.hoStatus, e.hoDate,
      e.flag || 'سليم', e.lastCheck, e.lastCheckBy, e.hasPhoto ? 'نعم' : 'لا', e.notes, cams[visitKey_(e.guardDate, e.unit, e.guardUser)] ? 'نعم' : 'لا'];
  }));
}
function exportPatrols(token) {
  const u = auth_(token, 'export');
  const cams = camMap_();
  return [['رقم القيد', 'التاريخ', 'بواسطة', 'الدور', 'الشركة', 'الوحدة', 'القطاع', 'الصنف', 'الحالة', 'العدد', 'الإجراء المتخذ', 'لقطة كاميرا للزيارة', 'رفعها', 'ملاحظات الكاميرا']].concat(
    values_(patrolsSheet_(), P_HEADERS.length).reverse().filter(function (r) { return inScope_(u, r[2]); }).map(function (r) {
      const c = cams[visitKey_(r[4], r[1], r[6])];
      return [r[0], r[4], r[5], r[7], r[8], r[1], r[2], r[3], r[9], r[11] === '' || r[11] == null ? '' : r[11], r[10] || '', c ? 'نعم' : 'لا', c ? c.by : '', c ? c.note : '']; }));
}
function exportAudits(token) {
  const u = auth_(token, 'export');
  return [['التاريخ', 'مشرف أمن إعمار', 'القطاع', 'الوحدة', 'المشرف اللي سجّل', 'عدد البنود', 'تقييم تسجيل المشرف', 'ملاحظات']].concat(
    values_(auditsSheet_(), A_HEADERS.length).reverse().filter(function (r) { return inScope_(u, r[3]); }).map(function (r) { return [r[0], r[1], r[3], r[4], r[7] || '', r[8] || '', r[5], r[6]]; }));
}

// ================================================================ helpers

function savePhoto_(dataUrl, folderKey, folderName, name) {
  const m = String(dataUrl || '').match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
  if (!m) return '';
  const bytes = Utilities.base64Decode(m[2]);
  if (bytes.length > 6 * 1024 * 1024) throw new Error('الصورة كبيرة قوي.');
  return folder_(folderKey, folderName).createFile(Utilities.newBlob(bytes, m[1], name + '.jpg')).getId();
}
function esc_(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
function clean_(s, max) { return String(s == null ? '' : s).replace(/^[=+\-@]+/, '').trim().slice(0, max || 300); }
function pad_(n) { return (n < 10 ? '0' : '') + n; }
function dayKey_(d) { return Utilities.formatDate(d, TZ, 'yyyy-MM-dd'); }
function stamp_(d) { return Utilities.formatDate(d, TZ, 'yyyy-MM-dd HH:mm'); }

// ================================================================ بلاغات المفقود: مفتوحة لحد ما الإدارة تقفلها
const CASES_SHEET = 'بلاغات المفقود';
const CS_HEADERS = ['البلاغ', 'رقم القيد', 'الوحدة', 'القطاع', 'الصنف', 'العدد', 'الكمية قبل', 'وقت البلاغ', 'بلّغ', 'الإجراء المتخذ', 'الحالة', 'النتيجة', 'ملاحظات القفل', 'قفله', 'وقت القفل'];
const CASE_RESULTS = ['اتلقوا (الكمية ترجع)', 'خرجوا بعلم المالك', 'مفقود فعلًا'];
function casesSheet_() { return ensureSheet_(CASES_SHEET, CS_HEADERS); }
function openCase_(e, n, action, u, now) {
  const before = Number(e.qty) || 0, after = Math.max(0, before - n);
  entriesSheet_().getRange(e.row, EC['الكمية'] + 1).setValue(String(after));
  // حقل لوحده في سجل التعديلات (مش «الكمية») علشان ما يتحسبش غلطة تسجيل في التقارير
  editsSheet_().appendRow(["'" + now, u.username, e.id, 'مفقود (بلاغ مرور)', String(before), String(after)]);
  casesSheet_().appendRow([e.id + '|' + now + '|' + u.username, e.id, "'" + e.unit, e.sector, e.item, n, before, "'" + now, u.name, action || '', 'مفتوح', '', '', '', '']);
}
function cases_() {
  const sh = casesSheet_(), k = sh.getLastRow() - 1;
  if (k < 1) return [];
  return sh.getRange(2, 1, k, CS_HEADERS.length).getValues().map(function (r, i) {
    return { row: i + 2, key: String(r[0]), id: String(r[1]), unit: String(r[2]).replace(/^'/, ''), sector: String(r[3]), item: String(r[4]), count: Number(r[5]) || 0,
      before: Number(r[6]) || 0, at: String(fmt_(r[7])).replace(/^'/, ''), by: String(r[8]), action: String(r[9] || ''), status: String(r[10]),
      result: String(r[11] || ''), note: String(r[12] || ''), closedBy: String(r[13] || ''), closedAt: String(fmt_(r[14]) || '').replace(/^'/, '') };
  }).filter(function (x) { return x.key; });
}
/** القايمة للوحة المتابعة: المفتوح كله + آخر المقفول، ومعاه رد الكاميرات. */
function listCases(token, f) {
  const u = auth_(token, ['dash', 'cases']);
  f = f || {};
  const fb = fbMap_(), mine = cases_().filter(function (x) { return inScope_(u, x.sector); });
  const open = mine.filter(function (x) { return x.status === 'مفتوح'; });
  const out = (f.closed ? mine.filter(function (x) { return x.status !== 'مفتوح'; }).slice(-60) : open).reverse().map(function (x) {
    const parts = x.key.split('|'), f2 = fb[parts[0] + '|' + parts[1] + '|' + String(parts[2] || '').toLowerCase()];
    return { key: x.key, unit: x.unit, sector: x.sector, item: x.item, count: x.count, before: x.before, at: x.at, by: x.by, action: x.action, status: x.status,
      result: x.result, note: x.note, closedBy: x.closedBy, closedAt: x.closedAt, cam: f2 ? f2.result + (f2.note ? ' — ' + f2.note : '') : '' };
  });
  return { open: open.length, items: out, results: CASE_RESULTS, canClose: can_(u, 'cases') };
}
function closeCase(token, key, result, note) {
  const u = auth_(token, ['cases']);
  if (CASE_RESULTS.indexOf(result) < 0) throw new Error('اختار النتيجة.');
  note = clean_(note, 500);
  const lock = LockService.getScriptLock(); lock.waitLock(LOCK_WAIT);
  try {
    const x = cases_().filter(function (c) { return c.key === String(key); })[0];
    if (!x) throw new Error('البلاغ ده مش موجود.');
    mustScope_(u, x.sector);
    if (x.status !== 'مفتوح') throw new Error('البلاغ ده اتقفل قبل كده.');
    const now = stamp_(new Date());
    if (result === CASE_RESULTS[0]) {   // اتلقوا: العدد بيرجع للكمية
      forget_('entries');
      const e = entry_(x.id);
      if (e) {
        const after = (Number(e.qty) || 0) + x.count;
        entriesSheet_().getRange(e.row, EC['الكمية'] + 1).setValue(String(after));
        editsSheet_().appendRow(["'" + now, u.username, e.id, 'رجوع مفقود (بلاغ مرور)', String(e.qty), String(after)]);
        entriesChanged_();
      }
    }
    casesSheet_().getRange(x.row, 11, 1, 5).setValues([['مقفول', result, note, u.name, "'" + now]]);
    flagsChanged_();
  } finally { lock.releaseLock(); }
  return listCases(token, {});
}

// ================================================================ تسخين الكاش (تريجر كل ٥ دقايق)
/**
 * شغّلها مرة واحدة من المحرر: اختار installWarm ← Run (وهيطلب صلاحية التريجرات).
 * بتعمل تريجر بيشغّل warmCache كل ٥ دقايق: لو شيت القيود اتغيّر، بيجدد النسخة الجاهزة في الخلفية،
 * فمحدش من المشرفين يستنى قراية الشيت كله (اللي كانت بتاخد ٢٠-٤٠ ثانية لأول واحد بعد كل ٥ دقايق).
 * لو مفيش تغيير، بيخلص في أقل من ثانية.
 */
// ================================================================ أرشيف المرور
// شيت المرور بيزيد ~١٥ ألف سطر في اليوم، والملف ليه حد ١٠ مليون خانة. فكل سبت ٣ الفجر المرور الأقدم من بداية
// الأسبوع اللي فات (السبت ٨ الصبح) بيتنقل لملف «أرشيف المرور yyyy-MM» (ملف لكل شهر) في نفس الـ Drive.
// الأمان: بينسخ الأول، وبيتأكد إن العدد وأول وآخر رقم قيد مطابقين، وبعدها بس بيمسح من شيت المرور (والمسح بس اللي تحت القفل).
// لو اتقطع بعد النسخ وقبل المسح، المرة الجاية بتكمّل المسح من غير ما تنسخ تاني.
const ARCH_MAX_ROWS = 120000;
function archiveCutoff_() {
  const today = currentShift_({}).day, dow = weekPos_(today).dow;
  const prevSat = dayKey_(new Date(new Date(today + 'T12:00:00Z').getTime() - (dow + 7) * 864e5));
  return prevSat + ' ' + pad_(SHIFT_START.day) + ':00';
}
/** السطور اللي هتتنقل: من أول الشيت لحد أول سطر تاريخه من بداية الأسبوع اللي فات أو بعده. */
function archivePlan_() {
  const sh = patrolsSheet_(), last = sh.getLastRow(), cutoff = archiveCutoff_();
  const plan = { cutoff: cutoff, n: 0, months: {} };
  if (last < 2) return plan;
  const dates = sh.getRange(2, 5, last - 1, 1).getValues();
  let n = 0;
  while (n < dates.length && n < ARCH_MAX_ROWS) {
    const d = String(fmt_(dates[n][0])).replace(/^'/, '');
    if (!d || d >= cutoff) break;
    const m = d.slice(0, 7); plan.months[m] = (plan.months[m] || 0) + 1;
    n++;
  }
  plan.n = n;
  if (n) {
    const ids = sh.getRange(2, 1, n, 1).getValues();
    plan.firstId = String(ids[0][0]); plan.lastId = String(ids[n - 1][0]);
    plan.from = String(fmt_(dates[0][0])).replace(/^'/, ''); plan.to = String(fmt_(dates[n - 1][0])).replace(/^'/, '');
  }
  return plan;
}
function archiveBook_(month, create) {
  const props = PropertiesService.getScriptProperties(), k = 'ARCH|' + month, id = props.getProperty(k);
  if (id) return SpreadsheetApp.openById(id);
  if (!create) return null;
  const book = SpreadsheetApp.create('أرشيف المرور ' + month + ' — متابعة المتروكات'), sh = book.getSheets()[0];
  sh.setName(PATROLS_SHEET);
  sh.getRange(1, 1, sh.getMaxRows(), P_HEADERS.length).setNumberFormat('@');
  sh.getRange(1, 1, 1, P_HEADERS.length).setValues([P_HEADERS]).setFontWeight('bold').setBackground('#16233F').setFontColor('#FFFFFF');
  sh.setFrozenRows(1); sh.setRightToLeft(true);
  if (sh.getMaxColumns() > P_HEADERS.length) sh.deleteColumns(P_HEADERS.length + 1, sh.getMaxColumns() - P_HEADERS.length);
  props.setProperty(k, book.getId());
  return book;
}
/** شهر فيه أقل من ١٠٠٠ سطر (زي سطور التجربة القديمة) بيتضم للشهر اللي بعده بدل ما يتعمله ملف لوحده. */
function mergeSmallMonths_(g) {
  const ks = Object.keys(g).sort();
  for (let i = 0; i < ks.length - 1; i++) {
    const n = typeof g[ks[i]] === 'number' ? g[ks[i]] : g[ks[i]].length;
    if (n < 1000) { g[ks[i + 1]] = typeof g[ks[i]] === 'number' ? g[ks[i + 1]] + n : g[ks[i]].concat(g[ks[i + 1]]); delete g[ks[i]]; }
  }
  return g;
}
/** ▶ تجربة: بتكتب في الـ log هينقل إيه، من غير ما تنقل أو تمسح أو تعمل أي ملف. */
function archivePreview() {
  const p = archivePlan_(), props = PropertiesService.getScriptProperties();
  if (!p.n) { Logger.log('مفيش حاجة تتنقل دلوقتي. أول سطر في شيت المرور من ' + p.cutoff + ' أو بعده.'); return p; }
  Logger.log('هيتنقل ' + p.n.toLocaleString() + ' سطر (كل المرور قبل ' + p.cutoff + ')\n' +
    'من ' + p.from + ' (' + p.firstId + ') لحد ' + p.to + ' (' + p.lastId + ')\n' +
    Object.keys(mergeSmallMonths_(p.months)).map(function (m) { return '• ' + m + ': ' + p.months[m].toLocaleString() + ' سطر → ملف «أرشيف المرور ' + m + '»' + (props.getProperty('ARCH|' + m) ? ' (موجود)' : ' (هيتعمل جديد)'); }).join('\n') +
    (p.n >= ARCH_MAX_ROWS ? '\n(الحد ' + ARCH_MAX_ROWS.toLocaleString() + ' سطر في المرة؛ الباقي في المرة الجاية)' : '') +
    '\n\nمفيش حاجة اتنقلت ولا اتمسحت.');
  return p;
}
/** ▶ النقل الفعلي (التريجر بيشغّلها كل سبت ٣ الفجر بعد installArchive). */
function archivePatrols() {
  const props = PropertiesService.getScriptProperties(), sh = patrolsSheet_();
  let pend = null; try { pend = JSON.parse(props.getProperty('ARCH_PENDING') || 'null'); } catch (e) {}
  let p;
  if (pend) {
    p = pend;   // اتنسخت قبل كده وما اتمسحتش: نكمّل المسح بس
  } else {
    p = archivePlan_();
    if (!p.n) { Logger.log('مفيش حاجة تتنقل.'); return; }
    const vals = sh.getRange(2, 1, p.n, P_HEADERS.length).getValues();
    const byMonth = {};
    vals.forEach(function (r) { const m = String(fmt_(r[4])).replace(/^'/, '').slice(0, 7); (byMonth[m] = byMonth[m] || []).push(r.map(function (v) { return v === null || v === undefined ? '' : String(fmt_(v)).replace(/^'/, ''); })); });
    mergeSmallMonths_(byMonth);
    let copied = 0;
    Object.keys(byMonth).sort().forEach(function (m) {
      const rows = byMonth[m], ash = archiveBook_(m, true).getSheetByName(PATROLS_SHEET);
      const start = ash.getLastRow() + 1;
      if (ash.getMaxRows() < start + rows.length - 1) ash.insertRowsAfter(ash.getMaxRows(), start + rows.length - 1 - ash.getMaxRows());
      for (let i = 0; i < rows.length; i += 5000) {
        const part = rows.slice(i, i + 5000);
        ash.getRange(start + i, 1, part.length, P_HEADERS.length).setNumberFormat('@').setValues(part);
      }
      SpreadsheetApp.flush();
      const chk = ash.getRange(start, 1, rows.length, 1).getValues();
      if (chk.length !== rows.length || String(chk[0][0]) !== String(rows[0][0]) || String(chk[chk.length - 1][0]) !== String(rows[rows.length - 1][0]))
        throw new Error('النسخ للأرشيف ' + m + ' مش مطابق، ومفيش حاجة اتمسحت من شيت المرور.');
      copied += rows.length;
    });
    if (copied !== p.n) throw new Error('عدد المنسوخ ' + copied + ' مش مساوي ' + p.n + '، ومفيش حاجة اتمسحت.');
    props.setProperty('ARCH_PENDING', JSON.stringify({ n: p.n, firstId: p.firstId, lastId: p.lastId, cutoff: p.cutoff, from: p.from, to: p.to, months: p.months }));
  }
  // المسح: تحت القفل، وبعد ما نتأكد إن أول وآخر سطر لسه هما هما
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    const ids = sh.getRange(2, 1, p.n, 1).getValues();
    if (String(ids[0][0]) !== String(p.firstId) || String(ids[p.n - 1][0]) !== String(p.lastId)) {
      props.deleteProperty('ARCH_PENDING');
      throw new Error('أول/آخر سطر في شيت المرور اتغيّر من وقت النسخ، فما اتمسحش حاجة. (المنسوخ موجود في الأرشيف؛ شغّلها تاني بعد ما تراجع.)');
    }
    sh.deleteRows(2, p.n);
    props.deleteProperty('ARCH_PENDING');
    props.setProperty('ARCH_BEFORE', p.cutoff);
  } finally { lock.releaseLock(); }
  recentPatrolsChanged_(); patrolCacheReset_();
  Logger.log('اتنقل ' + p.n.toLocaleString() + ' سطر (من ' + p.from + ' لحد ' + p.to + ') للأرشيف، واتمسحوا من شيت المرور.');
}
/** ▶ مرة واحدة: تريجر النقل كل سبت الساعة ٣ الفجر. */
function installArchive() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'archivePatrols') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('archivePatrols').timeBased().onWeekDay(ScriptApp.WeekDay.SATURDAY).atHour(3).inTimezone(TZ).create();
  Logger.log('تمام: أرشيف المرور هيشتغل كل سبت الساعة ٣ الفجر.');
}

/**
 * ▶ شغّلها مرة واحدة من المحرر (اختار trimSheets ودوس Run):
 * بتمسح الأعمدة الفاضية اللي على يمين كل شيت (بعد آخر عمود فيه بيانات أو عنوان) والصفوف الفاضية الزيادة تحت (بتسيب ٥٠)،
 * لأن حد جوجل (١٠ مليون خانة للملف) بيحسب الخانات الفاضية كمان. مش بتلمس أي خانة فيها بيانات.
 * النتيجة بتظهر في Execution log: حجم كل شيت قبل وبعد والإجمالي.
 */
function trimSheets() {
  const ss = ss_(), log = [];
  let before = 0, after = 0;
  ss.getSheets().forEach(function (sh) {
    const mr = sh.getMaxRows(), mc = sh.getMaxColumns(); before += mr * mc;
    const lc = Math.max(sh.getLastColumn(), 1), lr = Math.max(sh.getLastRow(), 1);
    if (mc > lc) sh.deleteColumns(lc + 1, mc - lc);
    if (sh.getMaxRows() > lr + 50) sh.deleteRows(lr + 51, sh.getMaxRows() - lr - 50);
    const a = sh.getMaxRows() * sh.getMaxColumns(); after += a;
    log.push(sh.getName() + ': ' + mr + '×' + mc + ' → ' + sh.getMaxRows() + '×' + sh.getMaxColumns());
  });
  Logger.log(log.join('\n') + '\n\nالإجمالي: ' + before.toLocaleString() + ' → ' + after.toLocaleString() + ' خانة (الحد ١٠,٠٠٠,٠٠٠)');
}
function installWarm() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'warmCache') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('warmCache').timeBased().everyMinutes(5).create();
  warmCache();
  Logger.log('تمام: التسخين شغال كل ٥ دقايق.');
}
function warmCache() {
  const t0 = Date.now();
  warmEntries_();
  try { warmPatrols_(); } catch (e) {}
  // «متأخر» بيتحسب هنا كل ٥ دقايق، فالطلبات نادرًا ما تحسبه بنفسها
  try { const cs = currentShift_({}); smallCache_('late3@' + cs.day + cs.shift, LATE_MAX_MS, lateMap_, true); } catch (e) {}
  try { forget_('aholdsC'); smallCache_('ahold3@' + currentShift_({}).start + '#' + (PropertiesService.getScriptProperties().getProperty('H_VER') || '0'), HOLDS_MAX_MS, activeHolds_, true); } catch (e) {}
  try { warmDash_(t0); } catch (e) {}
}
function warmEntries_() {
  try {
    const props = PropertiesService.getScriptProperties();
    const ver = props.getProperty('E_VER') || '0', soft = Number(props.getProperty('E_SOFT') || 0);
    const c = CacheService.getScriptCache();
    let meta = null; try { meta = JSON.parse(c.get('erows|meta') || 'null'); } catch (e) {}
    const stale = !meta || meta.tag !== ver || soft > (meta.at || 0) || Date.now() - (meta.at || 0) > 5 * 3600e3;
    if (!stale || c.get('erows|building')) return;
    c.put('erows|building', '1', 60);
    const rows = [], all = values_(entriesSheet_(), E_HEADERS.length);
    for (let i = all.length - 1; i >= 0; i--) if (liveRow_(all[i])) rows.push([i + 2].concat(all[i]));
    cachePutBig_('erows', ver, rows);
    c.remove('erows|building');
  } catch (e) { try { CacheService.getScriptCache().remove('erows|building'); } catch (x) {} }
}
