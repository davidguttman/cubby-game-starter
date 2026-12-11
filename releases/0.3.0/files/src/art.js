// Every picture the game draws, by name. The view draws them through frame.art (kit/art.js).
//   SHEET      the one sheet of small pictures. tools/cut.py makes it from the recipes in art/recipes/
//              (each recipe names a sheet in art/src/) and writes art/atlas.js, which the line below imports
//   PICTURES   full-screen pictures, each its own file:  { title: 'art/title.png' }
// Every picture has a recipe in art/recipes/: the prompt and model that made it, so it can be made again.
// The kit draws the pause menu with the sprites named pause-play and pause-exit.
import { SHEET as ATLAS } from '../art/atlas.js'
export const SHEET = ATLAS
export const PICTURES = { title: 'art/title.png', ground: 'art/ground.png' }
