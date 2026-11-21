# DecksMD for Claude

A Claude plugin for [DecksMD](https://decksmd.app), the spaced-repetition plugin for Obsidian.

Ask Claude for flashcards from the conversation, pasted text or attached files. Claude drafts
the cards and shows them as a numbered list, and you edit, add or delete cards in the chat.
When you say save, Claude writes them into your Obsidian vault as a deck note. Decks picks the
note up on its own, with no import step, and the cards stay plain markdown you can keep editing.

Claude can also edit or remove cards in a deck you saved earlier. It keeps each card's Decks
marker in place, so reworded cards keep their review history.

## What it needs

- Obsidian with the Decks plugin installed in the vault.
- Claude Code, or Cowork with access to the vault folder, to save straight into the vault. In
  claude.ai chat and on mobile Claude can't reach your files, so it hands you the note to put
  in the vault yourself.
- Node 18 or later for the note checker. Claude Desktop includes Node.

## Install

In Claude: Customize → Plugins → Add marketplace, then enter `dscherdi/decks-claude-plugin`.

In Claude Code:

```bash
claude plugin marketplace add dscherdi/decks-claude-plugin
```

```bash
claude plugin install decksmd@decksmd
```

## Use

Ask in plain words, for example "make flashcards from this chat" or "turn the attached PDF into
a Spanish vocabulary deck". In Claude Code you can also call the skill as `/decksmd:flashcards`.

## The note checker

`skills/flashcards/scripts/check-note.mjs` runs the Decks parser on a note before Claude saves
it. It reports every card Decks will find, and flags a missing deck tag, cards that share a
front, fronts that already exist in other decks, and notes outside the folder Decks scans. You
can run it yourself:

```bash
node skills/flashcards/scripts/check-note.mjs "My deck.md" --vault ~/path/to/vault
```

## Development

The checker is built from `src/check-note.ts` and the sources of
[decks-core](https://github.com/dscherdi/decks-core) at the commit named by `decksCoreRef` in
`package.json`, which is the commit the Obsidian plugin pins. The build unpacks that commit
from a decks-core checkout with its dependencies installed, at `../../packages/decks-core` or
wherever `DECKS_CORE_DIR` points:

```bash
npm run build
```

The built file is committed, so the plugin installs without a build step.

## License

AGPL-3.0-or-later. See [LICENSE](LICENSE).
