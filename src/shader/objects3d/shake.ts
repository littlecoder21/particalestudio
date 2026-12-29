/**
 * Small GLSL shrinker used by the preview and the export alike:
 *   1. resolves #ifdef / #if blocks,
 *   2. drops every function, uniform and constant that main() never reaches,
 *   3. strips comments and needless whitespace.
 * It only understands the plain GLSL this app writes (no `#include`, no line continuations).
 */

/* ───────────── preprocessor ───────────── */

function evaluate(source: string, defines: Map<string, string>): number {
  const tokens = source
    .replace(/defined\s*\(\s*(\w+)\s*\)|defined\s+(\w+)/g, (_, a, b) => (defines.has(a ?? b) ? "1" : "0"))
    .replace(/[A-Za-z_]\w*/g, (name) => {
      const value = defines.get(name)?.trim();
      return value && /^-?\d+$/.test(value) ? value : "0";
    })
    .match(/\d+|\|\||&&|==|!=|<=|>=|[<>!()+\-]/g) ?? [];
  let at = 0;
  const levels = [["||"], ["&&"], ["==", "!="], ["<", ">", "<=", ">="], ["+", "-"]];
  function unary(): number {
    const token = tokens[at++];
    if (token === "!") return unary() ? 0 : 1;
    if (token === "-") return -unary();
    if (token === "(") {
      const value = binary(0);
      at++;
      return value;
    }
    return Number(token);
  }
  function binary(level: number): number {
    if (level === levels.length) return unary();
    let value = binary(level + 1);
    while (levels[level].includes(tokens[at])) {
      const op = tokens[at++], right = binary(level + 1);
      if (op === "||") value = value || right ? 1 : 0;
      else if (op === "&&") value = value && right ? 1 : 0;
      else if (op === "==") value = value === right ? 1 : 0;
      else if (op === "!=") value = value !== right ? 1 : 0;
      else if (op === "<") value = value < right ? 1 : 0;
      else if (op === ">") value = value > right ? 1 : 0;
      else if (op === "<=") value = value <= right ? 1 : 0;
      else if (op === ">=") value = value >= right ? 1 : 0;
      else if (op === "+") value += right;
      else value -= right;
    }
    return value;
  }
  return binary(0);
}

interface Preprocessed {
  version: string;
  defines: Map<string, string>;
  /** the text after each `#define NAME` */
  lines: Map<string, string>;
  code: string;
}

function preprocess(source: string): Preprocessed {
  const clean = source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, " ");
  const defines = new Map<string, string>();
  const lines = new Map<string, string>();
  const out: string[] = [];
  /* one entry per open block: is this branch live, has any branch run, is the parent live */
  const stack: { live: boolean; done: boolean; parent: boolean }[] = [];
  const live = () => stack.length === 0 || stack[stack.length - 1].live;
  let version = "";

  for (const raw of clean.split("\n")) {
    const line = raw.trim();
    if (line[0] !== "#") {
      if (live() && line) out.push(line);
      continue;
    }
    const [, word, rest = ""] = /^#\s*(\w+)\s*(.*)$/.exec(line) ?? [, ""];
    if (word === "ifdef" || word === "ifndef" || word === "if") {
      const parent = live();
      const test = word === "if" ? parent && !!evaluate(rest, defines) : parent && defines.has(rest.trim()) === (word === "ifdef");
      stack.push({ live: test, done: test, parent });
    } else if (word === "elif" || word === "else") {
      const top = stack[stack.length - 1];
      top.live = top.parent && !top.done && (word === "else" || !!evaluate(rest, defines));
      top.done = top.done || top.live;
    } else if (word === "endif") {
      stack.pop();
    } else if (live()) {
      if (word === "version") version = line;
      else if (word === "define") {
        const name = /^\w+/.exec(rest)?.[0] ?? "";
        defines.set(name, rest.slice(name.length));
        lines.set(name, rest);
      } else out.push(line);
    }
  }
  return { version, defines, lines, code: out.join("\n") };
}

/* ───────────── dead code ───────────── */

const TOKEN = /\s+|0[xX][\da-fA-F]+[uU]?|(?:\d+\.\d*|\.\d+|\d+)(?:[eE][+-]?\d+)?[uUfF]?|[A-Za-z_]\w*|<<=|>>=|\+\+|--|\+=|-=|\*=|\/=|%=|&=|\|=|\^=|==|!=|<=|>=|&&|\|\||\^\^|<<|>>|./g;

