const canvas = document.getElementById('canvas') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
let isAltPressed = false;

interface LayoutGuideConfig {
    type: 'columns' | 'rows' | 'grid';
    count: number;
    rowCount: number;
    color: string;
    alignment: 'left' | 'right' | 'center' | 'stretch';
    size: number;
    margin: number;
    gutter: number;
    visible: boolean;
}

let hoveredObj: DesignObject | null = null;

interface DesignObject {
    id: string;
    type: string;
    name: string;
    x: number;
    y: number;
    w: number;
    h: number;
    aspectLocked?: boolean;
    fill: string;
    fillType?: string;
    fillGradient?: { color1: string, color2: string, type: string };
    fillOpacity?: number;
    fillVisible?: boolean;
    opacity: string;
    radius: string;
    stroke?: string;
    strokeWidth?: number;
    rotation?: number;
    parentId: string | null;
    clipContent?: boolean;
    visible?: boolean;
    locked?: boolean;
    flow?: string;
    layoutMode?: string;
    gap?: number;
    paddingTop?: number;
    paddingRight?: number;
    paddingBottom?: number;
    paddingLeft?: number;
    effects?: any[];
    isTargetParent?: boolean;
    baseW?: number;
    baseH?: number;
    anchor?: string;
    sides?: number;
    points?: number;
    innerRadius?: number;
    fillImage?: string;
    fillVideo?: string;
    mediaFit?: string;
    layoutGuide?: LayoutGuideConfig;
}

let objects: DesignObject[] = [];
let activeObj: DesignObject | null = null;
let copiedObj: DesignObject | null = null;
let currentTool = 'move';
let isStylesMenuOpen = false;
let openCategory: string | null = 'Phone';
let historyStack: string[] = [];
let redoStack: string[] = [];
let camera = { x: window.innerWidth / 2, y: window.innerHeight / 2, zoom: 1 };
let isPanning = false;
let isDrawing = false;
let isDraggingObj = false;
let activeResizeHandle: string | null = null;
let startMouse = { x: 0, y: 0 };
let objStart = { x: 0, y: 0, w: 0, h: 0 };
let lastDragMouse = { x: 0, y: 0 };
let dragLayerId: string | null = null;
let dropTargetId: string | null = null;
let dropMode: 'inside' | 'before' | 'after' | null = null;

const CONTAINER_TYPES = new Set(['frame', 'section']);
const SHAPE_TOOL_TYPES = new Set(['frame', 'rectangle', 'section', 'slice', 'ellipse', 'line', 'arrow', 'polygon', 'star']);

function uid(): string {
    return 'obj_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
}

function saveState(): void {
    historyStack.push(JSON.stringify(objects));
    if (historyStack.length > 50) historyStack.shift();
    redoStack = [];
}

function syncActive(): void {
    (window as any).activeObj = activeObj;
}

function normalizeObject(obj: any): DesignObject {
    return {
        id: obj.id || uid(),
        type: String(obj.type || 'rectangle').toLowerCase(),
        name: obj.name || 'Object',
        x: Number(obj.x) || 0,
        y: Number(obj.y) || 0,
        w: Number(obj.w) || 10,
        h: Number(obj.h) || 10,
        aspectLocked: Boolean(obj.aspectLocked),
        fill: obj.fill || '#D9D9D9',
        fillType: obj.fillType || 'solid',
        fillGradient: obj.fillGradient || { color1: '#ffffff', color2: '#000000', type: 'linear' },
        fillOpacity: obj.fillOpacity ?? 100,
        fillVisible: obj.fillVisible !== false,
        opacity: obj.opacity ?? '100%',
        radius: obj.radius ?? '0',
        stroke: obj.stroke || '#D0D0D0',
        strokeWidth: Number(obj.strokeWidth ?? 1),
        rotation: Number(obj.rotation ?? 0),
        parentId: obj.parentId ?? null,
        clipContent: Boolean(obj.clipContent),
        visible: obj.visible !== false,
        locked: Boolean(obj.locked),
        flow: obj.flow || 'None',
        layoutMode: obj.layoutMode || 'None',
        gap: Number(obj.gap ?? 0),
        paddingTop: Number(obj.paddingTop ?? 0),
        paddingRight: Number(obj.paddingRight ?? 0),
        paddingBottom: Number(obj.paddingBottom ?? 0),
        paddingLeft: Number(obj.paddingLeft ?? 0),
        effects: obj.effects || [],
        anchor: obj.anchor || 'C',
        sides: Number(obj.sides ?? 6),
        points: Number(obj.points ?? 5),
        innerRadius: obj.innerRadius === undefined ? 0.5 : Number(obj.innerRadius),
        fillImage: obj.fillImage || undefined,
        fillVideo: obj.fillVideo || undefined,
        mediaFit: obj.mediaFit || 'cover',
        layoutGuide: normalizeLayoutGuide(obj.layoutGuide)
    };
}

function normalizeLayoutGuide(raw: any): LayoutGuideConfig | undefined {
    if (!raw) return undefined;

    // Backward compatibility with the old boolean layoutGuide flag.
    if (raw === true) {
        return {
            type: 'columns',
            count: 10,
            rowCount: 10,
            color: '#F24822',
            alignment: 'stretch',
            size: 0,
            margin: 0,
            gutter: 20,
            visible: true
        };
    }

    const type = raw.type === 'rows' || raw.type === 'grid' ? raw.type : 'columns';
    const alignment = raw.alignment === 'left' || raw.alignment === 'right' || raw.alignment === 'center'
        ? raw.alignment
        : 'stretch';

    return {
        type,
        count: Math.max(1, Math.min(100, Math.round(Number(raw.count) || 10))),
        rowCount: Math.max(1, Math.min(100, Math.round(Number(raw.rowCount) || 10))),
        color: typeof raw.color === 'string' && raw.color ? raw.color : '#F24822',
        alignment,
        size: Math.max(0, Number(raw.size) || 0),
        margin: Math.max(0, Number(raw.margin) || 0),
        gutter: Math.max(0, Number(raw.gutter) || 0),
        visible: raw.visible !== false
    };
}

function isContainer(obj: DesignObject | null): boolean {
    return !!obj && CONTAINER_TYPES.has(obj.type);
}

function getChildren(parentId: string | null): DesignObject[] {
    return objects.filter(o => (o.parentId ?? null) === parentId);
}

function getObjectById(id: string | null): DesignObject | null {
    if (!id) return null;
    return objects.find(o => o.id === id) || null;
}

function getAncestors(obj: DesignObject | null): DesignObject[] {
    const result: DesignObject[] = [];
    let current = obj;
    const guard = new Set<string>();
    while (current?.parentId && !guard.has(current.parentId)) {
        guard.add(current.parentId);
        const parent = getObjectById(current.parentId);
        if (!parent) break;
        result.push(parent);
        current = parent;
    }
    return result;
}

function isDescendant(candidate: DesignObject, ancestorId: string): boolean {
    let current: DesignObject | null = candidate;
    const guard = new Set<string>();
    while (current?.parentId && !guard.has(current.parentId)) {
        if (current.parentId === ancestorId) return true;
        guard.add(current.parentId);
        current = getObjectById(current.parentId);
    }
    return false;
}

function getObjectBoundsWorld(obj: DesignObject) {
    return {
        left: Math.min(obj.x, obj.x + obj.w),
        right: Math.max(obj.x, obj.x + obj.w),
        top: Math.min(obj.y, obj.y + obj.h),
        bottom: Math.max(obj.y, obj.y + obj.h)
    };
}

function containsRect(parent: DesignObject, child: DesignObject): boolean {
    const p = getObjectBoundsWorld(parent);
    const c = getObjectBoundsWorld(child);
    return c.left >= p.left && c.top >= p.top && c.right <= p.right && c.bottom <= p.bottom;
}

function containsPoint(parent: DesignObject, point: { x: number; y: number }): boolean {
    const b = getObjectBoundsWorld(parent);
    return point.x >= b.left && point.x <= b.right && point.y >= b.top && point.y <= b.bottom;
}

function findDeepestContainerAt(point: { x: number; y: number }, excludeId: string | null = null): DesignObject | null {
    const candidates = objects.filter(o => isContainer(o) && o.id !== excludeId && !isDescendant(o, excludeId || '__none__') && containsPoint(o, point));
    candidates.sort((a, b) => {
        const areaA = Math.abs(a.w * a.h);
        const areaB = Math.abs(b.w * b.h);
        return areaA - areaB;
    });
    return candidates[0] || null;
}

function findBestParentForObject(obj: DesignObject): DesignObject | null {
    const candidates = objects.filter(o =>
        isContainer(o) &&
        o.id !== obj.id &&
        !isDescendant(o, obj.id) &&
        containsRect(o, obj)
    );
    candidates.sort((a, b) => Math.abs(a.w * a.h) - Math.abs(b.w * b.h));
    return candidates[0] || null;
}

function assignParent(obj: DesignObject): void {
    if (!isContainer(obj)) {
        const parent = findBestParentForObject(obj);
        obj.parentId = parent ? parent.id : null;
    }
}

function moveObjectAndChildren(obj: DesignObject, dx: number, dy: number): void {
    obj.x += dx;
    obj.y += dy;
    getChildren(obj.id).forEach(child => moveObjectAndChildren(child, dx, dy));
}

function translateSubtree(obj: DesignObject, dx: number, dy: number): void {
    getChildren(obj.id).forEach(child => {
        child.x += dx;
        child.y += dy;
        translateSubtree(child, dx, dy);
    });
}

function screenToWorld(sx: number, sy: number) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
        x: (((sx - rect.left) * scaleX) - camera.x) / camera.zoom,
        y: (((sy - rect.top) * scaleY) - camera.y) / camera.zoom
    };
}

function worldToScreen(wx: number, wy: number) {
    return { x: wx * camera.zoom + camera.x, y: wy * camera.zoom + camera.y };
}

function resize(): void {
    const container = canvas.parentElement!;
    canvas.width = container.clientWidth;
    canvas.height = container.clientHeight;
    draw();
}

window.addEventListener('resize', resize);

function updateInputs(): void {
    if (!activeObj) return;
    const ids: Record<string, string> = {
        x: 'input-x', y: 'input-y', w: 'input-w', h: 'input-h'
    };
    if (document.getElementById(ids.x)) (document.getElementById(ids.x) as HTMLInputElement).value = Math.round(activeObj.x).toString();
    if (document.getElementById(ids.y)) (document.getElementById(ids.y) as HTMLInputElement).value = Math.round(activeObj.y).toString();
    if (document.getElementById(ids.w)) (document.getElementById(ids.w) as HTMLInputElement).value = Math.round(activeObj.w).toString();
    if (document.getElementById(ids.h)) (document.getElementById(ids.h) as HTMLInputElement).value = Math.round(activeObj.h).toString();
}

(window as any).updateObjFromInputs = (): void => {
    if (!activeObj) return;
    saveState();
    const x = document.getElementById('input-x') as HTMLInputElement | null;
    const y = document.getElementById('input-y') as HTMLInputElement | null;
    const w = document.getElementById('input-w') as HTMLInputElement | null;
    const h = document.getElementById('input-h') as HTMLInputElement | null;
    const oldX = activeObj.x;
    const oldY = activeObj.y;
    activeObj.x = parseFloat(x?.value || '0') || 0;
    activeObj.y = parseFloat(y?.value || '0') || 0;
    activeObj.w = Math.max(1, parseFloat(w?.value || '1') || 1);
    activeObj.h = Math.max(1, parseFloat(h?.value || '1') || 1);
    translateSubtree(activeObj, activeObj.x - oldX, activeObj.y - oldY);
    updateLayersPanel();
    draw();
};

(window as any).toggleAspectLock = (): void => {
    if (!activeObj) return;
    saveState();
    activeObj.aspectLocked = !activeObj.aspectLocked;
    renderRightPanel();
};

(window as any).updateDimensionsFromInput = (changed: 'w' | 'h', valueStr: string): void => {
    if (!activeObj) return;
    saveState();
    const val = Math.max(1, parseFloat(valueStr) || 1);
    const ratio = activeObj.w / activeObj.h;

    if (changed === 'w') {
        activeObj.w = val;
        if (activeObj.aspectLocked) {
            activeObj.h = Math.round(val / ratio);
            const inputH = document.getElementById('input-h') as HTMLInputElement | null;
            if (inputH) inputH.value = activeObj.h.toString();
        }
    } else {
        activeObj.h = val;
        if (activeObj.aspectLocked) {
            activeObj.w = Math.round(val * ratio);
            const inputW = document.getElementById('input-w') as HTMLInputElement | null;
            if (inputW) inputW.value = activeObj.w.toString();
        }
    }
    updateInputs();
    draw();
};

(window as any).updateScaleFromInput = (dim: 'w' | 'h', valStr: string): void => {
    if (!activeObj) return;
    saveState();
    const val = Math.max(1, parseFloat(valStr) || 1);
    const ratio = activeObj.w / activeObj.h;

    if (!activeObj.baseW) activeObj.baseW = activeObj.w;
    if (!activeObj.baseH) activeObj.baseH = activeObj.h;

    const oldW = activeObj.w;
    const oldH = activeObj.h;

    let newW = oldW;
    let newH = oldH;

    if (dim === 'w') {
        newW = val;
        newH = Math.round(val / ratio);
        const inputH = document.getElementById('scale-input-h') as HTMLInputElement | null;
        if (inputH) inputH.value = newH.toString();
    } else {
        newH = val;
        newW = Math.round(val * ratio);
        const inputW = document.getElementById('scale-input-w') as HTMLInputElement | null;
        if (inputW) inputW.value = newW.toString();
    }

    applyScaleWithAnchor(activeObj, newW, newH, oldW, oldH, activeObj.anchor || 'C');
    updateInputs();
    draw();
};

(window as any).updateScaleMultiplier = (multiplierStr: string): void => {
    if (!activeObj) return;
    saveState();
    const mult = parseFloat(multiplierStr) || 1;
    if (!activeObj.baseW) {
        activeObj.baseW = activeObj.w;
        activeObj.baseH = activeObj.h;
    }

    const oldW = activeObj.w;
    const oldH = activeObj.h;
    const newW = Math.round(activeObj.baseW * mult);
    const newH = Math.round(activeObj.baseH * mult);

    applyScaleWithAnchor(activeObj, newW, newH, oldW, oldH, activeObj.anchor || 'C');
    updateInputs();
    renderRightPanel();
    draw();
};

(window as any).setAnchor = (anchor: string): void => {
    if (!activeObj) return;
    saveState();
    activeObj.anchor = anchor;
    renderRightPanel();
};

