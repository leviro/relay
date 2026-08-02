import { WaChannel } from "../models/WaChannel.js";
import { WaContact } from "../models/WaContact.js";
import { WaGroup } from "../models/WaGroup.js";

export function getContacts() {
  return WaContact.find({}).sort({ name: 1 }).lean();
}

export function getGroups() {
  return WaGroup.find({}).sort({ name: 1 }).lean();
}

export function getChannels({ includeImages = true } = {}) {
  const query = WaChannel.find({}).sort({ name: 1 });
  if (!includeImages) query.select("-image");
  return query.lean();
}
