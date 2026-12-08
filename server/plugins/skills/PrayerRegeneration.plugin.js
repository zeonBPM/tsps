"use strict";

/**
 * Natural Prayer regeneration: one point a minute, the same cadence as natural Hitpoints
 * regeneration. OSRS does not restore Prayer on its own; this world does.
 *
 * It deliberately runs on its own countdown and never reads or emits `stats:hitpoints-regen`, so
 * Rapid Restore, the regen bracelet, a Hitpoints cape and any other Hitpoints regeneration effect
 * cannot raise it. Content that should raise it listens to `stats:prayer-regen`: `amount` is the
 * points one tick of the countdown restores and `interval` the ticks until the next one (both
 * mutable; defaults 1 and 100, a minute).
 *
 * The countdown is not saved. Like natural Hitpoints regeneration it starts again at login.
 */

const DEFAULT_AMOUNT = 1;
/** One minute, matching the Hitpoints regeneration countdown. */
const DEFAULT_INTERVAL_TICKS = 100;
/** The cycle the next point is due, or absent before this session's first process. */
const NEXT_AT_ATTRIBUTE = "prayer-regen:next-at";

let api;
let core;

/** A listener's `amount` or `interval`, or the default when it is not a number. */
function whole(value, fallback, minimum) {
  return Number.isFinite(value) ? Math.max(minimum, Math.floor(value)) : fallback;
}

function process({ player }) {
  if (player.getHitpoints() <= 0) return;

  const cycle = core.World.getProcessCycle();
  const next = player.getAttribute(NEXT_AT_ATTRIBUTE);
  if (!Number.isInteger(next)) {
    player.setAttribute(NEXT_AT_ATTRIBUTE, cycle + DEFAULT_INTERVAL_TICKS);
    return;
  }
  if (cycle < next) return;

  let interval = DEFAULT_INTERVAL_TICKS;
  const skills = player.getSkillManager();
  const max = skills.getMaxLevel(core.Skill.PRAYER);
  if (skills.getCurrentLevel(core.Skill.PRAYER) < max) {
    const regen = { player, amount: DEFAULT_AMOUNT, interval };
    api.emitCustomEvent("stats:prayer-regen", regen);

    const amount = whole(regen.amount, DEFAULT_AMOUNT, 0);
    interval = whole(regen.interval, DEFAULT_INTERVAL_TICKS, 1);
    if (amount > 0) skills.increaseCurrentLevel(core.Skill.PRAYER, amount, max);
  }
  player.setAttribute(NEXT_AT_ATTRIBUTE, cycle + interval);
}

module.exports = {
  name: "PrayerRegeneration",
  description: "Restores one Prayer point a minute like natural Hitpoints regeneration, unaffected by Hitpoints regeneration effects.",
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    api.onPlayerProcess(process);
  },
};
