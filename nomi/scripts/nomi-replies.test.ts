import "dotenv/config";
import test from "node:test";
import assert from "node:assert/strict";
import { streamOutcome, turnOutcome } from "../src/lib/langchain/nomiReply";
import { conversationContextStorage } from "../src/lib/memory/conversationContext";
import { responseStreamContext } from "../src/lib/langchain/responseStreamContext";
import type { ConversationContext } from "../src/lib/memory/types";
import { llm } from "../src/lib/langchain/chat";
import { pool } from "../src/lib/db/pool";
import { formatCatalogResponse } from "../src/agents/grocery/utils/formatCatalogResponse";
import { builder } from "../src/lib/graph/builder";
import { gratitudeTarget } from "../src/lib/graph/nodes/GratitudeNode";
import { MemoryAgent } from "../src/agents/memory/MemoryAgent";
import { GroceryMCPClient } from "../src/mcp/grocery/GroceryMCPClient";
import { recipeTurn } from "../src/lib/graph/nodes/RecipeNode";
import { parseAdd, wantsRecipeIngredients } from "../src/services/shopping-intent";
import { standaloneTerm } from "../src/lib/graph/productChoices";

const ctx = {
  currentMessageId: 32,
  currentUser: { id: 7, firstName: "Fenil" },
  group: { id: 4, members: [] },
  userMemories: [],
} as unknown as ConversationContext;
const card = {
  sourceMessageId: 32,
  requestedByUserId: 7,
  groupId: 4,
  itemIndex: 0,
  itemHint: "bread",
  quantity: 1,
  products: [{ id: 5, name: "Honey Wheat", price_cents: 400 }],
};

test("two live grocery clients isolate households and use the server's database in process", async (t) => {
  const groups = [{groupId:4,userId:7}, {groupId:5,userId:8}];
  const clients = groups.map((group) => new GroceryMCPClient(group));
  t.mock.method(pool, "query", async (sql:string, args:unknown[]) => {
    if (sql.includes("household_group_members"))
      return {rowCount: Number(groups.some(g => g.groupId === args[0] && g.userId === args[1]))};
    if (sql.includes("FROM public.carts")) return {rows:[]};
    assert.match(sql, /FROM products/);
    return {rows:[{name:args[0],score:1}]};
  });
  try {
    await Promise.all(clients.map(c => c.connect()));
    const carts = await Promise.all(clients.map(c => c.displayCart()));
    assert.deepEqual(carts.map(c => c.groupId),[4,5]);
    assert.deepEqual(await clients[1].searchProducts("Pizza Sauce"), [{name:"pizza sauce",score:1}]);
  } finally {
    await Promise.all(clients.map(c => c.disconnect()));
  }
});

test("acknowledgements never search, select an old option or change a split", async (t) => {
  const graph = builder.compile();
  const lookup = t.mock.method(pool, "query", () => assert.fail("unexpected product lookup"));
  const model = t.mock.method(llm, "invoke", () => assert.fail("unexpected model call"));
  for (const message of ["Perfect", "PERFECT!! 👏", "Nomi, perfect.", "Sounds good!", "Awesome", "Great"]) {
    assert.equal(standaloneTerm(message), null);
    const result = await graph.invoke({
      message, groupId:4, senderId:"7", lastResponse:"stale",
      pendingOptions:[card], splitChoice:{version:"old",expires:Date.now()+10000,options:[{name:"Perfect",productId:5}]},
    });
    assert.equal(result.lastResponse,"");
    assert.equal(result.target,"household");
  }
  assert.equal(lookup.mock.callCount()+model.mock.callCount(),0);
  assert.equal(standaloneTerm("bread"),"bread");
  assert.deepEqual(parseAdd("Perfect, please add milk",[],7),parseAdd("add milk",[],7));
});

