import { deflateRawSync } from "node:zlib";

/**
 * Files built here, from bytes written out in the open — never read off disk.
 *
 * An upload test needs real files, and the tempting shortcut is to point it at
 * something already on the machine: a PNG from `public/`, a PDF from
 * somewhere. That makes the test depend on a file nobody thinks of as a
 * fixture, which then gets optimised, replaced or deleted, and the failure
 * reads as a code regression.
 *
 * Everything here is a minimal, valid header for its format — enough for
 * `file-type` to identify it, which is exactly what the upload check reads.
 * The point of an upload test is to prove the *check* works, so a fixture that
 * lies about itself (a `.png` full of HTML) is the most important one in the
 * file, and it is built the same honest way.
 */

/** A 1x1 PNG. Built rather than pasted, so every byte is accounted for. */
export function pngBytes() {
  const signature = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  ]);

  /** @param {string} type @param {Buffer} data */
  const chunk = (type, data) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body) >>> 0);
    return Buffer.concat([length, body, crc]);
  };

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1, 0); // width
  ihdr.writeUInt32BE(1, 4); // height
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type: RGBA
  // 10..12 are compression, filter and interlace, all zero.

  // One scanline: a filter byte plus four channel bytes.
  const raw = Buffer.from([0x00, 0xff, 0x00, 0x00, 0xff]);
  const deflated = zlibWrap(raw);

  return Buffer.concat([
    signature,
    chunk("IHDR", ihdr),
    chunk("IDAT", deflated),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** A JPEG: SOI, a minimal JFIF APP0, and EOI. */
export function jpegBytes() {
  return Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
    Buffer.from([0x00, 0x10]), // APP0 length
    Buffer.from("JFIF\0", "ascii"),
    Buffer.from([0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00]),
    Buffer.from([0xff, 0xd9]),
  ]);
}

/** A PDF: the header `file-type` reads, and a trailer so it is not truncated. */
export function pdfBytes() {
  return Buffer.from(
    "%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n",
    "ascii",
  );
}

/** An MP4, by its `ftyp` box. Enough for the sniffer; not playable. */
export function mp4Bytes() {
  const brand = Buffer.from("ftypisom", "ascii");
  const size = Buffer.alloc(4);
  size.writeUInt32BE(brand.length + 12);
  return Buffer.concat([
    size,
    brand,
    Buffer.from("isomiso2mp41", "ascii"),
    Buffer.alloc(16),
  ]);
}

/** A ZIP holding one stored entry — what a `.docx` sniffs as. */
export function zipBytes(name = "hello.txt", content = "hello") {
  const data = Buffer.from(content, "utf8");
  const nameBuf = Buffer.from(name, "utf8");
  const crc = crc32(data) >>> 0;

  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(0, 6);
  local.writeUInt16LE(0, 8); // stored, not deflated
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(nameBuf.length, 26);

  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(nameBuf.length, 28);

  const localSize = local.length + nameBuf.length + data.length;
  const centralSize = central.length + nameBuf.length;

  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(localSize, 16);

  return Buffer.concat([local, nameBuf, data, central, nameBuf, end]);
}

/**
 * The file the check exists for: HTML calling itself a PNG.
 *
 * `curl -F "media=@shell.html;type=image/png"` is the whole attack, and
 * `fileFilter` cannot see past the declaration because the declaration is a
 * header the client wrote.
 */
export function htmlPretendingToBePng() {
  return Buffer.from(
    "<!doctype html><script>alert(document.cookie)</script>",
    "utf8",
  );
}

/** A CSV — a format with no signature at all, which is a separate case. */
export function csvBytes(
  rows = [
    ["name", "phone"],
    ["Sara", "+201000000000"],
  ],
) {
  return Buffer.from(rows.map((r) => r.join(",")).join("\n"), "utf8");
}

/** @param {number} bytes */
export function filler(bytes) {
  return Buffer.alloc(bytes, 0x41);
}

/* -------------------------------------------------------------- internals */

/** zlib stream: the two-byte header, a raw deflate, and an Adler-32. */
function zlibWrap(raw) {
  const body = deflateRawSync(raw);
  const adler = Buffer.alloc(4);
  adler.writeUInt32BE(adler32(raw) >>> 0);
  return Buffer.concat([Buffer.from([0x78, 0x01]), body, adler]);
}

function adler32(buf) {
  let a = 1;
  let b = 0;
  for (const byte of buf) {
    a = (a + byte) % 65521;
    b = (b + a) % 65521;
  }
  return (b << 16) | a;
}

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf) {
  let crc = -1;
  for (const byte of buf) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return crc ^ -1;
}

export default {
  pngBytes,
  jpegBytes,
  pdfBytes,
  mp4Bytes,
  zipBytes,
  htmlPretendingToBePng,
  csvBytes,
  filler,
};
