import { useTranslation } from "../lib/i18n.jsx";

/**
 * Editor for the three interactive WhatsApp message types: a poll, a set of
 * buttons, and a list menu.
 *
 * The parent owns the value and the type; this component is a controlled form
 * over one plain object, shaped exactly like the payload the API expects, so
 * there is no translation step between what is edited and what is sent. The
 * server validates the same shape again through `lib/interactiveMessage.js` —
 * this is convenience, not the boundary.
 *
 * @param {object} props
 * @param {"poll"|"buttons"|"list"} props.type
 * @param {object} props.value
 * @param {(next: object) => void} props.onChange
 */
export default function InteractiveBuilder({ type, value, onChange }) {
  const { t } = useTranslation();
  const set = (patch) => onChange({ ...value, ...patch });

  if (type === "poll") return <PollFields t={t} value={value} set={set} />;
  if (type === "list") return <ListFields t={t} value={value} set={set} />;
  return <ButtonFields t={t} value={value} set={set} />;
}

/** The empty value for a type, so the parent can reset cleanly. */
export function emptyInteractive(type) {
  if (type === "poll") {
    return { name: "", options: ["", ""], selectableCount: 1 };
  }
  if (type === "list") {
    return {
      body: "",
      footer: "",
      buttonText: "",
      sections: [{ title: "", rows: [{ title: "", description: "" }] }],
    };
  }
  return { body: "", footer: "", buttons: [{ type: "reply", text: "" }] };
}

function FieldRow({ label, children, hint }) {
  return (
    // The control is passed in as `children`, so the association is the
    // implicit one HTML gives a wrapping label — correct, but not something
    // the analyzer can see through a prop.
    // biome-ignore lint/a11y/noLabelWithoutControl: control is wrapped as children
    <label className="form-control w-full">
      <span className="label py-1 text-sm font-medium">{label}</span>
      {children}
      {hint && (
        <span className="label py-1 text-xs text-base-content/60">{hint}</span>
      )}
    </label>
  );
}

/* ------------------------------------------------------------------ poll */

function PollFields({ t, value, set }) {
  const options = value.options ?? [];

  const setOption = (index, next) =>
    set({ options: options.map((o, i) => (i === index ? next : o)) });

  return (
    <div className="space-y-3">
      <FieldRow label={t("interactive.pollQuestion")}>
        <input
          autoComplete="off"
          className="input w-full"
          value={value.name ?? ""}
          maxLength={255}
          placeholder={t("interactive.pollQuestionPlaceholder")}
          onChange={(event) => set({ name: event.target.value })}
        />
      </FieldRow>

      <div className="space-y-2">
        <span className="text-sm font-medium">
          {t("interactive.pollOptions")}
        </span>
        {options.map((option, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: options are positional and reorderable only by editing
          <div key={index} className="flex items-center gap-2">
            <span className="w-5 shrink-0 text-xs text-base-content/50">
              {index + 1}
            </span>
            <input
              autoComplete="off"
              className="input input-sm flex-1"
              value={option}
              maxLength={100}
              onChange={(event) => setOption(index, event.target.value)}
            />
            <button
              type="button"
              className="btn btn-ghost btn-sm btn-square text-error"
              aria-label={t("interactive.removeOption", { index: index + 1 })}
              disabled={options.length <= 2}
              onClick={() =>
                set({ options: options.filter((_, i) => i !== index) })
              }
            >
              <i className="fa-solid fa-xmark" />
            </button>
          </div>
        ))}
        <button
          type="button"
          className="btn btn-outline btn-sm gap-2"
          disabled={options.length >= 12}
          onClick={() => set({ options: [...options, ""] })}
        >
          <i className="fa-solid fa-plus" />
          {t("interactive.addOption")}
        </button>
      </div>

      <label className="label cursor-pointer justify-start gap-2">
        <input
          type="checkbox"
          className="checkbox checkbox-sm checkbox-primary"
          checked={(value.selectableCount ?? 1) > 1}
          onChange={(event) =>
            set({
              selectableCount: event.target.checked ? options.length || 2 : 1,
            })
          }
        />
        <span className="text-sm">{t("interactive.allowMultiple")}</span>
      </label>
    </div>
  );
}

/* --------------------------------------------------------------- buttons */

const BUTTON_TYPES = [
  { key: "reply", labelKey: "interactive.buttonReply", icon: "fa-reply" },
  { key: "url", labelKey: "interactive.buttonUrl", icon: "fa-link" },
  { key: "call", labelKey: "interactive.buttonCall", icon: "fa-phone" },
  { key: "copy", labelKey: "interactive.buttonCopy", icon: "fa-copy" },
];

