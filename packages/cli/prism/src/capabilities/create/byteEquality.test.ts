/**
 * PROTECTED — the byte-equality seam, on the example's own generators: a
 * `create` tree produced through the kernel dispatcher (`executeVerb`, as
 * `recipes create … --yes` runs it) equals, byte for byte and stamp included,
 * the summon-core conformance REFERENCE run over the same generator with the
 * same answers. They match because both derive the stamp from
 * `createGeneratorStamp` and run the same `generate`.
 *
 * A distribution checks its own shipped generators the same way against the
 * shared conformance fixtures; this file holds the machinery to it whatever
 * the generators are.
 */

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  diffTrees,
  formatTreeDiff,
  isIdentical,
  produceReference,
  snapshotTree,
  type TreeSnapshot,
} from "@canonical/summon-core/testing";
import { describe, expect, it } from "vitest";
import { executeVerb } from "../../kernel/project/cli/dispatch.js";
import { bootRuntime } from "../../kernel/runtime/boot.js";
import type { VerbSpec } from "../../kernel/spec/types.js";
import { TEST_FLAGS } from "../../testing/helpers/projectCli.js";
import { createVerbs } from "./create.verb.js";
import { pickGenerator } from "./pickGenerator.js";

const freshCwd = (): string => mkdtempSync(join(tmpdir(), "create-golden-"));

/** Producer (1): the kernel path — the dispatcher runs the create verb. */
async function produceKernel(
  noun: string,
  params: Record<string, unknown>,
): Promise<TreeSnapshot> {
  const dir = freshCwd();
  const prev = process.cwd();
  process.chdir(dir);
  try {
    const outcome = await executeVerb(
      createVerbs[noun] as VerbSpec,
      params,
      { dryRun: false, undo: false, yes: true },
      bootRuntime(TEST_FLAGS, dir),
    );
    expect(outcome.exitCode, outcome.stderr).toBe(0);
  } finally {
    process.chdir(prev);
  }
  return snapshotTree(dir);
}

/** One case: the command path, its answers, and the verb params naming them. */
interface Case {
  readonly name: string;
  readonly commandPath: string;
  readonly noun: string;
  readonly answers: Record<string, unknown>;
  readonly params: Record<string, unknown>;
}

const cases: Case[] = [
  {
    name: "note/plain",
    commandPath: "note/plain",
    noun: "note",
    answers: { notePath: "notes/today", title: "Plain" },
    params: { style: "plain", notePath: "notes/today", title: "Plain" },
  },
  {
    name: "note/fancy, shouting with its conditional answered",
    commandPath: "note/fancy",
    noun: "note",
    answers: {
      notePath: "notes/loud",
      title: "Hey",
      shout: true,
      exclaim: true,
    },
    params: {
      style: "fancy",
      notePath: "notes/loud",
      title: "Hey",
      shout: true,
      exclaim: true,
    },
  },
  {
    name: "card, under its kind's root, with tags and no stamp",
    commandPath: "card",
    noun: "card",
    answers: {
      cardPath: "menus/brunch",
      kind: "big",
      style: "bold",
      tags: ["urgent", "later"],
      stamp: false,
    },
    params: {
      cardPath: "menus/brunch",
      kind: "big",
      style: "bold",
      tags: ["urgent", "later"],
      stamp: false,
    },
  },
];

describe("byte-equality — create through the kernel ≡ the conformance reference (PROTECTED)", () => {
  for (const testCase of cases) {
    it(`${testCase.name}: matches byte for byte`, async () => {
      const kernel = await produceKernel(testCase.noun, testCase.params);
      const reference = await produceReference({
        generator: await pickGenerator(testCase.commandPath),
        answers: testCase.answers,
      });
      expect(kernel.size).toBeGreaterThan(0);
      const diff = diffTrees(kernel, reference);
      expect(
        isIdentical(diff),
        formatTreeDiff(diff, "create", "the conformance reference"),
      ).toBe(true);
    });
  }
});
