import { jest } from "@jest/globals";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ScrollTabs from "../src/components/ScrollTabs.jsx";
import { renderWithProviders } from "./renderWithProviders.jsx";

/**
 * The one filter strip every page uses.
 *
 * What it replaced was a `flex-wrap` row of buttons, and wrapping was the bug:
 * the Queue's six statuses took three lines and pushed the table they filter
 * below the fold, and a wrapped `tabs-box` drew its rounded container around a
 * two-line block so the selected tab stopped looking like part of the row.
 * "It scrolls" is therefore a contract, not a style preference, and it is
 * exactly the kind of thing that gets undone by a well-meaning class change
 * that no screenshot review catches.
 */

const ITEMS = [
  { value: "all", label: "All" },
  { value: "pending", label: "Pending", icon: "fa-clock" },
  { value: "sent", label: "Sent", icon: "fa-check" },
  { value: "failed", label: "Failed", icon: "fa-xmark" },
];

/** @param {object} [props] */
function renderTabs(props = {}) {
  const onChange = props.onChange ?? jest.fn();
  const result = renderWithProviders(
    <ScrollTabs
      items={ITEMS}
      value="all"
      onChange={onChange}
      ariaLabel="Filter by status"
      {...props}
    />,
  );
  return { ...result, onChange };
}

describe("the strip scrolls and never wraps", () => {
  test("it is one horizontal, non-wrapping, scrollable row", () => {
    renderTabs();
    const list = screen.getByRole("tablist", { name: "Filter by status" });

    expect(list).toHaveClass("flex-nowrap");
    expect(list).toHaveClass("overflow-x-auto");
    expect(list.className).not.toMatch(/\bflex-wrap\b/);
  });

  test("the active tab is scrolled into view on first render", () => {
    // Not only on change: a filter restored from the URL starts selected, and
    // without this it starts off-screen — which reads as "the filter did not
    // apply".
    const scrollIntoView = jest.fn();
    Element.prototype.scrollIntoView = scrollIntoView;

    renderTabs({ value: "failed" });
    expect(scrollIntoView).toHaveBeenCalled();
    // `nearest` on both axes: `center` scrolls the *page* vertically on a
    // strip that is already fully visible.
    expect(scrollIntoView).toHaveBeenCalledWith({
      block: "nearest",
      inline: "nearest",
    });
  });
});

describe("what assistive technology sees", () => {
  test("it is a labelled tablist of tabs", () => {
    renderTabs();
    expect(
      screen.getByRole("tablist", { name: "Filter by status" }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole("tab")).toHaveLength(ITEMS.length);
  });

  test("exactly one tab is selected", () => {
    renderTabs({ value: "sent" });
    const selected = screen
      .getAllByRole("tab")
      .filter((tab) => tab.getAttribute("aria-selected") === "true");

    expect(selected).toHaveLength(1);
    expect(selected[0]).toHaveAccessibleName("Sent");
  });

  test("no tab is icon-only to a screen reader, even when the label is hidden", () => {
    // `hideLabelsBelow` hides the label *visually* on narrow screens. If it
    // removed the text instead, the gallery's five kinds would be five
    // unnamed buttons.
    renderTabs({ hideLabelsBelow: "sm" });
    for (const item of ITEMS) {
      expect(screen.getByRole("tab", { name: item.label })).toBeInTheDocument();
    }
  });
});

describe("choosing a tab", () => {
  test("clicking one reports its value", async () => {
    const { onChange } = renderTabs();
    await userEvent.click(screen.getByRole("tab", { name: "Failed" }));
    expect(onChange).toHaveBeenCalledWith("failed");
  });

  test("a disabled tab reports nothing", async () => {
    const onChange = jest.fn();
    renderWithProviders(
      <ScrollTabs
        items={[
          { value: "all", label: "All" },
          { value: "poll", label: "Poll", disabled: true },
        ]}
        value="all"
        onChange={onChange}
        ariaLabel="Message type"
      />,
    );

    const disabled = screen.getByRole("tab", { name: "Poll" });
    expect(disabled).toBeDisabled();
    await userEvent.click(disabled);
    expect(onChange).not.toHaveBeenCalled();
  });

  test("clicking the already-selected tab still reports it", async () => {
    // Idempotent rather than suppressed: the callers treat it as "apply this
    // filter", and swallowing it would make a re-tap after a navigation do
    // nothing.
    const { onChange } = renderTabs({ value: "all" });
    await userEvent.click(screen.getByRole("tab", { name: "All" }));
    expect(onChange).toHaveBeenCalledWith("all");
  });
});