function applyScaleWithAnchor(obj: DesignObject, newW: number, newH: number, oldW: number, oldH: number, anchor: string): void {
    const dw = newW - oldW;
    const dh = newH - oldH;

    if (anchor.includes('L')) {
        // Left fixed
    } else if (anchor.includes('R')) {
        obj.x -= dw;
    } else {
        obj.x -= dw / 2;
    }

    if (anchor.includes('T')) {
        // Top fixed
    } else if (anchor.includes('B')) {
        obj.y -= dh;
    } else {
        obj.y -= dh / 2;
    }

    obj.w = newW;
    obj.h = newH;
}

(window as any).updateObjFill = (color: string): void => {
    if (!activeObj) return;
    saveState();
    activeObj.fill = color;
    draw();
};

(window as any).updateFillOpacity = (val: string): void => {
    if (!activeObj) return;
    saveState();
    activeObj.fillOpacity = Math.max(0, Math.min(100, parseFloat(val) || 100));
    draw();
};

(window as any).toggleFillVisibility = (event: MouseEvent): void => {
    event.stopPropagation();
    if (!activeObj) return;
    saveState();
    activeObj.fillVisible = activeObj.fillVisible === false ? true : false;
    renderRightPanel();
    draw();
};

(window as any).updateObjOpacity = (value: string): void => {
    if (!activeObj) return;
    saveState();
    activeObj.opacity = value;
    draw();
};

(window as any).updateObjRadius = (value: string): void => {
    if (!activeObj) return;
    saveState();
    activeObj.radius = value;
    draw();
};

(window as any).updateObjRotation = (value: string): void => {
    if (!activeObj) return;
    saveState();
    activeObj.rotation = Number(value) || 0;
    draw();
};

(window as any).updateObjStroke = (color: string): void => {
    if (!activeObj) return;
    saveState();
    activeObj.stroke = color;
    draw();
};

(window as any).updateObjStrokeWidth = (value: string): void => {
    if (!activeObj) return;
    saveState();
    activeObj.strokeWidth = Number(value) || 0;
    draw();
};

(window as any).toggleClipContent = (): void => {
    if (!activeObj) return;
    saveState();
    activeObj.clipContent = !activeObj.clipContent;
    renderRightPanel();
    draw();
};

/* ---------------- Polygon / Star shape controls ---------------- */

(window as any).updatePolygonSides = (value: string): void => {
    if (!activeObj || activeObj.type !== 'polygon') return;
    saveState();
    activeObj.sides = Math.max(3, Math.min(60, Math.round(parseFloat(value) || 6)));
    renderRightPanel();
    draw();
};

(window as any).updateStarPoints = (value: string): void => {
    if (!activeObj || activeObj.type !== 'star') return;
    saveState();
    activeObj.points = Math.max(3, Math.min(60, Math.round(parseFloat(value) || 5)));
    renderRightPanel();
    draw();
};

(window as any).updateStarRatio = (value: string): void => {
    if (!activeObj || activeObj.type !== 'star') return;
    saveState();
    activeObj.innerRadius = Math.max(0.05, Math.min(0.95, parseFloat(value) / 100));
    renderRightPanel();
    draw();
};

/* ---------------- Image / Video fill & placement handling ---------------- */

const mediaElementCache: Record<string, HTMLImageElement | HTMLVideoElement> = {};
let pendingMediaPlacement: { kind: 'image' | 'video', src: string, w: number, h: number } | null = null;
let activeMediaRatio = 16 / 9;
let mediaPlacementMode: 'insert' | 'replace' = 'insert';
let mediaRafRunning = false;

function ensureMediaInputs(): { image: HTMLInputElement, video: HTMLInputElement } {
    let imgInput = document.getElementById('hidden-image-input') as HTMLInputElement | null;
    if (!imgInput) {
        imgInput = document.createElement('input');
        imgInput.type = 'file';
        imgInput.accept = 'image/*';
        imgInput.id = 'hidden-image-input';
        imgInput.style.display = 'none';
        document.body.appendChild(imgInput);
        imgInput.addEventListener('change', (e) => {
            const target = e.target as HTMLInputElement;
            const file = target.files && target.files[0];
            if (file) handleMediaFileSelected('image', file);
            target.value = '';
        });
    }
    let vidInput = document.getElementById('hidden-video-input') as HTMLInputElement | null;
    if (!vidInput) {
        vidInput = document.createElement('input');
        vidInput.type = 'file';
        vidInput.accept = 'video/*';
        vidInput.id = 'hidden-video-input';
        vidInput.style.display = 'none';
        document.body.appendChild(vidInput);
        vidInput.addEventListener('change', (e) => {
            const target = e.target as HTMLInputElement;
            const file = target.files && target.files[0];
            if (file) handleMediaFileSelected('video', file);
            target.value = '';
        });
    }
    return { image: imgInput, video: vidInput };
}

/* Open native file picker for replacing media from the right panel. */
(window as any).chooseMediaFile = (kind: 'image' | 'video'): void => {
    const inputs = ensureMediaInputs();
    const targetInput = kind === 'image' ? inputs.image : inputs.video;
    mediaPlacementMode = 'replace';
    targetInput.value = '';
    targetInput.click();
};

/* ---------------------------------------------------------
   Media insertion dialog used by the Image / Video toolbar
   --------------------------------------------------------- */
function ensureMediaDialog(): HTMLElement {
    let dialog = document.getElementById('draftify-media-dialog');
    if (dialog) return dialog;

    dialog = document.createElement('div');
    dialog.id = 'draftify-media-dialog';
    dialog.innerHTML = `
        <div class="draftify-media-backdrop">
            <div class="draftify-media-dialog" role="dialog" aria-modal="true">
                <div class="draftify-media-header">
                    <div>
                        <div class="draftify-media-title">Insert media</div>
                        <div class="draftify-media-subtitle">Choose what you want to place on the canvas</div>
                    </div>
                    <button type="button" class="draftify-media-close" onclick="window.closeMediaDialog()" aria-label="Close">
                        <i class="fa-solid fa-xmark"></i>
                    </button>
                </div>
                <div class="draftify-media-options">
                    <button type="button" class="draftify-media-option" onclick="window.selectMediaFromDialog('image')">
                        <span class="draftify-media-option-icon image"><i class="fa-regular fa-image"></i></span>
                        <span class="draftify-media-option-copy">
                            <strong>Image</strong>
                            <small>JPG, PNG, GIF, WEBP, SVG</small>
                        </span>
                        <i class="fa-solid fa-chevron-right"></i>
                    </button>
                    <button type="button" class="draftify-media-option" onclick="window.selectMediaFromDialog('video')">
                        <span class="draftify-media-option-icon video"><i class="fa-solid fa-video"></i></span>
                        <span class="draftify-media-option-copy">
                            <strong>Video</strong>
                            <small>MP4, WebM, MOV and other video formats</small>
                        </span>
                        <i class="fa-solid fa-chevron-right"></i>
                    </button>
                </div>
                <div class="draftify-media-footer">
                    <i class="fa-solid fa-up-down-left-right"></i>
                    After choosing a file, drag with the left mouse button to set its size.
                </div>
            </div>
        </div>
    `;

    const style = document.createElement('style');
    style.id = 'draftify-media-dialog-style';
    style.textContent = `
        #draftify-media-dialog { position:fixed; inset:0; z-index:100000; display:none; }
        #draftify-media-dialog.open { display:block; }
        .draftify-media-backdrop { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; background:rgba(0,0,0,.28); backdrop-filter:blur(3px); }
        .draftify-media-dialog { width:430px; max-width:calc(100vw - 32px); background:#fff; border:1px solid #ddd; border-radius:12px; box-shadow:0 20px 60px rgba(0,0,0,.18),0 4px 16px rgba(0,0,0,.08); overflow:hidden; font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif; }
        .draftify-media-header { display:flex; align-items:flex-start; justify-content:space-between; padding:18px; border-bottom:1px solid #eee; }
        .draftify-media-title { font-size:15px; font-weight:600; color:#222; }
        .draftify-media-subtitle { margin-top:4px; font-size:11px; color:#888; }
        .draftify-media-close { width:28px; height:28px; border:0; background:transparent; border-radius:6px; color:#777; cursor:pointer; display:flex; align-items:center; justify-content:center; }
        .draftify-media-close:hover { background:#f2f2f2; color:#222; }
        .draftify-media-options { padding:14px; }
        .draftify-media-option { width:100%; display:flex; align-items:center; gap:12px; padding:12px; margin-bottom:8px; border:1px solid #e2e2e2; border-radius:9px; background:#fff; cursor:pointer; text-align:left; }
        .draftify-media-option:last-child { margin-bottom:0; }
        .draftify-media-option:hover { background:#f8fbff; border-color:#0d99ff; }
        .draftify-media-option-icon { width:42px; height:42px; flex:none; border-radius:8px; display:flex; align-items:center; justify-content:center; font-size:19px; }
        .draftify-media-option-icon.image { background:#fff0e9; color:#f24822; }
        .draftify-media-option-icon.video { background:#eeeaff; color:#7357ff; }
        .draftify-media-option-copy { flex:1; display:flex; flex-direction:column; gap:3px; }
        .draftify-media-option-copy strong { font-size:12px; color:#222; font-weight:600; }
        .draftify-media-option-copy small { font-size:10px; color:#999; }
        .draftify-media-option > .fa-chevron-right { font-size:10px; color:#aaa; }
        .draftify-media-footer { padding:10px 16px; border-top:1px solid #eee; background:#fafafa; color:#888; font-size:10px; }
        .draftify-media-footer i { margin-right:5px; }
    `;
    document.head.appendChild(style);
    document.body.appendChild(dialog);

    const backdrop = dialog.querySelector('.draftify-media-backdrop');
    backdrop?.addEventListener('mousedown', (e) => {
        if (e.target === backdrop) (window as any).closeMediaDialog();
    });

    return dialog;
}

(window as any).openMediaDialog = (): void => {
    ensureMediaDialog().classList.add('open');
};

(window as any).closeMediaDialog = (): void => {
    document.getElementById('draftify-media-dialog')?.classList.remove('open');
};

(window as any).selectMediaFromDialog = (kind: 'image' | 'video'): void => {
    const inputs = ensureMediaInputs();
    const input = kind === 'image' ? inputs.image : inputs.video;
    mediaPlacementMode = 'insert';
    currentTool = kind;
    (window as any).setToolState(kind);
    (window as any).closeMediaDialog();
    input.value = '';
    input.click();
};

(window as any).triggerImageTool = (): void => {
    mediaPlacementMode = 'insert';
    currentTool = 'image';
    (window as any).setToolState('image');
    (window as any).openMediaDialog();
};

(window as any).triggerVideoTool = (): void => {
    mediaPlacementMode = 'insert';
    currentTool = 'video';
    (window as any).setToolState('video');
    (window as any).openMediaDialog();
};

function handleMediaFileSelected(kind: 'image' | 'video', file: File): void {
    const reader = new FileReader();
    reader.onload = () => {
        const dataUrl = reader.result as string;
        if (kind === 'image') {
            const img = new Image();
            img.onload = () => {
                if (mediaPlacementMode === 'replace' && activeObj && !SHAPE_TOOL_TYPES.has(currentTool)) {
                    saveState();
                    activeObj.fillType = 'image';
                    activeObj.fillImage = dataUrl;
                    delete mediaElementCache[activeObj.id];
                    renderRightPanel();
                    draw();
                } else {
                    pendingMediaPlacement = { kind: 'image', src: dataUrl, w: img.naturalWidth || 200, h: img.naturalHeight || 200 };
                    activeMediaRatio = (img.naturalWidth || 200) / (img.naturalHeight || 200);
                    mediaPlacementMode = 'insert';
                    currentTool = 'image';
                    canvas.style.cursor = 'crosshair';
                }
            };
            img.src = dataUrl;
        } else {
            const video = document.createElement('video');
            video.src = dataUrl;
            video.muted = true;
            video.loop = true;
            video.playsInline = true;
            video.onloadedmetadata = () => {
                if (mediaPlacementMode === 'replace' && activeObj && !SHAPE_TOOL_TYPES.has(currentTool)) {
                    saveState();
                    activeObj.fillType = 'video';
                    activeObj.fillVideo = dataUrl;
                    delete mediaElementCache[activeObj.id];
                    renderRightPanel();
                    draw();
                } else {
                    pendingMediaPlacement = { kind: 'video', src: dataUrl, w: video.videoWidth || 320, h: video.videoHeight || 180 };
                    activeMediaRatio = (video.videoWidth || 320) / (video.videoHeight || 180);
                    mediaPlacementMode = 'insert';
                    currentTool = 'video';
                    canvas.style.cursor = 'crosshair';
                }
            };
        }
    };
    reader.readAsDataURL(file);
}

function beginMediaPlacementObject(kind: 'image' | 'video', src: string, worldPos: { x: number; y: number }): void {
    saveState();
    activeMediaRatio = activeMediaRatio > 0 ? activeMediaRatio : 16 / 9;
    const name = `${kind === 'image' ? 'Image' : 'Video'} ${objects.filter(o => o.fillType === kind).length + 1}`;
    activeObj = normalizeObject({
        id: uid(),
        type: 'rectangle',
        name,
        x: worldPos.x,
        y: worldPos.y,
        w: 0,
        h: 0,
        fillType: kind,
        fillImage: kind === 'image' ? src : undefined,
        fillVideo: kind === 'video' ? src : undefined,
        opacity: '100%',
        radius: '0',
        aspectLocked: true,
        parentId: null
    });
    syncActive();
    objects.push(activeObj);
    isDrawing = true;
    startMouse = { x: eventMouseX, y: eventMouseY };
}

function getMediaElement(obj: DesignObject): HTMLImageElement | HTMLVideoElement | null {
    if (obj.fillType === 'image' && obj.fillImage) {
        let el = mediaElementCache[obj.id] as HTMLImageElement;
        if (!el || el.tagName !== 'IMG' || el.src !== obj.fillImage) {
            el = new Image();
            el.src = obj.fillImage;
            mediaElementCache[obj.id] = el;
        }
        return el.complete ? el : null;
    }
    if (obj.fillType === 'video' && obj.fillVideo) {
        let el = mediaElementCache[obj.id] as HTMLVideoElement;
        if (!el || el.tagName !== 'VIDEO' || el.src !== obj.fillVideo) {
            el = document.createElement('video');
            el.src = obj.fillVideo;
            el.muted = true;
            el.loop = true;
            el.playsInline = true;
            el.autoplay = true;
            el.play().catch(() => {});
            mediaElementCache[obj.id] = el;
        }
        if (el.paused) el.play().catch(() => {});
        return el.readyState >= 2 ? el : null;
    }
    return null;
}

