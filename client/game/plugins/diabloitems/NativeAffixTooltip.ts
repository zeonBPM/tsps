import { FONT_PLAIN_11, FONT_PLAIN_12 } from "../../../ui/fonts";
import { wrapTextToWidth } from "../../../widgets/components/TextRenderer";
import { positionTooltip } from "../../../widgets/TooltipLayout";

const PROPERTIES = ['text','rawX','rawY','rawWidth','rawHeight','x','y','width','height',
    'hidden','isHidden','transparency','opacity','textColor','textShadowed','lineHeight',
    'xTextAlignment','yTextAlignment','widthMode','heightMode','xPositionMode','yPositionMode'];
const plain = (text: string) => text.replace(/<[^>]*>/g, '').trim();
const NATIVE_HOVER_TIMER = 4725;
const NATIVE_HOVER_UPDATE = 4726;
const RARITY_LABELS = new Map([
    ['normal', 'Normal'], ['magic', 'Magic'], ['rare', 'Rare'], ['unique', 'Unique'], ['set', 'Set'],
]);
export type AffixHoverOptions = { nativeBase?: string; category?: string; bounds?: { x: number; y: number; w: number; h: number } };
type Saved = {root:any;manager:any;primary:any;title:string;rendered:string;original:Map<any,any>;layoutKey?:string};

/** Expands cache script 4728's own popup; its action text, frame and options tab remain native widgets. */
export class NativeAffixTooltip {
    private active?: Saved;
    private initializedFrame?: object;
    private suppressed = new Map<any,{root:any;manager:any;hidden:any;isHidden:any}>();

    private roots(client:any):any[] {
        return (client.widgetManager?.getActiveTimerWidgets?.()??[])
            .filter((root:any)=>root.onTimer?.[0]===NATIVE_HOVER_TIMER&&!root.hidden&&!root.isHidden);
    }

    private restoreExpanded():void {
        if(!this.active)return;
        const {root,manager,original,primary,rendered}=this.active;
        const ownsExpansion=primary.text===rendered;
        for(const [widget,properties] of original)if(ownsExpansion&&root.children?.includes(widget)){
            Object.assign(widget,properties);manager.invalidateWidgetRender?.(widget,'affix-hover-restore');
        }
        this.active=undefined;
    }

    private resume():void {
        for(const [widget,state] of this.suppressed)if(state.root.children?.includes(widget)){
            widget.hidden=state.hidden;widget.isHidden=state.isHidden;
            state.manager.invalidateWidgetRender?.(widget,'affix-hover-resume');
        }
        this.suppressed.clear();
    }

    restore():void { this.restoreExpanded();this.resume(); }

    reset(): void {
        this.restore();
        this.initializedFrame = undefined;
    }

    private ensureNativeRoots(client: any): any[] {
        const roots = this.roots(client);
        if (roots.length || typeof client.runClientScriptWithInts !== 'function') return roots;
        const manager = client.widgetManager;
        const frame = manager?.getAllGroupRoots?.(manager.rootInterface)?.[0];
        if (!frame || this.initializedFrame === frame) return roots;
        // The cache installs its timer when this script first runs with a pointer in the gameframe.
        this.initializedFrame = frame;
        client.runClientScriptWithInts(NATIVE_HOVER_UPDATE, []);
        return this.roots(client);
    }

    /** Hides the pointer popup while a menu or item drag blocks hover. */
    hide(client:any):void {
        this.restoreExpanded();
        const current = new Set<any>();
        for(const root of this.roots(client)){
            const children=(root.children??[]).filter(Boolean);
            const primary=children.find((w:any)=>w.type===4&&w.fontId===FONT_PLAIN_12);
            if(!primary)continue;
            for(const widget of children.slice(Math.max(0,children.indexOf(primary)-3))){
                current.add(widget);
                if(!this.suppressed.has(widget))this.suppressed.set(widget,{root,manager:client.widgetManager,hidden:widget.hidden,isHidden:widget.isHidden});
                if(!widget.hidden||!widget.isHidden){
                    widget.hidden=widget.isHidden=true;
                    client.widgetManager.invalidateWidgetRender?.(widget,'affix-hover-hide');
                }
            }
        }
        for(const widget of this.suppressed.keys())if(!current.has(widget))this.suppressed.delete(widget);
    }

