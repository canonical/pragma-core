import { describe, expect, it } from "vitest";
import {
  ALIASED_STYLES,
  BARE_FLOW_KEY,
  COLLECTION_KEY,
  DIFFERENT_RULE_FIRST,
  DUPLICATE_KEY,
  EDGE_WITHOUT_TARGET,
  EMPTY_VALUE,
  FLOW_ALIAS,
  MINIMAL,
  NO_NODE,
  PRIMITIVE_NOT_LAST,
  PRIMITIVE_NOT_LAST_MESSAGE,
  SAME_KEY,
  SECOND_DOCUMENT,
  STATE_SUFFIXED,
  UNCLOSED_FLOW,
  UNCLOSED_FLOW_REASON,
} from "../../testing/fixtures.js";
import { MULTIPLE_DOCUMENTS_REASON } from "../document/index.js";
import { RULES } from "../value.js";
import checkText from "./checkText.js";

describe("checkText", () => {
  it("returns undefined for an anatomy that parses", () => {
    expect(checkText(MINIMAL)).toBeUndefined();
  });

  it("locates the element of a sequence that breaks a value rule", () => {
    expect(checkText(PRIMITIVE_NOT_LAST)).toEqual({
      message: PRIMITIVE_NOT_LAST_MESSAGE,
      rule: "value.primitiveNotLast",
      line: 4,
      col: 23,
    });
  });

  it("locates a value under a state-suffixed key", () => {
    expect(checkText(STATE_SUFFIXED)).toEqual({
      message: `style value of appearance.background "color/background/hover" is rejected: ${RULES.slashPath}`,
      rule: "value.slashPath",
      line: 4,
      col: 34,
    });
  });

  it("locates the style that breaks the rule, not a prop or a valid style of the same name", () => {
    expect(checkText(SAME_KEY)).toEqual({
      message: `style value of gap "x/y" is rejected: ${RULES.slashPath}`,
      rule: "value.slashPath",
      line: 11,
      col: 16,
    });
  });

  it("locates a value in a flow map and behind an alias", () => {
    expect(checkText(FLOW_ALIAS)).toEqual({
      message: `style value of layout.gap "x/y" is rejected: ${RULES.slashPath}`,
      rule: "value.slashPath",
      line: 4,
      col: 43,
    });
  });

  it("locates a YAML syntax error, reported by its reason", () => {
    expect(checkText(UNCLOSED_FLOW)).toEqual({
      message: UNCLOSED_FLOW_REASON,
      rule: "yaml.syntax",
      line: 5,
      col: 1,
    });
  });

  it("locates a duplicate key", () => {
    expect(checkText(DUPLICATE_KEY)).toEqual({
      message: "Map keys must be unique",
      rule: "yaml.syntax",
      line: 3,
      col: 3,
    });
  });

  it("locates a second document", () => {
    expect(checkText(SECOND_DOCUMENT)).toEqual({
      message: MULTIPLE_DOCUMENTS_REASON,
      rule: "yaml.syntax",
      line: 3,
      col: 1,
    });
  });

  it("reports a document without a top-level node key", () => {
    expect(checkText(NO_NODE)).toEqual({
      message: "An anatomy document is a mapping with one `node` key",
      rule: "anatomy.document",
    });
  });

  it("reports a structural error without a location", () => {
    expect(checkText(EDGE_WITHOUT_TARGET)).toEqual({
      message: "Edge must have node, uri, or switch",
      rule: "anatomy.document",
    });
  });

  it("reports a rejected value without a location when the styles come through an alias", () => {
    expect(checkText(ALIASED_STYLES)).toEqual({
      message: `style value of gap "x/y" is rejected: ${RULES.slashPath}`,
      rule: "value.slashPath",
    });
  });

  it("locates a style key that has no value after its colon", () => {
    expect(checkText(EMPTY_VALUE)).toEqual({
      message: `style value of gap "null" is rejected: ${RULES.empty}`,
      rule: "value.empty",
      line: 4,
      col: 9,
    });
  });

  it("passes over a collection used as a style key", () => {
    expect(checkText(COLLECTION_KEY)).toEqual({
      message: `style value of gap "x/y" is rejected: ${RULES.slashPath}`,
      rule: "value.slashPath",
      line: 6,
      col: 10,
    });
  });

  it("passes over an earlier style under the same key that breaks a different rule", () => {
    expect(checkText(DIFFERENT_RULE_FIRST)).toEqual({
      message: `style value of gap "x/y" is rejected: ${RULES.slashPath}`,
      rule: "value.slashPath",
      line: 11,
      col: 10,
    });
  });

  it("locates a bare key in a flow map at the key", () => {
    expect(checkText(BARE_FLOW_KEY)).toEqual({
      message: `style value of gap "null" is rejected: ${RULES.empty}`,
      rule: "value.empty",
      line: 3,
      col: 12,
    });
  });
});
