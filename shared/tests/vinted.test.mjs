// The Vinted reader's decisions: which listings are really this game. The page itself is covered in dom.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const F = createRequire(import.meta.url)('../runtime/scraper/flip-scraper.js');
const q = (title, console = 'Nintendo Switch', condition = 'BOXED') => ({ title, console, condition });
const why = (title, item, searched = `${item.title} ${item.console}`) => F.vintedRejectReason({ title }, item, searched);

test('card descriptions are split into title, condition and the seller\'s price', () => {
  const card = F.parseVintedCard({
    label: 'Mario Kart 8, great game, brand: Nintendo, condition: Very good, £20.00, £21.70 includes Buyer Protection',
    price: '£20.00',
    link: 'x',
  });
  assert.deepEqual(card, { price: 20, title: 'Mario Kart 8, great game', condition: 'Very good', link: 'x' });
  // Without a separate price on the card, the first price in the description is the seller's.
  assert.equal(F.parseVintedCard({ label: 'Halo 3, condition: Good, £1,204.50, £1,265.43 includes Buyer Protection' }).price, 1204.5);
  assert.equal(F.parseVintedCard({ label: 'No price here' }), null);
});

test('searches the Games category with the console, then the title alone', () => {
  assert.deepEqual(F.plan('vinted', { title: 'FIFA 23', console: 'PlayStation 4' }).urls, [
    'https://www.vinted.co.uk/catalog?search_text=FIFA+23+PlayStation+4&catalog%5B%5D=3026',
    'https://www.vinted.co.uk/catalog?search_text=FIFA+23&catalog%5B%5D=3026',
  ]);
});

test('keeps listings of the same game', () => {
  assert.equal(why('Mario kart 8 deluxe nintendo switch', q('Mario Kart 8 Deluxe')), '');
  assert.equal(why('Mario Odyssey', q('Super Mario Odyssey')), '');
  assert.equal(why('Zelda breath of the wild', q('The Legend of Zelda: Breath of the Wild')), '');
  assert.equal(why('GTA V PS4 pegi 18', q('GTA 5', 'PlayStation 4')), '');
  assert.equal(why('Spider-man ps4 / ps5', q('Spider-Man', 'PlayStation 4')), '');
  assert.equal(why('Playstation spiderman spider-man game', q('Spider-Man', 'PlayStation 4')), '', '"PlayStation" alone fits any of them');
  assert.equal(why('The last of us part 1', q('The Last of Us Part I', 'PlayStation 5')), '');
});

test('drops other games, consoles, bundles, parts and merchandise', () => {
  assert.equal(why('FIFA 22 PS4', q('FIFA 23', 'PlayStation 4')), 'title');
  assert.equal(why('Spider-Man 2 PS5', q('Spider-Man', 'PlayStation 5')), 'title');
  assert.equal(why('God of War PS4', q('God of War Ragnarok', 'PlayStation 4')), 'title');
  assert.equal(why('Mario Kart Wii U', q('Mario Kart', 'Wii')), 'console');
  assert.equal(why('Mario Kart World switch 2', q('Mario Kart World')), 'console');
  assert.equal(why('Minecraft xbox', q('Minecraft', 'PlayStation 4')), 'console');
  assert.equal(why('Mario Kart 8 Deluxe bundle', q('Mario Kart 8 Deluxe')), 'bundle');
  assert.equal(why('Mario Kart 8 Deluxe case only', q('Mario Kart 8 Deluxe')), 'parts');
  assert.equal(why('Mario Kart 8 Deluxe poster', q('Mario Kart 8 Deluxe')), 'parts');
  assert.equal(why('Mario Kart 8 Deluxe cartridge only', q('Mario Kart 8 Deluxe')), 'loose');
  // Searched without the console: the listing has to say which one it's for.
  assert.equal(why('Minecraft', q('Minecraft', 'PlayStation 4'), 'Minecraft'), 'console');
  assert.equal(why('Minecraft ps4', q('Minecraft', 'PlayStation 4'), 'Minecraft'), '');
});

test('loose copies are compared with loose listings when there are some', () => {
  const card = (title, price) => ({ label: `${title}, condition: Good, £${price}.00`, price: `£${price}.00`, link: title });
  const cards = [card('Pokemon Emerald gba', 80), card('Pokemon Emerald cartridge only', 45), card('Pokemon Ruby', 30)];
  const loose = F.processVintedCards('u', cards, q('Pokémon Emerald', 'Game Boy Advance', 'LOOSE_CARTRIDGE'), 'x game boy advance');
  assert.deepEqual(loose.listings.map((l) => l.price), [45]);
  assert.equal(loose.skipped, 1);
  const none = F.processVintedCards('u', cards.slice(0, 1), q('Pokémon Emerald', 'Game Boy Advance', 'LOOSE_CARTRIDGE'), 'x game boy advance');
  assert.deepEqual(none.listings.map((l) => l.price), [80]);
});
