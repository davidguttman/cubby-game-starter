// The one way to make this game: create(opts). The page, Cubby, the tests and every tool use it.
// The options are listed in runtime.js; the game's own files are the six below.
import * as game from '../src/game.js'
import * as draw from '../src/draw.js'
import * as content from '../src/content.js'
import * as sounds from '../src/sounds.js'
import * as passwords from '../src/passwords.js'
import * as art from '../src/art.js'
import { assemble } from './runtime.js'
import { artFiles } from './art.js'

export const parts = Object.freeze({ game, draw, content, sounds, passwords, art })
export const VERSION = game.VERSION
export const create = (opts) => assemble(parts, opts)
create.files = artFiles(art) // the picture files a host must load before the game starts
