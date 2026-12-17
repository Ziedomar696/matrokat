/**
 * متابعة المتروكات — مراسي (Google Apps Script)
 * البيانات في Google Sheet، والصور في فولدرات خاصة على Google Drive.
 *
 * ⚙️ SETUP_CODE: كود بيتطلب مرة واحدة بس علشان تعمل أول حساب "المكتب الرئيسي".
 *    غيّره لأي كلمة تختارها قبل ما تعمل Deploy.
 */
const SETUP_CODE = 'Marassi2026';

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
const X_HEADERS = ['القطاع', 'الوحدة', 'بواسطة', 'الحساب', 'التاريخ'];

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
  sec_sup: 'مشرف الأمن', general_supervisor: 'المشرف العام',
  emaar: 'مشرف أمن إعمار', cctv: 'مراقب CCTV', admin: 'المكتب الرئيسي'
};
// الأدوار القديمة بتتحوّل تلقائيًا للجديدة.
// ظابط الوردية اتلغى: حساباته بتتحوّل لـ «المشرف العام» على قطاعات شركته (شوف users_).
const OLD_ROLES = { guard: 'sec_sup', supervisor: 'sec_sup', company_manager: 'general_supervisor', shift_officer: 'general_supervisor',
  'فرد الأمن': 'sec_sup', 'المشرف': 'sec_sup', 'مدير شركة الأمن': 'general_supervisor', 'ظابط الوردية': 'general_supervisor' };
const SHIFT_LABELS = ['shift_officer', 'ظابط الوردية', 'company_manager', 'مدير شركة الأمن'];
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
  patrol: ['sec_sup', 'general_supervisor', 'emaar'],
  dash: ['general_supervisor', 'emaar'],
  events: ['general_supervisor', 'emaar'],
  auditsView: ['general_supervisor', 'emaar'],
  audit: ['emaar'],
  export: ['emaar'],
  edit: [],
  cctv: ['cctv'],
  units: ['general_supervisor', 'emaar'],
  mine: ['sec_sup', 'general_supervisor', 'emaar'],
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
const KIND = { sector: 'قطاع', item: 'صنف', company: 'شركة' };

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
const HOLD_REASONS = ['وجود المالك أو المفوض', 'الوحدة بها تصريح عمل'];
function holdsSheet_() { return ensureSheet_(HOLDS_SHEET, H_HEADERS); }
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
function forget_(k) { delete _memo[k]; if (k === 'entries' || k === 'empty') delete _memo.doneUnits; }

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
  if (cv[sh] && !cv[other]) return p[sh].concat(p[other]);   // هو لوحده في القطاع: ياخد الكل
  if (!cv[sh] && cv[other]) return [];                        // الوردية دي مفيهاش حد: وحداتها راحت للتانية
  return p[sh];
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
  const out = { sectors: [], items: [], companies: [], all: [], sectorCompany: {} };
  values_(listsSheet_(), LIST_HEADERS.length).forEach(function (r, i) {
    const kind = String(r[0]).trim(), val = String(r[1]).trim(), on = String(r[2]).trim() !== 'لا';
    if (!val) return;
    const k = kind === KIND.sector ? 'sector' : kind === KIND.company ? 'company' : 'item';
    const comp = k === 'sector' ? String(r[5] || '').trim() : '';
    out.all.push({ kind: k, value: val, active: on, hasPhoto: !!String(r[3] || '').trim(), row: i + 2, company: comp });
    if (comp) out.sectorCompany[val] = comp;
    if (on) out[k === 'sector' ? 'sectors' : k === 'company' ? 'companies' : 'items'].push(val);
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
    overdueDays: overdueDays_(), sup: SUP, ho: HO, ratings: RATINGS };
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
  const hold = activeHolds_()[e.sector + '|' + String(e.unit).toUpperCase()];
  o.held = hold ? hold.reason : '';
  o.overdue = o.verified && o.daysSince !== null && o.daysSince > overdueDays_() && active && !hold;
  return o;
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
    empty: emptyUnits_().filter(function (x) { return x.sector === sector; }).map(function (x) { return { unit: x.unit, by: x.by, user: x.user, date: x.date }; }),
    held: (function () { const h = countHolds_()[sector] || {}; return Object.keys(h).map(function (K) { return h[K]; }); })()
  };
}

