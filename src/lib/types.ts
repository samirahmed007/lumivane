export type Cap = "chat" | "image" | "video" | "embedding" | "audio";

export interface ModelTest {
  at: number;
  chat?: boolean;
  stream?: boolean;
  tools?: boolean;
  vision?: boolean;
  reasoning?: boolean;
  latency?: number;
  error?: string;
  note?: string;
}

export interface ModelInfo {
  id: string;
  name?: string;
  kinds: Cap[];
  enabled: boolean;
  singleAttempt?: boolean;
  vision?: boolean;
  reasoning?: boolean;
  tools?: boolean;
  contextWindow?: number;
  maxOutput?: number;
  custom?: boolean;
  tested?: ModelTest;
}

export type ProviderCategory = "free-nokey" | "free-key" | "paid" | "local" | "custom";

export interface Provider {
  id: string;
  name: string;
  description?: string;
  baseUrl: string;
  apiKey?: string;
  requiresKey: boolean;
  keyOptional?: boolean;
  enabled: boolean;
  singleAttempt?: boolean;
  builtin?: boolean;
  category: ProviderCategory;
  headers?: Record<string, string>;
  authHeader?: string;
  authPrefix?: string;
  /** The query parameter that carries the key (when the provider wants it there). */
  authQuery?: string;
  endpoints: { chat: string; models: string; image?: string; imageEdit?: string; video?: string; videoStatus?: string };
  modelsKind?: "openai" | "pollinations";
  imageKind?: "openai" | "pollinations" | "fal";
  videoKind?: "openai" | "fal" | "generic";
  extraBody?: Record<string, unknown>;
  docsUrl?: string;
  keyUrl?: string;
  models: ModelInfo[];
  defaultModel?: string;
  modelsFetchedAt?: number;
  order?: number;
  notes?: string;
}

export interface Target {
  providerId: string;
  modelId: string;
}

export interface Combo {
  id: string;
  name: string;
  description?: string;
  targets: Target[];
  enabled: boolean;
  createdAt: number;
}

export interface ApiKey {
  id: string;
  name: string;
  key: string;
  createdAt: number;
  lastUsedAt?: number;
  uses?: number;
  enabled: boolean;
}

export interface Settings {
  defaultRef: string;
  lastRef?: string;
  chain: Target[];
  retries: number;
  autoApproveEdits: boolean;
  /** Seconds a managed-workspace edit prompt waits before it is auto-approved (0 = wait forever). Local folders never auto-approve. */
  editApprovalTimeoutSec: number;
  contextWindow: number;
  compactThreshold: number;
  maxOutputTokens: number;
  maxIterations: number;
  gatewayRequireAuth: boolean;
  gatewayUnknownModel: "default" | "error";
  systemPrompt: string;
  ttsRate: number;
  voiceLang: string;
  idleTimeoutSec: number;
  searchEnabled: boolean;
}

export interface McpServer {
  id: string;
  name: string;
  description?: string;
  transport: "builtin" | "stdio" | "http" | "sse";
  builtinId?: string;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
  enabled: boolean;
  builtin?: boolean;
  free?: boolean;
  docsUrl?: string;
}

export interface McpConnection {
  status: "disconnected" | "connecting" | "connected" | "error";
  connected: boolean;
  transport: string;
  error?: string;
  latencyMs?: number;
  toolCount: number;
  serverInfo?: { name?: string; version?: string };
  protocolVersion?: string;
  connectedAt?: number;
  lastCheckedAt?: number;
}

export interface Skill {
  id: string;
  name: string;
  title: string;
  description: string;
  instructions: string;
  category: string;
  source: "builtin" | "custom" | "github";
  sourceUrl?: string;
  enabled: boolean;
  createdAt: number;
  /** Set when the user edits a built-in skill so catalog updates never override their customisation. */
  edited?: boolean;
}

export interface Att {
  name: string;
  type: string;
  size: number;
  path?: string; // workspace relative
  dataUrl?: string; // transient image data
  extracted?: string;
  isImage?: boolean;
}

export type Part =
  | { type: "text"; text: string }
  | { type: "think"; text: string; ms?: number }
  | {
      type: "tool";
      id: string;
      name: string;
      args: Record<string, string>;
      status: "running" | "done" | "error" | "pending" | "denied";
      output?: string;
      summary?: string;
      ms?: number;
      meta?: Record<string, unknown>;
    }
  | { type: "plan"; items: { text: string; status: "todo" | "doing" | "done" }[] }
  | { type: "file"; path: string; name: string; size?: number; projectId?: string };

export interface Msg {
  id: string;
  role: "user" | "assistant";
  parts: Part[];
  createdAt: number;
  model?: { providerId?: string; providerName?: string; modelId?: string; ref?: string; label?: string };
  attachments?: Att[];
  runId?: string;
  status?: "streaming" | "done" | "error" | "stopped";
  error?: string;
  durationMs?: number;
  usage?: { prompt?: number; completion?: number; estimated?: boolean };
  skill?: string;
  flags?: { thinking?: boolean; web?: boolean; agent?: boolean };
  /** A message the app added itself (the continuation of an interrupted answer) — it is not shown. */
  hidden?: boolean;
  statusText?: string;
  feedback?: "good" | "bad";
  feedbackNote?: string;
}

export interface Chat {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  projectId?: string;
  messages: Msg[];
  pinned?: boolean;
  activeSkills?: string[];
  summary?: { text: string; upto: number };
}

export interface Project {
  id: string;
  name: string;
  dir: string;
  /** "managed" = created by Lumivane, "local" = a folder you opened, "cloud" = the workspace in the cloud. */
  kind: "managed" | "local" | "cloud";
  chatId?: string;
  createdAt: number;
  allowAll?: boolean;
  /** The id of the connected machine this project lives on (cloud deployments). */
  bridge?: string;
  /** The name of that machine, shown in the interface. */
  machine?: string;
}

export type Ev =
  | { t: "meta"; model: Msg["model"] }
  | { t: "text"; d: string }
  | { t: "think"; d: string }
  | { t: "tool"; part: Extract<Part, { type: "tool" }> }
  | { t: "tool_up"; id: string; patch: Record<string, unknown>; append?: string }
  | { t: "plan"; items: { text: string; status: "todo" | "doing" | "done" }[] }
  | { t: "file"; part: Extract<Part, { type: "file" }> }
  | { t: "status"; text: string }
  | { t: "usage"; prompt?: number; completion?: number; estimated?: boolean }
  | { t: "fs"; path?: string }
  | { t: "end"; status: "done" | "error" | "stopped"; error?: string; durationMs?: number };

export interface MediaItem {
  id: string;
  kind: "image" | "video";
  prompt: string;
  negative?: string;
  providerId: string;
  providerName?: string;
  modelId: string;
  params: Record<string, unknown>;
  file?: string;
  /** Permanent public URL of the asset (cloud/blob storage). */
  url?: string;
  /** Size of the asset in bytes. */
  size?: number;
  mime?: string;
  status: "queued" | "running" | "done" | "error";
  error?: string;
  progress?: number;
  remoteId?: string;
  remoteStatusUrl?: string;
  remoteResultUrl?: string;
  createdAt: number;
  favorite?: boolean;
  sourceId?: string;
  extendedFrom?: string;
}

export interface LogEntry {
  id: number;
  ts: number;
  level: "info" | "warn" | "error" | "debug";
  source: string;
  message: string;
  detail?: string;
}
