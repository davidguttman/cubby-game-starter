// The canvas. Cubby games are 3:2: the new Buddy's screen is 720x480, and every size below fills it by keeping
// its height and growing its width (widen, never cut).
//   SIZES        720x480, 360x240, 270x180, 180x120: the only sizes a new game may have
//   OLD_SIZES    640x480, 320x240, 160x120: 4:3, still run for games made before kit 0.10.0, never for a new one
//   safe(W, H)   the centred 4:3 region of the canvas, { x, y, w, h }. Everything a kid needs (the HUD, words,
//                the cursor, targets, the player, menus) stays inside it. The sides are real art (more map, more
//                scene), never a black or flat band. The old Buddy shows the canvas at full height and crops the
//                sides to it, so there the game looks exactly as it did at 4:3.
//   problem(W, H)  null for a 3:2 size, else what is wrong and what to do, naming the rule
export const SIZES = Object.freeze([[720, 480], [360, 240], [270, 180], [180, 120]].map(Object.freeze))
export const OLD_SIZES = Object.freeze([[640, 480], [320, 240], [160, 120]].map(Object.freeze))
export const RULE = 'Cubby games are 3:2 (the new Buddy\'s 720x480 screen): keep the height and widen to 3:2; the old 4:3 picture becomes the safe middle (safe() in kit/canvas.js, frame.safe) where everything a kid needs stays, the sides are real art, and the old Buddy crops to the middle'

const among = (list, W, H) => list.some(([w, h]) => w === W && h === H)
export const isSize = (W, H) => among(SIZES, W, H)
export const isOldSize = (W, H) => among(OLD_SIZES, W, H)
export const wideOf = (W, H) => [H * 3 / 2, H] // the 3:2 size an old 4:3 game moves to: the same height
export const sizeList = (list = SIZES) => list.map(s => s.join('x')).join(', ')

export function safe (W, H) {
  if (typeof W === 'object' && W) ({ W, H } = W) // safe(frame) also works
  const w = Math.min(W, Math.round(H * 4 / 3))
  return Object.freeze({ x: Math.floor((W - w) / 2), y: 0, w, h: H })
}

export function problem (W, H) {
  if (isSize(W, H)) return null
  const [w, h] = wideOf(W, H)
  if (isOldSize(W, H)) return `canvas ${W}x${H} is 4:3, not 3:2. ${RULE}: this game moves to ${w}x${h}, with its ${W}x${H} picture as the safe middle`
  return `canvas ${W}x${H} is not one of the 3:2 sizes (${sizeList()}). ${RULE}`
}
