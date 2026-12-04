# Prayer research: Ruinous Powers and four swappable quest prayers

Status: research and feasibility only. No gameplay code, cache data or generated JSON was changed.
Cache revision examined: `osrs-242_2026-11-03`.

This document records what exists, what does not, and the concrete ways either feature can be
implemented in TSPS. It is meant to be enough for a later implementation PR without repeating
the cache archaeology.

---

## 1. Short answer

| Feature | Feasible? | Where the work is |
| --- | --- | --- |
| **Ruinous Powers as a second prayer book** | **Yes** | Almost entirely server content. The cache and client already contain the book, the 24 prayers, the sprites, the sounds and the state varbits. The server has no Ruinous IDs, book switching, activation, drain or effects. |
| **Four swappable quest-unlocked prayers at the end of the prayer list** | **Yes for state/effects, no for "native append" with plugins alone** | The normal prayer book has only **one** unused button container. Four real buttons inside `541` need cache/CS2 work, a full widget-group override, or a custom Prayer tab/panel. Server-side IDs, activation and effects are straightforward. |

The key constraint is the Prayer tab UI, not the prayer engine. The engine is generic enough to
carry extra prayer IDs once the data map is populated and the active-state array is sized.

---

## 2. How prayer works today

### 2.1 Server data model

`server/src/main/typescript/elvarg/game/content/PrayerHandler.ts`

`PrayerData` is a class with:

| Field | Meaning |
| --- | --- |
| `requirement` | Prayer level needed |
| `drainEffect` | Added to the drain counter each tick while active |
| `buttonId` | Legacy action-button ID, stored in `PrayerData.actionButton` |
| `configId` | Varbit sent on activate (`1`) and deactivate (`0`) so the client can glow the button |
| `hint` | Head icon index, `-1` for none |
| `prayerId` | Assigned by `initializeMaps()` |
| `name` | Assigned from the static field name by `initializeMaps()` |

The static fields are declared in this order, so `Object.entries(PrayerData)` assigns IDs
`0..29`:

```
0  THICK_SKIN              10 PROTECT_ITEM           20 MYSTIC_MIGHT
1  BURST_OF_STRENGTH       11 HAWK_EYE               21 RETRIBUTION
2  CLARITY_OF_THOUGHT      12 MYSTIC_LORE            22 REDEMPTION
3  SHARP_EYE               13 STEEL_SKIN             23 SMITE
4  MYSTIC_WILL             14 ULTIMATE_STRENGTH      24 PRESERVE
5  ROCK_SKIN               15 INCREDIBLE_REFLEXES    25 CHIVALRY
6  SUPERHUMAN_STRENGTH     16 PROTECT_FROM_MAGIC     26 PIETY
7  IMPROVED_REFLEXES       17 PROTECT_FROM_MISSILES  27 RIGOUR
8  RAPID_RESTORE           18 PROTECT_FROM_MELEE     28 AUGURY
9  RAPID_HEAL              19 EAGLE_EYE              29 ZEAL
```

`initializeMaps()` populates two public maps:

- `PrayerData.prayerData: Map<prayerId, PrayerData>`
- `PrayerData.actionButton: Map<buttonId, PrayerData>`

It runs once at module load. Anything added later must be inserted into `prayerData` manually
and must also be present in `PrayerData.values()` if quick prayers should see it.

`PrayerData.values()` is a hand-written generator of all 30 entries. It is **not** derived from
the map. `QuickPrayers.PRAYER_VALUES` caches `Array.from(values())`, so adding a map entry alone
does not add it to quick prayers.

