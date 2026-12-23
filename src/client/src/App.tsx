import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";

const FIELDS = actionFields<typeof Actions>();

type State = ApiResponse<typeof api, "getState">;
type Book = State["books"][number];
type Excerpt = State["excerpts"][number];
type Status = Book["status"];
type Tab = "shelf" | "excerpts" | "analysis";

const STATUSES: { value: Status; label: string }[] = [
  { value: "want", label: "想读" },
  { value: "reading", label: "在读" },
  { value: "done", label: "读完" },
  { value: "paused", label: "搁置" },
];
const statusLabel = (s: Status) => STATUSES.find((x) => x.value === s)?.label ?? s;

const CATEGORIES = ["文学", "历史", "科幻", "悬疑", "社科", "哲学", "艺术", "生活", "科技", "其他"];

const SPINE_COLORS = [
  "#7a3b2e", "#274156", "#3d5a3a", "#8a6d2f", "#5b3a5e",
  "#94452a", "#1f4d4a", "#6e2f3c", "#44546a", "#7d5a29",
  "#38402a", "#83392b",
];

const SUGGESTIONS: { title: string; author: string; category: string; color: string }[] = [
  { title: "活着", author: "余华", category: "文学", color: "#7a3b2e" },
  { title: "百年孤独", author: "加西亚·马尔克斯", category: "文学", color: "#8a6d2f" },
  { title: "三体", author: "刘慈欣", category: "科幻", color: "#274156" },
  { title: "明朝那些事儿", author: "当年明月", category: "历史", color: "#94452a" },
  { title: "人类简史", author: "尤瓦尔·赫拉利", category: "社科", color: "#3d5a3a" },
  { title: "小王子", author: "圣埃克苏佩里", category: "文学", color: "#44546a" },
  { title: "苏菲的世界", author: "乔斯坦·贾德", category: "哲学", color: "#5b3a5e" },
  { title: "平凡的世界", author: "路遥", category: "文学", color: "#6e2f3c" },
];

