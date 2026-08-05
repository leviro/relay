/**
 * English catalogue — the source of truth for every user-facing string.
 *
 * This is also the fallback: `t()` falls back here before it falls back to the
 * raw key, so a key that exists in English but not yet in Arabic renders in
 * English rather than showing a dotted path to a user.
 *
 * Conventions:
 *  - Keys are grouped by the page or component that owns them; `common.*` is
 *    for strings that genuinely appear in several places. Resist putting a
 *    string in `common` just because it is short — "Save" in two places with
 *    two meanings needs two keys, because the Arabic differs.
 *  - `{placeholder}` interpolation; a numeric `count` value also selects the
 *    plural form from a `{ one, other, ... }` object.
 *  - Sentence case, matching the existing UI.
 */

export default {
  common: {
    loadingWord: "Loading",
    save: "Save",
    saveChanges: "Save changes",
    cancel: "Cancel",
    close: "Close",
    delete: "Delete",
    remove: "Remove",
    edit: "Edit",
    add: "Add",
    create: "Create",
    done: "Done",
    confirm: "Confirm",
    search: "Search",
    filter: "Filter",
    clear: "Clear",
    refresh: "Refresh",
    retry: "Try again",
    loading: "Loading…",
    saving: "Saving…",
    sending: "Sending…",
    all: "All",
    none: "None",
    yes: "Yes",
    no: "No",
    enabled: "Enabled",
    disabled: "Disabled",
    connected: "Connected",
    notConnected: "Not connected",
    connect: "Connect",
    disconnect: "Disconnect",
    manage: "Manage",
    actions: "Actions",
    status: "Status",
    name: "Name",
    type: "Type",
    date: "Date",
    time: "Time",
    message: "Message",
    optional: "optional",
    required: "Required",
    never: "Never",
    unknown: "Unknown",
    dismiss: "Dismiss",
    dismissError: "Dismiss error",
    genericError: "Something went wrong. Please try again.",
    justNow: "just now",
    perPage: "Per page:",
    page: "Page {page} of {pages}",
    selectedCount: "{count} selected",
    nothingToShow: "Nothing to display",
    previous: "Previous",
    next: "Next",
  },

  bottomNav: {
    label: "Mobile navigation",
    home: "Home",
    menu: "Menu",
  },

  dialog: {
    confirmTitle: "Please confirm",
    close: "Close dialog",
    cancelAndClose: "Cancel and close dialog",
  },

  avatar: {
    profile: "WhatsApp profile",
    profileOf: "{name}'s WhatsApp profile",
  },

  nav: {
    sectionNavigation: "Navigation",
    sectionData: "Data",
    sectionSystem: "System",
    dashboard: "Dashboard",
    connections: "Connections",
    compose: "Compose",
    queue: "Queue",
    scheduled: "Scheduled",
    contacts: "Contacts",
    templates: "Templates",
    quickSnippets: "Quick snippets",
    gallery: "Gallery",
    calendar: "Calendar",
    campaigns: "Campaigns",
    telegram: "Telegram",
    apiAccess: "API Access",
    backups: "Backups",
    logs: "Logs",
    settings: "Settings",
    appName: "WA Scheduler",
    openMenu: "Open menu",
    expandSidebar: "Expand sidebar",
    collapseSidebar: "Minimize sidebar",
    closeSidebar: "Close sidebar",
    logout: "Log out",
    logoutTitle: "Log out of WA Scheduler",
    openSession: "Open WhatsApp session",
    administrator: "Administrator",
    syncingDirectory: "Syncing directory…",
    loadingPage: "Loading page",
    toggleDrawer: "Toggle navigation drawer",
  },

  theme: {
    toggle: "Switch theme",
    light: "Light",
    dark: "Dark",
    switchToDark: "Switch to dark mode",
    switchToLight: "Switch to light mode",
  },

  language: {
    label: "Language",
    switch: "Change language",
  },

  errorBoundary: {
    title: "This page failed to load",
    body: "Something in this view broke while rendering. The rest of the app is still working — try again, or move to another page.",
    reload: "Reload the app",
  },

  connectionGate: {
    connectWhatsApp: "Connect WhatsApp",
    offlineTitle: "WhatsApp is offline",
  },

  editor: {
    label: "Message",
    placeholder: "Write your message… **bold**, __italic__, ~~strike~~, `code`",
    preview: "Preview",
    hidePreview: "Hide preview",
    previewPlatform: "Preview — {platform}",
    nothingToPreview: "Nothing to preview yet",
    showRaw: "Show raw {platform} output",
    rawTelegram:
      "Sent to Telegram as MarkdownV2. The backslashes are required escaping — Telegram rejects the message without them, and they are not shown to the recipient.",
    rawWhatsApp:
      "Sent to WhatsApp exactly as shown — WhatsApp needs no escaping.",
    bold: "Bold",
    italic: "Italic",
    strikethrough: "Strikethrough",
    inlineCode: "Inline code",
    codeBlock: "Code block",
    hintBold: "bold",
    hintItalic: "italic",
    hintStrike: "strikethrough",
    hintCode: "inline code",
    hintCodeBlock: "code block",
  },

  login: {
    title: "WA Scheduler",
    subtitle: "Sign in to your account",
    username: "Username",
    usernamePlaceholder: "Enter username",
    password: "Password",
    passwordPlaceholder: "Enter password",
    signIn: "Sign In",
    signingIn: "Signing in…",
    showPassword: "Show password",
    hidePassword: "Hide password",
    invalidCredentials: "Invalid credentials",
  },

  select: {
    noMatches: "No matches",
    placeholder: "Select…",
    empty: "No options",
    searchPlaceholder: "Search…",
    clearSelection: "Clear selection",
  },

  connection: {
    connected: "Connected",
    connecting: "Connecting…",
    waitingForScan: "Waiting for QR scan",
    disconnected: "Disconnected",
  },

  dashboard: {
    loadFailed: "Failed to load dashboard",
    manageSession: "Manage Session",
    pending: "Pending",
    pendingDesc: "Messages in queue",
    scheduled: "Scheduled",
    scheduledDesc: "Upcoming messages",
    completed: "Completed",
    completedDesc: "Messages sent",
    failed: "Failed",
    failedDesc: "Failed deliveries",
    quickActions: "Quick Actions",
    sendMessage: "Send a Message",
    scheduleMessage: "Schedule a Message",
    createCampaign: "Create Campaign",
    upcoming: "Upcoming Scheduled Messages",
    columnTo: "To",
    noScheduled: "No scheduled messages",
    viewAll: "View All",
  },

  jobStatus: {
    pending: "Pending",
    scheduled: "Scheduled",
    processing: "Processing",
    completed: "Completed",
    failed: "Failed",
    cancelled: "Cancelled",
  },

  queue: {
    title: "Message Queue",
    subtitle: "Manage and monitor your message jobs",
    composeNew: "Compose New",
    jobId: "Job ID",
    source: "Source",
    attempts: "Attempts",
    created: "Created",
    empty: "No messages in queue",
    sendMessage: "Send a message",
    pageNumber: "Page {page}",
    attemptCount: {
      one: "1 attempt",
      other: "{count} attempts",
    },
    rowActions: "Actions for message {id}",
    errorPrefix: "Error:",
    statusDeletedBadge: "deleted",
    statusDeletedTitle: "Status deleted from WhatsApp",
    cancelTitle: "Cancel queued message?",
    cancelBody: "This message will be removed from the delivery queue.",
    cancelSeriesTitle: "Cancel recurring series?",
    cancelSeriesBody:
      "This occurrence and all future deliveries in the recurring series will stop.",
    cancelConfirm: "Cancel message",
    cancelled: "Job cancelled successfully",
    deleteTitle: "Delete queue record?",
    deleteBody:
      "This job and its stored delivery details will be permanently deleted.",
    deleteConfirm: "Delete job",
    deleted: "Job deleted successfully",
    deleteStatus: "Delete Status",
    deleteStatusTitle: "Delete WhatsApp status?",
    deleteStatusBody:
      "The status will be removed from WhatsApp for every viewer.",
    deleteStatusConfirm: "Delete status",
    statusDeleted: "Status deleted from WhatsApp successfully",
    reschedule: "Reschedule",
    rescheduleTitle: "Reschedule Message",
    newScheduleTime: "New Schedule Time",
    closeReschedule: "Close reschedule dialog",
    rescheduled: "Job rescheduled successfully",
    pickDateTime: "Please select a date and time",
    loadFailed: "Failed to load queue",
    requestFailed: "Request failed",
  },

  messageType: {
    text: "Text",
    image: "Image",
    video: "Video",
    audio: "Audio",
    document: "Document",
    album: "Album",
    sticker: "Sticker",
    location: "Location",
    contact: "Contact",
    poll: "Poll",
  },

  recurrence: {
    none: "One-off",
    daily: "Daily",
    weekly: "Weekly",
    monthly: "Monthly",
    yearly: "Yearly",
  },

  scheduled: {
    title: "Scheduled Messages",
    subtitle: "View and manage your upcoming messages",
    scheduleNew: "Schedule New",
    overview: "Schedule Overview",
    viewCalendar: "View Calendar",
    nothingToSummarize: "Nothing to summarize yet",
    upcoming: "Upcoming Messages",
    noSchedule: "no schedule",
    processingSoon: "processing soon",
    inHoursMinutes: "in {hours}h {minutes}m",
    inMinutes: {
      one: "in 1 minute",
      other: "in {count} minutes",
    },
    projected: "Upcoming recurring occurrence",
    emptyHint: "Schedule your first message to get started",
    loadFailed: "Failed to load scheduled messages",
  },

  notFound: {
    body: "Page not found.",
    back: "Back to Dashboard",
  },

  pwa: {
    offline:
      "You are offline. Cached screens remain available; live data and changes need a connection.",
    updateReady: "Update ready",
    updateBody: "A newer WA Scheduler version is ready to use.",
    updateNow: "Update now",
    later: "Later",
    installTitle: "Install WA Scheduler",
    installBody:
      "Add it to this device for a standalone, offline-ready app shell.",
    install: "Install",
    notNow: "Not now",
    gotIt: "Got it",
    installStepsApple: "In Safari, tap Share, then choose Add to Home Screen.",
    installSteps:
      "Open your browser menu and choose Install app or Add to Home screen. HTTPS or localhost is required.",
    installed: "WA Scheduler was installed successfully.",
    alreadyInstalled: "WA Scheduler is already installed on this device.",
  },

  media: {
    images: "Images",
    video: "Video",
    audio: "Audio",
    files: "Files",
  },

  gallery: {
    searchPlaceholder: "Search saved media…",
    closePicker: "Close gallery",
    pickerEmpty:
      "Nothing saved yet. Tick \u201CSave to gallery\u201D when you send media, or upload from the Gallery page.",
    usage: {
      one: "{count} item \u00b7 {used} of {quota} used",
      other: "{count} items \u00b7 {used} of {quota} used",
    },
    useCount: "Use ({count})",
    pickerTitle: "Choose from the gallery",
    empty: "Nothing in the gallery yet",
    use: "Use selection",
  },
};
