const canvas = document.getElementById('canvas' as string) as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;

let objects: any[] = [];
let activeObj: any = null;
let copiedObj: any = null;

let historyStack: string[] = [];
let redoStack: string[] = [];

function saveState() {
    historyStack.push(JSON.stringify(objects));
    if (historyStack.length > 50) historyStack.shift();
    redoStack = [];
}

(window as any).activeObj = activeObj;

let currentTool = 'move';

(window as any).setToolState = (tool: string) => { 
    currentTool = tool.toLowerCase().trim(); 
    if (currentTool === 'frame' || currentTool === 'rectangle' || currentTool === 'section' || currentTool === 'slice') {
        canvas.style.cursor = 'crosshair';
    } else {
        canvas.style.cursor = 'default';
    }
};

(window as any).selectMainTool = (groupNum: number, iconHtml: string, toolName: string, layerText: string) => {
    currentTool = toolName.toLowerCase().trim();
    (window as any).setToolState(currentTool);

    document.querySelectorAll('.floating-toolbar .tool-btn').forEach(b => b.classList.remove('active-tool'));
    const btn = document.getElementById(`main-tool-${groupNum}`);
    if (btn) btn.classList.add('active-tool');

    if (currentTool === 'frame') {
        renderFramePresetsPanel();
    }
};

let camera = { x: window.innerWidth / 2, y: window.innerHeight / 2, zoom: 1 };
let isPanning = false;
let isDrawing = false;
let isDraggingObj = false;
let activeResizeHandle: string | null = null;
let startMouse = { x: 0, y: 0 };
let objStart = { x: 0, y: 0, w: 0, h: 0 };

function resize() {
    const container = canvas.parentElement!;
    canvas.width = container.clientWidth;
    canvas.height = container.clientHeight;
    draw();
}
window.addEventListener('resize', resize);
resize();

// --- ГОРЯЧИЕ КЛАВИШИ (С ПОДДЕРЖКОЙ АНГЛИЙСКОЙ И РУССКОЙ РАСКЛАДОК) ---
window.addEventListener('keydown', (e) => {
    const target = document.activeElement as HTMLElement;
    const isInputFocused = target && target.tagName === 'INPUT';

    const key = e.key.toLowerCase();
    const code = e.code; // Физическая клавиша независимо от раскладки (KeyZ, KeyC, KeyV и т.д.)

    // Undo (Ctrl + Z или Ctrl + Ч / Я)
    if ((e.ctrlKey || e.metaKey) && (key === 'z' || code === 'KeyZ') && !e.shiftKey) {
        e.preventDefault();
        if (historyStack.length > 0) {
            redoStack.push(JSON.stringify(objects));
            objects = JSON.parse(historyStack.pop()!);
            activeObj = null;
            (window as any).activeObj = null;
            restorePagePanel();
            updateLayersPanel();
            draw();
        }
        return;
    }

    // Redo (Ctrl + Shift + Z / Ctrl + Y / Ctrl + Shift + Ч)
    if ((e.ctrlKey || e.metaKey) && ( ((key === 'z' || code === 'KeyZ') && e.shiftKey) || key === 'y' || code === 'KeyY' )) {
        e.preventDefault();
        if (redoStack.length > 0) {
            historyStack.push(JSON.stringify(objects));
            objects = JSON.parse(redoStack.pop()!);
            activeObj = null;
            (window as any).activeObj = null;
            restorePagePanel();
            updateLayersPanel();
            draw();
        }
        return;
    }

    // Copy (Ctrl + C или Ctrl + С)
    if ((e.ctrlKey || e.metaKey) && (key === 'c' || code === 'KeyC') && activeObj) {
        e.preventDefault();
        copiedObj = JSON.parse(JSON.stringify(activeObj));
        return;
    }

    // Paste (Ctrl + V или Ctrl + М)
    if ((e.ctrlKey || e.metaKey) && (key === 'v' || code === 'KeyV') && copiedObj) {
        e.preventDefault();
        saveState();
        const newObj = JSON.parse(JSON.stringify(copiedObj));
        newObj.id = 'obj_' + Date.now();
        newObj.name = newObj.name + ' (Copy)';
        newObj.x += 20;
        newObj.y += 20;
        objects.push(newObj);
        activeObj = newObj;
        (window as any).activeObj = activeObj;
        updateInputs();
        renderRightPanel();
        updateLayersPanel();
        draw();
        return;
    }

    if (!isInputFocused && (e.key === 'Delete' || e.key === 'Backspace') && activeObj) {
        e.preventDefault();
        saveState();
        objects = objects.filter(o => o !== activeObj);
        activeObj = null;
        (window as any).activeObj = null;
        restorePagePanel();
        draw();
        return;
    }

    if (isInputFocused) return;

    // Инструменты (Поддержка латиницы и кириллицы: V/М, F/А, R/К, S/Ы)
    if (key === 'v' || code === 'KeyV' || key === 'м' || key === 'ь') {
        (window as any).selectMainTool(1, '<i class="fa-solid fa-paper-plane"></i>', 'Move', 'Page');
    } else if (key === 'f' || code === 'KeyF' || key === 'а' || key === 'ф') {
        (window as any).selectMainTool(2, '<i class="fa-solid fa-hashtag"></i>', 'Frame', 'Frame');
    } else if (key === 'r' || code === 'KeyR' || key === 'к' || key === 'г') {
        (window as any).selectMainTool(3, '<i class="fa-regular fa-square"></i>', 'Rectangle', 'Rectangle');
    } else if (key === 's' || code === 'KeyS' || key === 'ы' || key === 'і') {
        if (e.shiftKey) {
            (window as any).selectMainTool(2, '<i class="fa-solid fa-square"></i>', 'Section', 'Section');
        } else {
            (window as any).selectMainTool(2, '<i class="fa-solid fa-slash"></i>', 'Slice', 'Slice');
        }
    }
});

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
    return {
        x: wx * camera.zoom + camera.x,
        y: wy * camera.zoom + camera.y
    };
}

