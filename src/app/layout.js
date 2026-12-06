import { Inter } from "next/font/google";
import { GoogleAnalytics } from "@next/third-parties/google";
import "material-symbols/outlined.css";
import "./globals.css";
import { ThemeProvider } from "@/shared/components/ThemeProvider";
import "@/lib/network/initOutboundProxy"; // Auto-initialize outbound proxy env
import "@/shared/services/bootstrap"; // Auto-run initializeApp (watchdog, auto-resume tunnel)
import { initConsoleLogCapture } from "@/lib/consoleLogBuffer";
import { RuntimeI18nProvider } from "@/i18n/RuntimeI18nProvider";
import { loadState } from "@/lib/tunnel/shared/state.js";

// Hook console immediately at module load time (server-side only, runs once)
initConsoleLogCapture();

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
});

function getTunnelHmrTarget() {
  if (process.env.NODE_ENV !== "development") return null;

  const state = loadState();
  if (!/^[a-z0-9]{6}$/.test(state?.shortId || "")) return null;

  try {
    const tunnel = new URL(state.tunnelUrl);
    if (tunnel.protocol !== "https:" || !/^[a-z0-9-]+\.trycloudflare\.com$/.test(tunnel.hostname) || tunnel.port) return null;
    return { publicHost: `r${state.shortId}.abc-tunnel.us`, directHost: tunnel.host };
  } catch {
    return null;
  }
}

export const metadata = {
  title: "9Router - AI Infrastructure Management",
  description: "One endpoint for all your AI providers. Manage keys, monitor usage, and scale effortlessly.",
  icons: {
    icon: "/favicon.svg",
  },
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#FDFAF6" },
    { media: "(prefers-color-scheme: dark)", color: "#1a1a1a" },
  ],
};

export default function RootLayout({ children }) {
  const tunnelHmrTarget = getTunnelHmrTarget();

  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Apply persisted theme + desktop sidebar rail state before first paint; suppressHydrationWarning avoids false mismatches when browser extensions prepend <script> into <head>. */}
        <script
          suppressHydrationWarning
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var r=document.documentElement;var s=localStorage.getItem('theme');var t=s?(JSON.parse(s).state||{}).theme:'system';t=t||'system';var m=window.matchMedia('(prefers-color-scheme: dark)').matches;if(t==='dark'||(t==='system'&&m)){r.classList.add('dark')}if(localStorage.getItem('9router:sidebar-collapsed')==='1'){r.classList.add('sidebar-collapsed')}}catch(e){}})();`,
          }}
        />
        <script
          suppressHydrationWarning
          dangerouslySetInnerHTML={{
            __html: `var d=document,r=d.documentElement,f=function(){r.classList.add('fonts-loaded')};if(d.fonts&&d.fonts.load){d.fonts.load('24px "Material Symbols Outlined"').then(f).catch(f);setTimeout(f,3000)}else{f()}`,
          }}
        />
        {tunnelHmrTarget && (
          <script
            suppressHydrationWarning
            dangerouslySetInnerHTML={{
              // shortcut: the HMR target is fixed per page load; reload after cloudflared rotates its URL.
              __html: `(function(t){if(location.hostname!==t.publicHost)return;var W=window.WebSocket;window.WebSocket=class extends W{constructor(url,protocols){if(typeof url==="string"&&url.includes("/_next/hmr")){var u=new URL(url);if(u.hostname===t.publicHost&&u.pathname.endsWith("/_next/hmr")){u.host=t.directHost;url=u.href}}super(url,protocols)}}})(${JSON.stringify(tunnelHmrTarget)})`,
            }}
          />
        )}
      </head>
      <body className={`${inter.variable} font-sans antialiased`}>
        <ThemeProvider>
          <RuntimeI18nProvider>
            {children}
          </RuntimeI18nProvider>
        </ThemeProvider>
        <GoogleAnalytics gaId={"G-LC959F603F"} />
      </body>
    </html>
  );
}
