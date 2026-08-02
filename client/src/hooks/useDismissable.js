import { useCallback, useEffect, useRef, useState } from "react";

/**
 * State for a popover/menu that closes when the user clicks away from it.
 *
 * DaisyUI's CSS-only dropdown closes on blur, but every menu in this app is
 * driven by React state (`dropdown-open`), which nothing was resetting — so a
 * menu stayed open until its own trigger was clicked again, and clicking a card
 * behind it did nothing. This hook wires up the three dismissals a menu is
 * expected to have: pointer-down outside, Escape, and route/scroll changes.
 *
 * `pointerdown` rather than `click` so the menu is gone before the click lands
 * on whatever is underneath it.
 *
 * @template T
 * @param {object} [options]
 * @param {T|null} [options.initial] initial open key (`null` = closed)
 * @param {boolean} [options.closeOnScroll] also close when the page scrolls,
 *   for menus anchored to a row that would otherwise drift away from it
 * @returns {{
 *   openKey: T|null,
 *   isOpen: (key: T) => boolean,
 *   toggle: (key: T) => void,
 *   open: (key: T) => void,
 *   close: () => void,
 *   containerRef: import("react").RefObject<HTMLElement>,
 * }}
 */
export function useDismissable({ initial = null, closeOnScroll = false } = {}) {
  const [openKey, setOpenKey] = useState(initial);
  const containerRef = useRef(null);

  const close = useCallback(() => setOpenKey(null), []);
  const open = useCallback((key) => setOpenKey(key), []);
  const toggle = useCallback(
    (key) => setOpenKey((current) => (current === key ? null : key)),
    [],
  );
  const isOpen = useCallback((key) => openKey === key, [openKey]);

  useEffect(() => {
    if (openKey === null || openKey === undefined) return undefined;

    const onPointerDown = (event) => {
      const container = containerRef.current;
      // No container registered means "any outside click closes it".
      if (container?.contains(event.target)) return;
      setOpenKey(null);
    };
    const onKeyDown = (event) => {
      if (event.key === "Escape") setOpenKey(null);
    };

    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    if (closeOnScroll) {
      window.addEventListener("scroll", close, {
        passive: true,
        capture: true,
      });
    }

    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
      if (closeOnScroll) {
        window.removeEventListener("scroll", close, { capture: true });
      }
    };
  }, [openKey, closeOnScroll, close]);

  return { openKey, isOpen, toggle, open, close, containerRef };
}

export default useDismissable;