function updateInputs() {
    if (!activeObj) return;
    const ix = document.getElementById('input-x') as HTMLInputElement;
    const iy = document.getElementById('input-y') as HTMLInputElement;
    const iw = document.getElementById('input-w') as HTMLInputElement;
    const ih = document.getElementById('input-h') as HTMLInputElement;
    if(ix) ix.value = Math.round(activeObj.x).toString();
    if(iy) iy.value = Math.round(activeObj.y).toString();
    if(iw) iw.value = Math.round(activeObj.w).toString();
    if(ih) ih.value = Math.round(activeObj.h).toString();
}

(window as any).updateObjFromInputs = () => {
    if (!activeObj) return;
    saveState();
    activeObj.x = parseFloat((document.getElementById('input-x') as HTMLInputElement).value) || 0;
    activeObj.y = parseFloat((document.getElementById('input-y') as HTMLInputElement).value) || 0;
    activeObj.w = parseFloat((document.getElementById('input-w') as HTMLInputElement).value) || 10;
    activeObj.h = parseFloat((document.getElementById('input-h') as HTMLInputElement).value) || 10;
    draw();
};

(window as any).updateObjFill = (colorHex: string) => {
    if (!activeObj) return;
    saveState();
    activeObj.fill = colorHex.startsWith('#') ? colorHex : '#' + colorHex;
    draw();
    updateLayersPanel();
};

(window as any).updateObjOpacity = (val: string) => {
    if (!activeObj) return;
    saveState();
    activeObj.opacity = val;
    draw();
};

(window as any).updateObjRadius = (val: string) => {
    if (!activeObj) return;
    saveState();
    activeObj.radius = val;
    draw();
};

const framePresetsData: Record<string, { name: string, w: number, h: number }[]> = {
    "Phone": [
        { name: "iPhone 17", w: 402, h: 874 },
        { name: "iPhone 16 & 17 Pro", w: 402, h: 874 },
        { name: "iPhone 16", w: 393, h: 852 },
        { name: "iPhone 16 & 17 Pro Max", w: 440, h: 956 },
        { name: "iPhone 16 Plus", w: 430, h: 932 },
        { name: "iPhone Air", w: 420, h: 912 },
        { name: "iPhone 14 & 15 Pro Max", w: 430, h: 932 },
        { name: "iPhone 14 & 15 Pro", w: 393, h: 852 },
        { name: "iPhone 13 & 14", w: 390, h: 844 },
        { name: "iPhone 14 Plus", w: 428, h: 926 },
        { name: "Android Compact", w: 412, h: 917 },
        { name: "Android Medium", w: 700, h: 840 }
    ],
    "Tablet": [
        { name: "iPad mini 8.3", w: 744, h: 1133 },
        { name: "Surface Pro 8", w: 1440, h: 960 },
        { name: "iPad Pro 11\"", w: 834, h: 1194 },
        { name: "iPad Pro 12.9\"", w: 1024, h: 1366 },
        { name: "Android Expanded", w: 1280, h: 800 }
    ],
    "Desktop": [
        { name: "MacBook Air", w: 1280, h: 832 },
        { name: "MacBook Pro 14\"", w: 1512, h: 982 },
        { name: "MacBook Pro 16\"", w: 1728, h: 1117 },
        { name: "Desktop", w: 1440, h: 1024 },
        { name: "Wireframes", w: 1440, h: 1024 },
        { name: "TV", w: 1280, h: 720 }
    ],
    "Presentation": [
        { name: "Slide 16:9", w: 1920, h: 1080 },
        { name: "Slide 4:3", w: 1024, h: 768 }
    ],
    "Watch": [
        { name: "Apple Watch Series 10 42mm", w: 187, h: 223 },
        { name: "Apple Watch Series 10 46mm", w: 208, h: 248 },
        { name: "Apple Watch 41mm", w: 176, h: 215 },
        { name: "Apple Watch 45mm", w: 198, h: 242 },
        { name: "Apple Watch 44mm", w: 184, h: 224 },
        { name: "Apple Watch 40mm", w: 162, h: 197 }
    ],
    "Paper": [
        { name: "A4", w: 595, h: 842 },
        { name: "A5", w: 420, h: 595 },
        { name: "A6", w: 297, h: 420 },
        { name: "Letter", w: 612, h: 792 },
        { name: "Tabloid", w: 792, h: 1224 }
    ],
    "Social media": [
        { name: "Twitter post", w: 1200, h: 675 },
        { name: "Twitter header", w: 1500, h: 500 },
        { name: "Facebook post", w: 1200, h: 630 },
        { name: "Facebook cover", w: 820, h: 312 },
        { name: "Instagram post", w: 1080, h: 1350 },
        { name: "Instagram story", w: 1080, h: 1920 },
        { name: "Dribbble shot", w: 400, h: 300 },
        { name: "Dribbble shot HD", w: 800, h: 600 },
        { name: "LinkedIn cover", w: 1584, h: 396 }
    ],
    "Figma Community": [
        { name: "Plugin icon", w: 128, h: 128 },
        { name: "Profile banner", w: 1680, h: 240 },
        { name: "Plugin / file cover", w: 1920, h: 1080 }
    ],
    "Archive": []
};

