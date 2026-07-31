export default function Footer() {
  return (
    <footer className="footer footer-center p-4 bg-base-100 text-base-content border-t border-base-200 mt-auto">
      <aside className="flex items-center gap-2">
        <i className="fa-brands fa-whatsapp text-primary" />
        <p className="text-sm opacity-70">
          WA Scheduler &copy; {new Date().getFullYear()} — Built with{" "}
          <i className="fa-solid fa-heart text-error text-xs" />
        </p>
      </aside>
    </footer>
  );
}