function drawMediaCover(context: CanvasRenderingContext2D, media: HTMLImageElement | HTMLVideoElement, w: number, h: number): void {
    const mediaW = (media as HTMLVideoElement).videoWidth || (media as HTMLImageElement).naturalWidth || w;
    const mediaH = (media as HTMLVideoElement).videoHeight || (media as HTMLImageElement).naturalHeight || h;
    if (!mediaW || !mediaH) return;
    const scale = Math.max(w / mediaW, h / mediaH);
    const drawW = mediaW * scale;
    const drawH = mediaH * scale;
    const offsetX = (w - drawW) / 2;
    const offsetY = (h - drawH) / 2;
    context.drawImage(media as CanvasImageSource, offsetX, offsetY, drawW, drawH);
}

function ensureMediaLoop(): void {
    if (mediaRafRunning) return;
    const hasVideo = () => objects.some(o => o.fillType === 'video' && o.fillVideo);
    if (!hasVideo()) return;
    mediaRafRunning = true;
    const step = () => {
        if (hasVideo()) {
            draw();
            requestAnimationFrame(step);
        } else {
            mediaRafRunning = false;
        }
    };
    requestAnimationFrame(step);
}

const framePresetsData: Record<string, { name: string, w: number, h: number }[]> = {
    Phone: [
        { name: 'iPhone 17', w: 402, h: 874 },
        { name: 'iPhone 16 & 17 Pro', w: 402, h: 874 },
        { name: 'iPhone 16', w: 393, h: 852 },
        { name: 'iPhone 16 & 17 Pro Max', w: 440, h: 956 },
        { name: 'iPhone 16 Plus', w: 430, h: 932 },
        { name: 'iPhone Air', w: 420, h: 912 }
    ],
    Tablet: [
        { name: 'iPad mini 8.3', w: 744, h: 1133 },
        { name: 'iPad Pro 11"', w: 834, h: 1194 }
    ],
    Desktop: [
        { name: 'MacBook Pro 14"', w: 1512, h: 982 },
        { name: 'MacBook Pro 16"', w: 1728, h: 1117 }
    ],
    Paper: [
        { name: 'A4', w: 595, h: 842 },
        { name: 'A5', w: 420, h: 595 }
    ],
    Archive: []
};

(window as any).toggleFrameCategory = (catName: string): void => {
    openCategory = openCategory === catName ? null : catName;
    renderRightPanel();
};

(window as any).createPresetFrame = (name: string, w: number, h: number): void => {
    saveState();
    const center = screenToWorld(canvas.getBoundingClientRect().left + canvas.clientWidth / 2, canvas.getBoundingClientRect().top + canvas.clientHeight / 2);
    const frame: DesignObject = normalizeObject({
        id: uid(), type: 'frame', name, x: center.x - w / 2, y: center.y - h / 2,
        w, h, fill: '#FFFFFF', opacity: '100%', radius: '0', parentId: null, clipContent: false
    });
    const parent = findDeepestContainerAt(center, frame.id);
    if (parent && parent.id !== frame.id) frame.parentId = parent.id;
    objects.push(frame);
    activeObj = frame;
    syncActive();
    renderRightPanel();
    updateLayersPanel();
    draw();
    (window as any).selectMainTool(1, '<i class="fa-solid fa-paper-plane"></i>', 'Move', 'Page');
};

function getObjectBounds(obj: DesignObject) {
    const p1 = worldToScreen(obj.x, obj.y);
    const p2 = worldToScreen(obj.x + obj.w, obj.y + obj.h);
    return { left: Math.min(p1.x, p2.x), right: Math.max(p1.x, p2.x), top: Math.min(p1.y, p2.y), bottom: Math.max(p1.y, p2.y) };
}

function getInteractionZone(obj: DesignObject, mx: number, my: number): string | null {
    if (!obj) return null;
    const bounds = getObjectBounds(obj);
    const half = 8;
    const corners = {
        TL: { x: bounds.left, y: bounds.top }, TR: { x: bounds.right, y: bounds.top },
        BL: { x: bounds.left, y: bounds.bottom }, BR: { x: bounds.right, y: bounds.bottom }
    };
    for (const key of Object.keys(corners)) {
        const h = (corners as any)[key];
        if (mx >= h.x - half && mx <= h.x + half && my >= h.y - half && my <= h.y + half) return key;
    }
    const tolerance = 6;
    if (Math.abs(mx - bounds.left) <= tolerance && my >= bounds.top - tolerance && my <= bounds.bottom + tolerance) return 'ML';
    if (Math.abs(mx - bounds.right) <= tolerance && my >= bounds.top - tolerance && my <= bounds.bottom + tolerance) return 'MR';
    if (Math.abs(my - bounds.top) <= tolerance && mx >= bounds.left - tolerance && mx <= bounds.right + tolerance) return 'TC';
    if (Math.abs(my - bounds.bottom) <= tolerance && mx >= bounds.left - tolerance && mx <= bounds.right + tolerance) return 'BC';
    const wp = screenToWorld(canvas.getBoundingClientRect().left + mx, canvas.getBoundingClientRect().top + my);
    return containsPoint(obj, wp) ? 'MOVE' : null;
}

function getHitObject(worldPos: { x: number; y: number }): DesignObject | null {
    const candidates = objects.filter(o => o.visible !== false && containsPoint(o, worldPos));
    candidates.sort((a, b) => {
        const depth = (o: DesignObject) => getAncestors(o).length;
        const d = depth(b) - depth(a);
        if (d !== 0) return d;
        return objects.indexOf(b) - objects.indexOf(a);
    });
    return candidates[0] || null;
}

function beginNewObject(tool: string, worldPos: { x: number; y: number }): void {
    let name = 'Rectangle ' + (objects.filter(o => o.type === tool).length + 1);
    let fill = '#D9D9D9';
    if (tool === 'frame') { name = `Frame ${objects.filter(o => o.type === 'frame').length + 1}`; fill = '#FFFFFF'; }
    if (tool === 'section') { name = `Section ${objects.filter(o => o.type === 'section').length + 1}`; fill = 'rgba(255,255,255,0.4)'; }
    if (tool === 'slice') { name = `Slice ${objects.filter(o => o.type === 'slice').length + 1}`; fill = 'rgba(0,153,255,0.05)'; }
    if (tool === 'ellipse') { name = `Ellipse ${objects.filter(o => o.type === 'ellipse').length + 1}`; fill = '#D9D9D9'; }
    if (tool === 'polygon') { name = `Polygon ${objects.filter(o => o.type === 'polygon').length + 1}`; fill = '#D9D9D9'; }
    if (tool === 'star') { name = `Star ${objects.filter(o => o.type === 'star').length + 1}`; fill = '#D9D9D9'; }
    if (tool === 'line' || tool === 'arrow') { name = `${tool[0].toUpperCase() + tool.slice(1)} ${objects.filter(o => o.type === tool).length + 1}`; }
    saveState();
    activeObj = normalizeObject({ id: uid(), type: tool, name, x: worldPos.x, y: worldPos.y, w: 0, h: 0, fill, opacity: '100%', radius: '0', parentId: null, sides: 6, points: 5, innerRadius: 0.5 });
    syncActive();
    objects.push(activeObj);
    isDrawing = true;
    startMouse = { x: eventMouseX, y: eventMouseY };
}

let eventMouseX = 0;
let eventMouseY = 0;

canvas.addEventListener('mousedown', (e: MouseEvent) => {
    e.stopPropagation();
    eventMouseX = e.clientX;
    eventMouseY = e.clientY;
    const worldPos = screenToWorld(e.clientX, e.clientY);
    const tool = currentTool.toLowerCase();

    if ((tool === 'image' || tool === 'video') && pendingMediaPlacement) {
        beginMediaPlacementObject(pendingMediaPlacement.kind, pendingMediaPlacement.src, worldPos);
        pendingMediaPlacement = null;
        mediaPlacementMode = 'insert';
        draw();
        return;
    }

    if (SHAPE_TOOL_TYPES.has(tool)) {
        beginNewObject(tool, worldPos);
        draw();
        return;
    }

    if (tool === 'move' || tool === 'scale') {
        const hit = getHitObject(worldPos);
        if (hit) {
            activeObj = hit;
            syncActive();
            renderRightPanel();
            updateLayersPanel();
            const rect = canvas.getBoundingClientRect();
            const mx = e.clientX - rect.left;
            const my = e.clientY - rect.top;
            const zone = getInteractionZone(hit, mx, my);
            if (zone && zone !== 'MOVE' && tool === 'move') {
                saveState();
                activeResizeHandle = zone;
                startMouse = { x: e.clientX, y: e.clientY };
                lastDragMouse = { x: e.clientX, y: e.clientY };
                objStart = { x: hit.x, y: hit.y, w: hit.w, h: hit.h };
                return;
            }
            saveState();
            isDraggingObj = true;
            startMouse = { x: e.clientX, y: e.clientY };
            lastDragMouse = { x: e.clientX, y: e.clientY };
            objStart = { x: hit.x, y: hit.y, w: hit.w, h: hit.h };
            return;
        }
        activeObj = null;
        syncActive();
        renderRightPanel();
        updateLayersPanel();
        isPanning = true;
        startMouse = { x: e.clientX, y: e.clientY };
        draw();
        return;
    }

    if (tool === 'hand tool') {
        isPanning = true;
        startMouse = { x: e.clientX, y: e.clientY };
        return;
    }
});

window.addEventListener('mousemove', (e: MouseEvent) => {
    const wp = screenToWorld(e.clientX, e.clientY);
    hoveredObj = getHitObject(wp);

    if (isAltPressed && activeObj) {
        draw();
    }

    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const tool = currentTool.toLowerCase();

    if (tool === 'image' || tool === 'video') {
        canvas.style.cursor = 'crosshair';

        if (isDrawing && activeObj) {
            let dx = wp.x - activeObj.x;
            let dy = wp.y - activeObj.y;
            const ratio = activeMediaRatio > 0 ? activeMediaRatio : 16 / 9;

            /* Keep the source aspect ratio while drawing the placement box. */
            if (e.shiftKey || activeObj.aspectLocked) {
                if (Math.abs(dx) >= Math.abs(dy)) {
                    dy = Math.sign(dy || 1) * Math.abs(dx) / ratio;
                } else {
                    dx = Math.sign(dx || 1) * Math.abs(dy) * ratio;
                }
            }

            activeObj.w = dx;
            activeObj.h = dy;
            updateInputs();
            draw();
        }
        return;
    }

    if (SHAPE_TOOL_TYPES.has(tool)) {
        canvas.style.cursor = 'crosshair';
        if (isDrawing && activeObj) {
            let dx = wp.x - activeObj.x;
            let dy = wp.y - activeObj.y;

            if (activeObj.type === 'line' || activeObj.type === 'arrow') {
                if (Math.abs(dx) >= Math.abs(dy)) {
                    dy = 0;
                } else {
                    dx = 0;
                }
            } else if (e.shiftKey || activeObj.aspectLocked) {
                const size = Math.max(Math.abs(dx), Math.abs(dy));
                dx = (dx < 0 ? -1 : 1) * size;
                dy = (dy < 0 ? -1 : 1) * size;
            }

            activeObj.w = dx;
            activeObj.h = dy;
            draw();
        }
        return;
    }

    if (activeResizeHandle && activeObj) {
        const dx = (e.clientX - startMouse.x) / camera.zoom;
        const dy = (e.clientY - startMouse.y) / camera.zoom;
        const oldX = activeObj.x;
        const oldY = activeObj.y;
        
        let newW = objStart.w;
        let newH = objStart.h;

        if (activeResizeHandle === 'BR') { 
            newW = Math.max(10, objStart.w + dx); 
            newH = Math.max(10, objStart.h + dy); 
        }
        else if (activeResizeHandle === 'TL') { 
            const tentativeW = Math.max(10, objStart.w - dx);
            const tentativeH = Math.max(10, objStart.h - dy);
            activeObj.x = objStart.x + (objStart.w - tentativeW); 
            activeObj.y = objStart.y + (objStart.h - tentativeH); 
            newW = tentativeW; 
            newH = tentativeH; 
        }
        else if (activeResizeHandle === 'MR') newW = Math.max(10, objStart.w + dx);
        else if (activeResizeHandle === 'ML') { 
            const tentativeW = Math.max(10, objStart.w - dx);
            activeObj.x = objStart.x + (objStart.w - tentativeW); 
            newW = tentativeW; 
        }
        else if (activeResizeHandle === 'BC') newH = Math.max(10, objStart.h + dy);
        else if (activeResizeHandle === 'TC') { 
            const tentativeH = Math.max(10, objStart.h - dy);
            activeObj.y = objStart.y + (objStart.h - tentativeH); 
            newH = tentativeH; 
        }
        else if (activeResizeHandle === 'TR') { 
            const tentativeW = Math.max(10, objStart.w + dx);
            const tentativeH = Math.max(10, objStart.h - dy);
            activeObj.y = objStart.y + (objStart.h - tentativeH); 
            newW = tentativeW; 
            newH = tentativeH; 
        }
        else if (activeResizeHandle === 'BL') { 
            const tentativeW = Math.max(10, objStart.w - dx);
            const tentativeH = Math.max(10, objStart.h + dy);
            activeObj.x = objStart.x + (objStart.w - tentativeW); 
            newW = tentativeW; 
            newH = tentativeH; 
        }

        if (activeObj.aspectLocked && ['TL', 'TR', 'BL', 'BR'].includes(activeResizeHandle)) {
            const ratio = objStart.w / objStart.h;
            if (Math.abs(dx) > Math.abs(dy)) {
                newH = Math.max(10, Math.round(newW / ratio));
            } else {
                newW = Math.max(10, Math.round(newH * ratio));
            }
        }

        activeObj.w = newW;
        activeObj.h = newH;

        translateSubtree(activeObj, activeObj.x - oldX, activeObj.y - oldY);
        updateInputs();
        draw();
        return;
    }

    if (isDraggingObj && activeObj) {
        const dx = (e.clientX - lastDragMouse.x) / camera.zoom;
        const dy = (e.clientY - lastDragMouse.y) / camera.zoom;
        activeObj.x += dx;
        activeObj.y += dy;
        translateSubtree(activeObj, dx, dy);
        lastDragMouse = { x: e.clientX, y: e.clientY };
        updatePotentialParentHighlight(e.clientX, e.clientY);
        updateInputs();
        updateLayersPanel();
        draw();
        return;
    }

    if (isPanning) {
        camera.x += e.clientX - startMouse.x;
        camera.y += e.clientY - startMouse.y;
        startMouse = { x: e.clientX, y: e.clientY };
        draw();
        return;
    }

    if (tool === 'move') {
        const hit = getHitObject(wp);
        if (hit) {
            const zone = getInteractionZone(hit, mx, my);
            if (zone && zone !== 'MOVE') canvas.style.cursor = 'nwse-resize';
            else canvas.style.cursor = 'move';
        } else canvas.style.cursor = 'default';
    }
});

