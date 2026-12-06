"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export default function Navigation() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const router = useRouter();

  return (
    <nav className="fixed top-0 z-50 w-full bg-[#181411]/80 backdrop-blur-md border-b border-[#3a2f27]">
      <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between">
        {/* Logo */}
        <button
          type="button"
          className="flex min-h-[44px] items-center gap-3 cursor-pointer bg-transparent border-none p-0"
          onClick={() => router.push("/")}
          aria-label="Navigate to home"
        >
          <div className="size-8 rounded bg-linear-to-br from-[#f97815] to-orange-700 flex items-center justify-center text-white">
            <span className="material-symbols-outlined text-[20px]">hub</span>
          </div>
          <h2 className="text-white text-xl font-bold tracking-tight">9Router</h2>
        </button>

        {/* Desktop menu */}
        <div className="hidden md:flex items-center gap-8">
          <a className="text-gray-300 hover:text-white text-sm font-medium transition-colors" href="#features">Features</a>
          <a className="text-gray-300 hover:text-white text-sm font-medium transition-colors" href="#how-it-works">How it Works</a>
          <a className="text-gray-300 hover:text-white text-sm font-medium transition-colors" href="https://github.com/decolua/9router#readme" target="_blank" rel="noopener noreferrer">Docs</a>
          <a className="text-gray-300 hover:text-white text-sm font-medium transition-colors flex items-center gap-1" href="https://github.com/decolua/9router" target="_blank" rel="noopener noreferrer">
            GitHub <span className="material-symbols-outlined text-[14px]">open_in_new</span>
          </a>
        </div>

        {/* CTA + Mobile menu */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => router.push("/dashboard")}
            className="hidden sm:flex h-9 items-center justify-center rounded-lg px-4 bg-[#f97815] hover:bg-[#e0650a] transition-[background-color,box-shadow,transform] duration-[180ms] ease-[var(--ease-out-expo)] active:scale-[0.98] text-[#181411] text-sm font-bold shadow-[0_0_15px_rgba(249,120,21,0.4)] hover:shadow-[0_0_20px_rgba(249,120,21,0.6)]"
          >
            Get Started
          </button>
          <button
            type="button"
            aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
            aria-expanded={mobileMenuOpen}
            className="md:hidden flex size-11 items-center justify-center rounded-lg text-white hover:bg-white/10 transition-colors duration-[150ms]"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
          >
            <span aria-hidden="true" className="material-symbols-outlined">{mobileMenuOpen ? "close" : "menu"}</span>
          </button>
        </div>
      </div>

      {/* Mobile menu dropdown — interruptible smooth collapse */}
      <div
        className="motion-collapsible md:hidden"
        data-state={mobileMenuOpen ? "open" : "closed"}
        aria-hidden={!mobileMenuOpen}
        inert={!mobileMenuOpen || undefined}
      >
        <div>
          <div className="border-t border-[#3a2f27] bg-[#181411]/95 backdrop-blur-md">
            <div className="flex flex-col gap-1 p-4">
              <a className="flex min-h-[44px] items-center rounded-lg px-3 text-gray-300 hover:bg-white/5 hover:text-white text-sm font-medium transition-colors" href="#features" onClick={() => setMobileMenuOpen(false)}>Features</a>
              <a className="flex min-h-[44px] items-center rounded-lg px-3 text-gray-300 hover:bg-white/5 hover:text-white text-sm font-medium transition-colors" href="#how-it-works" onClick={() => setMobileMenuOpen(false)}>How it Works</a>
              <a className="flex min-h-[44px] items-center rounded-lg px-3 text-gray-300 hover:bg-white/5 hover:text-white text-sm font-medium transition-colors" href="https://github.com/decolua/9router#readme" target="_blank" rel="noopener noreferrer">Docs</a>
              <a className="flex min-h-[44px] items-center rounded-lg px-3 text-gray-300 hover:bg-white/5 hover:text-white text-sm font-medium transition-colors" href="https://github.com/decolua/9router" target="_blank" rel="noopener noreferrer">GitHub</a>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  router.push("/dashboard");
                }}
                className="mt-2 h-11 rounded-lg bg-[#f97815] hover:bg-[#e0650a] text-[#181411] text-sm font-bold transition-colors duration-[150ms]"
              >
                Get Started
              </button>
            </div>
          </div>
        </div>
      </div>
    </nav>
  );
}

