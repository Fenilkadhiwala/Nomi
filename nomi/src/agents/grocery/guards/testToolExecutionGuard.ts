import assert from "node:assert/strict";

import { ToolExecutionGuard } from "./toolExecutionGuard";

let passed = 0;

function test(
  name: string,

  callback: () => void,
): void {
  callback();

  passed++;

  console.log(`PASS | ${name}`);
}

// ========================================
// PRODUCT INQUIRIES
// ========================================

test("Product inquiry permits catalog search", () => {
  const guard = new ToolExecutionGuard("product_inquiry");

  assert.equal(guard.canExecuteTool("search_products").allowed, true);
});

test("Product inquiry blocks cart addition", () => {
  const guard = new ToolExecutionGuard("product_inquiry");

  assert.equal(guard.canExecuteTool("add_to_cart").allowed, false);
});

test("Product inquiry blocks cart retrieval", () => {
  const guard = new ToolExecutionGuard("product_inquiry");

  assert.equal(guard.canExecuteTool("display_cart").allowed, false);
});

test("Product inquiry cannot finish without searching", () => {
  const guard = new ToolExecutionGuard("product_inquiry");

  const result = guard.evaluateCompletion();

  assert.equal(result.canComplete, false);

  assert.equal(result.status, "incomplete");

  assert.deepEqual(result.missingToolGroups, [["search_products"]]);
});

test("Product inquiry completes after successful search", () => {
  const guard = new ToolExecutionGuard("product_inquiry");

  guard.recordExecution("search_products", "success");

  assert.equal(guard.evaluateCompletion().canComplete, true);
});

test("Failed search does not satisfy required execution", () => {
  const guard = new ToolExecutionGuard("product_inquiry");

  guard.recordExecution("search_products", "failed");

  const result = guard.evaluateCompletion();

  assert.equal(result.canComplete, false);

  assert.equal(result.status, "failed");
});

// ========================================
// ADD ITEM
// ========================================

test("Addition is blocked before product search", () => {
  const guard = new ToolExecutionGuard("add_item");

  assert.equal(guard.canExecuteTool("add_to_cart").allowed, false);
});

test("Addition is permitted after successful search", () => {
  const guard = new ToolExecutionGuard("add_item");

  guard.recordExecution("search_products", "success");

  assert.equal(guard.canExecuteTool("add_to_cart").allowed, true);
});

test("Search alone does not complete an addition", () => {
  const guard = new ToolExecutionGuard("add_item");

  guard.recordExecution("search_products", "success");

  assert.equal(guard.evaluateCompletion().canComplete, false);
});

test("Addition completes after search and addition", () => {
  const guard = new ToolExecutionGuard("add_item");

  guard.recordExecution("search_products", "success");

  guard.recordExecution("add_to_cart", "success");

  assert.equal(guard.evaluateCompletion().status, "completed");
});

test("Addition may pause for product selection", () => {
  const guard = new ToolExecutionGuard("add_item");

  guard.recordExecution("search_products", "success");

  guard.setPendingSelection(true);

  const result = guard.evaluateCompletion();

  assert.equal(result.canComplete, true);

  assert.equal(result.status, "awaiting_selection");

  assert.equal(guard.canExecuteTool("add_to_cart").allowed, false);
});

// ========================================
// REMOVE ITEM
// ========================================

test("Removal requires current cart retrieval", () => {
  const guard = new ToolExecutionGuard("remove_item");

  assert.equal(guard.canExecuteTool("remove_from_cart").allowed, false);
});

test("Removal permitted after cart retrieval", () => {
  const guard = new ToolExecutionGuard("remove_item");

  guard.recordExecution("display_cart", "success");

  assert.equal(guard.canExecuteTool("remove_from_cart").allowed, true);
});

test("Removal completes after verified removal", () => {
  const guard = new ToolExecutionGuard("remove_item");

  guard.recordExecution("display_cart", "success");

  guard.recordExecution("remove_from_cart", "success");

  assert.equal(guard.evaluateCompletion().canComplete, true);
});

// ========================================
// QUANTITY CHANGES
// ========================================