function todayStr(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const m = `${d.getMonth() + 1}`.padStart(2, "0");
  const day = `${d.getDate()}`.padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

function hashCode(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

function spineDims(book: Book) {
  const width =
    book.totalPages > 0
      ? Math.max(30, Math.min(56, 26 + book.totalPages / 22))
      : 32 + (hashCode(book.title) % 16);
  const height = 148 + (hashCode(book.title + book.author) % 38);
  return { width, height };
}

function pct(book: Book) {
  if (book.totalPages <= 0) return 0;
  return Math.min(100, Math.round((book.currentPage / book.totalPages) * 100));
}

export function App() {
  const queryClient = useQueryClient();
  const state = useQuery({ queryKey: ["state"], queryFn: () => api.getState({}) });
  const [tab, setTab] = useState<Tab>("shelf");
  const [view, setView] = useState<"spine" | "cover">("spine");
  const [statusFilter, setStatusFilter] = useState<Status | "all">("all");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [formBook, setFormBook] = useState<Book | null | undefined>(undefined);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 3600);
    return () => clearTimeout(t);
  }, [notice]);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["state"] });
  const onError = (e: unknown) =>
    setNotice(e instanceof Error ? e.message : "操作失败，请重试");

  const addBook = useMutation({
    mutationFn: (args: Parameters<typeof api.addBook>[0]) => api.addBook(args),
    onSuccess: (r) => setNotice(`《${r.book.title}》已上架`),
    onError,
    onSettled: invalidate,
  });
  const updateBook = useMutation({
    mutationFn: (args: Parameters<typeof api.updateBook>[0]) => api.updateBook(args),
    onSuccess: () => setNotice("已保存"),
    onError,
    onSettled: invalidate,
  });
  const deleteBook = useMutation({
    mutationFn: (id: number) => api.deleteBook({ id }),
    onSuccess: () => {
      setNotice("已从书架移除");
      setSelectedId(null);
    },
    onError,
    onSettled: invalidate,
  });
  const setProgress = useMutation({
    mutationFn: (args: { id: number; currentPage: number }) =>
      api.setProgress({ ...args, day: todayStr() }),
    onSuccess: (r) =>
      setNotice(
        r.book.status === "done"
          ? `《${r.book.title}》读完了 🎉`
          : r.addedPages > 0
            ? `今天读了 ${r.addedPages} 页，继续加油`
            : "进度已更新",
      ),
    onError,
    onSettled: invalidate,
  });
  const setMeta = useMutation({
    mutationFn: (args: Parameters<typeof api.setBookMeta>[0]) => api.setBookMeta(args),
    onError,
    onSettled: invalidate,
  });
  const addExcerpt = useMutation({
    mutationFn: (args: Parameters<typeof api.addExcerpt>[0]) => api.addExcerpt(args),
    onSuccess: () => setNotice("摘录已记下"),
    onError,
    onSettled: invalidate,
  });
  const deleteExcerpt = useMutation({
    mutationFn: (id: number) => api.deleteExcerpt({ id }),
    onSuccess: () => setNotice("摘录已删除"),
    onError,
    onSettled: invalidate,
  });
  const toggleFav = useMutation({
    mutationFn: (e: Excerpt) =>
      api.toggleExcerptFavorite({ id: e.id, favorite: !e.favorite }),
    onError,
    onSettled: invalidate,
  });

  const books = state.data?.books ?? [];
  const excerpts = state.data?.excerpts ?? [];
  const logs = state.data?.logs ?? [];
  const selected = books.find((b) => b.id === selectedId) ?? null;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return books.filter((b) => {
      if (statusFilter !== "all" && b.status !== statusFilter) return false;
      if (!q) return true;
      return [b.title, b.author, b.category, b.shelf]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [books, search, statusFilter]);

  const readingCount = books.filter((b) => b.status === "reading").length;
  const doneCount = books.filter((b) => b.status === "done").length;
  const pagesRead = books.reduce(
    (sum, b) => sum + (b.status === "done" && b.totalPages > 0 ? b.totalPages : b.currentPage),
    0,
  );

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <main className="mx-auto w-full max-w-3xl px-4 pb-28">
        {/* 头部 */}
        <header className="flex items-end justify-between gap-3 pt-5 pb-3">
          <div>
            <p className="text-xs text-[var(--dim)]">
              {new Date().toLocaleDateString("zh-CN", {
                month: "long",
                day: "numeric",
                weekday: "long",
              })}
            </p>
            <h1 className="font-serif-cn text-2xl font-bold leading-tight">
              {readingCount > 0 ? "今晚，接着读哪一本？" : "今晚读哪一本？"}
            </h1>
          </div>
          <button
            type="button"
            onClick={() => setFormBook(null)}
            className="shrink-0 rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--on-accent)] shadow"
          >
            ＋ 上架一本
          </button>
        </header>

        {/* 统计条 */}
        <section
          aria-label="书架概览"
          className="paper-card mb-4 grid grid-cols-4 rounded-2xl px-2 py-3 text-center"
        >
          {[
            { label: "藏书", value: books.length },
            { label: "在读", value: readingCount },
            { label: "读完", value: doneCount },
            { label: "累计页数", value: pagesRead },
          ].map((s) => (
            <div key={s.label}>
              <p className="font-serif-cn text-xl font-bold">{s.value}</p>
              <p className="text-xs text-[var(--dim)]">{s.label}</p>
            </div>
          ))}
        </section>

        {/* 页签 */}
        <nav aria-label="主要页签" className="mb-4 flex rounded-full border border-[var(--border)] bg-[var(--surface)] p-1">
          {(
            [
              { value: "shelf", label: "📚 书架" },
              { value: "excerpts", label: `✒️ 摘录${excerpts.length ? ` · ${excerpts.length}` : ""}` },
              { value: "analysis", label: "📊 阅读分析" },
            ] as { value: Tab; label: string }[]
          ).map((t) => (
            <button
              key={t.value}
              type="button"
              aria-pressed={tab === t.value}
              onClick={() => setTab(t.value)}
              className={`flex-1 rounded-full py-2 text-sm font-medium ${
                tab === t.value
                  ? "bg-[var(--wall)] text-[#f3ead8]"
                  : "text-[var(--dim)]"
              }`}
            >
              {t.label}
            </button>
          ))}
        </nav>

        {state.isPending && <p className="py-16 text-center text-[var(--dim)]">正在打开书房…</p>}
        {state.error && (
          <div className="paper-card rounded-2xl p-5 text-center">
            <p className="mb-3">书架没打开，可能是网络问题。</p>
            <button
              type="button"
              onClick={() => state.refetch()}
              className="rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--on-accent)]"
            >
              重新打开
            </button>
          </div>
        )}

        {state.data && tab === "shelf" && (
          <>
            {/* 工具行 */}
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <input
                aria-label="搜索书名、作者或分类"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="搜书名 / 作者 / 分类"
                className="min-w-0 flex-1 rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm outline-none"
              />
              <div className="flex rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5" role="group" aria-label="书架视图">
                {(
                  [
                    { value: "spine", label: "书脊" },
                    { value: "cover", label: "封面" },
                  ] as const
                ).map((v) => (
                  <button
                    key={v.value}
                    type="button"
                    aria-pressed={view === v.value}
                    onClick={() => setView(v.value)}
                    className={`rounded-full px-3.5 py-1.5 text-sm ${
                      view === v.value ? "bg-[var(--brass)] font-semibold text-white" : "text-[var(--dim)]"
                    }`}
                  >
                    {v.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="mb-3 flex flex-wrap gap-1.5" role="group" aria-label="按状态筛选">
              {[{ value: "all" as const, label: "全部" }, ...STATUSES].map((s) => (
                <button
                  key={s.value}
                  type="button"
                  aria-pressed={statusFilter === s.value}
                  onClick={() => setStatusFilter(s.value)}
                  className={`rounded-full border px-3 py-1 text-xs ${
                    statusFilter === s.value
                      ? "border-[var(--wall)] bg-[var(--wall)] font-semibold text-[#f3ead8]"
                      : "border-[var(--border)] bg-[var(--surface)] text-[var(--dim)]"
                  }`}
                >
                  {s.label}
                  {s.value !== "all" &&
                    ` ${books.filter((b) => b.status === s.value).length}`}
                </button>
              ))}
            </div>

            {view === "spine" ? (
              <ShelfWall books={filtered} total={books.length} onPick={setSelectedId} />
            ) : (
              <CoverGrid books={filtered} total={books.length} onPick={setSelectedId} />
            )}

            {/* 推荐上架 */}
            <section aria-label="经典推荐" className="mt-6">
              <h2 className="font-serif-cn text-lg font-bold">经典推荐上架</h2>
              <p className="mb-3 text-xs text-[var(--dim)]">
                点「上架」才加入你的书架；页数按你手里的版本在详情里补。
              </p>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {SUGGESTIONS.map((s) => {
                  const owned = books.some((b) => b.title === s.title);
                  return (
                    <div key={s.title} className="paper-card flex items-stretch gap-2.5 rounded-xl p-2.5">
                      <div
                        aria-hidden
                        className="flex w-9 shrink-0 items-center justify-center rounded-sm py-2"
                        style={{ background: s.color }}
                      >
                        <span className="spine-title font-serif-cn text-[11px] font-bold text-[#f3ead8]">
                          {s.title}
                        </span>
                      </div>
                      <div className="flex min-w-0 flex-1 flex-col">
                        <p className="font-serif-cn truncate text-sm font-bold">《{s.title}》</p>
                        <p className="truncate text-xs text-[var(--dim)]">
                          {s.author} · {s.category}
                        </p>
                        <button
                          type="button"
                          disabled={owned || addBook.isPending}
                          onClick={() =>
                            addBook.mutate({
                              title: s.title,
                              author: s.author,
                              category: s.category,
                              status: "want",
                              totalPages: 0,
                              currentPage: 0,
                              rating: 0,
                              spineColor: s.color,
                              shelf: "第一层",
                              note: "",
                            })
                          }
                          className="mt-auto self-start rounded-full bg-[var(--wall)] px-3 py-1 text-xs font-semibold text-[#f3ead8] disabled:opacity-40"
                        >
                          {owned ? "已在架上" : "＋ 上架"}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </>
        )}

        {state.data && tab === "excerpts" && (
          <ExcerptsTab
            books={books}
            excerpts={excerpts}
            onAdd={(args) => addExcerpt.mutate(args)}
            adding={addExcerpt.isPending}
            onDelete={(id) => deleteExcerpt.mutate(id)}
            onToggleFav={(e) => toggleFav.mutate(e)}
            onPickBook={(id) => {
              setSelectedId(id);
            }}
          />
        )}

        {state.data && tab === "analysis" && (
          <AnalysisTab books={books} excerpts={excerpts} logs={logs} onPick={setSelectedId} />
        )}
      </main>

      {selected && (
        <BookDetail
          key={selected.id}
          book={selected}
          excerpts={excerpts.filter((e) => e.bookId === selected.id)}
          onClose={() => setSelectedId(null)}
          onProgress={(page) => setProgress.mutate({ id: selected.id, currentPage: page })}
          progressPending={setProgress.isPending}
          onMeta={(args) => setMeta.mutate({ id: selected.id, ...args })}
          onEdit={() => setFormBook(selected)}
          onDelete={() => deleteBook.mutate(selected.id)}
          onAddExcerpt={(args) => addExcerpt.mutate({ bookId: selected.id, ...args })}
          addingExcerpt={addExcerpt.isPending}
          onDeleteExcerpt={(id) => deleteExcerpt.mutate(id)}
          onToggleFav={(e) => toggleFav.mutate(e)}
        />
      )}

      {formBook !== undefined && (
        <BookForm
          key={formBook?.id ?? "new"}
          initial={formBook}
          shelves={[...new Set(books.map((b) => b.shelf))]}
          pending={addBook.isPending || updateBook.isPending}
          onClose={() => setFormBook(undefined)}
          onSubmit={(values) => {
            if (formBook) updateBook.mutate({ id: formBook.id, ...values });
            else addBook.mutate(values);
            setFormBook(undefined);
          }}
        />
      )}

      {notice && (
        <div
          role="status"
          className="fixed inset-x-0 bottom-0 z-[60] flex justify-center px-4 pb-safe-offset-4"
        >
          <p className="rounded-full bg-[var(--wall-deep)] px-4 py-2.5 text-sm text-[#f3ead8] shadow-lg">
            {notice}
          </p>
        </div>
      )}
    </div>
  );
}

/* ---------- 书脊墙 ---------- */

function ShelfWall({
  books,
  total,
  onPick,
}: {
  books: Book[];
  total: number;
  onPick: (id: number) => void;
}) {
  const groups = useMemo(() => {
    const map = new Map<string, Book[]>();
    for (const b of books) {
      const arr = map.get(b.shelf) ?? [];
      arr.push(b);
      map.set(b.shelf, arr);
    }
    return [...map.entries()];
  }, [books]);

  if (total === 0) {
    return (
      <div className="shelf-wall overflow-hidden rounded-2xl shadow-inner">
        <div className="flex h-[208px] flex-col items-center justify-center px-6 text-center">
          <p className="font-serif-cn text-lg font-bold text-[#f3ead8]">书架还空着</p>
          <p className="mt-1 text-sm text-[#cdbf9f]">
            把手边的实体书一本本摆上来，或从下方经典里挑一本上架。
          </p>
        </div>
        <div className="h-[208px]" aria-hidden />
      </div>
    );
  }
  if (books.length === 0) {
    return (
      <div className="shelf-wall flex h-[208px] items-center justify-center rounded-2xl px-6 text-center">
        <p className="text-sm text-[#cdbf9f]">这一层没有符合条件的书，换个筛选试试。</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {groups.map(([shelf, items]) => (
        <section key={shelf} aria-label={`搁板 ${shelf}`}>
          <p className="mb-1.5 flex items-center gap-2 text-xs font-medium text-[var(--dim)]">
            <span aria-hidden className="inline-block h-px flex-1 bg-[var(--border)]" />
            {shelf} · {items.length} 本
            <span aria-hidden className="inline-block h-px flex-1 bg-[var(--border)]" />
          </p>
          <div className="shelf-wall overflow-hidden rounded-2xl px-3 shadow-inner">
            <div className="flex flex-wrap items-end gap-x-1">
              {items.map((book) => (
                <Spine key={book.id} book={book} onPick={onPick} />
              ))}
            </div>
          </div>
        </section>
      ))}
    </div>
  );
}

function Spine({ book, onPick }: { book: Book; onPick: (id: number) => void }) {
  const { width, height } = spineDims(book);
  return (
    <div className="flex h-[208px] items-end pb-4">
      <button
        type="button"
        onClick={() => onPick(book.id)}
        aria-label={`《${book.title}》${book.author ? `，${book.author}` : ""}，${statusLabel(book.status)}${book.totalPages > 0 ? `，读到 ${pct(book)}%` : ""}`}
        className="relative flex flex-col items-center overflow-hidden rounded-t-[3px] shadow-[inset_-3px_0_5px_rgba(0,0,0,0.35),inset_2px_0_3px_rgba(255,255,255,0.18)] transition-transform active:-translate-y-1.5"
        style={{ width, height, background: book.spineColor }}
      >
        <span aria-hidden className="mt-2 h-px w-3/5 bg-[#e8cf8f]/80" />
        <span aria-hidden className="mt-1 h-px w-3/5 bg-[#e8cf8f]/50" />
        {book.status === "reading" && (
          <span
            aria-hidden
            className="absolute right-1 top-0 h-9 w-1.5 bg-[#c19a4b] shadow"
            style={{ clipPath: "polygon(0 0,100% 0,100% 100%,50% 82%,0 100%)" }}
          />
        )}
        <span className="spine-title font-serif-cn mt-2 max-h-[62%] overflow-hidden text-[13px] font-bold leading-none text-[#f6efdd]">
          {book.title}
        </span>
        <span className="mt-auto flex flex-col items-center pb-2">
          {book.status === "done" && (
            <span aria-hidden className="text-[10px] text-[#e8cf8f]">✓</span>
          )}
          <span aria-hidden className="mb-1 mt-1 h-px w-3/5 bg-[#e8cf8f]/80" />
          <span className="spine-title max-h-12 overflow-hidden text-[9px] leading-none text-[#e8dcc0]/90">
            {book.author}
          </span>
        </span>
      </button>
    </div>
  );
}

/* ---------- 封面网格 ---------- */

function CoverGrid({
  books,
  total,
  onPick,
}: {
  books: Book[];
  total: number;
  onPick: (id: number) => void;
}) {
  if (books.length === 0) {
    return (
      <div className="paper-card rounded-2xl p-8 text-center text-sm text-[var(--dim)]">
        {total === 0 ? "书架还空着，先上架一本吧。" : "没有符合条件的书，换个筛选试试。"}
      </div>
    );
  }
  return (
    <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
      {books.map((book) => (
        <button
          key={book.id}
          type="button"
          onClick={() => onPick(book.id)}
          aria-label={`《${book.title}》，${statusLabel(book.status)}`}
          className="text-left"
        >
          <span
            className="relative flex aspect-[3/4.2] flex-col rounded-r-md rounded-l-sm p-2.5 shadow-[inset_4px_0_6px_rgba(0,0,0,0.3)]"
            style={{ background: book.spineColor }}
          >
            <span aria-hidden className="pointer-events-none absolute inset-1.5 rounded-sm border border-[#e8cf8f]/50" />
            <span className="relative text-[10px] tracking-widest text-[#e8dcc0]/90">
              {book.category}
            </span>
            <span className="font-serif-cn relative mt-2 line-clamp-4 text-[15px] font-bold leading-snug text-[#f6efdd]">
              {book.title}
            </span>
            <span className="relative mt-auto">
              <span className="block truncate text-[11px] text-[#e8dcc0]">{book.author}</span>
              <span className="mt-1 block text-[10px] text-[#e8cf8f]">
                {statusLabel(book.status)}
                {book.totalPages > 0 && book.status !== "want" ? ` · ${pct(book)}%` : ""}
                {book.rating > 0 ? ` · ${"★".repeat(book.rating)}` : ""}
              </span>
            </span>
          </span>
        </button>
      ))}
    </div>
  );
}

/* ---------- 书籍详情 ---------- */

function BookDetail(props: {
  book: Book;
  excerpts: Excerpt[];
  onClose: () => void;
  onProgress: (page: number) => void;
  progressPending: boolean;
  onMeta: (args: { status?: Status; rating?: number }) => void;
  onEdit: () => void;
  onDelete: () => void;
  onAddExcerpt: (args: { text: string; page: number; note: string }) => void;
  addingExcerpt: boolean;
  onDeleteExcerpt: (id: number) => void;
  onToggleFav: (e: Excerpt) => void;
}) {
  const { book } = props;
  const [page, setPage] = useState(book.currentPage);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [excerptText, setExcerptText] = useState("");
  const [excerptPage, setExcerptPage] = useState("");
  const [excerptNote, setExcerptNote] = useState("");
  const [excerptError, setExcerptError] = useState("");

  useEffect(() => setPage(book.currentPage), [book.currentPage]);

  const submitExcerpt = (e: FormEvent) => {
    e.preventDefault();
    if (!excerptText.trim()) {
      setExcerptError("先写下摘录的内容");
      return;
    }
    setExcerptError("");
    props.onAddExcerpt({
      text: excerptText.trim(),
      page: Number(excerptPage) || 0,
      note: excerptNote.trim(),
    });
    setExcerptText("");
    setExcerptPage("");
    setExcerptNote("");
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
      <button
        type="button"
        aria-label="关闭详情"
        onClick={props.onClose}
        className="absolute inset-0 bg-black/55"
      />
      <div className="paper-card relative max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl p-5 pb-safe-offset-5 sm:rounded-3xl">
        <div className="flex gap-4">
          <div
            aria-hidden
            className="relative flex aspect-[3/4.2] w-24 shrink-0 flex-col rounded-r-md rounded-l-sm p-2.5 shadow-[inset_4px_0_6px_rgba(0,0,0,0.3)]"
            style={{ background: book.spineColor }}
          >
            <span className="pointer-events-none absolute inset-1.5 rounded-sm border border-[#e8cf8f]/50" />
            <span className="font-serif-cn relative line-clamp-4 text-sm font-bold leading-snug text-[#f6efdd]">
              {book.title}
            </span>
            <span className="relative mt-auto truncate text-[10px] text-[#e8dcc0]">
              {book.author}
            </span>
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="font-serif-cn text-xl font-bold leading-tight">《{book.title}》</h2>
            <p className="mt-1 text-sm text-[var(--dim)]">
              {[book.author, book.category, book.shelf].filter(Boolean).join(" · ")}
            </p>
            <div className="mt-2 flex items-center gap-0.5" role="group" aria-label="评分">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-label={`评 ${n} 星`}
                  aria-pressed={book.rating === n}
                  onClick={() => props.onMeta({ rating: book.rating === n ? 0 : n })}
                  className={`px-0.5 text-xl leading-none ${n <= book.rating ? "text-[var(--brass)]" : "text-[var(--border)]"}`}
                >
                  ★
                </button>
              ))}
              <span className="ml-1 text-xs text-[var(--dim)]">
                {book.rating > 0 ? `${book.rating} 星` : "点星评分"}
              </span>
            </div>
            <div className="mt-2.5 flex flex-wrap gap-1.5" role="group" aria-label="阅读状态">
              {STATUSES.map((s) => (
                <button
                  key={s.value}
                  type="button"
                  aria-pressed={book.status === s.value}
                  onClick={() => props.onMeta({ status: s.value })}
                  className={`rounded-full border px-3 py-1 text-xs ${
                    book.status === s.value
                      ? "border-[var(--wall)] bg-[var(--wall)] font-semibold text-[#f3ead8]"
                      : "border-[var(--border)] text-[var(--dim)]"
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
          <button
            type="button"
            aria-label="关闭"
            onClick={props.onClose}
            className="h-9 w-9 shrink-0 rounded-full border border-[var(--border)] text-[var(--dim)]"
          >
            ✕
          </button>
        </div>

        {book.note && (
          <p className="mt-4 rounded-xl bg-[var(--surface-2)] px-3.5 py-2.5 text-sm">{book.note}</p>
        )}

        {/* 进度 */}
        <section aria-label="阅读进度" className="mt-5">
          <div className="flex items-baseline justify-between">
            <h3 className="font-serif-cn font-bold">阅读进度</h3>
            <p className="text-sm text-[var(--dim)]">
              {book.totalPages > 0
                ? `第 ${book.currentPage} / ${book.totalPages} 页 · ${pct(book)}%`
                : `已读 ${book.currentPage} 页（还没填总页数）`}
            </p>
          </div>
          {book.totalPages > 0 && (
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--surface-2)]" aria-hidden>
              <div
                className="h-full rounded-full bg-[var(--brass)] transition-all"
                style={{ width: `${pct(book)}%` }}
              />
            </div>
          )}
          <div className="mt-3 flex items-center gap-2">
            <input
              {...FIELDS.setProgress.currentPage}
              aria-label="读到的页码"
              value={page}
              onChange={(e) => setPage(Math.max(0, Number(e.target.value) || 0))}
              className="w-24 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none"
            />
            <span className="text-sm text-[var(--dim)]">页</span>
            {[10, 30].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setPage((p) => p + n)}
                className="rounded-full border border-[var(--border)] px-3 py-1.5 text-xs"
              >
                +{n} 页
              </button>
            ))}
            <button
              type="button"
              disabled={props.progressPending || page === book.currentPage}
              onClick={() => props.onProgress(page)}
              className="ml-auto rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--on-accent)] disabled:opacity-40"
            >
              记录进度
            </button>
          </div>
          {book.totalPages > 0 && (
            <input
              aria-label="拖动调整进度"
              type="range"
              min={0}
              max={book.totalPages}
              value={Math.min(page, book.totalPages)}
              onChange={(e) => setPage(Number(e.target.value))}
              className="mt-2 w-full"
            />
          )}
        </section>

        {/* 摘录 */}
        <section aria-label="这本书的摘录" className="mt-6">
          <h3 className="font-serif-cn font-bold">
            摘录{props.excerpts.length > 0 ? ` · ${props.excerpts.length}` : ""}
          </h3>
          <form onSubmit={submitExcerpt} className="mt-2.5 space-y-2">
            <textarea
              {...FIELDS.addExcerpt.text}
              aria-label="摘录内容"
              value={excerptText}
              onChange={(e) => setExcerptText(e.target.value)}
              placeholder="抄下一句打动你的话…"
              rows={2}
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-sm outline-none"
            />
            {excerptError && <p className="text-xs text-[var(--accent)]">{excerptError}</p>}
            <div className="flex gap-2">
              <input
                {...FIELDS.addExcerpt.page}
                aria-label="摘录页码"
                value={excerptPage}
                onChange={(e) => setExcerptPage(e.target.value)}
                placeholder="页码"
                className="w-24 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none"
              />
              <input
                {...FIELDS.addExcerpt.note}
                aria-label="我的批注"
                value={excerptNote}
                onChange={(e) => setExcerptNote(e.target.value)}
                placeholder="我的批注（可选）"
                className="min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none"
              />
              <button
                type="submit"
                disabled={props.addingExcerpt}
                className="shrink-0 rounded-full bg-[var(--wall)] px-4 py-2 text-sm font-semibold text-[#f3ead8] disabled:opacity-40"
              >
                记下
              </button>
            </div>
          </form>
          <div className="mt-3 space-y-2.5">
            {props.excerpts.map((e) => (
              <ExcerptCard
                key={e.id}
                excerpt={e}
                onDelete={() => props.onDeleteExcerpt(e.id)}
                onToggleFav={() => props.onToggleFav(e)}
              />
            ))}
            {props.excerpts.length === 0 && (
              <p className="text-sm text-[var(--dim)]">还没有摘录，读到好句子就抄下来。</p>
            )}
          </div>
        </section>

        {/* 操作 */}
        <div className="mt-6 flex gap-2 border-t border-[var(--border)] pt-4">
          <button
            type="button"
            onClick={props.onEdit}
            className="flex-1 rounded-full border border-[var(--border)] py-2.5 text-sm font-medium"
          >
            编辑书籍信息
          </button>
          {confirmDelete ? (
            <button
              type="button"
              onClick={props.onDelete}
              className="flex-1 rounded-full bg-[var(--accent)] py-2.5 text-sm font-semibold text-[var(--on-accent)]"
            >
              确认移除（含摘录）
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="flex-1 rounded-full border border-[var(--accent)] py-2.5 text-sm font-medium text-[var(--accent)]"
            >
              从书架移除
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function ExcerptCard({
  excerpt,
  bookTitle,
  onDelete,
  onToggleFav,
  onPickBook,
}: {
  excerpt: Excerpt;
  bookTitle?: string;
  onDelete: () => void;
  onToggleFav: () => void;
  onPickBook?: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  return (
    <article className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
      <p className="font-serif-cn text-[15px] leading-relaxed">「{excerpt.text}」</p>
      {excerpt.note && <p className="mt-1.5 text-sm text-[var(--dim)]">批注：{excerpt.note}</p>}
      <div className="mt-2 flex items-center gap-2 text-xs text-[var(--dim)]">
        {bookTitle &&
          (onPickBook ? (
            <button type="button" onClick={onPickBook} className="font-medium text-[var(--brass)] underline-offset-2 hover:underline">
              《{bookTitle}》
            </button>
          ) : (
            <span>《{bookTitle}》</span>
          ))}
        {excerpt.page > 0 && <span>第 {excerpt.page} 页</span>}
        <span>{new Date(excerpt.createdAt).toLocaleDateString("zh-CN")}</span>
        <span className="ml-auto flex gap-1">
          <button
            type="button"
            aria-label={excerpt.favorite ? "取消收藏这条摘录" : "收藏这条摘录"}
            aria-pressed={excerpt.favorite}
            onClick={onToggleFav}
            className={`rounded-full px-2 py-1 text-sm ${excerpt.favorite ? "text-[var(--accent)]" : "text-[var(--dim)]"}`}
          >
            {excerpt.favorite ? "♥" : "♡"}
          </button>
          {confirm ? (
            <button
              type="button"
              onClick={onDelete}
              className="rounded-full bg-[var(--accent)] px-2.5 py-1 font-semibold text-[var(--on-accent)]"
            >
              确认删除
            </button>
          ) : (
            <button
              type="button"
              aria-label="删除这条摘录"
              onClick={() => setConfirm(true)}
              className="rounded-full px-2 py-1 text-[var(--dim)]"
            >
              删除
            </button>
          )}
        </span>
      </div>
    </article>
  );
}

/* ---------- 摘录页签 ---------- */

function ExcerptsTab(props: {
  books: Book[];
  excerpts: Excerpt[];
  onAdd: (args: { bookId: number; text: string; page: number; note: string }) => void;
  adding: boolean;
  onDelete: (id: number) => void;
  onToggleFav: (e: Excerpt) => void;
  onPickBook: (id: number) => void;
}) {
  const [query, setQuery] = useState("");
  const [favOnly, setFavOnly] = useState(false);
  const [bookId, setBookId] = useState("");
  const [text, setText] = useState("");
  const [page, setPage] = useState("");
  const [error, setError] = useState("");

  const titleOf = (id: number) => props.books.find((b) => b.id === id)?.title ?? "已移除的书";
  const shown = props.excerpts.filter((e) => {
    if (favOnly && !e.favorite) return false;
    const q = query.trim();
    if (!q) return true;
    return e.text.includes(q) || e.note.includes(q) || titleOf(e.bookId).includes(q);
  });

  const submit = (ev: FormEvent) => {
    ev.preventDefault();
    const id = Number(bookId) || props.books[0]?.id;
    if (!id) {
      setError("先上架一本书，再记摘录");
      return;
    }
    if (!text.trim()) {
      setError("先写下摘录的内容");
      return;
    }
    setError("");
    props.onAdd({ bookId: id, text: text.trim(), page: Number(page) || 0, note: "" });
    setText("");
    setPage("");
  };

  return (
    <div>
      <form onSubmit={submit} className="paper-card mb-4 space-y-2 rounded-2xl p-4">
        <h2 className="font-serif-cn font-bold">记一条摘录</h2>
        <div className="flex gap-2">
          <label className="sr-only" htmlFor="excerpt-book">选择书籍</label>
          <select
            id="excerpt-book"
            value={bookId}
            onChange={(e) => setBookId(e.target.value)}
            className="min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none"
          >
            <option value="">选择书籍…</option>
            {props.books.map((b) => (
              <option key={b.id} value={b.id}>
                《{b.title}》
              </option>
            ))}
          </select>
          <input
            {...FIELDS.addExcerpt.page}
            aria-label="摘录页码"
            value={page}
            onChange={(e) => setPage(e.target.value)}
            placeholder="页码"
            className="w-24 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none"
          />
        </div>
        <textarea
          {...FIELDS.addExcerpt.text}
          aria-label="摘录内容"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="抄下一句打动你的话…"
          rows={2}
          className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-sm outline-none"
        />
        {error && <p className="text-xs text-[var(--accent)]">{error}</p>}
        <button
          type="submit"
          disabled={props.adding}
          className="rounded-full bg-[var(--wall)] px-5 py-2 text-sm font-semibold text-[#f3ead8] disabled:opacity-40"
        >
          记下摘录
        </button>
      </form>

      <div className="mb-3 flex items-center gap-2">
        <input
          aria-label="搜索摘录"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜摘录 / 书名"
          className="min-w-0 flex-1 rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm outline-none"
        />
        <button
          type="button"
          aria-pressed={favOnly}
          onClick={() => setFavOnly((v) => !v)}
          className={`shrink-0 rounded-full border px-3.5 py-2 text-sm ${
            favOnly
              ? "border-[var(--accent)] bg-[var(--accent)] font-semibold text-[var(--on-accent)]"
              : "border-[var(--border)] bg-[var(--surface)] text-[var(--dim)]"
          }`}
        >
          ♥ 收藏
        </button>
      </div>

      <div className="space-y-2.5">
        {shown.map((e) => (
          <ExcerptCard
            key={e.id}
            excerpt={e}
            bookTitle={titleOf(e.bookId)}
            onDelete={() => props.onDelete(e.id)}
            onToggleFav={() => props.onToggleFav(e)}
            onPickBook={() => props.onPickBook(e.bookId)}
          />
        ))}
        {shown.length === 0 && (
          <p className="paper-card rounded-2xl p-8 text-center text-sm text-[var(--dim)]">
            {props.excerpts.length === 0
              ? "摘录墙还空着。读到好句子，抄下来贴在这里。"
              : "没有符合条件的摘录。"}
          </p>
        )}
      </div>
    </div>
  );
}

/* ---------- 阅读分析 ---------- */

function AnalysisTab({
  books,
  excerpts,
  logs,
  onPick,
}: {
  books: Book[];
  excerpts: Excerpt[];
  logs: State["logs"];
  onPick: (id: number) => void;
}) {
  const days = useMemo(() => {
    return Array.from({ length: 14 }, (_, i) => {
      const day = todayStr(i - 13);
      const pages = logs.filter((l) => l.day === day).reduce((s, l) => s + l.pages, 0);
      return { day, pages, label: `${Number(day.slice(8))}` };
    });
  }, [logs]);
  const maxDay = Math.max(10, ...days.map((d) => d.pages));
  const weekPages = days.slice(7).reduce((s, d) => s + d.pages, 0);
  const todayPages = days[13]?.pages ?? 0;

  const byCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const b of books) map.set(b.category, (map.get(b.category) ?? 0) + 1);
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [books]);
  const maxCat = Math.max(1, ...byCategory.map(([, n]) => n));

  const rated = books.filter((b) => b.rating > 0);
  const avgRating = rated.length
    ? (rated.reduce((s, b) => s + b.rating, 0) / rated.length).toFixed(1)
    : "—";
  const done = books.filter((b) => b.status === "done").length;
  const finishRate = books.length ? Math.round((done / books.length) * 100) : 0;
  const topRated = [...rated].sort((a, b) => b.rating - a.rating).slice(0, 5);
  const reading = books.filter((b) => b.status === "reading");

  if (books.length === 0) {
    return (
      <p className="paper-card rounded-2xl p-8 text-center text-sm text-[var(--dim)]">
        先上架几本书、记录几次进度，这里就会长出你的阅读画像。
      </p>
    );
  }

  return (
    <div className="space-y-4">
      <section aria-label="阅读量概览" className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {[
          { label: "今日阅读", value: `${todayPages} 页` },
          { label: "近 7 天", value: `${weekPages} 页` },
          { label: "读完率", value: `${finishRate}%` },
          { label: "平均评分", value: avgRating === "—" ? "未评分" : `${avgRating} ★` },
        ].map((s) => (
          <div key={s.label} className="paper-card rounded-2xl p-4 text-center">
            <p className="font-serif-cn text-xl font-bold">{s.value}</p>
            <p className="mt-0.5 text-xs text-[var(--dim)]">{s.label}</p>
          </div>
        ))}
      </section>

      <section aria-label="近十四天阅读量" className="paper-card rounded-2xl p-4">
        <h2 className="font-serif-cn font-bold">近 14 天阅读量</h2>
        <p className="mb-3 text-xs text-[var(--dim)]">按你在详情里「记录进度」时新增的页数统计。</p>
        <div className="flex h-32 items-end gap-1.5" role="img" aria-label={`近十四天共读 ${days.reduce((s, d) => s + d.pages, 0)} 页`}>
          {days.map((d) => (
            <div key={d.day} className="flex flex-1 flex-col items-center gap-1">
              <span className="text-[10px] text-[var(--dim)]">{d.pages > 0 ? d.pages : ""}</span>
              <div
                className={`w-full rounded-t ${d.day === todayStr() ? "bg-[var(--accent)]" : "bg-[var(--brass)]"}`}
                style={{ height: `${Math.max(3, (d.pages / maxDay) * 84)}px` }}
              />
              <span className="text-[10px] text-[var(--dim)]">{d.label}日</span>
            </div>
          ))}
        </div>
      </section>

      <div className="grid gap-4 sm:grid-cols-2">
        <section aria-label="状态分布" className="paper-card rounded-2xl p-4">
          <h2 className="font-serif-cn mb-3 font-bold">状态分布</h2>
          <div className="space-y-2.5">
            {STATUSES.map((s) => {
              const n = books.filter((b) => b.status === s.value).length;
              return (
                <div key={s.value}>
                  <div className="mb-1 flex justify-between text-sm">
                    <span>{s.label}</span>
                    <span className="text-[var(--dim)]">{n} 本</span>
                  </div>
                  <div className="h-2 rounded-full bg-[var(--surface-2)]" aria-hidden>
                    <div
                      className="h-full rounded-full bg-[var(--wall)]"
                      style={{ width: `${books.length ? (n / books.length) * 100 : 0}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
          <p className="mt-3 text-xs text-[var(--dim)]">摘录共 {excerpts.length} 条，其中收藏 {excerpts.filter((e) => e.favorite).length} 条。</p>
        </section>

        <section aria-label="分类分布" className="paper-card rounded-2xl p-4">
          <h2 className="font-serif-cn mb-3 font-bold">分类偏好</h2>
          <div className="space-y-2.5">
            {byCategory.map(([cat, n]) => (
              <div key={cat}>
                <div className="mb-1 flex justify-between text-sm">
                  <span>{cat}</span>
                  <span className="text-[var(--dim)]">{n} 本</span>
                </div>
                <div className="h-2 rounded-full bg-[var(--surface-2)]" aria-hidden>
                  <div
                    className="h-full rounded-full bg-[var(--brass)]"
                    style={{ width: `${(n / maxCat) * 100}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {reading.length > 0 && (
        <section aria-label="正在读" className="paper-card rounded-2xl p-4">
          <h2 className="font-serif-cn mb-3 font-bold">正在读</h2>
          <div className="space-y-2">
            {reading.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => onPick(b.id)}
                className="flex w-full items-center gap-3 rounded-xl border border-[var(--border)] px-3.5 py-2.5 text-left"
              >
                <span aria-hidden className="h-9 w-2 shrink-0 rounded" style={{ background: b.spineColor }} />
                <span className="min-w-0 flex-1">
                  <span className="font-serif-cn block truncate font-bold">《{b.title}》</span>
                  <span className="block text-xs text-[var(--dim)]">
                    {b.totalPages > 0
                      ? `第 ${b.currentPage} / ${b.totalPages} 页，还剩 ${b.totalPages - b.currentPage} 页`
                      : `已读 ${b.currentPage} 页`}
                  </span>
                </span>
                <span className="font-serif-cn font-bold text-[var(--brass)]">
                  {b.totalPages > 0 ? `${pct(b)}%` : ""}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {topRated.length > 0 && (
        <section aria-label="高分书单" className="paper-card rounded-2xl p-4">
          <h2 className="font-serif-cn mb-3 font-bold">我的高分书单</h2>
          <ol className="space-y-2">
            {topRated.map((b, i) => (
              <li key={b.id}>
                <button
                  type="button"
                  onClick={() => onPick(b.id)}
                  className="flex w-full items-center gap-3 text-left"
                >
                  <span className="font-serif-cn w-5 text-center font-bold text-[var(--brass)]">{i + 1}</span>
                  <span className="font-serif-cn min-w-0 flex-1 truncate font-bold">《{b.title}》</span>
                  <span className="text-sm text-[var(--dim)]">{b.author}</span>
                  <span className="text-sm text-[var(--brass)]">{"★".repeat(b.rating)}</span>
                </button>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}

/* ---------- 上架 / 编辑表单 ---------- */

type BookValues = {
  title: string;
  author: string;
  category: string;
  status: Status;
  totalPages: number;
  currentPage: number;
  rating: number;
  spineColor: string;
  shelf: string;
  note: string;
};

function BookForm(props: {
  initial: Book | null;
  shelves: string[];
  pending: boolean;
  onClose: () => void;
  onSubmit: (values: BookValues) => void;
}) {
  const b = props.initial;
  const [title, setTitle] = useState(b?.title ?? "");
  const [author, setAuthor] = useState(b?.author ?? "");
  const [category, setCategory] = useState(b?.category ?? "文学");
  const [status, setStatus] = useState<Status>(b?.status ?? "want");
  const [totalPages, setTotalPages] = useState(b && b.totalPages > 0 ? `${b.totalPages}` : "");
  const [currentPage, setCurrentPage] = useState(b && b.currentPage > 0 ? `${b.currentPage}` : "");
  const [rating, setRating] = useState(b?.rating ?? 0);
  const [color, setColor] = useState(b?.spineColor ?? SPINE_COLORS[0] ?? "#7a3b2e");
  const [shelf, setShelf] = useState(b?.shelf ?? "第一层");
  const [note, setNote] = useState(b?.note ?? "");
  const [error, setError] = useState("");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError("请填写书名");
      return;
    }
    props.onSubmit({
      title: title.trim(),
      author: author.trim(),
      category,
      status,
      totalPages: Number(totalPages) || 0,
      currentPage: Number(currentPage) || 0,
      rating,
      spineColor: color,
      shelf: shelf.trim() || "第一层",
      note: note.trim(),
    });
  };

  const inputCls =
    "w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-sm outline-none";
  const labelCls = "mb-1 block text-xs font-medium text-[var(--dim)]";

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
      <button type="button" aria-label="关闭表单" onClick={props.onClose} className="absolute inset-0 bg-black/55" />
      <form
        onSubmit={submit}
        className="paper-card relative max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl p-5 pb-safe-offset-5 sm:rounded-3xl"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-serif-cn text-xl font-bold">{b ? "编辑这本书" : "上架一本实体书"}</h2>
          <button
            type="button"
            aria-label="关闭"
            onClick={props.onClose}
            className="h-9 w-9 rounded-full border border-[var(--border)] text-[var(--dim)]"
          >
            ✕
          </button>
        </div>

        <div className="space-y-3.5">
          <div>
            <label className={labelCls} htmlFor="book-title">书名 *</label>
            <input
              {...FIELDS.addBook.title}
              id="book-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="如：活着"
              className={inputCls}
            />
            {error && <p className="mt-1 text-xs text-[var(--accent)]">{error}</p>}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls} htmlFor="book-author">作者</label>
              <input {...FIELDS.addBook.author} id="book-author" value={author} onChange={(e) => setAuthor(e.target.value)} placeholder="作者名" className={inputCls} />
            </div>
            <div>
              <label className={labelCls} htmlFor="book-category">分类</label>
              <select id="book-category" value={category} onChange={(e) => setCategory(e.target.value)} className={inputCls}>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <span className={labelCls}>阅读状态</span>
            <div className="flex gap-1.5" role="group" aria-label="阅读状态">
              {STATUSES.map((s) => (
                <button
                  key={s.value}
                  type="button"
                  aria-pressed={status === s.value}
                  onClick={() => setStatus(s.value)}
                  className={`flex-1 rounded-full border py-2 text-sm ${
                    status === s.value
                      ? "border-[var(--wall)] bg-[var(--wall)] font-semibold text-[#f3ead8]"
                      : "border-[var(--border)] text-[var(--dim)]"
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className={labelCls} htmlFor="book-total">总页数</label>
              <input {...FIELDS.addBook.totalPages} id="book-total" value={totalPages} onChange={(e) => setTotalPages(e.target.value)} placeholder="如 320" className={inputCls} />
            </div>
            <div>
              <label className={labelCls} htmlFor="book-current">读到第几页</label>
              <input {...FIELDS.addBook.currentPage} id="book-current" value={currentPage} onChange={(e) => setCurrentPage(e.target.value)} placeholder="0" className={inputCls} />
            </div>
            <div>
              <label className={labelCls} htmlFor="book-shelf">放在哪层</label>
              <input {...FIELDS.addBook.shelf} id="book-shelf" value={shelf} onChange={(e) => setShelf(e.target.value)} list="shelf-options" placeholder="第一层" className={inputCls} />
              <datalist id="shelf-options">
                {["第一层", "第二层", "第三层", "床头", "书桌", ...props.shelves]
                  .filter((v, i, a) => a.indexOf(v) === i)
                  .map((s) => (
                    <option key={s} value={s} />
                  ))}
              </datalist>
            </div>
          </div>

          <div>
            <span className={labelCls}>书脊颜色（照着实物选）</span>
            <div className="flex flex-wrap items-center gap-2">
              {SPINE_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`书脊颜色 ${c}`}
                  aria-pressed={color === c}
                  onClick={() => setColor(c)}
                  className={`h-9 w-7 rounded-t-sm shadow-inner ${color === c ? "ring-2 ring-[var(--brass)] ring-offset-2 ring-offset-[var(--surface)]" : ""}`}
                  style={{ background: c }}
                />
              ))}
              <span aria-hidden className="ml-1 flex h-14 w-8 items-center justify-center rounded-t-sm shadow" style={{ background: color }}>
                <span className="spine-title font-serif-cn max-h-12 overflow-hidden text-[10px] font-bold text-[#f6efdd]">
                  {title || "书名"}
                </span>
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span className="text-xs font-medium text-[var(--dim)]">评分</span>
            <div className="flex gap-0.5" role="group" aria-label="评分">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-label={`评 ${n} 星`}
                  aria-pressed={rating === n}
                  onClick={() => setRating(rating === n ? 0 : n)}
                  className={`px-0.5 text-2xl leading-none ${n <= rating ? "text-[var(--brass)]" : "text-[var(--border)]"}`}
                >
                  ★
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className={labelCls} htmlFor="book-note">备注（版本、购买处、借给了谁…）</label>
            <textarea {...FIELDS.addBook.note} id="book-note" value={note} onChange={(e) => setNote(e.target.value)} rows={2} className={inputCls} />
          </div>
        </div>

        <button
          type="submit"
          disabled={props.pending}
          className="mt-5 w-full rounded-full bg-[var(--accent)] py-3 font-semibold text-[var(--on-accent)] disabled:opacity-40"
        >
          {b ? "保存修改" : "摆上书架"}
        </button>
      </form>
    </div>
  );
}
