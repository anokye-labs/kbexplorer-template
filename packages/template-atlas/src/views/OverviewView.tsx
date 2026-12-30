import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import {
  Title1,
  Subtitle2,
  Caption1,
  Body1,
  Body1Strong,
  Card,
  CardHeader,
  CounterBadge,
  Badge,
  Button,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import {
  ArrowLeftRegular,
} from '@fluentui/react-icons';
import type { KBGraph, KBConfig, KBNode, Cluster } from '../types';
import { NodeVisual } from '../components/NodeVisual';
import { clusterTokenStyle } from '../theme/clusterTokens';

export interface OverviewViewProps {
  graph: KBGraph;
  config: KBConfig;
}

/** Group nodes by cluster id, preserving cluster ordering. */
function groupByCluster(
  nodes: KBNode[],
  clusters: Cluster[]
): { cluster: Cluster; nodes: KBNode[] }[] {
  const map = new Map<string, KBNode[]>();
  for (const node of nodes) {
    const list = map.get(node.cluster) ?? [];
    list.push(node);
    map.set(node.cluster, list);
  }
  return clusters
    .filter(c => map.has(c.id))
    .map(cluster => ({ cluster, nodes: map.get(cluster.id)! }));
}

const useStyles = makeStyles({
  root: {
    paddingTop: tokens.spacingVerticalXXL,
    paddingBottom: tokens.spacingVerticalXXL,
    paddingLeft: tokens.spacingHorizontalXXL,
    paddingRight: tokens.spacingHorizontalXXL,
    maxWidth: '1200px',
    marginLeft: 'auto',
    marginRight: 'auto',
  },
  title: {
    display: 'block',
    marginBottom: tokens.spacingVerticalS,
  },
  subtitle: {
    display: 'block',
    color: tokens.colorNeutralForeground3,
    marginBottom: tokens.spacingVerticalS,
  },
  stats: {
    display: 'block',
    color: tokens.colorNeutralForeground3,
    marginBottom: tokens.spacingVerticalXXL,
  },
  cluster: {
    marginBottom: tokens.spacingVerticalXXL,
  },
  clusterHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: tokens.spacingHorizontalS,
    marginBottom: tokens.spacingVerticalM,
  },
  clusterName: {
    margin: 0,
    // Clears the navigator when it is docked at the top.
    scrollMarginTop: `calc(var(--kbe-top-inset, 0px) + ${tokens.spacingVerticalM})`,
    lineHeight: 1,
  },
  clusterDot: {
    width: '10px',
    height: '10px',
    borderRadius: tokens.borderRadiusCircular,
    flexShrink: 0,
    display: 'inline-block',
  },
  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
    gap: tokens.spacingHorizontalL,
    '@media (max-width: 768px)': {
      gridTemplateColumns: '1fr',
    },
  },
  cardLink: {
    display: 'block',
    color: 'inherit',
    textDecorationLine: 'none',
    borderRadius: tokens.borderRadiusLarge,
  },
  card: {
    height: '100%',
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderRadius: tokens.borderRadiusLarge,
  },
  cardInner: {
    display: 'flex',
    alignItems: 'center',
    gap: tokens.spacingHorizontalM,
  },
  cardBody: {
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalXXS,
    minWidth: 0,
    flex: 1,
  },
  cardTitle: {
    display: '-webkit-box',
    WebkitLineClamp: 2,
    WebkitBoxOrient: 'vertical',
    overflow: 'hidden',
  },
  cardMeta: {
    display: 'flex',
    alignItems: 'center',
    gap: tokens.spacingHorizontalS,
  },
});

export function OverviewView({ graph, config }: OverviewViewProps) {
  const classes = useStyles();
  const groups = groupByCluster(graph.nodes, graph.clusters);

  // `#/overview?cluster=<id>` opens the cards at that cluster.
  const requestedCluster = new URLSearchParams(useLocation().search).get('cluster');
  const requestedHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    requestedHeading.current?.scrollIntoView();
    requestedHeading.current?.focus({ preventScroll: true });
  }, [requestedCluster]);

  return (
    <div className={classes.root}>
      <div style={{ marginBottom: tokens.spacingVerticalM }}>
        <Button appearance="subtle" icon={<ArrowLeftRegular />} as="a" href="#/">
          Home
        </Button>
      </div>
      <Title1 as="h1" className={classes.title}>{config.title}</Title1>
      {config.subtitle && (
        <Body1 className={classes.subtitle}>{config.subtitle}</Body1>
      )}
      <Caption1 className={classes.stats} as="p">
        {graph.nodes.length} nodes · {graph.edges.length} edges · {groups.length} clusters
      </Caption1>

      {groups.map(({ cluster, nodes }) => (
        <section
          key={cluster.id}
          className={classes.cluster}
          style={clusterTokenStyle(cluster.tokens)}
        >
          <div className={classes.clusterHeader}>
            <span
              className={classes.clusterDot}
              style={{ background: cluster.color }}
            />
            <h2
              className={classes.clusterName}
              ref={cluster.id === requestedCluster ? requestedHeading : undefined}
              tabIndex={-1}
            >
              <Subtitle2>{cluster.name}</Subtitle2>
            </h2>
          </div>

          <div className={classes.grid}>
            {nodes.map(node => (
              <a
                key={node.id}
                href={`#/node/${encodeURIComponent(node.id)}`}
                className={classes.cardLink}
                aria-label={node.title}
              >
                <Card
                  appearance="filled-alternative"
                  className={classes.card}
                  role="presentation"
                >
                  <CardHeader
                    image={
                      <NodeVisual
                        node={node}
                        mode={config.visuals.mode}
                        surface="card"
                        source={config.source}
                      />
                    }
                    header={
                      <Body1Strong className={classes.cardTitle}>
                        {node.title}
                      </Body1Strong>
                    }
                    description={
                      <div className={classes.cardMeta}>
                        {node.connections.length > 0 && (
                          <CounterBadge
                            count={node.connections.length}
                            appearance="filled"
                            color="informative"
                            size="small"
                          />
                        )}
                        <Badge
                          appearance="tint"
                          color="informative"
                          size="small"
                        >
                          {cluster.name}
                        </Badge>
                      </div>
                    }
                  />
                </Card>
              </a>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
