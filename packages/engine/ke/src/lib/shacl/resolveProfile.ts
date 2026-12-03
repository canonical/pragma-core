import type { ShaclProfileName } from "../types.js";
import shacl10Profile from "./shacl10Profile.js";
import shacl12Profile from "./shacl12Profile.js";
import type { ShaclProfile } from "./types.js";

/**
 * Pick the profile for a SHACL version; SHACL 1.2 when none is named.
 *
 * @throws When the name is not a known profile.
 */
export default function resolveProfile(
  name: ShaclProfileName = "shacl-1.2",
): ShaclProfile {
  if (name === "shacl-1.2") return shacl12Profile;
  if (name === "shacl-1.0") return shacl10Profile;
  throw new Error(`SHACL: unknown profile ${JSON.stringify(name)}`);
}