function ButtonFields({ t, value, set }) {
  const buttons = value.buttons ?? [];
  const replyCount = buttons.filter(
    (b) => (b.type ?? "reply") === "reply",
  ).length;

  const setButton = (index, patch) =>
    set({
      buttons: buttons.map((b, i) => (i === index ? { ...b, ...patch } : b)),
    });

  return (
    <div className="space-y-3">
      <FieldRow label={t("interactive.body")}>
        <textarea
          className="textarea w-full"
          rows={3}
          value={value.body ?? ""}
          placeholder={t("interactive.bodyPlaceholder")}
          onChange={(event) => set({ body: event.target.value })}
        />
      </FieldRow>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <FieldRow label={t("interactive.header")}>
          <input
            autoComplete="off"
            className="input input-sm w-full"
            value={value.title ?? ""}
            onChange={(event) => set({ title: event.target.value })}
          />
        </FieldRow>
        <FieldRow label={t("interactive.footer")}>
          <input
            autoComplete="off"
            className="input input-sm w-full"
            value={value.footer ?? ""}
            onChange={(event) => set({ footer: event.target.value })}
          />
        </FieldRow>
      </div>

      <div className="space-y-2">
        <span className="text-sm font-medium">{t("interactive.buttons")}</span>
        {buttons.map((button, index) => {
          const kind = button.type ?? "reply";
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: buttons are positional
            <div key={index} className="rounded-box border border-base-300 p-3">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <select
                  className="select select-sm"
                  value={kind}
                  onChange={(event) =>
                    setButton(index, { type: event.target.value })
                  }
                >
                  {BUTTON_TYPES.map((entry) => (
                    <option key={entry.key} value={entry.key}>
                      {t(entry.labelKey)}
                    </option>
                  ))}
                </select>
                <input
                  autoComplete="off"
                  className="input input-sm flex-1"
                  value={button.text ?? ""}
                  maxLength={25}
                  placeholder={t("interactive.buttonLabel")}
                  onChange={(event) =>
                    setButton(index, { text: event.target.value })
                  }
                />
                <button
                  type="button"
                  className="btn btn-ghost btn-sm btn-square text-error"
                  aria-label={t("interactive.removeButton", {
                    index: index + 1,
                  })}
                  disabled={buttons.length <= 1}
                  onClick={() =>
                    set({ buttons: buttons.filter((_, i) => i !== index) })
                  }
                >
                  <i className="fa-solid fa-xmark" />
                </button>
              </div>

              {/* Every call-to-action carries a second value beside its
                  label, and which value it is changes with the type. Left as
                  a bare box with only a placeholder, "Copy" in particular read
                  as a mystery field — so each one is labelled with what it
                  does, and the copy button says outright that this is the text
                  that lands on the recipient's clipboard. */}
              {kind === "url" && (
                <FieldRow
                  label={t("interactive.buttonUrlValue")}
                  hint={t("interactive.buttonUrlHint")}
                >
                  <input
                    autoComplete="url"
                    className="input input-sm w-full font-mono"
                    dir="ltr"
                    type="url"
                    value={button.url ?? ""}
                    placeholder="https://example.com/order/1042"
                    onChange={(event) =>
                      setButton(index, { url: event.target.value })
                    }
                  />
                </FieldRow>
              )}
              {kind === "call" && (
                <FieldRow
                  label={t("interactive.buttonCallValue")}
                  hint={t("interactive.buttonCallHint")}
                >
                  <input
                    autoComplete="off"
                    className="input input-sm w-full font-mono"
                    dir="ltr"
                    inputMode="tel"
                    value={button.phoneNumber ?? ""}
                    placeholder="+201000000000"
                    onChange={(event) =>
                      setButton(index, { phoneNumber: event.target.value })
                    }
                  />
                </FieldRow>
              )}
              {kind === "copy" && (
                <FieldRow
                  label={t("interactive.buttonCopyValue")}
                  hint={t("interactive.buttonCopyHint")}
                >
                  <input
                    autoComplete="off"
                    className="input input-sm w-full font-mono"
                    dir="ltr"
                    value={button.copyCode ?? ""}
                    placeholder={t("interactive.copyCodePlaceholder")}
                    onChange={(event) =>
                      setButton(index, { copyCode: event.target.value })
                    }
                  />
                </FieldRow>
              )}
            </div>
          );
        })}

        <button
          type="button"
          className="btn btn-outline btn-sm gap-2"
          disabled={buttons.length >= 10}
          onClick={() =>
            set({ buttons: [...buttons, { type: "reply", text: "" }] })
          }
        >
          <i className="fa-solid fa-plus" />
          {t("interactive.addButton")}
        </button>

        {/* WhatsApp caps quick replies at three; call-to-action buttons are
            not counted, so the warning is about reply buttons only. */}
        {replyCount > 3 && (
          <p className="text-xs text-warning">
            <i className="fa-solid fa-triangle-exclamation" />{" "}
            {t("interactive.tooManyReplies")}
          </p>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ list */

function ListFields({ t, value, set }) {
  const sections = value.sections ?? [];

  const setSection = (index, patch) =>
    set({
      sections: sections.map((s, i) => (i === index ? { ...s, ...patch } : s)),
    });

  return (
    <div className="space-y-3">
      <FieldRow label={t("interactive.body")}>
        <textarea
          className="textarea w-full"
          rows={3}
          value={value.body ?? ""}
          placeholder={t("interactive.bodyPlaceholder")}
          onChange={(event) => set({ body: event.target.value })}
        />
      </FieldRow>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <FieldRow label={t("interactive.listButton")}>
          <input
            autoComplete="off"
            className="input input-sm w-full"
            value={value.buttonText ?? ""}
            maxLength={20}
            placeholder={t("interactive.listButtonPlaceholder")}
            onChange={(event) => set({ buttonText: event.target.value })}
          />
        </FieldRow>
        <FieldRow label={t("interactive.footer")}>
          <input
            autoComplete="off"
            className="input input-sm w-full"
            value={value.footer ?? ""}
            onChange={(event) => set({ footer: event.target.value })}
          />
        </FieldRow>
      </div>

      {sections.map((section, sectionIndex) => (
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: sections are positional
          key={sectionIndex}
          className="rounded-box border border-base-300 p-3"
        >
          <div className="mb-2 flex items-center gap-2">
            <input
              autoComplete="off"
              className="input input-sm flex-1"
              value={section.title ?? ""}
              placeholder={t("interactive.sectionTitle")}
              onChange={(event) =>
                setSection(sectionIndex, { title: event.target.value })
              }
            />
            <button
              type="button"
              className="btn btn-ghost btn-sm btn-square text-error"
              aria-label={t("interactive.removeSection", {
                index: sectionIndex + 1,
              })}
              disabled={sections.length <= 1}
              onClick={() =>
                set({
                  sections: sections.filter((_, i) => i !== sectionIndex),
                })
              }
            >
              <i className="fa-solid fa-xmark" />
            </button>
          </div>

          <div className="space-y-2">
            {(section.rows ?? []).map((row, rowIndex) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: rows are positional
              <div key={rowIndex} className="flex flex-wrap items-center gap-2">
                <input
                  autoComplete="off"
                  className="input input-sm min-w-32 flex-1"
                  value={row.title ?? ""}
                  maxLength={24}
                  placeholder={t("interactive.rowTitle")}
                  onChange={(event) =>
                    setSection(sectionIndex, {
                      rows: section.rows.map((r, i) =>
                        i === rowIndex
                          ? { ...r, title: event.target.value }
                          : r,
                      ),
                    })
                  }
                />
                <input
                  autoComplete="off"
                  className="input input-sm min-w-32 flex-1"
                  value={row.description ?? ""}
                  maxLength={72}
                  placeholder={t("interactive.rowDescription")}
                  onChange={(event) =>
                    setSection(sectionIndex, {
                      rows: section.rows.map((r, i) =>
                        i === rowIndex
                          ? { ...r, description: event.target.value }
                          : r,
                      ),
                    })
                  }
                />
                <button
                  type="button"
                  className="btn btn-ghost btn-sm btn-square text-error"
                  aria-label={t("interactive.removeRow", {
                    index: rowIndex + 1,
                  })}
                  disabled={(section.rows ?? []).length <= 1}
                  onClick={() =>
                    setSection(sectionIndex, {
                      rows: section.rows.filter((_, i) => i !== rowIndex),
                    })
                  }
                >
                  <i className="fa-solid fa-xmark" />
                </button>
              </div>
            ))}
            <button
              type="button"
              className="btn btn-ghost btn-xs gap-1"
              disabled={(section.rows ?? []).length >= 10}
              onClick={() =>
                setSection(sectionIndex, {
                  rows: [
                    ...(section.rows ?? []),
                    { title: "", description: "" },
                  ],
                })
              }
            >
              <i className="fa-solid fa-plus" />
              {t("interactive.addRow")}
            </button>
          </div>
        </div>
      ))}

      <button
        type="button"
        className="btn btn-outline btn-sm gap-2"
        disabled={sections.length >= 10}
        onClick={() =>
          set({
            sections: [
              ...sections,
              { title: "", rows: [{ title: "", description: "" }] },
            ],
          })
        }
      >
        <i className="fa-solid fa-plus" />
        {t("interactive.addSection")}
      </button>
    </div>
  );
}
