/**
 * GalleryItem Model
 *
 * A media file the user has deliberately kept, as opposed to the transient
 * uploads under `uploads/` that the queue deletes once a message is delivered.
 * Gallery files live in their own directory and are never removed by the
 * send-path cleanup — sending from the gallery copies the file out first.
 */

import mongoose from "mongoose";

const { Schema, model } = mongoose;

const GalleryItemSchema = new Schema(
  {
    // Name on disk (a UUID), relative to the gallery directory. Never a
    // caller-supplied path — that would be a traversal primitive.
    storedName: { type: String, required: true, unique: true },
    originalName: { type: String, required: true },
    title: { type: String, default: "" },

    mimeType: { type: String, required: true },
    mediaType: {
      type: String,
      enum: ["image", "video", "audio", "document"],
      required: true,
    },
    size: { type: Number, required: true, min: 0 },
    // SHA-256 of the contents, so re-uploading the same file reuses the
    // existing entry instead of consuming quota twice.
    checksum: { type: String, required: true, index: true },

    tags: { type: [String], default: [] },
    usageCount: { type: Number, default: 0 },
    lastUsedAt: { type: Date },
    uploadedBy: { type: String, default: "admin" },
  },
  { timestamps: true },
);

// The gallery grid is browsed newest-first and filtered by kind.
GalleryItemSchema.index({ createdAt: -1 });
GalleryItemSchema.index({ mediaType: 1, createdAt: -1 });

export const GalleryItem = model("GalleryItem", GalleryItemSchema);
