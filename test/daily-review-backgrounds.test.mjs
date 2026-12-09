// Special Background marks in the daily post (2026-12-09). Event shapes copied from the live feed on 2026-12-09.
import test from "node:test";
import assert from "node:assert/strict";
import { buildDailyReview, dailyReviewText, dailyReviewHtml } from "../app/lib/daily-review.js";
import { eventBackgroundScope } from "../app/lib/event-backgrounds.js";

const names = list => list.map(name => ({ name, shiny: true }));
const fives = ["Latias", "Latios", "Heatran", "Cobalion", "Terrakion", "Virizion", "Regieleki", "Regidrago"];
// Pokémon Champions Celebration Event: the raid lists carry no per-Pokémon icon; the page says it in sentences.
const champions = {
  id: "pokemon-champions-celebration-event-2026", scope: "global", eventType: "event", name: "Pokémon Champions Celebration Event 2026",
  start: "2026-12-08T10:00:00.000", end: "2026-12-14T20:00:00.000", localTime: true, specialBackground: true,
  bonuses: ["Increased chance to encounter Kecleon at PokéStops", "2× Candy for catching Pokémon*"],
  summary: "Celebrate Pokémon Champions in Pokémon GO with the Pokémon Champions Celebration Event! Look for event-themed wild encounters, raids featuring Pokémon with a Special Background, an event GO Pass, and gifts.",
  details: {
    raidBosses: [..."Bagon Litten Frigibax Raichu Garchomp Rillaboom".split(" "), ...fives].map(name => ({ name })),
    shinies: [..."Charmander Starly Bagon Litten Frigibax Raichu Garchomp Rillaboom".split(" "), ...fives].map(name => ({ name })),
    sections: [
      { title: "Features and important details", items: ["Special Backgrounds", "Pokémon encountered from raids during the event may have a Special Background. Five-star raid bosses with the Special Background are only available for the duration of the Pokémon Champions Celebration Event."] },
      { title: "Raids", items: ["The following Pokémon will appear in raids. If you’re lucky, you might encounter a Shiny one or one that has a Special Background!", "*Pokémon featured in five-star raids are part of the Seasonal rotation and will have scheduled appearances from December 9 to December 15, 2026. The Special Background will only be available for the duration of the Pokémon Champions Celebration Event."] },
      { title: "Wild Encounters", items: ["If you’re lucky, you may encounter a Shiny one!"] }
    ],
    pokemonGroups: [
      { section: "spawns", title: "Spawns", pokemon: names(["Charmander", "Starly", "Gible"]) },
      { section: "raids", title: "One-Star Raids", pokemon: names(["Bagon", "Litten", "Frigibax"]) },
      { section: "raids", title: "Three-Star Raids", pokemon: names(["Raichu", "Garchomp", "Rillaboom"]) },
      { section: "raids", title: "Five-Star Raids*", pokemon: names(fives) }
    ]
  }
};
// The 5-star listing runs a day past the event and marks the background only in its Shiny list.
const fiveStar = {
  id: "pokemon-champions-celebration-5-star-raid-battles-december-2026", scope: "global", eventType: "raid-battles",
  name: "Pokémon Champions Celebration 5-star Raid Battles", start: "2026-12-09T06:00:00.000", end: "2026-12-15T22:00:00.000", localTime: true, specialBackground: true,
  details: {
    raidBosses: fives.map(name => ({ name })), shinies: fives.map(name => ({ name })),
    sections: [{ title: "Shiny releases", items: ["If you’re lucky, you might encounter a Shiny one or one that has a Special Background!"] }],
    pokemonGroups: [
      { section: "raids", title: "Raids", pokemon: names(fives) },
      { section: "shiny", title: "Shiny", pokemon: fives.map(name => ({ name, shiny: true, background: true })) }
    ]
  }
};
const megaGengar = { id: "mega-gengar-in-mega-raids-december-2026", scope: "global", eventType: "raid-battles", name: "Mega Gengar in Mega Raids", start: "2026-12-09T06:00:00.000", end: "2026-12-15T22:00:00.000", localTime: true, details: { raidBosses: [{ name: "Mega Gengar" }] } };
const shadowDialga = { id: "shadow-dialga-in-shadow-raids-december-2026", scope: "global", eventType: "raid-battles", name: "Shadow Dialga in Shadow Raids", start: "2026-12-02T06:00:00.000", end: "2027-01-05T22:00:00.000", localTime: true, details: { raidBosses: [{ name: "Dialga" }] } };
const communityDay = {
  id: "december-communityday2026", scope: "global", eventType: "community-day", name: "December Community Day 2026", start: "2026-12-12T14:00:00.000", end: "2026-12-13T17:00:00.000", localTime: true, specialBackground: true,
  details: {
    sections: [{ title: "Spawns", items: ["The Pokémon that appear during this time will have the same chance of appearing as a Shiny Pokémon as those that appeared during their original Community Days, and they may also appear with a Special Background. Outside of these times, any of the featured Pokémon may appear from 9:00 a.m. to 9:00 p.m. local time on either Saturday or Sunday!"] }],
    pokemonGroups: [{ section: "spawns", title: "Spawns", day: "12-12", pokemon: names(["Vulpix", "Grookey", "Piplup"]) }]
  }
};
const feed = [champions, fiveStar, megaGengar, shadowDialga, communityDay];
const currentRaids = [{ name: "Shadow Ralts", tier: "1-Star Raids", canBeShiny: true }, { name: "Shadow Onix", tier: "3-Star Raids", canBeShiny: true }];
// Day-ahead posts: sent the afternoon before, for the next day (New York).
const dayAhead = day => buildDailyReview(feed, { now: Date.parse(`2026-12-${String(day - 1).padStart(2, "0")}T19:00:00Z`), aheadDays: 1, currentRaids });
const tier = (review, label) => review.raids.find(row => row.tier === label);

