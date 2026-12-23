import styles from './TrendLine.module.css';
import { axisOf, type Trend } from './trend';

interface TrendLineProps {
  /** With at least two workouts. */
  points: Trend['points'];
  /** The whole line in words. */
  label: string;
  /** What stands beside the line at a value. */
  format: (value: number) => string;
  formatDate: (iso: string) => string;
}

/** Values over time. The line is an SVG; its numbers are text of the page, so they stay readable at any width. */
export function TrendLine({ points, label, format, formatDate }: TrendLineProps) {
  const values = points.map(({ value }) => value);
  const [lowest, highest] = values.reduce(
    ([low, high], value) => [Math.min(low, value), Math.max(high, value)],
    [values[0], values[0]],
  );
  const ticks = axisOf(lowest, highest);
  const [bottom, top] = [ticks[0], ticks.at(-1)!];
  const height = (value: number) => ((top - value) / (top - bottom)) * 100;

  const times = points.map(({ finishedAt }) => Date.parse(finishedAt));
  const [start, end] = [times[0], times.at(-1)!];
  const spots = points.map(({ value }, at) => ({
    // At the same moment they would be on top of each other.
    x: end > start ? ((times[at] - start) / (end - start)) * 100 : (at / (points.length - 1)) * 100,
    y: height(value),
  }));
  const last = spots.at(-1)!;
  const [firstDate, lastDate] = [points[0], points.at(-1)!].map(({ finishedAt }) => formatDate(finishedAt));

  return (
    <div className={styles.trend}>
      <div className={styles.values} aria-hidden="true">
        {ticks.map((tick) => (
          <span key={tick} className="figure" style={{ top: `${height(tick)}%` }}>
            {format(tick)}
          </span>
        ))}
        {/* Gives the column the width of its longest number. */}
        <span className={`figure ${styles.width}`}>
          {ticks.map(format).reduce((longest, text) => (text.length > longest.length ? text : longest))}
        </span>
      </div>
      <svg className={styles.plot} role="img" aria-label={label}>
        {ticks.map((tick) => (
          <line key={tick} className={styles.grid} x1="0" x2="100%" y1={`${height(tick)}%`} y2={`${height(tick)}%`} />
        ))}
        {/* Not one polyline: that takes no percentages, and needs the width in pixels. */}
        {spots.slice(1).map((spot, at) => (
          <line
            key={at}
            data-part
            className={styles.line}
            x1={`${spots[at].x}%`}
            y1={`${spots[at].y}%`}
            x2={`${spot.x}%`}
            y2={`${spot.y}%`}
          />
        ))}
        <circle className={styles.last} cx={`${last.x}%`} cy={`${last.y}%`} r="6" />
      </svg>
      <div className={styles.dates} aria-hidden="true">
        <span>{firstDate !== lastDate && firstDate}</span>
        <span>{lastDate}</span>
      </div>
    </div>
  );
}