let openCategory: string | null = "Phone";

function renderFramePresetsPanel() {
    const rightPanel = document.getElementById('right-panel-content');
    if (!rightPanel) return;

    let html = `
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px; border-bottom: 1px solid #e5e5e5; padding-bottom: 10px;">
            <div style="font-weight: 600; font-size: 13px; color: #333;">Frame</div>
        </div>
    `;

    for (const catName of Object.keys(framePresetsData)) {
        const isOpen = openCategory === catName;
        const icon = isOpen ? '<i class="fa-solid fa-caret-down" style="width: 12px;"></i>' : '<i class="fa-solid fa-caret-right" style="width: 12px;"></i>';
        
        html += `
            <div onclick="window.toggleFrameCategory('${catName}')" style="display: flex; align-items: center; gap: 6px; padding: 6px 4px; cursor: pointer; font-weight: 500; font-size: 12px; color: #333; border-bottom: 1px solid #f0f0f0;">
                ${icon} <span>${catName}</span>
            </div>
        `;

        if (isOpen) {
            const items = framePresetsData[catName];
            items.forEach(item => {
                html += `
                    <div onclick="window.createPresetFrame('${item.name}', ${item.w}, ${item.h})" style="display: flex; justify-content: space-between; padding: 4px 8px 4px 22px; cursor: pointer; color: #555; font-size: 11px; border-radius: 3px;" onmouseover="this.style.background='#e6f4ff'; this.style.color='#0d99ff'" onmouseout="this.style.background='transparent'; this.style.color='#555'">
                        <span>${item.name}</span>
                        <span style="color: #888; font-size: 10px;">${item.w}&times;${item.h}</span>
                    </div>
                `;
            });
        }
    }

    rightPanel.innerHTML = html;
}

(window as any).toggleFrameCategory = (catName: string) => {
    openCategory = openCategory === catName ? null : catName;
    renderFramePresetsPanel();
};