test("scope: raid sentences cover every tier, a duration sentence names the event, location-free", () => {
  const scope = eventBackgroundScope(champions);
  assert.ok(scope.sections.has("raids"));
  assert.equal(scope.raidTiers, null, "the five-star limit sentence must not narrow raids to five-star");
  assert.equal(scope.until, "Pokémon Champions Celebration Event");
  assert.ok(!scope.sections.has("spawns"), "wild Shiny-only sentence is not a background");
  assert.deepEqual([...eventBackgroundScope(fiveStar).names].sort(), fives.map(name => name.toLowerCase()).sort());
  assert.ok(eventBackgroundScope(communityDay).sections.has("spawns"));
  assert.equal(eventBackgroundScope({ details: { sections: [{ title: "Raids", items: ["Raid bosses will not have a Special Background."] }] } }).sections.size, 0);
  // Tier-wide statement without a boss list (Road of Legends 2026 wording).
  const legends = eventBackgroundScope({ details: { sections: [{ title: "New Pokémon Backgrounds Debut!", items: ["Pokémon caught from five-star raids, Primal Raids, and Mega Raid Battles between July 6 and July 12, may also have a Special Background."] }] } });
  assert.deepEqual([...legends.raidTiers].sort(), ["5", "mega", "primal"]);
  // A sentence that names a Pokémon marks only that Pokémon.
  const named = eventBackgroundScope({ species: ["Mewtwo", "Rayquaza"], details: { sections: [{ title: "Raids", items: ["Mewtwo caught from Super Mega Raids during GO Fest: Global may have a Special Background."] }] } });
  assert.deepEqual([...named.names], ["mewtwo"]);
  assert.equal(named.sections.size, 0);
});

test("Dec 10: every Champions raid tier carries the background mark; Mega and Shadow do not", () => {
  const review = dayAhead(10);
  for (const label of ["1-star", "3-star", "5-star"]) {
    const row = tier(review, label);
    assert.ok(row, `${label} tier present`);
    assert.ok(row.bosses.length && row.bosses.every(boss => boss.background), `${label}: ${row.bosses.filter(boss => !boss.background).map(boss => boss.name)}`);
  }
  assert.deepEqual(tier(review, "5-star").bosses.map(boss => boss.name), fives);
  assert.ok(tier(review, "Mega").bosses.every(boss => !boss.background));
  assert.ok(review.raids.filter(row => /shadow/i.test(row.tier)).every(row => row.bosses.every(boss => !boss.background)));
  const text = dailyReviewText(review);
  assert.match(text, /1-star \(all can be shiny, all can have a special background\)/);
  assert.match(text, /3-star \(all can be shiny, all can have a special background\)/);
  assert.match(text, /5-star \(all can be shiny, all can have a special background\)/);
  assert.doesNotMatch(text, /Mega Gengar \(background\)/);
  const html = dailyReviewHtml(review);
  assert.match(html, /Special background possible/);
});

test("Dec 14, the event's last day: marks stay and say until when; Dec 15: the 5-star listing has no background", () => {
  const last = dayAhead(14);
  assert.ok(tier(last, "5-star").bosses.every(boss => boss.background));
  assert.equal(tier(last, "5-star").note, "Backgrounds until 8 PM");
  assert.match(dailyReviewText(last), /5-star \(all can be shiny, all can have a special background\):.* · Backgrounds until 8 PM local/);
  const after = dayAhead(15);
  const five = tier(after, "5-star");
  assert.ok(five, "the 5-star rotation still runs on Dec 15");
  assert.ok(five.bosses.every(boss => !boss.background), "no background after the event ends");
  assert.doesNotMatch(dailyReviewText(after), /special background/i);
});

test("Community Day: spawns the page says may have a Special Background are marked", () => {
  const review = dayAhead(12);
  const cd = review.live.find(row => /Community Day/.test(row.name));
  assert.ok(cd);
  const wild = cd.groups.find(group => group.section === "spawns");
  assert.ok(wild && wild.list.every(item => item.background), JSON.stringify(wild?.list?.map(item => [item.name, item.background])));
});

test("bonus footnote stars are dropped; a raids-only background says where", () => {
  const review = dayAhead(10);
  const lead = review.live.find(row => /Champions/.test(row.name));
  const text = dailyReviewText(review);
  assert.equal(lead.backgroundNote, "Raids can have a special background (see Raids)");
  assert.match(text, /2× Candy for catching Pokémon\n/);
});

