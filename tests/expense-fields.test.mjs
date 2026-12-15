import test from "node:test";
import assert from "node:assert/strict";
import { suggestExpenseCategory } from "../public/js/expense-fields.js";

test("title hints use whole words, specific phrases and cautious fallbacks", () => {
  for (const [title, category] of [
    ["Milk", "Groceries"], ["Milk and bread", "Groceries"],
    ["Grocery shopping", "Groceries"], ["Coffee beans", "Groceries"],
    ["Milk tea", "Food & drinks"], ["Milkshake", "Food & drinks"],
    ["Hotel dinner", "Food & drinks"], ["Hotel booking", "Hotel & stay"],
    ["Uber to airport", "Transport"], ["Train tickets", "Transport"],
    ["Cinema ticket", "Entertainment"], ["Pharmacy", "Health"],
    ["Mobile recharge", "Bills & home"], ["Souvenirs", "Shopping"],
    ["Football", "Sports"], ["Workshop", "Education"],
    ["Alice", null], ["Team dinner and groceries", null], ["", null],
  ]) assert.equal(suggestExpenseCategory(title, "sharepenny"), category, title);
  assert.equal(suggestExpenseCategory("Milk"), "groceries");
  assert.equal(suggestExpenseCategory("Metro pass"), "transport");
  assert.equal(suggestExpenseCategory("First aid"), "essentials");
});
