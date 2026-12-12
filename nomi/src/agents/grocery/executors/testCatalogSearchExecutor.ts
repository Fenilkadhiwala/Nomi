import assert from "node:assert/strict";

import {
  canExecuteCatalogSearch,
  executeCatalogSearch,
  type CatalogSearchClient,
} from "./catalogSearchExecutor";

import type {
  GroceryIntentClassification,
  GroceryOperation,
} from "../intent/types";

const breadProduct = {
  id: 1,
  name: "Classic White Bread",
  brand: "Wonder",
  pack_size: "20 oz",
  price_cents: 349,

  keywords: ["bread", "white bread"],
  search_text: "wonder classic white bread",
  score: 0.95,
};

const eggProduct = {
  id: 2,
  name: "Large Eggs",
  brand: "Great Value",
  pack_size: "12 ct",
  price_cents: 299,
};

function createOperation(
  itemHint: string,
  overrides: Partial<GroceryOperation> = {},
): GroceryOperation {
  return {
    intent: "product_inquiry",
    request: `Do you have ${itemHint}?`,
    itemHint,
    quantity: null,
    allowPersonalization: false,
    ...overrides,
  };
}

function createClassification(
  operations: GroceryOperation[],
  overrides: Partial<GroceryIntentClassification> = {},
): GroceryIntentClassification {
  return {
    operations,
    requiresClarification: false,
    clarificationQuestion: null,
    source: "deterministic",
    ...overrides,
  };
}

function createMockClient(responses: Record<string, unknown>) {
  const calls: string[] = [];

  const client: CatalogSearchClient = {
    async searchProducts(itemHint) {
      calls.push(itemHint);

      const result = responses[itemHint];

      if (result instanceof Error) {
        throw result;
      }

      return result === undefined ? [] : result;
    },
  };

  return { client, calls };
}

let passed = 0;
let failed = 0;

async function test(name: string, callback: () => void | Promise<void>) {
  try {
    await callback();

    passed++;

    console.log(`PASS | ${name}`);
  } catch (error) {
    failed++;

    console.error(`FAIL | ${name}`);

    console.error(error);
  }
}

