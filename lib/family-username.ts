export function nextFamilyUsername(campusCode: string, occupied: Set<string>) {
  const prefix = campusCode.trim().toLowerCase() + "-family-";
  if (!/^[a-z0-9][a-z0-9._-]*-family-$/.test(prefix) || prefix.length + 7 > 48) {
    throw new Error("The campus needs a valid login code.");
  }
  let highest = 0;
  for (const name of occupied) {
    const suffix = name.slice(prefix.length);
    if (name.startsWith(prefix) && /^\d{7}$/.test(suffix)) highest = Math.max(highest, Number(suffix));
  }
  if (highest >= 9999999) throw new Error("Family username sequence exhausted.");
  const username = prefix + String(highest + 1).padStart(7, "0");
  occupied.add(username);
  return username;
}
