import { jest } from "@jest/globals";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import SearchableSelect from "../src/components/SearchableSelect.jsx";
import { renderWithProviders } from "./renderWithProviders.jsx";

/**
 * The picker every recipient field is built from.
 *
 * It has two modes and they are easy to confuse: a local list it filters
 * itself, and a server-backed list where the filtering has already happened
 * and re-filtering the answer would silently drop rows that matched on a field
 * the label does not show — a contact found by phone number, for instance.
 */

const OPTIONS = [
  { value: "1@s.whatsapp.net", label: "Sara Ahmed", meta: "201000000001" },
  { value: "2@s.whatsapp.net", label: "Mostafa Ali", meta: "201000000002" },
  { value: "3@s.whatsapp.net", label: "Nour Hassan", meta: "201000000003" },
];

/** Open the dropdown the way an operator does. */
async function openPicker(user) {
  await user.click(screen.getByRole("combobox"));
  return screen.findByRole("listbox");
}

describe("picking from a local list", () => {
  test("shows every option once opened", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <SearchableSelect options={OPTIONS} value="" onChange={() => {}} />,
    );

    await openPicker(user);
    expect(screen.getByText("Sara Ahmed")).toBeInTheDocument();
    expect(screen.getByText("Nour Hassan")).toBeInTheDocument();
  });

  test("filters as the operator types, including on the meta column", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <SearchableSelect options={OPTIONS} value="" onChange={() => {}} />,
    );

    await openPicker(user);
    await user.type(screen.getByRole("combobox"), "sara");
    expect(screen.getByText("Sara Ahmed")).toBeInTheDocument();
    expect(screen.queryByText("Mostafa Ali")).not.toBeInTheDocument();

    // A phone number is how an operator finds someone whose name they cannot
    // spell, so the number has to be searchable even though it is not the
    // label.
    await user.clear(screen.getByRole("combobox"));
    await user.type(screen.getByRole("combobox"), "0000002");
    expect(screen.getByText("Mostafa Ali")).toBeInTheDocument();
    expect(screen.queryByText("Sara Ahmed")).not.toBeInTheDocument();
  });

  test("reports the picked value and its option to the caller", async () => {
    const user = userEvent.setup();
    const onChange = jest.fn();
    renderWithProviders(
      <SearchableSelect options={OPTIONS} value="" onChange={onChange} />,
    );

    await openPicker(user);
    await user.click(screen.getByText("Nour Hassan"));

    expect(onChange).toHaveBeenCalledWith(
      "3@s.whatsapp.net",
      expect.objectContaining({ label: "Nour Hassan" }),
    );
  });

  test("says there are no options rather than looking broken", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <SearchableSelect
        options={[]}
        value=""
        onChange={() => {}}
        emptyText="No contacts synced yet"
      />,
    );

    await openPicker(user);
    expect(screen.getByText("No contacts synced yet")).toBeInTheDocument();
  });

  test("a disabled option cannot be picked", async () => {
    const user = userEvent.setup();
    const onChange = jest.fn();
    renderWithProviders(
      <SearchableSelect
        options={[{ value: "x", label: "Announcements", disabled: true }]}
        value=""
        onChange={onChange}
      />,
    );

    await openPicker(user);
    await user.click(screen.getByText("Announcements"));
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("searching on the server", () => {
  test("asks the server instead of filtering in the tab", async () => {
    const user = userEvent.setup();
    const onSearch = jest.fn(async () => [
      { value: "9@s.whatsapp.net", label: "Someone The Page Never Had" },
    ]);

    renderWithProviders(
      <SearchableSelect
        options={OPTIONS}
        value=""
        onChange={() => {}}
        onSearch={onSearch}
      />,
    );

    await openPicker(user);
    await user.type(screen.getByRole("combobox"), "some");

    await waitFor(() =>
      expect(
        screen.getByText("Someone The Page Never Had"),
      ).toBeInTheDocument(),
    );
    expect(onSearch).toHaveBeenCalledWith(
      "some",
      expect.objectContaining({ signal: expect.anything() }),
    );
    // The first page the component was given is gone: the server's answer is
    // the answer, not a starting point to filter again.
    expect(screen.queryByText("Sara Ahmed")).not.toBeInTheDocument();
  });

  test("does not re-filter what the server returned", async () => {
    // The row matched on a phone number the label does not show. Filtering the
    // answer locally would drop it and tell the operator the contact does not
    // exist.
    const user = userEvent.setup();
    const onSearch = jest.fn(async () => [
      { value: "9@s.whatsapp.net", label: "Sara Ahmed", meta: null },
    ]);

    renderWithProviders(
      <SearchableSelect
        options={[]}
        value=""
        onChange={() => {}}
        onSearch={onSearch}
      />,
    );

    await openPicker(user);
    await user.type(screen.getByRole("combobox"), "20100");

    await waitFor(() =>
      expect(screen.getByText("Sara Ahmed")).toBeInTheDocument(),
    );
  });

  test("says how many rows exist, so 50 does not look like all of them", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <SearchableSelect
        options={OPTIONS}
        value=""
        onChange={() => {}}
        onSearch={async () => OPTIONS}
        totalCount={5300}
      />,
    );

    await openPicker(user);
    await waitFor(() =>
      expect(screen.getByText(/5,300|5300/)).toBeInTheDocument(),
    );
  });

  test("keeps showing the selected row's label even though it is not in the page", async () => {
    // A server-backed list almost never contains the selected row, and a field
    // that renders empty reads as "nothing is selected".
    renderWithProviders(
      <SearchableSelect
        options={[]}
        value="7@s.whatsapp.net"
        onChange={() => {}}
        onSearch={async () => []}
        selectedLabel="Previously Picked Contact"
      />,
    );

    expect(screen.getByRole("combobox")).toHaveAttribute(
      "placeholder",
      "Previously Picked Contact",
    );
  });

  test("a failing search leaves what was on screen rather than claiming nothing matched", async () => {
    const user = userEvent.setup();
    const onSearch = jest
      .fn()
      .mockResolvedValueOnce([{ value: "a", label: "First Result" }])
      .mockRejectedValueOnce(new Error("network"));

    renderWithProviders(
      <SearchableSelect
        options={[]}
        value=""
        onChange={() => {}}
        onSearch={onSearch}
      />,
    );

    await openPicker(user);
    await waitFor(() =>
      expect(screen.getByText("First Result")).toBeInTheDocument(),
    );

    await user.type(screen.getByRole("combobox"), "x");
    // "No matches" would be a claim about the directory; the request failed.
    await waitFor(() => expect(onSearch).toHaveBeenCalledTimes(2));
    expect(screen.getByText("First Result")).toBeInTheDocument();
  });
});

