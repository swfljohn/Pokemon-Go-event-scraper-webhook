// Whole-day review for Discord (2026-10-30): today's events first, today's raid line-up, then tomorrow and
// location-only events. One source of truth for both the plain-text webhook post and the 1080x1350 graphic. No emoji
// (some servers strip them); only data that is on the calendar; links point to this site, never to the source feed.
import { eventFacts } from "./event-announcement.js";
import { raidBackgroundFromScope } from "./event-backgrounds.js";
import { defaultTimeZone, siteHost, siteName, siteUrl as defaultSiteUrl } from "./site.js";
import { eventPokemonArtworkCandidates, eventPokemonIdentity } from "../event-visuals.js";
import { POKEMON_DEFAULT_FORM_IDS, POKEMON_SPECIES_NAMES } from "../pokemon-appearance-data.js";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const SHORT_DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const HOUR = 3_600_000;

const clean = value => String(value ?? "").replace(/\s+/g, " ").trim();
const escapeHtml = value => clean(value).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));

// Wall-clock milliseconds in the review time zone. Event-local times ("10:00 local", no offset) are already wall
// clock everywhere; absolute times (with Z/offset) are converted into the review zone.
function zoneWall(ms, timeZone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit"
  }).formatToParts(new Date(ms)).filter(part => part.type !== "literal").map(part => [part.type, Number(part.value)]));
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
}
function eventWall(value, timeZone) {
  const text = clean(value);
  if (!text) return NaN;
  if (/(?:Z|[+-]\d\d:\d\d)$/.test(text)) return zoneWall(Date.parse(text), timeZone);
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(text);
  return match ? Date.UTC(+match[1], +match[2] - 1, +match[3], +(match[4] || 0), +(match[5] || 0)) : NaN;
}
const wallDate = ms => new Date(ms);
const timeText = ms => {
  const d = wallDate(ms), h = d.getUTCHours(), m = d.getUTCMinutes();
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "AM" : "PM"}`;
};
const dayText = ms => `${SHORT_DAYS[wallDate(ms).getUTCDay()]} ${SHORT_MONTHS[wallDate(ms).getUTCMonth()]} ${wallDate(ms).getUTCDate()}`;
function whenText(ms, todayStart, relative = true) {
  const days = Math.floor((ms - todayStart) / (24 * HOUR));
  const label = relative && days === 0 ? "today" : relative && days === 1 ? "tomorrow" : dayText(ms);
  return `${label}${label === "today" || label === "tomorrow" ? "" : ","} ${timeText(ms)}`;
}

// Sprite URLs. Order: the Pokémon GO icon the event source lists for that exact Pokémon; the same artwork sources as
// the event pages (forms and costumes resolved by name); Mega icons by dex; a Shadow Pokémon's base sprite with a
// shadow glow. Anything still unresolved gets no sprite and is left out of the graphic (never a stand-in picture).
const SPECIES_DEX = new Map(Object.entries(POKEMON_SPECIES_NAMES).map(([dex, name]) => [String(name).toLocaleLowerCase(), Number(dex)]));
const MEGA_ICON_ROOT = "https://raw.githubusercontent.com/WatWowMap/wwm-uicons/7927b7d7c00a92d420307515c98b5e5f230fe91d/pokemon";
// Display-only art for labels the shared identity table keeps ambiguous on purpose (automation must not pick a form):
// Phony and Antique Sinistea wearing a bow look the same in a picture.
const DISPLAY_ONLY_ART = new Map([["sinistea wearing a bow", `${MEGA_ICON_ROOT}/854_f3365.png`]]);
const EVENT_ICON = /^https:\/\/cdn\.leekduck\.com\/assets\/img\/pokemon_icons\/[\w.-]+\.png$/;
export function reviewSprite(name, { imageUrl = "" } = {}) {
  const label = clean(name);
  const listed = EVENT_ICON.test(clean(imageUrl)) && !/_shiny\.png$/.test(imageUrl) ? [clean(imageUrl)] : [];
  const exact = eventPokemonArtworkCandidates(label);
  const mega = /^Mega\s+(.+?)(?:\s+([XY]))?$/i.exec(label);
  const megaDex = mega ? SPECIES_DEX.get(mega[1].toLocaleLowerCase()) : null;
  const megaIcon = megaDex ? [`${MEGA_ICON_ROOT}/${megaDex}_e${mega[2]?.toUpperCase() === "X" ? 2 : mega[2]?.toUpperCase() === "Y" ? 3 : 1}.png`] : [];
  const display = DISPLAY_ONLY_ART.get(label.toLocaleLowerCase());
  // Plain species: the in-game style icon first so every sprite on the card matches (HOME art stays as a fallback).
  const plainDex = SPECIES_DEX.get(label.toLocaleLowerCase());
  const plainIcon = plainDex ? [`${MEGA_ICON_ROOT}/${plainDex}.png`] : [];
  const urls = [...new Set([...megaIcon, ...listed, ...plainIcon, ...exact, ...(display ? [display] : [])])];
  if (urls.length) return { url: urls[0], fallbacks: urls.slice(1), shadow: false };
  const shadowBase = label.replace(/^Shadow\s+/i, "");
  if (shadowBase !== label) {
    const base = reviewSprite(shadowBase, { imageUrl });
    if (base) return { ...base, shadow: true };
  }
  return null;
}

// name -> GO icon URL for every Pokémon entry the event source lists with an image.
function eventIcons(event) {
  const icons = new Map();
  const walk = (value, depth) => {
    if (!value || typeof value !== "object" || depth > 5) return;
    if (Array.isArray(value)) { for (const item of value) walk(item, depth + 1); return; }
    if (typeof value.name === "string" && typeof value.imageUrl === "string" && EVENT_ICON.test(value.imageUrl) && !/_shiny\.png$/.test(value.imageUrl)) {
      const key = clean(value.name).toLocaleLowerCase();
      if (!icons.has(key)) icons.set(key, value.imageUrl);
    }
    for (const item of Object.values(value)) walk(item, depth + 1);
  };
  walk(event?.details, 0);
  return icons;
}

const gradeOf = event => {
  const grade = typeof event?.rating === "object" ? event.rating?.grade : event?.rating;
  return /^[A-F]$/.test(String(grade || "")) ? String(grade) : "";
};
const TYPE_LABELS = {
  "raid-battles": "Raids", "raid-day": "Raid Day", "go-pass": "GO Pass", event: "Event", "community-day": "Community Day",
  "spotlight-hour": "Spotlight Hour", "max-mondays": "Max Monday", "go-battle-league": "GO Battle League",
  season: "Season", research: "Research", "pokemon-go-fest": "GO Fest", "raid-hour": "Raid Hour"
};
const typeLabel = event => TYPE_LABELS[event?.eventType] || clean(event?.heading) || "Event";

// The shiny set also carries the event's background-eligible names (2026-12-02), so every Pokémon row built
// from it gets both marks without threading a second set through each caller.
// Weekly-slot events (Spotlight Hour, Raid Hour, Max Monday) reuse one stock "?" banner. That is a placeholder, so the
// graphic shows the featured Pokémon instead unless the picture's file name names it (2026-12-02).
const SLOT_TYPES = new Set(["spotlight-hour", "raid-hour", "max-mondays"]);
const slug = value => clean(value).toLocaleLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "");
function eventBanner(event, featured = []) {
  const image = clean(event?.imageUrl);
  if (!image || !SLOT_TYPES.has(event?.eventType)) return image;
  const file = slug(image.split("/").pop() || "");
  return featured.some(name => slug(baseName(name)) && file.includes(slug(baseName(name)))) ? image : "";
}
// First releases (2026-12-02): curated debut lists, plus source sentences such as "Pyukumuku ... makes its
// Pokémon GO debut" or "available in its Shiny variant from its debut", matched to the event's own Pokémon names.
export function eventDebuts(event, facts = eventFacts(event)) {
  const out = new Map();
  const add = (name, shiny) => {
    const label = clean(name).replace(/^Shiny\s+/i, "");
    if (!label) return;
    const key = label.toLocaleLowerCase();
    const prior = out.get(key);
    out.set(key, { name: label, debut: Boolean(prior?.debut) || !shiny, shinyDebut: Boolean(prior?.shinyDebut) || shiny });
  };
  for (const name of facts.debuts || []) add(name, /^Shiny\s+/i.test(clean(name)));
  const details = event?.details || {};
  const known = [...new Set([...(Array.isArray(event?.species) ? event.species : []),
    ...(Array.isArray(details.pokemonGroups) ? details.pokemonGroups.flatMap(group => (group.pokemon || []).map(row => row.name)) : [])].map(clean).filter(Boolean))]
    .sort((a, b) => b.length - a.length);
  const sentences = (Array.isArray(details.sections) ? details.sections : []).flatMap(section => Array.isArray(section?.items) ? section.items : [])
    .map(clean).filter(text => /\bdebut/i.test(text));
  for (const text of sentences) {
    const shiny = /shiny/i.test(text) && !/makes (?:its|their) Pokémon GO debut/i.test(text);
    if (!shiny && !/(?:makes?|making) (?:its|their) (?:Pokémon GO )?debut|debuts? in Pokémon GO|first (?:time|appearance) in Pokémon GO/i.test(text)) continue;
    for (const name of known) if (new RegExp(`(^|[^\\p{L}])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^\\p{L}]|$)`, "u").test(text)) { add(name, shiny); break; }
  }
  return [...out.values()];
}
const shinySet = facts => Object.assign(new Set(facts.shinies.map(name => name.toLocaleLowerCase())),
  { backgrounds: new Set((facts.backgrounds || []).map(name => name.toLocaleLowerCase())) });
const baseName = name => clean(name).replace(/^(Shadow|Mega|Primal|Dynamax|Gigantamax)\s+/i, "").toLocaleLowerCase();
const hasBackground = (name, shinies) => Boolean(shinies?.backgrounds?.size) && (shinies.backgrounds.has(clean(name).toLocaleLowerCase()) || shinies.backgrounds.has(baseName(name)));
// Copy-friendly ID next to each name, the format spoofing tools take: dex, dex:form, or dex:form:costume.
export function pokemonCode(name) {
  const label = clean(name);
  const base = label.replace(/^(Shadow|Mega|Primal)\s+/i, "").replace(/\s+[XY]$/, "");
  const identity = eventPokemonIdentity(label) || (base !== label ? eventPokemonIdentity(base) : null);
  let dex = identity?.pokedex_id;
  if (!dex) {
    const plain = SPECIES_DEX.get(base.replace(/\s+wearing\s+.+$/i, "").replace(/\s*\(.*\)$/, "").toLocaleLowerCase());
    if (plain) return String(plain);
    return "";
  }
  const rawForm = Number(identity.form) || 0, costume = Number(identity.costume) || 0;
  const form = rawForm === Number(POKEMON_DEFAULT_FORM_IDS[dex]) ? 0 : rawForm; // the species' normal form is just its dex
  return costume ? `${dex}:${form}:${costume}` : form ? `${dex}:${form}` : String(dex);
}
// Event names in the post text open their page on this site; the <> keeps Discord from adding a link preview.
const linked = (name, url) => url ? `[${String(name).replace(/[[\]]/g, ch => (ch === "[" ? "(" : ")"))}](<${url}>)` : name;
const pokemonLine = row => `${row.code ? `\`${row.code}\` ` : ""}${row.name}${row.shiny ? " (shiny)" : ""}${row.background ? " (background)" : ""}`;
// Easy scan on a phone (2026-12-02): one line per group, "Wild: `79` Slowpoke (shiny), `90` Shellder".
// A group where every Pokémon can be shiny says so once instead of after each name.
const pokemonList = (label, list) => {
  const allShiny = list.length > 1 && list.every(row => row.shiny);
  const allBackground = list.length > 1 && list.every(row => row.background);
  const notes = [allShiny ? "all can be shiny" : "", allBackground ? "all can have a special background" : ""].filter(Boolean).join(", ");
  const head = label ? `${label}${notes ? ` (${notes})` : ""}: ` : notes ? `${notes[0].toUpperCase()}${notes.slice(1)}: ` : "";
  return `${head}${list.map(row => pokemonLine({ ...row, shiny: allShiny ? false : row.shiny, background: allBackground ? false : row.background })).join(", ")}`;
};
const pokemonRow = (name, shinies, icons = new Map()) => ({
  name: clean(name), code: pokemonCode(name), sprite: reviewSprite(name, { imageUrl: icons.get(clean(name).toLocaleLowerCase()) }), shiny: shinies.has(clean(name).toLocaleLowerCase()),
  background: hasBackground(name, shinies),
  // Short caption for the graphic: "Pikachu wearing a hat and capelet" -> "Pikachu (costume)".
  caption: clean(name).replace(/\s+wearing\s+.+$/i, " (costume)").replace(/\s*\((Origin|Altered|Incarnate|Therian)\)$/i, " ($1)")
});
// "2× Candy for catching Pokémon*": the star points at a footnote on the source page; on its own it is noise.
const footless = value => clean(value).replace(/\s*\*+$/, "");
const withScope = (row, covered) => covered ? { ...row, background: true } : row;
const firstSentence = text => clean(text).split(/(?<=\.)\s/)[0];
// Published Pokémon groups for the review day (2026-11-13): undated groups always, dated ones only on their day.
const NUMBER_WORDS = { one: "1", two: "2", three: "3", four: "4", five: "5", six: "6" };
function groupLabel(group) {
  const title = clean(group.title).replace(/\s*\*+$/, ""); // "Five-Star Raids*": the star is a footnote mark
  if (group.section === "spawns" && /^spawns$/i.test(title)) return "Wild";
  return title.replace(/^(one|two|three|four|five|six)-star\b/i, (_, word) => `${NUMBER_WORDS[word.toLowerCase()]}-star`)
    .replace(/^Ticket Holder Incense Encounters$/i, "Ticket incense").replace(/^Incense Encounters$/i, "Incense")
    .replace(/\s+Raids?$/i, "").replace(/\s+Max Battles$/i, " Max");
}
// `scope`: the event's background sentences (event-backgrounds.js); a section it covers marks all its Pokémon.
function dayGroups(event, reviewDay, shinies, scope = null) {
  const groups = Array.isArray(event?.details?.pokemonGroups) ? event.details.pokemonGroups : [];
  // A dated window (from/to) shows only inside it; it may wrap the year end (Dec 30 to Jan 2).
  const inRange = group => !group.from || !group.to || (group.from <= group.to ? reviewDay >= group.from && reviewDay <= group.to : reviewDay >= group.from || reviewDay <= group.to);
  return groups.filter(group => group && (!group.day || group.day === reviewDay) && inRange(group) && Array.isArray(group.pokemon) && group.pokemon.length)
    .map(group => ({
      section: clean(group.section), title: clean(group.title), label: groupLabel(group), note: clean(group.note),
      list: group.pokemon.slice(0, 30).map(row => ({
        ...pokemonRow(row.name, shinies, new Map([[clean(row.name).toLocaleLowerCase(), clean(row.imageUrl)]])),
        shiny: Boolean(row.shiny) || shinies.has(clean(row.name).toLocaleLowerCase()),
        background: Boolean(row.background) || hasBackground(row.name, shinies) ||
          (clean(group.section) !== "raids" && Boolean(scope?.sections?.has(clean(group.section))))
      }))
    }));
}

/**
 * Build the day review (2026-10-30): today's events are the main focus; a GO Pass or season banner only
 * on the day a new one starts; GO Battle League only on the day its cup starts; then a short look ahead (tomorrow only)
 * and in-person / location-only events that start today or tomorrow or have their last day today.
 */
// Posts sent from noon on cover the next day (2026-10-30: Friday's post is for Saturday, so people can
// plan); a morning send covers the same day.
export function reviewAheadDays(now = Date.now(), timeZone = defaultTimeZone()) {
  return wallDate(zoneWall(now, timeZone)).getUTCHours() >= 12 ? 1 : 0;
}

export function buildDailyReview(calendarEvents, { now = Date.now(), timeZone = defaultTimeZone(), siteUrl = defaultSiteUrl(), aheadDays = 0 } = {}) {
  const realWall = zoneWall(now, timeZone);
  // For a day-ahead post the review is taken as of the start of that day, so everything during it counts.
  const nowWall = aheadDays > 0 ? Math.floor(realWall / (24 * HOUR)) * 24 * HOUR + aheadDays * 24 * HOUR : realWall;
  const relative = !(aheadDays > 0);
  const todayStart = Math.floor(nowWall / (24 * HOUR)) * 24 * HOUR;
  const tomorrowStart = todayStart + 24 * HOUR;
  const reviewDay = `${String(wallDate(todayStart).getUTCMonth() + 1).padStart(2, "0")}-${String(wallDate(todayStart).getUTCDate()).padStart(2, "0")}`;
  const horizon = tomorrowStart + 24 * HOUR; // look ahead: tomorrow only
  const base = siteUrl.replace(/\/+$/, "");
  const allRows = (Array.isArray(calendarEvents) ? calendarEvents : [])
    .filter(event => event?.eventType !== "research")
    .map(event => ({ event, start: eventWall(event.start, timeZone), end: eventWall(event.end || event.start, timeZone) }))
    .filter(row => Number.isFinite(row.start) && Number.isFinite(row.end));
  const isGlobal = row => row.event.scope === "global";
  const startsToday = row => row.start >= todayStart && row.start < tomorrowStart;
  const type = row => row.event.eventType;
  const rows = allRows.filter(isGlobal);
  const today = rows.filter(row => row.start < tomorrowStart && row.end > nowWall);
  const name = row => clean(row.event.name).split(" | ")[0].replace(/^Pokémon GO (?!× |and |& )/, "");
  const url = row => `${base}/events?event=${encodeURIComponent(row.event.calendarAliasOf || row.event.id || "")}`;
  // Global events run on each player's own clock: say so next to the time (2026-11-13).
  const localMark = row => row.event.localTime ? " local" : "";
  // An event that began on an earlier day and ends on the review day is on its last day (2026-12-02).
  const lastDay = row => row.start < todayStart && row.end >= todayStart && row.end < tomorrowStart;
  const status = row => row.start > nowWall ? `starts ${timeText(row.start)}${localMark(row)}`
    : lastDay(row) ? `last day, ends ${timeText(row.end)}${localMark(row)}`
    : row.end < tomorrowStart + 3 * 24 * HOUR ? `ends ${whenText(row.end, todayStart, relative)}${localMark(row)}` : `until ${dayText(row.end)}`;

  // New GO Pass or new season: banner on its first day only.
  const launchRow = today.filter(row => ["go-pass", "season"].includes(type(row)) && startsToday(row))
    .sort((a, b) => (type(a) === "season" ? 0 : 1) - (type(b) === "season" ? 0 : 1))[0];
  let launch = null;
  if (launchRow) {
    const facts = eventFacts(launchRow.event);
    const shinies = shinySet(facts);
    const summary = firstSentence(launchRow.event.details?.ratingEvidence?.ratingOnly?.summary || launchRow.event.description || "");
    launch = {
      name: name(launchRow), kind: type(launchRow) === "season" ? "New season" : "New GO Pass", url: url(launchRow),
      image: clean(launchRow.event.imageUrl), status: status(launchRow),
      highlights: (facts.free.length ? facts.free : summary ? [summary] : []).slice(0, 2),
      pokemon: facts.shinies.slice(0, 3).map(value => pokemonRow(value, shinies, eventIcons(launchRow.event)))
    };
  }

  const liveRows = today
    .filter(row => !["raid-battles", "go-pass", "season"].includes(type(row)))
    .filter(row => type(row) !== "go-battle-league")
    .sort((a, b) => a.end - b.end)
    .slice(0, 5)
    .map(row => {
      const facts = eventFacts(row.event);
      const shinies = shinySet(facts);
      const wild = facts.spotlight?.name ? [facts.spotlight.name] : (Array.isArray(facts.spawns) ? facts.spawns : []).map(spawn => typeof spawn === "string" ? spawn : spawn?.name);
      return {
        name: name(row), type: typeLabel(row.event), url: url(row), image: eventBanner(row.event, wild), status: status(row), lastDay: lastDay(row),
        // Wild, eggs and Max Battles as the source groups them; raids go to the Raids panel.
        groups: [...dayGroups(row.event, reviewDay, shinies, facts.backgroundScope).filter(group => ["spawns", "eggs", "max-battles", "incense", "research"].includes(group.section))
            .map(group => group.section === "research" ? { ...group, label: "Research" } : group)
            // Two lists under the same label on one day (e.g. Wild plus Dec 4–7 extras) read as one line.
            .reduce((all, group) => {
              const same = all.find(other => other.section === group.section && other.label === group.label && other.note === group.note);
              if (same) same.list = [...same.list, ...group.list.filter(row => !same.list.some(item => item.name === row.name))];
              else all.push({ ...group, list: [...group.list] });
              return all;
            }, []),
          // Field Research encounters (2026-12-02: show what else the event offers).
          ...(() => {
            const names = [...new Map((Array.isArray(facts.research) ? facts.research : []).flatMap(step => Array.isArray(step?.tasks) ? step.tasks : [])
              .flatMap(task => /possible rewards?:/i.test(clean(task?.reward)) ? clean(task.reward).replace(/^.*?possible rewards?:\s*/i, "").split(/\s*\/\s*/) : [])
              .map(clean).filter(Boolean).map(value => [value.toLocaleLowerCase(), value])).values()].slice(0, 16);
            if (dayGroups(row.event, reviewDay, shinies).some(group => group.section === "research")) return [];
            const researchBg = Boolean(facts.backgroundScope?.sections?.has("research"));
            return names.length ? [{ section: "research", title: "Field Research", label: "Research", note: "", list: names.map(value => withScope(pokemonRow(value, shinies, eventIcons(row.event)), researchBg)) }] : [];
          })()],
        wild: wild.filter(Boolean).slice(0, 24).map(value => withScope(pokemonRow(value, shinies, eventIcons(row.event)), facts.backgroundScope?.sections?.has("spawns"))),
        // Max Battle bosses up on the review day (a dated schedule wins over the whole-event list).
        max: (() => {
          const windows = Array.isArray(row.event.details?.maxBattleSchedule?.windows) ? row.event.details.maxBattleSchedule.windows : [];
          const names = windows.length ? windows.filter(window => eventWall(window.start, timeZone) < tomorrowStart && eventWall(window.end, timeZone) > todayStart)
            .flatMap(window => (window.bosses || []).map(boss => clean(boss?.name))) : facts.maxBattles;
          return [...new Set(names.filter(Boolean))].slice(0, 16).map(value => withScope(pokemonRow(value, shinies, eventIcons(row.event)), facts.backgroundScope?.sections?.has("max-battles")));
        })(),
        // Raid Hours, Max Battle Hours and similar windows that fall on the review day.
        hours: (Array.isArray(row.event.details?.bonusWindows) ? row.event.details.bonusWindows : [])
          .map(window => ({ label: clean(window.label), start: eventWall(window.start, timeZone), end: eventWall(window.end, timeZone) }))
          .filter(window => window.label && window.start >= todayStart && window.start < tomorrowStart && window.end > nowWall)
          .slice(0, 3).map(window => `${window.label} · ${timeText(window.start)}–${timeText(window.end)}${localMark(row)}`),
        bonuses: facts.bonuses.map(footless).filter(Boolean).slice(0, 6),
        // Paid events say so up front (2026-12-02 review): price when published.
        ticket: facts.ticketPrice ? `Ticket: ${facts.ticketPrice}` : row.event.ticketRequired ? "Ticket required" : "",
        // Flagged for backgrounds but no Pokémon named: say so once instead of marking guesses.
        backgroundNote: facts.backgroundScope?.sections?.has("raids") && !facts.backgroundScope.sections.has("spawns")
          ? "Raids can have a special background (see Raids)"
          : facts.specialBackground && !facts.backgrounds.length ? "Special backgrounds possible" : ""
      };
    });

  // Raid line-up from the raid events running today (tiered), deduplicated by name.
  const tiers = new Map();
  for (const row of today) {
    const eventName = clean(row.event.name);
    const namedTier = /(\d)-star/i.exec(eventName)?.[1];
    const shadow = /shadow raid/i.test(eventName);
    const mega = /mega raid/i.test(eventName);
    const facts = eventFacts(row.event);
    const shinies = shinySet(facts);
    const icons = eventIcons(row.event);
    const raidGroups = dayGroups(row.event, reviewDay, shinies, facts.backgroundScope).filter(group => group.section === "raids");
    // Use the article's raid groups only when they cover this day; otherwise fall back to the event's raid list.
    const raidList = raidGroups.length
      ? raidGroups.flatMap(group => group.list.map(item => ({ name: item.name, shiny: item.shiny, background: item.background, tier: /^(\d)-star/.exec(group.label)?.[1] || (/mega/i.test(group.label) ? null : null), mega: /mega/i.test(group.label), shadowGroup: /shadow/i.test(group.label) })))
      : facts.raids;
    for (let raid of raidList) {
      const stars = raid.tier || namedTier;
      const isShadow = shadow || raid.shadowGroup, isMega = mega || raid.mega;
      const tier = isShadow ? `Shadow ${stars ? `${stars}-star` : ""}`.trim() : isMega ? "Mega" : stars ? `${stars}-star` : "Raids";
      let label = raid.name;
      if (isMega && !/^mega/i.test(label)) label = `Mega ${label}`;
      if (isShadow && !/^shadow/i.test(label)) label = `Shadow ${label}`;
      const bucket = tiers.get(tier) || new Map();
      // A sentence about the event's raids ("Pokémon encountered from raids during the event may have a Special
      // Background") marks every boss it covers (2026-12-09).
      if (raidBackgroundFromScope(facts.backgroundScope, tier, label)) raid = { ...raid, background: true };
      // The same boss can come from two events: keep one tile with the marks either source gives.
      const prior = bucket.get(label.toLocaleLowerCase());
      if (prior) {
        prior.shiny = prior.shiny || Boolean(raid.shiny) || shinies.has(raid.name.toLocaleLowerCase());
        prior.background = prior.background || Boolean(raid.background) || hasBackground(label, shinies) || hasBackground(raid.name, shinies);
      }
      if (!bucket.has(label.toLocaleLowerCase())) bucket.set(label.toLocaleLowerCase(), { ...pokemonRow(label, shinies, new Map([[label.toLocaleLowerCase(), icons.get(label.toLocaleLowerCase()) || icons.get(clean(raid.name).toLocaleLowerCase())]])), shiny: Boolean(raid.shiny) || shinies.has(raid.name.toLocaleLowerCase()), background: Boolean(raid.background) || hasBackground(label, shinies) || hasBackground(raid.name, shinies) });
      tiers.set(tier, bucket);
    }
  }
  // An event that says its raids can have a Special Background without listing the bosses ("Pokémon caught from
  // five-star raids ... may have a Special Background") covers the matching tiers that other events list today.
  for (const row of today) {
    const facts = eventFacts(row.event), scope = facts.backgroundScope;
    if (!scope?.sections?.has("raids") || facts.raids.length || dayGroups(row.event, reviewDay, new Set()).some(group => group.section === "raids")) continue;
    for (const [tier, bucket] of tiers) for (const tile of bucket.values()) {
      if (raidBackgroundFromScope({ ...scope, names: new Set() }, tier, tile.name)) tile.background = true;
    }
  }
  // "The Special Background will only be available for the duration of the X Event" (2026-12-09):
  // past X's end there is no mark, even where another listing (the 5-star raid page runs a day longer) still has
  // one. The newest such statement that has started by the end of the review day wins for each boss.
  const backgroundEnds = new Map();
  const sameEvent = (eventName, said) => {
    const a = clean(eventName).toLocaleLowerCase().replace(/\s+\d{4}$/, ""), b = clean(said).toLocaleLowerCase().replace(/^the\s+/, "").replace(/\s+\d{4}$/, "");
    return Boolean(a && b) && (a === b || a.startsWith(b) || b.startsWith(a));
  };
  for (const row of rows.filter(row => row.start < tomorrowStart)) {
    const facts = eventFacts(row.event), scope = facts.backgroundScope;
    if (!scope?.until) continue;
    const target = rows.find(other => sameEvent(other.event.name, scope.until)) || row;
    const bosses = [...facts.raids.map(raid => raid.name),
      ...(Array.isArray(row.event.details?.pokemonGroups) ? row.event.details.pokemonGroups : []).filter(group => group?.section === "raids").flatMap(group => (group.pokemon || []).map(item => item?.name)),
      ...scope.names];
    for (const boss of bosses.map(clean).filter(Boolean)) {
      const key = baseName(boss), prior = backgroundEnds.get(key);
      if (!prior || row.start > prior.from) backgroundEnds.set(key, { from: row.start, end: target.end });
    }
  }
  for (const [tier, bucket] of tiers) {
    const ends = new Set();
    for (const tile of bucket.values()) {
      const limit = backgroundEnds.get(baseName(tile.name));
      if (!limit || !tile.background) continue;
      if (limit.end <= todayStart) tile.background = false;
      else if (limit.end < tomorrowStart) ends.add(limit.end);
    }
    // Last day of the background: say until when, once for the tier.
    if (ends.size === 1) bucket.backgroundNote = `Backgrounds until ${timeText([...ends][0])}`;
  }
  const tierOrder = ["5-star", "Mega", "Shadow 5-star", "Shadow 3-star", "Shadow 1-star", "Shadow", "3-star", "1-star", "Raids"];
  const rank = tier => { const index = tierOrder.indexOf(tier); return index < 0 ? 99 : index; };
  const raids = [...tiers.entries()].sort((a, b) => rank(a[0]) - rank(b[0])).map(([tier, bosses]) => ({ tier, bosses: [...bosses.values()], note: bosses.backgroundNote || "" }));

  // PvP changes: GO Battle League cups that start today (2026-10-30: PvP only on the day it changes).
  const pvp = today.filter(row => type(row) === "go-battle-league" && startsToday(row))
    .sort((a, b) => a.start - b.start)
    .map(row => ({ name: name(row), url: url(row), image: clean(row.event.imageUrl), status: status(row) }));

  // Tomorrow, short: global events starting tomorrow (a pass, season or cup gets its own day-of mention).
  const nextRows = rows.filter(row => row.start >= tomorrowStart && row.start < horizon && !["go-pass", "season", "go-battle-league", "raid-battles"].includes(type(row)))
    .sort((a, b) => a.start - b.start).slice(0, 3).map(row => ({
      name: name(row), type: typeLabel(row.event), url: url(row), image: clean(row.event.imageUrl),
      starts: `${whenText(row.start, todayStart, relative)}${localMark(row)}`, highlight: firstSentence(row.event.details?.ratingEvidence?.ratingOnly?.summary || "")
    }));

  // Location-only events (venue, city, regional): starting today or tomorrow, or on their last day today.
  const local = allRows.filter(row => !isGlobal(row))
    .filter(row => (row.start >= todayStart && row.start < horizon) || (row.start <= nowWall && row.end > nowWall && row.end < tomorrowStart))
    .sort((a, b) => a.start - b.start).slice(0, 3).map(row => ({
      name: name(row), url: url(row), image: clean(row.event.imageUrl), where: clean(row.event.location || row.event.city || row.event.region || ""),
      // Date-only venue events (no published time) start at local midnight: show the day, not "12 AM".
      when: row.start > nowWall ? `starts ${whenText(row.start, todayStart, relative).replace(/,? 12 AM$/, "")}` : `last day, ends ${timeText(row.end)}`,
      localTime: Boolean(row.event.localTime)
    }));

  // Debuts on the review day: events that start that day and release a Pokémon (or its Shiny) for the first time.
  const debuts = [...new Map(rows.filter(startsToday)
    .flatMap(row => {
      const facts = eventFacts(row.event);
      const shinies = shinySet(facts);
      return eventDebuts(row.event, facts).map(item => [item.name.toLocaleLowerCase(), {
        ...pokemonRow(item.name, shinies, eventIcons(row.event)), debut: item.debut, shinyDebut: item.shinyDebut, shiny: item.shinyDebut || shinies.has(item.name.toLocaleLowerCase()),
        eventName: name(row), url: url(row)
      }]);
    })).values()];

  // Stamp rallies that reward a Location Background and are open on the review day (2026-12-02).
  const rallies = (Array.isArray(calendarEvents) ? calendarEvents : [])
    .filter(event => event && /stamp[\s-]*rally/i.test(`${event.eventType || ""} ${event.heading || ""} ${event.name || ""}`))
    .map(event => ({ event, facts: eventFacts(event), start: eventWall(event.start, timeZone), end: clean(event.end) ? eventWall(event.end, timeZone) : Infinity }))
    .filter(row => (row.facts.specialBackground || row.facts.backgrounds.length) && Number.isFinite(row.start) && row.start < tomorrowStart && row.end > todayStart)
    .map(({ event, facts }) => {
      const where = clean(event.location || event.city || event.region || "");
      const rewards = (facts.backgrounds.length ? facts.backgrounds : Array.isArray(event.species) ? event.species : []).map(clean).filter(Boolean).slice(0, 3);
      // Short tile caption from the rally's own name: "Mexico City GO Stamp Rally" -> "Mexico City".
      const city = clean(event.name).split(" | ")[0].replace(/\s+—\s+.*$/, "").replace(/\s*(?:GO\s+)?Stamp\s+Rally.*$/i, "").replace(/^PokéXciting!\s*/i, "") || where.split(",")[0];
      return {
        name: clean(event.name).split(" | ")[0].replace(/\s+—\s+.*$/, ""), where, url: url({ event }),
        coordinates: coordinatesOf(event)[0]?.value || "",
        pokemon: rewards.map(value => ({ ...pokemonRow(value, shinySet(facts), eventIcons(event)), background: true, caption: city || clean(value) }))
      };
    })
    .filter((row, index, all) => all.findIndex(other => other.name === row.name) === index)
    .sort((a, b) => a.where.localeCompare(b.where));

  const d = wallDate(nowWall);
  return {
    dateLabel: `${DAYS[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`,
    heading: relative ? "Today in Pokémon GO" : `${DAYS[d.getUTCDay()]} in Pokémon GO`,
    todayLabel: relative ? "Today" : DAYS[d.getUTCDay()], nextLabel: relative ? "Tomorrow" : DAYS[(d.getUTCDay() + 1) % 7],
    timeZone, siteUrl: base, launch, live: liveRows, pvp, raids, next: nextRows, local, rallies, debuts
  };
}


/** Plain-text Discord post (no emoji, Discord markdown only). */
export function dailyReviewText(review) {
  const lines = [`**Pokémon GO · ${review.dateLabel}**`, ""];
  if (review.debuts?.length) {
    lines.push("**New in Pokémon GO**");
    for (const row of review.debuts) lines.push(`${row.code ? `\`${row.code}\` ` : ""}${row.name} · ${row.debut ? `first release${row.shinyDebut ? ", Shiny too" : ""}` : "Shiny for the first time"} · ${linked(row.eventName, row.url)}`);
    lines.push("");
  }
  // The first event's own line already says "last day", so the heads-up names only the ones further down.
  const lastDayRows = (review.live || []).slice(1).filter(row => row.lastDay);
  if (lastDayRows.length) {
    lines.push(`**Last day:** ${lastDayRows.map(row => `${linked(row.name, row.url)} (${row.status.replace(/^last day, /, "")})`).join(", ")}`, "");
  }
  let raidsDone = false;
  const raidLines = () => {
    if (raidsDone || !review.raids.length) return;
    raidsDone = true;
    lines.push("**Raids**");
    for (const row of review.raids) lines.push(`${pokemonList(row.tier, row.bosses)}${row.note ? ` · ${row.note} local` : ""}`);
    lines.push("");
  };
  const liveLines = rows => {
    for (const row of rows) {
      lines.push(`**${linked(row.name, row.url)}** · ${row.status}`);
      for (const hour of row.hours || []) lines.push(hour);
      if (row.groups?.length) for (const group of row.groups) lines.push(pokemonList(`${group.label}${/hour|mighty/i.test(group.label) && group.note ? ` (${group.note})` : ""}`, group.list));
      else {
        if (row.wild.length) lines.push(pokemonList("Wild", row.wild));
        if (row.max?.length) lines.push(pokemonList("Max Battles", row.max));
      }
      if (row.ticket) lines.push(row.ticket);
      if (row.bonuses.length) lines.push(`Bonuses: ${row.bonuses.join("; ")}`);
      // The words once: skip the note when a list line of this event already says it.
      const said = (row.groups || []).some(group => group.list?.length > 1 && group.list.every(item => item.background)) ||
        (row.wild?.length > 1 && row.wild.every(item => item.background));
      if (row.backgroundNote && !said) lines.push(row.backgroundNote);
      lines.push("");
    }
  };
  // Same order as the graphic (2026-11-13): main event, raids, PvP, season, tomorrow, then also happening.
  if (review.live.length) {
    liveLines(review.live.slice(0, 1));
  }
  raidLines();
  if (review.pvp?.length) {
    lines.push("**PvP changes**");
    for (const row of review.pvp) lines.push(`${row.name} · ${row.status}`);
    lines.push("");
  }
  if (review.launch) {
    lines.push(`**${review.launch.kind}: ${review.launch.name}** · ${review.launch.status}`);
    for (const highlight of review.launch.highlights) lines.push(`- ${highlight}`);
    lines.push("");
  }
  if (review.next.length) {
    lines.push(`**${review.nextLabel || "Tomorrow"}**`);
    for (const row of review.next) lines.push(`- **${linked(row.name, row.url)}** · ${row.starts}${row.highlight ? ` · ${row.highlight}` : ""}`);
    lines.push("");
  }
  if (review.live.length > 1) {
    lines.push("**Also happening**");
    liveLines(review.live.slice(1));
  }
  if (review.rallies?.length) {
    lines.push("**Stamp rallies with backgrounds**");
    for (const row of review.rallies) {
      const mons = row.pokemon.map(item => `${item.code ? `\`${item.code}\` ` : ""}${item.name}`).join(", ");
      lines.push(`${linked(row.pokemon[0]?.caption || row.name, row.url)}${mons ? ` · ${mons}` : ""}`);
    }
    lines.push(`Stops and coordinates: <${review.siteUrl}/events#backgroundStampRallies>`);
    lines.push("");
  }
  lines.push(`Times are local unless noted. Full calendar: <${review.siteUrl}/events>`);
  return lines.join("\n").trim();
}

