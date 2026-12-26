import type { Member } from "./expense.service";
import { near } from "./matching";

const aliases = new Map([
  ["milks", "milk"],
  ["breads", "bread"],
  ["panner", "paneer"],
  ["panir", "paneer"],
  ["sizwan", "schezwan"],
  ["schezwan", "schezwan"],
  ["chuteny", "chutney"],
  ["egg", "eggs"],
  ["onion", "onions"],
  ["banana", "bananas"],
]);
export function termKey(input: string) {
  const text = input.trim().toLowerCase().replace(/\s+/g, " ");
  return aliases.get(text) ?? text;
}

export function commandText(message: string) {
  return message
    .toLowerCase()
    .trim()
    .replace(/^@?nomi[,\s]+/, "")
    .replace(/^(?:perfect|great|awesome)[, ]+(?=(?:please )?add )/, "")
    .replace(/^please\s+/, "")
    .replace(/[.!]+$/, "")
    .replace(/,? please$/, "")
    .trim();
}
// Availability questions are read-only, even when previous turns have open choices.
export function availabilityTerm(message: string) {
  const text = commandText(message)
    .replace(/^(?:hey|hi|hello|bro|dude)[,\s]+/, "")
    .replace(/^@?nomi[,\s]+/, "")
    .replace(/[?!.]+$/, "")
    .trim();
  const match =
    text.match(
      /^(?:do you (?:have|carry|sell|stock)|have you got|can i see) (.+)$/,
    ) ?? text.match(/^(?:is|are) (.+) (?:available|in stock)$/);
  if (!match) return null;
  const term = match[1]
    .replace(/^(?:any|some|a|an|the) /, "")
    .replace(/ (?:available|in stock)$/, "")
    .trim();
  if (
    !/^[\p{L}\d][\p{L}\d% &'’.-]{0,99}$/u.test(term) ||
    /\b(?:add|remove|clear|buy|order|orders|cart|basket|payment|expenses?|and|or|then|if|not|recipes?|recepies?|ingredients?|ideas?|meal|advice|recommendations?|suggestions?|tips|history|preferences?|memories|memory|account|information|saved|favorite|my|our|usual|it|that|them|those|these|this|options|anything|something)\b/.test(
      term,
    )
  )
    return null;
  return termKey(term);
}

export function browseTerm(message: string) {
  const inquiry = availabilityTerm(message);
  if (inquiry) return inquiry;
  const match = commandText(message)
    .replace(/\?$/, "")
    .match(
      /^(?:show(?: me)?|browse|find)(?: options for)? ([a-z0-9% -]{2,80}?)(?: options)?$/,
    );
  if (
    !match ||
    /\b(recipes?|recepies?|ingredients?|ideas?|meals?|substitutes?|cart|orders?|expenses?|my|balance|us|our|history|common|and|the)\b/.test(
      match[1],
    )
  )
    return null;
  return termKey(match[1]);
}
export function placeOrder(message: string) {
  return /^(?:place|confirm) (?:(?:the|my|our|this) )?order(?: now)?$/.test(
    commandText(message),
  );
}
// Only the original, explicit whole-cart instruction authorizes a bulk delete.
export function clearCartRequest(message: string) {
  const t = commandText(message)
    .replace(/\s+/g, " ")
    .replace(/^(?:yes|yeah|ok|okay)[, ]+/, "")
    .replace(/^(?:can|could|would) you (.+?)\??$/, "$1")
    .replace(/^please /, "");
  return /^(?:clear|empty|remove|delete) (?:(?:everything|all(?: (?:the )?items)?) (?:in|from|out of) )?(?:my |our |the |this )?(?:whole |entire |full )?(?:group |shared )?(?:cart|basket)$/.test(
    t,
  );
}

export function commonRemoval(message: string) {
  const match = commandText(message).match(
    /^(?:remove|delete) (?:the )?(?:common|shared) (.+?)(?: from (?:the |our |my )?(?:group )?cart)?$/,
  );
  if (
    !match ||
    /\b(?:all|and|or|except|if|unless|only|not|one|two|three)\b|[?,;:]|^\d/.test(
      match[1],
    )
  )
    return null;
  return termKey(match[1]);
}

export function mealText(message: string) {
  return commandText(message)
    .replace(/^(?:hey|hi)[, ]+/, "")
    .replace(/^@?na?omi[, ]+/, "")
    .replace(/^(?:(?:can|could|would) you |please |help (?:me|us) )+/, "")
    .replace(/\s+/g, " ").replace(/[?!.]+$/, "");
}

export function mealRequest(message: string) {
  const text = mealText(message);
  if (/\b(?:remember|forget|split|pay|payment|reservation|refund|remove|instead|clear|my usual|expense|change|list)\b/.test(text)) return false;
  return /^(?:let['’]?s )?(?:plan (?:us |me )?(?:a |an |our )?(?:[\p{L}-]+ ){0,5}(?:pizza|dinner|lunch|breakfast|brunch|tacos?|pasta|burgers?|meals?)|(?:make |prepare |cook )?(?:a )?pizza (?:night|tonight))\b/u.test(text) ||
    /^(?:i|we) (?:want|plan|need|would like) to (?:cook|make|prepare) (?!.*\b(?:order|common|shared|personal)\b)/.test(text) ||
    /^(?:add|get|buy|find|put|pick up|shop for) (?:all )?(?:the )?(?:[\p{L}-]+ ){0,4}ingr[a-z]{4,12}\b.*(?:\bfor |\bto (?:make|cook) )/u.test(text);
}

export function cookingQuestion(message: string) {
  const text = commandText(message);
  return (
    (mealRequest(message) || /\b(?:recipes?|recepies?|receipes?|meal plans?|dinner ideas?|how (?:do i|to|can i) (?:cook|prepare|make)|what can i (?:cook|make))\b/.test(
      text,
    )) &&
    !/\b(?:cart|add|order|buy|remove|remember|save|prices?|available|stock)\b/.test(
      text,
    )
  );
}

export function recipeQuestion(message: string) {
  const text = commandText(message);
  return mealRequest(message) || /\b(?:recipes?|recepies?|receipes?|how (?:do i|to|can i) (?:cook|prepare|make)|i (?:want|plan|need) to (?:cook|make)|making)\b/.test(
    text,
  );
}

export function requestsIngredientShopping(message: string) {
  const text = mealText(message);
  return /\b(?:add|buy|put|shop for|pick up|get(?! (?:me )?(?:a |the )?(?:recipe|receipe)))\b[^,.;]{0,60}\b(?:ingredients?|ingr[a-z]{4,12}|groceries|items|everything)\b|\b(?:ingredients?|ingr[a-z]{4,12}|groceries)\b.{0,30}\b(?:add|put) (?:them|these|it|all)\b|\badd (?:it )?all(?: to (?:my |the |our )?cart)?$/.test(text);
}

export function excludesRecipeShopping(message: string) {
  return /\b(?:don['’]?t|do not|never|not|no need to|without)\s+(?:want (?:you )?to )?(?:add|buy|shop|get|put|order)\w*\b|\b(?:recipe only|just (?:a |the )?recipe|no (?:shopping|cart))\b/.test(commandText(message));
}

export function wantsRecipeIngredients(message: string) {
  const text = commandText(message);
  return (
    recipeQuestion(message) &&
    !excludesRecipeShopping(message) &&
    !/\b(?:don['’]?t|do not|never|not|without|except|if|unless|skip|avoid|should|maybe|already have|can i|how (?:to|do i) add)\b/.test(text) &&
    requestsIngredientShopping(message)
  );
}

// Only infer boundaries when every word belongs to a recognized grocery.
// Prefer the longest phrase so "garlic bread" stays one product.
const staples = new Set(
  `milk milks bread breads eggs egg butter yogurt cheese paneer curd cream
onion onions tomato tomatoes potato potatoes carrot carrots cabbage cauliflower broccoli
spinach cucumber cucumbers pepper peppers garlic ginger cilantro coriander lemon lemons
apple apples banana bananas orange oranges grapes mango mangoes avocado avocados
rice dal lentils flour atta oil salt sugar tea coffee water juice pasta oats cereal
beans peas corn mushroom mushrooms tofu chicken fish honey jam biscuits`.split(
    /\s+/,
  ),
);
const phrases = new Set([
  "ginger garlic paste",
  "ginger paste",
  "garlic paste",
  "garlic bread",
  "bread flour",
  "almond milk",
  "oat milk",
  "soy milk",
  "whole milk",
  "coconut milk",
  "chocolate milk",
  "milk powder",
  "red onions",
  "red onion",
  "white onions",
  "yellow onions",
  "green onions",
  "cherry tomatoes",
  "roma tomatoes",
  "sweet potatoes",
  "bell peppers",
  "black pepper",
  "green tea",
  "orange juice",
  "peanut butter",
  "cream cheese",
  "sour cream",
  "heavy cream",
  "olive oil",
  "coconut oil",
  "brown bread",
  "white bread",
  "whole wheat bread",
  "basmati rice",
  "brown rice",
  "rice flour",
  "tomato paste",
  "tomato sauce",
  "tomato juice",
  "green beans",
  "sweet corn",
  "ice cream",
]);
const amount =
  /^(?:[1-9]\d{0,2}|one|two|three|four|five|six|seven|eight|nine|ten)$/;
function groceryParts(part: string): string[] {
  const tokens = part.trim().split(/\s+/);
  if (tokens.length > 60) return [part];
  const result: string[] = [];
  for (let i = 0; i < tokens.length;) {
    const start = i;
    if (amount.test(tokens[i])) i++;
    const length = [3, 2].find(
      (n) =>
        i + n <= tokens.length && phrases.has(tokens.slice(i, i + n).join(" ")),
    );
    if (!length && !staples.has(tokens[i])) return [part];
    i += length ?? 1;
    result.push(tokens.slice(start, i).join(" "));
  }
  return result.length > 1 ? result : [part];
}

// Read trailing limits separately from quantities and product pack sizes.
// A single limit applies to each requested unit, never to the basket.
export function consentRequest(message:string) {
 let text=commandText(message);
 if(!/^add /.test(text))return;
 let rule:"ask"|"skip"|"any"|"lactose-free"="ask";
 let cap:number|undefined;
 let changed=false;
 for(let i=0;i<3;i++){
   const price=text.match(/(?:,? )(under|below|max(?:imum)?(?: price)?|up to|at most)\s*\$?(\d{1,6})(?:\.(\d{1,2}))?(?: each)?$/);
   if(price){
     const n=Number(price[2])*100+Number((price[3]??"").padEnd(2,"0"));
     cap=n-Number(/under|below/.test(price[1]));
     text=text.slice(0,price.index).trim();
   }else{
     const policy=text.match(/(?:,? )(any brand|only lactose[ -]free|skip if (?:out(?: of stock)?|unavailable)|no substitutions|ask (?:me )?first)$/);
     if(!policy)break;
     rule=policy[1].startsWith("any")?"any":policy[1].startsWith("only")?"lactose-free":/skip|no sub/.test(policy[1])?"skip":"ask";
     text=text.slice(0,policy.index).trim();
   }
   changed=true;
 }
 if(changed)return {text,terms:{rule,cap}};
}

export function freshAdd(message: string) {
  const text = commandText(message);
  return (
    /^(?:(?:i|we) want to |want to |can we |could we |please )?(?:can you |could you )?(?:please )?(?:also )?add\s+/.test(text) ||
    /^common(?:\s*:|\s+\w+)/.test(text)
  );
}
export function parseAdd(message: string, members: Member[], user: number) {
  if (!freshAdd(message)) return null;
  let body = commandText(message)
    .replace(/^(?:can you|could you) (.+)\?$/, "$1")
    .replace(/^(?:(?:i|we) want to |want to |can we |could we |please )?(?:can you |could you )?(?:please )?(?:also )?add\s+/, "")
    .replace(/\s+to (?:the |my |our )?(?:group )?cart$/, "");
  const commonList = /^common\s*:/i.test(body);
  if (commonList) {
    body =
      "common " +
      body
        .replace(/^common\s*:\s*/, "")
        .replace(/^[ \t]*[-*•][ \t]+/gm, "")
        .replace(/\r?\n+/g, ",");
  }
  if (
    /\b(if|unless|except|instead|not|never|without|or|then|also|more|another|than|maybe|remove|order|expense|expenses|it|them|these|those|that|one of|remember|always|only when)\b|[?;:!\n]/.test(
      body,
    )
  )
    return null;
  const allCommon = /\ball\s+(?:in|as)\s+common\b|\ball\s+common\b/i.test(body);
  const common = /\bcommon\b/.test(body);
  if (allCommon) body = body.replace(/\s+all\s+(?:in|as)\s+common\b|\s+all\s+common\b/gi, " ");
  body = body
    .replace(/\b(?:as )?common\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  let memberIds: number[] | undefined;
  const parts = body.split(/\s+(?:only )?(?:for|split (?:with|between))\s+/);
  let everyone = common || allCommon;
  if (parts.length > 1) {
    body = parts[0];
    const names = parts[1]
      .replace(/^only /, "")
      .replace(/ only$/, "")
      .trim();
    if (/^(everyone|all|the group|everyone in (?:the|this) group)$/.test(names))
      everyone = true;
    else if (!common) {
      memberIds = resolveSplitMembers(names, members, user);
      if (!memberIds || parts.length > 2)
        return {
          error: "Who should split this? Use each member’s full name.",
        } as const;
    }
  }
  const words = [
    "zero",
    "one",
    "two",
    "three",
    "four",
    "five",
    "six",
    "seven",
    "eight",
    "nine",
    "ten",
  ];
  const items = body
    .split(/\s*(?:,|\band\b|&)\s*/)
    .filter(Boolean)
    .flatMap(groceryParts)
    .map((part) => {
      const count = part.match(
        /^(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:(?:x|of)\s+)?/,
      );
      const quantity = count ? Number(count[1]) || words.indexOf(count[1]) : 1;
      const itemHint = termKey(
        part
          .slice(count?.[0].length ?? 0)
          .replace(
            /^(?:a |an |some |my usual |our usual |usual |bags? of |packs? of )/,
            "",
          ),
      );
      return { quantity, itemHint };
    });
  if (
    !items.length ||
    items.length > (commonList ? 30 : 8) ||
    items.some(
      (i) =>
        !i.itemHint ||
        i.quantity < 1 ||
        i.quantity > 999 ||
        i.itemHint.length > 100,
    )
  )
    return null;
  return { items, shared: everyone || !!memberIds || undefined, memberIds };
}

type PickRow = { user_id: number; product_id: number };
// Newest deliberate selections first. Never reinforce an automatic addition.
export function learnedPick(history: PickRow[], user: number, shared = false) {
  const personal = history.filter((p) => p.user_id === user);
  if (
    !shared &&
    personal.length >= 2 &&
    personal[0].product_id === personal[1].product_id
  )
    return personal[0].product_id;
  const recent = history.slice(0, 3);
  if (
    recent.length === 3 &&
    new Set(recent.map((p) => p.user_id)).size >= 2 &&
    recent.every((p) => p.product_id === recent[0].product_id) &&
    (shared ||
      !personal.length ||
      personal[0].product_id === recent[0].product_id)
  )
    return recent[0].product_id;
}

export function resolveSplitMembers(
  names: string,
  members: Member[],
  user: number,
) {
  if (/\band\s*$|[,&]\s*$/i.test(names)) return undefined;
  const counted = names.match(
    /^(?:these |those )?(2|two|3|three)(?: people)?[,: ]+(.+)$/i,
  );
  if (counted) names = counted[2];
  const ids = new Set<number>();
  const named = (name: string) => {
    name = name.replace(/^@/, "");
    const exact = members.filter((m) => {
      if (["me", "myself", "i"].includes(name)) return m.id === user;
      const full = m.name.toLowerCase().trim().replace(/\s+/g, " ");
      return full === name || full.split(" ")[0] === name;
    });
    if (
      exact.length ||
      /^(?:me|myself|i|us|him|her|them|you|all|everyone)$/.test(name)
    )
      return exact;
    return members.filter((m) => {
      const full = m.name.toLowerCase().trim().replace(/\s+/g, " ");
      return near(name, full) || near(name, full.split(" ")[0]);
    });
  };
  for (const name of names
    .trim()
    .toLowerCase()
    .replace(/\s+(?=@)/g, " and ")
    .replace(/(?:\band\s+){2,}/g, "and ")
    .replace(/\s+/g, " ")
    .split(/\s*(?:,|\band\b|&)\s*/)
    .filter(Boolean)) {
    const matches = named(name);
    // Only repair a missing "n" between two unambiguous group members.
    if (!matches.length && name.includes(" ad ") && !named("ad").length) {
      const pair = name.split(" ad ").map(named);
      if (
        pair.length !== 2 ||
        pair.some((p) => p.length !== 1) ||
        pair[0][0].id === pair[1][0].id
      )
        return undefined;
      for (const [m] of pair) ids.add(m.id);
      continue;
    }
    if (matches.length !== 1) return undefined;
    ids.add(matches[0].id);
  }
  // Recipient order has no meaning. Keep the checkout fingerprint stable
  // when someone repeats the same correction with names reversed.
  if (counted && ids.size !== (/^(2|two)$/i.test(counted[1]) ? 2 : 3))
    return undefined;
  return ids.size ? [...ids].sort((a, b) => a - b) : undefined;
}

// Keep "A and B" together as recipients and "bread and eggs" as products.
// A conjunction separates assignments only when both have a predicate.
function assignmentClauses(text: string) {
  const predicate = /\s(?:for|between|among|common|shared|personal|mine)\b/;
  const lines = text.split(
    /\s*;\s*|,\s*(?:and )?(?=[^,;]+?\s(?:for|between|among|common|shared|personal|mine)\b)/,
  );
  return lines.flatMap((line) => {
    const parts: string[] = [];
    for (const fragment of line.split(/\s*(?:,\s*(?:and )?|\band\b|&)\s*/)) {
      const previous = parts.at(-1);
      if (previous && (!predicate.test(previous) || !predicate.test(fragment)))
        parts[parts.length - 1] += " and " + fragment;
      else parts.push(fragment);
    }
    return parts;
  });
}

function allocationListText(text: string) {
  return allocationText(text.replace(/[,; ]*\r?\n\s*|\.\s+/g, "; "));
}

function parseAssignments(text: string) {
  const assignments: { terms: string[]; names: string }[] = [];
  for (const part of assignmentClauses(text)) {
    const match = part.match(
      /^(?:(?:just|only|the|split) )*(.+?) (?:is |are |should be )?(?:just |only )?(?:in )?(?:(common|shared|personal|mine)|(?:for|between|among) (.+))$/,
    );
    if (!match) return null;
    const terms = match[1]
      .split(" and ")
      .map((s) => termKey(s.replace(/^the /, "")));
    if (
      terms.some(
        (term) =>
          !term ||
          /\b(?:or|for|common|shared|between|among|everyone|everything|all)\b/.test(
            term,
          ),
      )
    )
      return null;
    const names = match[2]
      ? /^(?:mine|personal)$/.test(match[2])
        ? "me"
        : "everyone"
      : match[3].replace(/^only | only$/g, "");
    assignments.push({ terms, names });
  }
  return assignments;
}

// A list of assignments changes only the listed products.
function listedAllocations(text: string) {
  const t = allocationListText(text)
    .replace(
      /\bfor (me|myself|everyone) (?!and |or |only |& )(?=[^,;]+?\s(?:is |are )?for )/g,
      "for $1, ",
    )
    .replace(/^(?:split|share) (?=.+\bfor\b.+\bfor\b)/, "");
  if (
    /[?:]|\b(?:if|unless|not|never|don't|dont|except|tomorrow|always|usually|prefer|preferences?|remember|forget|save|orders?|cart|bills?|expenses?|payments?|pay|paid|recipes?|options|guys|anyone|should we|what|who|how|why|when|where|add|remove|buy|find|show|search)\b/.test(
      t,
    ) ||
    /^(?:make|mark|split|share|common|is|are|do|does|can|could|would|should|i|we|you|thanks?|hey|hi)\b/.test(
      t,
    )
  )
    return null;

  const exceptions = parseAssignments(t);
  if (!exceptions) return null;
  if (exceptions.length > 1 || exceptions[0].terms.length > 1)
    return { kind: "cart_split", onlyListed: true, exceptions } as const;
  const [{ terms, names }] = exceptions;
  return itemSplitCommand(t) ?? itemSplitCommand(terms[0] + " is for " + names);
}

// Resolve the group default before looking for "in <names> share". Consume
// only the default itself so extra instructions still need to be validated.
function normalizeGroupSplit(text: string) {
  return text
    .replace(
      /^(?:split|share) (?:everything|all(?: the)? (?:items|groceries)|(?:the |our )?(?:whole |entire )?(?:cart|basket))(?: in (?:the |our )?cart)? (?:in common(?: equally| evenly)?|(?:equally|evenly) in common|(?:equally|evenly)(?: (?:among|between|with) (?:everyone|all of us))?|(?:among|between|with) (?:everyone|all of us)(?: equally| evenly)?)$/,
      "everything is common",
    )
    .replace(
      /^(everything|all items)(?: is| are)? (?:in common|common|shared) (?:equally|evenly)$/,
      "everything is common",
    )
    .replace(
      /\b(?:all (?:the )?(?:other|remaining) (?:items|groceries)|(?:the )?rest of (?:the |our )?(?:items|groceries|cart))\b/g,
      "everything else",
    )
    .replace(
      /\b(among|between|with|by|for) (?:all of us|everybody)\b/g,
      "$1 everyone",
    )
    .replace(
      /\b(?:in(?:to)? |under |on |for )?(?:the |a |our )?common (?:split|share)\b/g,
      "common",
    )
    .replace(
      /\b(?:split|share) (everything(?: else)?|(?:the )?rest|all items) (?=equally\b|evenly\b|(?:among|between|with) everyone\b)/g,
      "$1 split ",
    )
    .replace(/\b(equally|evenly) (split|shared)\b/g, "$2 $1")
    .replace(
      /\b(everything(?: else)?|(?:the )?rest|all items) (?:is |are |should be |goes |go )?(?:in common|(?:split|shared) (?:(?:equally |evenly )?(?:by|among|between|with) everyone|equally|evenly))\b/g,
      "$1 is common",
    );
}

// Strip discourse markers before deciding whether a comma introduces a
// grocery list or a correction. Never apply this to payment or deletion.
function requestBody(text: string) {
  return text
    .replace(
      /^(?:(?:@?nomi|hey|hi|please|okay|ok|so|sorry|my bad|actually|wait|oops|on second thought|i meant|i mean|thanks|thank you|and)\b[\s,.:;!—-]+)+/,
      "",
    )
    .trim();
}

function allocationText(text: string) {
  return normalizeGroupSplit(
    requestBody(text.replaceAll("’", "'").replace(/\s+/g, " ")).replace(
      /^also[, ]+/,
      "",
    ),
  )
    .replace(/(?:[, ]+(?:okay|ok|please|thanks|thank you|@?nomi))+[?!.]*$/, "")
    .replace(/^(?:can|could|would) you (?:please )?(.+?)\??$/, "$1")
    .replace(
      /^(?:just )?(make|mark|set|keep|put) (?:the |this |our |my )?(?:entire |whole |group )?(?:order|cart|basket) /,
      "$1 everything ",
    )
    .replace(
      /^(?:just )?(make|mark|set|keep|put) (?:it all|all of it|all of them) /,
      "$1 everything ",
    )
    .replace(/^just (?=(?:make|mark|set|keep|put|split|share) )/, "")
    .replace(/[, ]+(?:so )?(?:please )?split (?:it )?accordingly$/, "")
    .replace(
      /^not everything(?:'s)?(?: is)? (?:in )?common[,; ]+(?=.+\b(?:the rest|everything (?:is )?else)\b)/,
      "",
    )
    .replace(
      /^put (.+?) (?:in|on|into) (.+?) (?:share|account|portion)$/,
      "$1 is in $2 share",
    )
    .replace(/^([^,;]+?) (?:will|should) share (.+)$/, "$2 is for $1")
    .replace(/\beverything is else\b/, "everything else is")
    .replace(
      /\b(?:is|are|will be|should be|goes?) (?:only )?in (?!between )([^,;]+?)(?:'s)? (?:share|split|portion|account)\b/g,
      "is for $1",
    )
    .replace(/\b(?:will be|goes?|should be|are) (?:only )?for\b/g, "is for")
    .replace(/'s (?=and |& )/g, " ")
    .trim();
}

function itemSplitCommand(text: string) {
  if (/^(?:only|just)?\s*for\s+(?:me|myself|everyone|all|the group)\b/.test(text))
    return null;
  const normalized = allocationText(text).replace(
    /^(?:please )?(?:remember to |make sure to )?/,
    "",
  );
  // A recipient-only follow-up such as "Only for me" has no product term.
  // Never reinterpret "only" as the name of a cart item.
  if (/^(?:only|just)?\s*for\s+(?:me|myself|everyone|all|the group)\b/.test(normalized))
    return null;
  // Only an explicit assignment can override the normal negation guard.
  const optOut = normalized.match(
    /^i (?:will not|won't|don't|do not|can't|cannot) (?:have|eat|use|want) ([^,;]+?)[, ]+so (?:that|it)(?:'s| is) (?:only )?for (.+)$/,
  );
  const request = optOut ? optOut[1] + " is for " + optOut[2] : normalized;
  if (
    /\b(?:don't|dont|never|not|unless|if|except|orders?|expenses?|bills?|payments?|repayments?|always|every time)\b|\?/.test(
      request,
    )
  )
    return null;
  const explicit = request.match(
    /^(?:split|share) (.+?) (?:equally )?(for|between|with|among) (.+)$/,
  );
  if (
    !explicit &&
    /^(?:add|buy|remove|find|show|is|are|was|why|how|who|what|should|can|could|would|do|does|did|maybe)\b/.test(
      request,
    )
  )
    return null;
  const correction = request.match(
    /^(?:[^,]+,\s*(?=this ))?((?:this |the )?[^,]+?) (?:is|are|will be|should be) (?:only )?(?:in )?(for|between|among) (.+)$/,
  );
  const match = explicit ?? correction;
  if (
    !match ||
    /^(?:this |the |our |my )?(?:cart|everything|all|rest)$/.test(match[1])
  )
    return null;
  const term = termKey(
    match[1].replace(/^(?:the|this|that) (?!(?:one|item)$)/, ""),
  );
  const names = match[3]
    .replace(/ only$/, "")
    .replace(/'s account(?: split)?$/, "");
  return {
    kind: "item_split",
    term,
    names,
    includeSender: match[2] === "with",
    ...(optOut ? { excludeSender: true } : {}),
    ...(!explicit && match[2] === "for" ? { assignment: true } : {}),
  } as const;
}

// Parse the whole instruction before changing any cart lines. In particular,
// an exception without recipients must never fall back to sharing everything.
export function cartSharing(text: string) {
  const t = allocationListText(text)
    .replace(
      /^(?:(?:this|the|our|my) )?(?:(?:entire|whole|group) )?(?:order|cart|basket) (?=(?:is |should be )?(?:for )?(?:in )?(?:common|shared|for everyone)\b)/,
      "everything ",
    )
    .replace(
      /^(?:split|share) (?:the |our |this )?(?:whole |entire )?(?:order|cart|basket|everything) (?:equally|evenly)(?: (?:among|between|with) everyone)?$/,
      "everything is common",
    );
  if (
    /\b(?:not|never|don't|dont|if|unless|why|should we|what|order|expense|tomorrow)\b|\?/.test(
      t,
    )
  )
    return null;
  const scope =
    /(?:^|[ ,;.])(?:(?:make|mark|set|keep|put) )?(everything(?: else)?|all(?: (?:these|the))?(?: items| groceries)?|the rest|rest|these|the whole cart)(?: in (?:the |our |my )?cart)?(?: is| are| should be| as| goes| go)? (?:for |in )?(?:common|shared(?: with everyone)?|for everyone)\b/;
  const m = scope.exec(t);
  if (!m) return null;
  const before = t
    .slice(0, m.index)
    .replace(/[,;. ]+$/, "")
    .replace(/\s+and$/, "");
  const after = t.slice(m.index + m[0].length).replace(/^[,;. ]+/, "");
  const clarification = {
    kind: "cart_split",
    error:
      "No cart change. Which items are exceptions and who should share them? Please include full names.",
  } as const;
  if (before && after) return clarification;
  const clause = (before || after)
    .replace(
      /^(?:but |and )?(?:(?:except|exept|apart from|except for|just|only) )?/,
      "",
    )
    .replace(/^for /, "");
  if (!clause && (before || after || /else|rest/.test(m[1])))
    return clarification;
  const exceptions = clause ? parseAssignments(clause) : [];
  if (!exceptions) return clarification;
  return { kind: "cart_split", exceptions } as const;
}

// Short grocery lists are read-only searches until the sender picks products.
// A trailing shared instruction applies to this list, not unrelated cart lines.
export function groceryList(message: string) {
  const raw = requestBody(commandText(message));
  // A trailing sharing plan doesn't make command words into products.
  if (
    /\b(?:make|mark|set|keep|put|split|share|sorry|nomi|please|don't|dont|never|not|unless|if|would|could|can|should|redo|change|update|switch|move|leave|assign|correct|wait|oops|guys)\b/.test(
      raw.split(/\b(?:everything|all items|all these)\b/, 1)[0],
    )
  )
    return null;
  const parts = normalizeGroupSplit(raw).split(
    /(?:[,;.\n]\s*|\s+)(?=(?:everything|all items|all these) (?:is |are )?(?:for )?common\b)/,
  );
  const plan = parts.length === 2 ? cartSharing(parts[1]) : null;
  if (
    !plan &&
    (/^(?:add|common|please|show|find|remove|split|share|clear|hey|guys|ok|okay|can|could|what|why|how|yes|no|done)\b/.test(
      raw,
    ) ||
      /\b(?:cart|order|common|recipe|expenses?|for|between|please|nomi|split|remove|add)\b/.test(
        raw,
      ))
  )
    return null;
  const list = parts[0].replace(/^add /, "").replace(/[,;.\s]+$/, "");
  if (
    /\b(?:between|among|for|except|only|share|shared|portion|account|common|cart|remove|delete|split)\b/.test(
      list,
    )
  )
    return null;
  if (
    !/[,\n]/.test(list) &&
    !plan &&
    groceryParts(list.replace(/\s+and\s+/g, " ")).length < 2
  )
    return null;
  const terms = list
    .split(/[,\n]+|\s+and\s+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .flatMap(groceryParts);
  if (
    terms.length < 2 ||
    terms.length > 12 ||
    terms.some((t) => !/^([1-9]\d{0,2} )?[\p{L}][\p{L}\d'’% -]{0,50}$/u.test(t))
  )
    return null;
  const items = terms.map((term) => ({
    itemHint: termKey(term.replace(/^\d+ /, "")),
    quantity: Number(term.match(/^\d+ /)?.[0] ?? 1),
  }));
  return { items, plan };
}

export function splitTarget(message: string) {
  let text = commandText(message).replace(
    /^(?:actually|sorry|wait|oops)[, ]+(?:@?nomi[, ]+)?/,
    "",
  );
  const target =
    /(?:^(?:(?:for|on|in|from) )?|\s(?:for|on|in|from) )(?:the )?(?:(last|latest|previous|this|placed|confirmed) order|order #?(\d{1,9}))(?=[, :]|$)/.exec(
      text,
    );
  if (target)
    text = text
      .replace(target[0], " ")
      .replace(/^[ ,:]+|[ ,]+$/g, "")
      .replace(/\s+/g, " ");
  const correction = text.match(
    /^(?:please )?(?:add (?=.+? (?:in|into|to) (?:the )?common\b)|(?:put|make|move|mark|change|set|switch) )(?:the )?(.+?) (?:in |as |to |into )?(?:the )?common(?: split)?(?:[, ]+(?:not|instead of) (?:only |just )?(?:in |for |on )?(?:me|mine|myself|my share))?$/,
  );
  if (
    correction &&
    !/\b(?:everything|all|order|basket|cart|rest|if|unless|never|except|not|or)\b|[?;]/.test(
      correction[1],
    )
  )
    text = correction[1] + " is for everyone";
  return {
    text,
    order: target?.[2]
      ? Number(target[2])
      : target && target[1] !== "this"
        ? ("latest" as const)
        : undefined,
    correction: !!correction || !!target || text !== commandText(message),
  };
}
export function checkoutCommand(message: string) {
  const target = splitTarget(message);
  if (target.correction || target.order !== undefined) {
    const parsed = parseCheckout(target.text);
    if (
      parsed &&
      (parsed.kind === "item_split" ||
        parsed.kind === "cart_split" ||
        parsed.kind === "sharing")
    )
      return parsed;
  }
  return parseCheckout(message);
}
function parseCheckout(message: string) {
  const t = commandText(message).replaceAll("’", "'");
  if (/^(?:only|just)?\s*for\s+(?:me|myself|everyone|all|the group)\b/.test(t))
    return null;
  if (
    /^(?:(?:can|could|would) you )?(?:please )?(?:show(?: me)?|view|display|check|what(?:'s| is)|how (?:is|are)|give me|tell me) .*\b(?:splits?|split{1,2}ing|shares?|breakdown|divided)\b/.test(
      t,
    ) &&
    !/\b(?:last|latest|previous|paid|settled|past|yesterday|orders|history|balances?)\b|#|\d/.test(
      t,
    )
  )
    return { kind: "split_view" } as const;
  const sharingPlan = cartSharing(t);
  if (sharingPlan) {
    // A complete allocation wins over a speculative product list. Preserve
    // "bread, eggs, everything common" as a search for new products.
    if ("error" in sharingPlan && groceryList(t)?.plan) return null;
    return sharingPlan;
  }
  if (
    /^(?:done[, ]+)?(?:(?:can|could|would) you )?(?:please )?(?:just )?(?:show(?: me)?|list|view|display|open|what's in|what is in|what do we have in|check) (?:(?:all )?(?:the )?items in )?(?:(?:the|my|our|current|group) )*cart(?: items| contents)?(?: please)?\??$/.test(
      t,
    ) ||
    t === "cart"
  )
    return { kind: "cart_view" } as const;
  if (
    /^(?:okay[, ]+)?(?:nomi[, ]+)?(?:you can |please )?place (?:the )?order[., ]+i(?:'ll| will) pay(?: for (?:this one|it|this order))?$/.test(
      t,
    )
  )
    return { kind: "review" } as const;
  const report = t.match(
    /^i (?:paid|sent) ([\p{L}.' -]{1,70}?) \$?(\d{1,7})(?:\.(\d{1,2}))?(?: for (?:order )?#?(\d{1,9}))?$/u,
  );
  if (report)
    return {
      kind: "report",
      payee: report[1].trim(),
      cents: Number(report[2]) * 100 + Number((report[3] ?? "").padEnd(2, "0")),
      order: report[4] ? Number(report[4]) : undefined,
    } as const;
  const sharing = listedAllocations(t) ?? itemSplitCommand(t);
  if (sharing) return sharing;
  const change = t.match(
    /^(?:make|mark) (?:the )?([a-z0-9% -]+?) (?:as )?(common|personal)$/,
  );
  if (change)
    return {
      kind: "sharing",
      term: termKey(change[1]),
      shared: change[2] === "common",
    } as const;
  if (
    placeOrder(message) ||
    /^(?:start checkout|review (?:the |our )?order|check out|checkout)$/.test(t)
  )
    return { kind: "review" } as const;
  if (
    /^(?:looks good|everything looks good|continue|continue checkout|cart looks good|approve cart)$/.test(
      t,
    )
  )
    return { kind: "continue" } as const;
  if (
    /^(?:i(?:'ll| will| can)(?: make (?:the )?payment| pay(?: for (?:it|this|this order))?)|let me pay|i'm paying)$/.test(
      t,
    )
  )
    return { kind: "claim" } as const;
  if (/^(?:i can't pay|release payment|let someone else pay)$/.test(t))
    return { kind: "release" } as const;
  if (t === "cancel checkout") return { kind: "dismiss" } as const;
  if (
    /^(?:change|update|edit) (?:my |the )?(?:delivery address|address|card|payment method)$/.test(
      t,
    )
  )
    return { kind: "details" } as const;
  if (
    /^(?:i paid|i have paid|confirm payment|pay now|record payment)(?: (?:for )?order #?\d+)?$/.test(
      t,
    )
  )
    return { kind: "payment" } as const;
  const approval = t.match(
    /^confirm (?:the )?(?:split|expense) for order #?(\d{1,10})$/,
  );
  if (approval)
    return { kind: "confirm_split", order: Number(approval[1]) } as const;
  const match = t.match(
    /^(?:add|create|show|calculate|post|split)(?: (?:the |a )?(?:split|expenses?|expense split))?(?: for)? (?:the |my |our )?(?:last |latest )?order(?:\s*#?\s*(\d{1,10}))?$/,
  );
  if (match && /split|expense/.test(t))
    return {
      kind: "split",
      order: match[1] ? Number(match[1]) : undefined,
    } as const;
  // Do not send an unresolved allocation to a general chat agent that
  // cannot persist it. Ask for specifics without touching an existing review.
  const allocation = allocationText(t);
  if (
    !/\b(?:orders? #?\d+|past|last|previous|expenses?|bills?|payments?|if|never|don't|not|what|why|how|who|should we)\b/.test(
      allocation,
    ) &&
    (/^(?:split|share) (?:this|that|it|the cart|our cart|the order|this order)\b/.test(
      allocation,
    ) ||
      (/^(?:split|reassign|redistribute)\b/.test(allocation) &&
        !/\?$/.test(allocation)))
  )
    return {
      kind: "cart_split",
      error: "No cart change. Which items should be shared, and by whom?",
    } as const;
  return null;
}