window.addEventListener('mouseup', (e: MouseEvent) => {
    if (isDrawing && activeObj) {
        if (activeObj.type !== 'line' && activeObj.type !== 'arrow' && e.shiftKey) {
            activeObj.aspectLocked = true;
        }
        if (activeObj.w < 0) { activeObj.x += activeObj.w; activeObj.w = Math.abs(activeObj.w); }
        if (activeObj.h < 0) { activeObj.y += activeObj.h; activeObj.h = Math.abs(activeObj.h); }
        if (activeObj.w < 2 && activeObj.h < 2) {
            objects = objects.filter(o => o.id !== activeObj!.id);
            activeObj = null;
            syncActive();
        } else {
            assignParent(activeObj);
            updateInputs();
        }

        currentTool = 'move';
        (window as any).setToolState('move');
        document.querySelectorAll('.floating-toolbar .tool-btn').forEach(b => b.classList.remove('active-tool'));
        const moveBtn = document.getElementById('main-tool-1');
        if (moveBtn) { moveBtn.classList.add('active-tool'); moveBtn.innerHTML = '<i class="fa-solid fa-paper-plane"></i>'; }

        renderRightPanel();
        updateLayersPanel();
    }
    if (isDraggingObj && activeObj) {
        clearParentHighlights();
        if (!isContainer(activeObj)) {
            const parent = findBestParentForObject(activeObj);
            activeObj.parentId = parent ? parent.id : null;
        } else {
            const parent = findDeepestContainerAt({ x: activeObj.x + activeObj.w / 2, y: activeObj.y + activeObj.h / 2 }, activeObj.id);
            if (parent && !isDescendant(parent, activeObj.id)) activeObj.parentId = parent.id;
        }
        updateLayersPanel();
        renderRightPanel();
    }
    isPanning = false;
    isDrawing = false;
    if (currentTool === 'image' || currentTool === 'video') {
        currentTool = 'move';
        (window as any).setToolState('move');
        const moveBtn = document.getElementById('main-tool-1');
        if (moveBtn) moveBtn.classList.add('active-tool');
        mediaPlacementMode = 'insert';
    }
    isDraggingObj = false;
    activeResizeHandle = null;
    clearParentHighlights();
    draw();
});

canvas.addEventListener('wheel', (e: WheelEvent) => {
    e.preventDefault();
    const zoomFactor = Math.exp((e.deltaY < 0 ? 1 : -1) * 0.1);
    const mouseX = e.clientX;
    const mouseY = e.clientY;
    camera.x = mouseX - (mouseX - camera.x) * zoomFactor;
    camera.y = mouseY - (mouseY - camera.y) * zoomFactor;
    camera.zoom = Math.max(0.05, Math.min(5, camera.zoom * zoomFactor));
    draw();
}, { passive: false });

function updatePotentialParentHighlight(clientX: number, clientY: number): void {
    clearParentHighlights(false);
    if (!activeObj) return;
    const wp = screenToWorld(clientX, clientY);
    const parent = findDeepestContainerAt(wp, activeObj.id);
    if (parent && !isDescendant(parent, activeObj.id)) {
        parent.isTargetParent = true;
        dropTargetId = parent.id;
        draw();
    }
}

function clearParentHighlights(redraw = true): void {
    objects.forEach(o => o.isTargetParent = false);
    dropTargetId = null;
    if (redraw) draw();
}

function roundedRectPath(context: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
    const radius = Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
    context.beginPath();
    context.roundRect(x, y, w, h, radius);
}

function polygonPath(context: CanvasRenderingContext2D, w: number, h: number, sides: number): void {
    const n = Math.max(3, Math.round(sides));
    const cx = w / 2;
    const cy = h / 2;
    const rx = Math.abs(w) / 2;
    const ry = Math.abs(h) / 2;
    context.beginPath();
    for (let i = 0; i < n; i++) {
        const angle = -Math.PI / 2 + (i * 2 * Math.PI) / n;
        const px = cx + rx * Math.cos(angle);
        const py = cy + ry * Math.sin(angle);
        if (i === 0) context.moveTo(px, py); else context.lineTo(px, py);
    }
    context.closePath();
}

function starPath(context: CanvasRenderingContext2D, w: number, h: number, points: number, innerRatio: number): void {
    const n = Math.max(3, Math.round(points));
    const cx = w / 2;
    const cy = h / 2;
    const rx = Math.abs(w) / 2;
    const ry = Math.abs(h) / 2;
    const ratio = Math.max(0.05, Math.min(0.95, innerRatio));
    context.beginPath();
    for (let i = 0; i < n * 2; i++) {
        const angle = -Math.PI / 2 + (i * Math.PI) / n;
        const r = i % 2 === 0 ? 1 : ratio;
        const px = cx + rx * r * Math.cos(angle);
        const py = cy + ry * r * Math.sin(angle);
        if (i === 0) context.moveTo(px, py); else context.lineTo(px, py);
    }
    context.closePath();
}

function applyFillStyle(obj: DesignObject, w: number, h: number): boolean {
    if (obj.fillType === 'image' || obj.fillType === 'video') {
        const media = getMediaElement(obj);
        if (media) {
            ctx.save();
            ctx.clip();
            drawMediaCover(ctx, media, w, h);
            ctx.restore();
        } else {
            ctx.fillStyle = '#E5E5E5';
            ctx.fill();
        }
        return true;
    }
    if (obj.fillType === 'gradient' && obj.fillGradient) {
        const grad = ctx.createLinearGradient(0, 0, w, h);
        grad.addColorStop(0, obj.fillGradient.color1);
        grad.addColorStop(1, obj.fillGradient.color2);
        ctx.fillStyle = grad;
    } else {
        ctx.fillStyle = obj.fill;
    }
    ctx.fill();
    return true;
}

function hasStroke(obj: DesignObject): boolean {
    return (obj.strokeWidth ?? 1) > 0;
}

function drawObject(obj: DesignObject): void {
    if (obj.visible === false || obj.fillVisible === false) return;
    ctx.save();
    ctx.translate(obj.x + obj.w / 2, obj.y + obj.h / 2);
    ctx.rotate((obj.rotation || 0) * Math.PI / 180);
    ctx.translate(-obj.w / 2, -obj.h / 2);
    ctx.globalAlpha = Math.max(0, Math.min(1, (parseFloat(String(obj.opacity).replace('%', '')) / 100) * ((obj.fillOpacity ?? 100) / 100)));

    if (obj.type === 'ellipse') {
        ctx.beginPath();
        ctx.ellipse(obj.w / 2, obj.h / 2, Math.abs(obj.w / 2), Math.abs(obj.h / 2), 0, 0, Math.PI * 2);
        applyFillStyle(obj, obj.w, obj.h);
        if (obj.isTargetParent || hasStroke(obj)) {
            ctx.strokeStyle = obj.isTargetParent ? '#0D99FF' : (obj.stroke || '#D0D0D0');
            ctx.lineWidth = obj.isTargetParent ? 2.5 : (obj.strokeWidth ?? 1);
            ctx.stroke();
        }
    } else if (obj.type === 'polygon') {
        polygonPath(ctx, obj.w, obj.h, obj.sides ?? 6);
        applyFillStyle(obj, obj.w, obj.h);
        if (obj.isTargetParent || hasStroke(obj)) {
            ctx.strokeStyle = obj.isTargetParent ? '#0D99FF' : (obj.stroke || '#CCCCCC');
            ctx.lineWidth = obj.isTargetParent ? 2.5 : (obj.strokeWidth ?? 1);
            ctx.stroke();
        }
    } else if (obj.type === 'star') {
        starPath(ctx, obj.w, obj.h, obj.points ?? 5, obj.innerRadius ?? 0.5);
        applyFillStyle(obj, obj.w, obj.h);
        if (obj.isTargetParent || hasStroke(obj)) {
            ctx.strokeStyle = obj.isTargetParent ? '#0D99FF' : (obj.stroke || '#CCCCCC');
            ctx.lineWidth = obj.isTargetParent ? 2.5 : (obj.strokeWidth ?? 1);
            ctx.stroke();
        }
    } else if (obj.type === 'line' || obj.type === 'arrow') {
        if (hasStroke(obj)) {
            ctx.strokeStyle = obj.stroke || '#222';
            ctx.lineWidth = obj.strokeWidth ?? 2;
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(obj.w, obj.h);
            ctx.stroke();
            if (obj.type === 'arrow') {
                const angle = Math.atan2(obj.h, obj.w);
                const size = 10;
                ctx.beginPath();
                ctx.moveTo(obj.w, obj.h);
                ctx.lineTo(obj.w - size * Math.cos(angle - Math.PI / 6), obj.h - size * Math.sin(angle - Math.PI / 6));
                ctx.moveTo(obj.w, obj.h);
                ctx.lineTo(obj.w - size * Math.cos(angle + Math.PI / 6), obj.h - size * Math.sin(angle + Math.PI / 6));
                ctx.stroke();
            }
        }
    } else {
        roundedRectPath(ctx, 0, 0, obj.w, obj.h, Number(obj.radius) || 0);
        applyFillStyle(obj, obj.w, obj.h);
        if (obj.isTargetParent || hasStroke(obj)) {
            roundedRectPath(ctx, 0, 0, obj.w, obj.h, Number(obj.radius) || 0);
            ctx.strokeStyle = obj.isTargetParent ? '#0D99FF' : (obj.stroke || '#CCCCCC');
            ctx.lineWidth = obj.isTargetParent ? 2.5 : (obj.strokeWidth ?? 1);
            ctx.stroke();
        }
        if (obj.clipContent && isContainer(obj)) {
            ctx.save();
            roundedRectPath(ctx, 0, 0, obj.w, obj.h, Number(obj.radius) || 0);
            ctx.clip();
            getChildren(obj.id).forEach(child => drawObject(child));
            ctx.restore();
        }
    }

    if (isContainer(obj)) {
        ctx.fillStyle = obj.isTargetParent ? '#0D99FF' : '#777';
        ctx.font = '11px -apple-system, BlinkMacSystemFont, sans-serif';
        ctx.fillText(obj.name, 0, -7);
    }
    ctx.restore();
}

function drawLayoutGuide(obj: DesignObject): void {
    const guide = obj.layoutGuide;
    if (!guide || guide.visible === false) return;
    if (Math.abs(obj.w) < 1 || Math.abs(obj.h) < 1) return;

    const type = guide.type || 'columns';
    const count = Math.max(1, Math.min(100, Math.round(guide.count || 10)));
    const rowCount = Math.max(1, Math.min(100, Math.round(guide.rowCount || 10)));
    const margin = Math.max(0, guide.margin || 0);
    const gutter = Math.max(0, guide.gutter || 0);
    const innerW = Math.max(0, Math.abs(obj.w) - margin * 2);
    const innerH = Math.max(0, Math.abs(obj.h) - margin * 2);
    const lineWidth = Math.max(2, 2 / camera.zoom);

    ctx.save();
    ctx.translate(obj.x + obj.w / 2, obj.y + obj.h / 2);
    ctx.rotate((obj.rotation || 0) * Math.PI / 180);
    ctx.translate(-Math.abs(obj.w) / 2, -Math.abs(obj.h) / 2);

    // Never let the guide extend outside the selected object.
    ctx.beginPath();
    ctx.rect(0, 0, Math.abs(obj.w), Math.abs(obj.h));
    ctx.clip();

    ctx.strokeStyle = guide.color || '#FF0000';
    ctx.lineWidth = 20 / camera.zoom;
    ctx.setLineDash([]);
    ctx.globalAlpha = 0.2;

    const drawVertical = (x: number) => {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, Math.abs(obj.h));
        ctx.stroke();
    };

    const drawHorizontal = (y: number) => {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(Math.abs(obj.w), y);
        ctx.stroke();
    };

    const drawColumns = (columnCount: number, fixedSize: number, alignment: string) => {
        if (columnCount <= 0) return;
        let colWidth = fixedSize;
        let startX = margin;

        if (alignment === 'stretch' || colWidth <= 0) {
            colWidth = Math.max(0, (innerW - gutter * (columnCount - 1)) / columnCount);
            startX = margin;
        } else {
            const total = colWidth * columnCount + gutter * (columnCount - 1);
            if (alignment === 'right') startX = margin + Math.max(0, innerW - total);
            else if (alignment === 'center') startX = margin + Math.max(0, (innerW - total) / 2);
            else startX = margin;
        }

        for (let i = 0; i < columnCount; i++) {
            const x = startX + i * (colWidth + gutter);
            drawVertical(x);
            drawVertical(x + colWidth);
        }
    };

    const drawRows = (rowCountValue: number, fixedSize: number, alignment: string) => {
        if (rowCountValue <= 0) return;
        let rowHeight = fixedSize;
        let startY = margin;

        if (alignment === 'stretch' || rowHeight <= 0) {
            rowHeight = Math.max(0, (innerH - gutter * (rowCountValue - 1)) / rowCountValue);
            startY = margin;
        } else {
            const total = rowHeight * rowCountValue + gutter * (rowCountValue - 1);
            if (alignment === 'right') startY = margin + Math.max(0, innerH - total);
            else if (alignment === 'center') startY = margin + Math.max(0, (innerH - total) / 2);
            else startY = margin;
        }

        for (let i = 0; i < rowCountValue; i++) {
            const y = startY + i * (rowHeight + gutter);
            drawHorizontal(y);
            drawHorizontal(y + rowHeight);
        }
    };

    if (type === 'rows') {
        drawRows(rowCount, guide.size, guide.alignment);
    } else if (type === 'grid') {
        // Grid uses stretch sizing, like a typical design grid.
        drawColumns(count, 0, 'stretch');
        drawRows(rowCount, 0, 'stretch');
    } else {
        drawColumns(count, guide.size, guide.alignment);
    }

    ctx.restore();
}

