import actions from './features/actions/index.js'
import chats from './features/chats/index.js'
import complete from './features/complete/index.js'
import drafts from './features/drafts/index.js'
import find from './features/find/index.js'
import keys from './features/keys/index.js'
import look from './features/look/index.js'
import markdown from './features/markdown/index.js'
import queue from './features/queue/index.js'
import tools from './features/tools/index.js'

/** WHY: the one list of features, all named from the start, so writing one never edits this file; README.md says how. */
export const FEATURES = [complete, keys, markdown, actions, find, queue, drafts, chats, look, tools]