async function main() {
  await test("Catalog inquiry is eligible", () => {
    assert.equal(
      canExecuteCatalogSearch(createClassification([createOperation("bread")])),
      true,
    );
  });

  await test("LLM catalog classification is eligible", () => {
    assert.equal(
      canExecuteCatalogSearch(
        createClassification([createOperation("bread")], { source: "llm" }),
      ),
      true,
    );
  });

  await test("Addition is not eligible", () => {
    assert.equal(
      canExecuteCatalogSearch(
        createClassification([
          createOperation("bread", {
            intent: "add_item",
            quantity: 1,
          }),
        ]),
      ),
      false,
    );
  });

  await test("Cart inquiry is not eligible", () => {
    assert.equal(
      canExecuteCatalogSearch(
        createClassification([
          createOperation("bread", {
            intent: "cart_inquiry",
          }),
        ]),
      ),
      false,
    );
  });

  await test("Mixed operations are not eligible", () => {
    assert.equal(
      canExecuteCatalogSearch(
        createClassification([
          createOperation("bread"),

          createOperation("eggs", {
            intent: "add_item",
            quantity: 2,
          }),
        ]),
      ),
      false,
    );
  });

  await test("Clarification blocks execution", () => {
    assert.equal(
      canExecuteCatalogSearch(
        createClassification([createOperation("bread")], {
          requiresClarification: true,
          clarificationQuestion: "Which product?",
        }),
      ),
      false,
    );
  });

  await test("Fallback classification is rejected", () => {
    assert.equal(
      canExecuteCatalogSearch(
        createClassification([createOperation("bread")], {
          source: "fallback",
        }),
      ),
      false,
    );
  });

  await test("Empty operations are rejected", () => {
    assert.equal(canExecuteCatalogSearch(createClassification([])), false);
  });

  await test("Missing item hint is rejected", () => {
    assert.equal(
      canExecuteCatalogSearch(
        createClassification([
          createOperation("bread", {
            itemHint: null,
          }),
        ]),
      ),
      false,
    );
  });

  await test("Purchase quantity is rejected", () => {
    assert.equal(
      canExecuteCatalogSearch(
        createClassification([
          createOperation("bread", {
            quantity: 2,
          }),
        ]),
      ),
      false,
    );
  });

  await test("Bread inquiry executes direct search", async () => {
    const { client, calls } = createMockClient({
      bread: [breadProduct],
    });

    const result = await executeCatalogSearch(
      createClassification([createOperation("bread")]),
      client,
    );

    assert.deepEqual(calls, ["bread"]);

    assert.equal(result.results[0].status, "success");

    assert.equal(result.responseMode, "deterministic");
  });

  await test("Multiple products are searched independently", async () => {
    const { client, calls } = createMockClient({
      bread: [breadProduct],
      eggs: [eggProduct],
    });

    const result = await executeCatalogSearch(
      createClassification([createOperation("bread"), createOperation("eggs")]),
      client,
    );

    assert.deepEqual(calls, ["bread", "eggs"]);

    assert.equal(result.results.length, 2);

    assert.ok(result.response.includes("Bread"));

    assert.ok(result.response.includes("Eggs"));
  });

  await test("Duplicate searches are avoided", async () => {
    const { client, calls } = createMockClient({
      bread: [breadProduct],
    });

    await executeCatalogSearch(
      createClassification([
        createOperation("bread"),
        createOperation("Bread"),
        createOperation(" bread "),
      ]),
      client,
    );

    assert.deepEqual(calls, ["bread"]);
  });

  await test("Incorrect personalization permission is ignored", async () => {
    const { client, calls } = createMockClient({
      bread: [breadProduct],
    });

    await executeCatalogSearch(
      createClassification([
        createOperation("bread", {
          allowPersonalization: true,
        }),
      ]),
      client,
    );

    assert.deepEqual(calls, ["bread"]);
  });

  await test("Explicit product requirements are preserved", async () => {
    const { client, calls } = createMockClient({
      "Wonder Bread": [breadProduct],
    });

    await executeCatalogSearch(
      createClassification([createOperation("Wonder Bread")]),
      client,
    );

    assert.deepEqual(calls, ["Wonder Bread"]);
  });

  await test("Internal product fields are removed", async () => {
    const { client } = createMockClient({
      bread: [breadProduct],
    });

    const result = await executeCatalogSearch(
      createClassification([createOperation("bread")]),
      client,
    );

    const product = result.results[0].products[0];

    assert.equal("keywords" in product, false);

    assert.equal("search_text" in product, false);

    assert.equal("score" in product, false);

    assert.equal(result.response.includes("keywords"), false);

    assert.equal(result.response.includes("0.95"), false);
  });

  await test("Prices are formatted correctly", async () => {
    const { client } = createMockClient({
      bread: [breadProduct],
    });

    const result = await executeCatalogSearch(
      createClassification([createOperation("bread")]),
      client,
    );

    assert.ok(result.response.includes("$3.49"));
  });

  await test("Empty results are handled correctly", async () => {
    const { client } = createMockClient({
      bread: [],
    });

    const result = await executeCatalogSearch(
      createClassification([createOperation("bread")]),
      client,
    );

    assert.equal(result.results[0].status, "empty");

    assert.ok(result.response.includes("couldn't find any matching products"));
  });

  await test("MCP failures are handled correctly", async () => {
    const { client } = createMockClient({
      bread: new Error("MCP connection failed"),
    });

    const result = await executeCatalogSearch(
      createClassification([createOperation("bread")]),
      client,
    );

    assert.equal(result.results[0].status, "error");

    assert.ok(result.response.includes("couldn't complete the search"));

    assert.equal(result.response.includes("MCP connection failed"), false);
  });

  await test("Invalid product responses are handled", async () => {
    const { client } = createMockClient({
      bread: { unexpected: true },
    });

    const result = await executeCatalogSearch(
      createClassification([createOperation("bread")]),
      client,
    );

    assert.equal(result.results[0].status, "error");
  });

  await test("One failed search does not block other searches", async () => {
    const { client, calls } = createMockClient({
      bread: new Error("Search failed"),
      eggs: [eggProduct],
    });

    const result = await executeCatalogSearch(
      createClassification([createOperation("bread"), createOperation("eggs")]),
      client,
    );

    assert.deepEqual(calls, ["bread", "eggs"]);

    assert.equal(result.results[0].status, "error");

    assert.equal(result.results[1].status, "success");

    assert.ok(result.response.includes("$2.99"));
  });

  await test("Invalid classifications cannot execute searches", async () => {
    const { client, calls } = createMockClient({
      bread: [breadProduct],
    });

    await assert.rejects(() =>
      executeCatalogSearch(
        createClassification([
          createOperation("bread", {
            intent: "add_item",
            quantity: 1,
          }),
        ]),
        client,
      ),
    );

    assert.equal(calls.length, 0);
  });

  console.log("\n========================================");

  console.log(`${passed}/${passed + failed} tests passed.`);

  console.log("========================================");

  if (failed > 0) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);

  process.exitCode = 1;
});
