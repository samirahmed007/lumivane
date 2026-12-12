import type { Cap, McpServer, ModelInfo, Provider, Skill } from "./types";

/* ───────────── Model classification heuristics ───────────── */
export function classify(id: string, raw?: Record<string, unknown>): Pick<ModelInfo, "kinds" | "vision" | "reasoning" | "tools"> {
  const s = id.toLowerCase();
  const kinds: Cap[] = [];
  const rawType = String(raw?.model_type || raw?.type || "").toLowerCase();
  const isVideo = /(video|sora|veo|kling|runway|luma|ray-?2|hunyuan-?video|cogvideo|ltx|pika|hailuo|seedance|wan-?\d|wan\/|minimax\/video|mochi|svd|t2v|i2v)/.test(s) || rawType.includes("video");
  const isImage = !isVideo && (/(image|flux|dall-?e|sdxl|imagen|stable-?diffusion|sd3|sd-|sana|recraft|midjourney|ideogram|kontext|playground-v|photon|nano-?banana|gpt-image|seedream|janus|turbo$)/.test(s) || rawType.includes("image"));
  const isEmbed = /(embed|rerank|bge-|e5-)/.test(s) || rawType.includes("embed");
  const isAudio = /(whisper|tts|speech|audio|transcribe|voice|music)/.test(s) && !/(gpt-4o-audio)/.test(s);
  if (isVideo) kinds.push("video");
  else if (isImage) kinds.push("image");
  else if (isEmbed) kinds.push("embedding");
  else if (isAudio) kinds.push("audio");
  else kinds.push("chat");
  const vision = kinds[0] === "chat" && /(vision|-vl|vl-|gpt-4o|gpt-4\.1|gpt-5|gpt-6|gemini|claude|llava|pixtral|llama-?4|llama-3\.2-(11|90)b|qwen.*vl|omni|grok-.*vision|gemma-?3|mistral-(small|medium)|kimi-k2\.5|glm-4\.\dv)/.test(s);
  const reasoning = kinds[0] === "chat" && /(r1|o1|o3|o4|reason|think|qwq|deepseek-v3\.[12]|gpt-oss|gpt-5|gpt-6|claude-(opus|sonnet)-[45]|gemini-2\.5|gemini-3|grok-[34]|glm-4\.[567]|kimi-k2-thinking|magistral|qwen3)/.test(s);
  const tools = kinds[0] === "chat";

  /* The provider often knows better than the name: many catalogues answer with
     the real capabilities of a model. They win over the guess. */
  const cap = (raw?.capabilities || raw?.capability || {}) as Record<string, unknown>;
  const flag = (...keys: string[]): boolean | undefined => {
    for (const k of keys) {
      const v = raw?.[k] ?? cap[k];
      if (typeof v === "boolean") return v;
      if (v === "true") return true;
      if (v === "false") return false;
    }
    return undefined;
  };
  const out = String(raw?.output_modalities || "").toLowerCase();
  const inp = String(raw?.input_modalities || "").toLowerCase();
  const arch = (raw?.architecture || {}) as Record<string, unknown>;
  const params = (Array.isArray(raw?.supported_parameters) ? (raw?.supported_parameters as unknown[]).map((x) => String(x).toLowerCase()) : [] as string[]);
  const hasOut = (k: string) => (Array.isArray(raw?.output_modalities) ? (raw?.output_modalities as string[]).some((x) => String(x).toLowerCase() === k) : out.includes(k));
  const hasIn = (k: string) =>
    Array.isArray(raw?.input_modalities)
      ? (raw?.input_modalities as string[]).some((x) => String(x).toLowerCase() === k)
      : Array.isArray(arch.input_modalities)
        ? (arch.input_modalities as string[]).some((x) => String(x).toLowerCase() === k)
        : inp.includes(k);
  const supports = (k: string) => params.includes(k) || params.includes(`${k}_input`);

  const kindsOut: Cap[] = [];
  if (hasOut("image")) kindsOut.push("image");
  if (hasOut("video")) kindsOut.push("video");
  if (hasOut("audio") || hasOut("speech")) kindsOut.push("audio");
  if (hasOut("text") || hasOut("chat")) kindsOut.push("chat");
  if (hasOut("embedding")) kindsOut.push("embedding");

  return {
    // the answer of the provider replaces the guess when it says something
    kinds: kindsOut.length ? kindsOut : kinds,
    vision: flag("vision", "supports_vision", "image_input") ?? (kindsOut.includes("chat") && hasIn("image")) ?? (kindsOut.includes("chat") && supports("vision")) ?? vision,
    reasoning: flag("reasoning", "supports_reasoning") ?? (kindsOut.includes("chat") && supports("reasoning")) ?? (kindsOut.includes("chat") ? reasoning : false),
    tools: flag("tools", "supports_tools", "tool_use", "function_calling") ?? (kindsOut.includes("chat") && supports("tools")) ?? (kindsOut.includes("chat") ? tools : false),
  };
}

