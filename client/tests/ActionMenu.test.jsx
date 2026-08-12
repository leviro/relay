import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ActionMenu from "../src/components/ActionMenu.jsx";
import { renderWithProviders } from "./renderWithProviders.jsx";

/**
 * Where a row menu opens.
 *
 * `ActionMenu` portals its list to `document.body` and positions it
 * `position: fixed` from the trigger's own rect — which is what stopped a
 * table's `overflow-x: auto` from clipping every dropdown inside it. The cost
 * of `fixed` is that the page cannot be scrolled to reach the result: a menu
 * placed below the viewport's bottom edge is not "further down", it is
 * unreachable. An operator clicks the ⋯ on the last row of a long list and
 * nothing appears to happen.
 *
 * jsdom has no layout, so the trigger's rect and the viewport are stubbed. That
 * is the honest way to test a positioning rule — the rule is arithmetic on
 * numbers the browser supplies, and supplying them is the whole test.
 */

/** Pin the viewport and the trigger's measured rectangle. */
function layout({ viewportHeight = 800, triggerTop = 100, height = 24 }) {
  window.innerHeight = viewportHeight;
  window.innerWidth = 1280;
  Element.prototype.getBoundingClientRect = function getBoundingClientRect() {
    // The menu itself is measured too once it exists; only the trigger's
    // position matters here, and both share this stub, so the menu is given a
    // plausible height for the flip calculation.
    if (this.tagName === "UL") {
      return {
        top: 0,
        bottom: 0,
        left: 0,
        right: 0,
        width: 176,
        height: 220,
      };
    }
    return {
      top: triggerTop,
      bottom: triggerTop + height,
      left: 1000,
      right: 1024,
      width: 24,
      height,
    };
  };
}

const realRect = Element.prototype.getBoundingClientRect;
afterEach(() => {
  Element.prototype.getBoundingClientRect = realRect;
});

function renderMenu() {
  return renderWithProviders(
    <ActionMenu label="Actions for message job-1">
      <li>
        <button type="button">Cancel</button>
      </li>
      <li>
        <button type="button">Delete</button>
      </li>
    </ActionMenu>,
  );
}

/** The portalled list, once it is open. */
const menu = () => document.querySelector("ul.menu[style]");

describe("a menu with room below the trigger", () => {
  test("opens downwards from the trigger's bottom edge", async () => {
    layout({ viewportHeight: 800, triggerTop: 100 });
    const user = userEvent.setup();
    renderMenu();

    await user.click(screen.getByRole("button", { name: /actions/i }));

    await waitFor(() => expect(menu()).toBeTruthy());
    // 100 + 24 + 4px gap.
    expect(menu().style.top).toBe("128px");
    expect(menu().style.bottom).toBe("");
  });
});

describe("a menu with no room below the trigger", () => {
  /**
   * The bug this file exists for. With the trigger 60px from the bottom of an
   * 800px viewport, opening downwards puts the list's top at 748px and its
   * 220px of items between 748 and 968 — most of it past the bottom edge of a
   * `fixed` element, which no amount of scrolling brings back.
   */
  test("flips above the trigger instead of opening off-screen", async () => {
    layout({ viewportHeight: 800, triggerTop: 740 });
    const user = userEvent.setup();
    renderMenu();

    await user.click(screen.getByRole("button", { name: /actions/i }));

    await waitFor(() => expect(menu()).toBeTruthy());
    await waitFor(() => {
      // Anchored to the trigger's *top* edge, growing upwards.
      expect(menu().style.bottom).toBe(`${800 - 740 + 4}px`);
      expect(menu().style.top).toBe("");
    });
  });

  /**
   * And when neither side fits — a viewport shorter than the menu — it is
   * pinned inside rather than flipped into the other overflow. Half a menu the
   * operator can scroll is usable; a menu entirely above the top edge is not.
   */
  test("pins to the viewport when neither direction fits", async () => {
    layout({ viewportHeight: 240, triggerTop: 120 });
    const user = userEvent.setup();
    renderMenu();

    await user.click(screen.getByRole("button", { name: /actions/i }));

    await waitFor(() => expect(menu()).toBeTruthy());
    await waitFor(() => {
      const top = Number.parseFloat(menu().style.top);
      expect(Number.isFinite(top)).toBe(true);
      expect(top).toBeGreaterThanOrEqual(0);
      expect(menu().style.maxHeight).toBeTruthy();
    });
  });
});

describe("the trigger still describes itself", () => {
  test("the label is the accessible name, and expansion is announced", async () => {
    layout({ viewportHeight: 800, triggerTop: 100 });
    const user = userEvent.setup();
    renderMenu();

    const trigger = screen.getByRole("button", {
      name: "Actions for message job-1",
    });
    expect(trigger).toHaveAttribute("aria-expanded", "false");

    await user.click(trigger);
    await waitFor(() =>
      expect(trigger).toHaveAttribute("aria-expanded", "true"),
    );
  });
});
