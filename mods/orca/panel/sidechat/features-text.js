import actions from './features/actions/text.js'
import chats from './features/chats/text.js'
import complete from './features/complete/text.js'
import drafts from './features/drafts/text.js'
import find from './features/find/text.js'
import keys from './features/keys/text.js'
import look from './features/look/text.js'
import markdown from './features/markdown/text.js'
import queue from './features/queue/text.js'
import tools from './features/tools/text.js'

/** WHY: apart from features.js, since the parts a feature imports need these words before it has run. */
export const FEATURE_TEXT = { complete, keys, markdown, actions, find, queue, drafts, chats, look, tools }
