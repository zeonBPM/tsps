import assert from "node:assert/strict";
import { test } from "node:test";
import { setCustomInterface } from "../common/gamemode/GamemodeContentStore";
import { PluginMessage } from "../runelite/api/events";
import { DiabloItemsPlugin } from "../game/plugins/diabloitems/DiabloItemsPlugin";
import { loadGameframePaneRedirect, MAIN_MODAL_CHILD } from "../game/widgets/gameframePanes";
import { processWidgetScrollWheelInput } from "../game/widgets/input/widgetScrollWheelInput";
import { createCacheVm } from "../scripts/cache/cs2-sweep";
import { CustomInterfaceRuntime } from "../widgets/custom/CustomInterfaceRuntime";
import { prepareViewportFittedRoots } from "../widgets/layout/fitWidgetToBounds";
import { collectInputWidgetsAtPoint } from "../game/widgets/interaction/widgetClickProbe";
import { getRootRenderTransform } from "../widgets/menu/utils";
import type { WidgetManager } from "../widgets/WidgetManager";
import { EQUIPMENT, INDEXED_BOOK, TOPLEVEL, TOPLEVEL_OSRS_STRETCH, TOPLEVEL_PRE_EOC } from "../runelite/api/gameval/InterfaceID";

const workshop = require("../../server/plugins/items/diabloitems/Layout.DiabloItems");
const bookPanel = require("../../server/plugins/items/diabloitems/BookPanel.DiabloItems");
const setDetails = require("../../server/plugins/items/diabloitems/SetDetails.DiabloItems")._test;
const transform = { scaleX: 1, scaleY: 1, offsetX: 0, offsetY: 0 };