const attr = value => escapeHtml(value);
// One Pokémon tile: exact art on a soft tile, a gold star in the corner when it can be shiny, name underneath.
function spriteHtml(row) {
  if (!row.sprite) return ""; // no stand-in pictures: a Pokémon without exact art is listed in the text post only
  const art = `<img src="${attr(row.sprite.url)}" alt="" class="${row.sprite.shadow ? "shadow-art" : ""}" data-fallbacks="${attr((row.sprite.fallbacks || []).join(" "))}">`;
  return `<figure class="mon"><div class="art">${art}${row.shiny ? `<i class="star"></i>` : ""}${row.background ? `<i class="bg"></i>` : ""}</div><figcaption>${escapeHtml(row.caption || row.name)}</figcaption></figure>`;
}
// "starts ..." is a filled gold pill (something to plan for); "ends ..." / "until ..." is an outlined one.
const whenPill = text => text ? `<span class="when${/^last day/i.test(text) ? " last" : /^starts|^\w{3} \w{3} \d/i.test(text) ? " soon" : ""}">${escapeHtml(/^last day/i.test(text) ? text.replace(/^last day/i, "Last day") : text)}</span>` : "";
const bonusList = bonuses => bonuses?.length ? `<ul class="bonus">${bonuses.map(line => `<li>${escapeHtml(line)}</li>`).join("")}</ul>` : "";
const REVIEW_CSS = `
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:1080px;background:#0e0d11}
body{font-family:"Poppins","Inter","Segoe UI",system-ui,-apple-system,sans-serif;color:#f1eff6;font-weight:500;font-variant-numeric:tabular-nums}
.frame{width:1080px;padding:48px 44px 40px;display:flex;flex-direction:column;gap:24px;background:#0e0d11}
.masthead{display:flex;justify-content:space-between;align-items:center;font-size:22px;font-weight:500;color:#a9a5b6}
.masthead b{display:flex;align-items:center;gap:12px;font-weight:600;color:#f1eff6}
h1{font-size:104px;line-height:.96;font-weight:600;letter-spacing:-.03em;margin-top:20px}
h1.long{font-size:76px}
.date{font-size:38px;font-weight:500;color:#f6c95f;margin-top:12px}
h2{font-size:28px;font-weight:600;margin:0 4px 16px}
h3{font-size:32px;font-weight:600;line-height:1.14;letter-spacing:-.01em}
.panel{background:#16151a;border-radius:28px;padding:24px;box-shadow:inset 0 0 0 1px rgba(241,239,246,.08)}
.when{display:inline-block;font-size:22px;font-weight:600;line-height:1;padding:10px 16px;border-radius:24px;color:#f6c95f;box-shadow:inset 0 0 0 2px rgba(246,201,95,.6);white-space:nowrap}
.when.soon{background:#f6c95f;color:#17151b;box-shadow:none}
.when.last{color:#ff9a6b;box-shadow:inset 0 0 0 2px rgba(255,154,107,.7)}
.when:first-letter{text-transform:uppercase}
.lead{padding:0;overflow:hidden}
.lead .banner{position:relative;height:232px;background:#1d1b22}
.lead .banner img{width:100%;height:100%;object-fit:cover;display:block}
.lead .banner:after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,rgba(22,21,26,0) 32%,rgba(22,21,26,.86) 78%,#16151a)}
.lead .banner .when{position:absolute;top:24px;right:24px;z-index:1;font-size:24px;padding:12px 18px}
.lead .banner .when:not(.soon){background:#16151a}
.lead .banner .when.last{background:#ff9a6b;color:#17151b;box-shadow:none}
.lead .banner h3{position:absolute;left:28px;right:28px;bottom:16px;z-index:1;font-size:50px;font-weight:600;letter-spacing:-.02em;line-height:1.05;text-shadow:0 2px 16px rgba(0,0,0,.5)}
.lead .banner.hero{background:#1d1b22}
.lead .banner.hero img{position:absolute;right:60px;top:12px;width:208px;height:208px;object-fit:contain;filter:drop-shadow(0 10px 16px rgba(0,0,0,.5))}
.lead .banner.hero .when{right:auto;left:28px}
.lead .banner.hero h3{right:276px;font-size:44px}
.lead .body{padding:0 24px 24px}
.panel .band:first-of-type{margin-top:0}
.lead .body .band:first-child{margin-top:8px}
.event .top{display:grid;grid-template-columns:auto 1fr auto;gap:20px;align-items:center}
.event .top h3{font-size:28px}
.event .top > span:empty{display:none}
.event .top:has(> span:empty:first-child){grid-template-columns:1fr auto}
.thumb{width:152px;height:84px;object-fit:cover;border-radius:12px;background:#1d1b22;display:block}
.band{display:grid;grid-template-columns:120px 1fr;gap:16px;align-items:start;background:#1d1b22;border-radius:20px;padding:12px;margin-top:12px}
.band.solo{grid-template-columns:1fr}
.tag{min-height:88px;border-radius:12px;background:#28262f;color:#f1eff6;font-size:17px;font-weight:500;line-height:1.15;display:grid;place-items:center;text-align:center;padding:8px}
.tiers{display:flex;flex-wrap:wrap;gap:12px}
.tiers .band{margin-top:0;flex:0 1 auto;max-width:100%}
.tag small{display:block;font-size:13px;font-weight:500;line-height:1.25;margin-top:4px;color:#a9a5b6}
.tag.gold{color:#f6c95f}
.hours{list-style:none;margin-top:12px;display:grid;gap:8px;font-size:22px;font-weight:500;color:#f1eff6}
.mons{display:flex;flex-wrap:wrap;gap:12px 8px}
.mon{width:88px;text-align:center}
.mon .art{position:relative;width:88px;height:88px;display:grid;place-items:center}
.mon img{width:84px;height:84px;object-fit:contain;filter:drop-shadow(0 4px 6px rgba(0,0,0,.45))}
.mon img.shadow-art{filter:drop-shadow(0 0 6px rgba(138,43,226,.85))}
.star{position:absolute;top:0;right:2px;width:22px;height:22px;background:#f6c95f;clip-path:polygon(50% 0,62% 38%,100% 50%,62% 62%,50% 100%,38% 62%,0 50%,38% 38%)}
.bg{position:absolute;top:0;left:2px;width:26px;height:20px;border-radius:6px;background:linear-gradient(180deg,#5fd8ff 0 55%,#2fb67a 55%);box-shadow:inset 0 0 0 2px #f1eff6}
.legend .bg{position:static;flex:none}
.star.boosted{width:28px;height:28px;top:-3px;right:-1px}
.up{position:absolute;top:26px;right:3px;width:20px;height:22px;background:#4cc38a;clip-path:polygon(50% 0,100% 48%,68% 48%,68% 100%,32% 100%,32% 48%,0 48%)}
.legend .up{position:static;flex:none}
.mon:has(.up) figcaption{color:#f6c95f}
.bgnote{margin-top:16px;display:flex;gap:12px;align-items:center;font-size:20px;font-weight:500;color:#a9a5b6}
.bgnote .bg{position:static;flex:none}
figcaption{font-size:13px;line-height:1.2;font-weight:500;color:#d9d6e3;margin-top:4px;overflow-wrap:break-word;hyphens:manual}
.bonus{list-style:none;margin-top:12px;display:grid;grid-template-columns:1fr 1fr;gap:8px}
.bonus li{background:#1d1b22;border-radius:12px;padding:14px 16px;font-size:19px;line-height:1.3;font-weight:500;color:#f1eff6}
.bonus li:last-child:nth-child(odd){grid-column:1/-1}
.row{display:grid;grid-template-columns:152px 1fr;gap:20px;align-items:center}
.row.noimg{grid-template-columns:1fr}
.row+.row,.event+.event{margin-top:20px;padding-top:20px;border-top:1px solid rgba(241,239,246,.08)}
.row h3{font-size:27px;margin-bottom:12px}
.row p,.where{font-size:20px;line-height:1.3;color:#a9a5b6;margin-top:12px}
.pass-body{display:grid;grid-template-columns:240px 1fr;gap:24px;align-items:start}
.pass-art{width:240px;height:136px;object-fit:cover;border-radius:16px;background:#1d1b22}
.pass h3{margin-bottom:12px}
.pass .band{grid-column:1/-1}
.coords{font:600 28px ui-monospace,Menlo,Consolas,monospace;color:#f1eff6;margin-top:12px}
.coords span{font:500 19px "Poppins",system-ui,sans-serif;color:#a9a5b6}
.coords.none{font:500 20px "Poppins",system-ui,sans-serif;color:#8f8a9c}
footer{display:flex;justify-content:space-between;align-items:center;gap:20px;padding:4px 4px 0}
.legends{display:flex;flex-direction:column;align-items:flex-end;gap:8px}
.legend{white-space:nowrap;display:flex;gap:12px;align-items:center;font-size:20px;color:#a9a5b6;font-weight:500}
.legend .star{position:static;flex:none}
footer .url{font-size:30px;font-weight:600;color:#f1eff6}`;
// Tier labels keep "5-star" on one line.
const nbHyphen = value => String(value).replace(/(\d)-(star)/gi, "$1\u2011$2");
const REVIEW_SCRIPT = `
for (const img of document.querySelectorAll("img[data-fallbacks]")) img.addEventListener("error", () => {
  const next = (img.dataset.fallbacks || "").split(" ").filter(Boolean);
  if (next.length) { img.dataset.fallbacks = next.slice(1).join(" "); img.src = next[0]; return; }
  const group = img.closest(".band");
  (img.closest(".mon") || img).remove();
  if (group && !group.querySelector(".mon")) group.remove();
});
for (const img of document.querySelectorAll("img.thumb, .banner img, img.pass-art")) img.addEventListener("error", () => { img.style.visibility = "hidden"; });`;
// Page shell shared by every review graphic. Natural height: the picture is as tall as the day's content.
function reviewPage({ title, date, body, legend }) {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=1080"><title>${escapeHtml(title)}</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600&display=block"><style>${REVIEW_CSS}
</style></head><body><div class="frame">
<header><div class="masthead"><b>${escapeHtml(siteName())}</b><span>Pokémon GO</span></div><h1${title.length > 14 ? ` class="long"` : ""}>${escapeHtml(title)}</h1>${date ? `<p class="date">${escapeHtml(date)}</p>` : ""}</header>
${body}
<footer><span class="url">${escapeHtml(siteHost())}/events</span><span class="legends"><span class="legend"><i class="star"></i>${escapeHtml(legend.replace(/\.$/, ""))}</span>${/class="bg"/.test(body) ? `<span class="legend"><i class="bg"></i>Special background possible</span>` : ""}</span></footer>
</div><script>${REVIEW_SCRIPT}
</script></body></html>`;
}

/** Self-contained HTML (1080 wide) for the daily graphic, rendered to PNG by a headless browser. */
export function dailyReviewHtml(review) {
  const pictured = list => (list || []).filter(item => item.sprite);
  const mons = (label, list, gold = false, section = "", note = "") => pictured(list).length ? `<div class="band"><span class="tag${gold ? " gold" : ""}${section ? ` s-${section}` : ""}">${escapeHtml(nbHyphen(label))}${note ? `<small>${escapeHtml(note.replace(/ local$/, ""))}</small>` : ""}</span><div class="mons">${pictured(list).map(spriteHtml).join("")}</div></div>` : "";
  const details = row => `${row.hours?.length ? `<ul class="hours">${row.hours.map(line => `<li>${escapeHtml(line)}</li>`).join("")}</ul>` : ""}${row.groups?.length ? row.groups.map(group => mons(group.label, group.list, false, group.section, /hour|mighty/i.test(group.label) ? group.note : "")).join("") : mons("Wild", row.wild) + mons("Max Battles", row.max, false, "max-battles")}${bonusList(row.ticket ? [row.ticket, ...row.bonuses] : row.bonuses)}${row.backgroundNote ? `<p class="bgnote"><i class="bg"></i>${escapeHtml(row.backgroundNote)}</p>` : ""}`;
  // The event with the most to show leads with its banner; the rest follow as compact rows.
  const weight = row => (row.groups || []).reduce((sum, group) => sum + pictured(group.list).length, 0) + pictured(row.wild).length + pictured(row.max).length + (row.bonuses?.length ? 1 : 0);
  const heroOf = row => [...(row.groups || []).flatMap(group => group.list), ...(row.wild || [])].find(item => item.sprite) || null;
  const lead = review.live.filter(row => (row.image || heroOf(row)) && weight(row) > 0).sort((a, b) => weight(b) - weight(a))[0] || null;
  const hero = lead && !lead.image ? heroOf(lead) : null;
  const leadHtml = lead ? `<section class="panel lead"><div class="banner${hero ? " hero" : ""}">${hero ? `<img src="${attr(hero.sprite.url)}" alt="" data-fallbacks="${attr((hero.sprite.fallbacks || []).join(" "))}">` : `<img src="${attr(lead.image)}" alt="">`}${whenPill(lead.status)}<h3>${escapeHtml(lead.name)}</h3></div><div class="body">${details(lead)}</div></section>` : "";
  const rest = review.live.filter(row => row !== lead).map(row => `
    <article class="event"><div class="top">${row.image ? `<img class="thumb" src="${attr(row.image)}" alt="">` : "<span></span>"}<h3>${escapeHtml(row.name)}</h3>${whenPill(row.status)}</div>${details(row)}</article>`).join("");
  const raids = review.raids.map(row => pictured(row.bosses).length
    ? mons(row.tier, row.bosses, true, "", row.note) : "").join("");
  const rows = list => list.map(row => `
    <article class="row${row.image ? "" : " noimg"}">${row.image ? `<img class="thumb small" src="${attr(row.image)}" alt="">` : ""}
      <div><h3>${escapeHtml(row.name)}</h3>${whenPill(row.status || row.starts)}${row.highlight ? `<p>${escapeHtml(row.highlight)}</p>` : ""}</div></article>`).join("");
  const launch = review.launch ? `<section class="panel pass"><h2>${escapeHtml(review.launch.kind)}</h2><div class="pass-body">
    ${review.launch.image ? `<img class="pass-art" src="${attr(review.launch.image)}" alt="">` : `<span class="pass-art"></span>`}
    <div><h3>${escapeHtml(review.launch.name)}</h3>${whenPill(review.launch.status)}${bonusList(review.launch.highlights)}</div>
    ${mons("Featured", review.launch.pokemon)}</div></section>` : "";
  const panel = (title, body) => body ? `<section class="panel">${title ? `<h2>${title}</h2>` : ""}${body}</section>` : "";
  const day = review.todayLabel || "Today";
  return reviewPage({
    title: day, date: clean(review.dateLabel).replace(new RegExp(`^${day},\\s*`), ""), legend: "Shiny possible. Times are your local time.",
    // Raids sit right under the lead event (2026-11-13), above everything else happening that day.
    body: [panel("New in Pokémon GO", pictured(review.debuts).length
        ? `<div class="mons">${pictured(review.debuts).map(row => spriteHtml({ ...row, caption: `${row.caption || row.name}${row.debut ? "" : " (Shiny)"}` })).join("")}</div>` : ""),
      leadHtml, panel("Raids", raids ? `<div class="tiers">${raids}</div>` : ""), panel("PvP changes", rows(review.pvp || [])),
      launch, panel(escapeHtml(review.nextLabel || "Tomorrow"), rows(review.next)), panel(lead && rest ? "Also happening" : "", rest),
      panel("Stamp rallies with backgrounds", (review.rallies || []).some(row => pictured(row.pokemon).length)
        ? `<div class="mons">${review.rallies.flatMap(row => pictured(row.pokemon).slice(0, 1)).slice(0, 18).map(spriteHtml).join("")}</div>` : "")].filter(Boolean).join("\n")
  });
}

// Local events only (2026-10-30): a second post for location-bound events that are live right now, with the
// published coordinates. Long-running partnerships (stamp rallies, museum and mall runs, jets) are left out.
const LOCAL_MAX_DAYS = 4;
const shortDate = ms => `${dayText(ms)}, ${timeText(ms)}`;
// Venue wall clock (as UTC-shaped ms) back to the real instant, checked twice so a DST change in between is handled.
function wallToInstant(wall, timeZone) {
  let instant = wall;
  for (let pass = 0; pass < 2; pass += 1) instant = wall - (zoneWall(instant, timeZone) - Math.floor(instant / 60_000) * 60_000);
  return instant;
}
function coordinatesOf(event) {
  const points = [];
  const add = (label, value) => {
    const match = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(String(value || ""));
    if (match && !points.some(point => point.value === `${match[1]}, ${match[2]}`)) points.push({ label: clean(label), value: `${match[1]}, ${match[2]}` });
  };
  add(event.location, event.coordinates);
  for (const venue of Array.isArray(event.venues) ? event.venues : []) add(venue.name || venue.location, venue.coordinates);
  return points.slice(0, 4);
}
export function buildLocalReview(calendarEvents, { now = Date.now(), siteUrl = defaultSiteUrl(), aheadDays = 0, timeZone = defaultTimeZone() } = {}) {
  // Day-ahead: events running at any point on that calendar date in the venue's own time.
  const targetDay = aheadDays > 0 ? Math.floor(zoneWall(now, timeZone) / (24 * HOUR)) * 24 * HOUR + aheadDays * 24 * HOUR : null;
  const base = siteUrl.replace(/\/+$/, "");
  const live = [];
  for (const event of Array.isArray(calendarEvents) ? calendarEvents : []) {
    if (!event || event.scope === "global" || event.eventType === "stamp-rally" || event.eventType === "research") continue;
    const zone = clean(event.timeZone) || "UTC";
    let nowWall;
    try { nowWall = zoneWall(now, zone); } catch { continue; }
    const start = eventWall(event.start, zone), end = eventWall(event.end, zone);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end - start > LOCAL_MAX_DAYS * 24 * HOUR) continue;
    if (targetDay === null ? !(start <= nowWall && end > nowWall) : !(start < targetDay + 24 * HOUR && end > targetDay)) continue;
    const facts = eventFacts(event);
    const shinies = shinySet(facts);
    const icons = eventIcons(event);
    const names = [...facts.raids.map(raid => raid.name), ...(Array.isArray(facts.spawns) ? facts.spawns.map(spawn => typeof spawn === "string" ? spawn : spawn?.name) : []),
      ...(Array.isArray(event.species) ? event.species : [])].map(clean).filter(Boolean);
    const all = [...new Map(names.map(value => [value.toLocaleLowerCase(), value])).values()].map(value => pokemonRow(value, shinies, icons));
    const pokemon = all.filter(row => row.sprite).slice(0, 8);
    const list = all.slice(0, 15);
    live.push({
      name: clean(event.name).split(" | ")[0].replace(/^Pokémon GO (?!× |and |& )/, ""), url: `${base}/events?event=${encodeURIComponent(event.calendarAliasOf || event.id || "")}`,
      image: clean(event.imageUrl), where: clean(event.location || ""), coordinates: coordinatesOf(event),
      ends: `until ${shortDate(end)} local`, endsAt: end - nowWall,
      // Discord renders <t:unix> in each reader's own time zone.
      endsUnix: Math.round(wallToInstant(end, zone) / 1000),
      pokemon, list, bonuses: (facts.bonuses.length ? facts.bonuses : Array.isArray(event.bonuses) ? event.bonuses : []).slice(0, 2)
    });
  }
  live.sort((a, b) => a.endsAt - b.endsAt);
  const dayLabel = targetDay === null ? "" : `${DAYS[wallDate(targetDay).getUTCDay()]}, ${MONTHS[wallDate(targetDay).getUTCMonth()]} ${wallDate(targetDay).getUTCDate()}`;
  return live.length ? { siteUrl: base, dayLabel, events: live.slice(0, 4) } : null;
}

export function localReviewText(review) {
  if (!review) return "";
  const lines = [`**Local events only · ${review.dayLabel || "live now"}**`, ""];
  for (const row of review.events) {
    lines.push(`**${linked(row.name, row.url)}** · ${Number.isFinite(row.endsUnix) ? `until <t:${row.endsUnix}:f> (<t:${row.endsUnix}:R>)` : row.ends}`);
    if (row.where) lines.push(row.where);
    for (const point of row.coordinates) lines.push(`\`${point.value}\`${row.coordinates.length > 1 && point.label ? ` ${point.label}` : ""}`);
    if (!row.coordinates.length) lines.push("Coordinates not published");
    if (row.list.length) lines.push(pokemonList("", row.list));
    if (row.bonuses.length) lines.push(`Bonuses: ${row.bonuses.join("; ")}`);
    lines.push("");
  }
  lines.push(`End times show in your own time zone. Details: <${review.siteUrl}/events>`);
  return lines.join("\n").trim();
}

