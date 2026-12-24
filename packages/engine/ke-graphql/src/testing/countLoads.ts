import type { CompilerContext } from "../lib/shared/index.js";

/**
 * Counts the calls of the context's entity loader, and calls `onLoad` with
 * the number of each before it loads: the place from which a test acts while
 * graphql executes. The context is changed in place. Internal test support,
 * never shipped in dist.
 */
export default function countLoads(
  context: CompilerContext,
  onLoad: (call: number) => void = () => {},
): { context: CompilerContext; counted: { loads: number } } {
  const counted = { loads: 0 };
  const load = context.entityLoader.load.bind(context.entityLoader);
  context.entityLoader.load = (key) => {
    counted.loads += 1;
    onLoad(counted.loads);
    return load(key);
  };
  return { context, counted };
}
