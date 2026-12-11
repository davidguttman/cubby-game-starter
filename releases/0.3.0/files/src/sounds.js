// Every sound and music name the rules may ask for. A name that is not here is an error, and a name
// here that nothing asks for fails a test.
//   SCALE    the key of the game's music; every effect with a pitch lands on it
//   SOUNDS   an effect is an instrument and its notes, or a recording:
//              { instrument: 'marimba', notes: [1, 3, 5] }      scale degrees, 1 is the root
//              { instrument: 'glock', notes: ['C6'] }           or note names, which must be on the scale
//              { layers: [{ instrument, notes, delay }, ...] }  two instruments at once
//              { file: 'audio/moo.ogg' }
//            instruments: marimba, xylophone, glock, kalimba, block, shaker (kit/instruments.js)
//            more fields: gain, gap (seconds between notes), octave (5), delay
//   TRACKS   music is always a file, never notes: { file: 'audio/title.ogg', loop: true, gain: 1 },
//            or null until the track exists. `title` plays on the title; the rules pick the rest.
export const SCALE = { root: 'C', mode: 'pentatonic' }
export const SOUNDS = {
  // a row finished: three steps up a marimba with a glockenspiel on top
  done: { layers: [{ instrument: 'marimba', notes: [1, 3, 4] }, { instrument: 'glock', notes: [1], octave: 6, delay: 0.2, gain: 0.7 }] },
  // a press with nothing to do: two soft low notes, going down
  nope: { instrument: 'marimba', notes: [3, 2], octave: 4, gap: 0.11, gain: 0.7 }
}
// Both tracks are whole songs that fade out at their end and start again: neither had a clean shorter loop,
// and a song starting over is better than a short loop that repeats every few seconds.
export const TRACKS = {
  title: { file: 'audio/title.mp3', loop: true },
  play: { file: 'audio/path.mp3', loop: true }
}
