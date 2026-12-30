# kbexplorer-template

Interactive Knowledge Base Explorer — turn any GitHub repository into a navigable knowledge graph.

[![Deploy to GitHub Pages](https://github.com/anokye-labs/kbexplorer-template/actions/workflows/github-pages.yml/badge.svg)](https://github.com/anokye-labs/kbexplorer-template/actions/workflows/github-pages.yml)

**Live demo:** [anokye-labs.github.io/kbexplorer-template](https://anokye-labs.github.io/kbexplorer-template/)

**kbexplorer** presents a repository as a graph you can explore. It turns issues, pull requests, source files and documentation into linked pages, and shows them as cards, as a map, or as a reading view with links between topics.

![The kbexplorer home page](review/baselines/home--dark--desktop.png)

## Quick start

Add it to your own repository (Node.js 22.12 or later):

```bash
npx @anokye-labs/kbx init    # adds the template to .kbx/ and asks a few questions
npx @anokye-labs/kbx dev     # serves your repository at http://localhost:5173
```

Or work on the template itself:

```bash
git clone https://github.com/anokye-labs/kbexplorer-template.git
cd kbexplorer-template
npm install
npm run dev
```

## Documentation

| To | Read |
|---|---|
| Set up, step by step | [Getting Started](https://anokye-labs.github.io/kbexplorer-template/#/node/wiki-getting-started) |
| Configure, write content, deploy | [Template Handbook](https://anokye-labs.github.io/kbexplorer-template/#/node/handbook) |
| Look up `config.yaml` settings | [Configuration](https://anokye-labs.github.io/kbexplorer-template/#/node/wiki-configuration) |
| Use the command line | [kbexplorer CLI](https://github.com/anokye-labs/kbexplorer-cli) |
| Understand the code | [Subsystems](https://github.com/anokye-labs/kbexplorer-template/blob/main/docs/SUBSYSTEMS.md) and [Architecture Deep Dive](https://anokye-labs.github.io/kbexplorer-template/#/node/wiki-deep-dive) |
| Load data from other sources | [Providers](https://github.com/anokye-labs/kbexplorer-template/blob/main/docs/providers.md) and [people feeds](https://github.com/anokye-labs/kbexplorer-template/blob/main/docs/byo-people-feed.md) |
| Pin a version | [Compatibility](https://github.com/anokye-labs/kbexplorer-template/blob/main/docs/compatibility.md) and [Changelog](https://github.com/anokye-labs/kbexplorer-template/blob/main/CHANGELOG.md) |
| Contribute | [Contributing](https://github.com/anokye-labs/kbexplorer-template/blob/main/CONTRIBUTING.md) and [Testing](https://github.com/anokye-labs/kbexplorer-template/blob/main/TESTING.md) |

Pages from `content/` open in the live demo, because they link to each other by topic id, which GitHub cannot follow.

## Development

```bash
npm run build     # type-check and bundle into dist/
npm run lint
npm test
npm run test:e2e  # browser tests
```

The app is in [`packages/template-atlas/`](https://github.com/anokye-labs/kbexplorer-template/blob/main/packages/template-atlas/README.md). Graph logic lives in [`@anokye-labs/kbexplorer-engine`](https://github.com/anokye-labs/kbexplorer-engine), not here.

## License

[MIT](https://github.com/anokye-labs/kbexplorer-template/blob/main/LICENSE)
