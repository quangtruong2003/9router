"use client";

import { Suspense, useCallback, useEffect, useMemo, useState, memo } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import Link from "next/link";
import PropTypes from "prop-types";
import ProviderIcon from "@/shared/components/ProviderIcon";
import HeaderMenu from "@/shared/components/HeaderMenu";
import HeaderLanguage from "@/shared/components/HeaderLanguage";
import ThemeToggle from "@/shared/components/ThemeToggle";
import DonateModal from "@/shared/components/DonateModal";
import { openCommandPalette } from "@/shared/components/CommandPalette";
import { useHeaderSearchStore } from "@/store/headerSearchStore";
import { useNavigationStore } from "@/store/navigationStore";
import { OAUTH_PROVIDERS, APIKEY_PROVIDERS } from "@/shared/constants/config";
import { MEDIA_PROVIDER_KINDS, AI_PROVIDERS } from "@/shared/constants/providers";
import { CLI_TOOLS } from "@/shared/constants/cliTools";
import { COMBINED_WEB_ITEM, getDefaultHeaderSearchPlaceholder } from "@/shared/constants/navigation";
import { getProviderIconSrc } from "@/shared/utils/providerIcon";
import { translate } from "@/i18n/runtime";

// Module-level auth status cache so navigating across routes never re-fetches /api/auth/status
let cachedAuthStatus = null;
let inFlightAuthPromise = null;

async function fetchAuthStatusOnce() {
  if (cachedAuthStatus) return cachedAuthStatus;
  if (inFlightAuthPromise) return inFlightAuthPromise;
  inFlightAuthPromise = fetch("/api/auth/status", { cache: "no-store" })
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      cachedAuthStatus = {
        displayName: data?.displayName || data?.samlName || data?.samlEmail || data?.oidcName || data?.oidcEmail || "",
        loginMethod: data?.loginMethod || "",
      };
      return cachedAuthStatus;
    })
    .catch(() => ({ displayName: "", loginMethod: "" }))
    .finally(() => {
      inFlightAuthPromise = null;
    });
  return inFlightAuthPromise;
}

