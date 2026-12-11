// The Words view: a Bases view type for the Book Browser's Words tab. MoonSync writes a note per word from KOReader's
// Vocabulary builder (see MoonSync's vocabulary.ts); this shows each as a card: the word, how it's said, its part of
// speech and definition, the sentence it was found in with the word marked, and the book it came from with its cover.
// The base's sort, filters and search decide which words show and in what order.
//
// A Learning / Learned toggle splits the words. Learn marks the note learned (learned: true, learned_date); MoonSync
// then deletes the word from KOReader's Vocabulary builder and drops it from its book's Vocabulary section, and the
// note stays. Undo sets learned: false: the word is back under Learning, but not in KOReader unless added there again.

import { App, BasesView, QueryController, TFile, normalizePath, setIcon } from "obsidian";

export const WORDS_VIEW = "moonsync-words";

type Frontmatter = Record<string, unknown>;

const SIDE_KEY = "moonsync-words-side";

/** Parts of speech, shortened when a long word, its pronunciation and the Learn button don't fit on one line. */
const POS_SHORT: Record<string, string> = {
	noun: "n", verb: "v", adjective: "adj", adverb: "adv", pronoun: "pron", preposition: "prep",
	conjunction: "conj", interjection: "interj", abbreviation: "abbr", "transitive verb": "v", "intransitive verb": "v",
};

const isLearned = (fm: Frontmatter) => fm.learned === true || fm.learned === "true";

const today = () => {
	const d = new Date();
	const two = (n: number) => `0${n}`.slice(-2);
	return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
};

const text = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v).trim() : "");

export interface WordActions {
	open(file: TFile): void;
}

export class BookWordsView extends BasesView {
	type = WORDS_VIEW;

	constructor(controller: QueryController, private el: HTMLElement, private actions: WordActions) {
		super(controller);
		el.addClass("moonsync-words-host");
		// Card widths change with the pane and the screen: refit each card's top line when they do.
		const observer = new ResizeObserver(() => this.fitHeads());
		observer.observe(el);
		this.register(() => observer.disconnect());
	}

	/** Each card's part of speech in full ("adjective"), or shortened ("adj") when the top line doesn't fit. */
	private fitHeads(): void {
		for (const head of Array.from(this.el.querySelectorAll<HTMLElement>(".moonsync-word-head"))) {
			const pos = head.querySelector<HTMLElement>(".moonsync-word-pos");
			if (!pos || !pos.dataset.short) continue;
			pos.setText(pos.dataset.full ?? "");
			const cut = Array.from(head.querySelectorAll<HTMLElement>(".moonsync-word, .moonsync-word-phonetic"))
				.some((e) => e.scrollWidth > e.clientWidth + 1);
			if (cut) pos.setText(pos.dataset.short);
		}
	}

	private fm(file: TFile): Frontmatter {
		return (this.app.metadataCache.getFileCache(file)?.frontmatter ?? {}) as Frontmatter;
	}

	private get side(): "learning" | "learned" {
		return this.app.loadLocalStorage(SIDE_KEY) === "learned" ? "learned" : "learning";
	}

	onDataUpdated(): void {
		const el = this.el;
		el.empty();
		const files = this.data.data.map((e) => e.file).filter((f): f is TFile => f instanceof TFile && f.extension === "md");
		const learned = files.filter((f) => isLearned(this.fm(f)))
			// Most recently learned first.
			.sort((a, b) => text(this.fm(b).learned_date).localeCompare(text(this.fm(a).learned_date)));
		const learning = files.filter((f) => !isLearned(this.fm(f)));
		const side = this.side;

		const bar = el.createDiv({ cls: "moonsync-words-bar" });
		const seg = bar.createDiv({ cls: "moonsync-words-toggle", attr: { role: "tablist" } });
		for (const [key, label, count] of [["learning", "Learning", learning.length], ["learned", "Learned", learned.length]] as const) {
			const b = seg.createEl("button", { cls: key === side ? "is-active" : "", attr: { role: "tab", "aria-selected": String(key === side) } });
			b.appendText(label);
			b.createSpan({ cls: "moonsync-words-count", text: String(count) });
			b.addEventListener("click", () => {
				this.app.saveLocalStorage(SIDE_KEY, key);
				this.onDataUpdated();
			});
		}

		const root = el.createDiv({ cls: "moonsync-words" });
		const shown = side === "learned" ? learned : learning;
		if (!shown.length) {
			root.createDiv({
				cls: "moonsync-words-empty",
				text: side === "learned"
					? "No learned words yet. Mark a word learned and it moves here."
					: files.length
						? "You've learned every word. New words from KOReader's Vocabulary builder show up here after a sync."
						: "No words yet. Words you add to KOReader's Vocabulary builder show up here after a sync.",
			});
			return;
		}
		for (const file of shown) this.card(root, file);
		window.requestAnimationFrame(() => this.fitHeads());
	}

	/** Learn (or Undo): MoonSync takes it from there on the next sync. */
	private async setLearned(file: TFile, learned: boolean): Promise<void> {
		await this.app.fileManager.processFrontMatter(file, (fm: Frontmatter) => {
			fm.learned = learned;
			if (learned) fm.learned_date = today();
			else delete fm.learned_date;
		});
	}

	private card(root: HTMLElement, file: TFile): void {
		const fm = this.fm(file);
		const word = text(fm.word) || file.basename;
		const learned = isLearned(fm);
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
		const pos = text(fm.part_of_speech);
		if (pos) {
			const short = POS_SHORT[pos.toLowerCase()];
			const el = head.createSpan({ cls: "moonsync-word-pos", text: pos });
			if (short) {
				el.dataset.full = pos;
				el.dataset.short = short;
			}
		}
		if (learned) {
			const on = text(fm.learned_date);
			const badge = head.createSpan({ cls: "moonsync-word-learned" });
			setIcon(badge.createSpan({ cls: "moonsync-word-learned-icon" }), "check");
			badge.appendText(on ? `Learned ${shortDate(on)}` : "Learned");
		} else {
			this.button(head, null, "check", `Mark ${word} learned`, () => this.setLearned(file, true)).addClass("is-icon");
		}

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
		if (learned) {
			this.button(foot, "Undo", null, `Move ${word} back to Learning`, () => this.setLearned(file, false)).addClass("moonsync-word-date");
		} else {
			const added = text(fm.added);
			if (added) foot.createSpan({ cls: "moonsync-word-date", text: shortDate(added) });
		}
	}

	/** A button on a card that doesn't also open the word. */
	private button(parent: HTMLElement, label: string | null, icon: string | null, aria: string, run: () => Promise<void>): HTMLElement {
		const b = parent.createEl("button", { cls: "moonsync-word-action", attr: { "aria-label": aria } });
		if (icon) setIcon(b.createSpan({ cls: "moonsync-word-action-icon" }), icon);
		if (label) b.appendText(label);
		b.addEventListener("click", (e) => {
			e.stopPropagation();
			void run();
		});
		b.addEventListener("keydown", (e) => e.stopPropagation());
		return b;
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
