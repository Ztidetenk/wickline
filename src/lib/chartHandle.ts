/** Imperative actions the chart and composer expose to the rest of the app. Filled in when each mounts. */
export const chartHandle: {
  snapshot?: () => string;
  /** Brings one of Ember's drawings into view and lights it up. False if it isn't on this chart any more. */
  focus?: (id: string) => boolean;
} = {};
export const composerHandle: { focus?: (text?: string) => void } = {};
