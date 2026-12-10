export type WhenExpression =
  | { readonly kind: "and" | "or"; readonly operands: readonly WhenExpression[] }
  | { readonly kind: "not"; readonly operand: WhenExpression }
  | { readonly kind: "defined"; readonly key: string }
  | {
      readonly kind: "equals" | "notEquals";
      readonly key: string;
      readonly value: string | boolean;
    }
  | { readonly kind: "matches"; readonly key: string; readonly pattern: RegExp };

type Token =
  | { readonly kind: "(" | ")" | "&&" | "||" | "!" | "==" | "!=" | "=~" }
  | { readonly kind: "word" | "string"; readonly text: string }
  | { readonly kind: "regex"; readonly pattern: RegExp };

const operators = ["&&", "||", "==", "!=", "=~", "(", ")", "!"] as const;

function readRegex(source: string, start: number): { token: Token; end: number } {
  let index = start + 1;
  let inClass = false;
  while (index < source.length) {
    const char = source[index];
    if (char === "\\") index++;
    else if (char === "[") inClass = true;
    else if (char === "]") inClass = false;
    else if (char === "/" && !inClass) break;
    index++;
  }
  const flags = /^[a-z]*/.exec(source.slice(index + 1))?.[0] ?? "";
  return {
    token: { kind: "regex", pattern: new RegExp(source.slice(start + 1, index), flags) },
    end: index + 1 + flags.length,
  };
}

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let index = 0;
  while (index < source.length) {
    const rest = source.slice(index);
    const space = /^\s+/.exec(rest);
    if (space !== null) {
      index += space[0].length;
      continue;
    }
    if (rest.startsWith("/") && tokens.at(-1)?.kind === "=~") {
      const { token, end } = readRegex(source, index);
      tokens.push(token);
      index = end;
      continue;
    }
    const operator = operators.find((candidate) => rest.startsWith(candidate));
    if (operator !== undefined) {
      tokens.push({ kind: operator });
      index += operator.length;
      continue;
    }
    const quoted = /^'([^']*)'/.exec(rest);
    const word = /^[^\s()!=&|']+/.exec(rest);
    if (quoted?.[1] !== undefined) {
      tokens.push({ kind: "string", text: quoted[1] });
      index += quoted[0].length;
    } else if (word !== null) {
      tokens.push({ kind: "word", text: word[0] });
      index += word[0].length;
    } else {
      throw new Error(`unexpected character in when clause at ${index}: ${source}`);
    }
  }
  return tokens;
}

function literal(token: Token | undefined): string | boolean {
  if (token?.kind !== "word" && token?.kind !== "string")
    throw new Error("expected a value in when clause");
  if (token.kind === "word" && token.text === "true") return true;
  if (token.kind === "word" && token.text === "false") return false;
  return token.text;
}

export function parseWhen(source: string): WhenExpression {
  const tokens = tokenize(source);
  let position = 0;
  const peek = () => tokens[position];
  const next = () => tokens[position++];

  function primary(): WhenExpression {
    const token = next();
    if (token?.kind === "!") return { kind: "not", operand: primary() };
    if (token?.kind === "(") {
      const inner = disjunction();
      if (next()?.kind !== ")") throw new Error(`unbalanced parentheses in when clause: ${source}`);
      return inner;
    }
    if (token?.kind !== "word") throw new Error(`expected a context key in when clause: ${source}`);
    const operator = peek()?.kind;
    if (operator === "==" || operator === "!=") {
      next();
      return {
        kind: operator === "==" ? "equals" : "notEquals",
        key: token.text,
        value: literal(next()),
      };
    }
    if (operator === "=~") {
      next();
      const pattern = next();
      if (pattern?.kind !== "regex")
        throw new Error(`expected a regex after =~ in when clause: ${source}`);
      return { kind: "matches", key: token.text, pattern: pattern.pattern };
    }
    return { kind: "defined", key: token.text };
  }

  function sequence(
    kind: "and" | "or",
    separator: "&&" | "||",
    operand: () => WhenExpression,
  ): WhenExpression {
    const operands = [operand()];
    while (peek()?.kind === separator) {
      next();
      operands.push(operand());
    }
    return operands.length === 1 && operands[0] !== undefined ? operands[0] : { kind, operands };
  }

  function disjunction(): WhenExpression {
    return sequence("or", "||", () => sequence("and", "&&", primary));
  }

  const expression = disjunction();
  if (position !== tokens.length) throw new Error(`trailing tokens in when clause: ${source}`);
  return expression;
}

function looselyEquals(value: unknown, expected: string | boolean): boolean {
  if (value === undefined || value === null) return false;
  return String(value) === String(expected);
}

export function evaluateWhen(
  expression: WhenExpression,
  lookup: (key: string) => unknown,
): boolean {
  switch (expression.kind) {
    case "and":
      return expression.operands.every((operand) => evaluateWhen(operand, lookup));
    case "or":
      return expression.operands.some((operand) => evaluateWhen(operand, lookup));
    case "not":
      return !evaluateWhen(expression.operand, lookup);
    case "defined":
      return Boolean(lookup(expression.key));
    case "equals":
      return looselyEquals(lookup(expression.key), expression.value);
    case "notEquals":
      return !looselyEquals(lookup(expression.key), expression.value);
    case "matches":
      return expression.pattern.test(String(lookup(expression.key)));
  }
}
