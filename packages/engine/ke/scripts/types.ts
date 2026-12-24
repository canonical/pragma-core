import type { Node } from "typescript/unstable/ast";
import type {
  Checker,
  Symbol as CompilerSymbol,
} from "typescript/unstable/async";

/** One key of the exports map, with the declaration file emitted for it. */
export interface Entry {
  key: string;
  /** The `types` path as `package.json` writes it. */
  types: string;
  /** Absolute path of the emitted declaration file. */
  file: string;
}

/** One exported name of an entry, with the declarations it resolves to. */
export interface ExportedName {
  name: string;
  isTypeOnly: boolean;
  target: CompilerSymbol;
  declarations: Node[];
}

/** One entry's exported names, with the checker that resolved them. */
export interface ListedEntry {
  key: string;
  checker: Checker;
  names: ExportedName[];
}

/** A declaration of the package that no entry exports. */
export interface UnexportedType {
  /** `<name> (<declaring file>)`. */
  label: string;
  declarations: Node[];
  /** Entry key to the exported names of that entry that reach the type. */
  reachedBy: Map<string, Set<string>>;
}

/** A `declare module "…"` or `declare global` block of a declaration file. */
export interface Augmentation {
  /** `<what is declared> (<declaring file>)`. */
  label: string;
  declaration: Node;
}

/** A module that an entry of the package runs, as the compiler emits it. */
export interface EntryModule {
  /** Its path under the `outDir` of the build, with `/` between its parts. */
  path: string;
  /** Its JavaScript, without comments. */
  text: string;
  /** The specifiers it imports, statically or with `import()`. */
  specifiers: string[];
}