function draw(): void {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.translate(camera.x, camera.y);
    ctx.scale(camera.zoom, camera.zoom);
    
    const roots = getChildren(null);
    roots.forEach(obj => {
        drawObject(obj);
        if (!obj.clipContent) getChildren(obj.id).forEach(child => drawObjectTree(child));
    });

    // Layout Guide belongs to the selected object itself, not to a child layer.
    if (activeObj?.layoutGuide) drawLayoutGuide(activeObj);

    ctx.restore();

    if (activeObj) {
        ctx.save();
        ctx.translate(camera.x, camera.y);
        ctx.scale(camera.zoom, camera.zoom);

        ctx.translate(activeObj.x + activeObj.w / 2, activeObj.y + activeObj.h / 2);
        ctx.rotate((activeObj.rotation || 0) * Math.PI / 180);
        ctx.translate(-activeObj.w / 2, -activeObj.h / 2);

        ctx.strokeStyle = '#0D99FF';
        ctx.lineWidth = 1.5 / camera.zoom;
        ctx.setLineDash([]);
        ctx.strokeRect(0, 0, activeObj.w, activeObj.h);

        const sz = 8 / camera.zoom;
        const halfSz = sz / 2;
        const handlesLocal = [
            { x: -halfSz, y: -halfSz },
            { x: activeObj.w / 2 - halfSz, y: -halfSz },
            { x: activeObj.w - halfSz, y: -halfSz },
            { x: -halfSz, y: activeObj.h / 2 - halfSz },
            { x: activeObj.w - halfSz, y: activeObj.h / 2 - halfSz },
            { x: -halfSz, y: activeObj.h - halfSz },
            { x: activeObj.w / 2 - halfSz, y: activeObj.h - halfSz },
            { x: activeObj.w - halfSz, y: activeObj.h - halfSz }
        ];

        ctx.fillStyle = '#fff';
        ctx.strokeStyle = '#0D99FF';
        ctx.lineWidth = 1.5 / camera.zoom;
        handlesLocal.forEach(h => {
            ctx.fillRect(h.x, h.y, sz, sz);
            ctx.strokeRect(h.x, h.y, sz, sz);
        });

        const sizeText = `${Math.round(activeObj.w)} × ${Math.round(activeObj.h)}`;
        ctx.font = `${11 / camera.zoom}px -apple-system, BlinkMacSystemFont, sans-serif`;
        const textMetrics = ctx.measureText(sizeText);
        const badgeWidth = textMetrics.width + (12 / camera.zoom);
        const badgeHeight = 20 / camera.zoom;
        const badgeX = activeObj.w / 2 - badgeWidth / 2;
        const badgeY = activeObj.h + (8 / camera.zoom);

        ctx.fillStyle = '#0D99FF';
        ctx.beginPath();
        if (ctx.roundRect) {
            ctx.roundRect(badgeX, badgeY, badgeWidth, badgeHeight, 4 / camera.zoom);
        } else {
            ctx.rect(badgeX, badgeY, badgeWidth, badgeHeight);
        }
        ctx.fill();

        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(sizeText, badgeX + badgeWidth / 2, badgeY + badgeHeight / 2);

        ctx.restore();

        const p1 = worldToScreen(activeObj.x, activeObj.y);
        const p2 = worldToScreen(activeObj.x + activeObj.w, activeObj.y + activeObj.h);
        const minX = Math.min(p1.x, p2.x);
        const maxX = Math.max(p1.x, p2.x);
        const minY = Math.min(p1.y, p2.y);
        const maxY = Math.max(p1.y, p2.y);
        const centerX = (minX + maxX) / 2;
        const centerY = (minY + maxY) / 2;

        ctx.save();
        ctx.strokeStyle = 'rgba(13, 153, 255, 0.5)';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);

        ctx.beginPath();
        ctx.moveTo(centerX, 0);
        ctx.lineTo(centerX, minY);
        ctx.moveTo(centerX, maxY);
        ctx.lineTo(centerX, canvas.height);
        ctx.moveTo(0, centerY);
        ctx.lineTo(minX, centerY);
        ctx.moveTo(maxX, centerY);
        ctx.lineTo(canvas.width, centerY);
        ctx.stroke();
        ctx.restore();
    }

    if (isAltPressed && activeObj) {
        ctx.save();
        ctx.setLineDash([]);
        ctx.strokeStyle = '#F24822';
        ctx.fillStyle = '#F24822';
        ctx.lineWidth = 1;

        const activeBounds = {
            left: activeObj.x,
            right: activeObj.x + activeObj.w,
            top: activeObj.y,
            bottom: activeObj.y + activeObj.h,
            cx: activeObj.x + activeObj.w / 2,
            cy: activeObj.y + activeObj.h / 2
        };

        let targetBounds: { left: number, right: number, top: number, bottom: number };
        if (hoveredObj && hoveredObj.id !== activeObj.id) {
            targetBounds = {
                left: hoveredObj.x,
                right: hoveredObj.x + hoveredObj.w,
                top: hoveredObj.y,
                bottom: hoveredObj.y + hoveredObj.h
            };
        } else {
            const parent = getObjectById(activeObj.parentId);
            targetBounds = parent 
                ? { left: parent.x, right: parent.x + parent.w, top: parent.y, bottom: parent.y + parent.h }
                : { left: -camera.x / camera.zoom, right: (canvas.width - camera.x) / camera.zoom, top: -camera.y / camera.zoom, bottom: (canvas.height - camera.y) / camera.zoom };
        }

        const topDist = Math.round(activeBounds.top - targetBounds.top);
        if (topDist !== 0) {
            const s1 = worldToScreen(activeBounds.cx, targetBounds.top);
            const s2 = worldToScreen(activeBounds.cx, activeBounds.top);
            if (s1.y !== s2.y) {
                ctx.beginPath(); ctx.moveTo(s1.x, s1.y); ctx.lineTo(s2.x, s2.y); ctx.stroke();
                ctx.fillRect(s1.x - 18, (s1.y + s2.y) / 2 - 9, 36, 18);
                ctx.fillStyle = '#fff'; ctx.font = '10px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
                ctx.fillText(String(Math.abs(topDist)), s1.x, (s1.y + s2.y) / 2); ctx.fillStyle = '#F24822';
            }
        }

        const bottomDist = Math.round(targetBounds.bottom - activeBounds.bottom);
        if (bottomDist !== 0) {
            const s1 = worldToScreen(activeBounds.cx, activeBounds.bottom);
            const s2 = worldToScreen(activeBounds.cx, targetBounds.bottom);
            if (s1.y !== s2.y) {
                ctx.beginPath(); ctx.moveTo(s1.x, s1.y); ctx.lineTo(s2.x, s2.y); ctx.stroke();
                ctx.fillRect(s1.x - 18, (s1.y + s2.y) / 2 - 9, 36, 18);
                ctx.fillStyle = '#fff'; ctx.font = '10px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
                ctx.fillText(String(Math.abs(bottomDist)), s1.x, (s1.y + s2.y) / 2); ctx.fillStyle = '#F24822';
            }
        }

        const leftDist = Math.round(activeBounds.left - targetBounds.left);
        if (leftDist !== 0) {
            const s1 = worldToScreen(targetBounds.left, activeBounds.cy);
            const s2 = worldToScreen(activeBounds.left, activeBounds.cy);
            if (s1.x !== s2.x) {
                ctx.beginPath(); ctx.moveTo(s1.x, s1.y); ctx.lineTo(s2.x, s2.y); ctx.stroke();
                ctx.fillRect((s1.x + s2.x) / 2 - 18, s1.y - 9, 36, 18);
                ctx.fillStyle = '#fff'; ctx.font = '10px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
                ctx.fillText(String(Math.abs(leftDist)), (s1.x + s2.x) / 2, s1.y); ctx.fillStyle = '#F24822';
            }
        }

        const rightDist = Math.round(targetBounds.right - activeBounds.right);
        if (rightDist !== 0) {
            const s1 = worldToScreen(activeBounds.right, activeBounds.cy);
            const s2 = worldToScreen(targetBounds.right, activeBounds.cy);
            if (s1.x !== s2.x) {
                ctx.beginPath(); ctx.moveTo(s1.x, s1.y); ctx.lineTo(s2.x, s2.y); ctx.stroke();
                ctx.fillRect((s1.x + s2.x) / 2 - 18, s1.y - 9, 36, 18);
                ctx.fillStyle = '#fff'; ctx.font = '10px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
                ctx.fillText(String(Math.abs(rightDist)), (s1.x + s2.x) / 2, s1.y); ctx.fillStyle = '#F24822';
            }
        }

        ctx.restore();
    }
}

function drawObjectTree(obj: DesignObject): void {
    drawObject(obj);
    if (!obj.clipContent) getChildren(obj.id).forEach(child => drawObjectTree(child));
}

function escapeHtml(value: string): string {
    return String(value).replace(/[&<>'"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#039;', '"': '&quot;' }[ch] as string));
}

function layerIcon(type: string): string {
    const icons: Record<string, string> = {
        frame: 'fa-hashtag', section: 'fa-layer-group', rectangle: 'fa-square', ellipse: 'fa-circle',
        line: 'fa-slash', arrow: 'fa-arrow-up-right', text: 'fa-t', pen: 'fa-pen-nib', pencil: 'fa-pencil',
        slice: 'fa-scissors', image: 'fa-image', polygon: 'fa-draw-polygon', star: 'fa-star', video: 'fa-video'
    };
    return icons[type] || 'fa-square';
}

function layerIconFor(obj: DesignObject): string {
    if (obj.type === 'rectangle' && obj.fillType === 'image') return 'fa-image';
    if (obj.type === 'rectangle' && obj.fillType === 'video') return 'fa-video';
    return layerIcon(obj.type);
}

function renderLayerNode(obj: DesignObject, depth: number): string {
    const children = getChildren(obj.id);
    const hasChildren = children.length > 0;
    const selected = activeObj?.id === obj.id ? ' selected' : '';
    const expanded = hasChildren ? ' expanded' : '';
    const lock = obj.locked ? '<i class="fa-solid fa-lock layer-lock"></i>' : '';
    const visibility = obj.visible === false ? '<i class="fa-solid fa-eye-slash layer-eye"></i>' : '';
    const childHtml = hasChildren ? `<div class="layer-children">${children.slice().reverse().map(c => renderLayerNode(c, depth + 1)).join('')}</div>` : '';
    return `<div class="layer-node-wrap" data-layer-wrap="${obj.id}">
        <div class="layer-row${selected}${expanded}" data-layer-id="${obj.id}" draggable="true" style="padding-left:${8 + depth * 16}px">
            ${hasChildren ? `<button class="layer-chevron" onclick="window.toggleLayerExpanded('${obj.id}', event)"><i class="fa-solid fa-chevron-right"></i></button>` : '<span class="layer-chevron-spacer"></span>'}
            <span class="layer-icon"><i class="fa-solid ${layerIconFor(obj)}"></i></span>
            <span class="layer-name">${escapeHtml(obj.name)}</span>
            <span class="layer-actions">${visibility}${lock}</span>
        </div>
        ${childHtml}
    </div>`;
}

function ensureLayerStyles(): void {
    if (document.getElementById('draftify-layer-styles')) return;
    const style = document.createElement('style');
    style.id = 'draftify-layer-styles';
    style.textContent = `
        @import url('https://fonts.googleapis.com/css2?family=Nunito:wght@600;700;800&display=swap');
        .layers-tree { font-size:12px; user-select:none; }
        .layer-row { height:28px; display:flex; align-items:center; gap:5px; border-radius:4px; cursor:pointer; color:#333; margin:1px 4px; position:relative; }
        .layer-row:hover { background:#f1f1f1; }
        .layer-row.selected { background:#e7f2ff; color:#0d78d4; }
        .layer-row.layer-drop-inside { background:#dbeeff; outline:1px solid #0d99ff; }
        .layer-row.layer-drop-before::before,.layer-row.layer-drop-after::after { content:''; position:absolute; left:8px; right:5px; height:2px; background:#0d99ff; border-radius:2px; }
        .layer-row.layer-drop-before::before { top:-2px; }
        .layer-row.layer-drop-after::after { bottom:-2px; }
        .layer-chevron,.layer-chevron-spacer { width:16px;height:20px;border:0;background:none;padding:0;display:inline-flex;align-items:center;justify-content:center;color:#888;cursor:pointer;flex:none; }
        .layer-row.expanded .layer-chevron i { transform:rotate(90deg); }
        .layer-icon { width:16px;text-align:center;color:#777;flex:none; }
        .layer-name { overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1; }
        .layer-actions { display:flex;gap:5px;color:#999;margin-right:5px; }
        .layer-children { display:block; }
        .layer-children.collapsed { display:none; }
        .layer-row.dragging { opacity:.45; }
        .layer-row.drop-target { background:#dbeeff; box-shadow:inset 0 0 0 1px #0d99ff; }
        .right-accordion { border-bottom:1px solid #eee; }
        .right-accordion-header { display:flex;align-items:center;justify-content:space-between;padding:11px 0;cursor:pointer;font-weight:600;color:#333; }
        .right-accordion-header i { font-size:10px;color:#888;transition:transform .15s; }
        .right-accordion.open .right-accordion-header i { transform:rotate(90deg); }
        .right-accordion-body { padding:0 0 11px; }
        .layout-guide-plus { width:22px;height:22px;border:0;background:transparent;border-radius:4px;color:#666;cursor:pointer;display:inline-flex;align-items:center;justify-content:center; }
        .layout-guide-plus:hover:not(:disabled) { background:#f2f2f2;color:#222; }
        .layout-guide-plus:disabled { opacity:.35;cursor:default; }
        .rp-input:disabled { color:#aaa;background:#f7f7f7;cursor:not-allowed; }
        .rp-row { display:flex;align-items:center;gap:6px;margin-bottom:7px; }
        .rp-label { color:#777;min-width:72px; }
        .rp-input { min-width:0;flex:1;background:#f5f5f5;border:1px solid #e4e4e4;border-radius:5px;padding:6px 7px;font-size:11px;outline:none; }
        .rp-input:focus { border-color:#0d99ff; }
        .rp-grid2 { display:grid;grid-template-columns:1fr 1fr;gap:6px; }
        .rp-button { border:1px solid #ddd;background:#fff;border-radius:5px;padding:6px 8px;font-size:11px;cursor:pointer; }
        .rp-button:hover { background:#f4f4f4; }
        .rp-check { display:flex;align-items:center;gap:7px;font-size:11px;color:#555;margin:7px 0; }
        .rp-color { width:30px;height:26px;border:1px solid #ddd;border-radius:5px;padding:0;background:transparent; }
        .rp-slider-row { display:flex;align-items:center;gap:8px;margin-bottom:8px; }
        .rp-slider-row input[type="range"] { flex:1; }
        .rp-slider-val { width:30px;text-align:right;font-size:11px;color:#555; }
        .tool-context { padding:8px 0 12px;font-size:11px;color:#777; }
        .media-thumb { width:100%;height:80px;border-radius:6px;background-size:cover;background-position:center;border:1px solid #e4e4e4;margin-bottom:8px;position:relative;overflow:hidden; }
        .media-thumb video { width:100%;height:100%;object-fit:cover; }
    `;
    document.head.appendChild(style);
}

