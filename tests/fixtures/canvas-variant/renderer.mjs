export function render(state, container, { createSafeLink }) {
  const heading = document.createElement('h2');
  heading.textContent = 'Relationships';
  container.append(heading);
  for (const edge of state.metadata.sample.edges) {
    const row = document.createElement('p');
    row.textContent = `${edge.from} -> ${edge.to}`;
    if (edge.url) row.append(' ', createSafeLink(edge.url, 'Relationship link'));
    container.append(row);
  }
}
