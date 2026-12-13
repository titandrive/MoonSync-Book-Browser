// The Quotes view: a Bases view type for the Book Browser's Quotes tab. MoonSync writes each highlight into its book
// note as a callout ("> [!quote] Chapter 3 • Mar 2, 2026") under a "... highlights" heading, with your note after a
// "> **Note:**" line. This reads them back and shows them: a list of books on the left (a picker on narrow screens)
// and the chosen book's quotes on the right, or every book's together. A search box finds a line in any book,
// Copy copies it with the book and author, and clicking a quote opens the note at it.

import { BasesView, Menu, Notice, QueryController, TFile, setIcon } from "obsidian";

export const QUOTES_VIEW = "moonsync-quotes";

const BOOK_KEY = "moonsync-quotes-book";
const SORT_KEY = "moonsync-quotes-sort";
const ALL = "";
/** Narrower than this, the book list becomes a picker above the quotes. */
const NARROW = 640;

interface Quote { text: string; note: string; meta: string; line: number }
interface Book { file: TFile; title: string; author: string; label: string; quotes: Quote[] }

const text = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v).trim() : "");

/** The highlights in a book note, in the order they're written. Bookmarks without text are left out. */
export function parseQuotes(content: string): Quote[] {
	const lines = content.split("\n");
	const quotes: Quote[] = [];
	let inHighlights = false;
	for (let i = 0; i < lines.length; i++) {
		const heading = /^#{1,6}\s+(.*)$/.exec(lines[i]);
		if (heading) {
			inHighlights = /highlights/i.test(heading[1]);
			continue;
		}
		if (!inHighlights) continue;
		const open = /^>\s*\[!([\w-]+)\][+-]?\s*(.*)$/.exec(lines[i]);
		if (!open) continue;
		const meta = open[2].trim();
		const body: string[] = [];
		let j = i + 1;
		for (; j < lines.length && lines[j].startsWith(">") && !/^>\s*\[!/.test(lines[j]); j++) body.push(lines[j].replace(/^>\s?/, ""));
		const cut = body.findIndex((l) => l.trim() === "---");
		const quoteLines = cut < 0 ? body : body.slice(0, cut);
		const note = (cut < 0 ? [] : body.slice(cut + 1)).join("\n").replace(/^\s*\*\*Note:\*\*\s*/, "").trim();
		const quote = quoteLines.join("\n").trim();
		if (quote && !/^Bookmark\b/.test(meta)) quotes.push({ text: quote, note, meta, line: i });
		i = j - 1;
	}
	return quotes;
}

export interface QuoteActions {
	/** Open a note, at a line. */
	open(file: TFile, line?: number): void;
}

export class BookQuotesView extends BasesView {
	type = QUOTES_VIEW;
	private books: Book[] = [];
	private query = "";
	private loading = 0;
	private cache = new Map<string, { mtime: number; quotes: Quote[] }>();

	constructor(controller: QueryController, private el: HTMLElement, private actions: QuoteActions) {
		super(controller);
		// Quotes fill the pane and scroll in their own columns, so the pane itself doesn't scroll. Bases can hand the
		// same element to the next tab: take the class off when this view goes, or that tab can't scroll.
		el.addClass("moonsync-quotes-host");
		this.register(() => el.removeClass("moonsync-quotes-host"));
		let narrow: boolean | null = null;
		const observer = new ResizeObserver(() => {
			const now = el.clientWidth > 0 && el.clientWidth < NARROW;
			if (now !== narrow) {
				narrow = now;
				this.draw();
			}
		});
		observer.observe(el);
		this.register(() => observer.disconnect());
	}

	private get picked(): string {
		return this.app.loadLocalStorage(BOOK_KEY) ?? ALL;
	}

	private get sort(): "count" | "title" {
		return this.app.loadLocalStorage(SORT_KEY) === "title" ? "title" : "count";
	}

	onDataUpdated(): void {
		void this.readQuotes();
	}

	private async readQuotes(): Promise<void> {
		const run = ++this.loading;
		const files = this.data.data.map((e) => e.file).filter((f): f is TFile => f instanceof TFile && f.extension === "md");
		const books: Book[] = [];
		for (const file of files) {
			let entry = this.cache.get(file.path);
			if (!entry || entry.mtime !== file.stat.mtime) {
				entry = { mtime: file.stat.mtime, quotes: parseQuotes(await this.app.vault.cachedRead(file)) };
				this.cache.set(file.path, entry);
			}
			if (run !== this.loading) return;
			if (!entry.quotes.length) continue;
			const fm = this.app.metadataCache.getFileCache(file)?.frontmatter ?? {};
			const title = text(fm.title) || file.basename;
			books.push({ file, title, author: text(fm.author), label: title, quotes: entry.quotes });
		}
		// The same book from two readers: tell them apart by folder (KOReader, MoonReader...).
		const seen = new Map<string, number>();
		for (const b of books) seen.set(b.title, (seen.get(b.title) ?? 0) + 1);
		for (const b of books) if ((seen.get(b.title) ?? 0) > 1) b.label = `${b.title} (${b.file.parent?.name ?? ""})`;
		this.books = books;
		this.draw();
	}

	private sorted(): Book[] {
		const by = this.sort;
		return [...this.books].sort((a, b) => (by === "count" ? b.quotes.length - a.quotes.length : 0) || a.label.localeCompare(b.label));
	}

	private draw(): void {
		const el = this.el;
		const keepScroll = el.querySelector<HTMLElement>(".moonsync-quotes-list")?.scrollTop ?? 0;
		el.empty();
		const root = el.createDiv({ cls: "moonsync-quotes" });
		if (!this.books.length) {
			root.createDiv({ cls: "moonsync-quotes-empty", text: "No highlights in these books yet." });
			return;
		}
		const narrow = el.clientWidth > 0 && el.clientWidth < NARROW;
		root.toggleClass("is-narrow", narrow);
		const picked = this.books.some((b) => b.file.path === this.picked) ? this.picked : ALL;
		const total = this.books.reduce((n, b) => n + b.quotes.length, 0);
		const books = this.sorted();
		const pick = (path: string) => {
			this.app.saveLocalStorage(BOOK_KEY, path);
			this.draw();
		};

		// Books: a list beside the quotes, or a picker above them.
		const side = root.createDiv({ cls: "moonsync-quotes-side" });
		if (narrow) {
			const select = side.createEl("select", { cls: "dropdown moonsync-quotes-picker" });
			select.createEl("option", { value: ALL, text: `All books (${total})` });
			for (const b of books) select.createEl("option", { value: b.file.path, text: `${b.label} (${b.quotes.length})` });
			select.value = picked;
			select.addEventListener("change", () => pick(select.value));
		}
		const bar = side.createDiv({ cls: "moonsync-quotes-bar" });
		const search = bar.createDiv({ cls: "search-input-container moonsync-quotes-search" });
		const input = search.createEl("input", { type: "search", attr: { placeholder: "Search quotes", spellcheck: "false" } });
		input.value = this.query;
		// The order of the books: a small button beside the search box, with a menu.
		const sortButton = bar.createEl("button", { cls: "clickable-icon moonsync-quotes-sort", attr: { "aria-label": "Sort books" } });
		setIcon(sortButton, "arrow-up-down");
		sortButton.addEventListener("click", (evt) => {
			const menu = new Menu();
			const option = (value: "count" | "title", title: string, icon: string) => menu.addItem((i) => i.setTitle(title).setIcon(icon)
				.setChecked(this.sort === value).onClick(() => {
					this.app.saveLocalStorage(SORT_KEY, value);
					this.draw();
				}));
			option("count", "Most quotes first", "list-ordered");
			option("title", "By title", "arrow-down-a-z");
			menu.showAtMouseEvent(evt);
		});
		if (!narrow) {
			const list = side.createDiv({ cls: "moonsync-quotes-books" });
			const item = (path: string, label: string, count: number) => {
				const row = list.createDiv({ cls: "moonsync-quotes-book", attr: { role: "button", tabindex: "0" } });
				row.toggleClass("is-active", path === picked);
				row.createSpan({ cls: "moonsync-quotes-book-title", text: label });
				row.createSpan({ cls: "moonsync-quotes-count", text: String(count) });
				row.addEventListener("click", () => pick(path));
				row.addEventListener("keydown", (e) => {
					if (e.key === "Enter" || e.key === " ") {
						e.preventDefault();
						pick(path);
					}
				});
			};
			item(ALL, "All books", total);
			for (const b of books) item(b.file.path, b.label, b.quotes.length);
		}

		// Quotes
		const main = root.createDiv({ cls: "moonsync-quotes-main" });
		const book = this.books.find((b) => b.file.path === picked) ?? null;
		const head = main.createDiv({ cls: "moonsync-quotes-head" });
		const heading = head.createDiv();
		const title = heading.createDiv({ cls: "moonsync-quotes-heading", text: book ? book.title : "All books" });
		// The book's title opens its note.
		if (book) {
			title.addClass("is-link");
			title.setAttr("role", "link");
			title.addEventListener("click", () => this.actions.open(book.file));
		}
		const sub = heading.createDiv({ cls: "moonsync-quotes-muted" });
		const list = main.createDiv({ cls: "moonsync-quotes-list" });

		const scope = book ? [book] : books;
		const fill = () => {
			list.empty();
			const q = this.query.toLowerCase();
			let count = 0;
			for (const b of scope) {
				for (const quote of b.quotes) {
					if (q && !quote.text.toLowerCase().includes(q) && !quote.note.toLowerCase().includes(q)) continue;
					count++;
					this.quote(list, b, quote, !book);
				}
			}
			const n = book ? book.quotes.length : total;
			sub.setText([book?.author, q ? `${count} of ${n} highlights` : `${n} highlight${n === 1 ? "" : "s"}`].filter(Boolean).join(" · "));
			if (!count) list.createDiv({ cls: "moonsync-quotes-empty", text: "No quotes match." });
		};
		fill();
		list.scrollTop = keepScroll;
		input.addEventListener("input", () => {
			this.query = input.value;
			fill();
			list.scrollTop = 0;
		});
	}

	private quote(list: HTMLElement, book: Book, quote: Quote, showBook: boolean): HTMLElement {
		const card = list.createDiv({ cls: "moonsync-quote", attr: { role: "button", tabindex: "0", "aria-label": `Open in ${book.title}` } });
		card.createDiv({ cls: "moonsync-quote-text", text: quote.text });
		if (quote.note) {
			const note = card.createDiv({ cls: "moonsync-quote-note" });
			setIcon(note.createSpan({ cls: "moonsync-quote-note-icon" }), "sticky-note");
			note.createSpan({ text: quote.note });
		}
		const meta = card.createDiv({ cls: "moonsync-quote-meta" });
		if (showBook) {
			const link = meta.createSpan({ cls: "moonsync-quote-book", text: book.label, attr: { role: "link", "aria-label": `Open ${book.title}` } });
			link.addEventListener("click", (e) => {
				e.stopPropagation();
				this.actions.open(book.file);
			});
		}
		if (quote.meta) meta.createSpan({ text: quote.meta });
		const copy = meta.createEl("button", { cls: "moonsync-quote-copy clickable-icon", attr: { "aria-label": "Copy quote" } });
		setIcon(copy, "copy");
		copy.addEventListener("click", (e) => {
			e.stopPropagation();
			const by = [book.title, book.author].filter(Boolean).join(", ");
			void navigator.clipboard.writeText(`${quote.text}\n— ${by}`).then(() => new Notice("Quote copied"));
		});
		const open = () => this.actions.open(book.file, quote.line);
		card.addEventListener("click", () => {
			// Let a text selection be, so a part of the quote can be copied by hand.
			if (window.getSelection()?.toString()) return;
			open();
		});
		card.addEventListener("keydown", (e) => {
			if (e.key === "Enter") open();
		});
		return card;
	}
}
