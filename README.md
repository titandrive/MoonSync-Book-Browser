# MoonSync Book Browser

Makes [MoonSync](https://github.com/titandrive/Obsidian-MoonSync)'s Book Browser look good.

MoonSync syncs your books and creates the `Book Browser` base. On its own that's a plain base; this plugin adds the rest. Install it on every device you browse your books on, including phones, where MoonSync itself doesn't run:

- A plain toolbar: the view tabs, search, and a Filter button for ratings
- A search box that's always open; Ctrl+F puts the cursor in it, and the **Search books** command opens the Book Browser and its search from anywhere
- Badges on each book's cover: your Hardcover rating in stars at the bottom (its Hardcover status if you haven't rated it) and its highlight count in the top right
- A rating filter on All books and Finished: 5 stars, 4 stars and up and so on, or Not rated. A chip in the search box shows the filter; tap it to clear it. Search shows on All books, Finished, By author and Table
- A Quotes tab: your highlights, book by book (a list on the left, a picker on phones) or all together, with search across them, Copy, and a click to open the note at the quote
- A random highlight across the top of Insights, with its book's cover, title and author; click the book to open its note, or the refresh button for another
- A Ratings section on Insights: your average rating, how many books you've rated, your 5-star books (tap to filter to them), a chart of your ratings, and your top rated authors
- The Insights tab
- The Words tab: a card per word from KOReader's Vocabulary builder (MoonSync 2.0.25 or later), with its definition, the sentence it came from and the book. Click a card to open the word, or the book to open its note. A Learning / Learned toggle splits your words: **Learn** marks a word learned, and MoonSync then deletes it from KOReader's Vocabulary builder and from its book's Vocabulary section (the word's note stays, under Learned). **Undo** moves it back to Learning

This plugin only reads your notes. It never syncs or writes anything, and it works on phones as well as desktops. It needs MoonSync 2.0.24 or later where both are enabled: earlier MoonSync versions drew the Book Browser themselves, and there this plugin does nothing.

## Settings

- **Book Browser file** - Leave empty to use the base MoonSync creates (read from MoonSync's settings, which sync with your vault). Set a path if yours lives somewhere else.

## Install

With [BRAT](https://github.com/TfTHacker/obsidian42-brat): add `titandrive/MoonSync-Book-Browser`.

Needs Obsidian 1.10 or later.