test("pizza prompts produce an actionable, private offer from the model without a cart call", async (t) => {
  const graph = builder.compile();
  const writer = t.mock.method(llm, "withStructuredOutput", () => ({invoke:async()=>({answer:"Pizza night · Serves 4. Shall I add the ingredients to your cart?",plan:{title:"Pizza",servings:"4",ingredients:[{amount:"1 jar",grocery:"pizza sauce"}],steps:["Bake."]}})}));
  const query = t.mock.method(pool, "query", () => assert.fail("unexpected lookup"));
  for (const message of ["Plan pizza night", "Nomi plan pizza tonight", "Naomi plan pizza night", "@Nomi, plan a pizza night for 4 people!"]) {
    const result = await conversationContextStorage.run({...ctx,conversationHistory:[]}, () =>
      graph.invoke({message,groupId:4,senderId:"7",lastResponse:"",pendingOptions:[card]}));
    assert.match(result.lastResponse, /pizza night/i);
    assert.match(result.lastResponse, /add the ingredients to your cart/i);
    if(message.includes("4 people")) assert.match(result.lastResponse, /Serves 4/);
    assert.equal(result.recipeOffer?.userId,7);
    assert.ok(result.recipeOffer!.groceries.includes("pizza sauce"));
    assert.ok(result.recipeOffer!.expiresAt>Date.now());
    assert.deepEqual(result.pendingOptions,[]);
  }
  assert.equal(writer.mock.callCount(),4);
});

test("the recipe request and permission to buy ingredients are separate", () => {
  for (const message of ["Add milk to the cart for this recipe","I want to make a payment","plan a night out","perfect","bread for me"])
    assert.equal(recipeTurn(message),false,message);
  for (const message of ["Nomi plan pizza tonight", "Plan pizza night but don't add anything", "Give me a recipe for pasta and add the ingredients if they are cheap"]) {
    assert.equal(recipeTurn(message),true,message);
    assert.equal(wantsRecipeIngredients(message),false,message);
  }
  for (const message of ["Add all the ingredients in the cart for making white sauce pasta","Plan pizza night and add everything","I want to make pizza, give me receipe and get all the ingridents"]) {
    assert.equal(recipeTurn(message),true,message);
    assert.equal(wantsRecipeIngredients(message),true,message);
  }
});

test("natural compound grocery requests preserve every item and common ownership", () => {
  const parsed = parseAdd(
    "Want to add breads, milks, pasta, cheese, panner, onions, tomatoes, potatoes all in common",
    [],
    7,
  );
  assert.ok(parsed && !('error' in parsed));
  assert.deepEqual(parsed?.items.map((item) => item.itemHint), [
    "bread", "milk", "pasta", "cheese", "paneer", "onions", "tomatoes", "potatoes",
  ]);
  assert.equal(parsed?.shared, true);
});

test("an active recipe survives an intervening conversational answer", () => {
  const recipe = {
    id: 41,
    senderId: "99",
    senderName: "Nomi",
    role: "assistant" as const,
    content: "Chicken sandwich recipe",
    createdAt: "",
    recipeOffer: {
      userId: 7,
      groceries: ["bread", "chicken"],
      expiresAt: Date.now() + 60_000,
    },
  };
  const context = {
    ...ctx,
    conversationHistory: [
      recipe,
      { ...recipe, id: 42, recipeOffer: undefined, content: "Yes, American cheese works." },
    ],
  } as ConversationContext;
  conversationContextStorage.run(context,()=>{
  assert.equal(recipeTurn("Perfect, add all ingredients."), true);
  assert.equal(recipeTurn("Can I put American cheese inside?"), true);});
});

test("a dietary request keeps its custom plan, and an invalid model answer cannot become an add",async(t)=>{
  const graph = builder.compile();
  const shopping = t.mock.method(pool,"query",()=>assert.fail("unexpected cart change"));
  const recipe = {title:"Vegan pizza",servings:"2",ingredients:[{grocery:"zucchini",amount:"1"}],steps:["Slice and bake."]};
  const responses = [{answer:"Vegan pizza",plan:recipe},{answer:"Vegan pizza",plan:recipe},{ingredients:[]}];
  t.mock.method(llm,"withStructuredOutput",()=>({invoke:async()=>responses.shift()}));
  const send = (message:string) => conversationContextStorage.run({...ctx,conversationHistory:[]},()=>graph.invoke({
    message,groupId:4,senderId:"7",lastResponse:"",
  }));
  const plan = await send("Plan vegan pizza night");
  assert.deepEqual(plan.recipeOffer?.groceries,["zucchini"]);
  assert.doesNotMatch(plan.lastResponse,/mozzarella/);
  const readOnly = await send("Plan vegan pizza night but don't add anything");
  assert.equal(readOnly.recipeOffer,null);
  assert.doesNotMatch(readOnly.lastResponse,/add the ingredients/);
  await assert.rejects(send("Plan vegan pizza night and add everything"));
  assert.equal(shopping.mock.callCount(),0);
});