// Shared list page for the Local, Week ahead and Season & GO Pass graphics: header, one card per event (picture,
// when, where, coordinates, sprites), footer. The daily review keeps its own sectioned layout.
function eventListHtml({ badge, title, section, events, coordinates = false, legend = "Shiny possible. Times are your local time." }) {
  const cards = events.map(row => `
    <article class="event"><div class="top">${row.image ? `<img class="thumb" src="${attr(row.image)}" alt="">` : "<span></span>"}<h3>${escapeHtml(row.name)}</h3>${whenPill(row.when)}</div><div>
        ${row.where ? `<p class="where">${escapeHtml(row.where)}</p>` : ""}
        ${coordinates ? (row.coordinates?.length ? row.coordinates.map(point => `<p class="coords">${escapeHtml(point.value)}${row.coordinates.length > 1 && point.label ? ` <span>${escapeHtml(point.label)}</span>` : ""}</p>`).join("") : `<p class="coords none">Coordinates not published</p>`) : ""}
        ${row.pokemon?.length ? `<div class="band solo"><div class="mons">${row.pokemon.map(spriteHtml).join("")}</div></div>` : ""}
      </div></article>`).join("");
  return reviewPage({ title, date: badge, legend, body: `<section class="panel"><h2>${escapeHtml(section)}</h2>${cards}</section>` });
}

