import { buildPreflight } from './domain.mjs';
import { seedState } from './seed.mjs';

const state = seedState();
const preflight = buildPreflight(state.memories, {
  agent: 'fresh-coding-agent',
  task: 'Add automatic retries to payment creation after timeouts',
  tags: ['payments', 'retry', 'idempotency']
});

console.log(preflight.contextPacket);
console.log('\nRetrieved memory:');
for (const item of preflight.retrieved) {
  console.log(`- ${item.title} (${item.kind}, score ${item.score})`);
}
