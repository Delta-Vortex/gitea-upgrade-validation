import { MATRIX, actor } from '../../support/matrix.ts';
import { atLeast, changes, expect, quietState, RANK, state, test, unchanged, WebSession, withRoles, type Role } from '../../support/security.ts';

/**
 * The permissions matrix (docs/security/PERMISSIONS-MATRIX.md). Every operation runs with every role,
 * from the lowest to the highest. A refused operation must not change anything in the application, and
 * an allowed one must have an effect. Otherwise the test would not notice an operation that never works.
 */
test.describe('Permissions matrix', { tag: ['@SEC-001', '@SEC-002', '@SEC-003', '@SEC-009'] }, () => {
  for (const [index, entry] of MATRIX.entries()) {
    test(`MATRIX-${String(index + 1).padStart(2, '0')} ${entry.channel}: ${entry.name}, from ${entry.from}`, async ({ as, created, http, newVault, session, sharedVault, sshAs }) => {
      const vault = entry.final ? await withRoles(as.alice, await newVault('final')) : sharedVault;
      const tools = { as, tokens: created.tokens, anonymous: new WebSession(), session, http, sshAs };
      const roles = RANK.filter((role) => (entry.channel !== 'Git SSH' || role !== 'anonymous') && role !== entry.defect?.role);
      const allowed: Partial<Record<Role, boolean>> = {};
      const attempt = async (role: Role, prepared = '') => { allowed[role] = await entry.run(actor(role, vault, tools), prepared); };
      const refused = roles.filter((role) => !atLeast(role, entry.from));
      const prepared = await entry.prepare?.(actor('owner', vault, tools));
      await unchanged(async () => { for (const role of refused) await attempt(role, prepared); });

      for (const role of roles.filter((name) => atLeast(name, entry.from))) {
        const next = await entry.prepare?.(actor('owner', vault, tools));
        const before = entry.changes ? await quietState() : {};
        await attempt(role, next);
        if (entry.changes) expect(changes(before, await state()), `effect as ${role}`).not.toEqual([]);
      }
      expect(allowed).toEqual(Object.fromEntries(roles.map((role) => [role, atLeast(role, entry.from)])));
    });
  }
});
