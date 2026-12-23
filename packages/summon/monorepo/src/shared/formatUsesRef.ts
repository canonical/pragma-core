import type { ActionPin } from "./types.js";

/**
 * Formats the value of a `uses:` line: the action at its pinned commit, with
 * the tag as a trailing comment. `actionPath` names an action inside the
 * repository, such as `ci/actions/setup-env`.
 */
export default function formatUsesRef(
  pin: ActionPin,
  actionPath?: string,
): string {
  const action = actionPath
    ? `${pin.repository}/${actionPath}`
    : pin.repository;
  return `${action}@${pin.sha} # ${pin.tag}`;
}
