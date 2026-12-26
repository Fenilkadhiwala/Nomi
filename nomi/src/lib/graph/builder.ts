import { isEditConfirmation, resumeEdit, cartEdit, cartEditNode } from "./nodes/CartEditNode";
import { replyNode } from "./nodes/ReplyNode";
import { checkoutNode, splitSelection } from "./nodes/CheckoutNode";
import { gratitudeNode, gratitudeTarget } from "./nodes/GratitudeNode";
import { shoppingCommandNode } from "./nodes/ShoppingCommandNode";
import { recipeNode, recipeTurn } from "./nodes/RecipeNode";
import {
  consentRequest,groceryList,
  browseTerm,
  freshAdd,
  clearCartRequest,
  commonRemoval,
  checkoutCommand,
} from "@/src/services/shopping-intent";
import { StateGraph, START, END } from "@langchain/langgraph";

import { catalogTermNode } from "./nodes/CatalogTermNode";
import { isAcknowledgement, standaloneTerm } from "./productChoices";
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
  .addNode("resolve_split", async (state) => ({
    ...(await checkoutNode(state)),
    splitChoice: null,
  }))
  .addConditionalEdges("resolve_split", (s) =>
    s.shareCard && !s.clarification ? "reply" : END,
  )
  .addNode("acknowledge", () => ({ lastResponse: "", target: "household" as const }))
  .addEdge("acknowledge", END)
  .addNode("new_turn", () => ({ splitChoice: null }))
  .addConditionalEdges(START, (s) =>
    !s.repeat && !addressesHousemate(s.message) && resumeEdit(s) ? "cart_edit" :
    isAcknowledgement(s.message) ? "acknowledge" :
    !s.repeat && splitSelection(s) ? "resolve_split" : "new_turn",
  )

  .addNode("cart_edit", cartEditNode)
  .addNode("recipe", recipeNode)
  .addEdge("recipe", END)
  .addEdge("cart_edit", END)
  .addNode("reply", replyNode)
  .addEdge("reply", END)
  .addNode("gratitude", gratitudeNode)
  .addEdge("gratitude", END)
  .addNode("memory", memoryNode)
  .addNode("checkout", checkoutNode)
  .addConditionalEdges("checkout", (s) =>
    s.clarification ? END : s.lastResponse ? "reply" : "classify_target",
  )
  .addNode("command", shoppingCommandNode)
  .addConditionalEdges("command", (s) =>
    s.clarification ? END : s.lastResponse ? "reply" : "classify_target",
  )

  .addNode("supervisor", supervisorNode)

  .addNode("classify_target", targetClassifierNode)
  .addNode("links", productLinksNode)
  .addNode("catalog_term", catalogTermNode)
  .addConditionalEdges("catalog_term", (state) =>
    state.lastResponse ? "reply" : "classify_target",
  )
  .addConditionalEdges("new_turn", ({ message, repeat, cartMemory }) => {
    if (repeat) return "command";
    if (gratitudeTarget(message)) return "gratitude";
    if (addressesHousemate(message)) return "classify_target";
    if (productLinks(message).length) return "links";
    if (
      !clearCartRequest(message) &&
      !commonRemoval(message) &&
      cartEdit(message)
    )
      return "cart_edit";
    if (recipeTurn(message)) return "recipe";
    // A consumed or unrelated cart confirmation must never start another tool call.
    if (cartMemory && isEditConfirmation(message)) return "acknowledge";
    // Natural grocery additions can contain words such as “common” and
    // “for”, which the split parser also understands. Resolve additions first
    // so they stay scoped to the new items instead of becoming cart edits.
    if (freshAdd(message) && !cartEdit(message)) return "command";
    if (consentRequest(message)) return "command";
    if (checkoutCommand(message)) return "checkout";
    if (groceryList(message)) return "catalog_term";
    if (clearCartRequest(message) || commonRemoval(message))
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