describe("keyboard use", () => {
  test("Enter picks the highlighted option", async () => {
    const user = userEvent.setup();
    const onChange = jest.fn();
    renderWithProviders(
      <SearchableSelect options={OPTIONS} value="" onChange={onChange} />,
    );

    const input = screen.getByRole("combobox");
    await user.click(input);
    await user.keyboard("{ArrowDown}{Enter}");

    expect(onChange).toHaveBeenCalledWith(
      "2@s.whatsapp.net",
      expect.objectContaining({ label: "Mostafa Ali" }),
    );
  });

  test("Escape closes without picking anything", async () => {
    const user = userEvent.setup();
    const onChange = jest.fn();
    renderWithProviders(
      <SearchableSelect options={OPTIONS} value="" onChange={onChange} />,
    );

    await openPicker(user);
    await user.keyboard("{Escape}");

    await waitFor(() =>
      expect(screen.queryByRole("listbox")).not.toBeInTheDocument(),
    );
    expect(onChange).not.toHaveBeenCalled();
  });

  test("the combobox announces whether it is open", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <SearchableSelect options={OPTIONS} value="" onChange={() => {}} />,
    );

    const input = screen.getByRole("combobox");
    expect(input).toHaveAttribute("aria-expanded", "false");
    await user.click(input);
    expect(input).toHaveAttribute("aria-expanded", "true");
  });
});
