const canvas = document.getElementById('canvas') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const zoomText = document.getElementById('zoom-text')!;

let camera = { x: 0, y: 0, zoom: 1 };
let isPanning = false;
let startX = 0;
let startY = 0;

function resize() {
    const container = canvas.parentElement!;
    canvas.width = container.clientWidth;
    canvas.height = container.clientHeight;
    draw();
}
window.addEventListener('resize', resize);
resize();

// Панорамирование (перемещение по бесконечному полю)
canvas.addEventListener('mousedown', (e) => {
    if (e.button === 0 || e.button === 1) {
        isPanning = true;
        startX = e.clientX;
        startY = e.clientY;
    }
});

window.addEventListener('mousemove', (e) => {
    if (!isPanning) return;
    camera.x += e.clientX - startX;
    camera.y += e.clientY - startY;
    startX = e.clientX;
    startY = e.clientY;
    draw();
});

window.addEventListener('mouseup', () => { isPanning = false; });

// Зумирование колесиком мыши
canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const zoomFactor = Math.exp((e.deltaY < 0 ? 1 : -1) * 0.1);
    const mouseX = e.clientX;
    const mouseY = e.clientY;

    camera.x = mouseX - (mouseX - camera.x) * zoomFactor;
    camera.y = mouseY - (mouseY - camera.y) * zoomFactor;
    camera.zoom *= zoomFactor;

    zoomText.innerText = `${Math.round(camera.zoom * 100)}%`;
    draw();
}, { passive: false });

function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    ctx.save();
    ctx.translate(camera.x, camera.y);
    ctx.scale(camera.zoom, camera.zoom);

    // Только бесконечная серая рабочая область
    ctx.fillStyle = '#f5f5f5';
    ctx.fillRect(-100000, -100000, 200000, 200000);

    ctx.restore();
}

draw();