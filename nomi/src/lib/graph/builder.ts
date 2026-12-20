import { cartEdit, cartEditNode } from "./nodes/CartEditNode";
import { replyNode } from "./nodes/ReplyNode";
import { checkoutNode } from "./nodes/CheckoutNode";
import { gratitudeNode, gratitudeTarget } from "./nodes/GratitudeNode";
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
import {
  addressesHousemate,
  targetClassifierNode,
} from "./nodes/TargetClassifierNode";
import { GraphState } from "./state";

import { supervisorNode } from "./nodes/SupervisorNode";

import { memoryNode } from "./nodes/MemoryNode";

export const builder = new StateGraph(GraphState)

  .addNode("cart_edit", cartEditNode)
  .addEdge("cart_edit", END)
  .addNode("reply", replyNode)
  .addEdge("reply", END)
  .addNode("gratitude", gratitudeNode)
  .addEdge("gratitude", END)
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
  .addConditionalEdges(START, ({ message }) => {
    if (gratitudeTarget(message)) return "gratitude";
    if (addressesHousemate(message)) return "classify_target";
    if (productLinks(message).length) return "links";
    if (checkoutCommand(message)) return "checkout";
    if (
      !clearCartRequest(message) &&
      !commonRemoval(message) &&
      cartEdit(message)
    )
      return "cart_edit";
    if (groceryList(message)) return "catalog_term";
    if (
      clearCartRequest(message) ||
      commonRemoval(message) ||
      freshAdd(message)
    )
      return "command";
    if (browseTerm(message) || standaloneTerm(message)) return "catalog_term";
    return "classify_target";
  })
  .addEdge("links", "reply")
  .addConditionalEdges("classify_target", (state) =>
    state.target === "household" || state.lastResponse ? END : "memory",
  )

  .addEdge("memory", "supervisor")

  .addEdge("supervisor", END);
