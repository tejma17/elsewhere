// Local, deterministic title hints. No expense text leaves the browser.
// Phrases take precedence over individual words (milk tea is not groceries).
const rules = [
  ["food", "Food & drinks", ["milk tea", "milk shake", "iced coffee", "hotel dinner", "restaurant bill", "coffee shop", "food delivery"], ["breakfast", "lunch", "dinner", "restaurant", "cafe", "coffee", "tea", "snack", "meal", "pizza", "biryani", "dhaba", "swiggy", "zomato", "bakery", "milkshake", "juice", "beer", "wine"]],
  ["groceries", "Groceries", ["grocery shopping", "coffee beans", "tea leaves", "super market"], ["milk", "groceries", "grocery", "supermarket", "vegetables", "vegetable", "fruit", "fruits", "bread", "eggs", "egg", "rice", "atta", "dal", "paneer", "curd", "yoghurt", "yogurt", "butter", "cheese", "provisions", "bigbasket", "blinkit", "zepto", "dmart"]],
  ["transport", "Transport", ["bus ticket", "train ticket", "flight ticket", "metro pass", "car rental", "bike rental", "airport transfer"], ["taxi", "cab", "uber", "ola", "rapido", "auto", "rickshaw", "bus", "train", "flight", "airfare", "metro", "ferry", "toll", "parking", "petrol", "diesel", "fuel", "irctc"]],
  ["stays", "Hotel & stay", ["room rent", "hotel booking", "hotel stay", "guest house"], ["hotel", "hostel", "homestay", "resort", "airbnb", "accommodation", "lodging", "checkin"]],
  ["activities", "Entertainment", ["entry ticket", "entry fee", "movie ticket", "cinema ticket", "museum ticket", "guided tour"], ["museum", "sightseeing", "safari", "tour", "trek", "trekking", "scuba", "snorkelling", "kayaking", "concert", "cinema", "movie", "show", "zoo"]],
  ["shopping", "Shopping", ["gift shop"], ["shopping", "souvenir", "souvenirs", "clothes", "clothing", "shirt", "shoes", "dress", "mall"]],
  ["essentials", "Health", ["medical shop", "first aid"], ["pharmacy", "medicine", "medicines", "doctor", "hospital", "clinic", "medical", "chemist"]],
  ["essentials", "Bills & home", ["electricity bill", "water bill", "phone recharge", "mobile recharge"], ["electricity", "wifi", "internet", "laundry", "utilities", "cleaning", "rent"]],
  ["essentials", "Other", ["travel insurance", "sim card"], ["visa", "insurance", "passport", "toiletries", "sunscreen"]],
  ["activities", "Sports", [], ["sports", "gym", "football", "cricket", "badminton", "tennis", "swimming"]],
  ["essentials", "Work & supplies", ["office supplies"], ["stationery", "printing", "coworking", "supplies"]],
  ["activities", "Education", [], ["tuition", "course", "class", "workshop", "textbook"]],
  ["shopping", "Gifts & donations", [], ["gift", "gifts", "donation", "donations", "charity"]],
];
export function suggestExpenseCategory(title, provider = "elsewhere") {
  const text = ` ${String(title).normalize("NFKC").toLocaleLowerCase("en-IN").replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
  let best = null, score = 0, tied = false;
  for (const [native, linked, phrases, words] of rules) {
    const points = phrases.reduce((n, phrase) => n + (text.includes(` ${phrase} `) ? 10 : 0), 0)
      + words.reduce((n, word) => n + (text.includes(` ${word} `) ? 1 : 0), 0);
    if (points > score) { best = provider === "sharepenny" ? linked : native; score = points; tied = false; }
    else if (points && points === score && best !== (provider === "sharepenny" ? linked : native)) tied = true;
  }
  return tied ? null : best;
}

// Reject whole invalid edits instead of turning "1e3" or "-50" into a different
// valid amount. Keep intermediate decimal typing; precision is checked on save.
export function bindDecimalInputs(root) {
  for (const input of root.querySelectorAll('input[inputmode="decimal"]')) {
    let previous = input.value;
    const valid = value => /^\d*(?:\.\d*)?$/.test(value);
    const proposed = text => input.value.slice(0, input.selectionStart ?? input.value.length) + text + input.value.slice(input.selectionEnd ?? input.value.length);
    input.addEventListener("beforeinput", event => {
      if (!event.isComposing && event.data != null && event.inputType.startsWith("insert") && !valid(proposed(event.data))) event.preventDefault();
    });
    input.addEventListener("paste", event => {
      if (!valid(proposed(event.clipboardData.getData("text")))) event.preventDefault();
    });
    input.addEventListener("input", () => {
      if (valid(input.value)) previous = input.value;
      else { const caret = input.selectionStart; input.value = previous; input.setSelectionRange(Math.min(caret ?? previous.length, previous.length), Math.min(caret ?? previous.length, previous.length)); }
    });
    input.addEventListener("blur", () => {
      const value = input.value.replace(/^\.(\d+)$/, "0.$1").replace(/^(\d+)\.$/, "$1");
      if (value !== input.value) { input.value = previous = value; input.dispatchEvent(new Event("input", { bubbles: true })); }
    });
  }
}

export function bindExpenseCategory(form, { provider = "elsewhere", existing = false } = {}) {
  const title = form.elements.namedItem(provider === "sharepenny" ? "description" : "title"), category = form.elements.namedItem("category");
  let manual = existing;
  category.addEventListener("change", () => { manual = true; });
  title.addEventListener("input", () => {
    if (manual) return;
    const suggestion = suggestExpenseCategory(title.value, provider);
    category.value = suggestion || (provider === "sharepenny" ? "Other" : "uncategorised");
  });
}
