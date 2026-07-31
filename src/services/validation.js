/**
 * Validation Service
 *
 * Phone number validation using google-libphonenumber
 */

import libphonenumber from "google-libphonenumber";
import { createLogger } from "../lib/logger.js";

const { PhoneNumberUtil, PhoneNumberFormat } = libphonenumber;
const logger = createLogger("validation");
const phoneUtil = PhoneNumberUtil.getInstance();

/**
 * Parse and validate a phone number
 * @param {string} phoneNumber - The phone number to validate
 * @param {string} defaultRegion - Default region code (e.g., 'SA', 'EG', 'US')
 * @returns {Object} Validation result with parsed number info
 */
export function parsePhoneNumber(phoneNumber, defaultRegion = "SA") {
  try {
    // Clean the input
    const cleaned = String(phoneNumber).replace(/[^\d+]/g, "");

    // Parse the number
    const parsedNumber = phoneUtil.parse(cleaned, defaultRegion);

    // Check if it's a valid number
    const isValid = phoneUtil.isValidNumber(parsedNumber);
    const isPossible = phoneUtil.isPossibleNumber(parsedNumber);

    if (!isValid) {
      return {
        valid: false,
        reason: isPossible ? "Invalid number format" : "Impossible number",
        original: phoneNumber,
      };
    }

    // Get formatted versions
    const e164 = phoneUtil.format(parsedNumber, PhoneNumberFormat.E164);
    const international = phoneUtil.format(
      parsedNumber,
      PhoneNumberFormat.INTERNATIONAL,
    );
    const national = phoneUtil.format(parsedNumber, PhoneNumberFormat.NATIONAL);

    // Get the number type
    const numberType = phoneUtil.getNumberType(parsedNumber);
    const regionCode = phoneUtil.getRegionCodeForNumber(parsedNumber);

    return {
      valid: true,
      e164,
      international,
      national,
      countryCode: parsedNumber.getCountryCode(),
      nationalNumber: parsedNumber.getNationalNumber().toString(),
      regionCode,
      numberType,
      original: phoneNumber,
    };
  } catch (error) {
    logger.error(`Failed to parse phone number ${phoneNumber}:`, error.message);
    return {
      valid: false,
      reason: error.message,
      original: phoneNumber,
    };
  }
}

/**
 * Validate a phone number and return simple boolean
 * @param {string} phoneNumber - The phone number to validate
 * @param {string} defaultRegion - Default region code
 * @returns {boolean} Whether the phone number is valid
 */
export function isValidPhoneNumber(phoneNumber, defaultRegion = "SA") {
  const result = parsePhoneNumber(phoneNumber, defaultRegion);
  return result.valid;
}

/**
 * Format a phone number to E.164 format (for WhatsApp)
 * @param {string} phoneNumber - The phone number to format
 * @param {string} defaultRegion - Default region code
 * @returns {string|null} E.164 formatted number or null if invalid
 */
export function formatToE164(phoneNumber, defaultRegion = "SA") {
  const result = parsePhoneNumber(phoneNumber, defaultRegion);
  if (result.valid) {
    // Remove the + for WhatsApp JID
    return result.e164.replace("+", "");
  }
  return null;
}

/**
 * Batch validate an array of phone numbers
 * @param {string[]} phoneNumbers - Array of phone numbers
 * @param {string} defaultRegion - Default region code
 * @returns {Object} Results with valid and invalid arrays
 */
export function batchValidate(phoneNumbers, defaultRegion = "SA") {
  const results = {
    valid: [],
    invalid: [],
  };

  for (const phone of phoneNumbers) {
    const result = parsePhoneNumber(phone, defaultRegion);
    if (result.valid) {
      results.valid.push(result);
    } else {
      results.invalid.push(result);
    }
  }

  return results;
}

export default {
  parsePhoneNumber,
  isValidPhoneNumber,
  formatToE164,
  batchValidate,
};
