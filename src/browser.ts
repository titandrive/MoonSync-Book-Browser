// The book browser: MoonSync's base, with a plain toolbar. Its pane is marked with a class while it shows the
// browser base, and styles.css hides the Bases buttons it doesn't need. Bases' search box sits in the toolbar,
// always open, so Ctrl+F (Bases' own Find) and a click both land in it.

import { BookInsightsView, INSIGHTS_VIEW } from "./insights";
import { BookWordsView, WORDS_VIEW } from "./words";
import { BookQuotesView, QUOTES_VIEW } from "./quotes";
import { RATING_VIEWS, openRatingMenu, ratingOf, ratingRule, renderStars, ruleLabel, setRatingRule } from "./ratings";
import { App, Platform, Plugin, TFile, View, WorkspaceLeaf, debounce, normalizePath, setIcon } from "obsidian";

const BROWSER_CLASS = "moonsync-book-browser";
const SEARCH_ITEM = "moonsync-search-item";
const PLACEHOLDER = "Search books";
/** The tabs with something to search through; the box is hidden on the others (Reading, Words, Insights...). */
const SEARCH_VIEWS = new Set(["All books", "Finished", "By author", "Table"]);
const NO_SEARCH_CLASS = "moonsync-no-search";
const FILTER_ITEM = "moonsync-filter-item";
const CHIP = "moonsync-filter-chip";
/** What gets a haptic tick on phones: tabs, buttons, links, cards and table rows. */
const TAPPABLE = "[data-view], button, a, [role='button'], .clickable-icon, .bases-toolbar-item, .bases-cards-item, .bases-tr";
const STATUS_BADGE = "moonsync-card-status";
const HIGHLIGHT_BADGE = "moonsync-card-highlights";

// Hardcover status (hardcover_status in the note) shown at the bottom of a book's cover, with its icon.
const STATUS_BADGES: Record<string, [string, string]> = {
	reading: ["Reading", "book-open"],
	read: ["Finished", "check"],
	paused: ["Paused", "pause"],
	abandoned: ["Abandoned", "x"],
	"want-to-read": ["Want to read", "bookmark"],
};

interface BasesLeafView extends View {
	file?: TFile | null;
	controller?: BasesController;
}

interface BasesController {
	updateSearchQuery?: (query: string) => void;
	getQueryViewNames?: () => string[];
	selectView?: (name: string) => void;
	view?: { type?: string; items?: BasesCardItem[]; config?: { name?: string } };
}

interface BasesCardItem {
	coverEl?: HTMLElement;
	entry?: { file?: TFile };
}

export class BookBrowser {
	private watched = new WeakSet<object>();
	private wired = new WeakSet<HTMLElement>();
	private focused = new WeakSet<object>();
	/** The rating filter on All books, read from the browser base (see ratings.ts). */
	private rule: string | null = null;

	constructor(private plugin: Plugin, private browserPath: () => string) {}

	get app(): App {
		return this.plugin.app;
	}

	onload(): void {
		const refresh = debounce(() => this.refresh(), 50, true);
		this.plugin.registerEvent(this.app.workspace.on("layout-change", refresh));
		this.plugin.registerEvent(this.app.workspace.on("active-leaf-change", refresh));
		this.plugin.registerEvent(this.app.workspace.on("file-open", refresh));
		this.app.workspace.onLayoutReady(() => void this.readRule());
		// The rating filter lives in the base: follow it when it changes (here, or synced from another device).
		this.plugin.registerEvent(this.app.vault.on("modify", (file) => {
			if (file.path === normalizePath(this.browserPath())) void this.readRule();
		}));
		this.plugin.register(() => this.clear());
		// An Insights tab for the book browser: stats on the books it shows (Bases view types need Obsidian 1.10+).
		(this.plugin as unknown as { registerBasesView?: (type: string, spec: object) => void }).registerBasesView?.(INSIGHTS_VIEW, {
			name: "Insights",
			icon: "chart-bar",
			factory: (controller: BasesController, containerEl: HTMLElement) => new BookInsightsView(controller as never, containerEl, {
				open: (file, line) => void this.app.workspace.getLeaf(false).openFile(file, line === undefined ? undefined : { eState: { line } }),
				view: (name) => {
					if ((controller.getQueryViewNames?.() ?? []).includes(name)) controller.selectView?.(name);
				},
				filter: (rule) => void this.applyRule(controller as never, rule),
			}),
		});
		// The Words tab: a card per word from KOReader's Vocabulary builder.
		(this.plugin as unknown as { registerBasesView?: (type: string, spec: object) => void }).registerBasesView?.(WORDS_VIEW, {
			name: "Words",
			icon: "book-a",
			factory: (controller: BasesController, containerEl: HTMLElement) => new BookWordsView(controller as never, containerEl, {
				open: (file) => void this.app.workspace.getLeaf(false).openFile(file),
			}),
		});
		// The Quotes tab: your highlights, book by book or all together.
		(this.plugin as unknown as { registerBasesView?: (type: string, spec: object) => void }).registerBasesView?.(QUOTES_VIEW, {
			name: "Quotes",
			icon: "quote",
			factory: (controller: BasesController, containerEl: HTMLElement) => new BookQuotesView(controller as never, containerEl, {
				open: (file, line) => void this.app.workspace.getLeaf(false).openFile(file, line === undefined ? undefined : { eState: { line } }),
			}),
		});
		this.plugin.addCommand({
			id: "search-books",
			name: "Search books",
			callback: () => void this.searchBooks(),
		});
	}

