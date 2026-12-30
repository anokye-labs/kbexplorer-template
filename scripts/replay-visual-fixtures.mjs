export const PAGES_BADGE_URL =
  'https://github.com/anokye-labs/kbexplorer-template/actions/workflows/github-pages.yml/badge.svg';

export async function replayPagesBadge(context, svg) {
  await context.route(PAGES_BADGE_URL, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'image/svg+xml',
      body: svg,
    });
  });
}