// ИСПРАВЛЕНО: Создание фрейма из шаблона строго посередине экрана (учет размеров холста и зума)
(window as any).createPresetFrame = (name: string, w: number, h: number) => {
    saveState();

    const margin = 100;
    const scaleX = (canvas.width - margin) / w;
    const scaleY = (canvas.height - margin) / h;
    camera.zoom = Math.min(Math.max(Math.min(scaleX, scaleY), 0.1), 2);

    // Центрируем мировые координаты фрейма ровно по центру экрана
    const cx = -w / 2;
    const cy = -h / 2;

    camera.x = canvas.width / 2 - (cx + w / 2) * camera.zoom;
    camera.y = canvas.height / 2 - (cy + h / 2) * camera.zoom;

    activeObj = {
        id: 'obj_' + Date.now(),
        type: 'frame',
        name: name,
        x: cx,
        y: cy,
        w: w,
        h: h,
        fill: '#FFFFFF',
        opacity: '100%',
        radius: '0',
        parentId: null
    };
    objects.push(activeObj);
    (window as any).activeObj = activeObj;
    updateInputs();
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

function getObjectBounds(obj: any) {
    const p1 = worldToScreen(obj.x, obj.y);
    const p2 = worldToScreen(obj.x + obj.w, obj.y + obj.h);

    return {
        left: Math.min(p1.x, p2.x),
        right: Math.max(p1.x, p2.x),
        top: Math.min(p1.y, p2.y),
        bottom: Math.max(p1.y, p2.y)
    };
}

function isPointInsideObject(obj: any, worldPos: { x: number, y: number }) {
    const left = Math.min(obj.x, obj.x + obj.w);
    const right = Math.max(obj.x, obj.x + obj.w);
    const top = Math.min(obj.y, obj.y + obj.h);
    const bottom = Math.max(obj.y, obj.y + obj.h);

    return worldPos.x >= left && worldPos.x <= right &&
           worldPos.y >= top && worldPos.y <= bottom;
}

function getInteractionZone(obj: any, mx: number, my: number): string | null {
    if (!obj) return null;

    const bounds = getObjectBounds(obj);
    const handleSize = 16;
    const half = handleSize / 2;

    const corners = {
        TL: { x: bounds.left, y: bounds.top, cursor: 'nwse-resize' },
        TR: { x: bounds.right, y: bounds.top, cursor: 'nesw-resize' },
        BL: { x: bounds.left, y: bounds.bottom, cursor: 'nesw-resize' },
        BR: { x: bounds.right, y: bounds.bottom, cursor: 'nwse-resize' }
    };

    for (const key of Object.keys(corners)) {
        const h = (corners as any)[key];
        if (mx >= h.x - half && mx <= h.x + half &&
            my >= h.y - half && my <= h.y + half) {
            return key;
        }
    }

    const tolerance = 6;

    const nearLeft = Math.abs(mx - bounds.left) <= tolerance &&
                     my >= bounds.top - tolerance &&
                     my <= bounds.bottom + tolerance;

    const nearRight = Math.abs(mx - bounds.right) <= tolerance &&
                       my >= bounds.top - tolerance &&
                       my <= bounds.bottom + tolerance;

    const nearTop = Math.abs(my - bounds.top) <= tolerance &&
                    mx >= bounds.left - tolerance &&
                    mx <= bounds.right + tolerance;

    const nearBottom = Math.abs(my - bounds.bottom) <= tolerance &&
                       mx >= bounds.left - tolerance &&
                       mx <= bounds.right + tolerance;

    if (nearLeft) return 'ML';
    if (nearRight) return 'MR';
    if (nearTop) return 'TC';
    if (nearBottom) return 'BC';

    const worldPos = screenToWorld(
        canvas.getBoundingClientRect().left + mx,
        canvas.getBoundingClientRect().top + my
    );

    if (isPointInsideObject(obj, worldPos)) {
        return 'MOVE';
    }

    return null;
}

function setCursorForZone(zone: string | null) {
    switch (zone) {
        case 'TL':
        case 'BR':
            canvas.style.cursor = 'nwse-resize';
            break;
        case 'TR':
        case 'BL':
            canvas.style.cursor = 'nesw-resize';
            break;
        case 'ML':
        case 'MR':
            canvas.style.cursor = 'ew-resize';
            break;
        case 'TC':
        case 'BC':
            canvas.style.cursor = 'ns-resize';
            break;
        case 'MOVE':
            canvas.style.cursor = 'move';
            break;
        default:
            canvas.style.cursor = 'default';
    }
}

canvas.addEventListener('mousedown', (e) => {
    e.stopPropagation();
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const worldPos = screenToWorld(e.clientX, e.clientY);

    const tool = currentTool.toLowerCase();

    if (tool === 'frame' || tool === 'rectangle' || tool === 'section' || tool === 'slice') {
        isDrawing = true;
        let objName = 'Rectangle 1';
        let defaultFill = '#D9D9D9';

        if (tool === 'frame') {
            objName = `Frame ${objects.length + 1}`;
            defaultFill = '#FFFFFF';
        } else if (tool === 'section') {
            objName = `Section ${objects.length + 1}`;
            defaultFill = 'rgba(255, 255, 255, 0.4)';
        } else if (tool === 'slice') {
            objName = `Slice ${objects.length + 1}`;
            defaultFill = 'rgba(0, 153, 255, 0.05)';
        } else if (tool === 'rectangle') {
            objName = `Rectangle ${objects.length + 1}`;
        }
        
        saveState();
        activeObj = {
            id: 'obj_' + Date.now(),
            type: tool,
            name: objName,
            x: worldPos.x,
            y: worldPos.y,
            w: 0,
            h: 0,
            fill: defaultFill,
            opacity: '100%',
            radius: '0',
            parentId: null
        };
        (window as any).activeObj = activeObj;
        objects.push(activeObj);

        startMouse = { x: e.clientX, y: e.clientY };
        draw();
        return;
    }

    if (tool === 'move' || tool === 'hand tool' || tool === 'scale') {
        let hitObj: any = null;

        for (let i = objects.length - 1; i >= 0; i--) {
            const candidate = objects[i];
            if (isPointInsideObject(candidate, worldPos)) {
                hitObj = candidate;
                break;
            }
        }

        if (hitObj) {
            if (activeObj !== hitObj) {
                activeObj = hitObj;
                (window as any).activeObj = activeObj;
                renderRightPanel();
                draw();
            }

            const zone = getInteractionZone(activeObj, mx, my);

            if (zone && zone !== 'MOVE') {
                saveState();
                activeResizeHandle = zone;
                startMouse = { x: e.clientX, y: e.clientY };
                objStart = {
                    x: activeObj.x,
                    y: activeObj.y,
                    w: activeObj.w,
                    h: activeObj.h
                };
                return;
            }

            if (zone === 'MOVE') {
                saveState();
                isDraggingObj = true;
                startMouse = { x: e.clientX, y: e.clientY };
                objStart = {
                    x: activeObj.x,
                    y: activeObj.y,
                    w: activeObj.w,
                    h: activeObj.h
                };
                return;
            }
        }

        if (activeObj) {
            activeObj = null;
            (window as any).activeObj = null;
            restorePagePanel();
            draw();
        }

        isPanning = true;
        startMouse = { x: e.clientX, y: e.clientY };
        return;
    }
});

window.addEventListener('mousemove', (e) => {
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const tool = currentTool.toLowerCase();

    if (tool === 'frame' || tool === 'rectangle' || tool === 'section' || tool === 'slice') {
        canvas.style.cursor = 'crosshair';
        
        if (isDrawing && activeObj) {
            const worldPos = screenToWorld(e.clientX, e.clientY);
            activeObj.w = worldPos.x - activeObj.x;
            activeObj.h = worldPos.y - activeObj.y;
            updateInputs();
            draw();
        }
        return;
    }

    if (!activeResizeHandle && !isDrawing && !isDraggingObj && !isPanning && tool === 'move') {
        const worldPos = screenToWorld(e.clientX, e.clientY);
        let hoveredObj: any = null;

        for (let i = objects.length - 1; i >= 0; i--) {
            if (isPointInsideObject(objects[i], worldPos)) {
                hoveredObj = objects[i];
                break;
            }
        }

        if (hoveredObj) {
            const zone = getInteractionZone(hoveredObj, mx, my);
            setCursorForZone(zone);
        } else {
            canvas.style.cursor = 'default';
        }
    }

    if (activeResizeHandle && activeObj) {
        const dx = (e.clientX - startMouse.x) / camera.zoom;
        const dy = (e.clientY - startMouse.y) / camera.zoom;

        if (activeResizeHandle === 'BR') {
            activeObj.w = Math.max(10, objStart.w + dx);
            activeObj.h = Math.max(10, objStart.h + dy);
        } else if (activeResizeHandle === 'TL') {
            const newW = objStart.w - dx;
            const newH = objStart.h - dy;
            if (newW > 10) { activeObj.x = objStart.x + dx; activeObj.w = newW; }
            if (newH > 10) { activeObj.y = objStart.y + dy; activeObj.h = newH; }
        } else if (activeResizeHandle === 'TR') {
            const newW = objStart.w + dx;
            const newH = objStart.h - dy;
            if (newW > 10) { activeObj.w = newW; }
            if (newH > 10) { activeObj.y = objStart.y + dy; activeObj.h = newH; }
        } else if (activeResizeHandle === 'BL') {
            const newW = objStart.w - dx;
            const newH = objStart.h + dy;
            if (newW > 10) { activeObj.x = objStart.x + dx; activeObj.w = newW; }
            if (newH > 10) { activeObj.h = newH; }
        } else if (activeResizeHandle === 'MR') {
            activeObj.w = Math.max(10, objStart.w + dx);
        } else if (activeResizeHandle === 'ML') {
            const newW = objStart.w - dx;
            if (newW > 10) { activeObj.x = objStart.x + dx; activeObj.w = newW; }
        } else if (activeResizeHandle === 'BC') {
            activeObj.h = Math.max(10, objStart.h + dy);
        } else if (activeResizeHandle === 'TC') {
            const newH = objStart.h - dy;
            if (newH > 10) { activeObj.y = objStart.y + dy; activeObj.h = newH; }
        }

        updateInputs();
        draw();
        return;
    }

    if (isDraggingObj && activeObj) {
        const dx = (e.clientX - startMouse.x) / camera.zoom;
        const dy = (e.clientY - startMouse.y) / camera.zoom;
        activeObj.x = objStart.x + dx;
        activeObj.y = objStart.y + dy;

        const parents = objects.filter(o => (o.type === 'frame' || o.type === 'section') && o !== activeObj);
        let foundParent: any = null;
        for (const p of parents) {
            const pLeft = Math.min(p.x, p.x + p.w);
            const pRight = Math.max(p.x, p.x + p.w);
            const pTop = Math.min(p.y, p.y + p.h);
            const pBottom = Math.max(p.y, p.y + p.h);

            if (activeObj.x >= pLeft && activeObj.x <= pRight && activeObj.y >= pTop && activeObj.y <= pBottom) {
                foundParent = p;
                break;
            }
        }

        objects.forEach(o => { o.isTargetParent = (o === foundParent); });

        updateInputs();
        draw();
        return;
    }

    if (isPanning) {
        camera.x += e.clientX - startMouse.x;
        camera.y += e.clientY - startMouse.y;
        startMouse = { x: e.clientX, y: e.clientY };
        draw();
    }
});

window.addEventListener('mouseup', () => {
    objects.forEach(o => o.isTargetParent = false);

    if (isDrawing && activeObj) {
        if (activeObj.w < 0) { 
            activeObj.x += activeObj.w; 
            activeObj.w = Math.abs(activeObj.w); 
        }
        if (activeObj.h < 0) { 
            activeObj.y += activeObj.h; 
            activeObj.h = Math.abs(activeObj.h); 
        }

        if (activeObj.w < 2 && activeObj.h < 2) {
            objects = objects.filter(o => o !== activeObj);
            activeObj = null;
            (window as any).activeObj = null;
        } else {
            const parents = objects.filter(o => (o.type === 'frame' || o.type === 'section') && o !== activeObj);
            let foundParent: any = null;

            for (const p of parents) {
                const pLeft = Math.min(p.x, p.x + p.w);
                const pRight = Math.max(p.x, p.x + p.w);
                const pTop = Math.min(p.y, p.y + p.h);
                const pBottom = Math.max(p.y, p.y + p.h);

                if (activeObj.x >= pLeft && activeObj.x <= pRight && activeObj.y >= pTop && activeObj.y <= pBottom) {
                    foundParent = p;
                    break;
                }
            }

            activeObj.parentId = foundParent ? foundParent.id : null;

            updateInputs();
            renderRightPanel();
            updateLayersPanel();
        }
    }

    if (isDraggingObj && activeObj) {
        const parents = objects.filter(o => (o.type === 'frame' || o.type === 'section') && o !== activeObj);
        let foundParent: any = null;

        for (const p of parents) {
            const pLeft = Math.min(p.x, p.x + p.w);
            const pRight = Math.max(p.x, p.x + p.w);
            const pTop = Math.min(p.y, p.y + p.h);
            const pBottom = Math.max(p.y, p.y + p.h);

            if (activeObj.x >= pLeft && activeObj.x <= pRight && activeObj.y >= pTop && activeObj.y <= pBottom) {
                foundParent = p;
                break;
            }
        }

        activeObj.parentId = foundParent ? foundParent.id : null;
        updateLayersPanel();
    }

    if (isDrawing && activeObj) {
        (window as any).selectMainTool(1, '<i class="fa-solid fa-paper-plane"></i>', 'Move', 'Page');
    }

    isPanning = false;
    isDrawing = false;
    isDraggingObj = false;
    activeResizeHandle = null;
    draw();
});

canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const zoomFactor = Math.exp((e.deltaY < 0 ? 1 : -1) * 0.1);
    const mouseX = e.clientX;
    const mouseY = e.clientY;

    camera.x = mouseX - (mouseX - camera.x) * zoomFactor;
    camera.y = mouseY - (mouseY - camera.y) * zoomFactor;
    camera.zoom *= zoomFactor;
    draw();
}, { passive: false });

