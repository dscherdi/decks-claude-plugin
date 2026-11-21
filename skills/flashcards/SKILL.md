---
name: flashcards
description: Makes spaced-repetition flashcards for DecksMD (the Decks plugin for Obsidian) from the conversation, pasted text or attached files. The user reviews, edits and deletes the cards in the chat, then the skill saves them into their Obsidian vault as a deck note that Decks picks up on its own. It also edits or removes cards in a deck note already in the vault. Use it when the user asks for flashcards, a deck, Anki-style cards, or to memorise or study something with Decks or Obsidian.
license: AGPL-3.0-or-later
allowed-tools: Bash(node ${CLAUDE_SKILL_DIR}/scripts/check-note.mjs *)
---

# Flashcards for DecksMD

In Decks a deck is an ordinary markdown note with the deck tag (`#decks` by default). The
filename is the deck name, and each card is a heading with its answer below. Saving a deck
means writing that note into the vault. There is no import step: Decks finds the note on its
own, and the cards stay plain markdown the user can keep editing.

The card syntax is in [references/card-format.md](references/card-format.md). Read it
before drafting.

## The checker

`scripts/check-note.mjs` runs Decks' own parser on a note and reports what Decks will make of
it: the deck name, its tag, every card, and anything that would lose or merge cards. In
Claude Code and Cowork the script is at `${CLAUDE_SKILL_DIR}/scripts/check-note.mjs`. Elsewhere
the path is relative to this file. It needs Node 18 or later and nothing else.

```bash
node ${CLAUDE_SKILL_DIR}/scripts/check-note.mjs <note.md> --vault <vault folder> --as <path in vault>
```

- `<note.md>` is the note to check, or `-` to read it from stdin.
- `--vault` reads the user's Decks settings (deck tag, scanned folder) and looks for fronts
  that already exist in other decks. Leave it out when there is no vault.
- `--as` is where the note will be saved, relative to the vault. It defaults to the note's own
  path when the note is inside the vault.
- `--previous <file>` compares against an earlier copy of the note, for edits.
- `--level 3` sets the card heading level, if the user's profile doesn't use the default (2).
- `--json` prints the report as JSON.

It exits 0 when the note is ready, 1 when it found errors. Fix every error before saving.
Warnings are for you to judge; mention the ones the user should know about.

## 1. Find the vault

Do this only when you can read and write files (Claude Code, or Cowork with a folder). In
claude.ai chat and on mobile you can't, so go to "Without vault access" when you save.

- A vault is a folder that holds a `.obsidian` folder. If the user hasn't said which vault,
  ask. Obsidian keeps its list of vaults in `obsidian.json`: on macOS
  `~/Library/Application Support/obsidian/`, on Windows `%APPDATA%\obsidian\`, on Linux
  `~/.config/obsidian/`. If you can read it, offer those paths.
- `.obsidian/plugins/decks/data.json` holds the Decks settings. `parsing.deckTag` is the deck
  tag and `parsing.folderSearchPath` is the only folder Decks scans (empty means the whole
  vault). If the file isn't there, Decks isn't installed in that vault, so tell the user.
- Look at a few existing deck notes, if there are any, for where they live and how they're
  tagged, so the new deck fits in.

## 2. Draft the cards

Work from what the user gave you: the conversation so far, pasted text, attached files or
notes in the vault. If the source is unclear, ask what the deck should cover. Propose a deck
name and a card count rather than asking open questions.

Card writing rules:

- One fact per card. A back that needs several sentences is usually several cards.
- Every front must be unique, within the deck and across the vault. Decks identifies a new
  card by its front, so two cards with the same front become one. Add context to a front
  rather than repeating it ("Capital of Georgia (the country)").
- Fronts are questions or prompts that have one clear answer. Avoid yes/no questions.
- Keep answers short. Put the trap, mnemonic or disambiguation in a note, which stays hidden
  until the user asks for it.
- Use a table for genuine pairs (vocabulary, terms, dates). Use cloze for a fact that is best
  recalled inside its sentence, with one or two blanks per sentence.
- Use `reverse: true` only where both directions make sense, such as vocabulary or term and
  definition. Don't use it for explanations.
- Maths goes in `$…$`. Code, formulas written as code, and notation like `A[1..n]` go in
  inline code.
- Write in the language of the source unless the user asks otherwise.
- Stay faithful to the source. Don't add facts it doesn't contain unless the user asks you to.

## 3. Review with the user

Show the draft as a numbered list, one line per card: `3. front → back`. Mark cloze cards and
say whether reverse cards are on. Give the total.

Then let the user change it, and keep going until they say save:

- "Delete 4 and 9", "rewrite 6", "make 2 shorter", "split 7", "merge 3 and 5", "add three
  about X", "turn these into a table", "reverse on/off".
- After each change, show the cards that changed and the new total. Show the whole list again
  when the user asks or when the numbering moved a lot.
- Don't write anything into the vault until the user says to save.

## 4. Save into the vault

1. Build the note. Frontmatter `tags` carries the deck tag without `#`, usually with a sub-tag
   for the subject: `tags: [decks/spanish]`. Follow the user's existing deck tags when there
   are some. Add `reverse: true` if reverse cards are on. Don't add a `#` title heading; the
   filename is the deck name.
2. Choose the path. The filename is the deck name, minus characters Obsidian doesn't allow in
   filenames (`\ / : * ? " < > | # ^ [ ]`). The folder must be inside `folderSearchPath` if it is
   set; otherwise use where the user's other decks are, or ask. Never overwrite an existing
   note: if the name is taken, ask whether to add the cards to that deck or pick a new name.
3. Write the note to a temporary file outside the vault first (Decks would turn a draft inside
   the vault into a deck of its own). Run the checker on it with `--vault` and `--as`. Fix the
   errors and run it again until it passes.
4. Write the note into the vault and run the checker on the saved file once more.
5. Tell the user where the note is and how many cards Decks will find. Decks picks the note up
   while Obsidian is open, or on its next start. The cards are new, so they show up in Decks
   as new cards.

## 5. Change a deck that is already saved

When the user wants cards in a saved deck edited, added or deleted:

1. Read the note, and copy it to a temporary file outside the vault before changing anything.
2. Edit the note in place, changing only the cards concerned. Don't rewrite the whole file.
3. Decks writes a marker such as `%%dk:h:x7f2%%` next to each card it has seen: on its own line
   after a heading's answer, inside a table row's first cell, or at the end of a cloze line.
   The marker is how a card keeps its review history.
   - Rewording a card: keep its marker exactly where it is.
   - Deleting a card: remove its heading, its answer and its marker together.
   - Never copy a marker onto another card, and never invent one for a new card.
4. Run the checker with `--previous <the copy>`. It lists the cards kept, reworded, added and
   removed. A card that shows up as both removed and added has lost its history; if that
   wasn't meant to happen, restore its marker.
5. Tell the user what changed. Deleted cards take their review history with them.

## Without vault access

In claude.ai chat or on mobile you can't reach the vault:

- If you can run code, run the checker on the note without `--vault` before handing it over.
- Give the user the note as a file named `<Deck name>.md` if you can create files. Otherwise
  give it as one markdown code block.
- Tell them to put it in their vault: save the file into the vault folder, or create a note
  with that name in Obsidian and paste the text in. Decks picks it up from there.