test("thanks after a split is isolated from prior requests, checkout, and memory", async (t) => {
  const graph = builder.compile();
  const chunks: string[] = [];
  const drafts = ["Your order will be placed shortly!", "Happy to help!"];
  const writer = t.mock.method(
    llm,
    "stream",
    async function* (messages: unknown) {
      assert.doesNotMatch(
        JSON.stringify(messages),
        /Aarav|butter|place order|bread/i,
      );
      yield { content: drafts.shift() ?? "Your split is saved." };
    },
  );
  const memory = t.mock.method(MemoryAgent.prototype, "run", () =>
    assert.fail("memory should not run"),
  );
  const connect = t.mock.method(pool, "connect", () =>
    assert.fail("unexpected shopping operation"),
  );
  const send = (message: string, role: "assistant" | "user" = "assistant") =>
    conversationContextStorage.run(
      {
        ...ctx,
        group: {
          ...ctx.group,
          members: [{ id: 8, name: "Aarav Patel", role: "member" }],
        },
        conversationHistory: [
          {
            id: 30,
            senderId: "7",
            senderName: "Fenil",
            role: "user",
            content: "place order",
            createdAt: "",
          },
          {
            id: 31,
            senderId: "8",
            senderName: "Nomi",
            role,
            content: "Butter for Aarav",
            createdAt: "",
          },
        ],
      },
      () =>
        responseStreamContext.run(
          {
            onChunk: (s) => {
              chunks.push(s);
            },
          },
          () =>
            graph.invoke({
              message,
              groupId: 4,
              senderId: "7",
              lastResponse: "old answer",
              pendingOptions: [card],
              pendingAction: "confirm_order",
            }),
        ),
    );
  const result = await send("Thanks");
  assert.equal(result.lastResponse, "Happy to help!");
  assert.equal(chunks.join(""), result.lastResponse);
  assert.equal(result.pendingAction, "confirm_order");
  assert.deepEqual(result.pendingOptions, [card]);
  assert.equal(result.shareCard, null);
  assert.equal(result.cartSnapshot, null);
  assert.equal((await send("Thanks!", "user")).lastResponse, "");
  assert.equal((await send("Thanks, Aarav")).lastResponse, "");
  assert.equal((await send("Thank you guys")).lastResponse, "");
  assert.equal((await send("Aarav, bread for me")).lastResponse, "");
  assert.equal(
    (await send("Guys, milk common and butter for Riya")).lastResponse,
    "",
  );
  assert.equal(writer.mock.callCount(), 2);
  assert.equal((await send("Thanks Nomi 🙏", "user")).lastResponse, "");
  assert.equal(writer.mock.callCount(), 4);
  assert.equal(chunks.join(""), "Happy to help!");
  writer.mock.mockImplementation(async () => { throw Error("provider unavailable"); });
  for (const text of ["Perfect thanks", "Thanks Nomi"]) {
    chunks.length = 0;
    const reply = await send(text);
    assert.equal(reply.lastResponse, "");
    assert.equal(chunks.join(""), reply.lastResponse);
  }
  assert.equal(connect.mock.callCount(), 0);
  assert.equal(memory.mock.callCount(), 0);
  assert.equal(gratitudeTarget("Thanks, add bread"), undefined);
});

test("punctuation-only group replies stay silent without calling the model", async (t) => {
  const model = t.mock.method(llm, "withStructuredOutput", () =>
    assert.fail("punctuation must not call the model"),
  );
  const result = await builder.compile().invoke({
    message: "..",
    senderId: "7",
    groupId: 4,
    lastResponse: "",
  });
  assert.equal(result.lastResponse, "");
  assert.equal(result.target, "household");
  assert.equal(model.mock.callCount(), 0);
});

