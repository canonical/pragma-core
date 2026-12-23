/**
 * The project-config walk, re-exported for the config layer. It lives in
 * `kernel/runtime/findProjectConfig.ts`, a leaf, because the storeless
 * `__complete` path needs the project root (the built-store pointer is keyed
 * by it) and may reach no module of the config layer.
 */

export { findProjectConfig } from "../runtime/findProjectConfig.js";