function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    ctx.save();
    ctx.translate(camera.x, camera.y);
    ctx.scale(camera.zoom, camera.zoom);

    objects.forEach(obj => {
        if (obj.type === 'frame') {
            ctx.fillStyle = obj.fill;
            ctx.fillRect(obj.x, obj.y, obj.w, obj.h);
            
            if (obj.isTargetParent) {
                ctx.strokeStyle = '#0d99ff';
                ctx.lineWidth = 2;
            } else {
                ctx.strokeStyle = '#cccccc';
                ctx.lineWidth = 1;
            }
            ctx.strokeRect(obj.x, obj.y, obj.w, obj.h);

            ctx.fillStyle = '#888888';
            ctx.font = '11px -apple-system, sans-serif';
            ctx.fillText(obj.name, obj.x, obj.y - 6);
        } else if (obj.type === 'section') {
            ctx.fillStyle = obj.fill;
            ctx.fillRect(obj.x, obj.y, obj.w, obj.h);

            if (obj.isTargetParent) {
                ctx.strokeStyle = '#0d99ff';
                ctx.lineWidth = 2;
            } else {
                ctx.strokeStyle = '#b7b7b7';
                ctx.lineWidth = 1;
            }
            ctx.strokeRect(obj.x, obj.y, obj.w, obj.h);

            ctx.fillStyle = '#333333';
            ctx.font = '500 12px -apple-system, sans-serif';
            ctx.fillText(obj.name, obj.x, obj.y - 8);
        } else if (obj.type === 'slice') {
            ctx.fillStyle = obj.fill;
            ctx.fillRect(obj.x, obj.y, obj.w, obj.h);
            ctx.strokeStyle = '#0d99ff';
            ctx.lineWidth = 1;
            ctx.setLineDash([4, 4]);
            ctx.strokeRect(obj.x, obj.y, obj.w, obj.h);
            ctx.setLineDash([]);

            ctx.fillStyle = '#0d99ff';
            ctx.font = '11px -apple-system, sans-serif';
            ctx.fillText('Slice', obj.x + 4, obj.y + 16);
        } else {
            ctx.fillStyle = obj.fill;
            ctx.fillRect(obj.x, obj.y, obj.w, obj.h);
            ctx.strokeStyle = '#cccccc';
            ctx.lineWidth = 1;
            ctx.strokeRect(obj.x, obj.y, obj.w, obj.h);
        }
    });

    ctx.restore();

    if (activeObj) {
        const handles = getHandles();
        if (!handles) return;

        const p1 = worldToScreen(activeObj.x, activeObj.y);
        const p2 = worldToScreen(activeObj.x + activeObj.w, activeObj.y + activeObj.h);

        ctx.strokeStyle = '#0d99ff';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(p1.x, p1.y, p2.x - p1.x, p2.y - p1.y);

        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#0d99ff';
        ctx.lineWidth = 1.5;

        const visualSize = 8;

        for (let key in handles) {
            const h = (handles as any)[key];
            ctx.fillRect(
                h.x - visualSize / 2,
                h.y - visualSize / 2,
                visualSize,
                visualSize
            );
            ctx.strokeRect(
                h.x - visualSize / 2,
                h.y - visualSize / 2,
                visualSize,
                visualSize
            );
        }
    }
}

