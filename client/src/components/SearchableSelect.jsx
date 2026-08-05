import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "../lib/i18n.jsx";

/**
 * A type-to-filter select, for pickers with more options than a native
 * `<select>` is comfortable with (contacts, groups, channels, Telegram
 * chats — anything sourced from a directory that can run into the hundreds).
 *
 * Positioned the same way `ActionMenu` is — a portal into `document.body`
 * with `position: fixed` computed from the trigger's own bounding rect — so
 * it isn't clipped by an `overflow-x-auto` ancestor (a table, a card) the
 * way a CSS-anchored dropdown would be.
 *
 * @param {object} props
 * @param {{value: string, label: string, group?: string, meta?: string, disabled?: boolean}[]} props.options
 * @param {string} props.value currently selected option's `value`
 * @param {(value: string, option: object|null) => void} props.onChange
 * @param {string} [props.placeholder]
 * @param {boolean} [props.groupBy] render section headers from each option's `group`
 * @param {boolean} [props.disabled]
 * @param {string} [props.emptyText] shown when `options` is empty
 * @param {string} [props.id]
 */
export default function SearchableSelect({
  options,
  value,
  onChange,
  placeholder,
  groupBy = false,
  disabled = false,
  emptyText,
  id,
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlighted, setHighlighted] = useState(0);
  const [position, setPosition] = useState(null);
  const containerRef = useRef(null);
  const inputRef = useRef(null);
  const listRef = useRef(null);
  const generatedId = useId();
  const inputId = id || generatedId;

  const selected = useMemo(
    () => options.find((option) => option.value === value) || null,
    [options, value],
  );

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return options;
    return options.filter((option) =>
      `${option.label} ${option.meta ?? ""}`.toLowerCase().includes(needle),
    );
  }, [options, query]);

  const groups = useMemo(() => {
    if (!groupBy) return [{ name: null, items: filtered }];
    const order = [];
    const byGroup = new Map();
    for (const option of filtered) {
      const key = option.group || "";
      if (!byGroup.has(key)) {
        byGroup.set(key, []);
        order.push(key);
      }
      byGroup.get(key).push(option);
    }
    return order.map((name) => ({
      name: name || null,
      items: byGroup.get(name),
    }));
  }, [filtered, groupBy]);

  const close = useCallback(() => {
    setOpen(false);
    setQuery("");
  }, []);

  const updatePosition = useCallback(() => {
    const input = inputRef.current;
    if (!input) return;
    const rect = input.getBoundingClientRect();
    setPosition({
      top: rect.bottom + 4,
      left: rect.left,
      width: rect.width,
    });
  }, []);

  useLayoutEffect(() => {
    if (open) updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event) => {
      if (containerRef.current?.contains(event.target)) return;
      if (listRef.current?.contains(event.target)) return;
      close();
    };
    const onReposition = () => updatePosition();
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("scroll", onReposition, true);
    window.addEventListener("resize", onReposition);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("scroll", onReposition, true);
      window.removeEventListener("resize", onReposition);
    };
  }, [open, close, updatePosition]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: query drives the reset even though its value isn't read here
  useEffect(() => {
    setHighlighted(0);
  }, [query]);

  function selectOption(option) {
    if (!option || option.disabled) return;
    onChange(option.value, option);
    close();
    inputRef.current?.blur();
  }

  function handleKeyDown(event) {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      if (filtered[highlighted]) selectOption(filtered[highlighted]);
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!open) setOpen(true);
      setHighlighted((current) => Math.min(current + 1, filtered.length - 1));
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setHighlighted((current) => Math.max(current - 1, 0));
    }
  }

  const displayValue = open ? query : (selected?.label ?? "");

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="relative">
        <input
          id={inputId}
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={`${inputId}-listbox`}
          autoComplete="off"
          className="input w-full pe-8"
          placeholder={
            selected
              ? selected.label
              : (placeholder ?? t("select.searchPlaceholder"))
          }
          value={displayValue}
          disabled={disabled}
          onFocus={() => {
            setOpen(true);
            setQuery("");
          }}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={handleKeyDown}
        />
        <i
          className={`fa-solid fa-chevron-down pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-xs text-base-content/40 transition-transform ${open ? "rotate-180" : ""}`}
        />
      </div>

      {open &&
        position &&
        createPortal(
          <div
            id={`${inputId}-listbox`}
            ref={listRef}
            role="listbox"
            style={{ position: "fixed", ...position }}
            className="z-[100] max-h-72 overflow-y-auto rounded-box border border-base-200 bg-base-100 p-1 shadow-lg"
          >
            {filtered.length === 0 && (
              <div className="px-3 py-2 text-sm text-base-content/50">
                {options.length === 0
                  ? (emptyText ?? t("select.empty"))
                  : t("select.noMatches")}
              </div>
            )}
            {groups.map((group, groupIndex) => (
              <div key={group.name ?? `group-${groupIndex}`}>
                {group.name && (
                  <div className="px-3 pb-1 pt-2 text-xs font-semibold uppercase tracking-wide text-base-content/45">
                    {group.name}
                  </div>
                )}
                {group.items.map((option) => {
                  const flatIndex = filtered.indexOf(option);
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="option"
                      aria-selected={option.value === value}
                      disabled={option.disabled}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-start text-sm transition-colors ${
                        flatIndex === highlighted
                          ? "bg-primary/10 text-primary"
                          : "hover:bg-base-200"
                      } ${option.disabled ? "cursor-not-allowed opacity-50" : ""}`}
                      onMouseEnter={() => setHighlighted(flatIndex)}
                      onClick={() => selectOption(option)}
                    >
                      <span className="truncate">{option.label}</span>
                      {option.meta && (
                        <span className="shrink-0 text-xs text-base-content/50">
                          {option.meta}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}
