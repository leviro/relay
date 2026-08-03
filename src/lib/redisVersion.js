function versionParts(version) {
  const parts = String(version).split(".");
  return Array.from(
    { length: 3 },
    (_, index) => Number.parseInt(parts[index], 10) || 0,
  );
}

export function compareVersions(left, right) {
  const leftParts = versionParts(left);
  const rightParts = versionParts(right);
  for (let index = 0; index < 3; index += 1) {
    if (leftParts[index] !== rightParts[index]) {
      return leftParts[index] < rightParts[index] ? -1 : 1;
    }
  }
  return 0;
}

export function redisVersionFromInfo(info) {
  return /^redis_version:([^\r\n]+)/m.exec(String(info))?.[1]?.trim() || null;
}

export function redisCompatibility(current, minimum, recommended) {
  if (compareVersions(current, minimum) < 0) return "unsupported";
  if (compareVersions(current, recommended) < 0) return "upgrade-recommended";
  return "supported";
}
