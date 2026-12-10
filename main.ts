// MoonSync Book Browser: the Book Browser's extras (toolbar search, card badges, Insights tab) for devices that
// only receive MoonSync's notes through vault sync. MoonSync itself does the syncing, on one device; this plugin
// never writes to notes. Where MoonSync is enabled it already draws all of this, so this plugin stands down there.

import { App, Plugin, PluginSettingTab, Setting, normalizePath } from "obsidian";
import { BookBrowser } from "./src/browser";

interface Settings {
	/** The Book Browser base. Empty: the one MoonSync's own (synced) settings name. */
	browserPath: string;
}

const DEFAULT_SETTINGS: Settings = { browserPath: "" };
const FALLBACK_PATH = "Books/Book Browser.base";

export default class BookBrowserPlugin extends Plugin {
	settings: Settings = DEFAULT_SETTINGS;
	/** Where MoonSync's settings put the Book Browser, read from its data.json (which syncs with the vault). */
	private moonsyncPath = FALLBACK_PATH;

	async onload(): Promise<void> {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
		this.addSettingTab(new BookBrowserSettingTab(this.app, this));
		if (this.moonsyncEnabled()) {
			console.debug("MoonSync Book Browser: MoonSync is enabled here and draws the Book Browser itself");
			return;
		}
		await this.readMoonsyncPath();
		new BookBrowser(this, () => this.browserPath()).onload();
	}

	browserPath(): string {
		return normalizePath(this.settings.browserPath.trim() || this.moonsyncPath);
	}

	moonsyncEnabled(): boolean {
		const plugins = (this.app as unknown as { plugins?: { enabledPlugins?: Set<string> } }).plugins;
		return plugins?.enabledPlugins?.has("moonsync") ?? false;
	}

	private async readMoonsyncPath(): Promise<void> {
		try {
			const raw = await this.app.vault.adapter.read(normalizePath(`${this.app.vault.configDir}/plugins/moonsync/data.json`));
			const data = JSON.parse(raw) as { outputFolder?: string; baseFileName?: string };
			const folder = (data.outputFolder || "Books").trim();
			const name = (data.baseFileName || "Book Browser").trim();
			this.moonsyncPath = `${folder}/${name}.base`;
		} catch {
			// MoonSync's settings aren't in this vault: use the default location.
		}
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}
}

class BookBrowserSettingTab extends PluginSettingTab {
	constructor(app: App, private plugin: BookBrowserPlugin) {
		super(app, plugin);
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();
		if (this.plugin.moonsyncEnabled()) {
			containerEl.createEl("p", { text: "MoonSync is enabled on this device, so it draws the Book Browser and this plugin does nothing here." });
		}
		new Setting(containerEl)
			.setName("Book Browser file")
			.setDesc(`Leave empty to use the one MoonSync creates (now ${this.plugin.browserPath()}). Takes effect after reloading the plugin.`)
			.addText((text) => text
				.setPlaceholder("Books/Book Browser.base")
				.setValue(this.plugin.settings.browserPath)
				.onChange(async (value) => {
					this.plugin.settings.browserPath = value;
					await this.plugin.saveSettings();
				}));
	}
}
