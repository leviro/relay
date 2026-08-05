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