	private async readRule(): Promise<void> {
		const file = this.app.vault.getAbstractFileByPath(normalizePath(this.browserPath()));
		this.rule = file instanceof TFile ? ratingRule(await this.app.vault.cachedRead(file)) : null;
		this.refresh();
	}

	/** Sets (or, for null, clears) the rating filter, and shows All books, which it narrows. */
	private async applyRule(controller: BasesLeafView["controller"], rule: string | null): Promise<void> {
		const file = this.app.vault.getAbstractFileByPath(normalizePath(this.browserPath()));
		if (!(file instanceof TFile)) return;
		await setRatingRule(this.app, file, rule);
		this.rule = rule;
		if (rule && !RATING_VIEWS.includes(controller?.view?.config?.name ?? "") && (controller?.getQueryViewNames?.() ?? []).includes("All books")) {
			controller?.selectView?.("All books");
		}
		this.refresh();
	}

	/** The Filter button, next to the search box (on phones, in its row), and the chip for a filter that's on. */
	private placeFilter(view: BasesLeafView, on: boolean): void {
		const el = view.containerEl;
		const search = el.querySelector<HTMLElement>(`.${SEARCH_ITEM}`);
		let item = el.querySelector<HTMLElement>(`.${FILTER_ITEM}`);
		if (!on || !search) {
			item?.remove();
			el.querySelectorAll(`.${CHIP}`).forEach((n) => n.remove());
			return;
		}
		if (!item) {
			item = createDiv({ cls: `bases-toolbar-item ${FILTER_ITEM}` });
			const button = item.createDiv({ cls: "text-icon-button", attr: { "aria-label": "Filter by rating", role: "button", tabindex: "0" } });
			setIcon(button.createSpan({ cls: "text-button-icon" }), "filter");
			if (!Platform.isMobile) button.createSpan({ cls: "text-button-label", text: "Filter" });
			this.plugin.registerDomEvent(button, "click", (evt: MouseEvent) => {
				const folder = normalizePath(this.browserPath()).split("/").slice(0, -1).join("/");
				openRatingMenu(this.app, folder, this.rule, evt, (rule) => void this.applyRule(view.controller, rule), view.controller?.view?.config?.name === "Finished");
			});
		}
		if (item.parentElement !== search.parentElement || item.previousElementSibling !== search) search.after(item);
		item.toggleClass("is-active", !!this.rule);
		// The chip: what the filter shows, inside the search box on All books; tap it to clear.
		const box = search.querySelector<HTMLElement>(".search-input-container");
		const input = box?.querySelector<HTMLInputElement>("input");
		let chip = box?.querySelector<HTMLElement>(`.${CHIP}`) ?? null;
		const show = !!this.rule && RATING_VIEWS.includes(view.controller?.view?.config?.name ?? "");
		if (!box || !input || !show) {
			chip?.remove();
			input?.style.removeProperty("padding-left");
			return;
		}
		const label = ruleLabel(this.rule!);
		if (chip?.dataset.label !== label) {
			chip?.remove();
			chip = box.createDiv({ cls: CHIP, attr: { role: "button", tabindex: "0", "aria-label": `Clear filter: ${label}` } });
			chip.dataset.label = label;
			chip.createSpan({ text: label });
			setIcon(chip.createSpan({ cls: "moonsync-filter-chip-x" }), "x");
			this.plugin.registerDomEvent(chip, "click", (e: MouseEvent) => {
				e.preventDefault();
				e.stopPropagation();
				void this.applyRule(view.controller, null);
			});
		}
		const pad = `${chip.offsetLeft + chip.offsetWidth + 6}px`;
		if (input.style.paddingLeft !== pad) input.style.paddingLeft = pad;
	}

