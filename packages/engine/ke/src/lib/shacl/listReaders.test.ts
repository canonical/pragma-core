import { describe, expect, it } from "vitest";
import validateTurtle from "../../../testing/validateTurtle.js";

const LISTS = `
  ex:a ex:p ( 1 2 ), ( 1 ), rdf:nil, ex:open, "lit", ex:loop, ex:twoFirsts, ex:twoRests .
  ex:open rdf:first 1 .
  ex:loop rdf:first 1 ; rdf:rest ex:loop .
  ex:twoFirsts rdf:first 1, 2 ; rdf:rest rdf:nil .
  ex:twoRests rdf:first 1 ; rdf:rest rdf:nil, ( 2 ) .
`;

/** How many values of ex:a fail one list constraint on ex:p. */
async function countFailures(
  constraint: string,
  data = LISTS,
): Promise<number> {
  const report = await validateTurtle(`${data}
    ex:s sh:targetNode ex:a ; sh:property [ sh:path ex:p ; ${constraint} ] .`);
  return report.results.length;
}

describe("listReaders", () => {
  it("fail values that are not well-formed lists", async () => {
    expect(await countFailures("sh:minListLength 0")).toBe(5);
  });

  it("readMinListLength and readMaxListLength bound the member count", async () => {
    expect(await countFailures("sh:minListLength 2")).toBe(7);
    expect(await countFailures("sh:maxListLength 1")).toBe(6);
  });

  it("readMemberShape needs every member to conform", async () => {
    expect(await countFailures(`sh:memberShape [ sh:in ( 1 ) ]`)).toBe(6);
  });

  it("readUniqueMembers refuses repeated members only when true", async () => {
    const data = `ex:a ex:p ( 1 2 1 ), ( 1 2 ) .`;
    expect(await countFailures("sh:uniqueMembers true", data)).toBe(1);
    expect(await countFailures("sh:uniqueMembers false", data)).toBe(0);
  });

  it("refuses rdf:nil as a list when it has members", async () => {
    expect(
      await countFailures(
        "sh:maxListLength 5",
        `ex:a ex:p rdf:nil . rdf:nil rdf:first 1 .`,
      ),
    ).toBe(1);
  });
});
