import { existsSync, readFileSync, readdirSync } from "node:fs";
import { basename, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { parse as parseYaml } from "yaml";
import { FlashcardParser, type ParsedFlashcard } from "@decks/core-src/services/FlashcardParser";
import { wantsReverseCards } from "@decks/core-src/utils/frontmatter";
import { cardIdForKey, isIdKey } from "@decks/core-src/utils/anchors";
import {
  generateClozeFlashcardId,
  generateFlashcardId,
  generateReverseFlashcardId,
} from "@decks/core-src/utils/hash";

interface Options {
  note: string;
  vault: string | null;
  as: string | null;
  previous: string | null;
  levels: number[];
  cloze: boolean;
  json: boolean;
}

interface DecksSettings {
  found: boolean;
  deckTag: string;
  folderSearchPath: string;
}

interface StoredSettings {
  parsing?: { deckTag?: unknown; folderSearchPath?: unknown };
}

interface CardEntry {
  number: number;
  type: string;
  front: string;
  back: string;
  reverse: boolean;
  identity: string;
  hasMarker: boolean;
}

interface Diff {
  kept: number;
  reworded: string[];
  added: string[];
  removed: string[];
  removedWithHistory: string[];
}

interface Report {
  ready: boolean;
  note: string;
  path: string | null;
  deckName: string;
  deckTag: string | null;
  levels: number[];
  reverseCards: boolean;
  settings: DecksSettings;
  noteCards: number;
  reverseCount: number;
  totalCards: number;
  byType: Record<string, number>;
  cards: CardEntry[];
  errors: string[];
  warnings: string[];
  diff: Diff | null;
}

const USAGE =
  "Usage: node check-note.mjs <note.md | -> [--vault DIR] [--as PATH] [--previous FILE] [--level N[,N]] [--no-cloze] [--json]";

const TYPE_LABELS: Record<string, string> = {
  "header-paragraph": "question",
  table: "table",
  cloze: "cloze",
  "multiple-choice": "exam",
  "image-occlusion": "occlusion",
  "image-occlusion-v2": "occlusion",
};

const NO_REVERSE = new Set(["cloze", "image-occlusion", "image-occlusion-v2", "spatial", "multiple-choice"]);
const MARKER_REGEX = /%%dk:[^%]*%%/g;
const INLINE_TAG_REGEX = /(?:^|\s)#([\p{L}\p{N}_/-]*[\p{L}_/-][\p{L}\p{N}_/-]*)/gu;
const FRONTMATTER_REGEX = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;
const LONG_BACK_WORDS = 80;

class UsageError extends Error {}

function parseArgs(argv: string[]): Options {
  const options: Options = { note: "", vault: null, as: null, previous: null, levels: [2], cloze: true, json: false };
  const value = (index: number, flag: string): string => {
    const next = argv[index + 1];
    if (next === undefined || next.startsWith("--")) throw new UsageError(`${flag} needs a value.`);
    return next;
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--vault") options.vault = value(i++, arg);
    else if (arg === "--as") options.as = value(i++, arg);
    else if (arg === "--previous") options.previous = value(i++, arg);
    else if (arg === "--level") options.levels = parseLevels(value(i++, arg));
    else if (arg === "--no-cloze") options.cloze = false;
    else if (arg === "--json") options.json = true;
    else if (arg === "--help" || arg === "-h") throw new UsageError("");
    else if (arg.startsWith("--")) throw new UsageError(`Unknown option ${arg}.`);
    else if (options.note) throw new UsageError("Give one note at a time.");
    else options.note = arg;
  }
  if (!options.note) throw new UsageError("Give the note to check.");
  return options;
}

function parseLevels(text: string): number[] {
  const levels = text.split(",").map((part) => Number(part.trim()));
  if (levels.length === 0 || levels.some((level) => !Number.isInteger(level) || level < 0 || level > 6)) {
    throw new UsageError("--level takes heading levels from 1 to 6, or 0 for title cards.");
  }
  return levels;
}

function readSettings(vault: string | null): DecksSettings {
  const defaults: DecksSettings = { found: false, deckTag: "#decks", folderSearchPath: "" };
  if (!vault) return defaults;
  const file = join(vault, ".obsidian", "plugins", "decks", "data.json");
  if (!existsSync(file)) return defaults;
  let stored: StoredSettings;
  try {
    stored = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return { ...defaults, found: true };
  }
  const deckTag = typeof stored.parsing?.deckTag === "string" && stored.parsing.deckTag.trim() ? stored.parsing.deckTag.trim() : "#decks";
  const folder = typeof stored.parsing?.folderSearchPath === "string" ? stored.parsing.folderSearchPath.trim() : "";
  return { found: true, deckTag: deckTag.startsWith("#") ? deckTag : `#${deckTag}`, folderSearchPath: folder };
}

function toVaultPath(path: string): string {
  return path.split(sep).join("/").replace(/^\.\//, "");
}

function frontmatterTags(content: string): string[] {
  const match = FRONTMATTER_REGEX.exec(content);
  if (!match) return [];
  let data: unknown;
  try {
    data = parseYaml(match[1]);
  } catch {
    return [];
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) return [];
  const tags: string[] = [];
  for (const [key, raw] of Object.entries(data)) {
    if (key !== "tags" && key !== "tag") continue;
    const values = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(/[,\s]+/) : [];
    for (const item of values) {
      if (typeof item === "string" && item.trim()) tags.push(`#${item.trim().replace(/^#/, "")}`);
    }
  }
  return tags;
}

function inlineTags(content: string): string[] {
  const body = content
    .replace(FRONTMATTER_REGEX, "")
    .replace(/^(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, "")
    .replace(/`[^`\n]*`/g, "")
    .replace(/%%[\s\S]*?%%/g, "");
  return Array.from(body.matchAll(INLINE_TAG_REGEX), (match) => `#${match[1]}`);
}

// Mirrors the plugin: the first of the note's tags that starts with the deck tag.
function noteDeckTag(content: string, baseTag: string): string | null {
  const tags = [...frontmatterTags(content), ...inlineTags(content)];
  return tags.find((tag) => tag.startsWith(baseTag)) ?? null;
}

function withReverseCards(cards: ParsedFlashcard[], reverse: boolean): ParsedFlashcard[] {
  if (!reverse) return cards;
  const reversed = cards
    .filter((card) => card.back && !NO_REVERSE.has(card.type) && !card.edgeId)
    .map((card) => ({ ...card, front: card.back, back: card.front, isReverse: true }));
  return [...cards, ...reversed];
}

function contentId(card: ParsedFlashcard): string {
  if (card.isReverse) return generateReverseFlashcardId(card.back);
  if (card.type === "cloze" || card.type === "image-occlusion") {
    return generateClozeFlashcardId(card.front, card.clozeText ?? "", card.clozeOrder ?? 0);
  }
  return generateFlashcardId(card.front);
}

function identityOf(card: ParsedFlashcard): string {
  return card.anchorKey ? `marker:${card.anchorKey}${card.isReverse ? ":r" : ""}` : contentId(card);
}

function parseNote(content: string, options: Options, deckName: string): ParsedFlashcard[] {
  const cards = FlashcardParser.parseInNoteOrder(content, options.levels, deckName, options.cloze, false);
  return withReverseCards(cards, wantsReverseCards(content));
}

function oneLine(text: string, max = 60): string {
  const flat = text.replace(MARKER_REGEX, "").replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

function headingLevels(content: string): Map<number, number> {
  const counts = new Map<number, number>();
  let fence: string | null = null;
  for (const line of content.split(/\r?\n/)) {
    const fenceMatch = /^(`{3,}|~{3,})/.exec(line);
    if (fenceMatch) {
      if (fence === null) fence = fenceMatch[1];
      else if (line.startsWith(fence)) fence = null;
      continue;
    }
    if (fence !== null) continue;
    const heading = /^(#{1,6})\s+\S/.exec(line);
    if (heading) counts.set(heading[1].length, (counts.get(heading[1].length) ?? 0) + 1);
  }
  return counts;
}

function* markdownFiles(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) yield* markdownFiles(full);
    else if (entry.isFile() && extname(entry.name).toLowerCase() === ".md") yield full;
  }
}

// Ids of cards already in other deck notes: their marker's id if it carries one, else their content id.
function otherDeckIds(vault: string, ownFiles: Set<string>, settings: DecksSettings, options: Options): Map<string, string> {
  const ids = new Map<string, string>();
  const bareTag = settings.deckTag.slice(1);
  const scanned = settings.folderSearchPath;
  for (const file of markdownFiles(vault)) {
    if (ownFiles.has(file)) continue;
    const path = toVaultPath(relative(vault, file));
    if (scanned && !(path.startsWith(`${scanned}/`) || path === scanned)) continue;
    const content = readFileSync(file, "utf8");
    if (!content.includes(bareTag) || !noteDeckTag(content, settings.deckTag)) continue;
    for (const card of parseNote(content, options, basename(file, ".md"))) {
      const carried = card.anchorKey && isIdKey(card.anchorKey) ? cardIdForKey(card.anchorKey) : null;
      for (const id of [carried, contentId(card)]) if (id && !ids.has(id)) ids.set(id, path);
    }
  }
  return ids;
}

function diffAgainst(previous: ParsedFlashcard[], current: ParsedFlashcard[]): Diff {
  const before = new Map(previous.map((card) => [identityOf(card), card]));
  const after = new Map(current.map((card) => [identityOf(card), card]));
  const diff: Diff = { kept: 0, reworded: [], added: [], removed: [], removedWithHistory: [] };
  for (const [identity, card] of after) {
    const old = before.get(identity);
    if (!old) diff.added.push(oneLine(card.front));
    else {
      diff.kept++;
      if (old.front !== card.front || old.back !== card.back) diff.reworded.push(oneLine(card.front));
    }
  }
  for (const [identity, card] of before) {
    if (after.has(identity)) continue;
    diff.removed.push(oneLine(card.front));
    if (card.anchorKey) diff.removedWithHistory.push(oneLine(card.front));
  }
  return diff;
}

function check(options: Options): Report {
  const vault = options.vault ? resolve(options.vault) : null;
  if (vault && !existsSync(join(vault, ".obsidian"))) {
    throw new UsageError(`${vault} is not an Obsidian vault (it has no .obsidian folder).`);
  }
  const fromStdin = options.note === "-";
  const notePath = fromStdin ? null : resolve(options.note);
  if (notePath && !existsSync(notePath)) throw new UsageError(`${options.note} does not exist.`);
  const content = readFileSync(notePath ?? 0, "utf8");

  let path = options.as ? toVaultPath(options.as) : null;
  if (!path && vault && notePath) {
    const inside = relative(vault, notePath);
    if (!inside.startsWith("..") && !isAbsolute(inside)) path = toVaultPath(inside);
  }
  const nameSource = path ?? (notePath ? basename(notePath) : "");
  const deckName = nameSource ? basename(nameSource, extname(nameSource)) : "(unsaved note)";

  const settings = readSettings(vault);
  const errors: string[] = [];
  const warnings: string[] = [];

  if (vault && !settings.found) {
    warnings.push("Decks settings not found in this vault (.obsidian/plugins/decks/data.json). Is Decks installed here? Using the default deck tag #decks.");
  }
  if (path && !path.toLowerCase().endsWith(".md")) errors.push(`The note must be saved as a .md file, not ${path}.`);
  if (/[\\:*?"<>|#^[\]]/.test(deckName)) {
    errors.push(`The filename "${deckName}" has characters Obsidian doesn't allow in note names (\\ : * ? " < > | # ^ [ ]).`);
  }

  const deckTag = noteDeckTag(content, settings.deckTag);
  if (!deckTag) {
    errors.push(`The note has no deck tag. Add ${settings.deckTag} or a sub-tag such as ${settings.deckTag}/topic to the frontmatter tags (without the #).`);
  }

  const searchPath = settings.folderSearchPath;
  if (searchPath && path && !(path.startsWith(`${searchPath}/`) || path === searchPath)) {
    errors.push(`Decks only scans "${searchPath}", and this note would be saved at "${path}". Save it inside that folder.`);
  }
  if (vault && path && existsSync(join(vault, path)) && notePath !== resolve(vault, path)) {
    warnings.push(`A note already exists at "${path}". Don't overwrite it; add to it or pick another name.`);
  }

  const cards = parseNote(content, options, deckName);
  const reverseCards = wantsReverseCards(content);

  if (cards.length === 0) {
    const levels = headingLevels(content);
    const others = [...levels.entries()].filter(([level]) => !options.levels.includes(level));
    const hint = others.length
      ? ` The note has ${others.map(([level, count]) => `${count} level-${level} heading${count === 1 ? "" : "s"}`).join(" and ")}, but cards use level ${options.levels.join("/")}. Write card questions as ${"#".repeat(options.levels[0] || 2)} headings, or pass --level if the user's profile uses another level.`
      : "";
    errors.push(`Decks will find no cards in this note.${hint}`);
  }

  // Like the plugin, a copied marker stays with its first card and the copy falls back to its front.
  const markerOwners = new Map<string, number>();
  const entries: CardEntry[] = cards.map((card, index) => {
    let identity = identityOf(card);
    const owner = card.anchorKey ? markerOwners.get(identity) : undefined;
    if (owner !== undefined) {
      errors.push(`Cards ${owner} and ${index + 1} carry the same marker, so Decks treats card ${index + 1} as a new card. Keep the marker only on the card it came from.`);
      identity = contentId(card);
    } else if (card.anchorKey) markerOwners.set(identity, index + 1);
    return {
      number: index + 1,
      type: TYPE_LABELS[card.type] ?? card.type,
      front: card.type === "cloze" && card.clozeText ? `${card.front} [${card.clozeText}]` : card.front,
      back: card.back,
      reverse: card.isReverse === true,
      identity,
      hasMarker: owner === undefined && !!card.anchorKey,
    };
  });

  const byIdentity = new Map<string, CardEntry[]>();
  for (const entry of entries) byIdentity.set(entry.identity, [...(byIdentity.get(entry.identity) ?? []), entry]);
  for (const group of byIdentity.values()) {
    if (group.length < 2) continue;
    const numbers = group.map((entry) => entry.number);
    const list = `${numbers.slice(0, -1).join(", ")} and ${numbers[numbers.length - 1]}`;
    errors.push(`Cards ${list} have the same front "${oneLine(group[0].front)}", so Decks keeps only one. Reword the fronts so each is unique.`);
  }

  for (const entry of entries) {
    if (entry.reverse) continue;
    if (!entry.back.trim()) warnings.push(`Card ${entry.number} ("${oneLine(entry.front, 40)}") has no answer.`);
    const words = entry.back.replace(MARKER_REGEX, "").split(/\s+/).filter(Boolean).length;
    if (words > LONG_BACK_WORDS) warnings.push(`Card ${entry.number} ("${oneLine(entry.front, 40)}") has a long answer (${words} words). Consider splitting it.`);
  }

  if (vault) {
    const ownFiles = new Set([notePath, path ? resolve(vault, path) : null].filter((file): file is string => !!file));
    const elsewhere = otherDeckIds(vault, ownFiles, settings, options);
    for (const [index, card] of cards.entries()) {
      if (card.anchorKey) continue;
      const other = elsewhere.get(contentId(card));
      if (other) {
        errors.push(`Card ${index + 1}'s front "${oneLine(card.front, 50)}" is already a card in "${other}". Decks treats them as one card, which stays in that deck. Add context to the front to make it a card of its own.`);
      }
    }
  }

  const markers = content.match(MARKER_REGEX)?.length ?? 0;
  const existingNote = !!(vault && path && existsSync(join(vault, path)));
  if (markers > 0 && !options.previous && !existingNote) {
    warnings.push(`The note has ${markers} %%dk:…%% marker${markers === 1 ? "" : "s"}. Markers belong to cards Decks has already seen; don't write them into a new note.`);
  }

  let diff: Diff | null = null;
  if (options.previous) {
    const previousPath = resolve(options.previous);
    if (!existsSync(previousPath)) throw new UsageError(`${options.previous} does not exist.`);
    diff = diffAgainst(parseNote(readFileSync(previousPath, "utf8"), options, deckName), cards);
  }

  const byType: Record<string, number> = {};
  for (const entry of entries) {
    const key = entry.reverse ? "reverse" : entry.type;
    byType[key] = (byType[key] ?? 0) + 1;
  }
  const reverseCount = entries.filter((entry) => entry.reverse).length;

  return {
    ready: errors.length === 0,
    note: notePath ?? "(stdin)",
    path,
    deckName,
    deckTag,
    levels: options.levels,
    reverseCards,
    settings,
    noteCards: entries.length - reverseCount,
    reverseCount,
    totalCards: byIdentity.size,
    byType,
    cards: entries,
    errors,
    warnings,
    diff,
  };
}

function printReport(report: Report): void {
  const lines: string[] = [];
  lines.push(`Deck: ${report.deckName}${report.deckTag ? ` (tag ${report.deckTag})` : " (no deck tag)"}`);
  if (report.path) lines.push(`Path: ${report.path}`);
  const levelText = report.levels.includes(0) ? "title cards" : `heading level ${report.levels.join("/")}`;
  lines.push(`Settings: ${levelText}, reverse cards ${report.reverseCards ? "on" : "off"}, deck tag ${report.settings.deckTag}${report.settings.folderSearchPath ? `, scanned folder "${report.settings.folderSearchPath}"` : ""}`);
  const kinds = Object.entries(report.byType).filter(([kind]) => kind !== "reverse").map(([kind, count]) => `${count} ${kind}`).join(", ");
  lines.push(`Cards: ${report.noteCards}${kinds ? ` (${kinds})` : ""}${report.reverseCount ? ` + ${report.reverseCount} reverse` : ""}`);
  lines.push("");
  for (const card of report.cards) {
    if (card.reverse) continue;
    lines.push(`${String(card.number).padStart(4)}  ${card.type.padEnd(8)}  ${oneLine(card.front, 50)}  →  ${oneLine(card.back, 50)}`);
  }
  if (report.diff) {
    const { kept, reworded, added, removed, removedWithHistory } = report.diff;
    lines.push("", `Compared with the previous version: ${kept} kept (${reworded.length} reworded), ${added.length} added, ${removed.length} removed`);
    for (const front of reworded) lines.push(`  reworded  ${front}`);
    for (const front of added) lines.push(`  added     ${front}`);
    for (const front of removed) lines.push(`  removed   ${front}${removedWithHistory.includes(front) ? " (had a marker)" : ""}`);
    if (removedWithHistory.length) {
      lines.push("  Removed cards that had a marker lose their review history. If one was only reworded, put its marker back.");
    }
  }
  if (report.errors.length) lines.push("", "Errors", ...report.errors.map((error) => `  - ${error}`));
  if (report.warnings.length) lines.push("", "Warnings", ...report.warnings.map((warning) => `  - ${warning}`));
  lines.push("");
  lines.push(report.ready ? `Ready: Decks will find ${report.totalCards} card${report.totalCards === 1 ? "" : "s"} in this note.` : "Not ready: fix the errors above.");
  process.stdout.write(`${lines.join("\n")}\n`);
}

function main(): void {
  try {
    const options = parseArgs(process.argv.slice(2));
    const report = check(options);
    if (options.json) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    else printReport(report);
    process.exitCode = report.ready ? 0 : 1;
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    process.stderr.write(`${error.message ? `${error.message}\n` : ""}${USAGE}\n`);
    process.exitCode = 2;
  }
}

main();
