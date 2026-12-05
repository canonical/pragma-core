/**
 * The contract's public surface: the shipped SDL, and the check that a
 * provider's SDL satisfies it.
 *
 * @module lib
 */

export { readContractSdl } from "./contractSdl.js";
export { satisfiesContract } from "./satisfiesContract.js";
export type {
  ContractResult,
  ContractViolation,
  ContractViolationCode,
} from "./types.js";
