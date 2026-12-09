// Which of an event's Pokémon can come with a Special Background (2026-12-09: the daily post showed the
// Pokémon Champions Celebration raids without their background marks). A source says it in one of two ways:
//   - per Pokémon, with a background icon on that Pokémon (parsed as `background: true` on a group row), or
//   - in a sentence about a whole section: "Pokémon encountered from raids during the event may have a Special
//     Background", or a "Raids" section whose footnote says "...or one that has a Special Background!".
// Only sentences that say "Special Background" count; a Location Background (stamp rallies, venues) is per place and
// handled where those events are built. A sentence that names specific Pokémon marks only those Pokémon.
const clean = value => String(value ?? "").replace(/\s+/g, " ").trim();
const lower = value => clean(value).toLocaleLowerCase();
const list = value => (Array.isArray(value) ? value : []).filter(Boolean);

const SECTIONS = [
  ["raids", /\braids?\b|\braid bosses?\b|\braid battles?\b/i],
  ["spawns", /\bin the wild\b|\bwild (?:encounters?|spawns?|pokémon)\b|^\s*(?:wild|spawns?)\b/i],
  ["eggs", /\beggs?\b/i],
  ["research", /\bresearch\b/i],
  ["max-battles", /\bmax battles?\b/i],
  ["incense", /\bincense\b/i]
];
const MENTION = /\bspecial backgrounds?\b/i;
const NEGATIVE = /\b(?:no|not|never|won['’]t|cannot|can['’]t|without)\b[^.!?]{0,60}\bspecial backgrounds?\b|\bspecial backgrounds?\b[^.!?]{0,40}\b(?:not|no longer|unavailable)\b/i;
// "Five-star raid bosses with the Special Background ..." names a tier; no tier means every raid tier of the event.
const TIERS = [["1", /\b(?:one|1)[\s-]*star\b/i], ["3", /\b(?:three|3)[\s-]*star\b/i], ["5", /\b(?:five|5)[\s-]*star\b/i],
  ["mega", /\bmega raids?\b|\bmega raid battles?\b/i], ["primal", /\bprimal raids?\b/i], ["shadow", /\bshadow raids?\b/i]];
const DURATION = /\bonly (?:be )?available (?:for|during) the duration of (?:the )?(.+?)(?:,|\.|!|;| which\b|$)/i;
// A tier sentence that only says how long the background lasts does not narrow which tiers have it.
const LIMIT_ONLY = /\bonly (?:be )?available (?:for|during) the duration of\b/i;

const sentencesOf = text => clean(text).split(/(?<=[.!?])\s+(?=[A-Z*“"(])/).map(clean).filter(Boolean);

function knownNames(event) {
  const details = event?.details || {};
  return [...new Set([
    ...list(event?.species),
    ...list(details.raidBosses).map(row => row?.name),
    ...list(details.pokemonGroups).flatMap(group => list(group?.pokemon).map(row => row?.name))
  ].map(clean).filter(name => name.length > 2))].sort((a, b) => b.length - a.length);
}
const escapeRe = value => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const namedIn = (text, names) => names.filter(name => new RegExp(`(^|[^\\p{L}])${escapeRe(name)}([^\\p{L}]|$)`, "iu").test(text));

/**
 * { sections: Set<section>, raidTiers: Set<"1"|"3"|"5"|"mega"|"primal"|"shadow"> | null (null = every tier),
 *   names: Set<lowercase name>, until: event name whose end bounds these backgrounds ("" = this event's own end) }
 */
export function eventBackgroundScope(event) {
  const details = event?.details || {};
  const sections = new Set(), names = new Set();
  let raidTiers = new Set(), anyTier = false, until = "";
  for (const group of list(details.pokemonGroups)) {
    for (const row of list(group?.pokemon)) if (row?.background && clean(row.name)) names.add(lower(row.name));
  }
  const pieces = [
    ...list(details.sections).flatMap(section => list(section?.items).map(item => ({ heading: clean(section?.title || section?.heading), text: clean(item) }))),
    ...list(event?.bonuses).map(text => ({ heading: "Bonuses", text: clean(text) })),
    ...list(details.bonusNotes).map(text => ({ heading: "Bonuses", text: clean(text) })),
    { heading: "", text: /is listed on the (?:.{1,60} )?event calendar/i.test(clean(event?.summary)) ? "" : clean(event?.summary) }
  ];
  const known = knownNames(event);
  for (const piece of pieces) {
    for (const sentence of sentencesOf(piece.text)) {
      if (!MENTION.test(sentence) || NEGATIVE.test(sentence)) continue;
      const duration = DURATION.exec(sentence);
      if (duration) until = clean(duration[1]);
      const named = namedIn(sentence, known);
      if (named.length) { for (const name of named) names.add(lower(name)); continue; }
      // The words next to the mention decide ("wild encounters, raids featuring Pokémon with a Special Background"
      // is about raids); a clause with no section word falls back to the whole sentence, then to the heading.
      const clause = sentence.split(/,\s+|;\s+|\s+[—–]\s+/).find(part => MENTION.test(part)) || sentence;
      const inClause = SECTIONS.filter(([, re]) => re.test(clause)).map(([key]) => key);
      const own = inClause.length ? inClause : SECTIONS.filter(([, re]) => re.test(sentence)).map(([key]) => key);
      const tierText = inClause.length ? clause : sentence;
      const fromHeading = SECTIONS.filter(([, re]) => re.test(piece.heading)).map(([key]) => key);
      const keys = own.length ? own : fromHeading;
      for (const key of keys) sections.add(key);
      if (keys.includes("raids")) {
        const tiers = TIERS.filter(([, re]) => re.test(tierText)).map(([key]) => key);
        if (!tiers.length || LIMIT_ONLY.test(sentence)) anyTier = true;
        else for (const tier of tiers) raidTiers.add(tier);
      }
    }
  }
  return { sections, raidTiers: anyTier || !raidTiers.size ? null : raidTiers, names, until };
}

// Raid tier key of a review tier label ("5-star", "Mega", "Shadow 3-star", "Raids").
export function raidTierKey(label) {
  const text = clean(label);
  if (/shadow/i.test(text)) return "shadow";
  if (/primal/i.test(text)) return "primal";
  if (/mega/i.test(text)) return "mega";
  return /(\d)[\s-]*star/i.exec(text)?.[1] || "";
}

// Does this event's scope give a raid boss in `tierLabel` a background?
export function raidBackgroundFromScope(scope, tierLabel, name) {
  if (!scope) return false;
  if (scope.names.has(lower(name)) || scope.names.has(lower(name).replace(/^(?:shadow|mega|primal)\s+/i, ""))) return true;
  if (!scope.sections.has("raids")) return false;
  const key = raidTierKey(tierLabel);
  // A Shadow or Mega boss only counts when the sentence names that kind of raid.
  if (!scope.raidTiers) return key !== "shadow" && key !== "mega" && key !== "primal" ? true : false;
  return scope.raidTiers.has(key);
}