function renderRightPanel() {
    const rightPanel = document.getElementById('right-panel-content');
    if (!rightPanel) return;

    if (!activeObj) {
        rightPanel.innerHTML = `<div style="padding: 16px; color: #888; font-size: 12px;">No selection</div>`;
        return;
    }

    const cleanHex = activeObj.fill.replace('#','');

    rightPanel.innerHTML = `
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px; border-bottom: 1px solid #e5e5e5; padding-bottom: 10px;">
            <div style="font-weight: 600; font-size: 13px; color: #333;">${activeObj.name}</div>
            <div style="font-size: 12px; color: #666; display: flex; gap: 8px;">
                <i class="fa-solid fa-code" style="cursor: pointer;"></i>
                <i class="fa-solid fa-table-cells" style="cursor: pointer;"></i>
                <i class="fa-regular fa-moon" style="cursor: pointer;"></i>
            </div>
        </div>

        <div style="font-weight: 600; font-size: 11px; color: #333; margin-bottom: 8px;">Position</div>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin-bottom: 12px;">
            <div style="background: #f5f5f5; border-radius: 4px; padding: 4px 8px; display: flex; align-items: center; border: 1px solid #e5e5e5;">
                <span style="color: #888; font-size: 11px; margin-right: 6px;">X</span>
                <input type="number" id="input-x" value="${Math.round(activeObj.x)}" onchange="updateObjFromInputs()" style="border: none; background: transparent; width: 100%; font-size: 12px; outline: none;">
            </div>
            <div style="background: #f5f5f5; border-radius: 4px; padding: 4px 8px; display: flex; align-items: center; border: 1px solid #e5e5e5;">
                <span style="color: #888; font-size: 11px; margin-right: 6px;">Y</span>
                <input type="number" id="input-y" value="${Math.round(activeObj.y)}" onchange="updateObjFromInputs()" style="border: none; background: transparent; width: 100%; font-size: 12px; outline: none;">
            </div>
        </div>

        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
            <span style="font-weight: 600; font-size: 11px; color: #333;">Layout</span>
            <span style="color: #666; font-size: 12px; display: flex; gap: 6px;"><i class="fa-solid fa-expand"></i> <i class="fa-solid fa-bars"></i></span>
        </div>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin-bottom: 12px;">
            <div style="background: #f5f5f5; border-radius: 4px; padding: 4px 8px; display: flex; align-items: center; border: 1px solid #e5e5e5;">
                <span style="color: #888; font-size: 11px; margin-right: 6px;">W</span>
                <input type="number" id="input-w" value="${Math.round(activeObj.w)}" onchange="updateObjFromInputs()" style="border: none; background: transparent; width: 100%; font-size: 12px; outline: none;">
            </div>
            <div style="background: #f5f5f5; border-radius: 4px; padding: 4px 8px; display: flex; align-items: center; border: 1px solid #e5e5e5;">
                <span style="color: #888; font-size: 11px; margin-right: 6px;">H</span>
                <input type="number" id="input-h" value="${Math.round(activeObj.h)}" onchange="updateObjFromInputs()" style="border: none; background: transparent; width: 100%; font-size: 12px; outline: none;">
            </div>
        </div>

        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; border-top: 1px solid #eee; padding-top: 10px;">
            <span style="font-weight: 600; font-size: 11px; color: #333;">Appearance</span>
            <span style="color: #666; font-size: 12px; display: flex; gap: 8px;"><i class="fa-regular fa-eye"></i> <i class="fa-solid fa-droplet"></i></span>
        </div>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin-bottom: 12px;">
            <div style="background: #f5f5f5; border-radius: 4px; padding: 4px 8px; display: flex; align-items: center; border: 1px solid #e5e5e5;">
                <span style="color: #888; font-size: 11px; margin-right: 6px;">Opacity</span>
                <input type="text" value="${activeObj.opacity}" oninput="window.updateObjOpacity(this.value)" style="border: none; background: transparent; width: 100%; font-size: 12px; outline: none;">
            </div>
            <div style="background: #f5f5f5; border-radius: 4px; padding: 4px 8px; display: flex; align-items: center; border: 1px solid #e5e5e5;">
                <span style="color: #888; font-size: 11px; margin-right: 6px;">Radius</span>
                <input type="text" value="${activeObj.radius}" oninput="window.updateObjRadius(this.value)" style="border: none; background: transparent; width: 100%; font-size: 12px; outline: none;">
            </div>
        </div>

        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; border-top: 1px solid #eee; padding-top: 10px;">
            <span style="font-weight: 600; font-size: 11px; color: #333;">Fill</span>
            <span style="color: #666; font-size: 12px; display: flex; gap: 8px;"><i class="fa-solid fa-table-cells"></i> <i class="fa-solid fa-plus" style="cursor: pointer;"></i></span>
        </div>
        <div style="display: flex; align-items: center; justify-content: space-between; background: #f9f9f9; padding: 6px; border: 1px solid #e5e5e5; border-radius: 4px; margin-bottom: 12px;">
            <div style="display: flex; align-items: center; gap: 6px;">
                <span style="background: ${activeObj.fill}; width: 16px; height: 16px; border-radius: 3px; display: inline-block; border: 1px solid #ccc;"></span>
                <input type="text" value="${cleanHex}" oninput="window.updateObjFill(this.value)" style="border: none; background: transparent; font-size: 11px; font-family: monospace; width: 60px; outline: none;">
            </div>
            <div style="display: flex; align-items: center; gap: 8px; font-size: 11px; color: #666;">
                <span>100%</span>
                <i class="fa-regular fa-eye" style="cursor: pointer;"></i>
                <i class="fa-solid fa-minus" style="cursor: pointer;"></i>
            </div>
        </div>

        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; border-top: 1px solid #eee; padding-top: 10px;">
            <span style="font-weight: 600; font-size: 11px; color: #333;">Stroke</span>
            <i class="fa-solid fa-plus" style="cursor: pointer; font-size: 12px; color: #666;"></i>
        </div>

        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; border-top: 1px solid #eee; padding-top: 10px;">
            <span style="font-weight: 600; font-size: 11px; color: #333;">Effects</span>
            <i class="fa-solid fa-plus" style="cursor: pointer; font-size: 12px; color: #666;"></i>
        </div>

        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; border-top: 1px solid #eee; padding-top: 10px;">
            <span style="font-weight: 600; font-size: 11px; color: #333;">Layout guide</span>
            <i class="fa-solid fa-plus" style="cursor: pointer; font-size: 12px; color: #666;"></i>
        </div>

        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; border-top: 1px solid #eee; padding-top: 10px;">
            <span style="font-weight: 600; font-size: 11px; color: #333;">Export</span>
            <i class="fa-solid fa-plus" style="cursor: pointer; font-size: 12px; color: #666;"></i>
        </div>
    `;
}

