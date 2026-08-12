import { useCallback, useEffect, useRef } from "react";

/**
 * One horizontally scrollable row of tabs.
 *
 * Every filter strip in this app used to be a `flex-wrap` row of buttons. That
 * is fine at desk width and wrong on a phone: six status filters wrapped onto
 * three lines, pushing the thing being filtered below the fold, and a wrapped
 * `tabs-box` drew its rounded container around a two-line block so the
 * selected tab no longer looked like it belonged to the row (the platform
 * picker in Compose was the worst of them — "WhatsApp | Both" on one line and
 * "Telegram" orphaned on the next).
 *
 * So the row never wraps. It scrolls, the way the tab bars in WhatsApp and
 * Telegram themselves do, with the scrollbar hidden and the active tab
 * scrolled into view — including on first render, so a filter restored from
 * the URL is not off-screen with nothing to suggest it exists.
 *
 * `hideLabelsBelow` is for strips whose icons carry the meaning on their own
 * (a WhatsApp mark, a Telegram mark). The label stays in the accessible name
 * either way, so the control is never icon-only to a screen reader.
 *
 * **`variant="segmented"` is for a choice between two.** A scrolling strip is
 * the answer to "six filters do not fit"; with two items there is nothing to
 * scroll and the strip reads as the beginning of a longer list that happens to
 * have been cut short — an operator looks for the rest. A segmented control
 * says the opposite: these two are all there is, and one of them is on. Same
 * component, same `role="tablist"`, because a second hand-rolled tab strip is
 * how the two drift apart.
 */

const SIZE_CLASS = {
  xs: "tabs-xs",
  sm: "tabs-sm",
  md: "",
  lg: "tabs-lg",
};

const HIDE_LABEL_CLASS = {
  sm: "hidden sm:inline",
  md: "hidden md:inline",
  lg: "hidden lg:inline",
};

/**
 * @param {object} props
 * @param {Array<{
 *   value: string, label: string, icon?: string, brand?: boolean,
 *   iconNode?: import("react").ReactNode, disabled?: boolean, title?: string,
 *   tooltip?: string, badge?: import("react").ReactNode,
 * }>} props.items
 * @param {string} props.value the selected tab's `value`
 * @param {(value: string) => void} props.onChange
 * @param {string} props.ariaLabel names the tablist for assistive tech
 * @param {"xs"|"sm"|"md"|"lg"} [props.size]
 * @param {"sm"|"md"|"lg"} [props.hideLabelsBelow] show icons only below this
 *   breakpoint; ignored for items that have no icon
 * @param {"tabs"|"segmented"} [props.variant] `segmented` for a binary choice
 * @param {string} [props.className] extra classes on the tablist
 */
export default function ScrollTabs({ variant = "tabs", ...props }) {
  // Dispatched here, before any hook runs: an early return *inside* a component
  // that has already called one is a conditional hook, and React's order rule
  // is not negotiable.
  return variant === "segmented" ? (
    <SegmentedTabs {...props} />
  ) : (
    <ScrollingTabs {...props} />
  );
}