test("one-off allocations cannot trigger preference extraction, explicit recall still works", async (t) => {
  const memory = new MemoryAgent();
  const request = (message: string) =>
    memory.run(message, { groupId: 4, userId: 7 }, ctx);
  const extraction = t.mock.method(llm, "invoke", async () => ({
    content: JSON.stringify({
      requestType: "memory_recall",
      operations: [],
      requiresClarification: false,
      clarificationQuestion: null,
    }),
  }));
  for (const message of [
    "Bread for me\nMilk common and butter for aarav ad riya",
    "Thanks",
    "Give her half the bread this time",
  ]) {
    assert.equal((await request(message)).requestType, "none");
  }
  assert.equal(extraction.mock.callCount(), 0);
  assert.equal(
    (await request("What milk do I prefer?")).requestType,
    "memory_recall",
  );
  assert.equal(extraction.mock.callCount(), 1);
});
test("only present-turn cards go to the writer, without catalog rows or URLs", () => {
  const facts = formatCatalogResponse([{ ...card, status: "success" }]);
  const payload = turnOutcome(
    "shopping",
    "bread https://example.com/private",
    facts,
    [
      card,
      { ...card, sourceMessageId: 31 },
      { ...card, groupId: 2 },
      { ...card, requestedByUserId: 5 },
    ],
    ctx,
  );
  assert.equal(payload.cards?.length, 1);
  assert.equal(payload.result, "");
  assert.doesNotMatch(JSON.stringify(payload), /private|Honey Wheat|4\.00/);
});
test("graph generates exactly one answer and streams provider chunks before completion", async (t) => {
  const chunks: string[] = [];
  const search = t.mock.method(pool, "query", async () => ({
    rows: card.products,
  }));
  const model = t.mock.method(llm, "stream", async function* () {
    yield { content: "<think>private" };
    yield { content: "</think>Which loaf " };
    assert.deepEqual(chunks, ["Which loaf "]);
    yield { content: [{ type: "text", text: "looks good to you?" }] };
  });
  const graph = builder.compile();
  const result = await conversationContextStorage.run(ctx, () =>
    responseStreamContext.run(
      {
        onChunk: (c) => {
          chunks.push(c);
        },
      },
      () =>
        graph.invoke({
          message: "bread",
          senderId: "7",
          groupId: 4,
          lastResponse: "",
        }),
    ),
  );
  assert.equal(model.mock.callCount(), 1);
  assert.equal(search.mock.callCount(), 1);
  assert.equal(chunks.length, 2);
  assert.equal(result.lastResponse, "Which loaf looks good to you?");
  assert.equal(chunks.join(""), result.lastResponse);
  assert.deepEqual(result.pendingOptions[0].products, card.products);
});
test("cart changes use generated language, never re-run actions on provider failure", async () => {
  const result = "Added 2 × Milk.";
  const chunks: string[] = [];
  const reply = await streamOutcome(
    { kind: "shopping", result },
    (s) => {
      chunks.push(s);
    },
    async (_, send) => {
      await send?.("You've got ");
      await send?.("2 milks in the cart.");
      return "You've got 2 milks in the cart.";
    },
  );
  assert.equal(reply, chunks.join(""));
  assert.notEqual(reply, result);
  let calls = 0;
  assert.equal(
    await streamOutcome({ kind: "shopping", result }, undefined, async () => {
      calls++;
      throw Error("offline");
    }),
    result,
  );
  assert.equal(calls, 1);
});
test("unverified financial amounts cannot leak through the response stream", async () => {
  const result = "Who will pay the full $59.99?";
  const chunks: string[] = [];
  const reply = await streamOutcome(
    { kind: "checkout", result },
    (s) => {
      chunks.push(s);
    },
    async (_, send) => {
      await send?.("I charged $100.");
      return "I charged $100.";
    },
  );
  assert.equal(reply, result);
  assert.equal(chunks.join(""), result);
  assert.ok(chunks.length > 1);
});
test("payment summaries retain exact debts and generated wording", async () => {
  const result = "Jainam paid $59.99.\n\nFenil owes Jainam $10.00.";
  const chunks: string[] = [];
  const reply = await streamOutcome(
    { kind: "notice", result },
    (s) => {
      chunks.push(s);
    },
    async () => "Here’s how the group split worked out.",
  );
  assert.ok(reply.endsWith(result));
  assert.equal(chunks.join(""), reply);
  assert.ok(reply.startsWith("Here’s"));
});
test("empty household results remain silent and require no LLM call", async () => {
  let count = 0;
  assert.equal(
    await streamOutcome(
      { kind: "shopping", result: "" },
      undefined,
      async () => {
        count++;
        return "ignored";
      },
    ),
    "",
  );
  assert.equal(count, 0);
});

