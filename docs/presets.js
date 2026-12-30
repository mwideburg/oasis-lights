// One-tap looks. The whites are the six from the Oasis app; saved ones are kept in this browser.
export const BUILT_IN = [
    { name: 'Candle', white: 2000 }, { name: 'Amber', white: 2400 }, { name: 'Glow', white: 2800 },
    { name: 'Soft', white: 3000 }, { name: 'Neutral', white: 3500 }, { name: 'Bright', white: 4000 },
    { name: 'Red', color: '#ff0000' }, { name: 'Orange', color: '#ff7a00' }, { name: 'Gold', color: '#ffc400' }, { name: 'Green', color: '#00ff40' },
    { name: 'Teal', color: '#00ffc8' }, { name: 'Blue', color: '#0040ff' }, { name: 'Violet', color: '#8000ff' }, { name: 'Pink', color: '#ff0080' },
];

/** Roughly how a white looks on screen, matching the ends of the white slider. */
function swatch(p) {
    if (p.color) return p.color;
    const t = (p.white - 1000) / 3000, mix = (a, b) => Math.round(a + (b - a) * t);
    return `rgb(255, ${mix(122, 243)}, ${mix(26, 235)})`;
}

/**
 * `use(preset)` sends one to the chosen lights. `current()` gives the look to save as { color or white, level },
 * or nothing when no lit light is chosen.
 */
export function makePresets({ builtIn, own, form, input, key, use, current, say }) {
    let saved = JSON.parse(localStorage.getItem(key)) || [];

    function button(p) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'preset';
        const patch = document.createElement('i');
        patch.style.background = swatch(p);
        b.append(patch, p.name);
        if (p.level) b.append(` ${p.level}%`);
        b.onclick = () => use(p);
        return b;
    }
    function store(next) {
        saved = next;
        localStorage.setItem(key, JSON.stringify(saved));
        draw();
    }
    function draw() {
        own.replaceChildren(...saved.map(p => {
            const box = document.createElement('div');
            box.className = 'preset-own';
            const del = document.createElement('button');
            del.type = 'button';
            del.className = 'preset-own__delete';
            del.textContent = '✕';
            del.setAttribute('aria-label', `Delete preset ${p.name}`);
            del.onclick = () => confirm(`Delete the preset "${p.name}"?`) && store(saved.filter(x => x !== p));
            box.append(button(p), del);
            return box;
        }));
    }
    form.onsubmit = e => {
        e.preventDefault();
        const name = input.value.trim(), look = current();
        if (!name) return;
        if (!look) return say('Choose a light that is on, then save how it looks.', true);
        input.value = '';
        store([...saved.filter(p => p.name.toLowerCase() !== name.toLowerCase()), { name, ...look }]);
        say(`Saved ${name}.`);
    };
    builtIn.replaceChildren(...BUILT_IN.map(button));
    draw();
}
