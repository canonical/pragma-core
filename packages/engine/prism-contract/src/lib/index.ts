/**
 * The contract's public surface: the shipped SDL and SHACL shapes, and the check that a
 * provider's SDL satisfies it. The conformance tools a provider's tests run
 * are the `./testing` entry.
 *
 * @module lib
 */

export { readContractSdl } from "./contractSdl.js";
export { readContractShapes } from "./contractShapes.js";
export { satisfiesContract } from "./satisfiesContract.js";
export type {
  ContractResult,
  ContractViolation,
  ContractViolationCode,
  SatisfiesContractOptions,
} from "./types.js";
