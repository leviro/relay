const RASTER_DATA_IMAGE = /^data:image\/(?:avif|gif|jpe?g|png|webp);base64,/i;

export function cachedRasterImage(value) {
  return typeof value === "string" && RASTER_DATA_IMAGE.test(value)
    ? value
    : null;
}
