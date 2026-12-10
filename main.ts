// MoonSync Book Browser: how MoonSync's Book Browser base looks (toolbar search, card badges, Insights tab), on every
// device you browse your books on. MoonSync does the syncing and creates the base; this plugin never writes to notes.
// MoonSync 2.0.23 and earlier drew the Book Browser themselves: where one of those is enabled, this plugin stands down.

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
			console.debug("MoonSync Book Browser: this MoonSync (before 2.0.24) draws the Book Browser itself");
			return;
		}
		await this.readMoonsyncPath();
		new BookBrowser(this, () => this.browserPath()).onload();
	}

	browserPath(): string {
		return normalizePath(this.settings.browserPath.trim() || this.moonsyncPath);
	}

	/** An enabled MoonSync from before 2.0.24, which drew the Book Browser (and registered Insights) itself. */
	moonsyncEnabled(): boolean {
		const plugins = (this.app as unknown as { plugins?: { enabledPlugins?: Set<string>; manifests?: Record<string, { version?: string }> } }).plugins;
		if (!plugins?.enabledPlugins?.has("moonsync")) return false;
		const [major = 0, minor = 0, patch = 0] = (plugins.manifests?.moonsync?.version ?? "0").split(".").map(Number);
		return major * 1e6 + minor * 1e3 + patch < 2 * 1e6 + 0 * 1e3 + 24;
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
			containerEl.createEl("p", { text: "The MoonSync enabled here is older than 2.0.24 and draws the Book Browser itself, so this plugin does nothing. Update MoonSync to use this plugin instead." });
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
