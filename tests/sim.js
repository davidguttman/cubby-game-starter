// Simulated players and the numbers this game must hit when they play it (kit/tests/sims.js).
// `node --test` fails with the missed numbers. Write the target first, from DESIGN.md, then make the game meet it.
import { next } from './player.js'

export const RUNS = 200 // games per player, each with its own seed

export const PLAYERS = {
  // presses the right thing every time
  careful: next,
  // forgets the side one time in three and guesses
  forgetful: (state, random) => {
    const button = next(state)
    if (state.play && state.play.secret && random() < 1 / 3) return random() < 0.5 ? 'left' : 'right'
    return button
  }
}

export const TARGETS = [
  { what: 'a careful player always reaches the end', player: 'careful', measure: 'finished', min: 1 },
  { what: 'a careful player is done inside ten seconds', player: 'careful', measure: 'ms', stat: 'worst', max: 10000 },
  { what: 'a forgetful player always reaches the end too', player: 'forgetful', measure: 'finished', min: 1 },
  { what: 'forgetting costs a miss now and then, never a wall', player: 'forgetful', measure: 'misses', row: 'three', min: 0.05, max: 0.6 },
  // a measure of the game's own: any function of the run record (kit/records.js)
  { what: 'a miss never sends the player back to the first row', player: 'forgetful', measure: (run) => run.events.filter(e => e.k === 'level_start' && e.level === 'one').length, stat: 'worst', max: 1 }
]
