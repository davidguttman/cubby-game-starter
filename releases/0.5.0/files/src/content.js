// All content, one file. One row per thing the player meets, in the order they meet it.
//   id      a plain lowercase word; it is also the password that opens the game at this row
//   lesson  the curriculum lesson this row teaches (null until there is one)
//   adds    the one new thing this row brings
//   uses    the buttons the player needs here
//   asks    what this row asks of the player (a word or a list); no two rows may ask the same
//   needs   things the player must have met already: each is the `adds` of an earlier row
//   hint    { after: ms, target: name, stop: { clean: N } }: see kit/hints.js
//   means   what the row's picture must say to someone who has never seen the game (kit meaning)
//   shot    moves played from the row's password before that picture is taken
//   lit     (this game) the sprite the lantern shows once this row is done
//   choose  (this game) the buttons one of which is shown for `flash` ms and must then be remembered
// Anything else on a row belongs to this game.
export const CONTENT = [
  { id: 'one', lesson: null, adds: 'the first thing', uses: ['a'], lit: 'lantern-gold', means: 'Three dark lanterns stand on a path at dusk; the first one sways, waiting to be lit.', hint: { after: 6000, target: 'a', stop: { clean: 2 } } },
  { id: 'two', lesson: null, adds: 'a second thing', uses: ['a'], lit: 'lantern-blue', means: 'The first lantern glows gold and the middle one sways, waiting.' },
  { id: 'three', lesson: null, adds: 'a side to remember', uses: ['left', 'right'], asks: ['remember', 'left or right'], needs: ['the first thing'], lit: 'lantern-red', means: 'Two lanterns glow, and a firefly hovers on one side of the last lantern.', choose: ['left', 'right'], flash: 1200, hint: { after: 9000, target: 'answer', stop: { clean: 2 } } }
]