// ---------------------------------------------------------------- حصر القطاع (المرور الدوري بيتفتح بعد ما كل الوحدات تتحصر)
function emptyUnits_() { return memo_('empty', function () {
  return values_(emptySheet_(), X_HEADERS.length).filter(function (r) { return String(r[0]).trim() && String(r[1]).trim(); })
    .map(function (r, i) { return { sector: String(r[0]).trim(), unit: String(r[1]).trim(), by: String(r[2]), user: String(r[3]), date: String(r[4]), row: i + 2 }; });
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
function patrolUnits_(sector) {
  const seen = {}, out = [];
  entries_().forEach(function (e) {
    if (e.sector !== sector || e.hoStatus !== HO.done || !(Number(e.qty) > 0)) return;   // البند اللي كله مفقود (كمية ٠) مش في المرور
    const k = String(e.unit).toUpperCase(); if (seen[k]) return; seen[k] = 1; out.push(e.unit);
  });
  return out.sort();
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
function weekPlan_(sector, day) {
  const wp = weekPos_(day), units = patrolUnits_(sector);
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
  return { ok: true, at: now, reason: reason };
}
/** الوحدات المعلّقة دلوقتي: آخر تعليق (من مشرفين الأمن) ومفيش مرور فعلي على الوحدة بعده.
 *  الوحدة المعلّقة بتتحسب كأنها مفيهاش متروكات: مش متأخر عليها، ومتعلّمة «اتعملت» في الجدول، لحد ما حد يمر عليها. */
function activeHolds_() {
  return memo_('aholds', function () {
    const sh = holdsSheet_(), last = sh.getLastRow(), latest = {}, out = {};
    if (last < 2) return out;
    const from = Math.max(2, last - 4999);
    sh.getRange(from, 1, last - from + 1, H_HEADERS.length).getValues().forEach(function (r) {
      if (String(r[7]).trim() === ROLES.emaar) return;
      const h = { unit: String(r[1]).trim().toUpperCase(), sector: String(r[2]).trim(), reason: String(r[3]), note: String(r[4] || ''), by: String(r[5]), at: String(fmt_(r[0])) };
      const k = h.sector + '|' + h.unit;
      if (!latest[k] || h.at >= latest[k].at) latest[k] = h;
    });
    const lastP = {};
    entries_().forEach(function (e) {
      const k = e.sector + '|' + String(e.unit).toUpperCase(), lc = String(e.lastCheck || '') > String(e.guardDate || '') ? String(e.lastCheck || '') : String(e.guardDate || '');
      if (lc > (lastP[k] || '')) lastP[k] = lc;
    });
    Object.keys(latest).forEach(function (k) { if (latest[k].at > (lastP[k] || '')) out[k] = latest[k]; });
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
function patrolsSince_(start) {
  return memo_('psince|' + start, function () {
    const sh = patrolsSheet_(), last = sh.getLastRow(), out = [], STEP = 1500;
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
  });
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
  const cs = currentShift_(u), dow = weekPos_(cs.day).dow;
  // كل القطاعات اللي في نطاق الحساب (مشرف إعمار والمشرف العام من غير قطاعات محددة = كل القطاعات)
  const secs = lists_().sectors.filter(function (s) { return inScope_(u, s); });
  // الوحدة «اتعملت» لو اتعمل عليها مرور في الوردية دي من نفس الجهة:
  // مشرف أمن إعمار بيتحسبله مروره هو بس، ومشرفين الأمن مرورهم بس (مرور إعمار مش بيتحسبلهم)
  const emaar = false, doneSet = {};   // الكل (حتى مشرف إعمار) بيشوف مرور مشرفين الأمن
  patrolsSince_(cs.start).forEach(function (p) {
    if ((p.role === ROLES.emaar) === emaar) doneSet[p.sector + '|' + p.unit] = 1;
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
      return { sector: s, open: patrolState_(u, s, true).open, units: units, done: done, held: held, carried: carry,
        movedTo: cover.length ? other : '', coverBy: cover, away: away, noSup: !cv.day && !cv.night };
    }) };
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
  const ck = 'carry|' + s + '|' + day + '|' + sh + '|' + covSig_(s), cache = CacheService.getScriptCache(), hit = cache.get(ck);
  if (hit) return JSON.parse(hit);
  const w0 = shiftWindows_(day)[sh][0], since = patrolStart_(s), base = new Date(day + 'T12:00:00Z').getTime(), days = [];
  for (let i = 1; i <= 6; i++) days.push(new Date(base - i * 864e5).toISOString().slice(0, 10));
  const first = shiftWindows_(days[days.length - 1])[sh][0], touched = {};
  const add = function (x) { if (x.sector === s && x.role !== ROLES.emaar && x.at < w0) (touched[x.unit] = touched[x.unit] || []).push(x.at); };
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
function markEmpty(token, sector, unit, on) {
  const u = auth_(token, 'add');
  sector = clean_(sector); mustScope_(u, sector);
  unit = canonUnit_(sector, unit) || clean_(unit);
  mustUnit_(unit, sector);
  const lock = LockService.getScriptLock(); lock.waitLock(LOCK_WAIT);
  try {
    forget_('empty');
    const hit = emptyUnits_().filter(function (x) { return x.sector === sector && x.unit.toUpperCase() === unit.toUpperCase(); });
    if (on && !hit.length) emptySheet_().appendRow([sector, unit, u.name, u.username, "'" + stamp_(new Date())]);
    if (!on) hit.reverse().forEach(function (x) { emptySheet_().deleteRow(x.row); });
    forget_('empty');
  } finally { lock.releaseLock(); }
  return sectorProgress_(sector);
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
  holdsSince_(cs.start).forEach(function (h) { if (inScope_(u, h.sector) && h.role === ROLES[u.role]) holds[h.sector + '|' + h.unit] = h; });
  Object.keys(ah).forEach(function (k) { if (inScope_(u, ah[k].sector)) holds[k] = ah[k]; });
  // «وحدات جدولي بس»: الفلترة على السيرفر، فبيوصل الموبايل بنود الجدول بس بدل كل بنود القطاع
  const needSch = withSchedule || (schOnly && !String(unit || '').trim());
  const sch = needSch ? mySchedule(token) : null;
  let list = patrolList(token, sector, unit, mineOnly);
  if (schOnly && !String(unit || '').trim() && sch) {
    const inSch = {}, set = {};
    sch.sectors.forEach(function (x) { inSch[x.sector] = 1; x.units.forEach(function (n) { set[x.sector + '|' + n.toUpperCase()] = 1; }); });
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
    try { patrolOne_(u, String(it && it.id || ''), it && it.status, it && it.action, it && it.count, now, states, fx); return { ok: true }; }
    catch (e) { return { ok: false, err: e.message || String(e) }; }
  });
  if (out.some(function (x) { return x.ok; })) patrolAfter_(fx);
  return out;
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
  writePatrol_(e, status, action, u, now, n);
  // مفقود: الكمية بتقل بالعدد المفقود، والبلاغ بيفضل مفتوح لحد ما الإدارة تقفله (اتلقوا = الكمية ترجع)
  if (status === 'مفقود' && u.role !== 'emaar') { openCase_(e, n, action, u, now); fx.qty = true; }   // الكمية اتغيرت
  if (status !== 'موجود') fx.flags.push([e, status, u, action, n]);
}
function writePatrol_(e, status, action, u, now, count) {
  patrolsSheet_().appendRow([e.id, e.unit, e.sector, e.item, "'" + now, u.name, u.username, ROLES[u.role], u.company || '', status, action || '', count === undefined ? '' : count]);
  // مرور مشرف أمن إعمار بيتحسب لوحده: بيتسجل في شيت المرور (والسجل ولقطات الكاميرات)،
  // بس مش بيغيّر «آخر مرور» على البند، علشان ما يتحسبش لمشرف الأمن ولا يمسح تأخيره.
  if (u.role === 'emaar') return;
  // الحالة الميدانية + آخر مرور + آخر مرور بواسطة: جنب بعض، فكتابة واحدة بدل ٣
  entriesSheet_().getRange(e.row, EC['الحالة الميدانية'] + 1, 1, 3)
    // البلاغ (مفقود/تالف) بيتاخد فيه الإجراء وقت التسجيل، فمش بيفضل معلّق على البند:
    // بيتسجل في شيت المرور بالإجراء، والبند بيرجع عادي ويظهر في المرور الجاي من جديد
    .setValues([['', "'" + now, u.name + ' (' + ROLES[u.role] + ')']]);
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
function myPatrols(token) {
  const u = auth_(token, 'patrol');
  const rows = recentPatrolRows_().slice();
  return rows.reverse().filter(function (r) { return r[6] === u.username; }).slice(0, 30).map(function (r) { return patrolObj_(r); });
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
        if (p.sector !== s || p.role === ROLES.emaar || p.at < a || p.at >= b) return;
        did[p.unit] = 1; (names[p.by] = names[p.by] || {})[p.unit] = 1;
      });
      holds.forEach(function (h) { if (h.sector === s && h.role !== ROLES.emaar && h.at >= a && h.at < b) heldIn[h.unit] = h.reason; });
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
function patrolCompliance(token, day) {
  const u = auth_(token, ['dash', 'events']);
  day = /^\d{4}-\d{2}-\d{2}$/.test(String(day || '')) ? String(day) : currentShift_({}).day;
  const w = shiftWindows_(day);
  return cachedFor_('pcomp|' + day + '|' + scopeSig_(u), 120, function () {   // دقيقتين
    return { day: day, sectors: compliance_(u, day, patrolsSince_(w.day[0]), holdsSince_(w.day[0])) };
  });
}
/** نسبة الالتزام بالجدول في آخر ٧ أيام (الورديات اللي خلصت بس). */
function complianceWeek_(u) {
  const today = currentShift_({}).day, days = [];
  for (let i = 6; i >= 0; i--) days.push(dayKey_(new Date(new Date(today + 'T12:00:00Z').getTime() - i * 864e5)));
  const start = shiftWindows_(days[0]).day[0], rows = patrolsSince_(start), holds = holdsSince_(start);
  let planned = 0, ok = 0, shifts = 0;
  days.forEach(function (d) {
    compliance_(u, d, rows, holds).forEach(function (s) {
      ['day', 'night'].forEach(function (sh) {
        const r = s[sh]; if (!r || r.live || !r.planned) return;
        planned += r.planned; ok += r.done + r.held; shifts++;
      });
    });
  });
  return { planned: planned, ok: ok, shifts: shifts, pct: planned ? Math.round(ok / planned * 100) : null };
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
  return { day: day, visits: order.slice(0, 400).map(function (v) { return withCam_(v, v.first, v.unit, v.user, cams); }) };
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
function dashboard(token) {
  const u = auth_(token, 'dash');
  return cachedFor_('dash|' + scopeSig_(u), 300, function () { return dashboard_(u); });
}
function dashboard_(u) {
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
  let wkDone = 0, wkLate = 0;
  Object.keys(uLast).forEach(function (k) { if (uHeld[k] || uLast[k] >= wk) wkDone++; else wkLate++; });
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
    coverage: cw.pct, covPlanned: cw.planned, covOk: cw.ok, covShifts: cw.shifts,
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
    u.items++; if (e.daysSince > u.days) u.days = e.daysSince;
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
  return { total: list.length, overdueDays: od, units: list.slice(0, 1500) };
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
  const sh = auditsSheet_(), last = sh.getLastRow();
  return values_(sh, A_HEADERS.length, Math.max(2, last - (scope_(u) ? 1999 : 199))).reverse()
    .filter(function (r) { return inScope_(u, r[3]); }).slice(0, 200)
    .map(function (r) { return { date: String(r[0]), by: String(r[1]), sector: String(r[3]), unit: String(r[4]), rating: String(r[5]), notes: String(r[6]), sup: String(r[7] || ''), n: r[8] || '' }; });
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
  const sh = patrolsSheet_(), last = sh.getLastRow();
  values_(sh, P_HEADERS.length, Math.max(2, last - 9999)).forEach(function (r) {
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
  const out = visits_(since).filter(function (v) {
    return v.checked > 0 && (!oneDay || String(v.day).slice(0, 10) === oneDay) && inScope_(u, v.sector) && (!st[v.sector] || st[v.sector].open) && (!sector || v.sector === sector) && (!unit || v.unit.indexOf(unit) >= 0);
  }).map(function (v) { v.first = v.pFirst; v.last = v.pLast; v.added = []; return withCam_(v, v.day, v.unit, v.user, cams); });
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
function installWarm() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'warmCache') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('warmCache').timeBased().everyMinutes(5).create();
  warmCache();
  Logger.log('تمام: التسخين شغال كل ٥ دقايق.');
}
function warmCache() {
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
