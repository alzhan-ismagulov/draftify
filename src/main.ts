const canvas = document.getElementById('canvas') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
let isAltPressed = false;

interface DesignObject {
    id: string;
    type: string;
    name: string;
    x: number;
    y: number;
    w: number;
    h: number;
    fill: string;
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
        fill: obj.fill || '#D9D9D9',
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
        effects: obj.effects || []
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

function detachObject(obj: DesignObject): void {
    obj.parentId = null;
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

(window as any).updateObjFill = (color: string): void => {
    if (!activeObj) return;
    saveState();
    activeObj.fill = color;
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

(window as any).toggleBooleanProperty = (property: string): void => {
    if (!activeObj) return;
    saveState();
    (activeObj as any)[property] = !(activeObj as any)[property];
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
        { name: 'iPhone Air', w: 420, h: 912 },
        { name: 'iPhone 14 & 15 Pro Max', w: 430, h: 932 },
        { name: 'iPhone 14 & 15 Pro', w: 393, h: 852 },
        { name: 'iPhone 13 & 14', w: 390, h: 844 },
        { name: 'iPhone 14 Plus', w: 428, h: 926 },
        { name: 'Android Compact', w: 412, h: 917 },
        { name: 'Android Medium', w: 700, h: 840 }
    ],
    Tablet: [
        { name: 'iPad mini 8.3', w: 744, h: 1133 },
        { name: 'Surface Pro 8', w: 1440, h: 960 },
        { name: 'iPad Pro 11"', w: 834, h: 1194 },
        { name: 'iPad Pro 12.9"', w: 1024, h: 1366 },
        { name: 'Android Expanded', w: 1280, h: 800 }
    ],
    Desktop: [
        { name: 'MacBook Air', w: 1280, h: 832 },
        { name: 'MacBook Pro 14"', w: 1512, h: 982 },
        { name: 'MacBook Pro 16"', w: 1728, h: 1117 },
        { name: 'Desktop', w: 1440, h: 1024 },
        { name: 'Wireframes', w: 1440, h: 1024 },
        { name: 'TV', w: 1280, h: 720 }
    ],
    Presentation: [
        { name: 'Slide 16:9', w: 1920, h: 1080 },
        { name: 'Slide 4:3', w: 1024, h: 768 }
    ],
    Watch: [
        { name: 'Apple Watch Series 10 42mm', w: 187, h: 223 },
        { name: 'Apple Watch Series 10 46mm', w: 208, h: 248 },
        { name: 'Apple Watch 41mm', w: 176, h: 215 },
        { name: 'Apple Watch 45mm', w: 198, h: 242 },
        { name: 'Apple Watch 44mm', w: 184, h: 224 },
        { name: 'Apple Watch 40mm', w: 162, h: 197 }
    ],
    Paper: [
        { name: 'A4', w: 595, h: 842 },
        { name: 'A5', w: 420, h: 595 },
        { name: 'A6', w: 297, h: 420 },
        { name: 'Letter', w: 612, h: 792 },
        { name: 'Tabloid', w: 792, h: 1224 }
    ],
    'Social media': [
        { name: 'Twitter post', w: 1200, h: 675 },
        { name: 'Twitter header', w: 1500, h: 500 },
        { name: 'Facebook post', w: 1200, h: 630 },
        { name: 'Facebook cover', w: 820, h: 312 },
        { name: 'Instagram post', w: 1080, h: 1350 },
        { name: 'Instagram story', w: 1080, h: 1920 },
        { name: 'Dribbble shot', w: 400, h: 300 },
        { name: 'Dribbble shot HD', w: 800, h: 600 },
        { name: 'LinkedIn cover', w: 1584, h: 396 }
    ],
    'Figma Community': [
        { name: 'Plugin icon', w: 128, h: 128 },
        { name: 'Profile banner', w: 1680, h: 240 },
        { name: 'Plugin / file cover', w: 1920, h: 1080 }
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

function getHandles() {
    if (!activeObj) return null;
    const p1 = worldToScreen(activeObj.x, activeObj.y);
    const p2 = worldToScreen(activeObj.x + activeObj.w, activeObj.y + activeObj.h);
    const sz = 16;
    return {
        TL: { x: p1.x, y: p1.y, w: sz, h: sz, cursor: 'nwse-resize' },
        TC: { x: (p1.x + p2.x) / 2, y: p1.y, w: sz, h: sz, cursor: 'ns-resize' },
        TR: { x: p2.x, y: p1.y, w: sz, h: sz, cursor: 'nesw-resize' },
        ML: { x: p1.x, y: (p1.y + p2.y) / 2, w: sz, h: sz, cursor: 'ew-resize' },
        MR: { x: p2.x, y: (p1.y + p2.y) / 2, w: sz, h: sz, cursor: 'ew-resize' },
        BL: { x: p1.x, y: p2.y, w: sz, h: sz, cursor: 'nesw-resize' },
        BC: { x: (p1.x + p2.x) / 2, y: p2.y, w: sz, h: sz, cursor: 'ns-resize' },
        BR: { x: p2.x, y: p2.y, w: sz, h: sz, cursor: 'nwse-resize' }
    };
}

function getObjectBounds(obj: DesignObject) {
    const p1 = worldToScreen(obj.x, obj.y);
    const p2 = worldToScreen(obj.x + obj.w, obj.y + obj.h);
    return { left: Math.min(p1.x, p2.x), right: Math.max(p1.x, p2.x), top: Math.min(p1.y, p2.y), bottom: Math.max(p1.y, p2.y) };
}

function isPointInsideObject(obj: DesignObject, worldPos: { x: number, y: number }): boolean {
    return containsPoint(obj, worldPos);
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
    return isPointInsideObject(obj, wp) ? 'MOVE' : null;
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
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const tool = currentTool.toLowerCase();

    if (['frame', 'rectangle', 'section', 'slice', 'ellipse', 'line', 'arrow'].includes(tool)) {
        canvas.style.cursor = 'crosshair';
        if (isDrawing && activeObj) {
            const wp = screenToWorld(e.clientX, e.clientY);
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
        if (activeResizeHandle === 'BR') { activeObj.w = Math.max(10, objStart.w + dx); activeObj.h = Math.max(10, objStart.h + dy); }
        else if (activeResizeHandle === 'TL') { activeObj.x = objStart.x + dx; activeObj.y = objStart.y + dy; activeObj.w = Math.max(10, objStart.w - dx); activeObj.h = Math.max(10, objStart.h - dy); }
        else if (activeResizeHandle === 'MR') activeObj.w = Math.max(10, objStart.w + dx);
        else if (activeResizeHandle === 'ML') { activeObj.x = objStart.x + dx; activeObj.w = Math.max(10, objStart.w - dx); }
        else if (activeResizeHandle === 'BC') activeObj.h = Math.max(10, objStart.h + dy);
        else if (activeResizeHandle === 'TC') { activeObj.y = objStart.y + dy; activeObj.h = Math.max(10, objStart.h - dy); }
        else if (activeResizeHandle === 'TR') { activeObj.y = objStart.y + dy; activeObj.w = Math.max(10, objStart.w + dx); activeObj.h = Math.max(10, objStart.h - dy); }
        else if (activeResizeHandle === 'BL') { activeObj.x = objStart.x + dx; activeObj.w = Math.max(10, objStart.w - dx); activeObj.h = Math.max(10, objStart.h + dy); }
        translateSubtree(activeObj, activeObj.x - oldX, activeObj.y - oldY);
        updateInputs();
        draw(); // Плавное обновление размеров в реальном времени при ресайзе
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
        draw(); // Плавное обновление осей и расстояний при перемещении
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
        const wp = screenToWorld(e.clientX, e.clientY);
        const hit = getHitObject(wp);
        if (hit) {
            const zone = getInteractionZone(hit, mx, my);
            if (zone && zone !== 'MOVE') canvas.style.cursor = 'nwse-resize';
            else canvas.style.cursor = 'move';
        } else canvas.style.cursor = 'default';
    }
});

window.addEventListener('mouseup', () => {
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
    if (obj.visible === false) return;
    ctx.save();
    ctx.translate(obj.x + obj.w / 2, obj.y + obj.h / 2);
    ctx.rotate((obj.rotation || 0) * Math.PI / 180);
    ctx.translate(-obj.w / 2, -obj.h / 2);
    ctx.globalAlpha = Math.max(0, Math.min(1, parseFloat(String(obj.opacity).replace('%', '')) / 100));

    if (obj.type === 'ellipse') {
        ctx.beginPath();
        ctx.ellipse(obj.w / 2, obj.h / 2, Math.abs(obj.w / 2), Math.abs(obj.h / 2), 0, 0, Math.PI * 2);
        ctx.fillStyle = obj.fill;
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
        ctx.fillStyle = obj.fill;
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
        const p1 = worldToScreen(activeObj.x, activeObj.y);
        const p2 = worldToScreen(activeObj.x + activeObj.w, activeObj.y + activeObj.h);
        
        ctx.save();
        // Рамка выделения
        ctx.strokeStyle = '#0D99FF';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([]);
        ctx.strokeRect(p1.x, p1.y, p2.x - p1.x, p2.y - p1.y);

        // 1. Размеры снизу объекта (ширина × высота) в реальном времени
        const sizeText = `${Math.round(activeObj.w)} × ${Math.round(activeObj.h)}`;
        ctx.font = '11px -apple-system, BlinkMacSystemFont, sans-serif';
        const textMetrics = ctx.measureText(sizeText);
        const badgeWidth = textMetrics.width + 12;
        const badgeHeight = 20;
        const badgeX = (p1.x + p2.x) / 2 - badgeWidth / 2;
        const badgeY = Math.max(p1.y, p2.y) + 8;

        ctx.fillStyle = '#0D99FF';
        ctx.beginPath();
        if (ctx.roundRect) {
            ctx.roundRect(badgeX, badgeY, badgeWidth, badgeHeight, 4);
        } else {
            ctx.rect(badgeX, badgeY, badgeWidth, badgeHeight);
        }
        ctx.fill();

        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(sizeText, badgeX + badgeWidth / 2, badgeY + badgeHeight / 2);

        // 2. Пунктирные оси от границ объекта наружу (без линий внутри)
        const minX = Math.min(p1.x, p2.x);
        const maxX = Math.max(p1.x, p2.x);
        const minY = Math.min(p1.y, p2.y);
        const maxY = Math.max(p1.y, p2.y);
        const centerX = (minX + maxX) / 2;
        const centerY = (minY + maxY) / 2;
        
        ctx.strokeStyle = 'rgba(13, 153, 255, 0.5)';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);

        // Вертикальные внешние лучи (вверх и вниз от объекта)
        ctx.beginPath();
        ctx.moveTo(centerX, 0);
        ctx.lineTo(centerX, minY);
        ctx.moveTo(centerX, maxY);
        ctx.lineTo(centerX, canvas.height);
        ctx.stroke();

        // Горизонтальные внешние лучи (влево и вправо от объекта)
        ctx.beginPath();
        ctx.moveTo(0, centerY);
        ctx.lineTo(minX, centerY);
        ctx.moveTo(maxX, centerY);
        ctx.lineTo(canvas.width, centerY);
        ctx.stroke();

        // 3. Оранжевые линии до соседних объектов при зажатом Alt
        if (isAltPressed) {
            ctx.setLineDash([]);
            ctx.strokeStyle = '#FF7500';
            ctx.fillStyle = '#FF7500';
            ctx.lineWidth = 1;

            const activeBounds = {
                left: activeObj.x,
                right: activeObj.x + activeObj.w,
                top: activeObj.y,
                bottom: activeObj.y + activeObj.h,
                cx: activeObj.x + activeObj.w / 2,
                cy: activeObj.y + activeObj.h / 2
            };

            objects.forEach(other => {
                if (other.id === activeObj?.id || other.visible === false) return;
                const otherBounds = {
                    left: other.x,
                    right: other.x + other.w,
                    top: other.y,
                    bottom: other.y + other.h
                };

                // Проверка пересечения по вертикали (для замера расстояний по горизонтали)
                if (!(activeBounds.bottom <= otherBounds.top || activeBounds.top >= otherBounds.bottom)) {
                    // Другой объект справа
                    if (otherBounds.left >= activeBounds.right) {
                        const dist = Math.round(otherBounds.left - activeBounds.right);
                        const s1 = worldToScreen(activeBounds.right, activeBounds.cy);
                        const s2 = worldToScreen(otherBounds.left, activeBounds.cy);
                        
                        ctx.beginPath();
                        ctx.moveTo(s1.x, s1.y);
                        ctx.lineTo(s2.x, s2.y);
                        ctx.stroke();

                        ctx.fillRect((s1.x + s2.x) / 2 - 14, s1.y - 8, 28, 16);
                        ctx.fillStyle = '#fff';
                        ctx.font = '10px sans-serif';
                        ctx.textAlign = 'center';
                        ctx.textBaseline = 'middle';
                        ctx.fillText(String(dist), (s1.x + s2.x) / 2, s1.y);
                        ctx.fillStyle = '#FF7500';
                    }
                    // Другой объект слева
                    if (otherBounds.right <= activeBounds.left) {
                        const dist = Math.round(activeBounds.left - otherBounds.right);
                        const s1 = worldToScreen(otherBounds.right, activeBounds.cy);
                        const s2 = worldToScreen(activeBounds.left, activeBounds.cy);
                        
                        ctx.beginPath();
                        ctx.moveTo(s1.x, s1.y);
                        ctx.lineTo(s2.x, s2.y);
                        ctx.stroke();

                        ctx.fillRect((s1.x + s2.x) / 2 - 14, s1.y - 8, 28, 16);
                        ctx.fillStyle = '#fff';
                        ctx.font = '10px sans-serif';
                        ctx.textAlign = 'center';
                        ctx.textBaseline = 'middle';
                        ctx.fillText(String(dist), (s1.x + s2.x) / 2, s1.y);
                        ctx.fillStyle = '#FF7500';
                    }
                }

                // Проверка пересечения по горизонтали (для замера расстояний по вертикали)
                if (!(activeBounds.right <= otherBounds.left || activeBounds.left >= otherBounds.right)) {
                    // Другой объект снизу
                    if (otherBounds.top >= activeBounds.bottom) {
                        const dist = Math.round(otherBounds.top - activeBounds.bottom);
                        const s1 = worldToScreen(activeBounds.cx, activeBounds.bottom);
                        const s2 = worldToScreen(activeBounds.cx, otherBounds.top);
                        
                        ctx.beginPath();
                        ctx.moveTo(s1.x, s1.y);
                        ctx.lineTo(s2.x, s2.y);
                        ctx.stroke();

                        ctx.fillRect(s1.x - 14, (s1.y + s2.y) / 2 - 8, 28, 16);
                        ctx.fillStyle = '#fff';
                        ctx.font = '10px sans-serif';
                        ctx.textAlign = 'center';
                        ctx.textBaseline = 'middle';
                        ctx.fillText(String(dist), s1.x, (s1.y + s2.y) / 2);
                        ctx.fillStyle = '#FF7500';
                    }
                    // Другой объект сверху
                    if (otherBounds.bottom <= activeBounds.top) {
                        const dist = Math.round(activeBounds.top - otherBounds.bottom);
                        const s1 = worldToScreen(activeBounds.cx, otherBounds.bottom);
                        const s2 = worldToScreen(activeBounds.cx, activeBounds.top);
                        
                        ctx.beginPath();
                        ctx.moveTo(s1.x, s1.y);
                        ctx.lineTo(s2.x, s2.y);
                        ctx.stroke();

                        ctx.fillRect(s1.x - 14, (s1.y + s2.y) / 2 - 8, 28, 16);
                        ctx.fillStyle = '#fff';
                        ctx.font = '10px sans-serif';
                        ctx.textAlign = 'center';
                        ctx.textBaseline = 'middle';
                        ctx.fillText(String(dist), s1.x, (s1.y + s2.y) / 2);
                        ctx.fillStyle = '#FF7500';
                    }
                }
            });
        }

        ctx.restore();
        const handles = getHandles();
        if (handles) {
            ctx.save();
            ctx.fillStyle = '#fff';
            ctx.strokeStyle = '#0D99FF';
            ctx.lineWidth = 1.5;
            const visualSize = 8;
            Object.keys(handles).forEach(key => {
                const h = (handles as any)[key];
                ctx.fillRect(h.x - visualSize / 2, h.y - visualSize / 2, visualSize, visualSize);
                ctx.strokeRect(h.x - visualSize / 2, h.y - visualSize / 2, visualSize, visualSize);
            });
            ctx.restore();
        }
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
    container.addEventListener('dragleave', (e) => {
        if (!(e.target as HTMLElement).closest('.layer-row')) return;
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
        <div class="rp-grid2">
            <div class="rp-row"><span class="rp-label">X</span><input class="rp-input" id="input-x" type="number" value="${Math.round(activeObj.x)}" onchange="updateObjFromInputs()"></div>
            <div class="rp-row"><span class="rp-label">Y</span><input class="rp-input" id="input-y" type="number" value="${Math.round(activeObj.y)}" onchange="updateObjFromInputs()"></div>
            <div class="rp-row"><span class="rp-label">W</span><input class="rp-input" id="input-w" type="number" value="${Math.round(activeObj.w)}" onchange="updateObjFromInputs()"></div>
            <div class="rp-row"><span class="rp-label">H</span><input class="rp-input" id="input-h" type="number" value="${Math.round(activeObj.h)}" onchange="updateObjFromInputs()"></div>
        </div>
        <div class="rp-row" style="margin-top:6px"><span class="rp-label">Rotation</span><input class="rp-input" type="number" value="${activeObj.rotation || 0}" onchange="updateObjRotation(this.value)"><span>°</span></div>
        <div class="rp-row"><span class="rp-label">Align</span><button class="rp-button" onclick="window.alignObject('left')">L</button><button class="rp-button" onclick="window.alignObject('center')">C</button><button class="rp-button" onclick="window.alignObject('right')">R</button></div>
    `;
}

(window as any).alignObject = (mode: string): void => {
    if (!activeObj) return;
    const parent = getObjectById(activeObj.parentId);
    if (!parent) return;
    saveState();
    if (mode === 'left') activeObj.x = parent.x;
    if (mode === 'center') activeObj.x = parent.x + (parent.w - activeObj.w) / 2;
    if (mode === 'right') activeObj.x = parent.x + parent.w - activeObj.w;
    updateInputs();
    draw();
};

function layoutPanel(): string {
    if (!activeObj) return `<div class="tool-context">Layout controls appear when an object is selected.</div>`;
    return `
        <div class="rp-row"><span class="rp-label">Flow</span><select class="rp-input" onchange="window.setObjectProp('flow', this.value)"><option ${activeObj.flow === 'None' ? 'selected' : ''}>None</option><option ${activeObj.flow === 'Horizontal' ? 'selected' : ''}>Horizontal</option><option ${activeObj.flow === 'Vertical' ? 'selected' : ''}>Vertical</option></select></div>
        <div class="rp-row"><span class="rp-label">Layout</span><select class="rp-input" onchange="window.setObjectProp('layoutMode', this.value)"><option ${activeObj.layoutMode === 'None' ? 'selected' : ''}>None</option><option ${activeObj.layoutMode === 'Auto Layout' ? 'selected' : ''}>Auto Layout</option></select></div>
        <div class="rp-check"><input type="checkbox" ${activeObj.clipContent ? 'checked' : ''} onchange="toggleClipContent()"> <span>Clip content</span></div>
        <div class="rp-grid2">
            <div class="rp-row"><span class="rp-label">Gap</span><input class="rp-input" type="number" value="${activeObj.gap || 0}" onchange="window.setObjectProp('gap', this.value)"></div>
            <div class="rp-row"><span class="rp-label">Radius</span><input class="rp-input" type="number" value="${activeObj.radius || 0}" onchange="updateObjRadius(this.value)"></div>
        </div>
    `;
}

(window as any).setObjectProp = (prop: string, value: any): void => {
    if (!activeObj) return;
    saveState();
    if (['gap','paddingTop','paddingRight','paddingBottom','paddingLeft'].includes(prop)) (activeObj as any)[prop] = Number(value) || 0;
    else (activeObj as any)[prop] = value;
    renderRightPanel();
    draw();
};

function appearancePanel(): string {
    if (!activeObj) return `<div class="tool-context">Appearance controls appear when an object is selected.</div>`;
    return `
        <div class="rp-row"><span class="rp-label">Opacity</span><input class="rp-input" type="text" value="${escapeHtml(activeObj.opacity)}" onchange="updateObjOpacity(this.value)"></div>
        <div class="rp-row"><span class="rp-label">Corner radius</span><input class="rp-input" type="number" value="${activeObj.radius || 0}" onchange="updateObjRadius(this.value)"></div>
    `;
}

function fillPanel(): string {
    if (!activeObj) return `<div class="tool-context">No selection.</div>`;
    return `<div class="rp-row"><span class="rp-label">Fill</span><input class="rp-color" type="color" value="${/^#([0-9a-f]{6})$/i.test(activeObj.fill) ? activeObj.fill : '#ffffff'}" oninput="updateObjFill(this.value)"><input class="rp-input" type="text" value="${escapeHtml(activeObj.fill)}" oninput="updateObjFill(this.value)"></div>`;
}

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
    let html = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px"><strong>${selectedObjectTitle()}</strong><span style="font-size:10px;color:#999">${escapeHtml(currentTool)}</span></div>`;

    if (activeObj) {
        if (isContainer(activeObj)) html += makeAccordion('Frame', 'frame-properties', `<div class="tool-context">${escapeHtml(activeObj.type === 'section' ? 'Section' : 'Frame')} container</div><div class="rp-check"><input type="checkbox" ${activeObj.clipContent ? 'checked' : ''} onchange="toggleClipContent()"><span>Clip content</span></div>`);
        html += makeAccordion('Position', 'position', positionPanel());
        html += makeAccordion('Layout', 'layout', layoutPanel());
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
    if (e.key === 'Alt') isAltPressed = true;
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

// Automatically migrate legacy flat documents: existing objects are nested into the smallest containing Frame/Section.
function migrateExistingNesting(): void {
    objects = objects.map(normalizeObject);
    objects.forEach(obj => {
        if (obj.parentId && !getObjectById(obj.parentId)) obj.parentId = null;
    });
    objects.forEach(obj => {
        if (!obj.parentId && !isContainer(obj)) assignParent(obj);
    });
}

// Keep the lower toolbar independent from the right panel. It is never re-rendered by renderRightPanel().
ensureLayerStyles();
installToolbarFixes();
resize();
migrateExistingNesting();
updateLayersPanel();
renderRightPanel();
draw();