const QUALIFIERS = new Set(["uniform", "const", "highp", "mediump", "lowp", "flat", "smooth", "centroid", "invariant"]);

interface Declaration {
  tokens: string[];
  names: string[];
  /** interface and precision lines are always kept */
  keep: boolean;
}

function declarations(tokens: string[]): Declaration[] {
  const found: Declaration[] = [];
  let start = 0, brace = 0, paren = 0, isFunction = false;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === "(") paren++;
    else if (t === ")") paren--;
    else if (t === "{") {
      if (brace === 0 && tokens[i - 1] === ")") isFunction = true;
      brace++;
    } else if (t === "}") brace--;
    const ends = brace === 0 && paren === 0 && (t === ";" || (t === "}" && isFunction));
    if (!ends) continue;
    found.push(describe(tokens.slice(start, i + 1), isFunction));
    start = i + 1;
    isFunction = false;
  }
  return found;
}

function describe(tokens: string[], isFunction: boolean): Declaration {
  const head = tokens[0];
  if (head === "precision" || head === "in" || head === "out" || head === "layout") return { tokens, names: [], keep: true };
  if (head === "struct") return { tokens, names: [tokens[1]], keep: false };
  let i = 0;
  while (QUALIFIERS.has(tokens[i])) i++;
  if (isFunction || tokens[i + 2] === "(") return { tokens, names: [tokens[i + 1]], keep: false };
  /* `type a = 1., b[3];` declares a and b */
  const names: string[] = [];
  let depth = 0, expect = true;
  for (let k = i + 1; k < tokens.length; k++) {
    const t = tokens[k];
    if (t === "(" || t === "[") depth++;
    else if (t === ")" || t === "]") depth--;
    else if (depth === 0 && t === ",") expect = true;
    else if (expect) {
      names.push(t);
      expect = false;
    }
  }
  return { tokens, names, keep: false };
}

/* ───────────── printing ───────────── */

const WORD = /[\w]$/;
const GLUE = /[+\-*/<>=!&|^%]$/;

function print(tokens: string[]): string {
  let out = "", previous = "";
  for (let t of tokens) {
    if (/^(?:\d+\.\d*|\.\d+)$/.test(t)) {
      t = t.replace(/(\.\d*?)0+$/, "$1").replace(/^0+(?=\.\d)/, "");
      if (t === ".") t = "0.";
    }
    const collide = (WORD.test(previous) || /^\d+\.$/.test(previous)) && /^[\w]|^\.\d/.test(t);
    if (collide || (GLUE.test(previous) && /^[+\-*/<>=&|^]/.test(t))) out += " ";
    out += t;
    if (t === ";" || t === "{" || t === "}") out += "\n";
    previous = out.endsWith("\n") ? "" : t;
  }
  return out.replace(/(for\([^\n]*;)\n([^\n]*;)\n/g, "$1$2").replace(/\n$/, "");
}

export function shakeGlsl(source: string): string {
  const { version, lines, code } = preprocess(source);
  const all = declarations((code.match(TOKEN) ?? []).filter((t) => t.trim() !== ""));
  const byName = new Map<string, Declaration[]>();
  for (const d of all) for (const name of d.names) byName.set(name, [...(byName.get(name) ?? []), d]);

  const used = new Set<Declaration>();
  const usedDefines = new Set<string>();
  const seen = new Set<string>();
  const queue = ["main"];
  const scan = (tokens: string[]) => {
    for (let i = 0; i < tokens.length; i++) {
      if (/^[A-Za-z_]/.test(tokens[i]) && tokens[i - 1] !== ".") queue.push(tokens[i]);
    }
  };
  for (const d of all) if (d.keep) scan(d.tokens);
  while (queue.length) {
    const name = queue.pop() as string;
    if (seen.has(name)) continue;
    seen.add(name);
    const define = lines.get(name);
    if (define !== undefined) {
      usedDefines.add(name);
      scan(define.slice(name.length).match(TOKEN) ?? []);
    }
    for (const d of byName.get(name) ?? []) {
      if (used.has(d)) continue;
      used.add(d);
      scan(d.tokens);
    }
  }

  const head = [version, ...[...lines.keys()].filter((n) => usedDefines.has(n)).map((n) => `#define ${lines.get(n)}`)];
  const body = print(all.filter((d) => d.keep || used.has(d)).flatMap((d) => d.tokens));
  return [...head.filter(Boolean), body].join("\n");
}
