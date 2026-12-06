/**
 * Single source of truth for 9Router dashboard navigation architecture.
 * Shared across desktop collapsible Sidebar and mobile thumb-zone navigation.
 */

export const VISIBLE_MEDIA_KINDS = ["embedding", "image", "video", "tts", "stt", "systemone"];

export const COMBINED_WEB_ITEM = {
  id: "web",
  label: "Web Fetch & Search",
  icon: "travel_explore",
  href: "/dashboard/media-providers/web",
};

export const WORKSPACE_NAV_ITEMS = [
  { href: "/dashboard/endpoint", label: "Endpoint & Key", shortLabel: "Endpoint", icon: "api" },
  { href: "/dashboard/providers", label: "Providers", shortLabel: "Providers", icon: "dns" },
  { href: "/dashboard/combos", label: "Combo & Vision", shortLabel: "Combos", icon: "layers" },
  { href: "/dashboard/usage", label: "Usage", shortLabel: "Usage", icon: "bar_chart" },
  { href: "/dashboard/quota", label: "Quota Tracker", shortLabel: "Quota", icon: "data_usage" },
];

export const TOOLS_NAV_ITEMS = [
  { href: "/dashboard/basic-chat", label: "Playground Chat", icon: "chat" },
  { href: "/dashboard/cli-tools", label: "CLI Tools", icon: "terminal" },
  { href: "/dashboard/token-saver", label: "Token Saver", icon: "savings" },
  { href: "/dashboard/proxy-pools", label: "Proxy Pools", icon: "lan" },
  { href: "/dashboard/skills", label: "Skills", icon: "extension" },
];

export const SYSTEM_NAV_ITEMS = [
  { href: "/dashboard/console-log", label: "Console Log", icon: "monitor" },
  { href: "/dashboard/translator", label: "Translator", icon: "translate", requiresTranslator: true },
  { href: "/dashboard/profile", label: "Settings", icon: "settings" },
];

export const EXTERNAL_NAV_ITEMS = [
  { href: "https://9remote.cc", label: "9Remote", icon: "computer", badge: "HOT" },
  { href: "https://9english.net/", label: "9English", icon: "translate" },
];

// Top 4 highest-frequency workflows sit directly in the mobile thumb zone.
// The 5th slot ("More") opens the responsive bottom sheet for secondary tools & settings.
export const MOBILE_PRIMARY_TABS = WORKSPACE_NAV_ITEMS.slice(0, 4);

export function isNavHrefActive(pathname, href) {
  if (!pathname || !href) return false;
  if (href === "/dashboard/endpoint") {
    return pathname === "/dashboard" || pathname.startsWith("/dashboard/endpoint");
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function getMobileActiveTabIndex(pathname) {
  const idx = MOBILE_PRIMARY_TABS.findIndex((item) => isNavHrefActive(pathname, item.href));
  return idx === -1 ? MOBILE_PRIMARY_TABS.length : idx;
}

// Routes that mount an inline header search bar; inferring from pathname lets Header
// reserve & render the mobile search row on SSR/first paint (prevents 0.05 CLS jump).
const ROUTE_HEADER_SEARCH_PLACEHOLDERS = {
  "/dashboard/providers": "Search providers...",
  "/dashboard/cli-tools": "Search CLI tools...",
};

export function getDefaultHeaderSearchPlaceholder(pathname) {
  if (!pathname) return null;
  const clean = pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
  return ROUTE_HEADER_SEARCH_PLACEHOLDERS[clean] || null;
}
