import {
  PRAGMA_CORE_CI,
  SHARED_ACTIONS,
  THIRD_PARTY_ACTIONS,
} from "./constants.js";
import formatUsesRef from "./formatUsesRef.js";

const toCamelCase = (kebab: string): string =>
  kebab.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase());

/**
 * Builds the `uses:` value of every action the templates call, keyed by name
 * in camel case: `setupEnv` for pragma-core's `setup-env`, `checkout` for
 * `actions/checkout`.
 */
export default function buildActionRefs(): Record<string, string> {
  const refs: Record<string, string> = {};
  for (const name of SHARED_ACTIONS) {
    refs[toCamelCase(name)] = formatUsesRef(
      PRAGMA_CORE_CI,
      `ci/actions/${name}`,
    );
  }
  for (const [name, pin] of Object.entries(THIRD_PARTY_ACTIONS)) {
    refs[name] = formatUsesRef(pin);
  }
  return refs;
}
