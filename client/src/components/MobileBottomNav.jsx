import { Link, useLocation } from "react-router-dom";

const items = [
  { label: "Home", href: "/", icon: "fa-house" },
  { label: "Compose", href: "/compose", icon: "fa-pen-to-square" },
  { label: "Queue", href: "/queue", icon: "fa-list-check" },
  { label: "Calendar", href: "/calendar", icon: "fa-calendar-days" },
];

export default function MobileBottomNav({ onOpenMenu }) {
  const { pathname } = useLocation();

  return (
    <nav
      className="mobile-bottom-nav safe-area-bottom fixed inset-x-0 bottom-0 z-40 border-t border-base-300 bg-base-100/95 shadow-[0_-8px_24px_rgba(0,0,0,0.08)] backdrop-blur lg:hidden"
      aria-label="Mobile navigation"
    >
      <div className="mx-auto grid min-h-16 max-w-lg grid-cols-5 px-1">
        {items.map((item) => {
          const active =
            item.href === "/"
              ? pathname === "/"
              : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              to={item.href}
              className={`flex min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1 py-2 text-[0.68rem] font-medium transition-colors ${active ? "text-primary" : "text-base-content/55 hover:text-base-content"}`}
              aria-current={active ? "page" : undefined}
            >
              <i className={`fa-solid ${item.icon} text-lg`} />
              <span className="truncate">{item.label}</span>
            </Link>
          );
        })}
        <button
          type="button"
          className="flex min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1 py-2 text-[0.68rem] font-medium text-base-content/55 transition-colors hover:text-base-content"
          onClick={onOpenMenu}
          aria-label="Open all navigation"
        >
          <i className="fa-solid fa-bars text-lg" />
          <span>Menu</span>
        </button>
      </div>
    </nav>
  );
}
