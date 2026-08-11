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
 * @param {boolean} [props.allowCreate] offer the typed text as a new value when
 *   it matches no option — for fields like a template's category, where the set
 *   of values is whatever has been used so far rather than a fixed list
 * @param {(query: string) => string} [props.createLabel] the "add «x»" row's text
 * @param {(query: string, options: {signal: AbortSignal}) => Promise<object[]>} [props.onSearch]
 *   search on the server instead of filtering `options` in this tab. For a
 *   directory picker: `options` is then the first page the page already had,
 *   shown before anything is typed, and everything after that comes from here.
 * @param {number} [props.totalCount] how many rows exist behind `onSearch`, so
 *   the list can say the visible ones are not all of them
 * @param {string} [props.selectedLabel] what to show for `value` when it is not
 *   in the options currently loaded — unavoidable with a server-backed list,
 *   where the selected row is usually not in the page being displayed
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
  allowCreate = false,
  createLabel,
  onSearch,
  totalCount,
  selectedLabel,
  id,
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlighted, setHighlighted] = useState(0);
  const [position, setPosition] = useState(null);
  const [remote, setRemote] = useState(null);
  const [searching, setSearching] = useState(false);
  const containerRef = useRef(null);
  const inputRef = useRef(null);
  const listRef = useRef(null);
  const generatedId = useId();
  const inputId = id || generatedId;

  /**
   * Ask the server as the operator types.
   *
   * Debounced, and every request aborts the one before it — without that, a
   * fast typist's earlier, broader search can land after the later one and
   * replace a narrow result list with a stale wide one.
   */
  useEffect(() => {
    if (!onSearch || !open) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        setRemote(await onSearch(query.trim(), { signal: controller.signal }));
      } catch {
        // An aborted or failed search leaves whatever was on screen; an empty
        // list would read as "no such contact", which is a different claim.
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }, 200);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [onSearch, open, query]);

  const selected = useMemo(() => {
    const match = options.find((option) => option.value === value);
    if (match) return match;
    const fromRemote = remote?.find((option) => option.value === value);
    if (fromRemote) return fromRemote;
    // A server-backed list rarely contains the selected row, so the caller's
    // remembered label is what keeps the field from looking empty.
    return value && selectedLabel ? { value, label: selectedLabel } : null;
  }, [options, remote, selectedLabel, value]);

  const filtered = useMemo(() => {
    // With `onSearch`, the server has already done the filtering — re-filtering
    // its answer would drop rows that matched on a field this list does not
    // render, like a phone number the label does not show.
    if (onSearch) return remote ?? options;
    const needle = query.trim().toLowerCase();
    if (!needle) return options;
    return options.filter((option) =>
      `${option.label} ${option.meta ?? ""}`.toLowerCase().includes(needle),
    );
  }, [onSearch, options, query, remote]);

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

  // The typed text, when it is a new value rather than one of the options.
  // Compared case-insensitively so "Sales" does not become a second category
  // alongside "sales".
  const creatable = useMemo(() => {
    if (!allowCreate) return null;
    const typed = query.trim();
    if (!typed) return null;
    const exists = options.some(
      (option) => option.label.toLowerCase() === typed.toLowerCase(),
    );
    return exists ? null : typed;
  }, [allowCreate, options, query]);

  const close = useCallback(() => {
    setOpen(false);
    setQuery("");
  }, []);

  /**
   * Close, keeping whatever was typed.
   *
   * `close()` throws the query away, which is right after a pick — the value
   * is already committed — and wrong for every other way of leaving the field.
   * With `allowCreate` on, typing a new category and then tapping anywhere
   * else silently reverted to the old value, so the only way to save one was
   * to notice the "+ add" row or press Enter. On a phone, where the keyboard
   * covers that row and there is no Enter key on the numeric layout, that
   * meant the field simply could not be set.
   *
   * An exact (case-insensitive) match commits that option rather than a
   * duplicate spelling of it.
   */
  const commitAndClose = useCallback(() => {
    const typed = query.trim();
    if (allowCreate && typed) {
      const match = options.find(
        (option) => option.label.toLowerCase() === typed.toLowerCase(),
      );
      if (match) onChange(match.value, match);
      else onChange(typed, null);
    }
    close();
  }, [allowCreate, close, onChange, options, query]);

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
      commitAndClose();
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
  }, [open, commitAndClose, updatePosition]);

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
      if (filtered[highlighted]) {
        selectOption(filtered[highlighted]);
      } else if (creatable) {
        // Typing a name nothing matches and pressing Enter is the fastest way
        // to add one; without this the only route is a mouse click.
        onChange(creatable, null);
        close();
        inputRef.current?.blur();
      }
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

  // With `allowCreate` the value can be one no option carries, so it falls back
  // to the raw value instead of rendering an empty box.
  const displayValue = open
    ? query
    : (selected?.label ?? (allowCreate ? (value ?? "") : ""));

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
          onBlur={(event) => {
            // Not when focus went into the popover — clicking an option blurs
            // the input before the option's own click handler runs.
            if (listRef.current?.contains(event.relatedTarget)) return;
            if (containerRef.current?.contains(event.relatedTarget)) return;
            commitAndClose();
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
            {creatable && (
              <button
                type="button"
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start text-sm text-primary transition-colors hover:bg-primary/10"
                onClick={() => {
                  onChange(creatable, null);
                  close();
                  inputRef.current?.blur();
                }}
              >
                <i className="fa-solid fa-plus text-xs" />
                <span className="truncate">
                  {createLabel
                    ? createLabel(creatable)
                    : t("select.create", { value: creatable })}
                </span>
              </button>
            )}
            {searching && filtered.length === 0 && (
              <div className="flex items-center gap-2 px-3 py-2 text-sm text-base-content/50">
                <span className="loading loading-spinner loading-xs" />
                {t("select.searching")}
              </div>
            )}
            {!searching && filtered.length === 0 && !creatable && (
              <div className="px-3 py-2 text-sm text-base-content/50">
                {options.length === 0 && !onSearch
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
            {onSearch && totalCount > filtered.length && (
              // Otherwise a picker showing the first 50 of 5,000 looks like a
              // directory with 50 rows in it, and the operator scrolls for a
              // name that is only ever a search away.
              <div className="border-t border-base-200 px-3 py-2 text-xs text-base-content/50">
                {t("select.refine", { count: totalCount })}
              </div>
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}
