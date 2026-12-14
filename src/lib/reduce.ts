import type { Ev, Msg, Part } from "./types";

/** Pure reducer shared by the server (run state) and the client (live rendering). Mutates and returns msg. */
export function applyEv(msg: Msg, ev: Ev): Msg {
  switch (ev.t) {
    case "meta":
      msg.model = { ...msg.model, ...ev.model };
      break;
    case "text": {
      const last = msg.parts[msg.parts.length - 1];
      if (last && last.type === "text") last.text += ev.d;
      else msg.parts.push({ type: "text", text: ev.d });
      break;
    }
    case "think": {
      const last = msg.parts[msg.parts.length - 1];
      if (last && last.type === "think") last.text += ev.d;
      else msg.parts.push({ type: "think", text: ev.d });
      break;
    }
    case "tool":
      msg.parts.push(ev.part);
      break;
    case "tool_up": {
      const p = msg.parts.find((x): x is Extract<Part, { type: "tool" }> => x.type === "tool" && x.id === ev.id);
      if (p) {
        const { args, meta, ...rest } = ev.patch as { args?: Record<string, string>; meta?: Record<string, unknown> } & Record<string, unknown>;
        Object.assign(p, rest);
        if (args) p.args = { ...p.args, ...args };
        if (meta) p.meta = { ...(p.meta || {}), ...meta };
        if (ev.append) p.output = ((p.output || "") + ev.append).slice(-60000);
      }
      break;
    }
    case "plan": {
      const i = msg.parts.findIndex((x) => x.type === "plan");
      if (i >= 0) (msg.parts[i] as Extract<Part, { type: "plan" }>).items = ev.items;
      else msg.parts.push({ type: "plan", items: ev.items });
      break;
    }
    case "file":
      msg.parts.push(ev.part);
      break;
    case "status":
      msg.statusText = ev.text;
      break;
    case "usage":
      msg.usage = { prompt: (msg.usage?.prompt || 0) + (ev.prompt || 0), completion: (msg.usage?.completion || 0) + (ev.completion || 0), estimated: ev.estimated || msg.usage?.estimated };
      break;
    case "end":
      msg.status = ev.status === "done" ? "done" : ev.status;
      msg.error = ev.error;
      msg.durationMs = ev.durationMs;
      msg.statusText = undefined;
      break;
  }
  return msg;
}

export function msgText(m: Msg): string {
  const parts = Array.isArray(m.parts) ? m.parts : [];
  return parts.filter((p): p is Extract<Part, { type: "text" }> => p.type === "text").map((p) => p.text).join("\n\n");
}
