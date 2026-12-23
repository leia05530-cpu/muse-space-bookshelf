import { defineAction, z, type ActionsModule } from "@hatch/space-sdk";
import { asc, desc, eq } from "drizzle-orm";
import * as schema from "./schema";

const statusEnum = z.enum(["want", "reading", "done", "paused"]);

const bookShape = z.object({
  id: z.number(),
  title: z.string(),
  author: z.string(),
  category: z.string(),
  status: statusEnum,
  totalPages: z.number(),
  currentPage: z.number(),
  rating: z.number(),
  spineColor: z.string(),
  shelf: z.string(),
  note: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

const bookInput = {
  title: z.string().trim().min(1, "请填写书名").max(80),
  author: z.string().trim().max(60).default(""),
  category: z.string().trim().min(1).max(20).default("文学"),
  status: statusEnum.default("want"),
  totalPages: z.number().int().min(0).max(20000).default(0),
  currentPage: z.number().int().min(0).max(20000).default(0),
  rating: z.number().int().min(0).max(5).default(0),
  spineColor: z.string().trim().max(16).default("#7a3b2e"),
  shelf: z.string().trim().min(1).max(30).default("第一层"),
  note: z.string().trim().max(500).default(""),
};

function toBook(row: typeof schema.books.$inferSelect) {
  return {
    id: row.id,
    title: row.title,
    author: row.author,
    category: row.category,
    status: row.status,
    totalPages: row.totalPages,
    currentPage: row.currentPage,
    rating: row.rating,
    spineColor: row.spineColor,
    shelf: row.shelf,
    note: row.note,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function clampPage(current: number, total: number) {
  if (total > 0) return Math.min(current, total);
  return current;
}

export const Actions = {
  getState: defineAction({
    description: "读取全部藏书、摘录与近期阅读记录，用于渲染书架、摘录墙和分析。",
    request: z.object({}),
    response: z.object({
      books: z.array(bookShape),
      excerpts: z.array(
        z.object({
          id: z.number(),
          bookId: z.number(),
          text: z.string(),
          page: z.number(),
          note: z.string(),
          favorite: z.boolean(),
          createdAt: z.string(),
        }),
      ),
      logs: z.array(
        z.object({ id: z.number(), bookId: z.number(), pages: z.number(), day: z.string() }),
      ),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const books = await db
        .select()
        .from(schema.books)
        .orderBy(asc(schema.books.shelf), asc(schema.books.id));
      const excerpts = await db
        .select()
        .from(schema.excerpts)
        .orderBy(desc(schema.excerpts.id))
        .limit(500);
      const logs = await db
        .select()
        .from(schema.readingLogs)
        .orderBy(desc(schema.readingLogs.id))
        .limit(1000);
      return {
        books: books.map(toBook),
        excerpts: excerpts.map((e) => ({
          id: e.id,
          bookId: e.bookId,
          text: e.text,
          page: e.page,
          note: e.note,
          favorite: e.favorite === 1,
          createdAt: e.createdAt.toISOString(),
        })),
        logs: logs.map((l) => ({ id: l.id, bookId: l.bookId, pages: l.pages, day: l.day })),
      };
    },
  }),

  addBook: defineAction({
    description: "把一本实体书上架：书名、作者、分类、状态、页数、书脊颜色与所在搁板。",
    request: z.object(bookInput),
    response: z.object({ book: bookShape }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const now = new Date();
      const [row] = await db
        .insert(schema.books)
        .values({
          ...args,
          currentPage: clampPage(args.currentPage, args.totalPages),
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      if (!row) throw new Error("上架失败，请重试");
      ctx.invalidateQueries();
      return { book: toBook(row) };
    },
  }),

  updateBook: defineAction({
    description: "修改一本藏书的全部信息（书名、作者、分类、状态、页数、评分、颜色、搁板、备注）。",
    request: z.object({ id: z.number().int().positive(), ...bookInput }),
    response: z.object({ book: bookShape }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const { id, ...rest } = args;
      const [row] = await db
        .update(schema.books)
        .set({
          ...rest,
          currentPage: clampPage(rest.currentPage, rest.totalPages),
          updatedAt: new Date(),
        })
        .where(eq(schema.books.id, id))
        .returning();
      if (!row) throw new Error("这本书不在书架上了");
      ctx.invalidateQueries();
      return { book: toBook(row) };
    },
  }),

  deleteBook: defineAction({
    description: "把一本书从书架移除，同时删掉它的摘录与阅读记录。",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.batch([
        db.delete(schema.excerpts).where(eq(schema.excerpts.bookId, args.id)),
        db.delete(schema.readingLogs).where(eq(schema.readingLogs.bookId, args.id)),
        db.delete(schema.books).where(eq(schema.books.id, args.id)),
      ]);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setProgress: defineAction({
    description: "更新一本书读到的页码；新增的页数记入当天阅读记录，读满自动标记读完。",
    request: z.object({
      id: z.number().int().positive(),
      currentPage: z.number().int().min(0).max(20000),
      day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    }),
    response: z.object({ book: bookShape, addedPages: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [existing] = await db
        .select()
        .from(schema.books)
        .where(eq(schema.books.id, args.id));
      if (!existing) throw new Error("这本书不在书架上了");
      const next = clampPage(args.currentPage, existing.totalPages);
      const added = Math.max(0, next - existing.currentPage);
      const status =
        existing.totalPages > 0 && next >= existing.totalPages
          ? "done"
          : existing.status === "want" && next > 0
            ? "reading"
            : existing.status === "done" && next < existing.totalPages
              ? "reading"
              : existing.status;
      const [row] = await db
        .update(schema.books)
        .set({ currentPage: next, status, updatedAt: new Date() })
        .where(eq(schema.books.id, args.id))
        .returning();
      if (!row) throw new Error("更新进度失败，请重试");
      if (added > 0) {
        await db.insert(schema.readingLogs).values({
          bookId: args.id,
          pages: added,
          day: args.day,
        });
      }
      ctx.invalidateQueries();
      return { book: toBook(row), addedPages: added };
    },
  }),

  setBookMeta: defineAction({
    description: "快速修改一本书的阅读状态或评分。",
    request: z.object({
      id: z.number().int().positive(),
      status: statusEnum.optional(),
      rating: z.number().int().min(0).max(5).optional(),
    }),
    response: z.object({ book: bookShape }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const patch: { updatedAt: Date; status?: typeof args.status; rating?: number } = {
        updatedAt: new Date(),
      };
      if (args.status !== undefined) patch.status = args.status;
      if (args.rating !== undefined) patch.rating = args.rating;
      const [row] = await db
        .update(schema.books)
        .set(patch)
        .where(eq(schema.books.id, args.id))
        .returning();
      if (!row) throw new Error("这本书不在书架上了");
      ctx.invalidateQueries();
      return { book: toBook(row) };
    },
  }),

  addExcerpt: defineAction({
    description: "为一本书记一条摘录，可带页码与自己的批注。",
    request: z.object({
      bookId: z.number().int().positive(),
      text: z.string().trim().min(1, "请填写摘录内容").max(1000),
      page: z.number().int().min(0).max(20000).default(0),
      note: z.string().trim().max(500).default(""),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [row] = await db.insert(schema.excerpts).values(args).returning();
      if (!row) throw new Error("摘录保存失败，请重试");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  deleteExcerpt: defineAction({
    description: "删除一条摘录。",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.excerpts).where(eq(schema.excerpts.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  toggleExcerptFavorite: defineAction({
    description: "收藏或取消收藏一条摘录。",
    request: z.object({ id: z.number().int().positive(), favorite: z.boolean() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.excerpts)
        .set({ favorite: args.favorite ? 1 : 0 })
        .where(eq(schema.excerpts.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),
} satisfies ActionsModule;
