import { BANKMAIN, BANKSIDE, EQUIPMENT, INVENTORY, TRADEMAIN, TRADESIDE, WORNITEMS } from "@runelite/api/gameval/InterfaceID";

export type AffixScope = "inventory" | "equipment" | "bank" | "trade-own" | "trade-other";
export type SetPieceRef = { setId: string; pieceId: string };
export type SetDefinition = {
    id: string;
    name: string;
    pieces: { id: string; name: string; slot: string; lines?: string[] }[];
    bonuses: { pieces: number; lines: string[] }[];
};
type SetProgress = { id: string; worn: string[]; lines: string[] };
type EquipmentSnapshot = { progress: Map<string, SetProgress>; effects: string[] };
export type AffixEntry = { slot: number; itemId: number; text: string; color?: number; category?: string; setPiece?: SetPieceRef };
type Entry = AffixEntry;
const SCOPES: AffixScope[] = ["inventory", "equipment", "bank", "trade-own", "trade-other"];
const EQUIPMENT_SLOTS = [0, 1, 2, 3, 4, 5, 7, 9, 10, 12, 13];
// Cache wornitems, equipment and bankmain icons, as EquipPacketListener resolves them.
const WORN_FIRST = new Map([[WORNITEMS, 15], [EQUIPMENT, 10], [BANKMAIN, 68]]);
// Cache trademain:25 is our offer grid, trademain:28 is the other player's.
const TRADE_OWN_GRID = 25;
const TRADE_OTHER_GRID = 28;
const BANK_ITEMS = 12;
const BANKSIDE_ITEMS = 3;
type MoveScope = "inventory" | "bank";
type SlotMove = { from: number; to: number; insert: boolean };
const SLOT_COUNTS = { inventory: 28, bank: 1410 };
const isText = (value: unknown): value is string => typeof value === "string" && value.length <= 2000;
const isTextList = (value: unknown, max: number): value is string[] =>
    Array.isArray(value) && value.length <= max && value.every(isText);

function isSetDefinition(value: unknown): value is SetDefinition {
    const set = value as SetDefinition | undefined;
    return !!set && isText(set.id) && isText(set.name)
        && Array.isArray(set.pieces) && set.pieces.length <= 13
        && set.pieces.every(piece => piece && isText(piece.id) && isText(piece.name) && isText(piece.slot)
            && (piece.lines === undefined || isTextList(piece.lines, 5)))
        && Array.isArray(set.bonuses) && set.bonuses.length <= 13
        && set.bonuses.every(bonus => bonus && Number.isInteger(bonus.pieces) && isTextList(bonus.lines, 30));
}

/** Match a rendered item to its container slot, never to its base id alone. */
export function affixSlot(widget: { groupId?: number; uid: number; parentUid?: number; childIndex?: number; jsListeners?: { onDragComplete?: unknown } }): { scope: AffixScope; slot: number } | undefined {
    const group = widget.groupId ?? (widget.uid >>> 16);
    const child = widget.childIndex ?? -1;
    const component = child >= 0 ? (widget.parentUid ?? widget.uid) & 0xffff : widget.uid & 0xffff;
    const first = WORN_FIRST.get(group);
    if (first !== undefined && EQUIPMENT_SLOTS[component - first] !== undefined) {
        return { scope: "equipment", slot: EQUIPMENT_SLOTS[component - first] };
    }
    if (child < 0) return undefined;
    if (group === INVENTORY || group === BANKSIDE && component === BANKSIDE_ITEMS || group === TRADESIDE) return { scope: "inventory", slot: child };
    // Bank Tags layouts can combine multiple base-ID copies in one synthetic icon.
    if (group === BANKMAIN && component === BANK_ITEMS && !widget.jsListeners?.onDragComplete) return { scope: "bank", slot: child };
    if (group === TRADEMAIN && component === TRADE_OWN_GRID) return { scope: "trade-own", slot: child };
    if (group === TRADEMAIN && component === TRADE_OTHER_GRID) return { scope: "trade-other", slot: child };
    return undefined;
}

export class ItemAffixState {
    private readonly scopes = new Map<AffixScope, Map<number, Entry>>();
    private readonly incomingScopes = new Map<AffixScope, Map<number, Entry>>();
    private readonly moves: Record<MoveScope, SlotMove[]> = { inventory: [], bank: [] };
    private bankSnapshot?: Map<number, Entry>;
    private readonly sets = new Map<string, SetDefinition>();
    private progress = new Map<string, SetProgress>();
    private incomingEquipment?: EquipmentSnapshot;
    equipmentEffects: string[] = [];
    private serverAvailable = false;

    get available(): boolean {
        return this.serverAvailable;
    }

    clear(): void {
        this.scopes.clear();
        this.incomingScopes.clear();
        this.moves.inventory.length = 0;
        this.moves.bank.length = 0;
        this.bankSnapshot = undefined;
        this.sets.clear();
        this.progress.clear();
        this.incomingEquipment = undefined;
        this.equipmentEffects = [];
        this.serverAvailable = false;
    }

