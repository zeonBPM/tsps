# Bronzeman Unleashed (TSPS port)

Ported from [elertan/bronzeman-unleashed](https://github.com/elertan/bronzeman-unleashed) at
commit `d12b9bb876622fd2340acb4a85f80c17a46bbd65`.

Bronzeman mode is Ironman without the chores: items are unlocked as you obtain them, and the
plugin can restrict trading, ground item pickups, POH access, party balloons and existing-bank
withdrawals for a counted existing account.

## What works in this port

- Local solo mode only. The account is keyed by the logged-in player name in local storage.
- Setup for a new account or an existing account (starting bank items counted and locked).
- Unlock detection from inventory, worn equipment and bank (bank is not an unlock source while
  existing-account item locking is active).
- Exclusion list, placeholder skip, noted-to-base canonicalisation, clue scroll / challenge
  scroll / key / black mask name mapping, and auto-unlocked coins, bond and platinum token.
- Tradeable-only rule, manual unlocks with notes, item removal from the Unlocks list.
- Unlock toast overlay (open/close animation, item image, drop source) and unlock/restriction
  chat messages.
- Restrictions: trade with / accept trade, ground item Take and Cast, friend's house / enter
  house, party balloon Burst, and existing-bank withdraw limits.
- Settings panel with setup, game rules, manual unlock and unlocked item list.

## Differences from upstream RuneLite plugin

- **No Firebase or group play.** Group members, shared unlocks, live sync, party join by
  password, group chat icons and notifications are not implemented.
- **No Swing sidebar or item search/filter UI.** The plugin hub settings panel replaces the
  upstream setup and unlocks panels.
- **No custom chat mod icons.** `useItemIconsInChat`, `useBronzemanIconOnNames` and
  `useBronzemanIconOnMessages` settings exist, but the icons are not drawn.
- **Not implemented:** shop unlock indicator, GE search result dimming, bank padlock and usable
  amount drawing, collection log overlay suppression, pet drop and valuable loot notifications,
  achievement diary notifications, PvP loot restriction, minigame/instance detection for
  hide-in-minigame settings, POH board per-row house owner lookup (only self-named entry is
  allowed), Withdraw-X amount prompt limiting (Withdraw-X is blocked on locked stacks), bank
  incinerator lowering locked counts, and ensouled head item mapping.
- **Existing-account count** does not check for active GE offers (TSPS has no GE offer API).

## Licence

BSD-2-Clause. Copyright (c) 2021, Elertan. See `LICENSE`.