export function mkModel(id: string, raw?: Record<string, unknown>, enabled = true): ModelInfo {
  const c = classify(id, raw);
  const ctx = Number(raw?.context_length || raw?.context_window || raw?.max_context_length || raw?.max_input_tokens || (raw?.top_provider as Record<string, unknown> | undefined)?.context_length || 0) || undefined;
  const maxOut = Number(raw?.max_output_tokens || raw?.max_completion_tokens || raw?.output_token_limit || 0) || undefined;
  return {
    id,
    name: typeof raw?.name === "string" && raw.name !== id ? (raw.name as string) : typeof raw?.display_name === "string" ? (raw.display_name as string) : undefined,
    kinds: c.kinds,
    enabled,
    vision: c.vision,
    reasoning: c.reasoning,
    tools: c.tools,
    contextWindow: ctx,
    maxOutput: maxOut,
  };
}

/* ───────────── Provider presets ───────────── */
type PP = Partial<Provider> & Pick<Provider, "id" | "name" | "baseUrl" | "category" | "requiresKey">;
function P(p: PP, seed: string[] = []): Provider {
  return {
    enabled: false,
    builtin: true,
    endpoints: { chat: "/chat/completions", models: "/models" },
    models: seed.map((m) => mkModel(m)),
    ...p,
  } as Provider;
}

