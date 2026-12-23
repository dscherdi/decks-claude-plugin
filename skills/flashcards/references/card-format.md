# DecksMD card format

What Decks reads from a note. Everything here is ordinary Obsidian markdown.

## A deck note

```markdown
---
tags: [decks/spanish]
reverse: true
---

## Hola

Hello.

## Gracias

Thank you.
```

- The note is a deck when it carries the deck tag (`#decks` unless the user's settings say
  otherwise) or a sub-tag such as `#decks/spanish`. Put it in the frontmatter `tags`, without
  the `#`.
- The filename is the deck name.
- `reverse: true` in the frontmatter adds a reversed copy of every question card and table row
  (the answer becomes the question). Each direction has its own schedule. Cloze cards never
  reverse.

## Question cards (heading + answer)

Each heading at the card level (level 2, `##`, by default) is a front. Everything below it,
up to the next heading at the same level or higher, is the back.

```markdown
## What is the capital of Australia?

Canberra.

%%Not Sydney, a common trap.%%
```

- The back can hold any markdown: paragraphs, lists, code blocks, images, `$…$` maths.
- A note (hint, mnemonic, trap) is either an Obsidian comment `%%…%%` in the body or text
  after a `---` line at the end of the body. It is hidden during review until the user asks
  for it.
- Headings above the card level (for `##` cards, that's `#`) are not cards. They group the
  cards below them and show as a breadcrumb such as `Chapter 1 › Section 2`. Use them only
  when the deck has clear parts.
- Headings below the card level (`###` under a `##` card) are part of that card's back.
- The user's profile can set another card level, such as 3. Then `###` headings are cards and
  `##` headings are breadcrumbs. Ask if you aren't sure, and pass `--level` to the checker.

## Tables

Each row of a table directly under a heading is a card: column 1 is the front, column 2 the
back, an optional column 3 the note. The header row is skipped.

```markdown
## Capitals

| Country   | Capital  | Notes        |
| --------- | -------- | ------------ |
| Australia | Canberra | Not Sydney   |
| Turkey    | Ankara   | Not Istanbul |
```

- The table must sit directly under its heading, with no paragraph in between. The heading
  is a breadcrumb, not a card.
- Cells hold one line. If an answer needs a paragraph, a list or code, use a question card.
- Escape a `|` inside a cell as `\|`.

## Cloze

Highlighting text with `==…==` makes one fill-in-the-blank card per highlight. The rest of the
sentence is shown as context.

```markdown
## The solar system

The ==Sun== is the star at the centre of the solar system. The largest planet is ==Jupiter==.
```

- That makes two cards.
- One or two blanks per sentence. A sentence with five blanks makes five cards that each show
  almost nothing.
- Blank the part the user needs to produce, not filler words.
- Cloze works in table cells and inside `$…$` maths.
- Cloze works in fenced code blocks too: `x = ==5==` blanks the `5`. A comparison such as
  `a == b` stays code. The markers must touch the text, with no letter, digit or closing
  bracket right before them. Inline code never holds a blank.
- Every `==highlight==` in a deck note becomes a card. A highlight in a question card's answer
  turns that card into a cloze card, so don't use highlights to emphasise text. Use **bold** or
  *italic* for that.

## Per-card tags

A `#tag` in a heading tags that card. It is removed from the displayed front and inherited by
table rows and reverse cards.

```markdown
## What is photosynthesis? #biology #exam-1
```

## Markers

Decks writes a marker such as `%%dk:h:x7f2%%` next to each card it has seen: on its own line
after a heading's answer, in a table row's first cell, or at the end of a cloze line. It keeps
the card's review history when the card is reworded or moved.

- Never write markers into new cards.
- When editing a saved deck, keep each card's marker with its card.
- Never copy a marker to a second card.

## Identity

A new card (no marker yet) is identified by its front. Two cards with the same front, in this
deck or in any other deck in the vault, are one card in Decks. That's why every front must be
unique; the checker reports clashes.

## Not covered here

Decks also has image occlusion, card templates, canvas decks and exam decks. Don't produce them
with this skill. If the user asks for them, point them to https://decksmd.app/docs/.
