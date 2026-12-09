// A recording of the game for browser checks, loaded by the browser page only when the address has
// ?capture. With capture the sound goes into a stream and never to the speakers (audio.js); this
// records that stream together with the canvas into one webm, so picture and sound stay in step.
//   kitCapture.start()          begins recording
//   await kitCapture.stop()     ends it; the whole file as base64, also kept in kitCapture.base64
//   kitCapture.part(i, size)    one slice of that base64, for tools that cannot take a long string at once
//   kitCapture.log              the game's sound log, to compare with what the recording holds
export function attachCapture ({ win, game, canvas }) {
  let recorder = null; let chunks = []
  const capture = {
    base64: '',
    type: '',
    get log () { return game.audio.log },
    start () {
      const sound = game.audio.stream
      if (!sound) throw Error('No sound stream: open the page with ?capture')
      const both = new win.MediaStream([...sound.getAudioTracks(), ...canvas.captureStream(30).getVideoTracks()])
      const type = ['video/webm;codecs=vp8,opus', 'video/webm'].find(t => win.MediaRecorder.isTypeSupported(t))
      chunks = []; recorder = new win.MediaRecorder(both, { mimeType: type, audioBitsPerSecond: 192000, videoBitsPerSecond: 2500000 })
      recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data) }
      recorder.start(1000); capture.type = recorder.mimeType
      return capture.type
    },
    stop () {
      return new Promise(resolve => {
        recorder.onstop = async () => {
          const bytes = new Uint8Array(await new win.Blob(chunks, { type: capture.type }).arrayBuffer()); let text = ''
          for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
          capture.base64 = win.btoa(text); resolve(capture.base64)
        }
        recorder.stop()
      })
    },
    part: (i, size = 500000) => capture.base64.slice(i * size, (i + 1) * size)
  }
  win.kitCapture = capture
  return capture
}
