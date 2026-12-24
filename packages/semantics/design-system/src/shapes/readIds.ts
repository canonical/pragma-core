import {
  createStore,
  type Engine,
  type InlineSource,
  type ValidationReport,
} from "@canonical/ke";

/**
 * Read the ids `@canonical/ke` gives a graph and its shapes, as the text of a record.
 *
 * ke names three kinds of thing by an id it computes from what they say: a shape
 * held in a blank node (`urn:ke:shape:<digest>`), a property group held in a blank
 * node (`urn:ke:group:<digest>`) and a validation result
 * (`urn:ke:validation#result-<digest>`). A shape or a group that has an IRI is named
 * by it. Whoever stores one of these ids relies on ke computing the same id for the
 * same graph, so the ids of one copy of the package's graph (`idsGraph.ttl`) and
 * shapes (`idsShapes.ttl`) are recorded in `ids.txt`, and the package test compares
 * what ke computes with the record.
 *
 * The shapes and groups are described from a store that holds the shapes alone.
 * The results are those of the run a store records at creation
 * (`validation: "report"`) over the graph and the shapes together: only a recorded
 * run gives its results ids.
 *
 * @param engine - The engine the stores run on.
 * @param sources - The graph, as text.
 * @param shapes - The shapes, as text.
 * @returns The text of the record, ending in a newline. It has three sections,
 * `# shapes`, `# groups` and `# results`, with one id per line: shapes and groups in
 * the order `store.describeShapes()` gives them, results in the order of their ids.
 * @throws When the validation could not complete: a run that did not complete has
 * no results to record.
 */
export default async function readIds(
  engine: Engine,
  sources: InlineSource[],
  shapes: InlineSource[],
): Promise<string> {
  const shapesStore = await createStore({ engine, sources: shapes });
  const description = await shapesStore.describeShapes();
  const store = await createStore({
    engine,
    sources: [...sources, ...shapes],
    validation: "report",
  });
  // A store made with `validation: "report"` holds its run, and every result
  // of a recorded run has an id.
  const run = store.validation as ValidationReport;
  if (run.error !== undefined) {
    throw new Error(`The validation did not complete: ${run.error}`);
  }
  const results = run.results.map(({ id }) => id as string).sort();
  return [
    "# shapes",
    ...description.shapes.map(({ id }) => id),
    "# groups",
    ...description.groups.map(({ id }) => id),
    "# results",
    ...results,
    "",
  ].join("\n");
}
