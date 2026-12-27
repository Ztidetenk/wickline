/** The AI services a visitor's own key can come from. Safe for the browser: no addresses to call and no secrets. */
export interface Provider {
  id: string; name: string;
  /** Where its keys are made. */
  keys: string;
  /** How its keys begin, for services whose keys can't be mistaken for another's. */
  starts?: RegExp;
}
export const PROVIDERS = [
  { id: "openai", name: "OpenAI", keys: "https://platform.openai.com/api-keys", starts: /^sk-(?:proj|svcacct|admin)-/ },
  { id: "anthropic", name: "Claude", keys: "https://platform.claude.com/settings/keys", starts: /^sk-ant-/ },
  { id: "google", name: "Gemini", keys: "https://aistudio.google.com/apikey", starts: /^AIza/ },
  { id: "openrouter", name: "OpenRouter", keys: "https://openrouter.ai/keys", starts: /^sk-or-/ },
  { id: "nvidia", name: "NVIDIA", keys: "https://build.nvidia.com", starts: /^nvapi-/ },
  { id: "groq", name: "Groq", keys: "https://console.groq.com/keys", starts: /^gsk_/ },
  { id: "xai", name: "Grok", keys: "https://console.x.ai", starts: /^xai-/ },
  { id: "deepseek", name: "DeepSeek", keys: "https://platform.deepseek.com/api_keys" },
  { id: "moonshot", name: "Kimi", keys: "https://platform.moonshot.ai/console/api-keys" },
  { id: "mistral", name: "Mistral", keys: "https://console.mistral.ai/api-keys" },
  { id: "qwen", name: "Qwen", keys: "https://modelstudio.console.alibabacloud.com" },
  { id: "zai", name: "GLM", keys: "https://z.ai/manage-apikey/apikey-list" },
  { id: "minimax", name: "MiniMax", keys: "https://platform.minimax.io" },
  { id: "perplexity", name: "Perplexity", keys: "https://www.perplexity.ai/settings/api", starts: /^pplx-/ },
  { id: "cohere", name: "Cohere", keys: "https://dashboard.cohere.com/api-keys" },
  { id: "together", name: "Together", keys: "https://api.together.ai/settings/api-keys", starts: /^tgp_v1_/ },
  { id: "fireworks", name: "Fireworks", keys: "https://app.fireworks.ai/settings/users/api-keys", starts: /^fw_/ },
  { id: "cerebras", name: "Cerebras", keys: "https://cloud.cerebras.ai", starts: /^csk-/ },
  { id: "sambanova", name: "SambaNova", keys: "https://cloud.sambanova.ai/apis" },
  { id: "huggingface", name: "Hugging Face", keys: "https://huggingface.co/settings/tokens", starts: /^hf_/ },
] as const satisfies readonly Provider[];
export type ProviderId = (typeof PROVIDERS)[number]["id"];
export const providerOf = (id: string) => (PROVIDERS as readonly Provider[]).find((p) => p.id === id);

/**
 * Pasting can bring along spaces, line breaks, quotes, or the "Bearer" that services show in front of a key in their examples.
 * None of them is ever part of a key.
 */
export const cleanKey = (raw: string) => raw.replace(/[\s"'`]+/g, "").replace(/^(?:authorization:)?bearer/i, "");
/** The service a key belongs to, or null when several use that style. A key is never tried on one service after another. */
export const guessProvider = (key: string): ProviderId | null => (PROVIDERS as readonly Provider[]).find((p) => p.starts?.test(key))?.id as ProviderId | undefined ?? null;
