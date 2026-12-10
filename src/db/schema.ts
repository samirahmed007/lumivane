import { jsonb, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";

// Generic document store used by Lumivane for providers, chats, combos, keys, MCP servers, skills, media, projects...
export const records = pgTable(
  "records",
  {
    collection: text("collection").notNull(),
    id: text("id").notNull(),
    data: jsonb("data").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.collection, t.id] })],
);