**ZEAL is special.** It has prayer ID 29 but no button of its own. `bookPrayer()` maps Piety's
slot to Zeal when the player has the Zeal unlock. `PRAYER_BY_CHILD` maps 29 child IDs to prayer
IDs `0..28`; child `29` is not in the map (it is Eagle Eye's button, mapped to ID 19).

### 2.2 Activation, conflicts and drain

`PrayerHandler.togglePrayer(player, childId)`:

1. `prayerId = PRAYER_BY_CHILD.get(childId)`; returns `false` if unknown.
2. `prayerId = bookPrayer(player, prayerId)` for the Zeal replacement.
3. Toggles via `activatePrayerPrayerId` / `deactivatePrayer`.

`activatePrayerPrayerId(character, prayerId)` is generic over `PrayerData.prayerData`:

- Checks `pd` exists.
- Checks prayer points and `canUse()`.
- Runs a hard-coded `switch (prayerId)` for conflict groups (defence, strength, attack, ranged,
  magic, overheads). New IDs fall through with no conflict handling unless added here or handled
  by a plugin.
- Sends `pd.configId = 1`, plays the activation sound, starts drain, sets the head hint, emits
  `prayer:activated`.

`deactivatePrayer()` clears the array slot, sends `pd.configId = 0`, plays the off sound, clears
the head hint, calls `QuickPrayers.checkActive()` and `BonusManager.update(player)`.

`canUse()` runs plugin `onPrayerDisabled` first, then level checks, Chivalry/Piety/Rigour/Augury
Defence checks, Protect Item red-skull check, prayer block timer, and duel rules. This is the
natural place for quest-unlock gating via `onPrayerDisabled` (already used by
`server/plugins/skills/PrayerUnlocks.plugin.js`).

`processDrain()` loops `0..getPrayerActive().length`, skips inactive/invalid entries, sums
`pd.drainEffect`, and drains a point each time the counter reaches `60 + 2 * prayer bonus`.
Because it iterates the array length, an extended array is processed without further changes.

### 2.3 Mobile active array

`server/src/main/typescript/elvarg/game/entity/impl/Mobile.ts`

```ts
private prayerActive: boolean[] | null = null;
getPrayerActive(): boolean[] {
    return this.prayerActive ??= new Array<boolean>(30);
}
setPrayerActive(id: number, value: boolean): Mobile {
    this.getPrayerActive()[id] = value;
    return this;
}
```

Writing index 30 extends the array to 31, so extra IDs do not crash. `deactivatePrayers()`,
`resetAll()` and `processDrain()` all iterate `.length`, so they automatically cover the
extended range. The cleaner fix is to allocate from a shared prayer count constant instead of
the literal `30`.

### 2.4 Quick prayers

`server/src/main/typescript/elvarg/game/content/QuickPrayers.ts`

- `PRAYER_VALUES` = `Array.from(PrayerData.values())`, currently 30 entries (IDs `0..29`).
- `prayers` is a 30-slot array of `PrayerData | null` indexed by prayer ID.
- `QUICK_PRAYER_SLOT_BY_ID` has **29** entries, mapping prayer ID -> bit in varbit `4102`.
  Zeal (ID 29) has no slot and cannot be shown as selected.
- `selectedPrayerMask()` builds varbit `4102` (29 bits).
- Activation state for the quick-prayer set is compared against IDs `0..prayers.length-1`.
- Setup opens interface `17200` (group `77`), with clickable slots `0..28`.
- `handleWidgetAction` handles group `541` child `4` (the quick-prayer button) and group `77`
  children `4`/`5` (setup/done).

There is no book awareness. Quick prayers use the normal `4101`/`4102` masks only.

Normal prayer *active* state also has per-prayer varbits (`4104+` etc., stored in each
`PrayerData.configId`). The aggregate `4101` mask is only used by the quick-prayer system.

### 2.5 Widget action routing

`server/src/main/typescript/elvarg/net/NetworkBuilder.ts` (around line 1065):

```ts
PluginManager.emitCustomEvent("player:widget-action", widgetAction);
if (widgetAction.handled) continue;
// ...
} else if (player.getQuickPrayers().handleWidgetAction(...)) {
} else if (actionPacket.groupId === 541 && PrayerHandler.togglePrayer(player, actionPacket.childId)) {
}
```

A plugin can claim any `541` click before both core handlers by setting `event.handled = true`.
That is the simplest way to add extra child IDs without touching `PRAYER_BY_CHILD`, and it is
also the cleanest way to make group `541` book-aware for Ruinous Powers.

---

## 3. The Prayer tab in the cache/client

### 3.1 Group 541

Interface group `541` is `PRAYERBOOK`. Relevant children:

| Child | Meaning |
| --- | --- |
| `0` | Root/container (the book background) |
| `4` | Quick-prayer toggle button |
| `9..38` | 30 prayer button containers (`prayerbook:prayer1`..`prayer30`) |
| `39` | Tooltip |
| `40` | Sprite `897` |
| `41` | Text "Prayer Filters" |
| `42` | Filter menu |

The group has no children beyond `42`. Each "prayer button" is a container that script `547`
fills dynamically.

### 3.2 Script 547: building the book

`547` does the following (verified with `scripts/dump-cs2.ts 547`):

1. Hides every component in enum `864` (the 30 container UIDs).
2. Gets the current book enum from script `7823`.
3. For each enum entry:
   - Resolves the item and reads param `1751` as an existing container UID.
   - `cc_deleteall(container)` then `cc_create(container, 5, ...)` and
     `cc_create(container, 1, ...)`.
   - Sizes the children `34x34` (sprite) and `30x30` (icon), positions `1,1`.
   - Sets a background graphic: sprite `4893` when varbit `14826 == 1` (Ruinous), else `4892`.
   - Calls script `463` to populate the button (name, description, level, sprites, ops,
     active-state redraw).
4. Positions surviving buttons in a **5-column grid**:
   - `x = (index % 5) * spacing`
   - `y = floor(index / 5) * spacing`
   - `spacing = (bookWidth - 5 * tileWidth) / 4 + tileWidth`
5. The same script has an alternate branch gated on varbit `6579` that hides/shows entries
   differently. That branch is not relevant to the basic book, but it is why the "all buttons"
   assumption should be checked when adding entries.

The important consequence: **an enum entry must point at a container that already exists in the
group**. `cc_create` throws on a missing parent. You cannot append a prayer by only extending the
enum unless a container is free.

### 3.3 Book enums

`server/scripts`-level probes using `CacheDefinitions.getEnumValues` gave:

| Enum | Book | Entries | Containers used | Free containers |
| --- | --- | --- | --- | --- |
| `4956` | Normal (`prayerbook = 0`) | 29 | `9..37` | `38` only |
| `4959` | Ruinous (`prayerbook = 1`) | 24 | `9..32` | `33..38` (6) |

The six apparently free Ruinous containers are **not** free in the normal book: normal entries
use `33` Rigour, `34` Chivalry, `35` Piety, `36` Augury, `37` Preserve, and only `38` is spare.
This is the central UI constraint.

Each enum entry is an **item ID** carrying params:

| Param | Meaning |
| --- | --- |
| `630` | Behaviour/flags index |
| `1751` | Container component UID (`(541 << 16) | child`) |
| `1752` | Prayer name |
| `1753` | Prayer level |
| `1754` | Description |
| `1755` | Activation sound ID |
| `1756` | Active sprite ID |
| `1757` | Inactive sprite ID |
| `1760` | Related item ID (sometimes) |

Example: Ancient Strength is item `26218`, container `(541 << 16) | 9 = 35454985`, level `61`,
sound `2688`, sprites `4867`/`4843`.

### 3.4 Book switching

- Varbit `14826` (`prayerbook`, varp `3782`, bits `0..4`) selects the book: `0` normal, `1`
  Ruinous.
- Script `7823` returns enum `4959` when `14826 == 1`, otherwise `4956`.
- The client's Prayer tab reordering plugin (`client/game/plugins/tabreorder/PrayerPlugin.ts`)
  already reads `PRAYERBOOK` and keys saved order/hidden state per book (`0`/`1`).
- `tabReorder.ts` handles arbitrary enum indices; there is no 30-slot cap there.
- Script `547` re-runs on the book varbit transmit, so setting `14826` from the server is enough
  for the client to redraw the other book.

The server currently never sets `14826`, so the client is effectively locked to the normal book.

### 3.5 Normal prayer component map

`PRAYER_BY_CHILD` in `PrayerHandler.ts`:

```
9->0   10->1   11->2   27->3   30->4   12->5   13->6   14->7
15->8  16->9   17->10  28->11  31->12  18->13  19->14  20->15
21->16 22->17  23->18  29->19  32->20  24->21  25->22  26->23
37->24 34->25  35->26  33->27  36->28
```

Note that this is *not* the same order as the enum index: the client lays out the book in enum
order, while the server maps each child to the correct prayer ID. Any new button must add both a
child mapping (or plugin interception) and the correct container.

---

## 4. Ruinous Powers

### 4.1 What already exists

Ruinous Powers is present in the cache as a complete second prayer book.

**The 24 prayers** (enum `4959`, key = active-mask bit / component index, component =
`9 + key`):

| Bit | Item | Component | Name | Level | Description |
| --- | --- | --- | --- | --- | --- |
| 0 | 26218 | 9 | Ancient Strength | 61 | Increases your Attack and Strength by 20%. |
| 1 | 26217 | 10 | Ancient Sight | 62 | Increases your Ranged by 20%. |
| 2 | 25972 | 11 | Ancient Will | 63 | Increases your magic by 20% and magic strength by 3%. |
| 3 | 25971 | 12 | Trinitas | 72 | Increases your Attack, Strength, Ranged and Magic by 15%. Increases your magic strength by 2%. |
| 4 | 25970 | 13 | Decimate | 82 | Increases your Attack by 30% and Strength by 27%. |
| 5 | 25969 | 14 | Annihilate | 84 | Increases your Ranged Attack by 30% and Ranged Strength by 27%. |
| 6 | 25989 | 15 | Vaporise | 86 | Increases your Magic Attack by 30% and Magic Damage by 4%. |
| 7 | 25988 | 16 | Dampen Melee | 71 | Provides up to 100% protection from melee damage |
| 8 | 25987 | 17 | Dampen Ranged | 69 | Provides up to 100% protection from ranged damage |
| 9 | 15297 | 18 | Dampen Magic | 67 | Provides up to 100% protection from magic damage |
| 10 | 25984 | 19 | Purge | 75 | 1/3 of damage dealt is also removed from both yours and your opponent's Prayer points. |
| 11 | 25983 | 20 | Rejuvenation | 60 | Hitpoints regenerate 3x faster. |
| 12 | 25974 | 21 | Ruinous Grace | 66 | When running, Prayer points are drained instead of run energy. |
| 13 | 25973 | 22 | Wrath | 91 | On death, deal up to 25% of your Prayer level in damage to nearby opponents. |
| 14 | 26983 | 23 | Metabolise | 77 | The delay before you can attack after eating food is reduced. |
| 15 | 26982 | 24 | Berserker | 74 | Boosted combat stats last 50% longer. |
| 16 | 26981 | 25 | Fumus' Vow | 87 | Attacks that inflict poison cause poison to trigger damage immediately. |
| 17 | 25978 | 26 | Cruor's Vow | 89 | While activated, defeating a foe will drain 3 prayer points and heal 3 hitpoints. |
| 18 | 25977 | 27 | Umbra's Vow | 88 | Attacks reduce your opponent's Defence by 5% of the damage dealt, up to 15%. |
| 19 | 25954 | 28 | Glacies' Vow | 90 | Attacks reduce a monster's Magic by 5% of damage dealt, up to 15%. |
| 20 | 25951 | 29 | Intensify | 92 | Increases your accuracy with all styles by 50%. |
| 21 | 25948 | 30 | Rebuke | 78 | Increases recoil damage by 10%. |
| 22 | 25945 | 31 | Vindication | 80 | Heals you by 25% of your Prayer level if your health falls below 10%. |
| 23 | 25942 | 32 | Protect Item | 65 | Protect one additional item on death. |

These are real OSRS Ruinous Powers definitions, not placeholders. Each has a sound and two
sprites (params `1755`, `1756`, `1757`).

**State and book varbits** (verified via `CacheDefinitions.getVarbit`):

| Varbit | Name | Backing | Meaning |
| --- | --- | --- | --- |
| `14826` | `prayerbook` | varp `3782`, bits `0..4` | `0` normal, `1` Ruinous |
| `14827` | `prayer_allactive_ruinous` | varp `3780`, bits `0..23` | Active mask, one bit per Ruinous prayer |
| `14828` | `quickprayer_selected_ruinous` | varp `3781`, bits `0..23` | Quick-prayer selection mask |
| `14841` | `prayer_ruinous_grace` | varp `3780`, bit `12` | Ruinous Grace's own bit |
| `19666` | `deadman_ruinous_prayers_unlock_check` | varp `3988`, bit `24` | Deadman unlock check |

**Items:**

- `28775` "Ruinous powers" has op `451` "Change Prayerbook".
- `33010` "Ruinous powers" also exists.

**Client:**

- The Prayer tab already redraws from enum `4959` when `14826 = 1`.
- Saved reorder/hidden state is already keyed per book.
- The client does not need new widgets for the second book.

### 4.2 What is missing

The server has **no** Ruinous implementation:

- No Ruinous prayer IDs or `PrayerData` entries.
- No book-aware `togglePrayer`.
- No handling for the "Ruinous powers" item or varbit `14826`.
- No maintenance of masks `14827`/`14828`.
- No activation rules, drain values, conflict groups, effects or head hints.
- `server/docs/leagues.md` explicitly notes the server has no Ruinous Powers beyond the book
  item.

`server/plugins/modes/deadman/Preparation.DeadmanMode.js` is unrelated: it is a disabled
Deadman preparation profile, not combat content.

### 4.3 How to implement Ruinous Powers

#### A. Data model

Add 24 `PrayerData` entries. They can be static fields after `ZEAL`, which gives IDs `30..53`,
or a separate `RUINOUS_*` block registered at runtime. Either way:

- `requirement` = level from the table.
- `drainEffect` = wiki drain effect (not yet catalogued; must be filled accurately).
- `configId` = **not a per-prayer varbit**. Ruinous uses the `14827` bitmask. Core must support
  this, or the plugin must bypass `configId`.
- `hint = -1` for all Ruinous prayers (they are boosts/protections, not overhead icons).
- `name` matching the table.

Recommended core addition: give `PrayerData` an optional active-mask descriptor, e.g.

```ts
type PrayerActiveState =
    | { kind: "varbit"; varbit: number }
    | { kind: "mask"; varbit: number; bit: number };
```

and make `activatePrayerPrayerId` / `deactivatePrayer` / `resetAll` write the descriptor. For
mask prayers, read the current mask, set/clear the bit, and `sendVarbit(varbit, mask)`. This also
lets the four custom prayers avoid per-prayer varbit collisions.

Minimum alternative: guard `configId === -1` and have the plugin send `14827` itself after every
activate/deactivate/reset. This is more fragile but avoids a core data-model change.

#### B. Book-aware activation

Child IDs `9..32` are shared between books:

- Normal book: child `9` = Thick Skin, `10` = Burst of Strength, ...
- Ruinous book: child `9` = Ancient Strength, `10` = Ancient Sight, ...

`PRAYER_BY_CHILD` cannot represent both. Options:

1. **Core change:** `togglePrayer(player, childId)` reads varbit `14826`; if `1`, uses a
   `RUINOUS_BY_CHILD` map (`9..32 -> Ruinous IDs`), otherwise the normal map.
2. **Plugin interception:** listen for `player:widget-action`; if group `541`, varbit `14826`
   is `1`, and child is `9..32`, toggle the Ruinous ID, set `handled = true`. The core never
   sees it. This is the smallest change and keeps Ruinous optional.

Option 2 is recommended for a plugin-first implementation. Option 1 belongs in core if Ruinous
should be a first-class book.

#### C. Book switching and unlock

- On login, send `14826` from the player's saved book choice (attribute/varbit).
- On using the "Ruinous powers" item, check the unlock gate (`19666`, Deadman/profile rules as
  desired), set the saved choice, send `14826`, sync quick prayers and active state.
- When switching books, deactivate the other book's prayers or keep separate active sets. Live
  OSRS switches the book and preserves each book's own active state through `14827`; the normal
  per-prayer varbits still hold the normal book's state.
- Decide whether switching is allowed in combat. Live behaviour should be checked before
  locking it down.

#### D. Active and quick-prayer masks

- Keep `14827` in sync with `Mobile.getPrayerActive()` for IDs `30..53`.
- `14828` mirrors the Ruinous quick-prayer selection.
- `QuickPrayers` must become book-aware:
  - Normal book: existing `4101`/`4102` and 29-slot mask.
  - Ruinous book: `14827`/`14828` and 24 bits.
  - Setup interface `77` likely needs its rows filtered to the active book. This is the least
    verified part and needs an in-game spike.
- The quick-prayer orb (`541:4`) should toggle the active book's set.

#### E. Effects

All the hooks needed already exist in the plugin API:

| Ruinous effect | Likely hook |
| --- | --- |
| Attack/Strength/Ranged/Magic boosts (Ancient Strength/Sight/Will, Trinitas, Decimate, Annihilate, Vaporise, Intensify) | `registerBonusProvider` and/or `registerMeleeStrengthBonusModifier`; `BonusManager` reads providers |
| Dampen Melee/Ranged/Magic | `registerIncomingDamageModifier` / `onCombatHitPrepare` |
| Purge | `onPlayerDealtDamage` / `onCombatHitDamage` to drain both players' prayer |
| Rejuvenation | stat restoration hook or a periodic task |
| Ruinous Grace | run-energy drain hook, replacing run drain with prayer drain |
| Wrath | `onPlayerBeforeDeath` / `onPlayerDeath` area damage |
| Metabolise | food/attack-delay hook (check `onPlayerEat`/combat delay hooks) |
| Berserker | boost-expiry / stat restoration modifier |
| Fumus' Vow | poison application/damage hook |
| Cruor's Vow | `onNpcDeath` / `onPlayerKill` heal + prayer drain |
| Umbra's Vow / Glacies' Vow | `onCombatHitDamage` stat drain, clamped to 15% |
| Rebuke | recoil damage modifier |
| Vindication | `onPlayerBeforeDeath` / incoming damage hook, heal below 10% |
| Protect Item | death/inventory-protection hook, one extra item |

The exact hook names should be checked against `server/src/main/typescript/elvarg/plugins/PluginTypes.ts`
before implementation. The point is that **no new combat architecture is required**.

#### F. Drain and conflicts

- Add Ruinous prayers to the appropriate conflict groups. Live OSRS rules (which boosts and
  protections exclude each other) need to be sourced, not guessed.
- Working assumption to verify: the three Dampen prayers are mutually exclusive protection
  prayers; the Ancient boost prayers follow the normal book's cross-style conflicts; Trinitas
  conflicts with the individual boost prayers; Ruinous Grace, Wrath, Vindication, Protect Item
  and the Vows are independent.
- Add drain effects and verify the drain counter.

#### G. Login and persistence

- Send `14826`, `14827`, `14828` on login.
- Re-send `14827` whenever a Ruinous prayer is toggled by any path (widget, quick prayer,
  reset, death, drain-out).
- Persist the chosen book and each book's quick-prayer selection.

### 4.4 Verification needed

- Does the client redraw correctly if `14826` is set while the Prayer tab is open?
- Does group `77` (quick-prayer setup) follow `14826`, or does it need a separate interface?
- Does `prayer_allactive_ruinous` (`14827`) drive the same button glow that the normal
  per-prayer varbits drive?
- Which `drainEffect` values does live use for each Ruinous prayer?
- Which conflict groups does live enforce?

---

## 5. Four swappable quest-unlocked prayers

### 5.1 The requested design

- Four special slots at the end of the prayer list.
- Prayers come in packs of four (one prayer per slot).
- A quest unlocks a pack.
- The player can swap which prayer occupies a slot.

This is **not** how Ruinous Powers works. Ruinous is a second book with its own 24 fixed
buttons. It is also not the existing Deadeye/Mystic Vigour pattern, which replaces an existing
slot rather than adding one.

### 5.2 Server side: feasible and small

Once the four prayer IDs exist, the server work is ordinary:

1. **IDs.** Add four `PrayerData` entries (IDs `30..33` if Ruinous is not added first, or after
   Ruinous). Each needs `requirement`, `drainEffect`, `configId`/mask descriptor, `hint`, name.
2. **Active array.** Allocate `Mobile.getPrayerActive()` from a shared count (at least
   `maxPrayerId + 1`). `setPrayerActive` already extends, but explicit sizing is cleaner.
3. **Maps.** Insert into `PrayerData.prayerData`. Add to `PrayerData.values()` only if quick
   prayers should see them.
4. **Child mapping.** Add `PRAYER_BY_CHILD` entries if the slots are native children, or
   intercept `player:widget-action` in a plugin if they are custom widgets.
5. **Unlock gating.** Use `onPrayerDisabled` with a player attribute per unlocked pack, exactly
   like `PrayerUnlocks.plugin.js` does for scrolls. Quest completion sets the attribute and
   re-syncs.
6. **Slot assignment.** Store `prayerSlot0..3` as player attributes (prayer IDs or pack/variant
   keys). Swapping is a server-side state change plus a UI refresh.
7. **Drain/conflicts.** Add the new IDs to whichever conflict groups the effects need.
8. **Login sync.** Re-send unlock varbits and custom-slot state.

None of that requires cache work. The blocker is only how the four slots are drawn and clicked.

### 5.3 UI options

#### Option A: Native append to group 541 (cache/CS2 change)

The cleanest in-book result, but the most invasive.

- Normal enum `4956` uses containers `9..37`; only `38` is free.
- Four native slots need **four** containers. Only one exists.
- A cache edit would add three new top-level components to group `541` (and possibly reposition
  the grid or shrink it), extend enum `4956` with four item definitions pointing at the new
  containers, and add four varbits for active glow (or reuse a mask).
- The cache editor cannot author widgets/enums/varbits, and `DefinitionArchives` only supports
  `npc`, `loc`, `obj`, `seq`. This means a real cache/CS2 change to the cache source, not a
  server plugin.

Use this only if "inside the native book, exactly at the end" is non-negotiable.

#### Option B: Use the Ruinous book's free containers

Technically the only way to get four **real native-looking buttons** on an existing page without
a cache edit:

- Ruinous enum `4959` uses `9..32`; containers `33..36` are free in that book.
- Extend enum `4959` with four entries pointing at `33..36` and four custom item definitions
  (IDs `50000+`) carrying the pack prayer's name/level/description/sprites/sounds.
- The buttons appear only when the Ruinous book is active (`14826 = 1`).
- Swapping a slot means changing that enum entry's item ID and forcing script `547` to run
  again (toggle the book varbit or re-invoke the build; needs a spike).
- The normal book still has only one spare container, so this does not give "four extra slots in
  the normal list".

This is a clever fallback, but it ties the feature to the Ruinous page and makes swapping a
redraw problem.

#### Option C: Replace the Prayer tab with a custom interface

Server-plugin-compatible and the best fit for **swappable** slots.

- `api.registerCustomInterface({ groupId, widgets, ... })` registers a widget group served at
  `/api/interfaces/<groupId>`.
- `sendSubInterface((161 << 16) | 81, group)` mounts it in the Prayer tab slot.
- The custom interface runtime supports text, item icons, clickable rows, tabs, hidden
  components, scroll regions, server-driven text and widget actions.
- The four slots can be four custom clickable rows with item icons, name, level and active
  state. Swapping is a normal server state change and a text/icon refresh.
- Quest unlock filtering and pack selection are trivial.

Costs:

- It replaces the native book view (or must be opened as a sub-panel), so the player loses the
  cache prayer grid unless the interface reproduces it.
- `sendTabInterface(5, ...)` re-mounts group `541` (or `77`) and would override the custom mount.
  Use direct `sendSubInterface`, and re-mount when the tab is clicked if the client resets it.
- Quick prayers, reordering and unlock filtering need reimplementation if the custom interface
  is meant to be the whole tab.

For a small "four special slots" addition, a **panel** rather than a full tab is the pragmatic
version: mount a custom interface beside/over the book, or use an overlay with server-driven
state. The current `WidgetOverlay` client hooks can draw and add menu entries but cannot inject
left-clickable widgets, so a server-defined custom interface is the supported path.

#### Option D: Override group 541 with `customWidgets`

`GamemodeContentStore` accepts `customWidgets` entries, and `WidgetLoader.loadWidgetGroup` checks
`loadCustomWidgetGroup(groupId)` **before** the cache. A server plugin can therefore replace
group `541` at runtime.

This can carry extra containers and arbitrary layout, and the tab mounting code naturally opens
`541`. But it means rebuilding the entire book tree, its onLoad/script `547` behaviour, the
tooltip, the filter menu, the quick-prayer button and the active-state redraw. It is not a
drop-in append, and whether cache CS2 scripts run against a custom widget group needs a spike.
Treat this as a last resort unless a full custom Prayer tab is acceptable.

#### Option E: Client plugin overlay

Client plugins can draw over widgets and add right-click menu entries, but cannot add
left-clickable components or a new action op. This can show four status icons and offer
right-click actions, but it is not "four real prayer slots". It also cannot be shipped from a
server plugin ZIP; client plugins are compiled TypeScript.

### 5.4 Swapping mechanism

For any enum-driven book route, a slot is one enum entry (one item ID). To change the prayer in
that slot:

1. Pick the item ID for the chosen prayer variant.
2. Replace that enum entry via `enumOverrides` (or update the item definition if using a single
   mutable item per slot).
3. Force the book to rebuild (script `547`). This is the fragile part; verify the cheapest
   redraw trigger.

For a custom interface route, swapping is just a state change plus a widget refresh. That is a
strong argument for the custom-interface/panel design given the "swappable" requirement.

### 5.5 Recommendation

1. **If the feature must look and behave exactly like the native prayer grid**, do a cache/CS2
   change: add three containers, extend enum `4956`, add item definitions and active varbits,
   then server IDs/mapping. This is the only clean native append.
2. **If it only needs to be a special space with four swappable slots**, build a small
   server-defined custom interface/panel mounted in the Prayer tab, and keep the native book
   untouched. This is the least fragile and the only route that makes swapping cheap.
3. **Do not** rely on a plugin alone to add native buttons to `541`; the containers are not
   there.

---

## 6. Runtime extension mechanisms (reference)

These are the supported server-plugin paths for changing client content without a cache repack.

### 6.1 `sendContentData(source, datasets)`

`PacketSender.sendContentData(source, datasets)` sends a `GAMEMODE_DATA` payload. Datasets are
`{ key, rows }`. Relevant keys:

| Key | Effect |
| --- | --- |
| `enumOverrides` | Replace an enum wholesale. Read by CS2 enum ops before the cache via `getEnumOverride`. |
| `customDefinitions` | Replace the cache-editor's custom definition set. |
| `customDefinitionsAppend` | Append plugin definitions. |
| `customWidgets` | Define a loadable widget group by `groupId`; loaded before the cache group of the same ID. |
| `customInterfaces` | Declare behaviour for a server-defined interface (rows, text, clicks, layout). |
| `structOverrides` | Replace struct params. |
| `dbRowOverrides` | Replace DB row columns. |
| `customItems` | Client-side item registry. |
| `customModels`, `customAnimations`, `customSampledAnimations` | Assets. |

Existing senders: `Caledfwlch.plugin.js` (`enumOverrides`), `Settings.plugin.js`,
`SideChannels.plugin.js`, and the league relic/catalog plugins.

`enumOverrides` row shape (from `GamemodeContentStore.ts`):

```ts
{
    enumId: number,
    valueType?: "s",          // strings instead of ints
    defaultValue?: number | string,
    entries: Array<[number, number | string]>, // [key, value]
}
```

This replaces the enum's keys/values and `outputCount`. It can add entries, remove entries, or
reorder them. It does **not** create components.

`customWidgets` row shape:

```ts
{
    groupId: number,
    widgets: Array<{ uid: number, parentUid?: number, ... }>,
}
```

The group is stored in `dynamicWidgetGroups` and served by the custom interface runtime.

`customDefinitions` rows accept only `kind: "npc" | "loc" | "item"`, IDs `50000..65534`, an
optional `baseId`, and a `fields` object. Item fields can include `params` as an object, so a
plugin can author the `1751`/`1752`/`1753`/`1754`/`1755`/`1756`/`1757` params needed by prayer
enum entries. The server validates and applies these through `CacheDefinitions`.

### 6.2 Custom interfaces

`server/src/main/typescript/elvarg/game/interfaces/CustomInterfaceRegistry.ts`:

```ts
export type CustomInterfaceDefinition = {
    groupId: number;
    widgets: unknown[];
    lifecycle?: { persistOnWorldInteraction?: boolean; blocksGameplay?: boolean };
    [key: string]: unknown;
};
```

`api.registerCustomInterface(definition)` stores it and exposes it at
`/api/interfaces/<groupId>`. The client loads it through `CustomInterfaceRuntime` /
`WidgetLoader`.

The runtime supports:

- Text and item-icon rows.
- Clickable rows and tabs.
- Hidden components.
- Scroll regions.
- Server-driven text and state.
- Mounting via `sendSubInterface` and non-modal overlay panels (`overlay: true`, optional
  `dockBesideSidePanel`).

It does **not** provide the native prayer sprites as a first-class widget type; if exact prayer
icons are required, use item icons or sprites that the runtime can render.

### 6.3 What cannot be done at runtime

- `DefinitionArchives.plugin.js` / `ArchivedDefinitionRegistry` only supports
  `"npc" | "loc" | "obj" | "seq"`. No enums, widgets or varbits.
- The cache editor's `custom-definitions.json` document kind validation only ranges `loc`,
  `npc` and `item` IDs. No widgets, enums or varbits.
- `cc_create` requires an existing parent container. Extending an enum does not create one.
- There is no general client plugin hook to add widgets to a cache group or extend an enum at
  runtime.

---

## 7. Suggested implementation sequence

### Phase 0: spike (half a day)

- Verify `14826` redraws the Prayer tab live.
- Verify whether group `77` follows `14826`.
- Verify whether `14827` drives button glow.
- Verify whether a `customWidgets` group with `groupId: 541` renders and whether cache CS2
  scripts (`547`) run against it.
- Verify whether a custom interface mounted at `(161 << 16) | 81` survives tab clicks and can be
  re-mounted.

### Phase 1: core prayer plumbing

- Introduce a shared prayer count and size `Mobile.getPrayerActive()` from it.
- Add optional mask-based active state to `PrayerData` (or guard `configId === -1`).
- Make `deactivatePrayers`, `resetAll`, `processDrain`, `QuickPrayers` tolerate IDs beyond 29.
- Add `PrayerHandler` tests for extended IDs.

### Phase 2: Ruinous Powers

- Add 24 `PrayerData` entries.
- Add `RUINOUS_BY_CHILD` and book-aware `togglePrayer` (core or plugin interception).
- Sync `14826`, `14827`, `14828` on login and on every state change.
- Implement the 24 effects on existing hooks.
- Handle the "Ruinous powers" item and the Deadman unlock check.
- Add drain/conflicts and quick-prayer book awareness.
- Verify in-game with the agent MCP.

### Phase 3: four special slots

- Add four prayer IDs and unlock/slot attributes.
- Choose the UI route from section 5.3.
- Implement pack unlocking via `onPrayerDisabled` + quest completion.
- Implement swapping and refresh.
- Verify that login, death, drain-out and book switching keep state consistent.

### Phase 4: polish

- Tooltips, sounds, active glow, messages.
- Reorder/hide compatibility.
- Quick-prayer interaction.
- Documentation and tests.

---

## 8. Risks and gotchas

1. **Only one free normal container.** Child `38` is the only unused container in the normal
   book. Four native slots need three more components.
2. **Ruinous shares child IDs with normal prayers.** `9..32` mean different prayers per book.
   Any child-based toggle must check `14826`.
3. **Ruinous is mask-based.** It has no per-prayer varbits. Sending `14827` as `1`/`0` per
   prayer would corrupt the mask. Use a mask descriptor or plugin-side mask updates.
4. **Normal quick-prayer mask is 29 bits.** IDs `30+` do not fit. Ruinous uses `14828`.
5. **`PrayerData.values()` is a hand-written generator.** Adding to `prayerData` does not add to
   quick prayers.
6. **`PRAYER_BY_CHILD` is not the enum order.** It maps the client's layout order to server IDs.
   Don't assume `child - 9 === prayerId`.
7. **Enum entries are item IDs, not components.** Extending an enum requires matching item
   definitions with params, and the `1751` container must exist.
8. **`cc_create` throws on a missing parent.** A bad `1751` will break the whole book build.
9. **`sendTabInterface(5, ...)` hardcodes group `541`/`77`.** A custom mount must use
   `sendSubInterface((161 << 16) | 81, group)` and survive later tab remounts.
10. **`customWidgets` overrides the cache group.** If group `541` is overridden, the entire book
    UI and its script behaviour are your responsibility.
11. **Swapping is a redraw problem for native buttons.** Custom interfaces can redraw a slot
    cheaply; enum-driven books need a rebuild.
12. **Generated data rules.** Do not hand-edit generated JSON or cache dumps. Fix the dumper or
    source and regenerate.

---

## 9. Test plan

### Ruinous Powers

- Log in with the book locked: `14826 = 0`, normal book renders, Ruinous clicks do nothing.
- Use the book item: `14826 = 1`, 24 Ruinous buttons render with correct icons/names/levels.
- Activate each Ruinous prayer: correct varbit/mask bit, sound, drain, effect.
- Toggle back to normal: normal book restores its own active state; `14827` remains correct.
- Quick prayers: selecting Ruinous prayers sets `14828`, activating the orb enables the set,
  deactivating clears it.
- Death/reset/drain-out clears `14827` and all effects.
- Switching books in combat behaves as decided.
- Login after relog preserves book and quick-prayer state.

### Four special slots

- Quest completion unlocks the pack; slots appear/enable.
- Each slot accepts only its pack's prayer.
- Swapping updates name, icon, level, description and effect.
- Activation/deactivation sets the correct active state and drain.
- Death/reset/drain-out clears the slots' active state.
- Login preserves assignments and unlocks.
- Quick prayers either ignore the custom slots or include them consistently.
- Native book still renders/reorders correctly (no container collisions).

---

## 10. Reproducing the cache facts

All probes were temporary and were deleted. To reproduce:

```powershell
cd server
npx ts-node --transpile-only scripts/dump-cs2.ts 547
npx ts-node --transpile-only scripts/dump-cs2.ts 463
npx ts-node --transpile-only scripts/dump-cs2.ts 7823
npx ts-node --transpile-only scripts/dump-cs2.ts 10190
```

For enum and varbit data, run a temporary script against `CacheDefinitions`:

```ts
await CachePipeline.initialize(path.resolve(__dirname, ".."));
for (const [key, itemId] of CacheDefinitions.getEnumValues(4959)) {
    const p = CacheDefinitions.getItem(Number(itemId))?.params;
    console.log(key, itemId, p?.get(1751), p?.get(1752), p?.get(1753), p?.get(1754));
}
```

Useful dumpers:

- `server/scripts/dump-cs2.ts` - CS2 scripts.
- `server/scripts/dump-widget.ts` - interface group children.
- `CacheDefinitions.getVarbit`, `getVarbitNames`, `getEnumValues`, `getItem`.

---

## 11. File map

### Server

| Path | Relevance |
| --- | --- |
| `server/src/main/typescript/elvarg/game/content/PrayerHandler.ts` | Prayer IDs, `PrayerData`, activation, conflicts, drain, `PRAYER_BY_CHILD`, Zeal/upgrades |
| `server/src/main/typescript/elvarg/game/content/QuickPrayers.ts` | Quick-prayer values, masks, setup interface, widget actions |
| `server/src/main/typescript/elvarg/game/entity/impl/Mobile.ts` | `prayerActive` array |
| `server/src/main/typescript/elvarg/net/NetworkBuilder.ts` | `541` widget routing and login sync |
| `server/src/main/typescript/elvarg/net/packet/PacketSender.ts` | `sendTabInterface`, `sendSubInterface`, `sendVarbit`, `sendContentData` |
| `server/src/main/typescript/elvarg/game/interfaces/CustomInterfaceRegistry.ts` | Custom interface registration and `/api/interfaces/<groupId>` |
| `server/src/main/typescript/elvarg/plugins/PluginTypes.ts` | Prayer/combat/interface hooks and exposed core classes |
| `server/plugins/skills/PrayerUnlocks.plugin.js` | Scroll/quest unlock pattern, varbit sync, `onPrayerDisabled` |
| `server/plugins/world/DefinitionArchives.plugin.js` | Archived definitions; only npc/loc/obj/seq |
| `server/docs/leagues.md` | Notes the missing Ruinous server support |

### Client

| Path | Relevance |
| --- | --- |
| `client/common/gamemode/GamemodeContentStore.ts` | `enumOverrides`, `customWidgets`, `customInterfaces`, `customDefinitions`, `getEnumOverride`, `setCustomInterface` |
| `client/widgets/WidgetLoader.ts` | Custom widget group loaded before the cache |
| `client/rs/cs2/handlers/WidgetOps.ts` | `CC_CREATE`/`CC_CREATECHILD` parent requirement and detached dynamic widgets |
| `client/rs/cs2/handlers/ConfigOps.ts` | `oc_param` and enum/config ops |
| `client/game/plugins/tabreorder/PrayerPlugin.ts` | Prayer book rendering, `PRAYERBOOK` varbit, per-book reorder state |
| `client/game/plugins/tabreorder/tabReorder.ts` | Arbitrary enum indexing |
| `client/widgets/custom/CustomInterfaceRuntime.ts` | Custom interface runtime, widgets, clicks, overlays, mounts |

---

## 12. Open decisions

1. Is Ruinous Powers meant to be available on every world, or only a Deadman/game-mode world?
2. Should the four special slots appear in the **normal** book, the **Ruinous** book, or a
   separate panel?
3. Does "pack of four" mean each quest unlocks one prayer for each slot, or one quest unlocks a
   set of four and the player assigns them freely?
4. Are the special prayers allowed in quick prayers?
5. Should swapping be allowed in combat?
6. Is exact native prayer-book appearance required, or is a custom panel acceptable?
7. Should Ruinous use the live OSRS conflict rules, or a simplified custom ruleset?

The answers determine whether the next step is a cache/CS2 change (native), a custom interface
(swappable, plugin-only), or the Ruinous spare-container fallback.
