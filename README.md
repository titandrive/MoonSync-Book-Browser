# MoonSync Book Browser

The Book Browser from [MoonSync](https://github.com/titandrive/Obsidian-MoonSync), for the devices that don't run MoonSync.

MoonSync syncs your books on one device and creates the `Book Browser` base. The base syncs to your other devices with the rest of your vault, but its extras are drawn by plugin code, so elsewhere it shows up as a plain base. Install this plugin on those devices to get them back:

- A plain toolbar: the view tabs, search and sort
- A search box that's always open; Ctrl+F puts the cursor in it, and the **Search books** command opens the Book Browser and its search from anywhere
- Badges on each book's cover: its Hardcover status at the bottom and its highlight count in the top right
- The Insights tab

This plugin only reads your notes. It never syncs or writes anything, and it works on phones as well as desktops. Where MoonSync itself is enabled, it does nothing, since MoonSync already draws all of this.

## Settings

- **Book Browser file** - Leave empty to use the base MoonSync creates (read from MoonSync's settings, which sync with your vault). Set a path if yours lives somewhere else.

## Install

With [BRAT](https://github.com/TfTHacker/obsidian42-brat): add `titandrive/MoonSync-Book-Browser`.

Needs Obsidian 1.10 or later.