(window as any).toggleLayerExpanded = (id: string, event?: MouseEvent): void => {
    event?.stopPropagation();
    const wrap = document.querySelector(`[data-layer-wrap="${id}"]`);
    const children = wrap?.querySelector(':scope > .layer-children') as HTMLElement | null;
    const row = wrap?.querySelector(':scope > .layer-row') as HTMLElement | null;
    if (!children || !row) return;
    const hidden = children.style.display === 'none';
    children.style.display = hidden ? 'block' : 'none';
    row.classList.toggle('expanded', hidden);
};

function selectLayer(id: string): void {
    const obj = getObjectById(id);
    if (!obj) return;
    activeObj = obj;
    syncActive();
    currentTool = 'move';
    (window as any).setToolState('move');
    renderRightPanel();
    updateLayersPanel();
    draw();
}

function installLayerDnD(): void {
    const container = document.querySelector('.left-panel .panel-section:nth-child(2)') as HTMLElement | null;
    if (!container || container.dataset.dndInstalled === '1') return;
    container.dataset.dndInstalled = '1';
    container.addEventListener('click', (e) => {
        const target = e.target as HTMLElement;
        if (target.closest('.layer-chevron')) return;
        const row = target.closest('.layer-row') as HTMLElement | null;
        if (row?.dataset.layerId) selectLayer(row.dataset.layerId);
    });
    container.addEventListener('dragstart', (e) => {
        const row = (e.target as HTMLElement).closest('.layer-row') as HTMLElement | null;
        if (!row?.dataset.layerId) return;
        dragLayerId = row.dataset.layerId;
        row.classList.add('dragging');
        e.dataTransfer?.setData('text/plain', dragLayerId);
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
    });
    container.addEventListener('dragover', (e) => {
        e.preventDefault();
        const row = (e.target as HTMLElement).closest('.layer-row') as HTMLElement | null;
        if (!row?.dataset.layerId || !dragLayerId || row.dataset.layerId === dragLayerId) return;
        const target = getObjectById(row.dataset.layerId);
        const dragged = getObjectById(dragLayerId);
        if (!target || !dragged || target.id === dragged.id || isDescendant(target, dragged.id)) return;
        document.querySelectorAll('.layer-row').forEach(r => r.classList.remove('layer-drop-inside','layer-drop-before','layer-drop-after'));
        const rect = row.getBoundingClientRect();
        const ratio = (e.clientY - rect.top) / rect.height;
        if (isContainer(target) && ratio > .25 && ratio < .75) {
            row.classList.add('layer-drop-inside');
            dropMode = 'inside';
        } else if (ratio <= .5) {
            row.classList.add('layer-drop-before');
            dropMode = 'before';
        } else {
            row.classList.add('layer-drop-after');
            dropMode = 'after';
        }
        dropTargetId = target.id;
    });
    container.addEventListener('drop', (e) => {
        e.preventDefault();
        const targetId = dropTargetId;
        const draggedId = dragLayerId;
        if (!targetId || !draggedId || targetId === draggedId) return clearLayerDnD();
        const dragged = getObjectById(draggedId);
        const target = getObjectById(targetId);
        if (!dragged || !target || isDescendant(target, dragged.id)) return clearLayerDnD();
        saveState();
        if (dropMode === 'inside' && isContainer(target)) {
            dragged.parentId = target.id;
            const centerX = target.x + Math.min(Math.max((target.w - dragged.w) / 2, 12), Math.max(12, target.w - dragged.w - 12));
            const centerY = target.y + Math.min(Math.max((target.h - dragged.h) / 2, 12), Math.max(12, target.h - dragged.h - 12));
            const dx = centerX - dragged.x;
            const dy = centerY - dragged.y;
            moveObjectAndChildren(dragged, dx, dy);
        } else {
            dragged.parentId = target.parentId || null;
            const targetIndex = objects.indexOf(target);
            const draggedIndex = objects.indexOf(dragged);
            if (draggedIndex >= 0) objects.splice(draggedIndex, 1);
            const newTargetIndex = objects.indexOf(target);
            objects.splice(dropMode === 'before' ? newTargetIndex : newTargetIndex + 1, 0, dragged);
        }
        activeObj = dragged;
        syncActive();
        renderRightPanel();
        updateLayersPanel();
        draw();
        clearLayerDnD();
    });
    container.addEventListener('dragend', () => clearLayerDnD());
}

function clearLayerDnD(): void {
    document.querySelectorAll('.layer-row').forEach(r => r.classList.remove('dragging','layer-drop-inside','layer-drop-before','layer-drop-after'));
    dragLayerId = null;
    dropTargetId = null;
    dropMode = null;
}

function updateLayersPanel(): void {
    ensureLayerStyles();
    const layerContainer = document.querySelector('.left-panel .panel-section:nth-child(2)') as HTMLElement | null;
    if (!layerContainer) return;
    layerContainer.innerHTML = `<div class="panel-title">Layers</div><div class="layers-tree">${getChildren(null).slice().reverse().map(obj => renderLayerNode(obj, 0)).join('')}</div>`;
    installLayerDnD();
}

function makeAccordion(title: string, key: string, body: string, open = true): string {
    return `<div class="right-accordion ${open ? 'open' : ''}" data-accordion="${key}">
        <div class="right-accordion-header" onclick="window.toggleRightAccordion('${key}', event)"><span>${title}</span><i class="fa-solid fa-chevron-right"></i></div>
        <div class="right-accordion-body" style="display:${open ? 'block' : 'none'}">${body}</div>
    </div>`;
}

(window as any).toggleRightAccordion = (key: string, event?: MouseEvent): void => {
    event?.stopPropagation();
    const el = document.querySelector(`[data-accordion="${key}"]`) as HTMLElement | null;
    if (!el) return;
    const body = el.querySelector('.right-accordion-body') as HTMLElement | null;
    const open = el.classList.toggle('open');
    if (body) body.style.display = open ? 'block' : 'none';
};

function selectedObjectTitle(): string {
    return activeObj ? escapeHtml(activeObj.name) : 'Design';
}

function positionPanel(): string {
    if (!activeObj) return `<div class="tool-context">Select an object to edit its position.</div>`;
    return `
        <div style="font-size:11px;font-weight:600;color:#777;margin-bottom:6px">Alignment</div>
        <div style="display:grid;grid-template-columns:repeat(6, 1fr);gap:2px;margin-bottom:12px;background:#f5f5f5;padding:3px;border-radius:6px;">
            <button class="rp-button" title="Align left" onclick="window.alignObject('left')" style="border:none;background:none;padding:6px;cursor:pointer;border-radius:4px;"><i class="fa-solid fa-align-left"></i></button>
            <button class="rp-button" title="Align horizontal centers" onclick="window.alignObject('h-center')" style="border:none;background:none;padding:6px;cursor:pointer;border-radius:4px;"><i class="fa-solid fa-arrows-split-up-and-left" style="transform:rotate(90deg)"></i></button>
            <button class="rp-button" title="Align right" onclick="window.alignObject('right')" style="border:none;background:none;padding:6px;cursor:pointer;border-radius:4px;"><i class="fa-solid fa-align-right"></i></button>
            <button class="rp-button" title="Align top" onclick="window.alignObject('top')" style="border:none;background:none;padding:6px;cursor:pointer;border-radius:4px;"><i class="fa-solid fa-align-justify" style="transform:rotate(90deg)"></i></button>
            <button class="rp-button" title="Align vertical centers" onclick="window.alignObject('v-center')" style="border:none;background:none;padding:6px;cursor:pointer;border-radius:4px;"><i class="fa-solid fa-arrows-split-up-and-left"></i></button>
            <button class="rp-button" title="Align bottom" onclick="window.alignObject('bottom')" style="border:none;background:none;padding:6px;cursor:pointer;border-radius:4px;"><i class="fa-solid fa-align-justify" style="transform:rotate(270deg)"></i></button>
        </div>
        <div style="font-size:11px;font-weight:600;color:#777;margin-bottom:6px">Position</div>
        <div class="rp-grid2">
            <div class="rp-row"><span class="rp-label">X</span><input class="rp-input" id="input-x" type="number" value="${Math.round(activeObj.x)}" onchange="updateObjFromInputs()"></div>
            <div class="rp-row"><span class="rp-label">Y</span><input class="rp-input" id="input-y" type="number" value="${Math.round(activeObj.y)}" onchange="updateObjFromInputs()"></div>
        </div>
        <div class="rp-row" style="margin-top:8px"><span class="rp-label">Rotation</span><input class="rp-input" type="number" value="${activeObj.rotation || 0}" onchange="updateObjRotation(this.value)"><span>°</span></div>
    `;
}

(window as any).alignObject = (mode: string): void => {
    if (!activeObj) return;
    saveState();
    const parent = getObjectById(activeObj.parentId);
    const bounds = parent ? { x: parent.x, y: parent.y, w: parent.w, h: parent.h } : { x: 0, y: 0, w: canvas.width / camera.zoom, h: canvas.height / camera.zoom };

    if (mode === 'left') activeObj.x = bounds.x;
    if (mode === 'h-center') activeObj.x = bounds.x + (bounds.w - activeObj.w) / 2;
    if (mode === 'right') activeObj.x = bounds.x + bounds.w - activeObj.w;
    if (mode === 'top') activeObj.y = bounds.y;
    if (mode === 'v-center') activeObj.y = bounds.y + (bounds.h - activeObj.h) / 2;
    if (mode === 'bottom') activeObj.y = bounds.y + bounds.h - activeObj.h;

    updateInputs();
    draw();
};

function layoutPanel(): string {
    if (!activeObj) return `<div class="tool-context">Layout controls appear when an object is selected.</div>`;
    const flow = activeObj.flow || 'None';
    const isLocked = Boolean(activeObj.aspectLocked);
    return `
        <div style="font-size:11px;font-weight:600;color:#777;margin-bottom:6px">Flow</div>
        <div style="display:grid;grid-template-columns:repeat(4, 1fr);gap:4px;margin-bottom:12px;background:#f5f5f5;padding:3px;border-radius:6px;">
            <button class="rp-button" onclick="window.setObjectProp('flow', 'None')" title="None" style="border:${flow === 'None' ? '1px solid #0d99ff' : 'none'};background:${flow === 'None' ? '#fff' : 'none'};padding:6px;cursor:pointer;border-radius:4px;"><i class="fa-solid fa-shapes"></i></button>
            <button class="rp-button" onclick="window.setObjectProp('flow', 'Vertical')" title="Vertical" style="border:${flow === 'Vertical' ? '1px solid #0d99ff' : 'none'};background:${flow === 'Vertical' ? '#fff' : 'none'};padding:6px;cursor:pointer;border-radius:4px;"><i class="fa-solid fa-arrow-down-long"></i></button>
            <button class="rp-button" onclick="window.setObjectProp('flow', 'Horizontal')" title="Horizontal" style="border:${flow === 'Horizontal' ? '1px solid #0d99ff' : 'none'};background:${flow === 'Horizontal' ? '#fff' : 'none'};padding:6px;cursor:pointer;border-radius:4px;"><i class="fa-solid fa-arrow-right-long"></i></button>
            <button class="rp-button" title="Grid" style="border:none;background:none;padding:6px;cursor:pointer;border-radius:4px;"><i class="fa-solid fa-table-cells"></i></button>
        </div>
        <div style="font-size:11px;font-weight:600;color:#777;margin-bottom:6px">Dimensions</div>
        <div style="display:flex;align-items:center;gap:6px;margin-bottom:8px;">
            <div style="display:flex;align-items:center;background:#f5f5f5;border:1px solid #e4e4e4;border-radius:5px;padding:4px 7px;flex:1;font-size:11px;">
                <span style="color:#777;margin-right:6px;font-weight:500;">W</span>
                <input id="input-w" type="number" value="${Math.round(activeObj.w)}" oninput="window.updateDimensionsFromInput('w', this.value)" style="border:none;background:transparent;width:100%;outline:none;font-size:11px;">
            </div>
            <div style="display:flex;align-items:center;background:#f5f5f5;border:1px solid #e4e4e4;border-radius:5px;padding:4px 7px;flex:1;font-size:11px;">
                <span style="color:#777;margin-right:6px;font-weight:500;">H</span>
                <input id="input-h" type="number" value="${Math.round(activeObj.h)}" oninput="window.updateDimensionsFromInput('h', this.value)" style="border:none;background:transparent;width:100%;outline:none;font-size:11px;">
            </div>
            <button class="rp-button" onclick="window.toggleAspectLock()" title="${isLocked ? 'Unlock aspect ratio' : 'Lock aspect ratio'}" style="padding:6px 9px;cursor:pointer;background:${isLocked ? '#e7f2ff' : '#fff'};border:1px solid ${isLocked ? '#0d99ff' : '#e4e4e4'};border-radius:5px;color:${isLocked ? '#0d99ff' : '#555'}">
                <i class="fa-solid ${isLocked ? 'fa-lock' : 'fa-lock-open'}"></i>
            </button>
        </div>
        <div class="rp-check"><input type="checkbox" ${activeObj.clipContent ? 'checked' : ''} onchange="toggleClipContent()"> <span>Clip content</span></div>
    `;
}

