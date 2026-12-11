// The Words view: a Bases view type for the Book Browser's Words tab. MoonSync writes a note per word from KOReader's
// Vocabulary builder (see MoonSync's vocabulary.ts); this shows each as a card: the word, how it's said, its part of
// speech and definition, the sentence it was found in with the word marked, and the book it came from with its cover.
// The base's sort, filters and search decide which words show and in what order.

import { App, BasesView, QueryController, TFile, normalizePath } from "obsidian";

export const WORDS_VIEW = "moonsync-words";

type Frontmatter = Record<string, unknown>;

const text = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v).trim() : "");

export interface WordActions {
	open(file: TFile): void;
}

export class BookWordsView extends BasesView {
	type = WORDS_VIEW;

	constructor(controller: QueryController, private el: HTMLElement, private actions: WordActions) {
		super(controller);
		el.addClass("moonsync-words-host");
	}

	onDataUpdated(): void {
		const el = this.el;
		el.empty();
		const files = this.data.data.map((e) => e.file).filter((f): f is TFile => f instanceof TFile && f.extension === "md");
		const root = el.createDiv({ cls: "moonsync-words" });
		if (!files.length) {
			root.createDiv({ cls: "moonsync-words-empty", text: "No words yet. Words you add to KOReader's Vocabulary builder show up here after a sync." });
			return;
		}
		for (const file of files) this.card(root, file);
	}

	private card(root: HTMLElement, file: TFile): void {
		const fm = (this.app.metadataCache.getFileCache(file)?.frontmatter ?? {}) as Frontmatter;
		const word = text(fm.word) || file.basename;
		const card = root.createDiv({ cls: "moonsync-word-card", attr: { tabindex: "0", role: "button", "aria-label": `Open ${word}` } });
		card.addEventListener("click", () => this.actions.open(file));
		card.addEventListener("keydown", (e) => {
			if (e.key === "Enter" || e.key === " ") {
				e.preventDefault();
				this.actions.open(file);
			}
		});

		const head = card.createDiv({ cls: "moonsync-word-head" });
		head.createSpan({ cls: "moonsync-word", text: word });
		if (text(fm.phonetic)) head.createSpan({ cls: "moonsync-word-phonetic", text: text(fm.phonetic) });
		if (text(fm.part_of_speech)) head.createSpan({ cls: "moonsync-word-pos", text: text(fm.part_of_speech) });

		const definition = text(fm.definition);
		card.createDiv({ cls: `moonsync-word-definition${definition ? "" : " is-missing"}`, text: definition || "No definition found yet." });

		const context = text(fm.context);
		if (context) markWord(card.createDiv({ cls: "moonsync-word-context" }), context, text(fm.form) || word);

		const foot = card.createDiv({ cls: "moonsync-word-foot" });
		const book = this.book(fm.book, file);
		if (book.file) {
			const link = foot.createEl("a", { cls: "moonsync-word-book", attr: { href: "#", "aria-label": `Open ${book.title}` } });
			const cover = book.cover ? link.createEl("img", { cls: "moonsync-word-cover", attr: { src: book.cover, alt: "" } }) : null;
			if (!cover) link.createSpan({ cls: "moonsync-word-cover is-empty" });
			link.createSpan({ cls: "moonsync-word-book-title", text: book.title });
			link.addEventListener("click", (e) => {
				e.preventDefault();
				e.stopPropagation();
				this.actions.open(book.file!);
			});
		} else if (book.title) {
			foot.createSpan({ cls: "moonsync-word-book is-plain", text: book.title });
		}
		const added = text(fm.added);
		if (added) foot.createSpan({ cls: "moonsync-word-date", text: shortDate(added) });
	}

	/** The word's book: its note (from the `book` link) with title and cover, or just the title MoonSync had. */
	private book(value: unknown, from: TFile): { file: TFile | null; title: string; cover: string | null } {
		const raw = text(value);
		const link = raw.match(/^\[\[([^\]|#]+)(?:[#|][^\]]*)?\]\]$/)?.[1];
		const file = link ? this.app.metadataCache.getFirstLinkpathDest(link, from.path) : null;
		if (!file) return { file: null, title: link ?? raw, cover: null };
		const fm = (this.app.metadataCache.getFileCache(file)?.frontmatter ?? {}) as Frontmatter;
		return { file, title: text(fm.title) || file.basename, cover: coverUrl(this.app, file, fm) };
	}
}

/** The sentence, with the looked-up form of the word marked (the first match, ignoring case). */
function markWord(el: HTMLElement, context: string, form: string): void {
	const i = form ? context.toLowerCase().indexOf(form.toLowerCase()) : -1;
	if (i < 0) {
		el.setText(context);
		return;
	}
	el.appendText(context.slice(0, i));
	el.createEl("mark", { text: context.slice(i, i + form.length) });
	el.appendText(context.slice(i + form.length));
}

function shortDate(v: string): string {
	const t = Date.parse(v);
	if (!Number.isFinite(t)) return v;
	const d = new Date(t);
	const sameYear = d.getUTCFullYear() === new Date().getFullYear();
	return d.toLocaleDateString(undefined, { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }), timeZone: "UTC" });
}

/** A book's cover, ready for an img: its `cover` property, as a link or a path beside the note. */
function coverUrl(app: App, book: TFile, fm: Frontmatter): string | null {
	const cover = text(fm.cover).replace(/^!?\[\[|\]\]$/g, "");
	if (!cover) return null;
	if (/^https?:\/\//.test(cover)) return cover;
	const file = app.metadataCache.getFirstLinkpathDest(cover, book.path)
		?? app.vault.getAbstractFileByPath(normalizePath(`${book.parent?.path ?? ""}/${cover}`));
	return file instanceof TFile ? app.vault.getResourcePath(file) : null;
}