test("a payment notice keeps the approval question even if the model claims a split", async () => {
  const result =
    "Order #42 · Jainam paid $59.99. No expense recorded yet.\n\nJainam, should I add this to Expenses?";
  const chunks: string[] = [];
  const reply = await streamOutcome(
    { kind: "notice", result },
    (chunk) => {
      chunks.push(chunk);
    },
    async () => "I've posted everyone's expenses.",
  );
  assert.equal(reply, result);
  assert.equal(chunks.join(""), result);
});

test("clear result cannot stream a second confirmation prompt", async () => {
  const chunks: string[] = [];
  const result = "Cleared the entire group cart. It is empty.";
  const response = await streamOutcome(
    { kind: "clear", result },
    (text) => {
      chunks.push(text);
    },
    async () => "Are you sure you want to clear the cart?",
  );
  assert.equal(response, result);
  assert.equal(chunks.join(""), result);
});

test("Common grocery lists reach catalog and LLM without household classification", async (t) => {
  t.mock.method(pool, "query", async (sql: string) => ({
    rows: sql.includes("nomi_product_picks")
      ? []
      : [...card.products, { ...card.products[0], id: 6 }],
  }));
  const model = t.mock.method(llm, "stream", async function* () {
    yield { content: "Which ones should everyone share?" };
  });
  const result = await conversationContextStorage.run(ctx, () =>
    builder.compile().invoke({
      message: "Common:\nBread,\n2 of Milk",
      senderId: "7",
      groupId: 4,
      lastResponse: "",
    }),
  );
  assert.equal(model.mock.callCount(), 1);
  assert.equal(result.lastResponse, "Which ones should everyone share?");
  assert.deepEqual(
    result.pendingOptions.map((o) => [o.itemHint, o.quantity, o.shared]),
    [
      ["bread", 1, true],
      ["milk", 2, true],
    ],
  );
});

test("natural all-in-common lists enter the catalog workflow", async (t) => {
  t.mock.method(pool, "query", async (sql: string) => ({
    rows: sql.includes("nomi_product_picks")
      ? []
      : [{ ...card.products[0], id: 10 }, { ...card.products[0], id: 11 }],
  }));
  t.mock.method(llm, "stream", async function* () {
    yield { content: "Choose the products you want." };
  });
  const result = await conversationContextStorage.run(
    { ...ctx, conversationHistory: [] },
    () => builder.compile().invoke({
      message: "Want to add breads, milks, pasta, cheese, panner, onions, tomatoes, potatoes all in common",
      senderId: "7",
      groupId: 4,
      lastResponse: "",
    }),
  );
  assert.equal(result.pendingOptions.length, 8);
  assert.ok(result.pendingOptions.every((option) => option.shared === true));
  assert.ok(result.pendingOptions.some((option) => option.itemHint === "paneer"));
});

test("cooking advice streams the model answer without invoking shopping tools", async (t) => {
  const { SupervisorAgent } =
    await import("../src/agents/supervisor/supervisorAgent");
  const tools = t.mock.method(llm, "bindTools", () => {
    throw Error("Unexpected tool request");
  });
  const answer = "For two servings, crumble 200 g of paneer.";
  t.mock.method(llm, "stream", async function* () {
    yield { content: answer };
  });
  const chunks: string[] = [];
  const result = await new SupervisorAgent().run(
    "Show me a paneer recipe",
    [],
    { userId: 7, groupId: 4 },
    { ...ctx, conversationHistory: [] },
    (chunk) => {
      chunks.push(chunk);
    },
  );
  assert.equal(tools.mock.callCount(), 0);
  assert.equal(result.response, answer);
  assert.equal(chunks.join(""), answer);
});

import { classifyGroceryIntent } from "../src/agents/grocery/intent/groceryIntentClassifier";
import { referencesChoices } from "../src/lib/graph/productChoices";
import { browseTerm } from "../src/services/shopping-intent";

