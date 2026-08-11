import intlTelInput from "intl-tel-input";
import "intl-tel-input/styles";
import { useCallback, useRef, useState } from "react";
import { detectCountryCode } from "../lib/countryLookup.js";

/**
 * The manual-entry phone field, and the third-party widget behind it.
 *
 * `intl-tel-input` is not a controlled React component: it rewrites the DOM
 * around the `<input>`, owns the country dropdown, and has to be constructed
 * against a live node and destroyed by hand. Left inline in Compose that was
 * four functions, a ref pair and an effect scattered through eight hundred
 * lines of unrelated state, which is how it becomes possible to switch away
 * from Manual entry without tearing the instance down and leave a detached
 * dropdown attached to `document.body`.
 *
 * The one behaviour worth naming: **`fullNumber()` is not the field's value.**
 * The widget composes the typed digits with the selected country into E.164,
 * and submitting the raw field addresses whatever those digits mean without a
 * country code — a different person, silently.
 */
export function usePhoneNumberInput() {
  const [number, setNumber] = useState("");
  const [isValid, setIsValid] = useState(true);
  const nodeRef = useRef(null);
  const instanceRef = useRef(null);

  /** Attach the widget. Safe to call on every render; it builds once. */
  const init = useCallback(() => {
    if (instanceRef.current || !nodeRef.current) return;
    const instance = intlTelInput(nodeRef.current, {
      initialCountryLookup: () => detectCountryCode("eg"),
      loadUtils: () => import("intl-tel-input/utils"),
      separateDialCode: true,
      placeholderNumberType: "MOBILE",
      countryOrder: ["eg", "sa", "ae", "us", "gb"],
      containerClass: "w-full",
      dropdownParent: document.body,
    });
    instanceRef.current = instance;
    // Changing country makes the previous verdict meaningless — the same
    // digits are valid in one country and not in another.
    nodeRef.current.addEventListener("countrychange", () => setIsValid(true));
  }, []);

  const destroy = useCallback(() => {
    instanceRef.current?.destroy();
    instanceRef.current = null;
  }, []);

  /** E.164 when the widget is up, the raw field when it is not. */
  const fullNumber = useCallback(
    () => (instanceRef.current ? instanceRef.current.getNumber() : number),
    [number],
  );

  const validate = useCallback(() => {
    if (instanceRef.current && number) {
      setIsValid(instanceRef.current.isValidNumber());
    } else {
      // An empty field is not "invalid", it is incomplete — but it must not
      // enable the send button either.
      setIsValid(Boolean(number));
    }
  }, [number]);

  /** Put a number in, as the share-import and template paths do. */
  const setFullNumber = useCallback((value) => {
    setNumber(value);
    instanceRef.current?.setNumber?.(value);
  }, []);

  const reset = useCallback(() => {
    destroy();
    setNumber("");
    setIsValid(true);
  }, [destroy]);

  return {
    /** Attach to the `<input>` — `ref={(el) => { ref(el); }}`. */
    nodeRef,
    number,
    setNumber,
    isValid,
    setIsValid,
    init,
    destroy,
    reset,
    fullNumber,
    setFullNumber,
    validate,
  };
}

export default usePhoneNumberInput;
