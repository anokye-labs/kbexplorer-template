declare module 'virtual:brief-snapshot' {
  import type { KBGraph } from '@anokye-labs/kbexplorer-core';
  import type { BriefRepository } from './briefing-model';
  const snapshot: { graph: KBGraph; repository: BriefRepository | null };
  export default snapshot;
}
