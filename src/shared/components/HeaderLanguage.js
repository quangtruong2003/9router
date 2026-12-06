"use client";

import { useState, useSyncExternalStore } from "react";
import { getPreferredLocale } from "@/i18n/preference";
import { LOCALE_FLAGS } from "@/shared/constants/locales";
import LanguageSwitcher from "./LanguageSwitcher";

export default function HeaderLanguage() {
  const [open, setOpen] = useState(false);
  const [overrideLocale, setOverrideLocale] = useState(null);
  const preferredLocale = useSyncExternalStore(
    () => () => {},
    getPreferredLocale,
    () => "en",
  );
  const locale = overrideLocale || preferredLocale;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex items-center justify-center size-11 sm:size-8 rounded-lg text-text-muted hover:text-text-main hover:bg-surface-2 transition-colors duration-[140ms]"
        title="Language"
        aria-label="Change language"
        data-i18n-skip="true"
      >
        <span className="text-base leading-none">{LOCALE_FLAGS[locale] || "🌐"}</span>
      </button>

      <LanguageSwitcher
        hideTrigger
        isOpen={open}
        onClose={(next) => {
          setOpen(false);
          if (next) setOverrideLocale(next);
        }}
      />
    </>
  );
}