const getPageInfo = (pathname, usageTab = "") => {
  if (!pathname) return { title: "", description: "", breadcrumbs: [] };

  const mediaComboMatch = pathname.match(/\/media-providers\/combo\/([^/]+)$/);
  if (mediaComboMatch) {
    return {
      title: "Media Combo",
      description: "",
      breadcrumbs: [
        { label: "Media Providers", href: "/dashboard/media-providers/web" },
        { label: "Media Combo" },
      ],
    };
  }

  const mediaDetailMatch = pathname.match(/\/media-providers\/([^/]+)\/([^/]+)$/);
  if (mediaDetailMatch) {
    const kindId = mediaDetailMatch[1];
    const providerId = mediaDetailMatch[2];
    const kindConfig = MEDIA_PROVIDER_KINDS.find((k) => k.id === kindId);
    const provider = AI_PROVIDERS[providerId];
    return {
      title: provider?.name || providerId,
      description: "",
      breadcrumbs: [
        { label: "Media Providers", href: `/dashboard/media-providers/${kindId}` },
        { label: kindConfig?.label || kindId, href: `/dashboard/media-providers/${kindId}` },
        { label: provider?.name || providerId, image: getProviderIconSrc(providerId) },
      ],
    };
  }

  const mediaKindMatch = pathname.match(/\/media-providers\/([^/]+)$/);
  if (mediaKindMatch) {
    const kindId = mediaKindMatch[1];
    if (kindId === "web") {
      return {
        title: COMBINED_WEB_ITEM.label,
        description: "Manage web search and web fetch providers",
        icon: COMBINED_WEB_ITEM.icon,
        breadcrumbs: [],
      };
    }
    const kindConfig = MEDIA_PROVIDER_KINDS.find((k) => k.id === kindId);
    return {
      title: kindConfig?.label || kindId,
      description: `Manage your ${kindConfig?.label || kindId} providers`,
      icon: kindConfig?.icon || "perm_media",
      breadcrumbs: [],
    };
  }

  if (pathname === "/dashboard/providers/new") {
    return {
      title: "Add Provider",
      description: "",
      breadcrumbs: [
        { label: "Providers", href: "/dashboard/providers" },
        { label: "Add Provider" },
      ],
    };
  }

  const providerMatch = pathname.match(/\/providers\/([^/]+)$/);
  if (providerMatch) {
    const providerId = providerMatch[1];
    const providerInfo = OAUTH_PROVIDERS[providerId] || APIKEY_PROVIDERS[providerId] || AI_PROVIDERS[providerId];
    if (providerInfo) {
      return {
        title: providerInfo.name,
        description: "",
        breadcrumbs: [
          { label: "Providers", href: "/dashboard/providers" },
          {
            label: providerInfo.name,
            image: getProviderIconSrc(providerInfo.id || providerId),
          },
        ],
      };
    }
  }

  const cliDetailMatch = pathname.match(/\/cli-tools\/([^/]+)$/);
  if (cliDetailMatch) {
    const toolId = cliDetailMatch[1];
    const tool = CLI_TOOLS?.[toolId];
    return {
      title: tool?.name || toolId,
      description: "",
      breadcrumbs: [
        { label: "CLI Tools", href: "/dashboard/cli-tools" },
        { label: tool?.name || toolId },
      ],
    };
  }

  if (pathname.includes("/providers") && !pathname.includes("/media-providers"))
    return { title: "Providers", description: "Manage your AI provider connections", icon: "dns", breadcrumbs: [] };
  if (pathname.includes("/combos"))
    return { title: "Combos", description: "Model combos with fallback", icon: "layers", breadcrumbs: [] };
  if (pathname.includes("/usage")) {
    if (usageTab === "logs") {
      return { title: "Live Request Logs", description: "Realtime request history stream", icon: "receipt_long", breadcrumbs: [] };
    }
    if (usageTab === "details") {
      return { title: "Request Details", description: "Inspect per-request latency, tokens & status", icon: "manage_search", breadcrumbs: [] };
    }
    return { title: "Usage & Analytics", description: "Monitor API usage, tokens, and request traces", icon: "bar_chart", breadcrumbs: [] };
  }
  if (pathname.includes("/auth-files"))
    return { title: "Auth Files", description: "Map provider credentials stored in the local database", icon: "vpn_key", breadcrumbs: [] };
  if (pathname.includes("/quota"))
    return { title: "Quota Tracker", description: "Track and manage your API quota limits", icon: "data_usage", breadcrumbs: [] };
  if (pathname.includes("/mitm"))
    return { title: "MITM Proxy", description: "Intercept CLI tool traffic and route through 9Router", icon: "security", breadcrumbs: [] };
  if (pathname.includes("/pxpipe"))
    return { title: "PXPIPE", description: "Image prompt compression pipeline metrics and health", icon: "image", breadcrumbs: [] };
  if (pathname.includes("/basic-chat"))
    return { title: "Playground Chat", description: "Test connected models directly from the dashboard", icon: "chat", breadcrumbs: [] };
  if (pathname.includes("/settings/pricing"))
    return { title: "Model Pricing", description: "Configure custom pricing overrides", icon: "payments", breadcrumbs: [] };
  if (pathname.includes("/token-saver"))
    return { title: "Token Saver", description: "Compress prompts and outputs to save tokens", icon: "savings", breadcrumbs: [] };
  if (pathname.includes("/cli-tools"))
    return { title: "CLI Tools", description: "Configure CLI tools", icon: "terminal", breadcrumbs: [] };
  if (pathname.includes("/proxy-pools"))
    return { title: "Proxy Pools", description: "Manage your proxy pool configurations", icon: "lan", breadcrumbs: [] };
  if (pathname.includes("/skills"))
    return { title: "Agent Skills", description: "Copy a link and paste to your AI to use 9Router — no install needed", icon: "extension", breadcrumbs: [] };
  if (pathname.includes("/endpoint"))
    return { title: "Endpoint", description: "API endpoint, keys, and quick start snippets", icon: "api", breadcrumbs: [] };
  if (pathname.includes("/profile"))
    return { title: "Settings", description: "Manage your preferences", icon: "settings", breadcrumbs: [] };
  if (pathname.includes("/translator"))
    return { title: "Translator", description: "Debug translation flow between formats", icon: "translate", breadcrumbs: [] };
  if (pathname.includes("/console-log"))
    return { title: "Console Log", description: "Live server console output", icon: "monitor", breadcrumbs: [] };
  if (pathname === "/dashboard")
    return { title: "Endpoint", description: "API endpoint, keys, and quick start snippets", icon: "api", breadcrumbs: [] };
  return { title: "", description: "", breadcrumbs: [] };
};

function UsageTabSync({ onTabChange }) {
  const searchParams = useSearchParams();
  const tab = searchParams.get("tab") || "";
  useEffect(() => {
    onTabChange(tab);
  }, [tab, onTabChange]);
  return null;
}

