// Where everything on the play screen goes, in game pixels. The view (src/draw.js) draws from these numbers, and
// tools/block.mjs draws the same boxes as a flat-colour block sketch for the image model. Painting a room from its
// block sketch is what puts the path, the floor and the open spaces exactly where the code puts the sprites.
// Change a number here, run `node tools/block.mjs`, and paint the room again.
import { CONTENT } from './content.js'
import { safe } from '../kit/canvas.js'

// The canvas is 3:2, made for the new Buddy's 720x480 screen (360x240 at 2x). SAFE is its centred 4:3 middle,
// x 20..340: everything a kid needs (the lanterns, the fireflies, the hint, the pause signs, the version) stays
// inside it, because the old Buddy shows the full height and crops the sides to it. The 20 px each side is more
// of the painted scene (trees, meadow, path running on), never a flat band.
export const CANVAS = [360, 240]
export const SAFE = safe(...CANVAS)
export const FOOT = 206 // the path's line: every lantern post stands on it
export const LANTERN = { w: 64, h: 75, body: 44 } // the sprite's size, and the middle of the lantern from its left edge
export const SIDE = 40 // how far left or right of a lantern's middle the side to remember shows (inside SAFE for every lantern)

// One spot per content row: the box a lantern sprite fills, placed by its top-left corner.
export const SPOTS = CONTENT.map((row, n) => {
  const middle = CANVAS[0] / 2 + (n - (CONTENT.length - 1) / 2) * 96
  return { name: row.id, x: Math.round(middle - LANTERN.w / 2), y: FOOT - LANTERN.h, w: LANTERN.w, h: LANTERN.h }
})

// The block sketch for the play screen's background (art/ground.png), back to front. `keep` boxes are where sprites
// stand: the painting must leave them plain, so they are drawn as outlines the painter fills with plain scenery.
export const BLOCKS = {
  ground: [
    { name: 'sky', x: 0, y: 0, w: 360, h: 120, color: '#2b2a6b' },
    { name: 'far trees', x: 0, y: 96, w: 360, h: 40, color: '#1f3b3a' },
    { name: 'meadow', x: 0, y: 136, w: 360, h: 48, color: '#2f5a44' },
    { name: 'path', x: 0, y: 184, w: 360, h: 34, color: '#b9844c' },
    { name: 'grass edge', x: 0, y: 218, w: 360, h: 22, color: '#3f6b3a' },
    ...SPOTS.map(spot => ({ ...spot, name: 'keep clear: ' + spot.name, keep: true }))
  ]
}
