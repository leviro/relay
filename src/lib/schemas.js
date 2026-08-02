/**
 * Centralized Validation Schemas
 *
 * Zod schemas for input validation across the application
 */

import { z } from "zod";

/**
 * Authentication schemas
 */
export const authSchemas = {
  login: z.object({
    username: z
      .string()
      .min(1, "Username is required")
      .max(50, "Username too long")
      .regex(
        /^[a-zA-Z0-9_]+$/,
        "Username can only contain letters, numbers, and underscores",
      ),
    password: z
      .string()
      .min(1, "Password is required")
      .max(128, "Password too long"),
  }),

  changePassword: z.object({
    currentPassword: z.string().min(1, "Current password is required"),
    newPassword: z
      .string()
      .min(8, "Password must be at least 8 characters")
      .max(128, "Password too long")
      .regex(
        /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/,
        "Password must contain at least one uppercase letter, one lowercase letter, and one number",
      ),
  }),
};

/**
 * Contact schemas
 */
export const contactSchemas = {
  create: z.object({
    name: z
      .string()
      .min(1, "Name is required")
      .max(100, "Name too long")
      .trim(),
    phone_number: z
      .string()
      .min(1, "Phone number is required")
      .max(20, "Phone number too long")
      .regex(/^[0-9+\-\s()]+$/, "Invalid phone number format"),
    notes: z.string().max(500, "Notes too long").optional(),
  }),

  group: z.object({
    name: z
      .string()
      .min(1, "Group name is required")
      .max(100, "Group name too long")
      .trim(),
  }),

  addMembers: z.object({
    contactIds: z
      .array(z.number().int().positive())
      .min(1, "At least one contact is required"),
  }),
};

/**
 * Template schemas
 */
export const templateSchemas = {
  create: z.object({
    title: z
      .string()
      .min(1, "Title is required")
      .max(100, "Title too long")
      .trim(),
    content: z
      .string()
      .min(1, "Content is required")
      .max(5000, "Content too long"),
    type: z.enum(["text", "image", "video", "audio"]).default("text"),
  }),
};

/**
 * Message schemas
 */
export const messageSchemas = {
  compose: z
    .object({
      targetType: z.enum([
        "contact",
        "group",
        "channel",
        "custom",
        "contact_group",
      ]),
      target: z.string().optional(),
      customNumber: z.string().optional(),
      messageType: z.enum(["text", "image", "video", "audio"]),
      text: z.string().max(10000).optional(),
      caption: z.string().max(1000).optional(),
      scheduleAt: z.string().datetime().optional().nullable(),
      recurrence: z
        .enum(["none", "daily", "weekly", "monthly"])
        .optional()
        .nullable(),
      ptt: z.boolean().optional(),
    })
    .refine(
      (data) => {
        if (data.targetType === "custom") {
          return !!data.customNumber;
        }
        return !!data.target;
      },
      { message: "Target is required" },
    ),

  reschedule: z.object({
    scheduleAt: z
      .string()
      .datetime("Invalid datetime format")
      .refine((date) => new Date(date) > new Date(), {
        message: "Schedule time must be in the future",
      }),
  }),
};

export const createTemplateSchema = z.object({
  title: z
    .string()
    .min(1, "Title is required")
    .max(100, "Title too long")
    .trim(),
  content: z
    .string()
    .min(1, "Content is required")
    .max(5000, "Content too long"),
  type: z.enum(["text", "image", "video", "audio"]).default("text"),
});

/**
 * Pagination schema
 */
export const paginationSchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

/**
 * ID parameter schema
 */
export const idParamSchema = z.object({
  id: z.coerce.number().int().positive(),
});

/**
 * Job ID parameter schema
 */
export const jobIdParamSchema = z.object({
  jobId: z.string().uuid(),
});

/**
 * Helper function to validate and parse data
 * Returns { success: true, data } or { success: false, errors }
 */
export function validateData(schema, data) {
  const result = schema.safeParse(data);
  if (result.success) {
    return { success: true, data: result.data };
  }
  return {
    success: false,
    errors: result.error.issues.map((e) => ({
      field: e.path.join("."),
      message: e.message,
    })),
  };
}

export default {
  authSchemas,
  contactSchemas,
  templateSchemas,
  messageSchemas,
  paginationSchema,
  idParamSchema,
  jobIdParamSchema,
  validateData,
};
