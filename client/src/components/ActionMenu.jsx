import { useCallback, useEffect, useId, useRef, useState } from "react";

/**
 * A "⋮" dropdown that behaves the way users expect a menu to behave: it closes
 * on an outside click, on Escape, and after an item inside it is chosen.
 *
 * The pages previously tracked `menuId`/`menuOpen` in page state and toggled
 * DaisyUI's `dropdown-open` class, with nothing listening for clicks elsewhere
 * — so a menu stayed pinned open while the user clicked the card behind it.
 *
 * @param {object} props
 * @param {string} [props.label] accessible name for the trigger
 * @param {string} [props.icon] Font Awesome icon class for the trigger
 * @param {"end"|"left"|"top"} [props.align] DaisyUI dropdown placement
 * @param {string} [props.buttonClassName]
 * @param {string} [props.menuClassName]
 * @param {import("react").ReactNode} props.children `<li>` menu items
 */
export default function ActionMenu({
  label = "Actions",
  icon = "fa-ellipsis-vertical",
  align = "end",
  buttonClassName = "btn btn-ghost btn-sm btn-square",
  menuClassName = "w-48",
  children,
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef(null);
  const menuId = useId();

  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    if (!open) return undefined;

    // `pointerdown` in the capture phase: the menu is gone before the click
    // reaches whatever is underneath it, so a single click both dismisses the
    // menu and does nothing unintended.
    const onPointerDown = (event) => {
      if (containerRef.current?.contains(event.target)) return;
      setOpen(false);
    };
    const onKeyDown = (event) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      // Escape should hand focus back to the control that opened the menu.
      containerRef.current?.querySelector("button")?.focus();
    };

    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div
      ref={containerRef}
      className={`dropdown dropdown-${align}${open ? " dropdown-open" : ""}`}
    >
      <button
        type="button"
        className={buttonClassName}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((current) => !current)}
      >
        <i className={`fa-solid ${icon}`} />
      </button>
      {open && (
        <ul
          id={menuId}
          // Every item in these menus is an action, so choosing one dismisses
          // the menu without each call site having to remember to close it.
          onClick={close}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") close();
          }}
          className={`dropdown-content z-50 menu rounded-box border border-base-200 bg-base-100 p-2 shadow-lg ${menuClassName}`}
        >
          {children}
        </ul>
      )}
    </div>
  );
}
