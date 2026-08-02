import { useState } from "react";

export default function WhatsAppAvatar({
  image,
  name,
  connected = false,
  className = "size-9",
}) {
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
            alt={name ? `${name}'s WhatsApp profile` : "WhatsApp profile"}
            className="h-full w-full object-cover"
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
