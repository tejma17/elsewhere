// Clipboard formatting repair only; never evaluate source text as JavaScript.
const doubleQuotes = new Set(['"', "“", "”", "„", "‟", "＂", "«", "»"]);
const singleQuotes = new Set(["'", "‘", "’"]);
const invisible = /[\u200b-\u200d\ufeff\u2060]/g;
const whitespace = /[\s\u00a0\u202f]/;
function layoutToken(text, index) {
  const tail = text.slice(index);
  if (tail[0] === "\\") {
    const match = /^\\[ \t]*(?:\r?\n|$)/.exec(tail);
    if (match)
      return {
        length: match[0].length,
        value: match[0].includes("\n") ? "\n" : "",
      };
  }
  if (tail[0] !== "&") return null;
  const entity = /^&(?:#(x[\da-f]+|\d+)|(nbsp|ensp|emsp|thinsp));/i.exec(tail);
  if (!entity) return null;
  const number = entity[1],
    code = number
      ? Number.parseInt(number.replace(/^x/i, ""), /^x/i.test(number) ? 16 : 10)
      : 32;
  if (
    !Number.isInteger(code) ||
    code > 0x10ffff ||
    !/\s/u.test(String.fromCodePoint(code))
  )
    return null;
  return {
    length: entity[0].length,
    value: code === 10 ? "\n" : code === 13 ? "\r" : code === 9 ? "\t" : " ",
  };
}
function skipLayout(text) {
  let i = 0;
  while (i < text.length) {
    if (/[\s\u200b-\u200d\ufeff\u2060]/.test(text[i])) {
      i++;
      continue;
    }
    const token = layoutToken(text, i);
    if (!token) break;
    i += token.length;
  }
  return text.slice(i);
}
export function preparePlanJson(input) {
  let text = skipLayout(input.trim()).replace(
    /[\u200b-\u200d\ufeff\u2060]+$/g,
    "",
  );
  if (text.startsWith("```")) {
    text = text.replace(/^```(?:json|javascript|js)?/i, "");
    const end = text.lastIndexOf("```");
    if (end >= 0 && !skipLayout(text.slice(end + 3))) text = text.slice(0, end);
  }
  return skipLayout(text).trimEnd();
}

// Prefer a layout-only pass for ordinary JSON, preserving literal entities,
// escaped quotes, newlines and backslashes inside names and notes exactly.
function repairPlanLayout(text) {
  let output = "",
    quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      output += c;
      if (c === "\\" && i + 1 < text.length) output += text[++i];
      else if (c === '"') quoted = false;
    } else if (c === '"') {
      quoted = true;
      output += c;
    } else {
      // Smart/encoded delimiters belong to the typography-aware fallback.
      if (
        doubleQuotes.has(c) ||
        singleQuotes.has(c) ||
        /^&(?:quot|ldquo|rdquo|#34|#x22);/i.test(text.slice(i))
      )
        return text;
      const token = layoutToken(text, i);
      if (token) {
        output += token.value;
        i += token.length - 1;
      } else if (!/[\u200b-\u200d\ufeff\u2060]/.test(c))
        output += whitespace.test(c) ? (/[\r\n\t]/.test(c) ? c : " ") : c;
    }
  }
  return output;
}
// Also works on an unfinished reply: clean the visible paste without inventing
// missing JSON, changing quoted notes, or waiting for the Review action.
export function cleanPlanReply(input) {
  return repairPlanLayout(preparePlanJson(input));
}
export function repairPlanJson(input) {
  const text = input.replace(
    /&(quot|ldquo|rdquo|#34|#x22);/gi,
    (_, name) => ({ ldquo: "“", rdquo: "”" })[name.toLowerCase()] || '"',
  );
  let output = "",
    style = null,
    nested = 0;
  const next = (start) => skipLayout(text.slice(start));
  const closes = (i) => {
    const rest = next(i + 1);
    if (!rest || /^[\]}:]/.test(rest)) return true;
    if (rest[0] !== ",") return false;
    return /^(?:["“”„‟＂«»‘’'\[{\]}-]|\d|true\b|false\b|null\b)/.test(
      skipLayout(rest.slice(1)),
    );
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (!style) {
      const token = layoutToken(text, i);
      if (token) {
        output += token.value;
        i += token.length - 1;
        continue;
      }
      if (invisible.test(c)) {
        invisible.lastIndex = 0;
        continue;
      }
      invisible.lastIndex = 0;
      if (doubleQuotes.has(c) || singleQuotes.has(c)) {
        style = c === '"' ? "ascii" : singleQuotes.has(c) ? "single" : "curly";
        nested = 0;
        output += '"';
      } else if (c === "," && /^[\]}]/.test(next(i + 1))) continue;
      else output += whitespace.test(c) ? (/[\r\n]/.test(c) ? c : " ") : c;
      continue;
    }
    if (c === "\\") {
      const following = text[++i];
      output += "\\" + (doubleQuotes.has(following) ? '"' : following || "");
      continue;
    }
    if (style === "ascii" && doubleQuotes.has(c) && c !== '"') {
      if (nested && ["”", "»"].includes(c)) {
        nested--;
        output += c;
      } else if (!nested && closes(i)) {
        output += '"';
        style = null;
      } else {
        if (["“", "„", "«"].includes(c)) nested++;
        output += c;
      }
      continue;
    }
    const quote =
      style === "ascii"
        ? c === '"'
        : style === "single"
          ? singleQuotes.has(c)
          : doubleQuotes.has(c);
    if (quote) {
      if (nested && (c === "”" || c === "»" || closes(i))) {
        nested--;
        output += c === '"' ? '\\"' : c;
      } else if (!nested && closes(i)) {
        output += '"';
        style = null;
      } else {
        if (style === "curly" && ["“", "„", "«"].includes(c)) nested++;
        output += c === '"' ? '\\"' : c;
      }
    } else if (c === '"') output += '\\"';
    else
      output +=
        c === "\n" ? "\\n" : c === "\r" ? "\\r" : c === "\t" ? "\\t" : c;
  }
  return output;
}

export function readPlanJson(input) {
  const text = preparePlanJson(input);
  try {
    return { data: JSON.parse(text), repaired: false };
  } catch {
    try {
      return { data: JSON.parse(repairPlanLayout(text)), repaired: true };
    } catch {
      /* Try the existing smart-quote repair next. */
    }
    try {
      return { data: JSON.parse(repairPlanJson(text)), repaired: true };
    } catch {
      throw new Error(
        "The AI reply is not complete JSON. Copy the full reply using our formatting prompt; common copied spacing, line breaks and smart quotes are handled automatically.",
      );
    }
  }
}
