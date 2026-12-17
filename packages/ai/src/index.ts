/**
 * @chessmind/ai: the explanation layer.
 *
 *  - It never produces evaluations. Facts come from the engine and the rules
 *    (`buildFacts`); a model only puts them into words.
 *  - Every claim must cite fact ids; `verifyClaims` drops (and counts) claims
 *    that name moves, numbers or squares the cited facts do not contain.
 *  - Providers: Ollama (local, e.g. Qwen or DeepSeek), any OpenAI-compatible
 *    server, Anthropic. Online providers are opt-in and use the user's own key.
 *  - Without any model, `builtinExplanation` turns the facts into plain text.
 */
export * from "./facts";
export * from "./verify";
export * from "./prompt";
export * from "./providers";
export * from "./explain";
export * from "./habit";
export * from "./localize";
