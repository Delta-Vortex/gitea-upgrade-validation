import fs from 'node:fs';
import type { FullResult, Reporter, Suite, TestCase } from '@playwright/test/reporter';
import { config, runDirectory } from '../environment/config.ts';
import { recordedDurations } from '../environment/durations.ts';

type Annotations = { type: string; description?: string }[];
const DEFECT = 'issue';
const REGISTERED = 'registered-behaviour';
const OBSERVED = 'observed-behaviour';

/** Order of the stages in a run. */
const ORDER = ['baseline', 'recovered', 'upgraded', 'restarted', 'rolled-back', 'window', 'defects-before', 'defects-after'];

const find = (annotations: Annotations, type: string) => annotations.findLast((a) => a.type === type)?.description;

/** A failure is a known defect only if the target version does exactly what the bug report says. */
export function classify(project: string, annotations: Annotations, errors: number): 'known defect' | 'new failure' {
  const registered = find(annotations, REGISTERED);
  const same = registered !== undefined && find(annotations, OBSERVED) === registered && errors === 1;
  return project === 'defects-after' && same ? 'known defect' : 'new failure';
}

/** Writes summary.md: results per stage, failures with their class, and the durations. */
export default class SummaryReporter implements Reporter {
  private suite!: Suite;

  onBegin(_config: unknown, suite: Suite): void {
    this.suite = suite;
  }

  onEnd(_result: FullResult): void {
    const lines = [`## Gitea ${config.currentVersion} to ${config.targetVersion}`, '', '| Stage | Passed | Failed | Not run |', '|---|---|---|---|'];
    const failures: string[] = [];
    const notes: string[] = [];
    let known = 0;
    let fresh = 0;
    for (const project of [...this.suite.suites].sort((a, b) => ORDER.indexOf(a.title) - ORDER.indexOf(b.title))) {
      const tests = project.allTests();
      const count = (outcome: ReturnType<TestCase['outcome']>) => tests.filter((t) => t.outcome() === outcome).length;
      lines.push(`| ${project.title} | ${count('expected')} | ${count('unexpected') + count('flaky')} | ${count('skipped')} |`);
      for (const test of tests) {
        const result = test.results.at(-1);
        const annotations = [...test.annotations, ...(result?.annotations ?? [])];
        const title = test.titlePath().slice(3).join(' › ');
        if (test.outcome() === 'unexpected') {
          const kind = classify(project.title, annotations, result?.errors.length ?? 0);
          if (kind === 'known defect') known++;
          else fresh++;
          const reason = find(annotations, OBSERVED) ?? (result?.errors[0]?.message ?? result?.status ?? '').replace(/\u001b\[[0-9;]*m/g, '').split('\n')[0];
          failures.push(`| ${[project.title, kind, find(annotations, DEFECT) ?? '-', title, reason].map(escape).join(' | ')} |`);
        } else if (project.title === 'defects-after') notes.push(`- Passed, so the defect does not exist in ${config.targetVersion}: ${title}`);
        for (const note of annotations.filter((a) => a.type === 'new API fields')) notes.push(`- New API fields: ${note.description}`);
      }
    }
    if (failures.length) lines.push('', '| Stage | Class | Defect | Test | Observed |', '|---|---|---|---|---|', ...failures);
    if (notes.length) lines.push('', ...notes);
    for (const [scenario, { operations, decisions }] of Object.entries(recordedDurations())) {
      lines.push('', `### Maintenance window: ${scenario}`, '', `With ${config.bulkComments} bulk comments and ${config.bulkMegabytes} MB of bulk Git data. Downtime is the time on the clock since the shutdown began, including the test suites.`);
      lines.push('', '| Decision | Downtime in seconds |', '|---|---|', ...Object.entries(decisions).map(([name, seconds]) => `| **${name}** | **${seconds}** |`));
      lines.push('', '| Operation | Seconds | Downtime at its end |', '|---|---|---|', ...operations.map((o) => `| ${o.name} | ${o.seconds} | ${o.downtime} |`));
    }
    fs.writeFileSync(runDirectory('summary.md'), lines.join('\n') + '\n');
    fs.writeFileSync(runDirectory('summary.json'), JSON.stringify({ knownDefects: known, newFailures: fresh }) + '\n');
    console.log(`\n${lines.join('\n')}`);
  }
}

const escape = (text: string) => text.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