const Header = memo(function Header({ onMenuClick, showMenuButton = false }) {
  const pathname = usePathname();
  const pendingPathname = useNavigationStore((s) => s.pendingPathname);
  const displayPath = pendingPathname || pathname;
  const [authInfo, setAuthInfo] = useState(() => cachedAuthStatus || { displayName: "", loginMethod: "" });
  const [donateOpen, setDonateOpen] = useState(false);
  const [usageTab, setUsageTab] = useState("");
  const handleUsageTabChange = useCallback((tab) => setUsageTab(tab), []);

  const pageInfo = useMemo(
    () => getPageInfo(displayPath, displayPath?.includes("/usage") && !pendingPathname ? usageTab : ""),
    [displayPath, pendingPathname, usageTab]
  );
  const { title, description, icon, breadcrumbs } = pageInfo;

  useEffect(() => {
    let cancelled = false;
    fetchAuthStatusOnce().then((info) => {
      if (!cancelled && info) setAuthInfo(info);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleLogout = async () => {
    try {
      const res = await fetch("/api/auth/logout", { method: "POST" });
      if (res.ok) {
        cachedAuthStatus = null;
        window.location.assign("/login");
      }
    } catch (err) {
      console.error("Failed to logout:", err);
    }
  };

  return (
    <header className="shrink-0 flex flex-col gap-2 px-4 lg:px-8 pt-[calc(env(safe-area-inset-top)+0.625rem)] pb-2.5 border-b border-border-subtle bg-surface/75 backdrop-blur-xl lg:bg-bg/80 z-20 overflow-x-clip min-w-0">
      <Suspense fallback={null}>
        <UsageTabSync onTabChange={handleUsageTabChange} />
      </Suspense>
      <div className="flex items-center justify-between gap-2 sm:gap-3 min-w-0">
        {/* Optional mobile drawer trigger (hidden when bottom nav handles navigation) */}
        {showMenuButton && onMenuClick && (
          <div className="flex items-center gap-1 lg:hidden shrink-0">
            <button
              type="button"
              onClick={onMenuClick}
              aria-label="Open navigation menu"
              className="flex items-center justify-center size-10 -ml-1.5 rounded-lg text-text-main hover:bg-surface-2 hover:text-primary transition-colors duration-[140ms]"
            >
              <span aria-hidden="true" className="material-symbols-outlined">menu</span>
            </button>
          </div>
        )}

        {/* Page title with breadcrumbs */}
        <div className="flex flex-col min-w-0 flex-1">
          {breadcrumbs.length > 0 ? (
            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
              {breadcrumbs.map((crumb, index) => (
                <div
                  key={`${crumb.label}-${crumb.href || "current"}`}
                  className={`items-center gap-1.5 sm:gap-2 min-w-0 ${
                    index < breadcrumbs.length - 1 ? "hidden sm:flex shrink-0" : "flex flex-1"
                  }`}
                >
                  {index > 0 && (
                    <span aria-hidden="true" className="material-symbols-outlined text-text-muted text-base hidden sm:inline">
                      chevron_right
                    </span>
                  )}
                  {crumb.href ? (
                    <Link
                      href={crumb.href}
                      className="text-sm text-text-muted hover:text-primary transition-colors duration-[120ms] truncate"
                    >
                      {crumb.label}
                    </Link>
                  ) : (
                    <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                      {breadcrumbs.length > 1 && (
                        <Link
                          href={breadcrumbs[breadcrumbs.length - 2].href || "/dashboard"}
                          aria-label={`Back to ${breadcrumbs[breadcrumbs.length - 2].label}`}
                          className="sm:hidden flex size-11 -ml-2 items-center justify-center rounded-lg text-text-muted hover:bg-surface-2 hover:text-text-main shrink-0"
                        >
                          <span aria-hidden="true" className="material-symbols-outlined text-[20px]">arrow_back</span>
                        </Link>
                      )}
                      {crumb.image && (
                        <ProviderIcon
                          src={crumb.image}
                          alt={crumb.label}
                          size={26}
                          className="object-contain rounded max-w-[24px] max-h-[24px] sm:max-w-[26px] sm:max-h-[26px] shrink-0"
                          fallbackText={crumb.label.slice(0, 2).toUpperCase()}
                        />
                      )}
                      <h1 className="text-base lg:text-xl font-semibold text-text-main tracking-tight truncate">
                        {translate(crumb.label)}
                      </h1>
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : title ? (
            <div className="min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                {icon && (
                  <span aria-hidden="true" className="material-symbols-outlined text-primary text-[20px] lg:text-[22px] shrink-0">
                    {icon}
                  </span>
                )}
                <h1 className="text-base lg:text-xl font-semibold tracking-tight text-text-main truncate">
                  {translate(title)}
                </h1>
              </div>
              {description && (
                <p className="hidden lg:block text-xs text-text-muted truncate mt-0.5">
                  {translate(description)}
                </p>
              )}
            </div>
          ) : null}
        </div>

        {/* Right utility actions */}
        <div className="flex items-center gap-0.5 sm:gap-1.5 shrink-0">
          {authInfo.displayName && (authInfo.loginMethod === "OIDC" || authInfo.loginMethod === "SAML") && (
            <div
              className="hidden xl:flex items-center max-w-[220px] px-3 py-1 rounded-full border border-border bg-surface/70 text-xs text-text-muted truncate"
              title={authInfo.displayName}
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[14px] mr-1.5 text-primary">person</span>
              <span className="truncate">{authInfo.displayName}</span>
              <span className="ml-2 shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary">
                {authInfo.loginMethod}
              </span>
            </div>
          )}
          <HeaderSearch pathname={displayPath} className="hidden sm:block sm:w-[210px] lg:w-[230px]" />
          <button
            type="button"
            onClick={openCommandPalette}
            className="flex items-center justify-center sm:justify-start gap-1.5 size-11 sm:w-auto sm:h-8 sm:px-2.5 rounded-lg border border-border bg-surface/70 text-text-muted hover:text-text-main hover:border-primary/40 hover:bg-surface transition-colors duration-[140ms] text-xs"
            title="Quick jump (Ctrl+K)"
            aria-label="Quick jump and search"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-[18px] sm:text-[16px]">search</span>
            <span className="hidden md:inline">Jump…</span>
            <kbd className="hidden md:inline-flex items-center rounded border border-border bg-surface-2 px-1 py-0.5 font-mono text-[10px] leading-none text-text-muted">
              ⌘K
            </kbd>
          </button>
          <button
            type="button"
            onClick={() => setDonateOpen(true)}
            className="hidden md:flex items-center gap-1.5 px-2.5 h-8 rounded-lg border border-pink-500/30 bg-pink-500/10 text-pink-600 dark:text-pink-400 hover:bg-pink-500/20 transition-colors duration-[140ms] text-xs font-medium"
            aria-label="Donate"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-[16px]">volunteer_activism</span>
            <span>Donate</span>
          </button>
          <ThemeToggle />
          <HeaderLanguage />
          <HeaderMenu onLogout={handleLogout} />
        </div>
      </div>

      {/* Mobile inline page search when a route supports header search (inferred from pathname -> CLS = 0) */}
      <HeaderSearch pathname={displayPath} className="sm:hidden w-full" />
      <DonateModal isOpen={donateOpen} onClose={() => setDonateOpen(false)} />
    </header>
  );
});

function HeaderSearch({ pathname, className = "w-[220px]" }) {
  const visible = useHeaderSearchStore((s) => s.visible);
  const query = useHeaderSearchStore((s) => s.query);
  const placeholder = useHeaderSearchStore((s) => s.placeholder);
  const setQuery = useHeaderSearchStore((s) => s.setQuery);

  const defaultPlaceholder = getDefaultHeaderSearchPlaceholder(pathname);
  if (!visible && !defaultPlaceholder) return null;
  const effectivePlaceholder = (visible && placeholder) || defaultPlaceholder || "Search...";

  return (
    <div className={`relative ${className}`}>
      <span aria-hidden="true" className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-text-muted text-[16px] pointer-events-none">
        search
      </span>
      <input
        type="text"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={effectivePlaceholder}
        aria-label={effectivePlaceholder}
        className="w-full h-11 sm:h-8 pl-8 pr-11 sm:pr-8 rounded-lg border border-border bg-surface/80 text-base sm:text-sm text-text-main placeholder:text-text-muted/70 focus:outline-none focus:border-primary/50 focus:ring-2 focus:ring-brand-500/20 transition-[border-color,box-shadow] duration-[140ms]"
      />
      {query && (
        <button
          type="button"
          onClick={() => setQuery("")}
          className="absolute right-0 top-1/2 -translate-y-1/2 flex size-11 sm:size-7 items-center justify-center text-text-muted hover:text-text-main rounded"
          aria-label="Clear search"
        >
          <span aria-hidden="true" className="material-symbols-outlined text-[16px]">close</span>
        </button>
      )}
    </div>
  );
}

Header.propTypes = {
  onMenuClick: PropTypes.func,
  showMenuButton: PropTypes.bool,
};

export default Header;
