// Draws the installed app's icons (static/icons/*.png) from the site's "A" tile, the same one as the favicon in
// src/app.html. Run it again only when the mark changes: `node apps/web/scripts/pwa-icons.ts`. The PNGs are
// committed, so the build and CI never need the Georgia font this uses.
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'static', 'icons');
const TILE = '#9b3d2a';

/**
 * The tile on a 64 unit canvas. `radius` 16 is the favicon's rounded square; 0 fills the canvas, for launchers that
 * cut their own shape. `glyph` is the letter's size: 34 in the favicon, smaller where a mask may crop the edges
 * (the safe zone of a maskable icon is the middle 80%).
 */
function tile(radius: number, glyph: number): Buffer {
	const baseline = 32 + glyph * 0.353;
	return Buffer.from(
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">` +
			`<rect width="64" height="64" rx="${String(radius)}" fill="${TILE}"/>` +
			`<text x="32" y="${baseline.toFixed(2)}" font-size="${String(glyph)}" text-anchor="middle" fill="white" ` +
			`font-family="Georgia">A</text></svg>`,
	);
}

const ICONS = [
	{ file: 'icon-192.png', size: 192, radius: 16, glyph: 34 },
	{ file: 'icon-512.png', size: 512, radius: 16, glyph: 34 },
	{ file: 'icon-maskable-192.png', size: 192, radius: 0, glyph: 28 },
	{ file: 'icon-maskable-512.png', size: 512, radius: 0, glyph: 28 },
	{ file: 'apple-touch-icon.png', size: 180, radius: 0, glyph: 30 },
];

mkdirSync(out, { recursive: true });
for (const icon of ICONS) {
	await sharp(tile(icon.radius, icon.glyph), { density: 72 * (icon.size / 64) * 2 })
		.resize(icon.size, icon.size)
		.png({ compressionLevel: 9 })
		.toFile(join(out, icon.file));
	process.stdout.write(`wrote static/icons/${icon.file}\n`);
}
