// ADR-0106, spec §3.49: the pure parts of Skill Scopes. Codex's options in every form its clap parser takes (Codex
// 0.173.0), and scope paths compared by their real paths, links resolved before `..`, by whole path segments.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { codexFolder, codexSetsSkills } from './skill-scopes.ts'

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
})
