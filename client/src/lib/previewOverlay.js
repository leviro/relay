import { createContext, useContext } from "react";

/**
 * Where a phone-level overlay — the list menu's selection sheet — should render.
 *
 * A `<dialog>` opened with `showModal()` goes into the browser's top layer and
 * is positioned against the *viewport*, which is wrong twice over: in a narrow
 * preview column it overflows the sides, and on a wide screen a sheet spanning
 * the whole monitor reads as a completely different control. WhatsApp slides it
 * up inside the phone, so `PreviewFrame` publishes a node to portal into and
 * its own `overflow-hidden` clips the sheet to the handset.
 *
 * This lives in its own module rather than in `MessagePreview.jsx` because the
 * frame and the sheet import each other otherwise — a cycle that happens to
 * work today only because the hook is called during render rather than at
 * module evaluation.
 */
export const PreviewOverlayContext = createContext(null);

/** @returns {HTMLElement|null} the frame's overlay node, if inside one */
export const usePreviewOverlay = () => useContext(PreviewOverlayContext);
