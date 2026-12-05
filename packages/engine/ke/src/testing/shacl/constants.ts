import { RDF_TYPE, SH } from "../../lib/shacl/constants.js";

/** The test manifest vocabulary. */
export const MF = "http://www.w3.org/2001/sw/DataAccess/tests/test-manifest#";

/** The SHACL test vocabulary. */
export const SHT = "http://www.w3.org/ns/shacl-test#";

/** The predicates of a result the test suite compares, in canonical order. */
export const RESULT_FIELDS = [
  RDF_TYPE,
  `${SH}focusNode`,
  `${SH}resultPath`,
  `${SH}resultSeverity`,
  `${SH}sourceConstraint`,
  `${SH}sourceConstraintComponent`,
  `${SH}sourceShape`,
  `${SH}value`,
  `${SH}resultMessage`,
];

/** The compared predicates that pair an actual result with expected ones: all but the messages. */
export const MATCH_FIELDS = RESULT_FIELDS.filter(
  (field) => field !== `${SH}resultMessage`,
);
