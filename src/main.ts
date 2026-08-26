const canvas = document.getElementById('canvas' as string) as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;

let objects: any[] = [];
let activeObj: any = null;

(window as any).activeObj = activeObj;

let currentTool = 'move';
(window as any).setToolState = (tool: string) => { 
    currentTool = tool.toLowerCase(); 
    if (currentTool === 'frame' || currentTool === 'rectangle') {
        canvas.style.cursor = 'crosshair';
    } else {
        canvas.style.cursor = 'default';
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

function screenToWorld(sx: number, sy: number) {
    const rect = canvas.getBoundingClientRect();
    return {
        x: ((sx - rect.left) - camera.x) / camera.zoom,
        y: ((sy - rect.top) - camera.y) / camera.zoom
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
    activeObj.x = parseFloat((document.getElementById('input-x') as HTMLInputElement).value) || 0;
    activeObj.y = parseFloat((document.getElementById('input-y') as HTMLInputElement).value) || 0;
    activeObj.w = parseFloat((document.getElementById('input-w') as HTMLInputElement).value) || 10;
    activeObj.h = parseFloat((document.getElementById('input-h') as HTMLInputElement).value) || 10;
    draw();
};

function getHandles() {
    if (!activeObj) return null;
    const p1 = worldToScreen(activeObj.x, activeObj.y);
    const p2 = worldToScreen(activeObj.x + activeObj.w, activeObj.y + activeObj.h);
    const sz = 10; // Зона захвата мышкой
    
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

canvas.addEventListener('mousedown', (e) => {
    const worldPos = screenToWorld(e.clientX, e.clientY);

    // 1. Проверяем клик по ручкам изменения размера
    const handles = getHandles();
    if (handles) {
        for (let key in handles) {
            const h = (handles as any)[key];
            if (e.clientX >= h.x - h.w && e.clientX <= h.x + h.w &&
                e.clientY >= h.y - h.h && e.clientY <= h.y + h.h) {
                activeResizeHandle = key;
                startMouse = { x: e.clientX, y: e.clientY };
                objStart = { x: activeObj.x, y: activeObj.y, w: activeObj.w, h: activeObj.h };
                return;
            }
        }
    }

    // 2. Проверяем перетаскивание объекта
    if (activeObj && worldPos.x >= activeObj.x && worldPos.x <= activeObj.x + activeObj.w &&
        worldPos.y >= activeObj.y && worldPos.y <= activeObj.y + activeObj.h && currentTool === 'move') {
        isDraggingObj = true;
        startMouse = { x: e.clientX, y: e.clientY };
        objStart = { x: activeObj.x, y: activeObj.y, w: activeObj.w, h: activeObj.h };
        return;
    }

    // 3. Создание нового объекта
    if (currentTool === 'rectangle' || currentTool === 'frame') {
        isDrawing = true;
        const isFrame = currentTool === 'frame';
        
        activeObj = {
            type: currentTool,
            name: isFrame ? 'Frame 1' : 'Rectangle 1',
            x: worldPos.x,
            y: worldPos.y,
            w: 0,
            h: 0,
            fill: isFrame ? '#FFFFFF' : '#D9D9D9'
        };
        (window as any).activeObj = activeObj;
        objects = [activeObj];

        startMouse = { x: e.clientX, y: e.clientY };
        draw();
    } else {
        isPanning = true;
        startMouse = { x: e.clientX, y: e.clientY };
    }
});

window.addEventListener('mousemove', (e) => {
    // Управление курсором при наведении на границы/маркеры активного объекта
    if (!activeResizeHandle && !isDrawing && !isDraggingObj && !isPanning && activeObj && currentTool === 'move') {
        const handles = getHandles();
        let hovered = false;
        if (handles) {
            for (let key in handles) {
                const h = (handles as any)[key];
                if (e.clientX >= h.x - h.w && e.clientX <= h.x + h.w &&
                    e.clientY >= h.y - h.h && e.clientY <= h.y + h.h) {
                    canvas.style.cursor = h.cursor; // Меняем на двунаправленные стрелки
                    hovered = true;
                    break;
                }
            }
        }
        if (!hovered) {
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
        updateInputs();
        draw();
        return;
    }

    if (isDrawing && activeObj) {
        const worldPos = screenToWorld(e.clientX, e.clientY);
        activeObj.w = worldPos.x - activeObj.x;
        activeObj.h = worldPos.y - activeObj.y;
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
            activeObj = null;
            (window as any).activeObj = null;
        } else {
            updateInputs();
            
            const rightPanel = document.getElementById('right-panel-content');
            if (rightPanel && activeObj) {
                rightPanel.innerHTML = `
                    <div id="panel-object">
                        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px;">
                            <div style="display: flex; background: #f0f0f0; border-radius: 6px; padding: 2px;">
                                <button style="background: #ffffff; border: none; padding: 4px 10px; border-radius: 4px; font-weight: 600; font-size: 12px; cursor: pointer; box-shadow: 0 1px 3px rgba(0,0,0,0.1);">Design</button>
                                <button style="background: transparent; border: none; padding: 4px 10px; border-radius: 4px; font-size: 12px; color: #666; cursor: pointer;">Prototype</button>
                            </div>
                            <div style="font-weight: 500; font-size: 12px; color: #333; display: flex; align-items: center; gap: 4px; cursor: pointer;">
                                100% <i class="fa-solid fa-chevron-down" style="font-size: 9px;"></i>
                            </div>
                        </div>

                        <div class="prop-section-title" style="margin-bottom: 8px;"><span>Frame</span></div>

                        <div class="prop-section-title"><span>Position</span></div>
                        <div class="prop-row" style="margin-top: 8px;">
                            <div class="prop-input-box"><span style="color:#888;">X</span> <input type="number" id="input-x" value="${Math.round(activeObj.x)}" onchange="updateObjFromInputs()"></div>
                            <div class="prop-input-box"><span style="color:#888;">Y</span> <input type="number" id="input-y" value="${Math.round(activeObj.y)}" onchange="updateObjFromInputs()"></div>
                        </div>

                        <div class="prop-section-title"><span>Layout</span></div>
                        <div class="prop-row" style="margin-top: 8px;">
                            <div class="prop-input-box"><span style="color:#888;">W</span> <input type="number" id="input-w" value="${Math.round(activeObj.w)}" onchange="updateObjFromInputs()"></div>
                            <div class="prop-input-box"><span style="color:#888;">H</span> <input type="number" id="input-h" value="${Math.round(activeObj.h)}" onchange="updateObjFromInputs()"></div>
                        </div>

                        <div class="prop-section-title"><span>Appearance</span></div>
                        <div class="prop-row" style="margin-top: 8px;">
                            <div class="prop-input-box"><span style="color:#888;">Opacity</span> <input type="text" value="100%"></div>
                            <div class="prop-input-box"><span style="color:#888;">Radius</span> <input type="text" value="0"></div>
                        </div>

                        <div class="prop-section-title">
                            <span>Fill</span>
                            <i class="fa-solid fa-plus" style="cursor:pointer;"></i>
                        </div>
                        <div class="prop-row" style="background:#f9f9f9; padding:6px; border:1px solid #e5e5e5; border-radius:4px; margin-top:8px;">
                            <span style="background: ${activeObj.fill}; width: 16px; height: 16px; border-radius: 3px; display: inline-block; border:1px solid #ccc;"></span>
                            <input type="text" value="${activeObj.fill.replace('#','')}" style="border:none; background:transparent; font-size:11px; font-family:monospace; width:60px; outline:none;">
                            <span style="font-size:11px; color:#666;">100%</span>
                        </div>
                    </div>
                `;
            }

            const layerContainer = document.querySelector('.left-panel .panel-section:nth-child(2)');
            if (layerContainer) {
                const iconClass = activeObj.type === 'frame' ? 'fa-solid fa-hashtag' : 'fa-regular fa-square';
                layerContainer.innerHTML = `<div class="panel-title">Layers</div><div class="layer-item active"><i class="${iconClass}" style="font-size:11px;"></i><span>${activeObj.name}</span></div>`;
            }
        }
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
            ctx.strokeStyle = '#cccccc';
            ctx.lineWidth = 1;
            ctx.strokeRect(obj.x, obj.y, obj.w, obj.h);

            ctx.fillStyle = '#888888';
            ctx.font = '11px -apple-system, sans-serif';
            ctx.fillText(obj.name, obj.x, obj.y - 6);
        } else {
            ctx.fillStyle = obj.fill;
            ctx.fillRect(obj.x, obj.y, obj.w, obj.h);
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

        for (let key in handles) {
            const h = (handles as any)[key];
            ctx.fillRect(h.x - h.w/2, h.y - h.h/2, h.w, h.h);
            ctx.strokeRect(h.x - h.w/2, h.y - h.h/2, h.w, h.h);
        }
    }
}

(window as any).redrawCanvas = draw;
draw();