	refresh(): void {
		for (const leaf of this.app.workspace.getLeavesOfType("bases")) {
			const view = leaf.view as BasesLeafView;
			// Bases redraws its toolbar often: put the search box back whenever it goes missing.
			if (!this.watched.has(view)) {
				this.watched.add(view);
				let queued = false;
				const observer = new MutationObserver(() => {
					if (queued) return;
					queued = true;
					window.requestAnimationFrame(() => {
						queued = false;
						this.sync(view);
					});
				});
				observer.observe(view.containerEl, { childList: true, subtree: true });
				this.plugin.register(() => observer.disconnect());
				// A short haptic tick on phones when tapping the view tabs, toolbar buttons, cards and table rows,
				// as in CooklangPro's recipe browser (Obsidian routes navigator.vibrate to the device's haptics).
				this.plugin.registerDomEvent(view.containerEl, "click", (evt: MouseEvent) => {
					if (!Platform.isMobile || !this.isBrowser(view)) return;
					if ((evt.target as HTMLElement | null)?.closest(TAPPABLE)) navigator.vibrate?.(10);
				}, { capture: true });
			}
			this.sync(view);
		}
	}

	private isBrowser(view: BasesLeafView): boolean {
		return view.file instanceof TFile && view.file.path === normalizePath(this.browserPath());
	}

	private sync(view: BasesLeafView): void {
		const el = view.containerEl;
		const on = this.isBrowser(view);
		el.toggleClass(BROWSER_CLASS, on);
		this.placeSearchBox(el, on);
		this.placeFilter(view, on);
		this.renderBadges(view, on);
		const search = el.querySelector<HTMLInputElement>(`.${SEARCH_ITEM} input, .bases-search-row input`);
		if (!search) return;
		if (!on) {
			if (search.placeholder === PLACEHOLDER) search.placeholder = "Find...";
			return;
		}
		if (search.placeholder !== PLACEHOLDER) search.placeholder = PLACEHOLDER;
		// Only the tabs worth searching show the box. Leaving one with a search typed clears it, so a hidden search
		// never filters the next tab.
		const name = view.controller?.view?.config?.name;
		const searchable = !name || SEARCH_VIEWS.has(name);
		el.toggleClass(NO_SEARCH_CLASS, !searchable);
		if (!searchable && search.value) {
			search.value = "";
			view.controller?.updateSearchQuery?.("");
		}
		// Bases only listens while its own search is open; pass what's typed (and cleared) straight to the view.
		if (!this.wired.has(search)) {
			this.wired.add(search);
			const apply = () => {
				if (!this.isBrowser(view)) return;
				const controller = view.controller;
				const query = search.value.trim();
				// Insights has nothing to search: typing there switches to All books, keeping the box focused.
				if (query && controller?.view?.type === INSIGHTS_VIEW && (controller.getQueryViewNames?.() ?? []).includes("All books")) {
					controller.selectView?.("All books");
					window.setTimeout(() => {
						const box = view.containerEl.querySelector<HTMLInputElement>(`.${SEARCH_ITEM} input, .bases-search-row input`);
						if (box && document.activeElement !== box) {
							box.focus();
							box.setSelectionRange(box.value.length, box.value.length);
						}
					}, 0);
				}
				controller?.updateSearchQuery?.(query);
			};
			this.plugin.registerDomEvent(search, "input", apply);
			this.plugin.registerDomEvent(search, "search" as keyof HTMLElementEventMap, apply);
			this.plugin.registerDomEvent(search, "keydown", (e: KeyboardEvent) => {
				if (e.key === "Escape" && search.value) {
					e.preventDefault();
					e.stopPropagation();
					search.value = "";
					apply();
				}
			});
			const clear = search.parentElement?.querySelector<HTMLElement>(".search-input-clear-button");
			if (clear) this.plugin.registerDomEvent(clear, "click", () => {
				search.value = "";
				apply();
			});
		}
		// On desktop the box is ready to type in when the browser opens (not on phones: the keyboard would cover it).
		if (!this.focused.has(view) && !Platform.isMobile && this.app.workspace.getMostRecentLeaf()?.view === view) {
			this.focused.add(view);
			window.setTimeout(() => search.focus(), 0);
		}
	}

	/**
	 * Small badges on each card's cover: the book's Hardcover status at the bottom and its highlight count top right.
	 * They're redrawn only when what they say changes, since Bases rebuilds cards as you scroll and search.
	 */
	private renderBadges(view: BasesLeafView, on: boolean): void {
		if (!on) {
			view.containerEl.querySelectorAll(`.${STATUS_BADGE}, .${HIGHLIGHT_BADGE}`).forEach((n) => n.remove());
			return;
		}
		for (const item of view.controller?.view?.items ?? []) {
			const cover = item?.coverEl;
			const file = item?.entry?.file;
			if (!(cover instanceof HTMLElement) || !(file instanceof TFile)) continue;
			const fm = this.app.metadataCache.getFileCache(file)?.frontmatter;
			const status = STATUS_BADGES[String(fm?.hardcover_status ?? "")];
			const count = Number(fm?.highlights_count) || 0;
			// Your rating, when you've given one, takes the status badge's place.
			const rating = ratingOf(fm);
			if (rating) this.starBadge(cover, rating);
			else this.badge(cover, STATUS_BADGE, status ? status[0] : "", status ? status[1] : "");
			this.badge(cover, HIGHLIGHT_BADGE, count > 0 ? String(count) : "", "highlighter", `${count} highlight${count === 1 ? "" : "s"}`);
		}
	}