function updateLayersPanel() {
    const layerContainer = document.querySelector('.left-panel .panel-section:nth-child(2)');
    if (!layerContainer) return;

    if (objects.length === 0) {
        layerContainer.innerHTML = `
            <div class="panel-title">Layers</div>
            <div id="layer-name" style="color: #555;">Page</div>
        `;
        return;
    }

    let html = `<div class="panel-title">Layers</div>`;
    const rootObjects = objects.filter(o => !o.parentId).reverse();

    rootObjects.forEach(obj => {
        html += renderLayerItem(obj, 0);
    });

    layerContainer.innerHTML = html;
}

function renderLayerItem(obj: any, depth: number) {
    let iconClass = 'fa-regular fa-square';
    if (obj.type === 'frame') iconClass = 'fa-solid fa-hashtag';
    else if (obj.type === 'section') iconClass = 'fa-solid fa-square';
    else if (obj.type === 'slice') iconClass = 'fa-solid fa-slash';

    const isActive = activeObj === obj ? 'active' : '';
    const paddingLeft = depth * 14 + 6;

    let itemHtml = `
        <div class="layer-item-wrapper" style="position: relative;"
             ondragover="window.handleDragOver(event, '${obj.id}')"
             ondragleave="window.handleDragLeave(event)"
             ondrop="window.handleDrop(event, '${obj.id}')">
             
            <div id="drop-indicator-${obj.id}" style="position: absolute; top: -2px; left: 0; right: 0; height: 2px; background: #0d99ff; display: none; z-index: 10;"></div>

            <div class="layer-item ${isActive}" 
                 id="layer-node-${obj.id}"
                 draggable="true" 
                 ondragstart="window.handleDragStart(event, '${obj.id}')" 
                 style="display: flex; align-items: center; gap: 6px; padding: 4px 6px; padding-left: ${paddingLeft}px; cursor: pointer; border-radius: 4px; ${isActive ? 'background: #e6f4ff; color: #0d99ff;' : ''}" 
                 onclick="window.selectObjectFromLayer('${obj.name}')">
                <i class="${iconClass}" style="font-size:11px;"></i>
                <span>${obj.name}</span>
            </div>
        </div>
    `;

    const children = objects.filter(o => o.parentId === obj.id).reverse();
    children.forEach(child => {
        itemHtml += renderLayerItem(child, depth + 1);
    });

    return itemHtml;
}

