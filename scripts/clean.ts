import { destroy } from '../environment/deployment.ts';

/** Removes an installation that an interrupted run or --keep left behind. */
await destroy();
