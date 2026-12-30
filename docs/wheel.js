// A gradient color wheel: the angle is the hue, the distance from the middle is how strong the color is.
export function toHex(hue, strength) {
    const part = n => {
        const k = (n + hue / 60) % 6;
        return Math.round(255 * (1 - strength * Math.max(0, Math.min(k, 4 - k, 1))));
    };
    return '#' + [5, 3, 1].map(n => part(n).toString(16).padStart(2, '0')).join('');
}

export function fromHex(hex) {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
    const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
    if (!d) return { hue: 0, strength: 0 };
    const h = max === r ? (g - b) / d : max === g ? 2 + (b - r) / d : 4 + (r - g) / d;
    return { hue: (h * 60 + 360) % 360, strength: d / max };
}

/** `moving` hears every step of a drag; `chosen` hears the color once, when let go. */
export function makeWheel(box, { moving, chosen }) {
    const knob = box.querySelector('.wheel__knob');
    let hue = 0, strength = 1, dragging = false, keyTimer = 0;

    function show() {
        const hex = toHex(hue, strength), a = hue * Math.PI / 180;
        knob.style.left = 50 + 50 * strength * Math.sin(a) + '%';
        knob.style.top = 50 - 50 * strength * Math.cos(a) + '%';
        knob.style.background = hex;
        knob.hidden = false;
        box.setAttribute('aria-valuenow', Math.round(hue));
        box.setAttribute('aria-valuetext', `${hex}, hue ${Math.round(hue)}, strength ${Math.round(strength * 100)}%`);
        return hex;
    }
    function point(e) {
        const r = box.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width * 2 - 1, y = (e.clientY - r.top) / r.height * 2 - 1;
        hue = (Math.atan2(x, -y) * 180 / Math.PI + 360) % 360;
        strength = Math.min(1, Math.hypot(x, y));
        moving(show());
    }
    const off = () => box.getAttribute('aria-disabled') === 'true';
    const settle = () => { clearTimeout(keyTimer); keyTimer = 0; chosen(toHex(hue, strength)); };

    box.addEventListener('pointerdown', e => {
        if (off() || e.button) return;
        dragging = true;
        try { box.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
        point(e);
    });
    box.addEventListener('pointermove', e => { if (dragging) point(e); });
    box.addEventListener('pointerup', () => { if (dragging) { dragging = false; settle(); } });
    box.addEventListener('pointercancel', () => { dragging = false; });
    box.addEventListener('keydown', e => {
        const step = { ArrowRight: [5, 0], ArrowLeft: [-5, 0], ArrowUp: [0, .05], ArrowDown: [0, -.05] }[e.key];
        if (!step || off()) return;
        e.preventDefault();
        hue = (hue + step[0] + 360) % 360;
        strength = Math.max(0, Math.min(1, strength + step[1]));
        moving(show());
        clearTimeout(keyTimer);
        keyTimer = setTimeout(settle, 400);
    });
    return {
        busy: () => dragging || keyTimer > 0,
        set(hex) {
            if (!hex) { knob.hidden = true; return; }
            ({ hue, strength } = fromHex(hex));
            show();
        },
    };
}
