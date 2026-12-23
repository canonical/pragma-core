/** The answers that decide which domains an application is scaffolded with. */
export interface DomainAnswers {
  readonly demo: boolean;
  readonly relay: boolean;
  readonly forms: boolean;
  readonly appShell: boolean;
}

/**
 * The domains under `src/domains/` an answer set scaffolds, in name order.
 * Each gets its own import alias, `#domains/<name>`, in package.json.
 *
 * `marketing` holds the home page and is always there; the others are the
 * demo, and each example domain also needs the answer it demonstrates.
 */
export default function scaffoldedDomains({
  demo,
  relay,
  forms,
  appShell,
}: DomainAnswers): readonly string[] {
  return [
    demo && "account",
    demo && relay && "catalog",
    demo && forms && "contact",
    demo && appShell && "dashboard",
    "marketing",
  ].filter((domain): domain is string => typeof domain === "string");
}
