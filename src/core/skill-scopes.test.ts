// ADR-0106, spec §3.49: the pure parts of Skill Scopes. Codex's options in every form its clap parser takes (Codex
// 0.173.0), and scope paths compared by their real paths, links resolved before `..`, by whole path segments.
import assert from 'node:assert/strict'
import { symlink } from 'node:fs/promises'
import { describe, it } from 'node:test'
import { withFakeHome } from '../../testing/index.ts'
import { codexFolder, codexSetsSkills, scopeVerdict } from './skill-scopes.ts'

describe('skill scopes: Codex options and scope paths', () => {
  it('reads the folder from every -C / --cd form, the last one before `--` winning', () => {
    const cwd = '/work/me/own'
    for (const args of [
      ['-C', '/w/api'],
      ['-C/w/api'],
      ['-C=/w/api'],
      ['--cd', '/w/api'],
      ['--cd=/w/api'],
      ['exec', '-C', '/w/api', 'hi'],
      ['-C', '/elsewhere', 'exec', '-C/w/api', 'hi'],
    ])
      assert.equal(codexFolder(args, cwd), '/w/api', args.join(' '))
    assert.equal(codexFolder(['exec', '-C', '../w'], cwd), '/work/me/w')
    assert.equal(codexFolder(['exec', '--', '-C/w/api'], cwd), cwd)
    assert.equal(codexFolder(['-c', 'model="o3"', 'exec'], cwd), cwd)
  })

  it("sees the user's own skills.config or skills override in every -c / --config form", () => {
    for (const args of [
      ['-c', 'skills.config=[]'],
      ['-cskills.config=[]'],
      ['-c=skills.config=[]'],
      ['--config', 'skills.config=[]'],
      ['--config=skills.config=[]'],
      ['exec', '-c', ' skills = {}', 'hi'],
    ])
      assert.equal(codexSetsSkills(args), true, args.join(' '))
    for (const args of [
      ['-c', 'skills.bundled.enabled=false'],
      ['-c', 'model="skills.config"'],
      ['-C', 'skills.config=[]'],
      ['exec', '--', '-c', 'skills.config=[]'],
    ])
      assert.equal(codexSetsSkills(args), false, args.join(' '))
  })

  it('compares real paths, links before `..`, and whole segments only', async () => {
    await withFakeHome(async (h) => {
      await h.mkdir('real/sub')
      await h.mkdir('real/x/proj/.git')
      await h.mkdir('x/proj/.git')
      await h.mkdir('work')
      await h.mkdir('work2/app/.git')
      await symlink(h.path('real/sub'), h.path('lnk'))
      const scopes = [
        { name: 'linked', paths: ['~/lnk/../x'], skills: ['deploy'] },
        { name: 'work', paths: ['~/work'], skills: ['tickets'] },
      ]
      const at = async (dir: string) => scopeVerdict(scopes, h.path(dir), h.home)
      const linked = await at('real/x/proj')
      assert.deepEqual(linked.status === 'hide' && linked.skills, ['tickets'])
      const lexical = await at('x/proj')
      assert.equal(lexical.status, 'hide')
      assert.deepEqual(lexical.status === 'hide' && lexical.skills, ['deploy', 'tickets'])
      const work2 = await at('work2/app')
      assert.deepEqual(work2.status === 'hide' && work2.skills, ['deploy', 'tickets'])
    })
  })
})
