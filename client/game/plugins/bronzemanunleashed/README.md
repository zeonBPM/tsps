# Bronzeman Unleashed (TSPS port)

Ported from [elertan/bronzeman-unleashed](https://github.com/elertan/bronzeman-unleashed) at
commit `d12b9bb876622fd2340acb4a85f80c17a46bbd65`.

Bronzeman mode is Ironman without the chores: items are unlocked as you obtain them, and the
plugin can restrict trading, ground item pickups, POH access, party balloons, PvP loot keys and
existing-bank withdrawals for a counted existing account.

## What works in this port

- Local solo mode only. The account is keyed by the logged-in player name in local storage.
- Setup for a new account or an existing account (starting bank items counted and locked).
- Unlock detection from inventory, worn equipment and bank (bank is not an unlock source while
  existing-account item locking is active), plus collection log script unlocks.
- Exclusion list, placeholder skip, noted-to-base and ensouled-head canonicalisation, clue
  scroll / challenge scroll / key / black mask name mapping, and auto-unlocked coins, bond and
  platinum token.
- Tradeable-only rule, manual unlocks with notes, item removal from the Unlocks list.
- Unlock toast overlay (open/close animation, item image, drop source), suppression when the
  collection log message announced the same item, and hide-in-minigame/instance behaviour.
- Unlock/restriction chat messages, item icons in chat, Bronzeman icon on plugin messages and a
  Bronzeman icon on the player's own chatbox name/input.
- Restrictions: trade with / accept trade, ground item Take and Cast, POH friend's house / enter
  house (with POH board per-row owner lookup), party balloon Burst, PvP loot-key take/bank and
  withdraw buttons, and existing-bank withdraw limits with a limited Withdraw-X amount prompt.
- Bank item fade for fully locked stacks, bank padlock and usable-amount overlays, bank
  incinerator lowering locked counts, shop unlock checkmarks, and GE search result dimming.
- Settings panel with setup, game rules, manual unlock and unlocked item list.

## Differences from upstream RuneLite plugin

- **No Firebase or group play.** Group members, shared unlocks, live sync, party join by
  password, group chat icons and notifications are not implemented.
- **Group-only notifications are not implemented:** pet drop, valuable loot, level-up, quest,
  combat task and achievement diary notifications. These features target group members.
- **No Swing sidebar or item search/filter UI.** The plugin hub settings panel replaces the
  upstream setup and unlocks panels.
- **No bank padlock tooltip.** The padlock icon and usable amount draw over the bank item, but
  the hover tooltip is not ported.
- **PvP loot key UI blocking is ported, but ground PvP loot marking is not.** TSPS has no
  ground-item ownership updates from actor death or player loot events, so items dropped by
  other players in PvP are not marked as PvP loot on the ground.
- **No friends-house chatbox "Enter name:" blocker.** The POH menu entries and the "Continue"
  option to go to a friend's house are blocked instead.
- **No world type, hardcore or seasonal detection.** Unlock handling is the same on every world.
- **Collection log extra reward containers are not unlock sources.** The local client only posts
  container changes for inventory, worn equipment and bank.
- **Existing-account count** does not check for active GE offers (TSPS has no GE offer API).
- **Minigame/instance detection** uses the varbits and map regions available locally (LMS, CoX,
  ToB, Barbarian Assault, Inferno, Gauntlet, ToA, Fight Caves); other instances rely on the
  local client's instance state.

## Licence

BSD-2-Clause. Copyright (c) 2021, Elertan. See `LICENSE`.
