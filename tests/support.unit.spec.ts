import net from 'node:net';
import { expect, test } from '@playwright/test';
import { compare } from '../support/compare.ts';
import { MailServer } from '../support/receivers.ts';
import { classify } from '../reporters/summary.ts';

/** The comparison decides whether data was lost, so it is tested itself. */
test.describe('compare', () => {
  const differences = (before: unknown, after: unknown) => compare(before, after).differences.map((d) => d.path);

  test('finds changed, missing and shortened data', () => {
    expect(differences({ a: 1, b: { c: 'x' } }, { a: 1, b: { c: 'y' } })).toEqual(['.b.c']);
    expect(differences({ a: 1, b: 2 }, { a: 1 })).toEqual(['.b']);
    expect(differences({ a: [1, 2] }, { a: [1] })).toEqual(['.a']);
    expect(differences({ a: [{ id: 1 }, { id: 2 }] }, { a: [{ id: 2 }, { id: 1 }] })).toEqual(['.a[0].id', '.a[1].id']);
    expect(differences({ a: null }, { a: {} })).toEqual(['.a']);
    expect(differences({ a: 0 }, { a: '0' })).toEqual(['.a']);
  });

  test('reports new fields separately', () => {
    expect(compare({ a: { b: 1 } }, { a: { b: 1, c: 2 }, d: 3 })).toEqual({ differences: [], added: ['.d', '.a.c'] });
  });
});

test('a strict mail server refuses a sender without angle brackets', async () => {
  const server = new MailServer();
  server.strict = true;
  await server.start(0);
  const { port } = (server as unknown as { server: net.Server }).server.address() as net.AddressInfo;
  const talk = (command: string) => new Promise<string>((resolve) => {
    const socket = net.connect(port, '127.0.0.1');
    let text = '';
    socket.on('data', (chunk) => {
      text += chunk;
      if (text.startsWith('220') && !text.includes('250') && !text.includes('501')) socket.write(`${command}\r\n`);
      else resolve(text.trim().split('\r\n').at(-1)!);
      if (!text.endsWith('ESMTP\r\n')) socket.end();
    });
  });
  expect(await talk('MAIL FROM:<a@example.test> BODY=8BITMIME')).toBe('250 OK');
  expect(await talk('MAIL FROM:a@example.test')).toMatch(/^501/);
  await server.stop();
});

test('only the registered behaviour counts as a known defect', () => {
  const registered = [{ type: 'registered-behaviour', description: 'wrong' }];
  const observed = (description: string) => [...registered, { type: 'observed-behaviour', description }];
  expect(classify('defects-after', observed('wrong'), 1)).toBe('known defect');
  expect(classify('defects-after', observed('wrong in another way'), 1)).toBe('new failure');
  expect(classify('defects-after', observed('wrong'), 2)).toBe('new failure');
  expect(classify('defects-after', registered, 1)).toBe('new failure');
  // A defect that already exists before the upgrade is not a regression of the target version.
  expect(classify('defects-before', observed('wrong'), 1)).toBe('new failure');
  expect(classify('upgraded', [], 1)).toBe('new failure');
});
