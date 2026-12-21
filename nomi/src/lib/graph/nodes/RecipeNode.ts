import { z } from "zod";
import { llm } from "../../langchain/chat";
import { getResponseStreamCallback } from "../../langchain/responseStreamContext";
import { getConversationContext, requireConversationContext } from "../../memory/conversationContext";
import { lookupCatalogTerm } from "@/src/repositories/product.repository";
import { addRecipeProducts, ShoppingError } from "@/src/services/order.service";
import {
  cookingQuestion, excludesRecipeShopping, mealRequest, mealText,
  recipeQuestion, requestsIngredientShopping, termKey, wantsRecipeIngredients,
} from "@/src/services/shopping-intent";
import { createAgentContext } from "@/src/types/agentContext";
import type { State, PendingProductGroup, PendingProduct } from "../state";

const lifetime = 15 * 60_000;
const grocery = z.string().trim().min(1).max(80);
const planSchema = z.object({
  title: z.string().min(1).max(100),
  servings: z.string().min(1).max(40),
  ingredients: z.array(z.object({ grocery, amount: z.string().min(1).max(60) })).min(1).max(8),
  steps: z.array(z.string().min(1).max(300)).min(1).max(12),
});

// Bare confirmations only refer to the immediately preceding turn. A button
// sends a quoted message ID, so concurrent group chat cannot change its target.
function referencedPlan() {
  const ctx = getConversationContext();
  const quote = ctx?.currentQuote;
  const message = quote
    ? ctx?.conversationHistory?.find((m) => String(m.id) === quote.id)
    : ctx?.conversationHistory?.at(-1);
  return message?.role === "assistant" && message.recipeOffer ? message : undefined;
}

function acceptance(text: string) {
  return /^(?:(?:yes|yep|yeah|sure|ok|okay|go ahead)[, ]+)?(?:please )?(?:add|get|put|buy) (?:everything|all(?: of them)?|(?:all )?(?:the |these |those )?(?:ingredients|groceries)|them(?: all)?|these|it|this|that)(?: (?:in|to|into) (?:my |the |our )?cart)?(?: for (?:me|everyone|all)| as common)?$/.test(text)
    || /^(?:yes|yep|yeah|sure|go ahead)(?:,? please)?$/.test(text);
}

