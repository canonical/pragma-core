/**
 * The ids `@canonical/ke` gives the design-system graph, as the text of a record.
 *
 * ke names three kinds of thing by an id it computes from what they say: a shape
 * held in a blank node (`urn:ke:shape:<digest>`), a property group held in a blank
 * node (`urn:ke:group:<digest>`) and a validation result
 * (`urn:ke:validation#result-<digest>`). A shape or a group that has an IRI is named
 * by it. Whoever stores one of these ids relies on ke computing the same id for the
 * same graph, so the ids of the committed graph are recorded in `ids.txt`, and the
 * package test compares what ke computes with the record.
 *
 * The record has three sections, `# shapes`, `# groups` and `# results`, with one
 * id per line: shapes and groups in the order `store.describeShapes()` gives them,
 * results in the order of their ids.
 */
import {
  createStore,
  type SourceSpec,
  type ValidationReport,
} from "@canonical/ke";

/**
 * Read the ids ke gives a graph and its shapes.
 *
 * The shapes and groups are described from a store that holds the shapes alone.
 * The results are those of the run a store records at creation
 * (`validation: "report"`) over the graph and the shapes together: only a recorded
 * run gives its results ids.
 *
 * @param sources - The graph, in the forms `createStore` takes.
 * @param shapes - The shapes, in the forms `createStore` takes.
 * @returns The text of the record, ending in a newline.
 * @throws When the validation could not complete: a run that did not complete has
 * no results to record.
 */
export default async function readIds(
  sources: SourceSpec[],
  shapes: SourceSpec[],
): Promise<string> {
  const shapesStore = await createStore({ sources: shapes });
  const description = await shapesStore.describeShapes();
  const store = await createStore({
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