test("Quantity update requires cart retrieval", () => {
  const guard = new ToolExecutionGuard("change_quantity");

  assert.equal(guard.canExecuteTool("update_cart_quantity").allowed, false);
});

test("Absolute quantity update satisfies completion", () => {
  const guard = new ToolExecutionGuard("change_quantity");

  guard.recordExecution("display_cart", "success");

  guard.recordExecution("update_cart_quantity", "success");

  assert.equal(guard.evaluateCompletion().canComplete, true);
});

test("Relative quantity adjustment satisfies completion", () => {
  const guard = new ToolExecutionGuard("change_quantity");

  guard.recordExecution("display_cart", "success");

  guard.recordExecution("adjust_cart_quantity", "success");

  assert.equal(guard.evaluateCompletion().canComplete, true);
});

// ========================================
// CART DISPLAY
// ========================================

test("Cart display requires display_cart", () => {
  const guard = new ToolExecutionGuard("view_cart");

  assert.equal(guard.evaluateCompletion().canComplete, false);

  guard.recordExecution("display_cart", "success");

  assert.equal(guard.evaluateCompletion().canComplete, true);
});

test("Cart inquiry blocks cart modifications", () => {
  const guard = new ToolExecutionGuard("cart_inquiry");

  assert.equal(guard.canExecuteTool("remove_from_cart").allowed, false);
});

// ========================================
// PRODUCT SELECTION
// ========================================

test("Product selection requires validation", () => {
  const guard = new ToolExecutionGuard("select_product");

  assert.equal(guard.canExecuteTool("add_to_cart").allowed, false);
});

test("Informational selection does not authorize addition", () => {
  const guard = new ToolExecutionGuard("select_product");

  guard.setValidProductSelection(true, false);

  assert.equal(guard.canExecuteTool("add_to_cart").allowed, false);
});

test("Authorized product selection permits addition", () => {
  const guard = new ToolExecutionGuard("select_product");

  guard.setValidProductSelection(true, true);

  assert.equal(guard.canExecuteTool("add_to_cart").allowed, true);

  guard.recordExecution("add_to_cart", "success");

  assert.equal(guard.evaluateCompletion().canComplete, true);
});

// ========================================
// CLEAR CART
// ========================================

test("Clear cart requires empty-cart verification", () => {
  const guard = new ToolExecutionGuard("clear_cart");

  guard.recordExecution("display_cart", "success");

  guard.recordExecution("remove_from_cart", "success");

  assert.equal(guard.evaluateCompletion().canComplete, false);
});

test("Clear cart completes after empty-cart verification", () => {
  const guard = new ToolExecutionGuard("clear_cart");

  guard.recordExecution("display_cart", "success");

  guard.recordExecution("remove_from_cart", "success");

  guard.recordExecution("display_cart", "success");

  guard.setCartVerifiedEmpty(true);

  assert.equal(guard.evaluateCompletion().canComplete, true);
});

test("Already empty cart can complete without removal", () => {
  const guard = new ToolExecutionGuard("clear_cart");

  guard.recordExecution("display_cart", "success");

  guard.setCartVerifiedEmpty(true);

  assert.equal(guard.evaluateCompletion().canComplete, true);
});

// ========================================
// SAFETY AND CLARIFICATION
// ========================================

test("Unknown tools are blocked", () => {
  const guard = new ToolExecutionGuard("add_item");

  assert.equal(guard.canExecuteTool("unknown_tool").allowed, false);
});

test("Clarification blocks tool execution", () => {
  const guard = new ToolExecutionGuard("add_item");

  guard.setRequiresClarification(true);

  assert.equal(guard.canExecuteTool("search_products").allowed, false);

  assert.equal(guard.evaluateCompletion().status, "awaiting_clarification");
});

test("Other intent cannot mutate the cart", () => {
  const guard = new ToolExecutionGuard("other");

  assert.equal(guard.canExecuteTool("add_to_cart").allowed, false);

  assert.equal(guard.evaluateCompletion().canComplete, true);
});

console.log(`\n${passed}/28 tests passed.`);