let draggedObjId: string | null = null;

(window as any).handleDragStart = (e: DragEvent, id: string) => {
    draggedObjId = id;
    if (e.dataTransfer) {
        e.dataTransfer.setData('text/plain', id);
    }
};

(window as any).handleDragOver = (e: DragEvent, targetId: string) => {
    e.preventDefault();
    if (!draggedObjId || draggedObjId === targetId) return;

    const targetNode = document.getElementById(`layer-node-${targetId}`);
    const indicator = document.getElementById(`drop-indicator-${targetId}`);
    const rect = targetNode?.getBoundingClientRect();
    
    if (rect && indicator) {
        const relY = e.clientY - rect.top;
        if (relY < rect.height / 2) {
            indicator.style.display = 'block';
            targetNode.style.border = 'none';
        } else {
            indicator.style.display = 'none';
            const targetObj = objects.find(o => o.id === targetId);
            if (targetObj && (targetObj.type === 'frame' || targetObj.type === 'section')) {
                targetNode.style.border = '1px dashed #0d99ff';
            }
        }
    }
};

(window as any).handleDragLeave = (e: DragEvent) => {
    document.querySelectorAll('.layer-item').forEach(el => (el as HTMLElement).style.border = 'none');
    document.querySelectorAll('[id^="drop-indicator-"]').forEach(el => (el as HTMLElement).style.display = 'none');
};

(window as any).handleDrop = (e: DragEvent, targetId: string) => {
    e.preventDefault();
    (window as any).handleDragLeave(e);

    if (!draggedObjId || draggedObjId === targetId) return;

    const draggedObj = objects.find(o => o.id === draggedObjId);
    const targetObj = objects.find(o => o.id === targetId);

    if (!draggedObj || !targetObj) return;

    saveState();

    const targetNode = document.getElementById(`layer-node-${targetId}`);
    const rect = targetNode?.getBoundingClientRect();
    const relY = rect ? e.clientY - rect.top : 0;

    const draggedIndex = objects.indexOf(draggedObj);
    if (draggedIndex > -1) {
        objects.splice(draggedIndex, 1);
    }

    const targetIndex = objects.indexOf(targetObj);

    if (rect && relY < rect.height / 2) {
        draggedObj.parentId = targetObj.parentId;
        objects.splice(targetIndex, 0, draggedObj);
    } else {
        if (targetObj.type === 'frame' || targetObj.type === 'section') {
            draggedObj.parentId = targetObj.id;
            objects.push(draggedObj);
        } else {
            draggedObj.parentId = targetObj.parentId;
            objects.splice(targetIndex + 1, 0, draggedObj);
        }
    }

    draggedObjId = null;
    updateLayersPanel();
    draw();
};

(window as any).selectObjectFromLayer = (name: string) => {
    const found = objects.find(o => o.name === name);
    if (found) {
        activeObj = found;
        (window as any).activeObj = activeObj;
        renderRightPanel();
        draw();
    }
};

function restorePagePanel() {
    const rightPanel = document.getElementById('right-panel-content');
    if (rightPanel) {
        rightPanel.innerHTML = `<div style="padding: 16px; color: #888; font-size: 12px;">No selection</div>`;
    }

    updateLayersPanel();
}

(window as any).redrawCanvas = draw;
draw();