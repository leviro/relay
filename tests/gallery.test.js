import { jest } from "@jest/globals";
import {
  formatBytes,
  toGalleryItemDto,
  toGalleryUsageDto,
} from "../src/dto/gallery.js";

describe("gallery DTOs", () => {
  test("formatBytes scales without lying about small values", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1024)).toBe("1.0 KB");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(15 * 1024 * 1024)).toBe("15 MB");
    expect(formatBytes(3 * 1024 ** 3)).toBe("3.0 GB");
  });

  test("item DTO exposes a URL, never the on-disk name or checksum", () => {
    const dto = toGalleryItemDto({
      _id: "651111111111111111111111",
      __v: 0,
      storedName: "9f0c-secret-name.jpg",
      checksum: "abc123checksum",
      originalName: "poster.jpg",
      title: "",
      mimeType: "image/jpeg",
      mediaType: "image",
      size: 2048,
      usageCount: 3,
    });

    const serialized = JSON.stringify(dto);
    expect(serialized).not.toContain("9f0c-secret-name");
    expect(serialized).not.toContain("abc123checksum");
    expect(dto.url).toBe("/api/media/gallery/651111111111111111111111/file");
    expect(dto.thumbnailUrl).toBe(dto.url);
    // Falls back to the filename when no title was given.
    expect(dto.title).toBe("poster.jpg");
    expect(dto.sizeLabel).toBe("2.0 KB");
  });

  test("non-image items get no thumbnail URL", () => {
    const dto = toGalleryItemDto({
      _id: "651111111111111111111112",
      storedName: "a.pdf",
      checksum: "x",
      originalName: "report.pdf",
      mimeType: "application/pdf",
      mediaType: "document",
      size: 10,
    });
    expect(dto.thumbnailUrl).toBeNull();
    expect(dto.url).not.toBeNull();
  });

  test("usage DTO reports remaining space and a full gallery", () => {
    const usage = toGalleryUsageDto({
      usedBytes: 900,
      quotaBytes: 1000,
      itemCount: 4,
    });
    expect(usage.percentUsed).toBe(90);
    expect(usage.remainingBytes).toBe(100);
    expect(usage.isFull).toBe(false);

    const full = toGalleryUsageDto({
      usedBytes: 1200,
      quotaBytes: 1000,
      itemCount: 5,
    });
    expect(full.isFull).toBe(true);
    // Over quota must not report >100% or negative headroom.
    expect(full.percentUsed).toBe(100);
    expect(full.remainingBytes).toBe(0);
  });
});

describe("gallery quota", () => {
  const galleryDir = "/tmp/wa-scheduler-test-gallery";

  test("clamps the stored limit to the configured hard maximum", async () => {
    jest.resetModules();
    jest.unstable_mockModule("../src/lib/config.js", () => ({
      config: {
        galleryDir,
        uploadsDir: "/tmp/wa-scheduler-test-uploads",
        gallery: {
          defaultMaxBytes: 1000,
          hardMaxBytes: 5000,
        },
      },
    }));
    jest.unstable_mockModule("../src/models/GalleryItem.js", () => ({
      GalleryItem: { aggregate: jest.fn().mockResolvedValue([]) },
    }));
    const getSettings = jest.fn();
    jest.unstable_mockModule("../src/models/Settings.js", () => ({
      getSettings,
    }));
    jest.unstable_mockModule("../src/lib/logger.js", () => ({
      createLogger: () => ({
        debug: jest.fn(),
        info: jest.fn(),
        warn: jest.fn(),
        error: jest.fn(),
      }),
    }));

    const { getGalleryQuotaBytes } = await import("../src/services/gallery.js");

    // An unset limit falls back to the configured default.
    getSettings.mockResolvedValue({});
    await expect(getGalleryQuotaBytes()).resolves.toBe(1000);

    // A stored limit is honoured...
    getSettings.mockResolvedValue({ maxGalleryBytes: 4000 });
    await expect(getGalleryQuotaBytes()).resolves.toBe(4000);

    // ...but never above the hard ceiling.
    getSettings.mockResolvedValue({ maxGalleryBytes: 9_000_000 });
    await expect(getGalleryQuotaBytes()).resolves.toBe(5000);
  });

  test("rejects a stored name that escapes the gallery directory", async () => {
    jest.resetModules();
    jest.unstable_mockModule("../src/lib/config.js", () => ({
      config: {
        galleryDir,
        uploadsDir: "/tmp/wa-scheduler-test-uploads",
        gallery: { defaultMaxBytes: 1000, hardMaxBytes: 5000 },
      },
    }));
    jest.unstable_mockModule("../src/models/GalleryItem.js", () => ({
      GalleryItem: {},
    }));
    jest.unstable_mockModule("../src/models/Settings.js", () => ({
      getSettings: jest.fn(),
    }));
    jest.unstable_mockModule("../src/lib/logger.js", () => ({
      createLogger: () => ({
        debug: jest.fn(),
        info: jest.fn(),
        warn: jest.fn(),
        error: jest.fn(),
      }),
    }));

    const { galleryFilePath } = await import("../src/services/gallery.js");

    expect(galleryFilePath("abc.jpg")).toBe(`${galleryDir}/abc.jpg`);
    expect(() => galleryFilePath("../../etc/passwd")).toThrow(
      "Invalid gallery path",
    );
    expect(() => galleryFilePath("/etc/passwd")).toThrow(
      "Invalid gallery path",
    );
  });
});