function scalePanel(): string {
    if (!activeObj) return `<div class="tool-context">Select an object to scale.</div>`;
    const currentScale = (activeObj.w / (activeObj.baseW || activeObj.w)).toFixed(2);
    const anchor = activeObj.anchor || 'C';

    const getBtnStyle = (pos: string) => {
        const isSelected = anchor === pos;
        return isSelected 
            ? 'background:#0d99ff;color:#fff;border-color:#0d99ff;padding:4px;border-radius:4px;cursor:pointer;' 
            : 'background:#fff;color:#333;border:1px solid #ddd;padding:4px;border-radius:4px;cursor:pointer;';
    };

    return `
        <div class="rp-grid2" style="margin-bottom:8px;">
            <div class="rp-row"><span class="rp-label">Width</span><input class="rp-input" id="scale-input-w" type="number" value="${Math.round(activeObj.w)}" oninput="window.updateScaleFromInput('w', this.value)"></div>
            <div class="rp-row"><span class="rp-label">Height</span><input class="rp-input" id="scale-input-h" type="number" value="${Math.round(activeObj.h)}" oninput="window.updateScaleFromInput('h', this.value)"></div>
        </div>
        <div style="font-size:11px;font-weight:600;color:#777;margin-bottom:6px">Scale</div>
        <div class="rp-row" style="margin-bottom:12px;">
            <select class="rp-input" onchange="window.updateScaleMultiplier(this.value)">
                <option value="0.5" ${currentScale === '0.5' ? 'selected' : ''}>0.5x</option>
                <option value="1" ${currentScale === '1.00' || currentScale === '1' ? 'selected' : ''}>1x</option>
                <option value="2" ${currentScale === '2.00' || currentScale === '2' ? 'selected' : ''}>2x</option>
            </select>
        </div>
        <div style="font-size:11px;font-weight:600;color:#777;margin-bottom:6px">Anchor point</div>
        <div style="display:grid;grid-template-columns:repeat(3, 28px);gap:4px;justify-content:center;background:#f5f5f5;padding:8px;border-radius:6px;">
            <button style="${getBtnStyle('TL')}" onclick="window.setAnchor('TL')">·</button>
            <button style="${getBtnStyle('TC')}" onclick="window.setAnchor('TC')">·</button>
            <button style="${getBtnStyle('TR')}" onclick="window.setAnchor('TR')">·</button>
            <button style="${getBtnStyle('ML')}" onclick="window.setAnchor('ML')">·</button>
            <button style="${getBtnStyle('C')}" onclick="window.setAnchor('C')">■</button>
            <button style="${getBtnStyle('MR')}" onclick="window.setAnchor('MR')">·</button>
            <button style="${getBtnStyle('BL')}" onclick="window.setAnchor('BL')">·</button>
            <button style="${getBtnStyle('BC')}" onclick="window.setAnchor('BC')">·</button>
            <button style="${getBtnStyle('BR')}" onclick="window.setAnchor('BR')">·</button>
        </div>
    `;
}

function shapePropertiesPanel(): string {
    if (!activeObj) return '';
    if (activeObj.type === 'polygon') {
        const sides = activeObj.sides ?? 6;
        return `
            <div class="rp-slider-row">
                <span class="rp-label">Sides</span>
                <input type="range" min="3" max="24" step="1" value="${sides}" oninput="window.updatePolygonSides(this.value); this.nextElementSibling.textContent=this.value;">
                <span class="rp-slider-val">${sides}</span>
            </div>
        `;
    }
    if (activeObj.type === 'star') {
        const points = activeObj.points ?? 5;
        const ratioPct = Math.round((activeObj.innerRadius ?? 0.5) * 100);
        return `
            <div class="rp-slider-row">
                <span class="rp-label">Points</span>
                <input type="range" min="3" max="24" step="1" value="${points}" oninput="window.updateStarPoints(this.value); this.nextElementSibling.textContent=this.value;">
                <span class="rp-slider-val">${points}</span>
            </div>
            <div class="rp-slider-row">
                <span class="rp-label">Ratio</span>
                <input type="range" min="5" max="95" step="1" value="${ratioPct}" oninput="window.updateStarRatio(this.value); this.nextElementSibling.textContent=this.value+'%';">
                <span class="rp-slider-val">${ratioPct}%</span>
            </div>
        `;
    }
    return '';
}

function appearancePanel(): string {
    if (!activeObj) return `<div class="tool-context">Appearance controls appear when an object is selected.</div>`;
    const shapeExtras = shapePropertiesPanel();
    const cornerRow = (activeObj.type === 'polygon' || activeObj.type === 'star' || activeObj.type === 'ellipse')
        ? ''
        : `<div class="rp-row"><span class="rp-label">Corner radius</span><input class="rp-input" type="number" value="${activeObj.radius || 0}" onchange="updateObjRadius(this.value)"></div>`;
    return `
        <div class="rp-row"><span class="rp-label">Opacity</span><input class="rp-input" type="text" value="${escapeHtml(activeObj.opacity)}" onchange="updateObjOpacity(this.value)"></div>
        ${cornerRow}
        ${shapeExtras}
    `;
}

function fillPanel(): string {
    if (!activeObj) return `<div class="tool-context">No selection.</div>`;
    const fColor = activeObj.fill || '#D9D9D9';
    const fOpacity = activeObj.fillOpacity ?? 100;
    const isVisible = activeObj.fillVisible !== false;
    const isMedia = activeObj.fillType === 'image' || activeObj.fillType === 'video';
    const isVideo = activeObj.fillType === 'video';
    const mediaSrc = isVideo ? activeObj.fillVideo : activeObj.fillImage;

    const swatchColor = /^#([0-9a-f]{6})$/i.test(fColor) ? fColor : '#d9d9d9';

    const mediaThumb = isMedia
        ? (mediaSrc
            ? (isVideo
                ? `<div class="media-thumb"><video src="${mediaSrc}" muted loop autoplay playsinline></video></div>`
                : `<div class="media-thumb" style="background-image:url('${mediaSrc}')"></div>`)
            : `<div class="media-thumb" style="display:flex;align-items:center;justify-content:center;color:#aaa;"><i class="fa-solid ${isVideo ? 'fa-video' : 'fa-image'}"></i></div>`)
        : '';

    return `
        <div class="rp-row">
            <input class="rp-color" type="color" value="${swatchColor}" ${isMedia ? 'disabled' : ''} oninput="updateObjFill(this.value)">
            <input class="rp-input" type="text" value="${escapeHtml(isMedia ? (isVideo ? 'Video' : 'Image') : fColor)}" ${isMedia ? 'readonly' : ''} oninput="updateObjFill(this.value)">
            <input class="rp-input" type="number" value="${fOpacity}" min="0" max="100" oninput="updateFillOpacity(this.value)" style="width:42px;flex:none;">
            <span style="font-size:10px;color:#777;">%</span>
            <i class="fa-solid ${isVisible ? 'fa-eye' : 'fa-eye-slash'}" style="cursor:pointer;color:#777;padding:0 4px;" onclick="window.toggleFillVisibility(event)" title="Toggle visibility"></i>
            <i class="fa-solid fa-minus" style="cursor:pointer;color:#999;" onclick="window.updateObjFill('transparent')" title="Remove fill"></i>
        </div>
        ${mediaThumb}
        <div class="rp-row" style="gap:6px;">
            <button class="rp-button" style="flex:1" onclick="window.chooseMediaFile('image')">${isMedia && !isVideo ? 'Replace image' : 'Use image'}</button>
            <button class="rp-button" style="flex:1" onclick="window.chooseMediaFile('video')">${isMedia && isVideo ? 'Replace video' : 'Use video'}</button>
            ${isMedia ? `<button class="rp-button" onclick="window.setFillSolid()" title="Back to solid color"><i class="fa-solid fa-square"></i></button>` : ''}
        </div>
    `;
}

(window as any).setFillSolid = (): void => {
    if (!activeObj) return;
    saveState();
    activeObj.fillType = 'solid';
    renderRightPanel();
    draw();
};

function strokePanel(): string {
    if (!activeObj) return `<div class="tool-context">No selection.</div>`;
    return `<div class="rp-row"><span class="rp-label">Stroke</span><input class="rp-color" type="color" value="${/^#([0-9a-f]{6})$/i.test(activeObj.stroke || '') ? activeObj.stroke : '#cccccc'}" oninput="updateObjStroke(this.value)"><input class="rp-input" type="text" value="${escapeHtml(activeObj.stroke || '')}" oninput="updateObjStroke(this.value)"></div>
    <div class="rp-row"><span class="rp-label">Weight</span><input class="rp-input" type="number" value="${activeObj.strokeWidth || 1}" onchange="updateObjStrokeWidth(this.value)"></div>`;
}

function effectsPanel(): string {
    return `<div class="rp-row"><button class="rp-button" onclick="window.addEffect()">+ Add effect</button></div><div class="tool-context">Drop shadow, inner shadow, layer blur and background blur.</div>`;
}

(window as any).addEffect = (): void => {
    if (!activeObj) return;
    saveState();
    activeObj.effects = activeObj.effects || [];
    activeObj.effects.push({ type: 'Drop shadow', enabled: true });
    renderRightPanel();
};

function layoutGuidePanel(): string {
    if (!activeObj) return `<div class="tool-context">Select an object to add a layout guide.</div>`;

    const guide = activeObj.layoutGuide;
    if (!guide) {
        return `<div class="tool-context">Add columns, rows or a grid to the selected object.</div>
            <div class="rp-row"><button class="rp-button" style="width:100%" onclick="window.addLayoutGuide()">+ Add layout guide</button></div>`;
    }

    const type = guide.type || 'columns';
    const count = guide.count || 10;
    const rowCount = guide.rowCount || 10;
    const alignment = guide.alignment || 'stretch';
    const sizeLabel = type === 'rows' ? 'Height' : 'Width';
    const sizeValue = Math.round(guide.size || 0);
    const isStretch = alignment === 'stretch';

    return `
        <div class="layout-guide-controls">
            <div class="rp-row" style="margin-bottom:8px;">
                <select class="rp-input" style="flex:1;" onchange="window.updateLayoutGuide('type', this.value)">
                    <option value="columns" ${type === 'columns' ? 'selected' : ''}>Columns</option>
                    <option value="rows" ${type === 'rows' ? 'selected' : ''}>Rows</option>
                    <option value="grid" ${type === 'grid' ? 'selected' : ''}>Grid</option>
                </select>
                <input class="rp-input" style="width:72px;flex:none;" type="number" min="1" max="100" value="${type === 'rows' ? rowCount : count}" onchange="window.updateLayoutGuide('${type === 'rows' ? 'rowCount' : 'count'}', this.value)">
                <button class="rp-button" style="width:32px;padding:6px 0;" title="${guide.visible !== false ? 'Hide guide' : 'Show guide'}" onclick="window.toggleLayoutGuideVisibility()"><i class="fa-regular ${guide.visible !== false ? 'fa-eye' : 'fa-eye-slash'}"></i></button>
                <button class="rp-button" style="width:32px;padding:6px 0;color:#777;" title="Remove layout guide" onclick="window.removeLayoutGuide()"><i class="fa-solid fa-minus"></i></button>
            </div>

            ${type === 'grid' ? `
                <div class="rp-grid2">
                    <div class="rp-row"><span class="rp-label">Columns</span><input class="rp-input" type="number" min="1" max="100" value="${count}" onchange="window.updateLayoutGuide('count', this.value)"></div>
                    <div class="rp-row"><span class="rp-label">Rows</span><input class="rp-input" type="number" min="1" max="100" value="${rowCount}" onchange="window.updateLayoutGuide('rowCount', this.value)"></div>
                </div>
            ` : `
                <div class="rp-row">
                    <span class="rp-label">Alignment</span>
                    <select class="rp-input" onchange="window.updateLayoutGuide('alignment', this.value)">
                        <option value="left" ${alignment === 'left' ? 'selected' : ''}>Left</option>
                        <option value="right" ${alignment === 'right' ? 'selected' : ''}>Right</option>
                        <option value="center" ${alignment === 'center' ? 'selected' : ''}>Center</option>
                        <option value="stretch" ${alignment === 'stretch' ? 'selected' : ''}>Stretch</option>
                    </select>
                </div>
                <div class="rp-row">
                    <span class="rp-label">${sizeLabel}</span>
                    <input class="rp-input" type="number" min="0" value="${sizeValue}" ${isStretch ? 'disabled' : ''} onchange="window.updateLayoutGuide('size', this.value)">
                    ${isStretch ? '<span style="font-size:10px;color:#aaa;">Auto</span>' : ''}
                </div>
            `}

            <div class="rp-row">
                <span class="rp-label">Margin</span>
                <input class="rp-input" type="number" min="0" value="${Math.round(guide.margin || 0)}" onchange="window.updateLayoutGuide('margin', this.value)">
            </div>
            <div class="rp-row">
                <span class="rp-label">Gutter</span>
                <input class="rp-input" type="number" min="0" value="${Math.round(guide.gutter || 0)}" onchange="window.updateLayoutGuide('gutter', this.value)">
            </div>
            <div class="rp-row">
                <span class="rp-label">Color</span>
                <input class="rp-color" type="color" value="${/^#[0-9a-f]{6}$/i.test(guide.color || '') ? guide.color : '#F24822'}" oninput="window.updateLayoutGuide('color', this.value)">
                <input class="rp-input" type="text" value="${escapeHtml(guide.color || '#F24822')}" onchange="window.updateLayoutGuide('color', this.value)">
            </div>
        </div>
    `;
}

function makeLayoutGuideAccordion(): string {
    const guide = activeObj?.layoutGuide;
    const hasGuide = !!guide;
    const headerButton = activeObj
        ? `<button class="layout-guide-plus" title="${hasGuide ? 'Layout guide already added' : 'Add layout guide'}" ${hasGuide ? 'disabled' : ''} onclick="event.stopPropagation(); window.addLayoutGuide()"><i class="fa-solid fa-plus"></i></button>`
        : '';

    return `<div class="right-accordion ${hasGuide ? 'open' : ''}" data-accordion="layout-guide">
        <div class="right-accordion-header"><span onclick="window.toggleRightAccordion('layout-guide', event)">Layout guide</span>${headerButton}</div>
        <div class="right-accordion-body" style="display:${hasGuide ? 'block' : 'none'}">${layoutGuidePanel()}</div>
    </div>`;
}

(window as any).addLayoutGuide = (): void => {
    if (!activeObj) return;
    saveState();
    activeObj.layoutGuide = {
        type: 'columns',
        count: 10,
        rowCount: 10,
        color: '#F24822',
        alignment: 'stretch',
        size: 0,
        margin: 0,
        gutter: 20,
        visible: true
    };
    renderRightPanel();
    draw();
};

(window as any).updateLayoutGuide = (property: keyof LayoutGuideConfig, value: string): void => {
    if (!activeObj) return;
    if (!activeObj.layoutGuide) return;

    saveState();
    const guide = activeObj.layoutGuide;

    if (property === 'type') {
        guide.type = value === 'rows' || value === 'grid' ? value : 'columns';
        if (guide.type === 'columns' && guide.count < 1) guide.count = 10;
        if (guide.type === 'rows' && guide.rowCount < 1) guide.rowCount = 10;
    } else if (property === 'alignment') {
        guide.alignment = value === 'left' || value === 'right' || value === 'center' ? value : 'stretch';
    } else if (property === 'color') {
        guide.color = value || '#F24822';
    } else if (property === 'count' || property === 'rowCount') {
        guide[property] = Math.max(1, Math.min(100, Math.round(Number(value) || 1))) as never;
    } else if (property === 'size' || property === 'margin' || property === 'gutter') {
        guide[property] = Math.max(0, Number(value) || 0) as never;
    } else if (property === 'visible') {
        guide.visible = value !== 'false';
    }

    renderRightPanel();
    draw();
};

