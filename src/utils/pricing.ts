// ponytail: rates hardcoded per model prefix; upgrade path = load from config file or API

/**
 * Cost per 1M tokens in USD.
 * Model names matched by prefix (longest match wins).
 */
const PRICING: Array<{ prefix: string; input: number; output: number }> = [
  // Claude (Anthropic)
  { prefix: "claude-opus-4",        input: 15.00,  output: 75.00  },
  { prefix: "claude-sonnet-4",      input: 3.00,   output: 15.00  },
  { prefix: "claude-haiku-3-5",     input: 0.80,   output: 4.00   },
  { prefix: "claude-haiku-3",       input: 0.25,   output: 1.25   },
  { prefix: "claude-sonnet-3-5",    input: 3.00,   output: 15.00  },
  { prefix: "claude-sonnet-3",      input: 3.00,   output: 15.00  },
  { prefix: "claude-opus-3",        input: 15.00,  output: 75.00  },
  { prefix: "claude",               input: 3.00,   output: 15.00  }, // fallback
  // Gemini (Google)
  { prefix: "gemini-2.5-pro",       input: 1.25,   output: 10.00  },
  { prefix: "gemini-2.5-flash",     input: 0.30,   output: 2.50   },
  { prefix: "gemini-2.0-flash",     input: 0.10,   output: 0.40   },
  { prefix: "gemini-1.5-pro",       input: 1.25,   output: 5.00   },
  { prefix: "gemini-1.5-flash",     input: 0.075,  output: 0.30   },
  { prefix: "gemini-3.5-flash",     input: 0.075,  output: 0.30   }, // alias
  { prefix: "gemini",               input: 0.30,   output: 2.50   }, // fallback
  // OpenAI
  { prefix: "gpt-4o-mini",          input: 0.15,   output: 0.60   },
  { prefix: "gpt-4o",               input: 2.50,   output: 10.00  },
  { prefix: "gpt-4-turbo",          input: 10.00,  output: 30.00  },
  { prefix: "gpt-4",                input: 30.00,  output: 60.00  },
  { prefix: "gpt-3.5",              input: 0.50,   output: 1.50   },
  { prefix: "o1-mini",              input: 1.10,   output: 4.40   },
  { prefix: "o1",                   input: 15.00,  output: 60.00  },
  { prefix: "o3-mini",              input: 1.10,   output: 4.40   },
  { prefix: "o3",                   input: 10.00,  output: 40.00  },
  // DeepSeek (conservative cache-miss rates; cache-hit input may be lower)
  { prefix: "deepseek-v4-flash",    input: 0.14,   output: 0.28   },
  { prefix: "deepseek-v4-pro",      input: 0.435,  output: 0.87   },
  // notulic (9router alias — treated as gemini-2.5-flash equivalent)
  { prefix: "notulic",              input: 0.30,   output: 2.50   },
];

export interface TokenCost {
  inputCostUsd: number;
  outputCostUsd: number;
  totalCostUsd: number;
  ratePerMInputUsd: number;
  ratePerMOutputUsd: number;
}

export function calculateCost(
  model: string,
  usage: { promptTokens: number; completionTokens: number }
): TokenCost {
  const key = model.toLowerCase();
  // longest prefix match
  const rate = PRICING
    .filter(r => key.startsWith(r.prefix))
    .sort((a, b) => b.prefix.length - a.prefix.length)[0]
    ?? { input: 0, output: 0 };

  const inputCostUsd  = (usage.promptTokens     / 1_000_000) * rate.input;
  const outputCostUsd = (usage.completionTokens / 1_000_000) * rate.output;

  return {
    inputCostUsd,
    outputCostUsd,
    totalCostUsd: inputCostUsd + outputCostUsd,
    ratePerMInputUsd:  rate.input,
    ratePerMOutputUsd: rate.output,
  };
}

/** Format cost as USD string, e.g. "$0.0123" */
export function formatUsd(amount: number): string {
  if (amount === 0) return "$0.0000";
  if (amount < 0.0001) return `$${amount.toExponential(2)}`;
  return `$${amount.toFixed(4)}`;
}
