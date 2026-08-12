import {
  Children,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "../lib/i18n.jsx";

/**
 * A "⋮" dropdown that behaves the way users expect a menu to behave: it closes
 * on an outside click, on Escape, and after an item inside it is chosen.
 *
 * The pages previously tracked `menuId`/`menuOpen` in page state and toggled
 * DaisyUI's `dropdown-open` class, with nothing listening for clicks elsewhere
 * — so a menu stayed pinned open while the user clicked the card behind it.
 *
 * The menu itself is rendered through a portal into `document.body` and
 * positioned with `position: fixed` from the trigger's own bounding rect,
 * rather than relying on DaisyUI's CSS-anchored `dropdown-content`. That
 * class is absolutely positioned relative to its dropdown ancestor, so once
 * this sits inside a table wrapped in `overflow-x-auto` (see DataTable) the
 * menu got clipped by that ancestor's scroll box instead of floating above
 * the page. A portal has no such ancestor to be clipped by.
 *
 * @param {object} props
 * @param {string} [props.label] accessible name for the trigger
 * @param {string} [props.icon] Font Awesome icon class for the trigger
 * @param {"end"|"left"|"top"} [props.align] menu placement relative to the trigger
 * @param {string} [props.buttonClassName]
 * @param {string} [props.menuClassName]
 * @param {import("react").ReactNode} props.children `<li>` menu items
 */
export default function ActionMenu({
  label,
  icon = "fa-ellipsis-vertical",
  align = "end",
  buttonClassName = "btn btn-ghost btn-sm btn-square",
  menuClassName = "w-48",
  // The wrapper is `inline-block` so a table-row trigger shrink-wraps its
  // icon. A toolbar trigger that wants to fill a flex cell has to widen the
  // wrapper too — `w-full` on the button alone resolves against an
  // inline-block whose own width is still shrink-to-fit, so the button ends up
  // icon-sized inside a full-width slot.
  containerClassName = "inline-block",
  // Icon-only is right for a dense row of table actions, but a standalone
  // trigger (e.g. a toolbar "Import" button) reads as broken without visible
  // text next to the icon — this opts a specific call site into showing it.
  showLabel = false,
  children,
}) {
  const { t, isRtl } = useTranslation();
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState(null);
  const containerRef = useRef(null);
  const buttonRef = useRef(null);
  const menuRef = useRef(null);
  const menuId = useId();

  const close = useCallback(() => setOpen(false), []);

  const updatePosition = useCallback(() => {
    const button = buttonRef.current;
    if (!button) return;
    const rect = button.getBoundingClientRect();
    const gap = 4;
    const margin = 8;
    const viewport = window.innerHeight;
    const next = { minWidth: rect.width };

    // How tall the menu is, once it exists. On the first open it does not yet,
    // and the layout effect runs again after it is mounted — so the first pass
    // guesses and the second corrects, which is invisible because both happen
    // before paint.
    const menuHeight = menuRef.current?.getBoundingClientRect().height ?? 0;
    const roomBelow = viewport - rect.bottom - gap - margin;
    const roomAbove = rect.top - gap - margin;

    /**
     * Which way the menu opens.
     *
     * `position: fixed` is what stops a table's `overflow-x: auto` clipping
     * this — and it is also why running off the bottom edge is not "further
     * down the page" but *unreachable*: no scroll brings a fixed element back.
     * A trigger on the last row of a long list therefore opened a menu the
     * operator could not see or click, and the click looked like it had done
     * nothing at all.
     *
     * So: below when it fits, above when it does not, and whichever side has
     * more room when neither does — with `maxHeight` in that last case, so the
     * menu is scrollable rather than cut off.
     */
    const wantsAbove = align === "top";
    const fitsBelow = menuHeight === 0 || menuHeight <= roomBelow;
    const fitsAbove = menuHeight === 0 || menuHeight <= roomAbove;
    const openAbove = wantsAbove
      ? fitsAbove || !fitsBelow
      : !fitsBelow && fitsAbove;

    if (openAbove) {
      next.bottom = viewport - rect.top + gap;
    } else {
      next.top = rect.bottom + gap;
    }
    if (menuHeight > 0 && !fitsBelow && !fitsAbove) {
      // Neither side fits: pin inside the viewport and let it scroll. Half a
      // menu that scrolls is usable; a menu past an edge is not.
      next.top = margin;
      next.bottom = undefined;
      next.maxHeight = `${Math.max(viewport - margin * 2, 96)}px`;
      next.overflowY = "auto";
    }
    // `align` is logical: "end" means the trigger's trailing edge, which is the
    // right edge in English and the left edge in Arabic. Computing it from the
    // measured rect (rather than letting a CSS `inset-inline-end` do it) is why
    // this has to know the direction — a portal into `document.body` is
    // positioned in physical pixels no matter what `dir` says.
    const hugStart = align === "left" ? !isRtl : isRtl;
    if (hugStart) {
      next.left = rect.left;
    } else {
      next.right = window.innerWidth - rect.right;
    }
    setPosition(next);
  }, [align, isRtl]);

  /**
   * Two passes, and the second is the one that can flip it.
   *
   * The portal is not rendered until `position` is set, so on the first pass
   * there is no menu to measure and the placement is a guess. `hasPosition`
   * flips false→true exactly once per open, which re-runs this after the list
   * exists — and cannot loop, because the second pass leaves it true.
   * Both happen before paint, so nothing is seen to move.
   */
  const hasPosition = position !== null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: hasPosition is the trigger for the second pass, not a value the effect reads
  useLayoutEffect(() => {
    if (open) updatePosition();
  }, [open, updatePosition, hasPosition]);

  useEffect(() => {
    if (!open) return undefined;

    // `pointerdown` in the capture phase: the menu is gone before the click
    // reaches whatever is underneath it, so a single click both dismisses the
    // menu and does nothing unintended.
    const onPointerDown = (event) => {
      if (containerRef.current?.contains(event.target)) return;
      if (menuRef.current?.contains(event.target)) return;
      setOpen(false);
    };
    const onKeyDown = (event) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      // Escape should hand focus back to the control that opened the menu.
      buttonRef.current?.focus();
    };
    // The trigger can scroll out from under an already-open menu (a table's
    // own horizontal/vertical scroll, or the page), so the fixed position is
    // recomputed on every scroll rather than only once at open time.
    const onReposition = () => updatePosition();

    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", onReposition, true);
    window.addEventListener("resize", onReposition);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", onReposition, true);
      window.removeEventListener("resize", onReposition);
    };
  }, [open, updatePosition]);

  // Call sites build their items conditionally — `{canEdit && <li>…</li>}` —
  // so a row where every condition is false passed nothing but `false` values.
  // The menu still opened, as an empty white box floating over the page.
  // `Children.toArray` drops null/false/undefined, which is exactly the count
  // that matters: how many items would actually render.
  const isEmpty = Children.toArray(children).length === 0;

  useEffect(() => {
    if (isEmpty) setOpen(false);
  }, [isEmpty]);

  return (
    <div ref={containerRef} className={containerClassName}>
      <button
        type="button"
        ref={buttonRef}
        className={buttonClassName}
        aria-label={showLabel ? undefined : (label ?? t("common.actions"))}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        // Disabled rather than hidden: a row that keeps its trigger in the same
        // column stays aligned with every other row, and a greyed control says
        // "nothing to do here" where a missing one says "still loading".
        disabled={isEmpty}
        title={isEmpty ? t("common.noActions") : undefined}
        onClick={() => setOpen((current) => !current)}
      >
        <i className={`fa-solid ${icon}`} />
        {showLabel && (label ?? t("common.actions"))}
      </button>
      {open &&
        !isEmpty &&
        position &&
        createPortal(
          <ul
            id={menuId}
            ref={menuRef}
            // Every item in these menus is an action, so choosing one dismisses
            // the menu without each call site having to remember to close it.
            onClick={close}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") close();
            }}
            style={{ position: "fixed", ...position }}
            className={`menu z-[100] rounded-box border border-base-200 bg-base-100 p-2 shadow-lg ${menuClassName}`}
          >
            {children}
          </ul>,
          document.body,
        )}
    </div>
  );
}
