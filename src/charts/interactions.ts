import type { KeyboardEvent } from 'react';
import type { Model } from '../models';

export const hitRadius = 18;

export type Interactions = {
  activeModel: Model | null;
  pinned: Model | null;
  highlighted: string | null;
  hover: (model: Model | null) => void;
  togglePin: (model: Model) => void;
  highlight: (family: string | null) => void;
};

/** SVG buttons share mouse and keyboard activation. */
export function pinHandlers<Row>(
  model: Row,
  togglePin: (model: Row) => void,
) {
  function onClick() {
    togglePin(model);
  }
  return {
    onClick,
    onKeyDown(event: Pick<KeyboardEvent<SVGGElement>, 'key' | 'preventDefault'>) {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        onClick();
      }
    },
  };
}

type Point = { x: number; y: number };

/** A tap can land in both hit circles when their centers are up to two radii apart. */
export function overlappingTargets<T extends Point>(points: readonly T[], selected: T) {
  return points
    .map((point) => ({ point, distance: Math.hypot(point.x - selected.x, point.y - selected.y) }))
    .filter(({ distance }) => distance <= 2 * hitRadius)
    .sort((a, b) => a.distance - b.distance)
    .map(({ point }) => point);
}

/** Resolve overlapping hit areas by distance; later entries win exact ties. */
export function nearestPoint<Row extends Point>(
  points: readonly Row[],
  x: number,
  y: number,
  radius: number,
) {
  let nearest: Row | null = null;
  let distance = radius * radius;
  for (const point of points) {
    const squared = (point.x - x) ** 2 + (point.y - y) ** 2;
    if (squared <= distance) {
      nearest = point;
      distance = squared;
    }
  }
  return nearest;
}
