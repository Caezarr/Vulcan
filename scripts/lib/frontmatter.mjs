// Minimal frontmatter reader for Vulcan markdown files. No dependencies.
// Supports the subset the repo uses: `key: value`, quoted strings, `# comments`,
// inline lists `[a, "b"]`, booleans, integers, and one level of nested maps.

// Split an inline list on commas that are not inside quotes: [a, "b, c"] -> 2 items.
function splitList(inner) {
  const items = [];
  let cur = "";
  let quote = null;
  for (const ch of inner) {
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === ",") {
      items.push(cur);
      cur = "";
      continue;
    }
    cur += ch;
  }
  if (quote) throw new Error(`unterminated quote in list: [${inner}]`);
  items.push(cur);
  return items;
}

function scalar(raw) {
  let v = raw.trim();
  if (!v.startsWith('"') && !v.startsWith("'")) v = v.replace(/\s+#.*$/, "").trim();
  if (v.startsWith("[") && v.endsWith("]")) {
    const inner = v.slice(1, -1).trim();
    return inner ? splitList(inner).map((x) => scalar(x)) : [];
  }
  if (/^"(.*)"$/.test(v) || /^'(.*)'$/.test(v)) return v.slice(1, -1);
  if (v === "true") return true;
  if (v === "false") return false;
  if (/^-?\d+$/.test(v)) return Number(v);
  return v;
}

/** @returns {{ data: Record<string, unknown> | null, body: string }} */
export function parseFrontmatter(source) {
  // Editors on Windows (and some HTTP clients) prefix UTF-8 files with U+FEFF.
  if (source.charCodeAt(0) === 0xfeff) source = source.slice(1);
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(source);
  if (!m) return { data: null, body: source };
  const data = {};
  let parent = null;
  for (const line of m[1].split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    const nested = /^\s+/.test(line);
    const idx = line.indexOf(":");
    if (idx < 0) throw new Error(`malformed frontmatter line: "${line}"`);
    const key = line.slice(0, idx).trim();
    const rest = line.slice(idx + 1);
    if (!key) throw new Error(`empty key in frontmatter line: "${line}"`);
    if (nested) {
      if (!parent) throw new Error(`indented key "${key}" without a parent`);
      if (Object.hasOwn(data[parent], key)) throw new Error(`duplicate key "${parent}.${key}"`);
      data[parent][key] = scalar(rest);
      continue;
    }
    // A repeated key used to silently overwrite the first value.
    if (Object.hasOwn(data, key)) throw new Error(`duplicate key "${key}"`);
    if (rest.trim() === "" || rest.trim().startsWith("#")) {
      data[key] = {};
      parent = key;
    } else {
      data[key] = scalar(rest);
      parent = null;
    }
  }
  return { data, body: source.slice(m[0].length) };
}