const previous = ["ginger garlic paste", "laxmi peanut laddu"].map(
  (itemHint, itemIndex) => ({
    ...card,
    itemHint,
    itemIndex,
    sourceMessageId: 31,
    purpose: "purchase" as const,
    expiresAt: new Date(Date.now() + 60000).toISOString(),
  }),
);
test("new availability questions replace pending options, including on a miss, without touching the cart", async (t) => {
  const search = t.mock.method(
    pool,
    "query",
    async (sql: string, args: string[]) => {
      assert.match(sql, /FROM public.products/);
      return {
        rows:
          args[0] === "soan papdi"
            ? [1, 2, 3].map((id) => ({
                id,
                name: "Soan Papdi",
                price_cents: 349,
              }))
            : [],
      };
    },
  );
  const cart = t.mock.method(pool, "connect", async () => {
    throw Error("unexpected cart access");
  });
  t.mock.method(
    llm,
    "stream",
    async function* (messages: { content: string }[]) {
      assert.doesNotMatch(messages[1].content, /ginger|laddu|butter|rice/i);
      yield {
        content: JSON.parse(messages[1].content).cards.length
          ? "Which Soan Papdi would you like?"
          : "No matches.",
      };
    },
  );
  const graph = builder.compile();
  const ask = (message: string) =>
    conversationContextStorage.run(
      {
        ...ctx,
        conversationHistory: [
          {
            id: 31,
            senderId: "7",
            role: "user",
            senderName: "Fenil",
            createdAt: "",
            content: "add butter and rice",
          },
        ],
      },
      () =>
        graph.invoke({
          message,
          senderId: "7",
          groupId: 4,
          pendingOptions: previous,
          lastResponse: "Added butter and rice.",
        }),
    );
  const match = await ask("Bro do you have Soan Papdi?");
  assert.deepEqual(
    match.pendingOptions.map((g) => [
      g.itemHint,
      g.products.length,
      g.sourceMessageId,
    ]),
    [["soan papdi", 3, 32]],
  );
  assert.equal(match.lastResponse, "Which Soan Papdi would you like?");
  const miss = await ask("Hey Nomi, do you carry missing sweets?");
  assert.deepEqual(miss.pendingOptions, []);
  assert.equal(miss.lastResponse, "No matches.");
  // A catalog miss performs one additional typo-tolerant word search.
  assert.equal(search.mock.callCount(), 3);
  assert.equal(cart.mock.callCount(), 0);
  assert.equal(browseTerm("Do you have milk in my cart?"), null);
  assert.equal(browseTerm("Do you have a recipe for paneer?"), null);
  assert.equal(referencesChoices("the second one", match.pendingOptions), true);
  assert.equal(
    referencesChoices("Bro do you have Soan Papdi?", previous),
    false,
  );
});

test("grocery extraction cannot replay invented products from an unrelated turn", async (t) => {
  const model = t.mock.method(
    llm,
    "invoke",
    async (messages: { content: string }[]) => {
      assert.doesNotMatch(messages[1].content, /ginger|laddu|butter|rice/i);
      return {
        content: JSON.stringify({
          operations: [
            {
              intent: "add_item",
              request: "add butter",
              itemHint: "butter",
              quantity: 1,
              allowPersonalization: false,
            },
          ],
          requiresClarification: false,
          clarificationQuestion: null,
        }),
      };
    },
  );
  const result = await classifyGroceryIntent(
    "Any chance you stock saffron?",
    previous,
    {
      ...ctx,
      conversationHistory: [
        {
          id: 31,
          senderId: "7",
          role: "user",
          senderName: "Fenil",
          createdAt: "",
          content: "add butter and rice",
        },
      ],
    },
  );
  assert.ok(model.mock.callCount());
  assert.deepEqual(result.operations, []);
});