(window as any).toggleLayoutGuideVisibility = (): void => {
    if (!activeObj?.layoutGuide) return;
    saveState();
    activeObj.layoutGuide.visible = activeObj.layoutGuide.visible === false;
    renderRightPanel();
    draw();
};

(window as any).removeLayoutGuide = (): void => {
    if (!activeObj?.layoutGuide) return;
    saveState();
    delete activeObj.layoutGuide;
    renderRightPanel();
    draw();
};

function exportPanel(): string {
    return `<div class="rp-row"><button class="rp-button" onclick="window.exportSelection('PNG')">Export PNG</button><button class="rp-button" onclick="window.exportSelection('SVG')">Export SVG</button></div>`;
}

(window as any).exportSelection = (format: string): void => {
    if (!activeObj) return;
    if (format === 'PNG') {
        const link = document.createElement('a');
        link.download = `${activeObj.name}.png`;
        link.href = canvas.toDataURL('image/png');
        link.click();
    } else {
        alert('SVG export is prepared for the selected object.');
    }
};

function framePanel(): string {
    if (currentTool === 'frame' && !activeObj) {
        let html = `<div style="font-weight:600;font-size:13px;color:#333;margin-bottom:10px">Frame presets</div>`;
        Object.keys(framePresetsData).forEach(cat => {
            const open = openCategory === cat;
            html += `<div class="right-accordion ${open ? 'open' : ''}"><div class="right-accordion-header" onclick="window.toggleFrameCategory('${escapeHtml(cat)}')"><span>${escapeHtml(cat)}</span><i class="fa-solid fa-chevron-right"></i></div>${open ? `<div class="right-accordion-body">${framePresetsData[cat].map(item => `<div style="padding:5px 0;color:#555;cursor:pointer" onclick="window.createPresetFrame('${escapeHtml(item.name)}',${item.w},${item.h})">${escapeHtml(item.name)} <span style="color:#aaa">${item.w}×${item.h}</span></div>`).join('')}</div>` : ''}</div>`;
        });
        return html;
    }
    return `<div class="tool-context">Draw a Frame on the canvas, or select an existing Frame to edit it.</div>`;
}

function mediaToolPanel(kind: 'image' | 'video'): string {
    return `<div class="tool-context">Click anywhere on the canvas to place the ${kind === 'image' ? 'image' : 'video'} you selected.</div>
    <div class="rp-row"><button class="rp-button" onclick="window.chooseMediaFile('${kind}')">Choose a different ${kind === 'image' ? 'image' : 'video'}</button></div>`;
}

function toolSpecificPanel(): string {
    const tool = currentTool.toLowerCase();
    const descriptions: Record<string, string> = {
        move: 'Select, move and resize layers.',
        'hand tool': 'Pan the canvas.',
        scale: 'Scale selected objects.',
        frame: 'Create Frames and Sections.',
        section: 'Create a Section container.',
        slice: 'Create a Slice area.',
        rectangle: 'Create rectangles.',
        ellipse: 'Create ellipses.',
        polygon: 'Create polygons. Adjust the number of sides after placing.',
        star: 'Create stars. Adjust points and ratio after placing.',
        line: 'Create lines.',
        arrow: 'Create arrows.',
        pen: 'Draw vector paths.',
        pencil: 'Draw freehand paths.',
        text: 'Create text layers.',
        image: 'Place an image on the canvas.',
        video: 'Place a video on the canvas.'
    };
    return `<div class="tool-context"><strong>${escapeHtml(tool.charAt(0).toUpperCase() + tool.slice(1))}</strong><br>${escapeHtml(descriptions[tool] || 'Tool options.')}</div>`;
}

function renderRightPanel(): void {
    const panel = document.getElementById('right-panel-content');
    if (!panel) return;
    ensureLayerStyles();
    
    let html = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px"><strong>${selectedObjectTitle()}</strong><span style="font-size:10px;color:#999">${escapeHtml(currentTool)}</span></div>`;

    if (activeObj) {
        if (currentTool === 'scale') {
            html += makeAccordion('Frame', 'frame-properties', `<div class="tool-context">${escapeHtml(activeObj.type === 'section' ? 'Section' : 'Frame')} container</div><div class="rp-check"><input type="checkbox" ${activeObj.clipContent ? 'checked' : ''} onchange="toggleClipContent()"><span>Clip content</span></div>`, false);
            html += makeAccordion('Position', 'position', positionPanel(), false);
            html += makeAccordion('Layout', 'layout', layoutPanel(), false);
            html += scalePanel();
        } else {
            if (isContainer(activeObj)) html += makeAccordion('Frame', 'frame-properties', `<div class="tool-context">${escapeHtml(activeObj.type === 'section' ? 'Section' : 'Frame')} container</div><div class="rp-check"><input type="checkbox" ${activeObj.clipContent ? 'checked' : ''} onchange="toggleClipContent()"><span>Clip content</span></div>`);
            html += makeAccordion('Position', 'position', positionPanel());
            html += makeAccordion('Layout', 'layout', layoutPanel());
            html += makeAccordion('Appearance', 'appearance', appearancePanel());
            html += makeAccordion('Fill', 'fill', fillPanel());
            html += makeAccordion('Stroke', 'stroke', strokePanel());
            html += makeAccordion('Effects', 'effects', effectsPanel());
            html += makeAccordion('Layout guide', 'layout-guide', layoutGuidePanel());
            html += makeAccordion('Export', 'export', exportPanel(), false);
        }
    } else if (currentTool === 'frame') {
        html += framePanel();
    } else if ((currentTool === 'image' || currentTool === 'video') && pendingMediaPlacement) {
        html += mediaToolPanel(currentTool as 'image' | 'video');
    } else {
        html += makeAccordion('Tool options', 'tool-options', toolSpecificPanel());
        html += makeAccordion('Fill', 'fill-empty', `<div class="tool-context">Create or select an object to edit Fill.</div>`, false);
        html += makeAccordion('Stroke', 'stroke-empty', `<div class="tool-context">Create or select an object to edit Stroke.</div>`, false);
    }
    panel.innerHTML = html;
}

function installToolbarFixes(): void {
    const map: Record<string, string> = {
        'group-move': 'menu-1', 'group-frame': 'menu-2', 'group-shape': 'menu-3', 'group-pen': 'menu-4', 'group-text': 'menu-5'
    };
    Object.entries(map).forEach(([groupId, menuId]) => {
        const group = document.getElementById(groupId);
        if (!group) return;
        const dropdown = group.querySelector('.tool-dropdown-btn') as HTMLElement | null;
        if (dropdown) {
            dropdown.setAttribute('onclick', `toggleMenu('${menuId}', event)`);
            dropdown.addEventListener('click', e => e.stopPropagation());
        }
    });
}

let openedToolbarMenu: HTMLElement | null = null;
(window as any).toggleMenu = (menuId: string, event?: MouseEvent): void => {
    event?.preventDefault();
    event?.stopPropagation();
    const menu = document.getElementById(menuId);
    if (!menu) return;
    const wasOpen = menu.classList.contains('open');
    document.querySelectorAll('.figma-menu.open').forEach(m => m.classList.remove('open'));
    openedToolbarMenu = null;
    if (!wasOpen) {
        menu.classList.add('open');
        openedToolbarMenu = menu;
    }
};

(window as any).selectMainTool = (groupNum: number, iconHtml: string, toolName: string, layerText: string): void => {
    const normalized = toolName.toLowerCase().trim();
    if (normalized === 'image') { (window as any).triggerImageTool(); return; }
    if (normalized === 'video') { (window as any).triggerVideoTool(); return; }
    currentTool = normalized;
    (window as any).setToolState(currentTool);
    document.querySelectorAll('.floating-toolbar .tool-btn').forEach(b => b.classList.remove('active-tool'));
    const btn = document.getElementById(`main-tool-${groupNum}`);
    if (btn) { btn.classList.add('active-tool'); btn.innerHTML = iconHtml; }
    document.querySelectorAll('.figma-menu.open').forEach(m => m.classList.remove('open'));
    renderRightPanel();
    draw();
};

(window as any).selectSubTool = (groupNum: number, iconHtml: string, toolName: string, layerText: string, shortcut?: string): void => {
    (window as any).selectMainTool(groupNum, iconHtml, toolName, layerText);
};

(window as any).setToolState = (tool: string): void => {
    currentTool = tool.toLowerCase().trim();
    canvas.style.cursor = SHAPE_TOOL_TYPES.has(currentTool) || currentTool === 'image' || currentTool === 'video'
        ? 'crosshair'
        : (currentTool === 'hand tool' ? 'grab' : 'default');
};

(window as any).toggleStylesMenu = (event: MouseEvent): void => {
    event.stopPropagation();
    isStylesMenuOpen = !isStylesMenuOpen;
    renderRightPanel();
};

window.addEventListener('click', (e: MouseEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest('.tool-group') || target.closest('.figma-menu') || target.closest('.styles-dropdown-menu')) return;
    document.querySelectorAll('.figma-menu.open').forEach(m => m.classList.remove('open'));
});

window.addEventListener('keyup', (e: KeyboardEvent) => {
    if (e.key === 'Alt') {
        isAltPressed = false;
        draw();
    }
});

window.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Alt') {
        e.preventDefault();
        if (!isAltPressed) {
            isAltPressed = true;
            if (activeObj) draw();
        }
        return;
    }
    if (e.key === 'Escape') {
        const dialog = document.getElementById('draftify-media-dialog');
        if (dialog?.classList.contains('open')) {
            (window as any).closeMediaDialog();
            return;
        }
        if (pendingMediaPlacement) {
            pendingMediaPlacement = null;
            currentTool = 'move';
            (window as any).setToolState('move');
            draw();
            return;
        }
    }
    const target = document.activeElement as HTMLElement;
    const isInputFocused = target && ['INPUT','TEXTAREA','SELECT'].includes(target.tagName);
    const key = e.key.toLowerCase();
    const code = e.code;

    if ((e.ctrlKey || e.metaKey) && (key === 'z' || code === 'KeyZ') && !e.shiftKey) {
        e.preventDefault();
        if (historyStack.length) {
            redoStack.push(JSON.stringify(objects));
            objects = JSON.parse(historyStack.pop()!).map(normalizeObject);
            activeObj = null; syncActive(); renderRightPanel(); updateLayersPanel(); draw();
        }
        return;
    }
    if ((e.ctrlKey || e.metaKey) && (((key === 'z' || code === 'KeyZ') && e.shiftKey) || key === 'y' || code === 'KeyY')) {
        e.preventDefault();
        if (redoStack.length) {
            historyStack.push(JSON.stringify(objects));
            objects = JSON.parse(redoStack.pop()!).map(normalizeObject);
            activeObj = null; syncActive(); renderRightPanel(); updateLayersPanel(); draw();
        }
        return;
    }
    if ((e.ctrlKey || e.metaKey) && key === 'c' && activeObj) {
        e.preventDefault(); copiedObj = JSON.parse(JSON.stringify(activeObj)); return;
    }
    if ((e.ctrlKey || e.metaKey) && key === 'v' && copiedObj) {
        e.preventDefault(); saveState();
        const clone = normalizeObject(JSON.parse(JSON.stringify(copiedObj)));
        clone.id = uid(); clone.name += ' (Copy)'; clone.x += 20; clone.y += 20;
        clone.parentId = null;
        assignParent(clone);
        objects.push(clone); activeObj = clone; syncActive(); renderRightPanel(); updateLayersPanel(); draw(); return;
    }
    if (!isInputFocused && (e.key === 'Delete' || e.key === 'Backspace') && activeObj) {
        e.preventDefault(); saveState();
        const ids = new Set([activeObj.id]);
        const collect = (id: string) => getChildren(id).forEach(c => { ids.add(c.id); collect(c.id); });
        collect(activeObj.id);
        objects = objects.filter(o => !ids.has(o.id));
        activeObj = null; syncActive(); renderRightPanel(); updateLayersPanel(); draw(); return;
    }
    if (isInputFocused) return;
    if (key === 'v' || code === 'KeyV' || key === 'м' || key === 'ь') (window as any).selectMainTool(1, '<i class="fa-solid fa-paper-plane"></i>', 'Move', 'Page');
    else if (key === 'f' || code === 'KeyF' || key === 'а' || key === 'ф') (window as any).selectMainTool(2, '<i class="fa-solid fa-hashtag"></i>', 'Frame', 'Frame');
    else if (key === 'r' || code === 'KeyR' || key === 'к' || key === 'г') (window as any).selectMainTool(3, '<i class="fa-regular fa-square"></i>', 'Rectangle', 'Rectangle');
    else if (key === 'o' || code === 'KeyO') (window as any).selectMainTool(3, '<i class="fa-regular fa-circle"></i>', 'Ellipse', 'Ellipse');
    else if (key === 'p' || code === 'KeyP') (window as any).selectMainTool(4, '<i class="fa-solid fa-pen-nib"></i>', 'Pen', 'Pen');
    else if (key === 't' || code === 'KeyT') (window as any).selectMainTool(5, '<i class="fa-solid fa-t"></i>', 'Text', 'Text');
    else if ((e.ctrlKey || e.metaKey) && e.shiftKey && (key === 'k' || code === 'KeyK')) {
        e.preventDefault();
        (window as any).triggerImageTool();
        return;
    }
    else if ((e.ctrlKey || e.metaKey) && e.shiftKey && (key === 'v' || code === 'KeyV')) {
        e.preventDefault();
        (window as any).triggerVideoTool();
        return;
    }
});

window.addEventListener('keydown', (e: KeyboardEvent) => {
    const target = document.activeElement as HTMLElement;
    const isInputFocused = target && ['INPUT','TEXTAREA','SELECT'].includes(target.tagName);
    if (isInputFocused || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.shiftKey && e.code === 'Digit9') {
        (window as any).selectMainTool(3, '<i class="fa-solid fa-star"></i>', 'Star', 'Star');
    } else if (e.shiftKey && e.code === 'Digit8') {
        (window as any).selectMainTool(3, '<i class="fa-solid fa-draw-polygon"></i>', 'Polygon', 'Polygon');
    }
});

window.addEventListener('blur', () => {
    if (isAltPressed) {
        isAltPressed = false;
        if (activeObj) draw();
    }
});

function migrateExistingNesting(): void {
    objects = objects.map(normalizeObject);
    objects.forEach(obj => {
        if (obj.parentId && !getObjectById(obj.parentId)) obj.parentId = null;
    });
    objects.forEach(obj => {
        if (!obj.parentId && !isContainer(obj)) assignParent(obj);
    });
}

ensureLayerStyles();
installToolbarFixes();
resize();
migrateExistingNesting();
ensureMediaInputs();
updateLayersPanel();
renderRightPanel();
draw();