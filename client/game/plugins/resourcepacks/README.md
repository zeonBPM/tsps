# Resource Packs

Browser port of the RuneLite **Resource Packs** plugin 2.1.3
(<https://runelite.net/plugin-hub/show/resource-packs>, source:
<https://github.com/melkypie/resource-packs>, BSD-2-Clause, see `LICENSE`).

It applies a resource pack's sprites (tabs, skills, prayers, spells, buttons, other icons)
and its widget colour / opacity / type overrides to this client.

## How it works here

- **Packs are loaded from URLs.** The client has no local filesystem access, so the three
  "Resource pack path" settings accept a `raw.githubusercontent.com` URL or a GitHub
  `tree`/`blob` URL (converted to the matching raw URL). Pack files read from that base:
  `vars.toml`, `overrides.toml` (or legacy `color.properties` with upstream's
  `backwards-map.properties`), `chat_colors.toml`, `files.txt`, and sprite PNGs.
- **Hub packs** are listed in the plugin's side panel from the upstream manifest
  (`melkypie/resource-packs` branch `github-actions`, `manifest.js`). Selecting a pack stores
  its manifest entry and commit; pack files load from `raw.githubusercontent.com` at that commit.
- **Sprite file lists:** GitHub raw URLs use the GitHub tree API (cached in local storage) to
  find the pack's `.png` files. For other URL bases, add a `files.txt` at the pack root with one
  relative path per line (for example `tab/combat.png`).
- **Config keys, sections and defaults** match upstream `ResourcePacksConfig.java` (group
  `resourcepacks`), including hidden keys.
- **Interface sources and variables** come from the bundled upstream
  `resources/overrides/overrides.toml`, `vars.toml` and generated interface/child IDs;
  pack `vars.toml` overrides defaults, and quoted `"${var}"` placeholders resolve as upstream.
- **Sprite overrides** use the generated upstream `SpriteOverride.java` mapping (2091 entries)
  and `SpriteOverrides` API. Missing skill glow sprites are derived from the base skill sprite
  with upstream's screen-glow formula. `allowSpellsPrayers` skips spell/prayer folders.
- **Widget overrides** port `WidgetPropertiesOverride` (`interface`, `scripts`, `children`,
  `dynamicChildren`, `dynamicChildren=true`, colour, opacity, type/newType, varbits,
  `explicit`, `skip`, array-of-table sources) and apply on startup and script completion.

## Not implemented (differences from upstream)

- Local filesystem directories for packs; URL-only.
- Downloading and extracting pack archives into a local repository; hub packs are read directly
  from their raw commit files. The hub panel lists/searches packs but has no favourites or
  creator-side pack upload.
- Chat colours (`chat_colors.toml` / RuneLite chat recolour config).
- Overlay background colour override (`allowOverlayColor`).
- Login screen overrides (`allowLoginScreen`), gameframe override, cross sprites
  (`allowCrossSprites`), Interface Styles prompts/warnings, and the widget dimension tracker.
- Experimental "Color current pack" dyeing (`allowColorPack`, `colorPack`, `colorPackOverlay`);
  the config keys exist but do not dye images.
- Widget overrides with `activeWidget=true` (the client has no `getScriptActiveWidget`).
- Creator tools / developer tools.
- The side-panel show/hide button (`hideSidePanelButton`); the panel is reached through the
  normal plugin settings panel.

## Files

- `ResourcePacksConfig.ts` – upstream config group, sections, keys and defaults.
- `Toml.ts`, `VarResolver.ts`, `PackReader.ts` – TOML subset reader, variable resolution,
  URL normalization, pack loading and legacy `color.properties` fallback.
- `WidgetOverrides.ts` – widget override parser/applier/reset.
- `SpriteOverrides.ts`, `PackVars.ts`, `BackwardsMap.ts`, `DefaultSources.ts`, `DefaultVars.ts` –
  generated data from upstream 2.1.3 and RuneLite gameval constants.
- `ResourcePacksPlugin.ts`, `ResourcePacksPanel.tsx` – plugin, sprite loading and side panel.

## Test

From `client/`:

```sh
node scripts/run-tests.mjs resource-packs
```