	private starBadge(cover: HTMLElement, rating: number): void {
		const key = `rating:${rating}`;
		let badge = cover.querySelector<HTMLElement>(`:scope > .${STATUS_BADGE}`);
		if (badge?.dataset.text === key) return;
		badge?.remove();
		badge = cover.createDiv({ cls: `moonsync-card-badge ${STATUS_BADGE} moonsync-card-rating`, attr: { "aria-label": `Rated ${rating} of 5` } });
		badge.dataset.text = key;
		renderStars(badge, rating);
	}

	private badge(cover: HTMLElement, cls: string, text: string, icon: string, label?: string): void {
		let badge = cover.querySelector<HTMLElement>(`:scope > .${cls}`);
		if (!text) {
			badge?.remove();
			return;
		}
		if (badge?.dataset.text === text) return;
		badge?.remove();
		badge = cover.createDiv({ cls: `moonsync-card-badge ${cls}` });
		badge.dataset.text = text;
		if (label) badge.setAttr("aria-label", label);
		setIcon(badge.createSpan({ cls: "moonsync-card-badge-icon" }), icon);
		badge.createSpan({ text });
	}

	/**
	 * Moves Bases' search box into the toolbar (before Sort) for the browser, and back into its own row for any other
	 * base shown in the same tab. On phones the box goes in that row instead, on its own line under the toolbar.
	 */
	private placeSearchBox(el: HTMLElement, inToolbar: boolean): void {
		const toolbar = el.querySelector<HTMLElement>(".bases-toolbar");
		const row = el.querySelector<HTMLElement>(".bases-search-row");
		if (!toolbar || !row) return;
		let item = el.querySelector<HTMLElement>(`.${SEARCH_ITEM}`);
		const box = (item ?? row).querySelector<HTMLElement>(".search-input-container");
		if (inToolbar) {
			if (!item) item = createDiv({ cls: `bases-toolbar-item ${SEARCH_ITEM}` });
			if (Platform.isMobile) {
				if (item.parentElement !== row) row.appendChild(item);
			} else if (item.parentElement !== toolbar) {
				toolbar.insertBefore(item, toolbar.querySelector(".bases-toolbar-sort-menu"));
			}
			if (box && box.parentElement !== item) item.appendChild(box);
		} else if (item) {
			if (box) row.appendChild(box);
			item.remove();
		}
	}

	/** Opens the browser (if it isn't open) and puts the cursor in its search box. */
	private async searchBooks(): Promise<void> {
		const path = normalizePath(this.browserPath());
		const find = () => this.app.workspace.getLeavesOfType("bases").find((l) => (l.view as BasesLeafView).file?.path === path);
		let leaf: WorkspaceLeaf | undefined = find();
		if (!leaf) {
			const file = this.app.vault.getAbstractFileByPath(path);
			if (!(file instanceof TFile)) return;
			leaf = this.app.workspace.getLeaf(false);
			await leaf.openFile(file);
		}
		await this.app.workspace.revealLeaf(leaf);
		this.app.workspace.setActiveLeaf(leaf, { focus: true });
		// On a tab without search (Reading, Words...), go to All books, which has it.
		const controller = (leaf.view as BasesLeafView).controller;
		const name = controller?.view?.config?.name;
		if (name && !SEARCH_VIEWS.has(name) && (controller?.getQueryViewNames?.() ?? []).includes("All books")) controller?.selectView?.("All books");
		for (let i = 0; i < 20; i++) {
			const input = leaf.view.containerEl.querySelector<HTMLInputElement>(`.${SEARCH_ITEM} input`);
			if (input && input.offsetParent !== null) {
				input.focus();
				input.select();
				return;
			}
			await new Promise((r) => window.setTimeout(r, 50));
		}
	}

	private clear(): void {
		for (const leaf of this.app.workspace.getLeavesOfType("bases")) {
			const el = leaf.view.containerEl;
			this.placeSearchBox(el, false);
			el.querySelectorAll(`.${STATUS_BADGE}, .${HIGHLIGHT_BADGE}, .${FILTER_ITEM}, .${CHIP}`).forEach((n) => n.remove());
			el.removeClass(BROWSER_CLASS);
			const search = el.querySelector<HTMLInputElement>(".bases-search-row input");
			if (search?.placeholder === PLACEHOLDER) search.placeholder = "Find...";
		}
	}
}