function planReply(text: string) {
  if (acceptance(text)) return "accept";
  if (/^(?:no|nope|no thanks|not now|no thank you|don['’]?t add (?:anything|them))$/.test(text)) return "decline";
  if (/^(?:yes|yep|sure|go ahead|add (?:them|all|everything|the ingredients))\b.*\b(?:except|without|if|but|unless|skip|only|instead|not|don['’]?t)\b/.test(text)) return "conditional";
}

export function recipeTurn(message: string) {
  const text = mealText(message);
  if (referencedPlan() && planReply(text)) return true;
  // A stale button must not search for a product named "ingredients".
  if (acceptance(text) && /\bingredients\b/.test(text)) return true;
  return mealRequest(message) || cookingQuestion(message) ||
    (recipeQuestion(message) && (requestsIngredientShopping(message) || excludesRecipeShopping(message)));
}

async function makePlan(message: string, members: number) {
  // A simple pizza night can use the staple foods in our catalog even if
  // the model is unavailable. Customized requests need their own recipe.
  const match = mealText(message).match(
    /^(?:let['’]?s )?(?:plan |make |cook )?(?:a |our )?pizza(?: night)?(?: (?:for )?tonight)?(?: for ([1-9]\d?)(?: people)?)?(?:[ ,]+(?:and )?add (?:everything|all|(?:all )?(?:the )?ingredients)(?: to (?:the |my )?cart)?)?$/,
  );
  if (match) {
    const n = Number(match[1]) || Math.max(1, members);
    return {
      title: "Veggie naan pizza night",
      servings: "Serves " + n + " · 20 minutes",
      ingredients: [
        { grocery: "tandoori naan", amount: String(n) },
        { grocery: "pizza sauce", amount: 2 * n + " tbsp" },
        { grocery: "shredded mozzarella", amount: 50 * n + " g" },
        { grocery: "green bell pepper", amount: 30 * n + " g" },
        { grocery: "red onions", amount: 20 * n + " g" },
      ],
      steps: [
        "Preheat the oven to 425°F (220°C). Thinly slice the pepper and onion.",
        "Lay the naan on a sheet pan. Spread the sauce, then top with cheese and vegetables.",
        "Bake for 8–10 minutes until the cheese bubbles and the edges are crisp. Slice and serve.",
      ],
    };
  }
  const result = await llm.withStructuredOutput(planSchema).invoke([
    { role: "system", content:
      "Create one practical recipe for the requested meal. Respect dietary restrictions and requested servings. Use concise English grocery search terms without measurements, brands or utensils. Put measurements in amount. Write steps in the user's language. Never claim to shop or add products." },
    { role: "user", content: message },
  ], { signal: AbortSignal.timeout(10000) });
  return planSchema.parse(result);
}

async function shopIngredients(state: State, groceries: string[], offerId?: number) {
  const { currentMessageId } = requireConversationContext();
  const ctx = createAgentContext(state.groupId, Number(state.senderId));
  const shared = /\b(?:for (?:everyone|all)|as common)\b/i.test(state.message) || undefined;
  const pendingOptions: PendingProductGroup[] = [];
  const matches = new Map<number, PendingProduct>();
  const missing: string[] = [];
  const terms = [...new Set(groceries.map(termKey))];
  const results = await Promise.all(terms.map((term) => lookupCatalogTerm(term)));
  for (const [itemIndex, products] of results.entries()) {
    const itemHint = terms[itemIndex];
    if (!products.length) missing.push(itemHint);
    else if (products.length === 1) matches.set(products[0].id, products[0]);
    else pendingOptions.push({
      itemIndex, itemHint, products, quantity: 1, shared, purpose: "purchase",
      sourceMessageId: currentMessageId, requestedByUserId: ctx.userId, groupId: ctx.groupId,
      createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + lifetime).toISOString(),
    });
  }
  const exact = [...matches.values()];
  await addRecipeProducts(ctx, exact, offerId, shared);
  const notices: string[] = [];
  if (exact.length) notices.push("Added one pack each of " + exact.map(p => [p.brand, p.name].filter(Boolean).join(" ")).join(", ") + ". Check pack sizes in Cart.");
  if (pendingOptions.length) notices.push("Choose a product below for each remaining ingredient.");
  if (missing.length) notices.push("I couldn’t find an exact match for " + missing.join(", ") + ".");
  return { pendingOptions, text: notices.join("\n\n") };
}

export async function recipeNode(state: State): Promise<Partial<State>> {
  const { currentUser, group } = requireConversationContext();
  if (currentUser.id !== Number(state.senderId) || group.id !== state.groupId)
    throw Error("Wrong recipe context");
  const text = mealText(state.message);
  const prior = referencedPlan();
  const offer = prior?.recipeOffer;
  const lines: string[] = [];
  let recipeOffer: State["recipeOffer"] = null;
  let pendingOptions: PendingProductGroup[] = [];
  let groceries: string[] = [];
  let offerId: number | undefined;
  const reply = planReply(text);
  if (reply === "accept") {
    if (offer && offer.userId === currentUser.id && offer.expiresAt > Date.now() && prior) {
      groceries = offer.groceries;
      offerId = prior.id;
    } else {
      lines.push("Which dish would you like to make? Ask me to plan it and I’ll offer to add its ingredients.");
    }
  } else if (prior && reply === "decline") {
    return { lastResponse: "", recipeOffer, pendingOptions };
  } else if (prior && reply === "conditional") {
    lines.push("I left the cart unchanged. Tell me which ingredients to add by name.");
  } else {
    try {
      const plan = await makePlan(state.message, group.members.length);
      lines.push("**" + plan.title + "** · " + plan.servings,
        "**Ingredients**\n" + plan.ingredients.map(i => "- " + i.amount + " " + i.grocery).join("\n"),
        "**Method**\n" + plan.steps.map((step, index) => (index + 1) + ". " + step).join("\n"));
      const items = plan.ingredients.map(i => i.grocery);
      if (wantsRecipeIngredients(state.message)) groceries = items;
      else if (!excludesRecipeShopping(state.message)) {
        recipeOffer = { userId: currentUser.id, groceries: items, expiresAt: Date.now() + lifetime };
        lines.push("Want me to add the ingredients to your cart? Reply **yes** for one pack per match. I’ll ask you to choose when there’s more than one option.");
      }
    } catch (error) {
      console.warn("Recipe planning failed", error instanceof Error ? error.name : "unknown");
      lines.push("I couldn’t prepare that recipe just now. Your cart hasn’t changed. Try again or send me the ingredients.");
    }
  }
  if (groceries.length) {
    try {
      const result = await shopIngredients(state, groceries, offerId);
      pendingOptions = result.pendingOptions;
      lines.push(result.text);
    } catch (error) {
      if (!(error instanceof ShoppingError)) throw error;
      lines.push(error.message);
    }
  }
  const lastResponse = lines.join("\n\n");
  await getResponseStreamCallback()?.(lastResponse);
  return { lastResponse, recipeOffer, pendingOptions };
}
