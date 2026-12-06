import { createTestStore } from "@canonical/ke/testing";
import {
  GraphQLID,
  GraphQLInterfaceType,
  GraphQLNonNull,
  GraphQLObjectType,
  GraphQLSchema,
  graphql,
} from "graphql";
import { describe, expect, it, vi } from "vitest";
import { MINIMAL_TTL, PREFIXES } from "../../testing/index.js";
import { compile, createStoreQueryFn } from "../compiler/index.js";
import type { CompilerContext, EntityValue } from "../shared/index.js";
import createClassLabelLoader from "../tbox/createClassLabelLoader.js";
import buildSlotsSchema from "./buildSlotsSchema.js";

describe("buildSlotsSchema", () => {
  it("answers from the defaults alone for a typename with no compiled class", async () => {
    const { store, cleanup } = await createTestStore({
      ttl: MINIMAL_TTL,
      prefixes: PREFIXES,
    });
    try {
      const { mapped } = await compile(createStoreQueryFn(store), PREFIXES);
      const nodeInterface = new GraphQLInterfaceType({
        name: "Node",
        fields: { uri: { type: new GraphQLNonNull(GraphQLID) } },
      });
      const slots = buildSlotsSchema(
        mapped,
        nodeInterface,
        createClassLabelLoader(),
      );
      const orphan: EntityValue = {
        uri: null,
        typename: "NotAType",
        triples: new Map([
          [
            "http://www.w3.org/2002/07/owl#versionInfo",
            [{ kind: "literal", value: "7" }],
          ],
        ]),
      };
      const schema = new GraphQLSchema({
        query: new GraphQLObjectType({
          name: "Query",
          fields: { orphan: { type: slots, resolve: () => orphan } },
        }),
      });
      const result = await graphql({
        schema,
        source:
          "{ orphan { label(lang: null) category facts { name } version { name value } } }",
        contextValue: {} as CompilerContext,
      });
      // An explicit null language means the default, as on EntityMeta.
      // No class to name it: the category is the typename, as for `title`;
      // a slot names its property by local name; no fields means no facts.
      expect(result.errors).toBeUndefined();
      expect(result.data?.orphan).toEqual({
        label: "NotAType",
        category: "NotAType",
        facts: [],
        version: { name: "versionInfo", value: "7" },
      });
    } finally {
      cleanup();
    }
  });

  it("loads a pointer's candidate IRIs in one batch, up to the engine's limit", async () => {
    const { store, cleanup } = await createTestStore({
      ttl: MINIMAL_TTL,
      prefixes: PREFIXES,
    });
    try {
      const { mapped } = await compile(createStoreQueryFn(store), PREFIXES);
      const nodeInterface = new GraphQLInterfaceType({
        name: "Node",
        fields: { uri: { type: new GraphQLNonNull(GraphQLID) } },
      });
      const slots = buildSlotsSchema(
        mapped,
        nodeInterface,
        createClassLabelLoader(),
      );
      const iris = Array.from(
        { length: 1500 },
        (_, index) => `urn:gone:${String(index).padStart(4, "0")}`,
      );
      const orphan: EntityValue = {
        uri: "urn:orphan",
        typename: "NotAType",
        triples: new Map([
          [
            "http://www.w3.org/2004/02/skos/core#broader",
            [...iris]
              .reverse()
              .map((value) => ({ kind: "uri" as const, value })),
          ],
        ]),
      };
      const loadMany = vi.fn(async (keys: readonly string[]) =>
        keys.map(() => null),
      );
      const schema = new GraphQLSchema({
        query: new GraphQLObjectType({
          name: "Query",
          fields: { orphan: { type: slots, resolve: () => orphan } },
        }),
      });
      const result = await graphql({
        schema,
        source: "{ orphan { parent { name } } }",
        contextValue: {
          entityLoader: { loadMany },
        } as unknown as CompilerContext,
      });
      expect(result.errors).toBeUndefined();
      expect(result.data?.orphan).toEqual({ parent: null });
      expect(loadMany).toHaveBeenCalledTimes(1);
      expect(loadMany).toHaveBeenCalledWith(iris.slice(0, 1000));
    } finally {
      cleanup();
    }
  });
});