export function localReviewHtml(review) {
  if (!review) return "";
  return eventListHtml({ siteUrl: review.siteUrl, badge: review.dayLabel || "Live now", title: "Local events only", section: "In-person and location-only",
    events: review.events.map(row => ({ ...row, when: row.ends })), coordinates: true, legend: "Shiny possible. Times are the venue's local time." });
}

// Week ahead and Season & GO Pass (2026-10-30: every post in the new style). Takes the events the existing
// digest already selected for that window, so what is covered does not change, only how it looks.
const LIST_KINDS = {
  week: { title: "Week ahead", section: "Coming up this week" },
  monthly: { title: "Season & GO Pass", section: "Season, GO Pass and month ahead" }
};
export function buildEventListReview(events, kind, { now = Date.now(), timeZone = defaultTimeZone(), siteUrl = defaultSiteUrl(), windowStart = now } = {}) {
  const meta = LIST_KINDS[kind];
  if (!meta) throw new TypeError("Unknown list review kind.");
  const base = siteUrl.replace(/\/+$/, "");
  const startWall = zoneWall(windowStart, timeZone);
  const weekEnd = startWall + 7 * 24 * HOUR;
  // Week ahead covers what changes that week (2026-10-30): global events that start or end in it, and short
  // location events (4 days or less) in it. No stamp rallies or long-running partnerships.
  const inScope = event => {
    if (kind !== "week") return true;
    if (event?.eventType === "stamp-rally") return false;
    const start = eventWall(event.start, timeZone), end = eventWall(event.end || event.start, timeZone);
    if (!Number.isFinite(start)) return false;
    if (event.scope !== "global") return Number.isFinite(end) && end - start <= LOCAL_MAX_DAYS * 24 * HOUR && start < weekEnd && end > startWall;
    return (start >= startWall && start < weekEnd) || (Number.isFinite(end) && end >= startWall && end < weekEnd);
  };
  const rows = (Array.isArray(events) ? events : []).filter(inScope).map(event => {
    const start = eventWall(event.start, timeZone), end = event.end ? eventWall(event.end, timeZone) : NaN;
    const facts = eventFacts(event);
    const shinies = shinySet(facts);
    const icons = eventIcons(event);
    const shadowRaids = /shadow raid/i.test(clean(event.name));
    const names = [facts.spotlight?.name, ...facts.raids.map(raid => shadowRaids && !/^shadow/i.test(raid.name) ? `Shadow ${raid.name}` : raid.name), ...facts.maxBattles,
      ...(Array.isArray(facts.spawns) ? facts.spawns.map(spawn => typeof spawn === "string" ? spawn : spawn?.name) : []),
      ...(facts.shinies || [])].map(clean).filter(Boolean);
    const all = [...new Map(names.map(value => [value.toLocaleLowerCase(), value])).values()].map(value => pokemonRow(value, shinies, icons));
    const when = Number.isFinite(start) && !Number.isFinite(end) ? shortDate(start)
      : Number.isFinite(start) && Number.isFinite(end)
      ? (end - start <= 24 * HOUR && wallDate(start).getUTCDate() === wallDate(end).getUTCDate()
        ? `${shortDate(start)} – ${timeText(end)}`
        : start < startWall ? `until ${shortDate(end)}` : `${shortDate(start)} – ${shortDate(end)}`)
      : "";
    return {
      name: clean(event.name).split(" | ")[0].replace(/^Pokémon GO (?!× |and |& )/, ""), url: `${base}/events?event=${encodeURIComponent(event.calendarAliasOf || event.id || "")}`,
      // Date-only events (midnight to 11:59 PM) read as days.
      image: clean(event.imageUrl), when: when.replace(/, 12 AM(?= –|$)/g, "").replace(/, 11:59 PM$/, ""), start,
      where: event.scope && event.scope !== "global" ? clean(event.location || "") : "",
      pokemon: all.filter(row => row.sprite).slice(0, 16), list: all.slice(0, 16),
      debuts: eventDebuts(event, facts).map(item => ({ ...pokemonRow(item.name, shinies, icons), debut: item.debut, shinyDebut: item.shinyDebut })),
      bonuses: (facts.bonuses.length ? facts.bonuses : facts.free).slice(0, 2)
    };
  }).sort((a, b) => (a.start || 0) - (b.start || 0));
  const d = wallDate(startWall);
  return { kind, title: meta.title, section: meta.section, siteUrl: base, events: rows,
    dateLabel: kind === "week" ? `Week of ${SHORT_MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}` : `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}` };
}

