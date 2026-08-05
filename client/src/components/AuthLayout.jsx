import { useEffect, useState } from "react";
import { useTranslation } from "../lib/i18n.jsx";
import LanguageToggle from "./LanguageToggle.jsx";
import ThemeToggle from "./ThemeToggle.jsx";

export default function AuthLayout({ children }) {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const timeout = window.setTimeout(() => setLoading(false), 150);
    return () => window.clearTimeout(timeout);
  }, []);

  useEffect(() => {
    const bodyClasses = [
      "min-h-dvh",
      "bg-base-200",
      "text-base-content",
      "font-sans",
      "antialiased",
      "overflow-x-hidden",
    ];
    document.body.classList.add(...bodyClasses);
    return () => document.body.classList.remove(...bodyClasses);
  }, []);

  return (
    <>
      <div className="safe-area-top fixed end-3 top-3 z-40 flex items-center gap-2 sm:end-4 sm:top-4">
        <LanguageToggle
          compact
          className="bg-base-100 shadow-sm rounded-full"
        />
        <ThemeToggle compact className="bg-base-100 shadow-sm" />
      </div>
      {loading && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-base-200/95 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-4">
            <div className="relative">
              <div className="w-16 h-16 rounded-full border-4 border-base-300" />
              <div className="absolute top-0 start-0 w-16 h-16 rounded-full border-4 border-primary border-t-transparent animate-spin" />
            </div>
            <div className="flex items-center gap-2 text-base-content/70">
              <span className="text-lg font-medium">
                {t("common.loadingWord")}
              </span>
              <span className="flex gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-primary animate-bounce" />
                <span className="w-1.5 h-1.5 rounded-full bg-primary animate-bounce [animation-delay:150ms]" />
                <span className="w-1.5 h-1.5 rounded-full bg-primary animate-bounce [animation-delay:300ms]" />
              </span>
            </div>
          </div>
        </div>
      )}

      {!loading && (
        <main className="flex min-h-[100dvh] w-full items-center justify-center px-4 py-16 sm:py-20">
          {children}
        </main>
      )}
    </>
  );
}
