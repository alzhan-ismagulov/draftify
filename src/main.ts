const canvas = document.getElementById('canvas') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
let isAltPressed = false;
let hoveredObj: DesignObject | null = null;
let isFillPickerOpen = false;
let fillPickerTab = 'solid';
let fillPickerPos = { x: window.innerWidth - 560, y: 320 };
let isDraggingFillPicker = false;
let fillPickerDragOffset = { x: 0, y: 0 };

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
        anchor: obj.anchor || 'C'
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

// Управление Fill модальным окном
(window as any).toggleFillPicker = (event: MouseEvent): void => {
    event.stopPropagation();
    isFillPickerOpen = !isFillPickerOpen;
    renderRightPanel();
};

(window as any).closeFillPicker = (event: MouseEvent): void => {
    event.stopPropagation();
    isFillPickerOpen = false;
    renderRightPanel();
};

(window as any).setFillType = (type: string, event?: MouseEvent): void => {
    event?.stopPropagation();
    if (!activeObj) return;
    saveState();
    activeObj.fillType = type;
    fillPickerTab = type;
    renderRightPanel();
    draw();
};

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
    if (tool === 'line' || tool === 'arrow') { name = `${tool[0].toUpperCase() + tool.slice(1)} ${objects.filter(o => o.type === tool).length + 1}`; }
    saveState();
    activeObj = normalizeObject({ id: uid(), type: tool, name, x: worldPos.x, y: worldPos.y, w: 0, h: 0, fill, opacity: '100%', radius: '0', parentId: null });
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

    if (['frame', 'rectangle', 'section', 'slice', 'ellipse', 'line', 'arrow'].includes(tool)) {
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
    if (isDraggingFillPicker) {
        fillPickerPos.x += e.clientX - lastDragMouse.x;
        fillPickerPos.y += e.clientY - lastDragMouse.y;
        lastDragMouse = { x: e.clientX, y: e.clientY };
        const popup = document.getElementById('fill-picker-popup');
        if (popup) {
            popup.style.left = fillPickerPos.x + 'px';
            popup.style.top = fillPickerPos.y + 'px';
        }
        return;
    }

    const wp = screenToWorld(e.clientX, e.clientY);
    hoveredObj = getHitObject(wp);

    if (isAltPressed && activeObj) {
        draw();
    }

    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const tool = currentTool.toLowerCase();

    if (['frame', 'rectangle', 'section', 'slice', 'ellipse', 'line', 'arrow'].includes(tool)) {
        canvas.style.cursor = 'crosshair';
        if (isDrawing && activeObj) {
            activeObj.w = wp.x - activeObj.x;
            activeObj.h = wp.y - activeObj.y;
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

window.addEventListener('mouseup', () => {
    isDraggingFillPicker = false;
    if (isDrawing && activeObj) {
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
        if (obj.fillType === 'gradient' && obj.fillGradient) {
            const grad = ctx.createLinearGradient(0, 0, obj.w, obj.h);
            grad.addColorStop(0, obj.fillGradient.color1);
            grad.addColorStop(1, obj.fillGradient.color2);
            ctx.fillStyle = grad;
        } else {
            ctx.fillStyle = obj.fill;
        }
        ctx.fill();
        ctx.strokeStyle = obj.stroke || '#D0D0D0';
        ctx.lineWidth = obj.strokeWidth || 1;
        ctx.stroke();
    } else if (obj.type === 'line' || obj.type === 'arrow') {
        ctx.strokeStyle = obj.stroke || '#222';
        ctx.lineWidth = obj.strokeWidth || 2;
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
    } else {
        if (obj.fillType === 'gradient' && obj.fillGradient) {
            const grad = ctx.createLinearGradient(0, 0, obj.w, obj.h);
            grad.addColorStop(0, obj.fillGradient.color1);
            grad.addColorStop(1, obj.fillGradient.color2);
            ctx.fillStyle = grad;
        } else {
            ctx.fillStyle = obj.fill;
        }
        roundedRectPath(ctx, 0, 0, obj.w, obj.h, Number(obj.radius) || 0);
        ctx.fill();
        ctx.strokeStyle = obj.isTargetParent ? '#0D99FF' : (obj.stroke || '#CCCCCC');
        ctx.lineWidth = obj.isTargetParent ? 2.5 : (obj.strokeWidth || 1);
        ctx.stroke();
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
        slice: 'fa-scissors', image: 'fa-image'
    };
    return icons[type] || 'fa-square';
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
            <span class="layer-icon"><i class="fa-solid ${layerIcon(obj.type)}"></i></span>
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
        .rp-row { display:flex;align-items:center;gap:6px;margin-bottom:7px; }
        .rp-label { color:#777;min-width:72px; }
        .rp-input { min-width:0;flex:1;background:#f5f5f5;border:1px solid #e4e4e4;border-radius:5px;padding:6px 7px;font-size:11px;outline:none; }
        .rp-input:focus { border-color:#0d99ff; }
        .rp-grid2 { display:grid;grid-template-columns:1fr 1fr;gap:6px; }
        .rp-button { border:1px solid #ddd;background:#fff;border-radius:5px;padding:6px 8px;font-size:11px;cursor:pointer; }
        .rp-button:hover { background:#f4f4f4; }
        .rp-check { display:flex;align-items:center;gap:7px;font-size:11px;color:#555;margin:7px 0; }
        .rp-color { width:30px;height:26px;border:1px solid #ddd;border-radius:5px;padding:0;background:transparent; }
        .tool-context { padding:8px 0 12px;font-size:11px;color:#777; }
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

function appearancePanel(): string {
    if (!activeObj) return `<div class="tool-context">Appearance controls appear when an object is selected.</div>`;
    return `
        <div class="rp-row"><span class="rp-label">Opacity</span><input class="rp-input" type="text" value="${escapeHtml(activeObj.opacity)}" onchange="updateObjOpacity(this.value)"></div>
        <div class="rp-row"><span class="rp-label">Corner radius</span><input class="rp-input" type="number" value="${activeObj.radius || 0}" onchange="updateObjRadius(this.value)"></div>
    `;
}

function fillPanel(): string {
    if (!activeObj) return `<div class="tool-context">No selection.</div>`;
    const fColor = activeObj.fill || '#D9D9D9';
    const fOpacity = activeObj.fillOpacity ?? 100;
    const isVisible = activeObj.fillVisible !== false;

    let pickerHtml = '';
    if (isFillPickerOpen) {
        pickerHtml = `
            <div id="fill-picker-popup" onmousedown="window.startDraggingFill(event)" style="position:fixed; left:${fillPickerPos.x}px; top:${fillPickerPos.y}px; background:#fff; border:1px solid #ddd; border-radius:10px; box-shadow:0 12px 32px rgba(0,0,0,0.2); width:260px; z-index:99999; font-size:12px; user-select:none;" onclick="event.stopPropagation()">
                <div style="display:flex; justify-content:space-between; align-items:center; padding:10px 12px; border-bottom:1px solid #eee; cursor:move; background:#fafafa; border-top-left-radius:10px; border-top-right-radius:10px;">
                    <div style="display:flex; gap:12px; font-weight:600; font-size:12px;">
                        <span style="cursor:pointer; color:${fillPickerTab==='solid'||fillPickerTab==='gradient'||fillPickerTab==='pattern'||fillPickerTab==='image'||fillPickerTab==='video'||fillPickerTab==='blend'?'#000':'#888'}" onclick="window.setFillType('solid', event)">Custom</span>
                        <span style="cursor:pointer; color:${fillPickerTab==='shared'?'#000':'#888'}" onclick="window.setFillType('shared', event)">Libraries</span>
                    </div>
                    <div style="display:flex; gap:8px; align-items:center;">
                        <i class="fa-solid fa-xmark" style="cursor:pointer; color:#777; font-size:14px; padding:2px;" onclick="window.closeFillPicker(event)" title="Close"></i>
                    </div>
                </div>

                <div style="padding:12px;" onclick="event.stopPropagation()">
                    <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid #eee; padding-bottom:10px; margin-bottom:10px; color:#555; font-size:14px;">
                        <i class="fa-solid fa-square" style="cursor:pointer; color:${fillPickerTab==='solid'?'#0d99ff':'#777'}" onclick="window.setFillType('solid', event)" title="Solid"></i>
                        <i class="fa-solid fa-circle-half-stroke" style="cursor:pointer; color:${fillPickerTab==='gradient'?'#0d99ff':'#777'}" onclick="window.setFillType('gradient', event)" title="Gradient"></i>
                        <i class="fa-solid fa-border-all" style="cursor:pointer; color:${fillPickerTab==='pattern'?'#0d99ff':'#777'}" onclick="window.setFillType('pattern', event)" title="Pattern"></i>
                        <i class="fa-solid fa-image" style="cursor:pointer; color:${fillPickerTab==='image'?'#0d99ff':'#777'}" onclick="window.setFillType('image', event)" title="Image"></i>
                        <i class="fa-solid fa-video" style="cursor:pointer; color:${fillPickerTab==='video'?'#0d99ff':'#777'}" onclick="window.setFillType('video', event)" title="Video"></i>
                        <i class="fa-solid fa-share-nodes" style="cursor:pointer; color:${fillPickerTab==='shared'?'#0d99ff':'#777'}" onclick="window.setFillType('shared', event)" title="Shared"></i>
                        <i class="fa-solid fa-droplet" style="cursor:pointer; color:${fillPickerTab==='blend'?'#0d99ff':'#777'}" onclick="window.setFillType('blend', event)" title="Blend Mode"></i>
                    </div>

                    ${activeObj.fillType === 'gradient' ? `
                        <div style="margin-bottom:8px; font-weight:500;">Gradient Colors:</div>
                        <div style="display:flex; gap:6px; margin-bottom:8px;">
                            <input type="color" value="${activeObj.fillGradient?.color1 || '#ffffff'}" oninput="activeObj.fillGradient.color1=this.value;draw();" style="flex:1; height:30px; border:1px solid #ddd; border-radius:4px; background:none;">
                            <input type="color" value="${activeObj.fillGradient?.color2 || '#000000'}" oninput="activeObj.fillGradient.color2=this.value;draw();" style="flex:1; height:30px; border:1px solid #ddd; border-radius:4px; background:none;">
                        </div>
                    ` : `
                        <input type="color" value="${/^#([0-9a-f]{6})$/i.test(fColor) ? fColor : '#ffffff'}" oninput="updateObjFill(this.value)" style="width:100%; height:140px; border:none; border-radius:6px; cursor:pointer; margin-bottom:10px; background:transparent;">
                        <div style="display:flex; gap:6px; align-items:center;">
                            <input class="rp-input" type="text" value="${escapeHtml(fColor)}" oninput="updateObjFill(this.value)">
                            <input class="rp-input" type="number" value="${fOpacity}" min="0" max="100" oninput="updateFillOpacity(this.value)" style="width:50px;">%
                        </div>
                    `}
                </div>
            </div>
        `;
    }

    return `
        <div class="rp-row" style="position:relative;">
            <div style="width:18px;height:18px;background:${fColor};border:1px solid #ccc;border-radius:3px;cursor:pointer;" onclick="window.toggleFillPicker(event)"></div>
            <input class="rp-input" type="text" value="${escapeHtml(fColor)}" oninput="updateObjFill(this.value)">
            <input class="rp-input" type="number" value="${fOpacity}" min="0" max="100" oninput="updateFillOpacity(this.value)" style="width:42px;flex:none;">
            <span style="font-size:10px;color:#777;">%</span>
            <i class="fa-solid ${isVisible ? 'fa-eye' : 'fa-eye-slash'}" style="cursor:pointer;color:#777;padding:0 4px;" onclick="window.toggleFillVisibility(event)" title="Toggle visibility"></i>
            <i class="fa-solid fa-minus" style="cursor:pointer;color:#999;" onclick="window.updateObjFill('transparent')" title="Remove fill"></i>
            ${pickerHtml}
        </div>
    `;
}

// Глобальная функция для старта перетаскивания
(window as any).startDraggingFill = (e: MouseEvent): void => {
    // Проверяем, что кликнули именно по шапке, а не по внутренним элементам управления (инпутам/иконкам)
    const target = e.target as HTMLElement;
    if (target.tagName === 'INPUT' || target.tagName === 'I' || target.tagName === 'SPAN' && target.closest('.fa-xmark')) return;
    
    isDraggingFillPicker = true;
    lastDragMouse = { x: e.clientX, y: e.clientY };
    e.stopPropagation();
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
    return `<div class="rp-row"><button class="rp-button" onclick="window.addLayoutGuide()">+ Add layout guide</button></div><div class="tool-context">Grid, columns and rows can be added to a Frame.</div>`;
}

(window as any).addLayoutGuide = (): void => {
    if (!activeObj) return;
    saveState();
    (activeObj as any).layoutGuide = true;
    renderRightPanel();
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
        line: 'Create lines.',
        arrow: 'Create arrows.',
        polygon: 'Create polygons.',
        star: 'Create stars.',
        pen: 'Draw vector paths.',
        pencil: 'Draw freehand paths.',
        text: 'Create text layers.'
    };
    return `<div class="tool-context"><strong>${escapeHtml(tool.charAt(0).toUpperCase() + tool.slice(1))}</strong><br>${escapeHtml(descriptions[tool] || 'Tool options.')}</div>`;
}

function renderRightPanel(): void {
    const panel = document.getElementById('right-panel-content');
    if (!panel) return;
    ensureLayerStyles();
    
    // Обновляем шапку с логотипом DRYFTIFY (#2759FD, более округлый шрифт Nunito) слева от названия документа
    const headerTitle = document.querySelector('.header-title, header .title, .file-title') || document.querySelector('header') || document.querySelector('.top-bar');
    if (headerTitle && !document.getElementById('dryftify-logo-brand')) {
        const logoSpan = document.createElement('span');
        logoSpan.id = 'dryftify-logo-brand';
        logoSpan.style.cssText = "font-family: 'Nunito', 'Quicksand', sans-serif; font-weight: 800; font-size: 15px; color: #2759FD; letter-spacing: 0.8px; margin-right: 12px; border-radius: 6px;";
        logoSpan.textContent = 'DRYFTIFY';
        headerTitle.prepend(logoSpan);
    }

    let html = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px"><strong>${selectedObjectTitle()}</strong><span style="font-size:10px;color:#999">${escapeHtml(currentTool)}</span></div>`;

    if (activeObj) {
        if (isContainer(activeObj)) html += makeAccordion('Frame', 'frame-properties', `<div class="tool-context">${escapeHtml(activeObj.type === 'section' ? 'Section' : 'Frame')} container</div><div class="rp-check"><input type="checkbox" ${activeObj.clipContent ? 'checked' : ''} onchange="toggleClipContent()"><span>Clip content</span></div>`);
        
        html += makeAccordion('Position', 'position', positionPanel());
        html += makeAccordion('Layout', 'layout', layoutPanel());
        
        if (currentTool === 'scale') {
            html += makeAccordion('Scale', 'scale-panel', scalePanel());
        }

        html += makeAccordion('Appearance', 'appearance', appearancePanel());
        html += makeAccordion('Fill', 'fill', fillPanel());
        html += makeAccordion('Stroke', 'stroke', strokePanel());
        html += makeAccordion('Effects', 'effects', effectsPanel());
        html += makeAccordion('Layout guide', 'layout-guide', layoutGuidePanel());
        html += makeAccordion('Export', 'export', exportPanel(), false);
    } else if (currentTool === 'frame') {
        html += framePanel();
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
    currentTool = toolName.toLowerCase().trim();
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
    canvas.style.cursor = ['frame','rectangle','section','slice','ellipse','line','arrow','polygon','star'].includes(currentTool) ? 'crosshair' : (currentTool === 'hand tool' ? 'grab' : 'default');
};

(window as any).toggleStylesMenu = (event: MouseEvent): void => {
    event.stopPropagation();
    isStylesMenuOpen = !isStylesMenuOpen;
    renderRightPanel();
};

window.addEventListener('click', (e: MouseEvent) => {
    const target = e.target as HTMLElement;
    if (!target.closest('#fill-picker-popup') && !target.closest('.rp-row div[style*="background"]')) {
        if (isFillPickerOpen) {
            isFillPickerOpen = false;
            renderRightPanel();
        }
    }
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
updateLayersPanel();
renderRightPanel();
draw();