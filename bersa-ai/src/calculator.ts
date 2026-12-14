/**
 * Safe deterministic calculator for explicit arithmetic requests.
 * It intentionally supports arithmetic only; it never evaluates JavaScript.
 */
function tokenize(expression: string): string[] | null {
  const normalized = expression.replace(/[×x]/gi, "*").replace(/÷/g, "/").replace(/,/g, ".");
  const tokens = normalized.match(/\d+(?:\.\d*)?|\.\d+|[()+\-*/^]/g);
  if (!tokens || tokens.join("") !== normalized.replace(/\s+/g, "")) return null;
  return tokens;
}

class ArithmeticParser {
  private position = 0;
  constructor(private readonly tokens: string[]) {}

  parse(): number {
    const value = this.additive();
    if (this.position !== this.tokens.length) throw new Error("Expression incomplète.");
    if (!Number.isFinite(value)) throw new Error("Résultat non fini.");
    return value;
  }

  private additive(): number {
    let value = this.multiplicative();
    while (this.peek() === "+" || this.peek() === "-") {
      const operator = this.take();
      const right = this.multiplicative();
      value = operator === "+" ? value + right : value - right;
    }
    return value;
  }

  private multiplicative(): number {
    let value = this.power();
    while (this.peek() === "*" || this.peek() === "/") {
      const operator = this.take();
      const right = this.power();
      if (operator === "/" && right === 0) throw new Error("La division par zéro est impossible.");
      value = operator === "*" ? value * right : value / right;
    }
    return value;
  }

  private power(): number {
    const value = this.unary();
    if (this.peek() === "^") {
      this.take();
      return value ** this.power();
    }
    return value;
  }

  private unary(): number {
    if (this.peek() === "+") { this.take(); return this.unary(); }
    if (this.peek() === "-") { this.take(); return -this.unary(); }
    return this.primary();
  }

  private primary(): number {
    const token = this.take();
    if (token === "(") {
      const value = this.additive();
      if (this.take() !== ")") throw new Error("Parenthèse fermante manquante.");
      return value;
    }
    if (!/^\d+(?:\.\d*)?$|^\.\d+$/.test(token)) throw new Error("Expression arithmétique invalide.");
    const value = Number(token);
    if (!Number.isFinite(value)) throw new Error("Nombre invalide.");
    return value;
  }

  private peek(): string | undefined { return this.tokens[this.position]; }
  private take(): string { const token = this.tokens[this.position]; if (token === undefined) throw new Error("Expression incomplète."); this.position += 1; return token; }
}

/** Returns a result only when the user clearly asks to calculate an arithmetic expression. */
export function calculateExplicitRequest(prompt: string): string | null {
  const match = prompt.trim().match(/^(?:calcule(?:r)?|combien\s+font|fais\s+le\s+calcul\s+de)\s*[:：]?\s*(.+)$/i);
  if (!match?.[1] || match[1].length > 160) return null;
  const expression = match[1].trim().replace(/[?=]+$/, "").trim();
  const tokens = tokenize(expression);
  if (!tokens) return null;
  try {
    const result = new ArithmeticParser(tokens).parse();
    const formatted = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 10 }).format(result);
    return `Calcul effectué localement\n\n${expression} = ${formatted}`;
  } catch (error) {
    return error instanceof Error ? error.message : "Calcul impossible.";
  }
}
