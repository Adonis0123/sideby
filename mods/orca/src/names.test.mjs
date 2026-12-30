// ADR-0161: what a model is called on screen when no list of its Host names it (`orca plugin test mods/orca`).
import { assert, test } from 'orca/testing'
import { modelName } from '../panel/sidechat/names.js'

test('a model id reads as its vendor writes the name, and an id that is no such name stays as it is', () => {
  const said = {
    'claude-opus-5-6': 'Opus 5.6',
    'claude-opus-5-6[1m]': 'Opus 5.6 (1M context)',
    'claude-haiku-4-5-20251001': 'Haiku 4.5 20251001',
    'claude-3-5-sonnet': 'Claude 3.5 Sonnet',
    sonnet: 'Sonnet',
    'gpt-6.2-sol': 'GPT-6.2-Sol',
    'grok-4-1-fast': 'Grok 4.1 Fast',
    'model-preview-10-20': 'Model Preview 10 20',
  }
  for (const [id, name] of Object.entries(said)) assert.equal(modelName(id), name)
  for (const id of ['', 'o3', 'my-model', 'vendor/claude-opus-5-6', 'GLM-5']) assert.equal(modelName(id), id)
})
