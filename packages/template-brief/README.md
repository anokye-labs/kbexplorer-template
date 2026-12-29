# Execution Briefing

The `/brief` workspace is the decision-focused presentation for the shared `KBGraph` contract. It prioritizes explicit blocking relationships, groups source status, and keeps each signal one selection away from its connected evidence. The visual and interaction direction is defined in [`docs/web-template-experience-briefs.md`](../../docs/web-template-experience-briefs.md).

## Local checks

```sh
npm run build --workspace @anokye-labs/kbexplorer-template-brief
npm run test --workspace @anokye-labs/kbexplorer-template-brief
npm run test:e2e --workspace @anokye-labs/kbexplorer-template-brief
```

`App` accepts the public `KBGraph` type along with `loading`, `ready`, or `error` state, so the presentation can be tested independently from data acquisition. The browser entrypoint loads the repository graph; the unit suite uses a deterministic contract fixture.

## Engine loading integration

This workspace consumes `@anokye-labs/kbexplorer-engine@^0.2.0` through the documented `@anokye-labs/kbexplorer-engine/browser` entrypoint. It forwards only the public `VITE_GH_API_BASE` setting through `EngineEnv` for the local GitHub twin; it does not import Engine internals or embed private tokens.
