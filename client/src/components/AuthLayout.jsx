import { useEffect, useState } from "react";

export default function AuthLayout({ children }) {
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const timeout = window.setTimeout(() => setLoading(false), 150);
    return () => window.clearTimeout(timeout);
  }, []);

  useEffect(() => {
    const bodyClasses = [
      "min-h-screen",
      "bg-base-200",
      "flex",
      "items-center",
      "justify-center",
    ];
    document.body.classList.add(...bodyClasses);
    return () => document.body.classList.remove(...bodyClasses);
  }, []);

  return (
    <>
      {loading && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-base-200/95 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-4">
            <div className="relative">
              <div className="w-16 h-16 rounded-full border-4 border-base-300" />
              <div className="absolute top-0 left-0 w-16 h-16 rounded-full border-4 border-primary border-t-transparent animate-spin" />
            </div>
            <div className="flex items-center gap-2 text-base-content/70">
              <span className="text-lg font-medium">Loading</span>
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
        <main className="w-full flex items-center justify-center">
          {children}
        </main>
      )}
    </>
  );
}
