import { useState } from "react";
import { useTranslation } from "../lib/i18n.jsx";

/**
 * Circular WhatsApp avatar with a graceful fallback.
 *
 * `image` is a URL. Channel avatars come from the cached
 * `/api/media/channel/:jid/avatar` route rather than as an inlined base64 data
 * URI, so list payloads stay small and each avatar is cached independently by
 * the browser. A data URI still works — the connected account's own picture is
 * one.
 *
 * @param {object} props
 * @param {string|null} [props.image] avatar URL, or null for the placeholder
 * @param {string} [props.name] used for the alt text
 * @param {boolean} [props.connected] show the WhatsApp glyph rather than the
 *   generic user icon when there is no image
 * @param {string} [props.className] sizing classes for the circle
 */
export default function WhatsAppAvatar({
  image,
  name,
  connected = false,
  className = "size-9",
}) {
  const { t } = useTranslation();
  // Keyed by URL rather than a boolean so a new avatar gets a fresh attempt
  // after WhatsApp rotates the picture.
  const [failedImage, setFailedImage] = useState(null);
  const showImage = Boolean(image) && failedImage !== image;
  return (
    <div className="avatar shrink-0">
      <div
        className={`${className} flex items-center justify-center overflow-hidden rounded-full bg-primary/12 text-primary ring-1 ring-primary/20`}
      >
        {showImage ? (
          <img
            src={image}
            alt={name ? t("avatar.profileOf", { name }) : t("avatar.profile")}
            className="h-full w-full object-cover"
            loading="lazy"
            decoding="async"
            onError={() => setFailedImage(image)}
          />
        ) : connected ? (
          <i
            className="fa-brands fa-whatsapp text-[1.15em]"
            aria-hidden="true"
          />
        ) : (
          <i className="fa-solid fa-user text-[0.9em]" aria-hidden="true" />
        )}
      </div>
    </div>
  );
}
