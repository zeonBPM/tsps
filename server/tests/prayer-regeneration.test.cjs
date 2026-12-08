// Run after `yarn build`: node --test tests/prayer-regeneration.test.cjs
//
// Natural Prayer regeneration: one point a minute, the cadence of natural Hitpoints regeneration.
// It is a separate plugin countdown, not part of `stats:hitpoints-regen`, so Rapid Restore, the
// regen bracelet and a Hitpoints cape cannot raise it. `stats:prayer-regen` is the extension point
// for content that should: its mutable `amount` and `interval` default to 1 and 100 ticks.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { PrayerHandler } = require("../dist/game/content/PrayerHandler");

const HOME = [3222, 3218];
const START = 1000;

let core;
let I;
let cycle = START;
let next = 9100;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...HOME);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

/** A player at 99s with the Prayer level set as given, processed by every plugin each tick. */
function actor(t, prayer = 50) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername("prayerregen" + player.getIndex());
  player.setRegistered(true);
  player.setLocation(new core.Location(HOME[0], HOME[1], 0));
  player.needsPlacement = false;
  const skills = player.getSkillManager();
  for (const skill of core.Skill.values()) {
    skills.setMaxLevel(skill, 99);
    skills.setCurrentLevel(skill, 99, false);
  }
  skills.setCurrentLevel(core.Skill.PRAYER, prayer, false);
  t.mock.method(core.World, "getProcessCycle", () => cycle);
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
  });
  return { player, skills, level: () => skills.getCurrentLevel(core.Skill.PRAYER) };
}

/** Runs the player's plugin tick for each cycle in `from`..`to`, inclusive. */
function run(f, from, to) {
  for (let at = from; at <= to; at++) {
    cycle = at;
    PM.emitPlayerProcess({ player: f.player });
  }
}

test("one Prayer point a minute, like natural Hitpoints regeneration", (t) => {
  const f = actor(t);
  run(f, START, START + 99);
  assert.equal(f.level(), 50, "nothing before the minute is up");
  run(f, START + 100, START + 100);
  assert.equal(f.level(), 51);
  run(f, START + 101, START + 300);
  assert.equal(f.level(), 53, "one point per 100 ticks");
});

test("stops at the Prayer maximum", (t) => {
  const f = actor(t, 99);
  run(f, START, START + 500);
  assert.equal(f.level(), 99);
});

test("Rapid Restore does not speed it up", (t) => {
  const f = actor(t);
  f.player.setPrayerActive(PrayerHandler.RAPID_RESTORE, true);
  run(f, START, START + 99);
  assert.equal(f.level(), 50);
  run(f, START + 100, START + 100);
  assert.equal(f.level(), 51);
  run(f, START + 101, START + 199);
  assert.equal(f.level(), 51, "still one a minute, not two");
});

test("Hitpoints regeneration effects do not speed it up", (t) => {
  const f = actor(t);
  f.player.getEquipment().setItem(core.Equipment.HANDS_SLOT, new core.Item(I.REGEN_BRACELET, 1)).refreshItems();
  f.player.setPrayerActive(PrayerHandler.RAPID_HEAL, true);
  run(f, START, START + 99);
  assert.equal(f.level(), 50);
  run(f, START + 100, START + 100);
  assert.equal(f.level(), 51);
  run(f, START + 101, START + 199);
  assert.equal(f.level(), 51, "one a minute with the bracelet and Rapid Heal on");
});

test("stats:prayer-regen changes the amount and interval for future content", (t) => {
  const f = actor(t);
  const emit = PM.emitCustomEvent.bind(PM);
  t.mock.method(PM, "emitCustomEvent", (name, payload) => {
    if (name === "stats:prayer-regen") {
      assert.equal(payload.amount, 1, "the default amount");
      assert.equal(payload.interval, 100, "the default interval in ticks");
      payload.amount = 2;
      payload.interval = 50;
    }
    return emit(name, payload);
  });
  run(f, START, START + 99);
  assert.equal(f.level(), 50);
  run(f, START + 100, START + 100);
  assert.equal(f.level(), 52, "a listener restored two points");
  run(f, START + 101, START + 149);
  assert.equal(f.level(), 52);
  run(f, START + 150, START + 150);
  assert.equal(f.level(), 54, "and the next point is 50 ticks later");
});