test("short resizable gameframes fit the affix modals with native and nested input", async () => {
    const { cache, vm } = createCacheVm();
    const manager: WidgetManager = vm.context.widgetManager;
    const plugin = new DiabloItemsPlugin({ widgetManager: manager, gameState: 30 } as any);
    assert.equal(setCustomInterface(workshop.buildInterface()), true);
    assert.equal(setCustomInterface(bookPanel.definition), true);
    assert.equal(setCustomInterface(setDetails.buildInterface()), true);
    const custom = new CustomInterfaceRuntime({
        widgetManager: manager, getCacheSystem: () => cache, fetchContent: async () => ({}),
        runWidgetScopedClientScript: (_uid, id, args) => vm.run(vm.context.loadScript(id), args, []),
    });
    await plugin.start();
    const fitted = () => {
        plugin.updateWidgetLayout();
        return prepareViewportFittedRoots(manager, transform);
    };
    const open = (group: number) => {
        const child = loadGameframePaneRedirect(vm.context.enumTypeLoader, manager.rootInterface)?.get(MAIN_MODAL_CHILD);
        assert.ok(child !== undefined && child >= 0);
        manager.openSubInterface((manager.rootInterface << 16) | child, group, 0);
    };
    const widget = (group: number, child: number) => manager.getWidgetByUid((group << 16) | child)!;
    const assertFitted = (group: number) => {
        const roots = fitted();
        assert.equal(roots.length, 1);
        const [root] = roots;
        assert.equal(root.groupId, group);
        assert.equal(manager.getInputRoots().at(-1), root);
        const scaled = getRootRenderTransform(root);
        assert.ok(scaled.scaleY < 1 && scaled.scaleY > 0);
        assert.equal(scaled.scaleX, scaled.scaleY);
        const top = Math.round(root.y * scaled.scaleY + scaled.offsetY);
        const bottom = Math.round((root.y + root.height) * scaled.scaleY + scaled.offsetY);
        assert.ok(top >= 0 && bottom <= manager.canvasHeight);
        return { root, scaled };
    };
    const inputAt = (group: number, x: number, y: number) => {
        const { root, scaled } = assertFitted(group);
        const mx = Math.round((root.x + x) * scaled.scaleX + scaled.offsetX);
        const my = Math.round((root.y + y) * scaled.scaleY + scaled.offsetY);
        return { mx, my, hits: collectInputWidgetsAtPoint(manager, mx, my) };
    };
    const click = (group: number, x: number, y: number) => inputAt(group, x, y).hits.map(hit => hit.uid);

    try {
        manager.resize(800, 280);
        manager.setRootInterface(TOPLEVEL_OSRS_STRETCH);
        open(INDEXED_BOOK);
        widget(INDEXED_BOOK, 6).text = "The Enchanter's Fieldbook";
        assert.deepEqual(fitted(), [], "the companion stays inactive before a Diablo server snapshot");
        plugin.onPluginMessage(new PluginMessage("diablo-items", { scope: "inventory", reset: true, entries: [] }));
        assertFitted(INDEXED_BOOK);

        for (const frame of [TOPLEVEL_OSRS_STRETCH, TOPLEVEL_PRE_EOC]) {
            manager.resize(800, 600);
            manager.setRootInterface(frame);
            open(workshop.GROUP_ID);
            assert.deepEqual(fitted(), [], "full-size workshop stays inside the native modal");
            manager.resize(800, 280);
            assert.ok(click(workshop.GROUP_ID, 444, 290).includes(workshop.uid(workshop.C.CLEAR)),
                "the workshop's bottom-row actions stay clickable");

            open(INDEXED_BOOK);
            widget(INDEXED_BOOK, 6).text = "The Enchanter's Fieldbook";
            manager.openSubInterface(bookPanel.MOUNT, bookPanel.GROUP, 0);
            const page = widget(INDEXED_BOOK, 60);
            const view = widget(bookPanel.GROUP, bookPanel.C.view);
            widget(bookPanel.GROUP, bookPanel.C.height).text = "420";
            assert.equal(custom.onInterfaceOpened(bookPanel.GROUP), true);
            const pointer = inputAt(INDEXED_BOOK, page.x + 14, page.y + view.y + 12);
            assert.ok(pointer.hits.includes(view), "the nested scrollable effects page uses the book's transform");
            processWidgetScrollWheelInput({
                getCs2Vm: () => vm,
                executeScriptListener: (widget, args, event) => vm.runScriptEvent({ ...event, widget, args }),
            } as Parameters<typeof processWidgetScrollWheelInput>[0], {
                ...pointer, input: { wheelDeltaY: 1, clearWheel() {} },
            } as Parameters<typeof processWidgetScrollWheelInput>[1], manager, {
                isDraggingWidget: false,
            } as Parameters<typeof processWidgetScrollWheelInput>[3]);
            assert.ok(view.scrollY > 0, "wheel input scrolls the nested Fieldbook effects while scaled");
            custom.onInterfaceClosed(bookPanel.GROUP);
            const index = widget(INDEXED_BOOK, 9);
            assert.ok(click(INDEXED_BOOK, index.x + 4, index.y + 4).includes(index.uid),
                "native Index remains clickable");
            manager.resize(800, 600);
            assert.deepEqual(fitted(), [], "growing a window restores the native book placement");

            manager.resize(800, 280);
            widget(INDEXED_BOOK, 6).text = "Atlax's Diary";
            assert.deepEqual(fitted(), [], "other indexed books do not inherit the Fieldbook fit");
            assert.equal(widget(INDEXED_BOOK, 0).__renderSeparately, false);

            open(EQUIPMENT);
            plugin.state.update({ scope: "equipment", reset: true, entries: [], equipmentEffects: ["+1 accuracy"] });
            assertFitted(EQUIPMENT);
            plugin.state.update({ scope: "equipment", reset: true, entries: [] });
            assert.deepEqual(fitted(), [], "ordinary equipment stats keep the native placement");

            manager.openSubInterface((frame << 16) | 18, setDetails.GROUP, 1);
            const setView = widget(setDetails.GROUP, setDetails.C.view);
            vm.run(vm.context.loadScript(227), [setDetails.uid(setDetails.C.frame), "Set details"], []);
            vm.run(vm.context.loadScript(7631), [700, setDetails.uid(setDetails.C.bar), setView.uid], []);
            const setPointer = inputAt(setDetails.GROUP, setView.x + 12, setView.y + 12);
            assert.ok(setPointer.hits.includes(setView));
            processWidgetScrollWheelInput({
                getCs2Vm: () => vm,
                executeScriptListener: (widget, args, event) => vm.runScriptEvent({ ...event, widget, args }),
            } as Parameters<typeof processWidgetScrollWheelInput>[0], {
                ...setPointer, input: { wheelDeltaY: 1, clearWheel() {} },
            } as Parameters<typeof processWidgetScrollWheelInput>[1], manager, { isDraggingWidget: false } as
                Parameters<typeof processWidgetScrollWheelInput>[3]);
            assert.ok(setView.scrollY > 0, "wheel input scrolls the fitted set bonus and piece list");
            const close = widget(setDetails.GROUP, setDetails.C.close);
            assert.ok(click(setDetails.GROUP, close.x + 10, close.y + 10).includes(close.uid),
                "the visible stock X retains its close hitbox");
            manager.closeSubInterface((frame << 16) | 18);
        }
        manager.resize(765, 503);
        manager.setRootInterface(TOPLEVEL);
        open(workshop.GROUP_ID);
        assert.deepEqual(fitted(), [], "fixed mode keeps its original placement");

        manager.resize(800, 280);
        manager.setRootInterface(TOPLEVEL_OSRS_STRETCH);
        open(INDEXED_BOOK);
        widget(INDEXED_BOOK, 6).text = "The Enchanter's Fieldbook";
        assertFitted(INDEXED_BOOK);
    } finally {
        await plugin.stop();
    }
    assert.deepEqual(prepareViewportFittedRoots(manager, transform), [], "unloading the plugin clears active fitted cache modals");
});