export function eventListReviewText(review) {
  if (!review?.events?.length) return "";
  const lines = [`**${review.title} · ${review.dateLabel}**`, ""];
  for (const row of review.events) {
    lines.push(`**${linked(row.name, row.url)}**${row.when ? ` · ${row.when}` : ""}`);
    if (row.where) lines.push(row.where);
    if (row.debuts?.length) lines.push(`New in Pokémon GO: ${row.debuts.map(item => `${item.code ? `\`${item.code}\` ` : ""}${item.name}${item.debut ? "" : " (Shiny)"}`).join(", ")}`);
    if (row.list.length) lines.push(pokemonList("", row.list));
    if (row.bonuses.length) lines.push(`Bonuses: ${row.bonuses.join("; ")}`);
    lines.push("");
  }
  lines.push(`Times are local unless noted. Full calendar: <${review.siteUrl}/events>`);
  return lines.join("\n").trim();
}

export function eventListReviewHtml(review) {
  if (!review?.events?.length) return "";
  return eventListHtml({ siteUrl: review.siteUrl, badge: review.dateLabel, title: review.title, section: review.section, events: review.events.slice(0, 8) });
}

// Discord allows 2,000 characters per message: split the post at blank lines (whole sections stay together), then at
// line breaks for a section that is longer on its own. Nothing is cut off.
export function splitDiscordText(text, limit = 1_900) {
  const parts = [];
  let current = "";
  const push = piece => {
    if (!current) current = piece;
    else if (current.length + 2 + piece.length <= limit) current += `\n\n${piece}`;
    else { parts.push(current); current = piece; }
  };
  for (const block of String(text || "").split(/\n{2,}/)) {
    if (block.length <= limit) { push(block); continue; }
    let chunk = "";
    for (const line of block.split("\n")) {
      if (chunk && chunk.length + 1 + line.length > limit) { push(chunk); chunk = line.slice(0, limit); }
      else chunk = chunk ? `${chunk}\n${line}` : line.slice(0, limit);
    }
    if (chunk) push(chunk);
  }
  if (current) parts.push(current);
  return parts;
}