    inject(client:any,description:string,{nativeBase,category,bounds}:AffixHoverOptions = {}):boolean {
        this.resume();
        const root=this.ensureNativeRoots(client).find(root=>(root.children??[]).some((w:any)=>w?.type===4&&w.fontId===FONT_PLAIN_12&&!w.hidden));
        if(!root){this.restoreExpanded();return false;}
        const children=(root.children??[]).filter(Boolean);
        const primary=children.find((w:any)=>w.type===4&&w.fontId===FONT_PLAIN_12&&!w.hidden);
        const main=children.slice(children.indexOf(primary)-3,children.indexOf(primary)+1);
        if(main.length!==4||main[0].type!==3||main[1].type!==3||main[2].type!==5){this.restoreExpanded();return false;}
        const optionText=children.find((w:any)=>w.type===4&&w.fontId===FONT_PLAIN_11&&String(w.text??'').startsWith('+'));
        const options=optionText?children.slice(children.indexOf(optionText)-3,children.indexOf(optionText)+1):[];
        const originX=root._absX??root.x??0, originY=root._absY??root.y??0;
        const scaleX=root._absScaleX??1, scaleY=root._absScaleY??1;
        const canvasW=Math.max(120,root.width>0?root.width:(client.renderer?.canvas?.width||765)/scaleX);
        const canvasH=Math.max(1,root.height>0?root.height:(client.renderer?.canvas?.height||503)/scaleY);
        const item=bounds&&{x:(bounds.x-originX)/scaleX,y:(bounds.y-originY)/scaleY,w:bounds.w/scaleX,h:bounds.h/scaleY};
        const layoutKey=JSON.stringify([description,category,item,canvasW,canvasH]);
        let saved=this.active;
        if(saved&&saved.primary===primary&&primary.text===saved.rendered){
            if(saved.layoutKey===layoutKey)return true;
            for(const [widget,properties] of saved.original)Object.assign(widget,properties);
        }else{
            this.restoreExpanded();
            const original=new Map<any,any>();
            for(const widget of [...main,...options])original.set(widget,Object.fromEntries(PROPERTIES.map(key=>[key,widget[key]])));
            saved={root,manager:client.widgetManager,primary,title:String(primary.text??''),rendered:'',original};
        }
        const [name,...details]=description.split('<br>');
        const titleText = plain(saved.title);
        // A cache rebuild can publish the base-name Remove action before its menu label is refreshed.
        const matchesTitle = titleText.includes(plain(name)) || nativeBase && titleText.endsWith(' ' + nativeBase);
        if(!matchesTitle||!details.length){this.active=saved;this.restoreExpanded();return false;}
        this.active=saved;
        const rarity=category&&RARITY_LABELS.get(category);
        const header=[saved.title,rarity?`<col=a6a6a6>${rarity}</col>`:''];
        let rendered=[...header,...details].join('<br>');
        const context=client.cs2Vm?.context;
        const measure=(text:string)=>context?.getTextWidth?.(text,primary.fontId)??plain(text).length*6;
        const frame=saved.original.get(main[0]),text=saved.original.get(primary);
        const padding=frame.rawWidth-text.rawWidth;
        const width=Math.min(canvasW-4,Math.max(options[0]?.rawWidth??0,
            Math.min(360,Math.max(frame.rawWidth,...rendered.split('<br>').map(line=>measure(line)+padding)))));
        const lineCount=(value:string)=>wrapTextToWidth(value,width-padding,measure).length;
        const tabHeight=Math.max(0,...options.map((widget:any)=>{
            const before=saved.original.get(widget);
            return before.rawY+before.rawHeight-frame.rawY-frame.rawHeight;
        }));
        const verticalPadding=frame.rawHeight-text.rawHeight;
        const available=canvasH-4-tabHeight-verticalPadding;
        let lines=lineCount(rendered);
        const lineHeight=lines*14<=available?14:12;
        const lineBudget=Math.floor(available/lineHeight);
        if(lines>lineBudget){
            // Preserve whole effect rows and mark omitted text in exceptionally short frames.
            const visible=header.filter(Boolean);
            let remaining=lineBudget-lineCount(visible.join('<br>'))-1;
            if(remaining<0){this.restoreExpanded();return false;}
            for(const detail of details){
                remaining-=lineCount(detail);
                if(remaining<0)break;
                visible.push(detail);
            }
            rendered=[...visible,'...'].join('<br>');
            lines=lineCount(rendered);
        }
        const height=lines*lineHeight+verticalPadding;
        const dw=width-frame.rawWidth,dh=height-frame.rawHeight;
        const place=(widget:any,moveX:number,moveY:number,growW=0,growH=0)=>{
            const before=saved!.original.get(widget);
            const x=before.rawX+moveX,y=before.rawY+moveY,w=before.rawWidth+growW,h=before.rawHeight+growH;
            Object.assign(widget,{rawX:x,x,rawY:y,y,rawWidth:w,width:w,rawHeight:h,height:h,
                widthMode:0,heightMode:0,xPositionMode:0,yPositionMode:0});
        };
        for(const widget of main)place(widget,0,0,dw,dh);
        for(const widget of options)place(widget,dw,dh);
        const block=[...main,...options],left=Math.min(...block.map(w=>w.rawX)),top=Math.min(...block.map(w=>w.rawY));
        const right=Math.max(...block.map(w=>w.rawX+w.rawWidth)),bottom=Math.max(...block.map(w=>w.rawY+w.rawHeight));
        const blockWidth=right-left, blockHeight=bottom-top;
        let x=Math.max(2,Math.min(canvasW-blockWidth-2,left));
        let y=Math.max(2,Math.min(canvasH-blockHeight-2,top));
        if(item&&x<item.x+item.w&&x+blockWidth>item.x&&y<item.y+item.h&&y+blockHeight>item.y){
            ({x,y}=positionTooltip(item.x+item.w/2,item.y+item.h/2,canvasW,canvasH,blockWidth,blockHeight,item));
        }
        const dx=Math.round(x)-left, dy=Math.round(y)-top;
        for(const widget of block){
            widget.rawX+=dx;widget.x=widget.rawX;widget.rawY+=dy;widget.y=widget.rawY;
            widget.transparency=widget.opacity=widget.type===4?0:8;
            saved.manager.invalidateWidgetRender?.(widget,'affix-hover-inject');
        }
        Object.assign(primary,{text:rendered,textColor:0xffffff,textShadowed:true,lineHeight,xTextAlignment:0,yTextAlignment:0});
        saved.rendered=rendered;
        saved.layoutKey=layoutKey;
        return true;
    }
}
