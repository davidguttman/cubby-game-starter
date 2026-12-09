// The scripted player: given the game's state, the button to press next (or null to wait).
// The kit's tests use it to prove that the game can be finished from the title and from every password.
export function next (state) {
  if (state.screen === 'title') return 'a'
  if (state.paused) return 'b'
  if (state.ended) return null
  if (state.play.show) return null // wait until it is hidden, as the game means it to be played
  if (state.play.secret) return state.play.secret.button // the test player may read what a real one must remember
  return 'a'
}
