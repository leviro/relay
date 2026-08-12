import { jest } from "@jest/globals";
import { act, renderHook, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Pager from "../src/components/Pager.jsx";
import usePagedList from "../src/lib/usePagedList.js";
import { renderWithProviders } from "./renderWithProviders.jsx";

/**
 * Cutting an already-loaded list into pages.
 *
 * Worth its own tests because it is shared: the contact table, the gallery,
 * the campaign list and the schedule all sit on it now, so a regression here
 * is not one broken page but four. And the two things most likely to break are
 * both invisible in a screenshot — a page that survives the list shrinking
 * under it (an empty screen with rows that do exist), and a pager that renders
 * at all for a single page (a control implying there is more when there is
 * not).
 */

const rows = (count) => Array.from({ length: count }, (_, i) => `row-${i + 1}`);

describe("usePagedList", () => {
  test("slices the list and reports where the page starts and ends", () => {
    const { result } = renderHook(() => usePagedList(rows(47), 20));

    expect(result.current.visible).toHaveLength(20);
    expect(result.current.visible[0]).toBe("row-1");
    expect(result.current.pageCount).toBe(3);
    expect(result.current.total).toBe(47);
    // 1-based and inclusive, because it is rendered as "1–20 of 47".
    expect(result.current.from).toBe(1);
    expect(result.current.to).toBe(20);
  });

  test("the last page holds the remainder, not a padded twenty", () => {
    const { result } = renderHook(() => usePagedList(rows(47), 20));

    act(() => result.current.setPage(3));

    expect(result.current.visible).toEqual([
      "row-41",
      "row-42",
      "row-43",
      "row-44",
      "row-45",
      "row-46",
      "row-47",
    ]);
    expect(result.current.from).toBe(41);
    expect(result.current.to).toBe(47);
  });

  test("a page beyond the end is pulled back rather than left empty", async () => {
    // The search-box case: on page 6, type a term that leaves four results.
    const { result, rerender } = renderHook(
      ({ items }) => usePagedList(items, 10),
      { initialProps: { items: rows(120) } },
    );
    act(() => result.current.setPage(6));
    expect(result.current.visible[0]).toBe("row-51");

    rerender({ items: rows(4) });

    expect(result.current.page).toBe(1);
    expect(result.current.visible).toHaveLength(4);
  });

  test("an empty list is one page showing nothing", () => {
    const { result } = renderHook(() => usePagedList([], 20));

    expect(result.current.pageCount).toBe(1);
    expect(result.current.visible).toEqual([]);
    // Not "1–0 of 0": there is no first item to number.
    expect(result.current.from).toBe(0);
    expect(result.current.to).toBe(0);
  });

  test("survives a caller that has not loaded its list yet", () => {
    const { result } = renderHook(() => usePagedList(undefined, 20));
    expect(result.current.visible).toEqual([]);
    expect(result.current.total).toBe(0);
  });
});

describe("Pager", () => {
  const renderPager = (props = {}) => {
    const onChange = props.onChange ?? jest.fn();
    renderWithProviders(
      <Pager
        page={2}
        pageCount={5}
        total={95}
        from={21}
        to={40}
        onChange={onChange}
        {...props}
      />,
    );
    return onChange;
  };

  test("says how much there is and where you are", () => {
    renderPager();
    expect(screen.getByText("21–40 of 95")).toBeInTheDocument();
    expect(screen.getByText("2 / 5")).toBeInTheDocument();
  });

  test("the position is text, not a button that cannot be pressed", () => {
    // It was styled as a `btn` with pointer events removed, which reads as a
    // disabled control — and beside a genuinely disabled Previous on page one
    // that is two greyed buttons in a row, which looks like a broken pager
    // rather than "page 1 of 5". The only buttons here are the two that move.
    renderPager();
    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(2);
    expect(screen.getByText("2 / 5").tagName).toBe("SPAN");
    expect(screen.getByText("2 / 5").className).not.toMatch(/\bbtn\b/);
  });

  test("renders nothing for a single page", () => {
    renderWithProviders(
      <Pager
        page={1}
        pageCount={1}
        total={6}
        from={1}
        to={6}
        onChange={() => {}}
      />,
    );
    // A pager under six rows says "there might be more" when there is not.
    expect(screen.queryByRole("navigation")).toBeNull();
  });

  test("moves a page at a time", async () => {
    const user = userEvent.setup();
    const onChange = renderPager();

    await user.click(screen.getByRole("button", { name: /next page/i }));
    expect(onChange).toHaveBeenCalledWith(3);

    await user.click(screen.getByRole("button", { name: /previous page/i }));
    expect(onChange).toHaveBeenCalledWith(1);
  });

  test("refuses to go past either end", () => {
    renderPager({ page: 1 });
    expect(
      screen.getByRole("button", { name: /previous page/i }),
    ).toBeDisabled();
    expect(screen.getByRole("button", { name: /next page/i })).toBeEnabled();
  });

  test("the last page cannot go further", () => {
    renderPager({ page: 5, from: 81, to: 95 });
    expect(screen.getByRole("button", { name: /next page/i })).toBeDisabled();
  });
});
