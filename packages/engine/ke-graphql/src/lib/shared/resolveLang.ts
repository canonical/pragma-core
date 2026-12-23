import { GraphQLError } from "graphql";
import { DEFAULT_LANG } from "./constants.js";

/**
 * The language tags every `lang` argument accepts: the shape of a BCP 47 tag
 * (a primary subtag of letters, then subtags of letters and digits, each of
 * one to eight characters, joined by `-`).
 */
const LANGUAGE_TAG = /^[A-Za-z]{1,8}(?:-[A-Za-z0-9]{1,8})*$/;

/** The longest tag accepted: the longest BCP 47 asks implementations to handle. */
const MAX_LANGUAGE_TAG = 35;

/**
 * The language a field's `lang` argument asks for: the default when it is
 * null or omitted, else the tag as given. Throws a GraphQLError for a value
 * that is not a language tag of BCP 47's shape of at most 35 characters, one
 * rule for every field that takes `lang`. Pure.
 */
export default function resolveLang(args: { lang?: string | null }): string {
  const lang = args.lang ?? DEFAULT_LANG;
  if (lang.length > MAX_LANGUAGE_TAG || !LANGUAGE_TAG.test(lang)) {
    throw new GraphQLError(
      `Argument "lang" must be a language tag of at most ${MAX_LANGUAGE_TAG} characters`,
    );
  }
  return lang;
}
