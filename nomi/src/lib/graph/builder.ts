import { replyNode } from "./nodes/ReplyNode";
import { checkoutNode } from "./nodes/CheckoutNode";
import { shoppingCommandNode } from "./nodes/ShoppingCommandNode";
import {
  groceryList,
  browseTerm,
  freshAdd,
  clearCartRequest,
  commonRemoval,
  checkoutCommand,
} from "@/src/services/shopping-intent";
import { StateGraph, START, END } from "@langchain/langgraph";

import { catalogTermNode } from "./nodes/CatalogTermNode";
import { standaloneTerm } from "./productChoices";
import { productLinks } from "@/src/services/product-links";
import { productLinksNode } from "./nodes/ProductLinksNode";
import { targetClassifierNode } from "./nodes/TargetClassifierNode";
import { GraphState } from "./state";

import { supervisorNode } from "./nodes/SupervisorNode";

import { memoryNode } from "./nodes/MemoryNode";

export const builder = new StateGraph(GraphState)

  .addNode("reply", replyNode)
  .addEdge("reply", END)
  .addNode("memory", memoryNode)
  .addNode("checkout", checkoutNode)
  .addConditionalEdges("checkout", (s) =>
    s.lastResponse ? "reply" : "classify_target",
  )
  .addNode("command", shoppingCommandNode)
  .addConditionalEdges("command", (s) =>
    s.lastResponse ? "reply" : "classify_target",
  )

  .addNode("supervisor", supervisorNode)

  .addNode("classify_target", targetClassifierNode)
  .addNode("links", productLinksNode)
  .addNode("catalog_term", catalogTermNode)
  .addConditionalEdges("catalog_term", (state) =>
    state.lastResponse ? "reply" : "classify_target",
  )
  .addConditionalEdges(START, (state) =>
    productLinks(state.message).length
      ? "links"
      : checkoutCommand(state.message)
        ? "checkout"
        : groceryList(state.message)
          ? "catalog_term"
          : clearCartRequest(state.message) ||
              commonRemoval(state.message) ||
              freshAdd(state.message)
            ? "command"
            : browseTerm(state.message) || standaloneTerm(state.message)
              ? "catalog_term"
              : "classify_target",
  )
  .addEdge("links", "reply")
  .addConditionalEdges("classify_target", (state) =>
    state.target === "household" ? END : "memory",
  )

  .addEdge("memory", "supervisor")

  .addEdge("supervisor", END);
