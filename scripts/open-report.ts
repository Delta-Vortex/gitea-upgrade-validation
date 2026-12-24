import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { root } from '../environment/config.ts';

const results = path.join(root, 'test-results');
const reports = fs.existsSync(results) ? fs.readdirSync(results).map((run) => path.join(results, run, 'report')).filter((dir) => fs.existsSync(dir)) : [];
const latest = reports.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
if (!latest) throw new Error('There is no report yet. Run "npm run validate" first.');
spawnSync(process.execPath, [path.join(root, 'node_modules', '@playwright', 'test', 'cli.js'), 'show-report', latest], { stdio: 'inherit' });
