import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const books = sqliteTable("books", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  author: text("author").notNull().default(""),
  category: text("category").notNull().default("文学"),
  status: text("status", { enum: ["want", "reading", "done", "paused"] })
    .notNull()
    .default("want"),
  totalPages: integer("total_pages").notNull().default(0),
  currentPage: integer("current_page").notNull().default(0),
  rating: integer("rating").notNull().default(0),
  spineColor: text("spine_color").notNull().default("#7a3b2e"),
  shelf: text("shelf").notNull().default("第一层"),
  note: text("note").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const excerpts = sqliteTable("excerpts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  bookId: integer("book_id").notNull(),
  text: text("text").notNull(),
  page: integer("page").notNull().default(0),
  note: text("note").notNull().default(""),
  favorite: integer("favorite").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const readingLogs = sqliteTable("reading_logs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  bookId: integer("book_id").notNull(),
  pages: integer("pages").notNull(),
  day: text("day").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});