function ScrollingTabs({
  items,
  value,
  onChange,
  ariaLabel,
  size = "md",
  hideLabelsBelow,
  className = "",
}) {
  const listRef = useRef(null);

  const scrollActiveIntoView = useCallback(() => {
    const active = listRef.current?.querySelector('[data-active="true"]');
    // `nearest` on both axes: `center` would scroll the *page* vertically on a
    // tab strip that is already fully visible.
    active?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the selected value is the trigger
  useEffect(scrollActiveIntoView, [value, scrollActiveIntoView]);

  const labelClass = hideLabelsBelow ? HIDE_LABEL_CLASS[hideLabelsBelow] : "";

  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label={ariaLabel}
      className={`tabs tabs-box no-scrollbar w-full flex-nowrap justify-start overflow-x-auto ${SIZE_CLASS[size]} ${className}`}
    >
      {items.map((item) => {
        const active = item.value === value;
        // Only an item with an icon can have its label hidden; a text-only tab
        // would become a blank button.
        const hasHiddenLabelTwin = Boolean(
          (item.icon || item.iconNode) && labelClass,
        );
        const tab = (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={active}
            data-active={active}
            disabled={item.disabled}
            title={item.title || item.label}
            className={`tab shrink-0 gap-2 ${active ? "tab-active" : ""} ${item.disabled ? "tab-disabled opacity-50" : ""}`}
            onClick={() => !item.disabled && onChange(item.value)}
          >
            {item.iconNode ??
              (item.icon && (
                <i
                  className={`${item.brand ? "fa-brands" : "fa-solid"} ${item.icon}`}
                  aria-hidden="true"
                />
              ))}
            {/*
              Hidden visually, never from the accessible name — but named
              exactly once.

              When a label is hidden below a breakpoint there are two copies:
              the visible one, and an `sr-only` twin that carries the name at
              narrow widths where the first is `display: none`. Above the
              breakpoint both are exposed, and the accessible name became the
              label twice ("Pending Pending"). So the visible copy is
              `aria-hidden` exactly when the twin exists — and only then, or a
              strip without `hideLabelsBelow` would have no accessible name at
              all.
            */}
            <span
              aria-hidden={hasHiddenLabelTwin || undefined}
              className={item.icon || item.iconNode ? labelClass : ""}
            >
              {item.label}
            </span>
            {hasHiddenLabelTwin && (
              <span className="sr-only">{item.label}</span>
            )}
            {item.badge}
          </button>
        );

        // A disabled button fires no pointer events, so a `title` on it never
        // appears — the reason a type is unavailable has to hang off a
        // wrapper, which is why this is not simply `tab`.
        return item.tooltip ? (
          <span
            key={item.value}
            className="tooltip shrink-0"
            data-tip={item.tooltip}
          >
            {tab}
          </span>
        ) : (
          tab
        );
      })}
    </div>
  );
}

/**
 * The same choice, as a segmented control.
 *
 * Two halves of one pill, the selected one filled. It carries the identical
 * `role="tablist"` / `role="tab"` / `aria-selected` semantics as the scrolling
 * strip — the difference is entirely visual, and the point of it is what the
 * shape *says*: a scrolling strip implies more items off the edge, and a
 * segmented control implies these are all of them.
 *
 * `hideLabelsBelow` is deliberately not supported here. With two items there
 * is room for both labels at any width, and an icon-only half of a binary
 * control is a guess ("is the megaphone channels or broadcasts?").
 *
 * @param {object} props see {@link ScrollTabs}
 */
function SegmentedTabs({
  items,
  value,
  onChange,
  ariaLabel,
  size = "md",
  className = "",
}) {
  const compact = size === "xs" || size === "sm";
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`inline-flex w-full max-w-md rounded-box bg-base-200 p-1 ${className}`}
    >
      {items.map((item) => {
        const active = item.value === value;
        return (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={active}
            data-active={active}
            disabled={item.disabled}
            title={item.title || item.label}
            className={`flex flex-1 items-center justify-center gap-2 rounded-[calc(var(--radius-box)-0.25rem)] font-medium transition ${
              compact ? "px-3 py-1.5 text-sm" : "px-4 py-2"
            } ${
              active
                ? "bg-primary text-primary-content shadow-sm"
                : "text-base-content/70 hover:bg-base-300/60 hover:text-base-content"
            } ${item.disabled ? "cursor-not-allowed opacity-50" : ""}`}
            onClick={() => !item.disabled && onChange(item.value)}
          >
            {item.iconNode ??
              (item.icon && (
                <i
                  className={`${item.brand ? "fa-brands" : "fa-solid"} ${item.icon}`}
                  aria-hidden="true"
                />
              ))}
            <span className="truncate">{item.label}</span>
            {item.badge}
          </button>
        );
      })}
    </div>
  );
}