// PNG of a review page via Cloudflare Browser Rendering (REST). Needs BROWSER_RENDERING_TOKEN (Browser Rendering
// Edit) and CLOUDFLARE_ACCOUNT_ID; without them the post goes out as text only.
export async function renderReviewPng(html, { env = {}, fetchImpl = fetch, height = 1350 } = {}) {
  const token = String(env.BROWSER_RENDERING_TOKEN || "").trim();
  const account = String(env.CLOUDFLARE_ACCOUNT_ID || "").trim();
  if (!html || !token || !/^[0-9a-f]{32}$/i.test(account)) return null;
  try {
    const response = await fetchImpl(`https://api.cloudflare.com/client/v4/accounts/${account}/browser-rendering/screenshot`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ html, viewport: { width: 1080, height, deviceScaleFactor: 1 },
        gotoOptions: { waitUntil: "networkidle0", timeout: 30_000 }, screenshotOptions: { type: "png", fullPage: true } }),
      signal: AbortSignal.timeout(45_000)
    });
    if (!response.ok || !/image\/png/i.test(response.headers.get("content-type") || "")) {
      console.warn(JSON.stringify({ event: "review-render-failed", status: response.status }));
      return null;
    }
    return new Uint8Array(await response.arrayBuffer());
  } catch (error) {
    console.warn(JSON.stringify({ event: "review-render-failed", error: String(error?.message || error).slice(0, 160) }));
    return null;
  }
}

/** Discord messages for a review: the graphic first as its own message (Discord shows attachments under a message's
 * text, so a separate message keeps the picture on top), then the copyable text. */
const PNG_CACHE = new Map();
export async function reviewDiscordMessages(text, html, { env = {}, fetchImpl = fetch, imageName = "today-in-pokemon-go.png", height } = {}) {
  const parts = splitDiscordText(text);
  if (!parts.length) return [];
  // Browser Rendering is billed per render: reuse a picture already made for identical HTML in this isolate.
  const key = `${String(env.CLOUDFLARE_ACCOUNT_ID || "")}|${height || ""}|${html}`;
  if (!PNG_CACHE.has(key)) {
    if (PNG_CACHE.size >= 12) PNG_CACHE.delete(PNG_CACHE.keys().next().value);
    PNG_CACHE.set(key, renderReviewPng(html, { env, fetchImpl, height }));
  }
  const png = await PNG_CACHE.get(key);
  if (!png) PNG_CACHE.delete(key); // a failed render is retried next time
  return [...(png ? [{ content: "", image: { name: imageName, data: png } }] : []), ...parts.map(content => ({ content }))];
}