import { streamCardCaption } from "../src/lib/langchain/cardCaption";
import { cartShares, orderShares } from "../src/services/share-card";
const basket = {
  cartId: 1,
  members: [
    { id: 1, name: "Fenil Kadhiwala" },
    { id: 2, name: "Nabhi Shah" },
  ],
  lines: [
    {
      id: 1,
      owner: 1,
      productId: 5,
      name: "Large Eggs",
      quantity: 2,
      unit: 429,
      shared: true,
    },
  ],
};
test("invented cart products never reach the stream, even when the first draft hallucinates", async () => {
  const chunks: string[] = [];
  let calls = 0;
  const result = await streamCardCaption(
    { kind: "cart", lines: basket.lines },
    (s) => {
      chunks.push(s);
    },
    async (messages, emit) => {
      assert.equal(emit, undefined);
      assert.match(JSON.stringify(messages), /Large Eggs/);
      return ++calls === 1
        ? "Here are the apples in your cart."
        : "Here’s your current cart.";
    },
  );
  assert.equal(result, "Here’s your current cart.");
  assert.equal(chunks.join(""), result);
  assert.equal(calls, 2);
});
test("cart split captions come from the model and never append a receipt", async () => {
  const card = cartShares(basket);
  const replies = [
    "Each person's share remains as shown, with no new costs added.",
    "Your order is ready to split.",
    "Here’s the updated split.",
  ];
  assert.equal(
    await streamCardCaption(card, undefined, async () => replies.shift()!),
    "$8.58",
  );
  for (const text of [
    "Here’s the updated split.",
    "Take a look at your revised shares.",
  ]) {
    assert.equal(
      await streamCardCaption(card, undefined, async () => text),
      text,
    );
  }
  assert.deepEqual(
    card.shares.map((m) => m.cents),
    [429, 429],
  );
});
test("only a payer question can accompany a proposed expense, never a false posting", async () => {
  const card = orderShares({
    id: 6,
    basket,
    fee: 0,
    payer: 1,
    status: "paid",
    created: "",
    received: [],
    expensePosted: false,
  });
  const chunks: string[] = [];
  assert.equal(
    await streamCardCaption(
      card,
      (s) => {
        chunks.push(s);
      },
      async () => "I've posted the expenses.",
    ),
    "$8.58",
  );
  assert.deepEqual(chunks, []);
  assert.equal(
    await streamCardCaption(
      card,
      undefined,
      async () => "Would you like me to add this split to Expenses?",
    ),
    "Fenil Kadhiwala, would you like me to add this split to Expenses?",
  );
  assert.equal(card.kind, "proposal");
});

test("chat edits existing cart lines by brand or product without losing splits", async (t) => {
  const lines = [
    "Sara Lee Artesano Bread 20 oz loaf",
    "Deep Ginger Garlic Paste 25.5 oz",
    "Silk Almond Milk Original 1/2 gal",
    "Red Onions 2 lb bag",
    "Tomato Roma per lb",
  ].map((name, i) => ({
    id: i + 1,
    name,
    owner: 7,
    shared: i === 0,
    memberIds: i === 0 ? [7, 8] : null,
    unit: [429, 699, 399, 399, 197][i],
    quantity: [2, 2, 1, 2, 1][i],
  }));
  let writes = 0;
  t.mock.method(pool, "connect", async () => ({
    release() {},
    async query(sql: string, args: number[] = []) {
      if (sql.includes("FROM public.household_group_members"))
        return {
          rows: [
            { id: 7, name: "Fenil" },
            { id: 8, name: "Alice" },
          ],
        };
      if (sql.includes("FROM public.carts WHERE"))
        return { rows: [{ id: 10 }] };
      if (sql.includes("FROM public.cart_items i JOIN"))
        return { rows: structuredClone(lines) };
      if (sql.startsWith("UPDATE public.cart_items SET quantity")) {
        writes++;
        lines.find((l) => l.id === args[0])!.quantity = args[2];
      }
      if (sql.startsWith("DELETE FROM public.cart_items")) {
        writes++;
        lines.splice(
          lines.findIndex((l) => l.id === args[0]),
          1,
        );
      }
      return { rows: [] };
    },
  }));
  const graph = builder.compile();
  const send = (message: string) =>
    conversationContextStorage.run(ctx, () =>
      graph.invoke({ message, senderId: "7", groupId: 4, lastResponse: "" }),
    );
  const bread = await send("Add two more Sara lee");
  assert.equal(bread.cartSnapshot?.lines[0].quantity, 4);
  assert.deepEqual(bread.cartSnapshot?.lines[0].memberIds, [7, 8]);
  const milk = await send("Remove milk from the cart");
  assert.equal(milk.cartSnapshot?.lines.length, 4);
  assert.equal(
    milk.cartSnapshot?.lines.reduce((sum, l) => sum + l.quantity * l.unit, 0),
    4109,
  );
  await send("Set onions to 5");
  await send("Remove two onions from the cart");
  assert.equal(lines[2].quantity, 3);
  await send("Reduce onions by 4");
  await send("Remove milk from the cart");
  lines.push({ ...lines[0], id: 9, name: "Another bread" });
  assert.match((await send("Remove bread")).lastResponse, /Several/);
  assert.equal(writes, 4);
});
