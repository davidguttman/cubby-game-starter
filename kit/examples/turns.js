// A two-player race to 10, no presentation. Call openTurns(kit.multiplayer)
// once on entering Friends, then use the returned lobby for pairing/invites.
// The match host goes first. Add 1 or 2 without passing 10; whoever hits 10 wins.
export async function openTurns (multiplayer) {
  if (!multiplayer?.available) return null
  const lobby = await multiplayer.open()
  let total = 0; let turn = 0; let seat = null
  const legal = add => (add === 1 || add === 2) && total + add <= 10
  const advance = add => { total += add; turn++ }
  lobby.on('connected', ({ asHost }) => { seat = asHost ? 0 : 1 })
  lobby.on('message', move => {
    // The peer supplies a command, never a new score or a claimed winner.
    if (seat !== null && seat !== turn % 2 && move?.turn === turn && legal(move.add)) advance(move.add)
  })
  return {
    lobby,
    get total () { return total },
    get myTurn () { return lobby.status === 'online' && seat === turn % 2 && total < 10 },
    play (add) {
      if (!this.myTurn || !legal(add) || !lobby.send({ turn, add })) return false
      advance(add)
      return true
    }
  }
}
