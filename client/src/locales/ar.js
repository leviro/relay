/**
 * Arabic catalogue (Modern Standard Arabic, Egypt-leaning where the term is
 * genuinely regional).
 *
 * Translation notes worth keeping, because they are the ones that get
 * "corrected" back to something wrong:
 *
 *  - Product names stay Latin: WhatsApp, Telegram, Google Drive, S3, R2, cron.
 *    Arabic users of these tools read the Latin names; transliterating them
 *    ("واتساب" is common, "تيليجرام" less so) makes cross-referencing the real
 *    apps harder, and mixed-script sentences are exactly where bidi rendering
 *    goes wrong. Where the app's own copy embeds one, the surrounding sentence
 *    is written so the Latin word sits cleanly.
 *  - Any key whose value is missing here falls back to English, so partial
 *    coverage renders as English rather than as a raw key.
 *  - `{placeholder}` names must match the English exactly — they are looked up
 *    by name, not by position.
 *  - Plural objects need Arabic's six categories where the count can realistically
 *    reach them; `other` alone is accepted and used as the fallback.
 */

export default {
  common: {
    loadingWord: "جارٍ التحميل",
    save: "حفظ",
    saveChanges: "حفظ التغييرات",
    cancel: "إلغاء",
    close: "إغلاق",
    delete: "حذف",
    remove: "إزالة",
    edit: "تعديل",
    add: "إضافة",
    create: "إنشاء",
    done: "تم",
    confirm: "تأكيد",
    search: "بحث",
    filter: "تصفية",
    clear: "مسح",
    refresh: "تحديث",
    retry: "إعادة المحاولة",
    loading: "جارٍ التحميل…",
    saving: "جارٍ الحفظ…",
    sending: "جارٍ الإرسال…",
    all: "الكل",
    none: "لا شيء",
    yes: "نعم",
    no: "لا",
    enabled: "مُفعّل",
    disabled: "مُعطّل",
    connected: "متصل",
    notConnected: "غير متصل",
    connect: "اتصال",
    disconnect: "قطع الاتصال",
    manage: "إدارة",
    actions: "إجراءات",
    status: "الحالة",
    name: "الاسم",
    type: "النوع",
    date: "التاريخ",
    time: "الوقت",
    message: "الرسالة",
    optional: "اختياري",
    required: "مطلوب",
    never: "أبدًا",
    unknown: "غير معروف",
    dismiss: "إخفاء",
    dismissError: "إخفاء الخطأ",
    genericError: "حدث خطأ ما. يُرجى المحاولة مرة أخرى.",
    justNow: "الآن",
    perPage: "لكل صفحة:",
    page: "صفحة {page} من {pages}",
    selectedCount: "{count} محدد",
    nothingToShow: "لا يوجد ما يُعرض",
    previous: "السابق",
    next: "التالي",
  },

  bottomNav: {
    label: "التنقل على الجوال",
    home: "الرئيسية",
    menu: "القائمة",
  },

  dialog: {
    confirmTitle: "يُرجى التأكيد",
    close: "إغلاق النافذة",
    cancelAndClose: "إلغاء وإغلاق النافذة",
  },

  avatar: {
    profile: "صورة WhatsApp",
    profileOf: "صورة {name} على WhatsApp",
  },

  nav: {
    sectionNavigation: "التنقل",
    sectionData: "البيانات",
    sectionSystem: "النظام",
    dashboard: "لوحة التحكم",
    connections: "الاتصالات",
    compose: "إنشاء رسالة",
    queue: "قائمة الإرسال",
    scheduled: "المجدولة",
    contacts: "جهات الاتصال",
    templates: "القوالب",
    quickSnippets: "مقتطفات سريعة",
    gallery: "معرض الوسائط",
    calendar: "التقويم",
    campaigns: "الحملات",
    telegram: "Telegram",
    apiAccess: "واجهة الـAPI",
    backups: "النسخ الاحتياطي",
    logs: "السجلات",
    settings: "الإعدادات",
    appName: "WA Scheduler",
    openMenu: "فتح القائمة",
    expandSidebar: "توسيع القائمة الجانبية",
    collapseSidebar: "تصغير القائمة الجانبية",
    closeSidebar: "إغلاق القائمة الجانبية",
    logout: "تسجيل الخروج",
    logoutTitle: "تسجيل الخروج من WA Scheduler",
    openSession: "فتح جلسة WhatsApp",
    administrator: "مسؤول",
    syncingDirectory: "جارٍ مزامنة البيانات…",
    loadingPage: "جارٍ تحميل الصفحة",
    toggleDrawer: "إظهار أو إخفاء قائمة التنقل",
  },

  theme: {
    toggle: "تغيير المظهر",
    light: "فاتح",
    dark: "داكن",
    switchToDark: "التبديل إلى المظهر الداكن",
    switchToLight: "التبديل إلى المظهر الفاتح",
  },

  language: {
    label: "اللغة",
    switch: "تغيير اللغة",
  },

  errorBoundary: {
    title: "تعذّر تحميل هذه الصفحة",
    body: "حدث خطأ أثناء عرض هذه الصفحة. باقي التطبيق يعمل بشكل طبيعي — أعد المحاولة أو انتقل إلى صفحة أخرى.",
    reload: "إعادة تحميل التطبيق",
  },

  connectionGate: {
    connectWhatsApp: "ربط WhatsApp",
    offlineTitle: "WhatsApp غير متصل",
  },

  editor: {
    label: "الرسالة",
    placeholder: "اكتب رسالتك… **عريض**، __مائل__، ~~مشطوب~~، `كود`",
    preview: "معاينة",
    hidePreview: "إخفاء المعاينة",
    previewPlatform: "معاينة — {platform}",
    nothingToPreview: "لا يوجد ما يُعاين بعد",
    showRaw: "عرض الناتج الخام لـ{platform}",
    rawTelegram:
      "تُرسَل إلى Telegram بصيغة MarkdownV2. الشرطات المائلة العكسية مطلوبة للهروب — يرفض Telegram الرسالة بدونها، ولا تظهر للمستلم.",
    rawWhatsApp:
      "تُرسَل إلى WhatsApp كما هي تمامًا — لا يحتاج WhatsApp إلى أي هروب.",
    bold: "عريض",
    italic: "مائل",
    strikethrough: "مشطوب",
    inlineCode: "كود داخل السطر",
    codeBlock: "كتلة كود",
    hintBold: "عريض",
    hintItalic: "مائل",
    hintStrike: "مشطوب",
    hintCode: "كود داخل السطر",
    hintCodeBlock: "كتلة كود",
  },

  login: {
    title: "WA Scheduler",
    subtitle: "سجّل الدخول إلى حسابك",
    username: "اسم المستخدم",
    usernamePlaceholder: "أدخل اسم المستخدم",
    password: "كلمة المرور",
    passwordPlaceholder: "أدخل كلمة المرور",
    signIn: "تسجيل الدخول",
    signingIn: "جارٍ تسجيل الدخول…",
    showPassword: "إظهار كلمة المرور",
    hidePassword: "إخفاء كلمة المرور",
    invalidCredentials: "بيانات الدخول غير صحيحة",
  },

  select: {
    noMatches: "لا توجد نتائج مطابقة",
    placeholder: "اختر…",
    empty: "لا توجد خيارات",
    searchPlaceholder: "بحث…",
    clearSelection: "مسح الاختيار",
  },

  connection: {
    qr: "في انتظار مسح رمز QR",
    logged_out: "تم تسجيل الخروج",
    connected: "متصل",
    connecting: "جارٍ الاتصال…",
    waitingForScan: "في انتظار مسح رمز QR",
    disconnected: "غير متصل",
  },

  dashboard: {
    loadFailed: "تعذّر تحميل لوحة التحكم",
    manageSession: "إدارة الجلسة",
    pending: "قيد الانتظار",
    pendingDesc: "رسائل في قائمة الإرسال",
    scheduled: "مجدولة",
    scheduledDesc: "رسائل قادمة",
    completed: "مكتملة",
    completedDesc: "رسائل تم إرسالها",
    failed: "فاشلة",
    failedDesc: "عمليات إرسال فاشلة",
    quickActions: "إجراءات سريعة",
    sendMessage: "إرسال رسالة",
    scheduleMessage: "جدولة رسالة",
    createCampaign: "إنشاء حملة",
    upcoming: "الرسائل المجدولة القادمة",
    columnTo: "إلى",
    noScheduled: "لا توجد رسائل مجدولة",
    viewAll: "عرض الكل",
  },

  telegramConnect: {
    bot: "بوت Telegram",
    botHint:
      "حساب بوت يُتحكَّم فيه عبر رمز \u2014 مناسب لعمليات الإرسال المُدرَجة في القائمة دون إشراف.",
    connectBot: "ربط البوت",
    connectedAs: "متصل باسم {handle}",
    personal: "حساب Telegram الشخصي",
    personalHint:
      "سجّل الدخول برقم هاتف حقيقي \u2014 يرى محادثات الحساب وقنواته الفعلية ويرسل إليها.",
    personalUnavailable:
      "يتطلب ضبط TELEGRAM_API_ID و TELEGRAM_API_HASH على الخادم (من my.telegram.org/apps).",
    sendCode: "إرسال الرمز",
    codeSentTo: "أدخل الرمز الذي أرسله Telegram إلى",
    verifyCode: "تأكيد الرمز",
    startOver: "البدء من جديد",
    twoFactor: "هذا الحساب مُفعَّل عليه التحقق بخطوتين.",
    passwordHint: "تلميح: {hint}",
    twoFactorPassword: "كلمة مرور التحقق بخطوتين",
    verifyPassword: "تأكيد كلمة المرور",
    dialogTitle: "ربط بوت Telegram",
    dialogBodyBefore: "راسِل",
    dialogBodyAfter:
      "ثم نفّذ الأمر /newbot، والصِق الرمز الذي يعطيك إياه. يُتحقق من الرمز قبل حفظه، ولا يُعرض مرة أخرى بعد ذلك.",
    closeDialog: "إغلاق نموذج الربط",
    disconnectBotTitle: "قطع الاتصال ببوت Telegram؟",
    disconnectBotBody:
      "سيُحذف رمز البوت المحفوظ. تبقى المحادثات وقواعد الربط كما هي، وستُعاد محاولة إرسال رسائل Telegram المُدرَجة في القائمة بمجرد ربط بوت من جديد.",
    disconnectAccountTitle: "قطع الاتصال بحساب Telegram الخاص بك؟",
    disconnectAccountBody:
      "ستُلغى الجلسة المحفوظة وتُحذف، وستحتاج إلى تسجيل الدخول برقم الهاتف والرمز مرة أخرى لإعادة الاتصال.",
  },

  session: {
    subtitle:
      "كل حساب يمكن للتطبيق الإرسال منه \u2014 حساب WhatsApp وهويّتا Telegram \u2014 مُتصلة ومُدارة في مكان واحد.",
    connectionStatus: "حالة الاتصال",
    retryAttempt: "محاولة إعادة الاتصال {attempt}/{max}",
    phone: "الهاتف:",
    nameLabel: "الاسم:",
    connectedAt: "وقت الاتصال:",
    syncing: "جارٍ مزامنة البيانات…",
    syncComplete: "اكتملت المزامنة",
    percent: "{value}٪",
    contactCount: {
      zero: "لا توجد جهات اتصال",
      one: "جهة اتصال واحدة",
      two: "جهتا اتصال",
      few: "{count} جهات اتصال",
      many: "{count} جهة اتصال",
      other: "{count} جهة اتصال",
    },
    chatCount: {
      zero: "لا توجد محادثات",
      one: "محادثة واحدة",
      two: "محادثتان",
      few: "{count} محادثات",
      many: "{count} محادثة",
      other: "{count} محادثة",
    },
    messageCount: {
      zero: "لا توجد رسائل",
      one: "رسالة واحدة",
      two: "رسالتان",
      few: "{count} رسائل",
      many: "{count} رسالة",
      other: "{count} رسالة",
    },
    refreshData: "تحديث البيانات",
    refreshed: "تم تحديث البيانات: {contacts} جهة اتصال، {groups} مجموعة",
    qrCode: "رمز QR",
    qrAlt: "رمز QR الخاص بـWhatsApp",
    qrHint: "امسح رمز QR هذا من تطبيق WhatsApp على هاتفك",
    active: "الجلسة نشطة",
    activeHint: "أنت متصل وجاهز لإرسال الرسائل",
    connectingTitle: "جارٍ الاتصال بـWhatsApp…",
    connectingHint: "يُرجى الانتظار ريثما يتم إنشاء الاتصال",
    noSession: "لا توجد جلسة نشطة",
    noSessionHint: "اضغط \u201Cاتصال\u201D لبدء جلسة جديدة",
    logoutTitle: "تسجيل الخروج من WhatsApp؟",
    logoutBody:
      "ستُزال جلسة WhatsApp الحالية، وستحتاج إلى مسح رمز QR جديد لإعادة الاتصال.",
    telegramIntro:
      "البوت والحساب الشخصي بيانات اعتماد منفصلة ولكلٍّ منهما نطاق وصول مختلف \u2014 اربط أيًّا منهما أو كليهما. بعد الربط يمكنك الإنشاء والمزامنة من",
    telegramPageLink: "صفحة Telegram.",
    loadFailed: "تعذّر تحميل حالة الجلسة",
    connectFailed: "تعذّر الاتصال",
    logoutFailed: "تعذّر تسجيل الخروج",
    refreshFailed: "تعذّر تحديث البيانات",
  },

  jobStatus: {
    pending: "قيد الانتظار",
    scheduled: "مجدولة",
    processing: "قيد المعالجة",
    completed: "مكتملة",
    failed: "فاشلة",
    cancelled: "مُلغاة",
  },

  queue: {
    title: "قائمة الإرسال",
    subtitle: "أدِر مهام الرسائل وتابِعها",
    composeNew: "إنشاء رسالة",
    jobId: "معرّف المهمة",
    source: "المصدر",
    attempts: "المحاولات",
    created: "أُنشئت",
    empty: "لا توجد رسائل في قائمة الإرسال",
    sendMessage: "إرسال رسالة",
    pageNumber: "صفحة {page}",
    attemptCount: {
      zero: "بدون محاولات",
      one: "محاولة واحدة",
      two: "محاولتان",
      few: "{count} محاولات",
      many: "{count} محاولة",
      other: "{count} محاولة",
    },
    rowActions: "إجراءات الرسالة {id}",
    errorPrefix: "خطأ:",
    statusDeletedBadge: "محذوفة",
    statusDeletedTitle: "حُذفت الحالة من WhatsApp",
    cancelTitle: "إلغاء الرسالة المُدرَجة في القائمة؟",
    cancelBody: "ستُزال هذه الرسالة من قائمة الإرسال.",
    cancelSeriesTitle: "إلغاء السلسلة المتكررة؟",
    cancelSeriesBody:
      "سيتوقف هذا التكرار وكل عمليات الإرسال القادمة في السلسلة المتكررة.",
    cancelConfirm: "إلغاء الرسالة",
    cancelled: "تم إلغاء المهمة بنجاح",
    deleteTitle: "حذف سجل المهمة؟",
    deleteBody: "ستُحذف هذه المهمة وتفاصيل إرسالها المحفوظة نهائيًا.",
    deleteConfirm: "حذف المهمة",
    deleted: "تم حذف المهمة بنجاح",
    deleteStatus: "حذف الحالة",
    deleteStatusTitle: "حذف حالة WhatsApp؟",
    deleteStatusBody: "ستُزال الحالة من WhatsApp لدى كل من شاهدها.",
    deleteStatusConfirm: "حذف الحالة",
    statusDeleted: "تم حذف الحالة من WhatsApp بنجاح",
    reschedule: "إعادة الجدولة",
    rescheduleTitle: "إعادة جدولة الرسالة",
    newScheduleTime: "الموعد الجديد",
    closeReschedule: "إغلاق نافذة إعادة الجدولة",
    rescheduled: "تمت إعادة جدولة المهمة بنجاح",
    pickDateTime: "يُرجى اختيار التاريخ والوقت",
    loadFailed: "تعذّر تحميل قائمة الإرسال",
    requestFailed: "فشل الطلب",
  },

  messageType: {
    text: "نص",
    image: "صورة",
    video: "فيديو",
    audio: "صوت",
    document: "مستند",
    album: "ألبوم",
    sticker: "ملصق",
    location: "موقع",
    contact: "جهة اتصال",
    poll: "استطلاع",
  },

  recurrence: {
    none: "مرة واحدة",
    daily: "يوميًا",
    weekly: "أسبوعيًا",
    monthly: "شهريًا",
    yearly: "سنويًا",
  },

  scheduled: {
    title: "الرسائل المجدولة",
    subtitle: "اعرض رسائلك القادمة وأدِرها",
    scheduleNew: "جدولة جديدة",
    overview: "نظرة عامة على الجدول",
    viewCalendar: "عرض التقويم",
    nothingToSummarize: "لا يوجد ما يُلخَّص بعد",
    upcoming: "الرسائل القادمة",
    noSchedule: "بدون موعد",
    processingSoon: "ستُعالَج قريبًا",
    inHoursMinutes: "بعد {hours} س و{minutes} د",
    inMinutes: {
      zero: "الآن",
      one: "بعد دقيقة",
      two: "بعد دقيقتين",
      few: "بعد {count} دقائق",
      many: "بعد {count} دقيقة",
      other: "بعد {count} دقيقة",
    },
    projected: "تكرار قادم ضمن جدول متكرر",
    emptyHint: "جدوِل أول رسالة لك للبدء",
    loadFailed: "تعذّر تحميل الرسائل المجدولة",
  },

  notFound: {
    body: "الصفحة غير موجودة.",
    back: "العودة إلى لوحة التحكم",
  },

  pwa: {
    offline:
      "أنت غير متصل بالإنترنت. الشاشات المحفوظة مؤقتًا لا تزال متاحة، أما البيانات الحية والتعديلات فتحتاج إلى اتصال.",
    updateReady: "تحديث جاهز",
    updateBody: "يتوفر إصدار أحدث من WA Scheduler وجاهز للاستخدام.",
    updateNow: "التحديث الآن",
    later: "لاحقًا",
    installTitle: "تثبيت WA Scheduler",
    installBody: "أضِفه إلى هذا الجهاز للحصول على تطبيق مستقل يعمل دون اتصال.",
    install: "تثبيت",
    notNow: "ليس الآن",
    gotIt: "فهمت",
    installStepsApple:
      "في Safari، اضغط على زر المشاركة ثم اختر \u201Cإضافة إلى الشاشة الرئيسية\u201D.",
    installSteps:
      "افتح قائمة المتصفح واختر \u201Cتثبيت التطبيق\u201D أو \u201Cإضافة إلى الشاشة الرئيسية\u201D. يتطلب ذلك HTTPS أو localhost.",
    installed: "تم تثبيت WA Scheduler بنجاح.",
    alreadyInstalled: "‏WA Scheduler مثبَّت بالفعل على هذا الجهاز.",
  },

  media: {
    images: "صور",
    video: "فيديو",
    audio: "صوت",
    files: "ملفات",
  },

  gallery: {
    searchPlaceholder: "ابحث في الوسائط المحفوظة…",
    closePicker: "إغلاق معرض الوسائط",
    pickerEmpty:
      "لا يوجد شيء محفوظ بعد. فعّل \u201Cالحفظ في المعرض\u201D عند إرسال وسائط، أو ارفع ملفات من صفحة معرض الوسائط.",
    usage: {
      zero: "لا توجد عناصر \u00b7 مُستخدَم {used} من {quota}",
      one: "عنصر واحد \u00b7 مُستخدَم {used} من {quota}",
      two: "عنصران \u00b7 مُستخدَم {used} من {quota}",
      few: "{count} عناصر \u00b7 مُستخدَم {used} من {quota}",
      many: "{count} عنصرًا \u00b7 مُستخدَم {used} من {quota}",
      other: "{count} عنصر \u00b7 مُستخدَم {used} من {quota}",
    },
    useCount: "استخدام ({count})",
    pickerTitle: "اختر من معرض الوسائط",
    empty: "لا توجد وسائط في المعرض بعد",
    use: "استخدام المحدد",
  },
};