export const PRESET_PROVIDERS: Provider[] = [
  P(
    {
      id: "apisfreellm",
      name: "APIsFreeLLM",
      description: "Completely free, no login, no API key. OpenAI-compatible (free-ai).",
      baseUrl: "https://api.apisfreellm.com/v1",
      category: "free-nokey",
      requiresKey: false,
      enabled: true,
      defaultModel: "free-ai",
      docsUrl: "https://apisfreellm.com",
    },
    ["free-ai"],
  ),
  P(
    {
      id: "pollinations",
      name: "Pollinations",
      description: "Free, anonymous text + image generation. No key required.",
      baseUrl: "https://text.pollinations.ai",
      category: "free-nokey",
      requiresKey: false,
      enabled: true,
      endpoints: { chat: "/openai", models: "/models", image: "https://image.pollinations.ai/prompt/{prompt}" },
      modelsKind: "pollinations",
      imageKind: "pollinations",
      docsUrl: "https://pollinations.ai",
    },
    ["openai-fast", "flux", "turbo"],
  ),
  P(
    {
      id: "chat-at",
      name: "ch.at",
      description: "Anonymous free universal chat endpoint. No account, no key.",
      baseUrl: "https://ch.at/v1",
      category: "free-nokey",
      requiresKey: false,
      enabled: true,
      defaultModel: "gpt-4o",
      docsUrl: "https://ch.at",
    },
    ["gpt-4o"],
  ),
  P(
    {
      id: "llm7",
      name: "LLM7.io",
      description: "Free anonymous inference (key optional for higher limits). OpenAI-compatible.",
      baseUrl: "https://api.llm7.io/v1",
      category: "free-nokey",
      requiresKey: false,
      keyOptional: true,
      enabled: false,
      docsUrl: "https://llm7.io",
      notes: "Anonymous token 'unused' is sent when no key is configured.",
    },
    [],
  ),
  P({ id: "ollama", name: "Ollama (local)", description: "Local models on this machine. No key.", baseUrl: "http://localhost:11434/v1", category: "local", requiresKey: false, docsUrl: "https://ollama.com" }),
  P({ id: "lmstudio", name: "LM Studio (local)", description: "Local server from LM Studio.", baseUrl: "http://localhost:1234/v1", category: "local", requiresKey: false, docsUrl: "https://lmstudio.ai" }),
  P(
    {
      id: "openrouter",
      name: "OpenRouter",
      description: "Hundreds of models, many ':free'. API key required (free signup).",
      baseUrl: "https://openrouter.ai/api/v1",
      category: "free-key",
      requiresKey: true,
      keyUrl: "https://openrouter.ai/keys",
      docsUrl: "https://openrouter.ai/docs",
    },
    ["deepseek/deepseek-chat-v3.1:free", "meta-llama/llama-3.3-70b-instruct:free", "qwen/qwen3-coder:free"],
  ),
  P(
    {
      id: "groq",
      name: "Groq",
      description: "Ultra-fast inference with a generous free tier.",
      baseUrl: "https://api.groq.com/openai/v1",
      category: "free-key",
      requiresKey: true,
      keyUrl: "https://console.groq.com/keys",
    },
    ["llama-3.3-70b-versatile", "openai/gpt-oss-120b", "qwen/qwen3-32b"],
  ),
  P(
    { id: "cerebras", name: "Cerebras", description: "Fast free-tier inference.", baseUrl: "https://api.cerebras.ai/v1", category: "free-key", requiresKey: true, keyUrl: "https://cloud.cerebras.ai" },
    ["llama-3.3-70b", "gpt-oss-120b", "qwen-3-coder-480b"],
  ),
  P(
    {
      id: "gemini",
      name: "Google Gemini",
      description: "Gemini via OpenAI-compatible endpoint. Free tier available.",
      baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
      category: "free-key",
      requiresKey: true,
      keyUrl: "https://aistudio.google.com/apikey",
      endpoints: { chat: "/chat/completions", models: "/models", image: "/images/generations" },
      imageKind: "openai",
    },
    ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.0-flash"],
  ),
  P(
    { id: "mistral", name: "Mistral AI", description: "Free experimentation tier.", baseUrl: "https://api.mistral.ai/v1", category: "free-key", requiresKey: true, keyUrl: "https://console.mistral.ai/api-keys" },
    ["mistral-large-latest", "codestral-latest", "mistral-small-latest"],
  ),
  P(
    { id: "nvidia", name: "NVIDIA NIM", description: "Free credits for hosted open models.", baseUrl: "https://integrate.api.nvidia.com/v1", category: "free-key", requiresKey: true, keyUrl: "https://build.nvidia.com" },
    ["meta/llama-3.3-70b-instruct", "deepseek-ai/deepseek-r1"],
  ),
  P(
    { id: "github", name: "GitHub Models", description: "Free with a GitHub token.", baseUrl: "https://models.github.ai/inference", category: "free-key", requiresKey: true, keyUrl: "https://github.com/settings/tokens", endpoints: { chat: "/chat/completions", models: "https://models.github.ai/catalog/models" } },
    ["openai/gpt-4.1", "openai/gpt-4o-mini"],
  ),
  P(
    { id: "sambanova", name: "SambaNova", description: "Free tier fast inference.", baseUrl: "https://api.sambanova.ai/v1", category: "free-key", requiresKey: true, keyUrl: "https://cloud.sambanova.ai" },
    ["Meta-Llama-3.3-70B-Instruct", "DeepSeek-V3.1"],
  ),
  P(
    { id: "huggingface", name: "Hugging Face", description: "Inference providers router.", baseUrl: "https://router.huggingface.co/v1", category: "free-key", requiresKey: true, keyUrl: "https://huggingface.co/settings/tokens" },
    ["meta-llama/Llama-3.3-70B-Instruct", "Qwen/Qwen3-235B-A22B"],
  ),
  P(
    { id: "zai", name: "Z.AI (GLM)", description: "GLM models (GLM-4.5-Flash is free).", baseUrl: "https://api.z.ai/api/paas/v4", category: "free-key", requiresKey: true, keyUrl: "https://z.ai/manage-apikey/apikey-list" },
    ["glm-4.5-flash", "glm-4.6", "glm-4.5"],
  ),
  P(
    { id: "cohere", name: "Cohere", description: "Trial key for Command models.", baseUrl: "https://api.cohere.ai/compatibility/v1", category: "free-key", requiresKey: true, keyUrl: "https://dashboard.cohere.com/api-keys" },
    ["command-a-03-2025", "command-r-plus"],
  ),
  P(
    {
      id: "openai",
      name: "OpenAI",
      description: "GPT chat, image (gpt-image / DALL·E) and Sora video.",
      baseUrl: "https://api.openai.com/v1",
      category: "paid",
      requiresKey: true,
      keyUrl: "https://platform.openai.com/api-keys",
      endpoints: { chat: "/chat/completions", models: "/models", image: "/images/generations", imageEdit: "/images/edits", video: "/videos", videoStatus: "/videos/{id}" },
      imageKind: "openai",
      videoKind: "openai",
    },
    ["gpt-4.1", "gpt-4o", "gpt-4o-mini", "o4-mini", "gpt-image-1", "dall-e-3", "sora-2"],
  ),
  P(
    { id: "anthropic", name: "Anthropic (Claude)", description: "Claude via the OpenAI-compatible layer.", baseUrl: "https://api.anthropic.com/v1", category: "paid", requiresKey: true, keyUrl: "https://console.anthropic.com/settings/keys", headers: { "anthropic-version": "2023-06-01" } },
    ["claude-opus-4-1", "claude-sonnet-4-5", "claude-haiku-4-5"],
  ),
  P({ id: "deepseek", name: "DeepSeek", description: "DeepSeek chat & reasoner.", baseUrl: "https://api.deepseek.com/v1", category: "paid", requiresKey: true, keyUrl: "https://platform.deepseek.com/api_keys" }, ["deepseek-chat", "deepseek-reasoner"]),
  P({ id: "xai", name: "xAI (Grok)", description: "Grok models.", baseUrl: "https://api.x.ai/v1", category: "paid", requiresKey: true, keyUrl: "https://console.x.ai", endpoints: { chat: "/chat/completions", models: "/models", image: "/images/generations" }, imageKind: "openai" }, ["grok-4", "grok-3-mini", "grok-2-image"]),
  P(
    { id: "together", name: "Together AI", description: "Open models, FLUX images.", baseUrl: "https://api.together.xyz/v1", category: "paid", requiresKey: true, keyUrl: "https://api.together.ai/settings/api-keys", endpoints: { chat: "/chat/completions", models: "/models", image: "/images/generations" }, imageKind: "openai" },
    ["meta-llama/Llama-3.3-70B-Instruct-Turbo", "black-forest-labs/FLUX.1-schnell"],
  ),
  P({ id: "fireworks", name: "Fireworks AI", description: "Fast open-model inference.", baseUrl: "https://api.fireworks.ai/inference/v1", category: "paid", requiresKey: true, keyUrl: "https://fireworks.ai/account/api-keys" }, ["accounts/fireworks/models/llama-v3p3-70b-instruct"]),
  P({ id: "perplexity", name: "Perplexity", description: "Search-grounded Sonar models.", baseUrl: "https://api.perplexity.ai", category: "paid", requiresKey: true, keyUrl: "https://www.perplexity.ai/settings/api" }, ["sonar", "sonar-pro", "sonar-reasoning"]),
  P({ id: "moonshot", name: "Moonshot (Kimi)", description: "Kimi K2 models.", baseUrl: "https://api.moonshot.ai/v1", category: "paid", requiresKey: true, keyUrl: "https://platform.moonshot.ai/console/api-keys" }, ["kimi-k2-0905-preview"]),
  P({ id: "dashscope", name: "Alibaba Qwen", description: "Qwen via DashScope (international).", baseUrl: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1", category: "paid", requiresKey: true, keyUrl: "https://bailian.console.alibabacloud.com" }, ["qwen-max", "qwen-plus", "qwen3-coder-plus"]),
  P(
    {
      id: "fal",
      name: "fal.ai",
      description: "Image + video generation (FLUX, Kling, Veo, Wan, MiniMax, LTX).",
      baseUrl: "https://fal.run",
      category: "paid",
      requiresKey: true,
      keyUrl: "https://fal.ai/dashboard/keys",
      authPrefix: "Key ",
      endpoints: { chat: "/", models: "", image: "https://fal.run/{model}", video: "https://queue.fal.run/{model}" },
      imageKind: "fal",
      videoKind: "fal",
    },
    ["fal-ai/flux/schnell", "fal-ai/flux/dev", "fal-ai/flux-pro/v1.1", "fal-ai/kling-video/v2/master/text-to-video", "fal-ai/minimax/video-01", "fal-ai/veo3", "fal-ai/wan/v2.2-a14b/text-to-video", "fal-ai/ltx-video"],
  ),
];

/* ───────────── MCP presets ───────────── */
export const PRESET_MCP: McpServer[] = [
  { id: "b-seq", name: "Sequential Thinking (built-in)", description: "Structured step-by-step reasoning scratchpad for long tasks.", transport: "builtin", builtinId: "sequential-thinking", enabled: true, builtin: true, free: true },
  { id: "b-memory", name: "Memory (built-in)", description: "Persistent key-value memory that survives context compaction and new sessions.", transport: "builtin", builtinId: "memory", enabled: true, builtin: true, free: true },
  { id: "b-time", name: "Time (built-in)", description: "Current date/time in any timezone.", transport: "builtin", builtinId: "time", enabled: true, builtin: true, free: true },
  { id: "b-fetch", name: "Fetch & Search (built-in)", description: "Free web search (no key) and URL fetching to text.", transport: "builtin", builtinId: "fetch", enabled: true, builtin: true, free: true },
  { id: "deepwiki", name: "DeepWiki", description: "Free remote MCP: ask questions about any GitHub repository docs.", transport: "http", url: "https://mcp.deepwiki.com/mcp", enabled: true, free: true, docsUrl: "https://docs.devin.ai/work-with-devin/deepwiki-mcp" },
  { id: "context7", name: "Context7 Docs", description: "Free remote MCP: up-to-date library documentation.", transport: "http", url: "https://mcp.context7.com/mcp", enabled: false, free: true, docsUrl: "https://context7.com" },
  { id: "mslearn", name: "Microsoft Learn", description: "Free remote MCP: official Microsoft documentation search.", transport: "http", url: "https://learn.microsoft.com/api/mcp", enabled: false, free: true },
  { id: "npx-seq", name: "Sequential Thinking (npx)", description: "Official reference server over stdio (runs via npx).", transport: "stdio", command: "npx", args: ["-y", "@modelcontextprotocol/server-sequential-thinking"], enabled: false, free: true },
  { id: "npx-memory", name: "Knowledge Graph Memory (npx)", description: "Official memory server over stdio (runs via npx).", transport: "stdio", command: "npx", args: ["-y", "@modelcontextprotocol/server-memory"], enabled: false, free: true },
];

/* ───────────── Built-in skills ───────────── */
const S = (name: string, title: string, category: string, description: string, instructions: string): Skill => ({
  id: "sk-" + name,
  name,
  title,
  category,
  description,
  instructions,
  source: "builtin",
  enabled: true,
  createdAt: 0,
});

/* Names below belong to the built-ins. "caveman" is deliberately NOT one of them, so the original
   community Caveman skill can be imported or created as a normal skill and never clashes. */
export const BUILTIN_SKILLS: Skill[] = [
  S("plan", "Plan & Execute", "Workflow", "Break a goal into a live to-do plan, then execute every item to completion.",
    `1. Start by calling update_plan with 4-12 concrete, verifiable items (first item "doing").\n2. Work the plan strictly in order; update statuses after each item (todo → doing → done).\n3. Never stop while items are todo/doing unless blocked; if blocked, explain exactly why and what you need.\n4. After the last item, verify the whole result (build/tests/run) and summarise what was achieved.`),
  S("fullstack", "Full-stack Builder", "Build", "Scaffold, install, build, run and verify a complete full-stack web app in the workspace.",
    `Workflow for building apps: (1) update_plan. (2) Hand-write package.json, tsconfig, config files and source directly in the workspace ROOT (avoid interactive scaffolders; if you use one, scaffold into the current folder with a trailing dot — e.g. "npx create-next-app@latest . --typescript --tailwind --eslint --app --src-dir --import-alias \\"@/*\\" --use-npm --yes" — never a nested folder). (3) run_command "npm install" (NODE_ENV is development in the workspace shell, devDependencies install). (4) Build: "npm run build" — fix every error until it passes. (5) Start the dev/prod server with run_command background=true on a port between 4100-4199 and verify with "curl -s localhost:PORT | head". (6) Report the preview port. Prefer Next.js App Router + TypeScript + Tailwind for web dashboards; use local data/JSON or SQLite unless a DB is provided. Keep every file complete — never leave TODO placeholders.`),
  S("debug", "Debugger", "Quality", "Systematic root-cause debugging: reproduce, isolate, fix, verify.",
    `Reproduce first (run the failing command). Read the full error. Form 1-3 hypotheses, inspect the relevant files with read_file/search_files, fix the root cause with apply_patch (smallest change), then re-run the exact reproduction to prove it is fixed. Do not guess; do not rewrite unrelated code.`),
  S("code-review", "Code Review", "Quality", "Review code for bugs, security, performance and style with concrete fixes.",
    `Read the changed files fully. Report findings grouped by severity (Critical / Major / Minor / Nit) with file:line and a suggested patch. Check correctness, edge cases, error handling, security (injection, secrets, authz), performance and tests. End with a short verdict.`),
  S("refactor", "Safe Refactor", "Quality", "Refactor without changing behaviour; verify with tests/build after each step.",
    `Establish a baseline (build/tests pass). Make small, behaviour-preserving steps using apply_patch. After each step run the build/tests. Keep public interfaces stable unless asked. Summarise what moved and why.`),
  S("tdd", "Test-Driven Development", "Quality", "Write failing tests first, then implement until green.",
    `Detect the test runner (or add vitest/jest). Write focused failing tests for the requirement, run them (expect red), implement the minimum code, run again (green), then refactor. Report test counts.`),
  S("frontend-design", "Frontend Design", "Build", "Produce distinctive, polished, accessible UI instead of generic layouts.",
    `Pick a clear visual direction (palette, type scale, spacing, radius). Use CSS variables, responsive grid, accessible contrast, hover/focus states, empty/loading/error states, subtle motion. Avoid boilerplate looks; build real components (cards, charts via SVG, tables with sorting). Verify it renders by building and curl-ing the page.`),
  S("research", "Deep Research", "Research", "Multi-source web research with citations and a structured report.",
    `Use web_search with 3-6 different queries, fetch_url the best sources, cross-check claims, and produce a structured report with headings, key findings, a comparison table when useful, and a Sources list with URLs. Mark uncertainty explicitly. Never invent sources.`),
  S("security-audit", "Security Audit", "Quality", "Audit a project for common vulnerabilities and fix them.",
    `Scan for: hard-coded secrets, injection (SQL/command/XSS), unsafe deserialisation, missing auth checks, SSRF, path traversal, vulnerable deps ("npm audit"), CORS/CSP issues. Provide an ordered fix list and apply the safe patches.`),
  S("git-workflow", "Git Workflow", "Workflow", "Initialise git, make atomic commits with conventional messages, summarise diffs.",
    `Use run_command with git status/diff/add/commit. Use Conventional Commits. Never force-push or rewrite history without explicit user approval.`),
  S("docs", "Documentation Writer", "Docs", "Write README, API docs and architecture notes from the real code.",
    `Read the code first. Write accurate README (what/why/setup/usage/scripts/env), API reference and architecture overview with a diagram in mermaid. Verify commands you document actually run.`),
  S("long-task", "Long-horizon Task Mode", "Workflow", "Keep durable progress notes so very long tasks survive context compaction.",
    `Maintain .lumivane/PROGRESS.md in the workspace: goal, decisions, files created, commands run, next steps. Update it after each milestone via write_file/apply_patch. At the start of every run read it first. Use the memory MCP tool for facts that must survive. Work in milestones; never restart from scratch — continue from the notes.`),
  S("mcp-builder", "MCP Server Builder", "Build", "Design and build a Model Context Protocol server.",
    `Use @modelcontextprotocol/sdk (TypeScript). Define focused tools with zod schemas, clear descriptions, error handling and stdio transport. Provide a test script using the SDK client and document configuration.`),
  S("data-analysis", "Data Analysis", "Research", "Analyse CSV/JSON data with scripts, produce tables and charts.",
    `Inspect files with read_file/head. Write a Node or Python script to compute statistics; run it; present results as markdown tables and generate SVG/HTML charts saved in the workspace.`),
  S("deploy-preview", "Deploy & Preview", "Build", "Build, run and publish a live preview of the project.",
    `Static sites: ensure index.html (or Next "output: export" → "out/") then call publish_site with the dir. Dynamic apps: run in background on a port 4100-4199 and tell the user to open the Preview tab; publish a static export when possible.`),
  S("terse", "Terse (concise replies)", "Style", "Ultra-compressed replies: answer first, no filler, code stays exact.",
    `Reply terse. Answer first: [thing] [action] [reason]. No greeting, no "let me", no recap, no chatter between tool calls. One idea per sentence, max ~20 words, active voice. Drop articles and filler but NEVER drop negations (not/never/no/only) and keep numbers/units exact. Code, commands, paths and error messages stay verbatim. Use full sentences for security warnings and irreversible actions. User says "stop terse" or "/terse off" → return to normal style.`),
  S("blunt", "Blunt (plain-spoken)", "Style", "Plain, direct answers: the point first, then the reason, no padding.",
    `Reply blunt. Answer first, then the reason — [thing] [action] [reason]. No greeting, no filler, no recap, no chatter between tool calls. One idea per sentence, about 20 words max, active voice. Drop articles and filler but NEVER drop negations (not / never / no / only) and keep numbers, units, code, commands, paths and error messages exact. Use full sentences for security warnings and irreversible actions. User says "stop blunt" or "/blunt off" → return to normal style.`),
  S("ultracave", "Ultracave (max terse)", "Style", "Extreme brevity variant of the terse style.", `Same rules as Terse but shortest possible fragments. Symbols over words. Code exact.`),
];

/** Built-ins whose name changed: old stored id → id they were renamed to. */
export const RENAMED_BUILTIN_SKILLS: Record<string, string> = { "sk-caveman": "sk-blunt" };
