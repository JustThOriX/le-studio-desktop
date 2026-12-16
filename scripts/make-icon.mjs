// Génère build/icon.png et build/icon.ico à partir de build/icon.svg.
// Utilisé avant chaque construction Windows ; les fichiers produits ne sont pas versionnés.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import pngToIco from 'png-to-ico';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const buildDir = path.join(root, 'build');
const svgPath = path.join(buildDir, 'icon.svg');
const svg = fs.readFileSync(svgPath);

fs.mkdirSync(buildDir, { recursive: true });

await sharp(svg, { density: 384 }).resize(512, 512).png().toFile(path.join(buildDir, 'icon.png'));

const sizes = [16, 24, 32, 48, 64, 128, 256];
const buffers = [];
for (const size of sizes) {
  buffers.push(await sharp(svg, { density: 384 }).resize(size, size).png().toBuffer());
}

const ico = await pngToIco(buffers);
fs.writeFileSync(path.join(buildDir, 'icon.ico'), ico);

console.log(`Icônes générées : build/icon.png et build/icon.ico (${ico.length} octets)`);