    predictMove(scope: MoveScope, from: number, to: number, insert = false): void {
        if (from !== to && [from, to].every(slot => Number.isInteger(slot) && slot >= 0 && slot < SLOT_COUNTS[scope])) {
            this.moves[scope].push({ from, to, insert });
        }
    }

    update(data: Record<string, unknown>): boolean {
        if (isSetDefinition(data.set)) {
            this.sets.set(data.set.id, data.set);
            return true;
        }
        if (!SCOPES.includes(data.scope as AffixScope) || !Array.isArray(data.entries) || data.entries.length > 10) return false;
        const entries: Entry[] = [];
        for (const entry of data.entries) {
            if (!entry || !Number.isInteger(entry.slot) || entry.slot < 0 || entry.slot > 2000
                || !Number.isInteger(entry.itemId) || entry.itemId < 0 || !isText(entry.text)
                || (entry.setPiece && (!isText(entry.setPiece.setId) || !isText(entry.setPiece.pieceId)))) return false;
            entries.push(entry);
        }
        const scope = data.scope as AffixScope;
        const bankSnapshot = scope === "bank" ? this.bankSnapshot : undefined;
        const slots = data.reset === true ? new Map<number, Entry>()
            : this.incomingScopes.get(scope) ?? bankSnapshot ?? this.scopes.get(scope) ?? new Map<number, Entry>();
        const move = Array.isArray(data.move) ? data.move : undefined;
        if ((scope === "inventory" || scope === "bank") && move) {
            const [from, to] = move;
            if (![from, to].every(slot => Number.isInteger(slot) && slot >= 0 && slot < SLOT_COUNTS[scope])) return false;
            const pending = this.moves[scope][0];
            if (pending?.from === from && pending.to === to) this.moves[scope].shift();
            if (scope === "inventory") {
                slots.delete(from);
                slots.delete(to);
            } else {
                this.bankSnapshot = undefined;
            }
        }
        for (const entry of entries) slots.set(entry.slot, entry);
        if (scope === "equipment" && data.reset === true) {
            const progress = data.setProgress;
            this.incomingEquipment = {
                progress: Array.isArray(progress) && progress.length <= 13
                    && progress.every(set => set && isText(set.id) && isTextList(set.worn, 13) && isTextList(set.lines, 40))
                    ? new Map(progress.map(set => [set.id, set])) : new Map(),
                effects: isTextList(data.equipmentEffects, 200) ? data.equipmentEffects : [],
            };
        }
        if (data.more === true) {
            this.incomingScopes.set(scope, slots);
        } else {
            this.incomingScopes.delete(scope);
            if (scope === "equipment" && this.incomingEquipment) {
                this.progress = this.incomingEquipment.progress;
                this.equipmentEffects = this.incomingEquipment.effects;
                this.incomingEquipment = undefined;
            }
            if (scope === "bank" && !move && this.moves.bank.length) {
                // Bank refreshes send the item order before the drag acknowledgement.
                this.bankSnapshot = slots;
            } else {
                this.scopes.set(scope, slots);
            }
        }
        this.serverAvailable = true;
        return true;
    }

    entry(scope: AffixScope, slot: number, itemId: number): AffixEntry | undefined {
        // Walk the local swaps backwards to find the exact copy in the last server state.
        if (scope === "inventory" || scope === "bank") {
            const moves = this.moves[scope];
            for (let i = moves.length - 1; i >= 0; i--) {
                const { from, to, insert } = moves[i];
                if (slot === to) slot = from;
                else if (!insert && slot === from) slot = to;
                else if (insert && slot >= from && slot < to) slot++;
                else if (insert && slot > to && slot <= from) slot--;
            }
        }
        const entry = this.scopes.get(scope)?.get(slot);
        return entry?.itemId === itemId ? entry : undefined;
    }

    text(scope: AffixScope, slot: number, itemId: number): string | undefined {
        return this.entry(scope, slot, itemId)?.text;
    }

    setDetails({ setId, pieceId }: SetPieceRef) {
        const definition = this.sets.get(setId);
        if (!definition?.pieces.some(piece => piece.id === pieceId)) return;
        const worn = this.progress.get(setId)?.worn ?? [];
        return { definition, pieceId, worn, next: definition.bonuses.find(bonus => bonus.pieces > worn.length) };
    }

    hoverText(entry: AffixEntry): string {
        if (!entry.setPiece) return entry.text;
        const details = this.setDetails(entry.setPiece);
        if (!details) return entry.text;
        const { definition, worn, next } = details;
        const effects = this.progress.get(definition.id)?.lines ?? [];
        const progress = `<col=99ee99>${worn.length}/${definition.pieces.length} worn</col>`;
        return [
            entry.text,
            next ? `${progress}  <col=e7ce8a>Next at ${next.pieces} pieces</col>` : progress,
            ...(effects.length ? ["", "<col=e7ce8a>Active set effects</col>", ...effects] : []),
            "", "<col=e7ce8a>View set</col> <col=c2b6a2>in item menu</col>",
        ].join("<br>");
    }
}
