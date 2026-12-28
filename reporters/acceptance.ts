import fs from 'node:fs';
import type { FullResult, Reporter, Suite, TestCase } from '@playwright/test/reporter';
import { config, runDirectory } from '../environment/config.ts';
import { classify } from './summary.ts';

/** Writes summary.md: results by acceptance criterion and browser, and the class of every failure. */
export default class AcceptanceReporter implements Reporter {
  private suite!: Suite;
  private readonly title: string;

  constructor(options: { title?: string } = {}) {
    this.title = options.title ?? 'Issue workflow';
  }

  onBegin(_config: unknown, suite: Suite): void {
    this.suite = suite;
  }

  onEnd(_result: FullResult): void {
    const projects = this.suite.suites.map((project) => ({ name: project.title, tests: project.allTests() }));
    const all = projects.flatMap((project) => project.tests);
    const criteria = [...new Set(all.flatMap((test) => test.tags))].sort();
    const cell = (tests: TestCase[]) => {
      const failed = tests.filter((test) => !test.ok()).length;
      const skipped = tests.filter((test) => test.outcome() === 'skipped').length;
      if (tests.length === 0) return '-';
      return [`${tests.length - failed - skipped} passed`, failed && `**${failed} failed**`, skipped && `${skipped} not run`].filter(Boolean).join(', ');
    };
    const lines = [`## ${this.title}, Gitea ${config.targetVersion}`, '', 'A test can belong to several criteria.', ''];
    lines.push(`| Criterion | ${projects.map((p) => p.name).join(' | ')} |`, `|---|${projects.map(() => '---').join('|')}|`);
    for (const tag of criteria) lines.push(`| ${tag.slice(1)} | ${projects.map((p) => cell(p.tests.filter((t) => t.tags.includes(tag)))).join(' | ')} |`);
    lines.push(`| **All tests** | ${projects.map((p) => cell(p.tests)).join(' | ')} |`);

    const failures: string[] = [];
    const notes: string[] = [];
    for (const { name, tests } of projects) {
      for (const test of tests) {
        const result = test.results.at(-1);
        const annotations = result?.annotations.length ? result.annotations : test.annotations;
        const find = (type: string) => annotations.findLast((a) => a.type === type)?.description;
        for (const note of annotations.filter((a) => a.type === 'fewer violations')) notes.push(`- Fewer axe violations than accepted: ${note.description}`);
        if (test.ok()) {
          if (name === 'known-defects') notes.push(`- Passed, so the defect does not exist any more: ${test.title}`);
          continue;
        }
        // classify() knows the project of the upgrade validation under this name.
        const kind = classify(name === 'known-defects' ? 'defects-after' : name, annotations, result?.errors.length ?? 0);
        const reason = find('observed-behaviour') ?? (result?.errors[0]?.message ?? result?.status ?? '').replace(/\u001b\[[0-9;]*m/g, '').split('\n')[0];
        failures.push(`| ${[name, kind, find('issue') ?? '-', test.title, reason].map((text) => text.replace(/\|/g, '\\|')).join(' | ')} |`);
      }
    }
    if (failures.length) lines.push('', '| Browser | Class | Defect | Test | Observed |', '|---|---|---|---|---|', ...failures);
    if (notes.length) lines.push('', ...new Set(notes));
    fs.mkdirSync(runDirectory(), { recursive: true });
    fs.writeFileSync(runDirectory('summary.md'), lines.join('\n') + '\n');
    console.log(`\n${lines.join('\n')}`);
  }
}
