/**
 * The contract's public surface: the shipped SDL, the check that a
 * provider's SDL satisfies it, and the conformance tools a provider's tests
 * run.
 *
 * @module lib
 */

export {
  CONFORMANCE_CORPUS,
  type ConformanceClass,
  type ConformanceCorpus,
  type ConformanceExecute,
  type ConformanceFact,
  type ConformanceNode,
  type ConformanceProperty,
  type ConformanceRuleName,
  type ConformanceSlots,
  type ConformanceValue,
  type ContractFieldSample,
  checkContractFields,
  checkCorpusSlots,
} from "./conformance/index.js";
export { readContractSdl } from "./contractSdl.js";
export { satisfiesContract } from "./satisfiesContract.js";
export type {
  ContractResult,
  ContractViolation,
  ContractViolationCode,
  SatisfiesContractOptions,
} from "./types.js";
