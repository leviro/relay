/**
 * Local address book DTOs — contacts and contact groups.
 */

import { idOf, iso, mapList, num, projection } from "./common.js";

export const CONTACT_FIELDS = [
  "name",
  "phoneNumber",
  "notes",
  "validated",
  "createdAt",
  "updatedAt",
];

export const CONTACT_PROJECTION = projection(CONTACT_FIELDS);

/**
 * @param {object|null} doc
 * @returns {object|null}
 */
export function toContactDto(doc) {
  if (!doc) return null;
  return {
    id: idOf(doc),
    _id: idOf(doc),
    name: doc.name ?? "",
    phoneNumber: doc.phoneNumber ?? "",
    phone_number: doc.phoneNumber ?? "",
    notes: doc.notes ?? "",
    validated: num(doc.validated),
    createdAt: iso(doc.createdAt),
    created_at: iso(doc.createdAt),
    updatedAt: iso(doc.updatedAt),
  };
}

export const CONTACT_GROUP_FIELDS = [
  "name",
  "members",
  "createdAt",
  "updatedAt",
];

export const CONTACT_GROUP_PROJECTION = projection(CONTACT_GROUP_FIELDS);

/**
 * @param {object|null} doc a ContactGroup, optionally carrying a `memberCount`
 *   computed by aggregation instead of a populated `members` array
 * @returns {object|null}
 */
export function toContactGroupDto(doc) {
  if (!doc) return null;
  const memberCount = Number.isFinite(Number(doc.memberCount))
    ? num(doc.memberCount)
    : (doc.members?.length ?? 0);
  return {
    id: idOf(doc),
    _id: idOf(doc),
    name: doc.name ?? "",
    memberCount,
    member_count: memberCount,
    createdAt: iso(doc.createdAt),
    created_at: iso(doc.createdAt),
    updatedAt: iso(doc.updatedAt),
  };
}

export const toContactDtoList = (docs) => mapList(docs, toContactDto);
export const toContactGroupDtoList = (docs) => mapList(docs, toContactGroupDto);

export default {
  toContactDto,
  toContactDtoList,
  toContactGroupDto,
  toContactGroupDtoList,
};
