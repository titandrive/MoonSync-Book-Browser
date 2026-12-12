// Ratings in the book browser. MoonSync copies your Hardcover rating into each book note as hardcover_rating
// (0.5 to 5). A rated book shows its stars at the bottom of the cover, where the status badge goes otherwise, and the
// Filter menu narrows All books by rating, like CooklangPro's recipe browser.
//
// The filter is one rule on the All books and Finished views in the browser base ("hardcover_rating >= 4"), so it's saved with the
// base and syncs. MoonSync writes the base but carries this rule over (see its markdown.ts), so it stays until it's
// cleared from the chip in the search box or the menu.

import { App, Menu, Platform, TFile, normalizePath, setIcon } from "obsidian";

/** The tabs the rating filter narrows. */
export const RATING_VIEWS = ["All books", "Finished"];
const RULE = /^        - '(hardcover_rating (?:>=|==) [0-5](?:\.5)?|!hardcover_rating)'\n/m;

/** The rating rule on All books, if one is set. */
export function ratingRule(base: string): string | null {
	return RULE.exec(base)?.[1] ?? null;
}

/** The base with All books filtered by `rule` (or not at all, for null). The same as MoonSync's withRatingFilter. */
export function withRatingRule(base: string, rule: string | null): string {
	let out = base.replace(new RegExp(RULE.source, "gm"), "");
	if (!rule) return out;
	for (const name of RATING_VIEWS) {
		const view = out.indexOf(`    name: ${name}\n`);
		if (view < 0) continue;
		const and = out.indexOf("      and:\n", view);
		const next = out.indexOf("\n  - type:", view);
		if (and < 0 || (next >= 0 && and > next)) continue;
		const at = and + "      and:\n".length;
		out = `${out.slice(0, at)}        - '${rule}'\n${out.slice(at)}`;
	}
	return out;
}

const stars = (n: number) => "★".repeat(n);

/** What a rule shows, for the chip and the menu. */
export function ruleLabel(rule: string): string {
	if (rule === "!hardcover_rating") return "Not rated";
	const n = Number(/[0-5](?:\.5)?$/.exec(rule)?.[0] ?? 0);
	return rule.includes("==") ? stars(n) : `${stars(n)} and up`;
}

const ruleFor = (n: number) => (n === 5 ? "hardcover_rating == 5" : `hardcover_rating >= ${n}`);

/** A note's rating, or 0 when it has none. */
export function ratingOf(fm: Record<string, unknown> | undefined): number {
	const r = Number(fm?.hardcover_rating);
	return Number.isFinite(r) && r > 0 ? Math.min(5, r) : 0;
}

/** Stars for a rating, whole and half, as icons. */
export function renderStars(el: HTMLElement, rating: number): void {
	const whole = Math.floor(rating);
	for (let i = 0; i < whole; i++) setIcon(el.createSpan({ cls: "moonsync-star" }), "star");
	if (rating - whole >= 0.5) setIcon(el.createSpan({ cls: "moonsync-star" }), "star-half");
}

/**
 * The Filter menu: a row of five stars (tap the fourth for 4 stars and up, the fifth for 5 stars only), Not rated,
 * and Clear filter when one is on. `apply` sets the rule (null clears it).
 */
export function openRatingMenu(app: App, folder: string, current: string | null, evt: MouseEvent, apply: (rule: string | null) => void, finishedOnly = false): void {
	const root = normalizePath(folder) + "/";
	const ratings: number[] = [];
	for (const file of app.vault.getMarkdownFiles()) {
		if (!file.path.startsWith(root)) continue;
		const fm = app.metadataCache.getFileCache(file)?.frontmatter;
		if (!fm || fm.vocabulary === true) continue;
		if (finishedOnly && fm.hardcover_status !== "read") continue;
		ratings.push(ratingOf(fm));
	}
	const count = (n: number) => ratings.filter((r) => (n === 5 ? r === 5 : r >= n)).length;
	const menu = new Menu();
	(menu as unknown as { dom?: HTMLElement }).dom?.addClass("moonsync-rating-menu");
	menu.addItem((i) => i.setTitle("Rating").setIsLabel(true));
	const picked = current && current !== "!hardcover_rating" ? Math.floor(Number(/[0-5](?:\.5)?$/.exec(current)?.[0] ?? 0)) : 0;
	// Phones: Obsidian's mobile menu shows only an item's text, not a row of stars, so each rating is its own item.
	if (Platform.isMobile) {
		for (const n of [5, 4, 3, 2, 1]) {
			const rule = ruleFor(n);
			menu.addItem((i) => i.setTitle(`${ruleLabel(rule).replace(" and up", " & up")} (${count(n)})`).setIcon("star").setChecked(current === rule)
				.setDisabled(!count(n)).onClick(() => apply(rule)));
		}
	} else menu.addItem((i) => {
		const row = createSpan({ cls: "moonsync-star-filter" });
		const els = [1, 2, 3, 4, 5].map((n) => {
			const star = row.createSpan({ cls: "moonsync-star-filter-star", attr: { "aria-label": `${ruleLabel(ruleFor(n))} (${count(n)})`, "data-tooltip-position": "top" } });
			setIcon(star, "star");
			star.toggleClass("is-empty", !count(n));
			star.addEventListener("click", (e) => {
				e.preventDefault();
				e.stopPropagation();
				menu.hide();
				if (count(n)) apply(ruleFor(n));
			});
			return star;
		});
		const fill = (upTo: number) => els.forEach((s, k) => s.toggleClass("is-filled", k < upTo));
		fill(picked);
		els.forEach((s, k) => s.addEventListener("mouseenter", () => fill(k + 1)));
		row.addEventListener("mouseleave", () => fill(picked));
		const frag = createFragment();
		frag.appendChild(row);
		i.setTitle(frag).setIcon("star");
		(i as unknown as { dom?: HTMLElement }).dom?.addClass("moonsync-star-filter-item");
	});
	const unrated = ratings.filter((r) => !r).length;
	menu.addItem((i) => i.setTitle(`Not rated  (${unrated})`).setIcon("star-off").setChecked(current === "!hardcover_rating")
		.setDisabled(!unrated).onClick(() => apply("!hardcover_rating")));
	if (current) {
		menu.addSeparator();
		menu.addItem((i) => i.setTitle("Clear filter").setIcon("x").onClick(() => apply(null)));
	}
	menu.showAtMouseEvent(evt);
}

/** Writes the rule into the browser base (MoonSync keeps it there across its rewrites). */
export async function setRatingRule(app: App, base: TFile, rule: string | null): Promise<void> {
	await app.vault.process(base, (text) => withRatingRule(text, rule));
}
