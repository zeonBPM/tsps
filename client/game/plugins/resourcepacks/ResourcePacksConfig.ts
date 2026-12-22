/*
 * Ported from Resource Packs 2.1.3 ResourcePacksConfig.java (BSD-2-Clause).
 * Copyright (c) 2026, Ron Young <https://github.com/raiyni>
 * See LICENSE in this directory.
 */
import { ConfigGroup, ConfigItem, ConfigSection } from "@runelite/client/config/ConfigItem";

export enum ResourcePack {
    FIRST = "FIRST",
    SECOND = "SECOND",
    THIRD = "THIRD",
    HUB = "HUB",
}

const SECTION_PATHS = ConfigSection({
    name: "Resource pack paths",
    position: 3,
});
const SECTION_OVERRIDES = ConfigSection({
    name: "Configurable Overrides",
    position: 8,
});
const SECTION_EXPERIMENTAL = ConfigSection({
    name: "Experimental options",
    position: 9,
    closedByDefault: true,
});

/** Upstream ResourcePacksConfig: group, sections, keys and defaults. */
export const ResourcePacksConfig = ConfigGroup(
    "resourcepacks",
    {
        resourcePack: ConfigItem<ResourcePack>({
            name: "Use resource pack",
            description: "Select which resource pack you want to use",
            position: 1,
            enum: ResourcePack,
            default: ResourcePack.FIRST,
        }),
        resourcePackPath: ConfigItem({
            keyName: "resourcePackPath",
            name: "Resource pack path 1",
            description:
                "URL to the first resource pack (raw GitHub URL or GitHub tree URL, without the ending /)",
            position: 2,
            section: SECTION_PATHS.name,
            default: "",
        }),
        resourcePack2Path: ConfigItem({
            keyName: "resourcePack2Path",
            name: "Resource pack path 2",
            description:
                "URL to the second resource pack (raw GitHub URL or GitHub tree URL, without the ending /)",
            position: 3,
            section: SECTION_PATHS.name,
            default: "",
        }),
        resourcePack3Path: ConfigItem({
            keyName: "resourcePack3Path",
            name: "Resource pack path 3",
            description:
                "URL to the third resource pack (raw GitHub URL or GitHub tree URL, without the ending /)",
            position: 4,
            section: SECTION_PATHS.name,
            default: "",
        }),
        hideSidePanelButton: ConfigItem({
            keyName: "hideSidePanelButton",
            name: "Hide side panel button",
            description:
                "Allows you to hide the side panel button to reduce clutter when not changing packs frequently",
            section: SECTION_OVERRIDES.name,
            position: -5,
            default: false,
        }),
        allowLoginScreen: ConfigItem({
            keyName: "allowLoginScreen",
            name: "Allow login screen to be changed",
            description: "Gives permissions for resource packs to change your login screen",
            section: SECTION_OVERRIDES.name,
            default: true,
        }),
        allowOverlayColor: ConfigItem({
            keyName: "allowOverlayColor",
            name: "Allow overlay color to be changed",
            description: "Gives permissions for resource packs to change your overlays color",
            section: SECTION_OVERRIDES.name,
            default: true,
        }),
        allowSpellsPrayers: ConfigItem({
            keyName: "allowSpellsPrayers",
            name: "Allow spells/prayers to be changed",
            description: "Gives permissions for resource packs to change your spells and prayers icons",
            section: SECTION_OVERRIDES.name,
            default: true,
        }),
        allowCrossSprites: ConfigItem({
            keyName: "allowCrossSprites",
            name: "Allow mouse click sprite to be changed",
            description:
                "Allows the cross/mouse click sprites to be changed (This won't work if you have cross sprites enabled in Interface styles)",
            section: SECTION_OVERRIDES.name,
            default: true,
        }),
        allowChatColor: ConfigItem({
            keyName: "allowChatColor",
            name: "Allow chat colors to be changed",
            description: "Gives permissions for resource packs to change your chat colors",
            section: SECTION_OVERRIDES.name,
            default: false,
        }),
        disableInterfaceStylesPrompt: ConfigItem({
            keyName: "disableInterfaceStylesPrompt",
            name: "Don't change Interface Styles gameframe option",
            description:
                "Turning this option on will disable resource packs changing the Interface Styles gameframe option to default",
            position: 10,
            section: SECTION_OVERRIDES.name,
            default: false,
        }),
        displayWarnings: ConfigItem({
            keyName: "displayWarnings",
            name: "Display Warnings",
            description:
                "Display warnings when changing a setting in Runelite that would conflict/be blocked with resource packs",
            position: -2,
            section: SECTION_OVERRIDES.name,
            default: true,
        }),
        allowColorPack: ConfigItem({
            keyName: "allowColorPack",
            name: "Enables color current pack option",
            description: "This option must be on for Color current pack option to work",
            position: 11,
            section: SECTION_EXPERIMENTAL.name,
            default: false,
        }),
        colorPack: ConfigItem<number>({
            keyName: "colorPack",
            name: "Color current pack",
            description: "Allows you to apply a color overlay over the currently selected resource pack",
            position: 12,
            section: SECTION_EXPERIMENTAL.name,
            color: true,
            alpha: true,
            default: 0x00000000,
        }),
        colorPackOverlay: ConfigItem({
            keyName: "colorPackOverlay",
            name: "Allows color current pack to change overlays",
            description:
                "This option will only work if color current pack is enabled and a color is assigned",
            position: 13,
            section: SECTION_EXPERIMENTAL.name,
            default: true,
        }),
        hubPacks: ConfigItem({
            keyName: "hubPacks",
            name: "",
            description: "",
            hidden: true,
            default: "",
        }),
        selectedHubPack: ConfigItem({
            keyName: "selectedHubPack",
            name: "Selected pack in hub",
            description: "Internal name of the selected pack from the hub",
            hidden: true,
            default: "",
        }),
        originalOverlayColor: ConfigItem({
            keyName: "originalOverlayColor",
            name: "",
            description: "",
            hidden: true,
            default: "",
        }),
        developerTools: ConfigItem({
            keyName: "developerTools",
            name: "Enable Creator Tools",
            description: "Enables tools that help pack creators",
            position: 99,
            section: SECTION_EXPERIMENTAL.name,
            default: false,
        }),
    },
    {
        sections: {
            [SECTION_PATHS.name]: SECTION_PATHS,
            [SECTION_OVERRIDES.name]: SECTION_OVERRIDES,
            [SECTION_EXPERIMENTAL.name]: SECTION_EXPERIMENTAL,
        },
    },
);
