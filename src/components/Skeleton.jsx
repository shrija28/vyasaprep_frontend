import React from 'react';
import './Skeleton.css';

const SkeletonLine = ({ className = '' }) => (
  <span className={`vp-skeleton-line ${className}`.trim()} />
);

const Skeleton = ({
  variant = 'dashboard',
  rows = 4,
  columns = 4,
  className = '',
}) => {
  const classes = `vp-skeleton vp-skeleton-${variant} ${className}`.trim();

  if (variant === 'card') {
    return (
      <div className={classes} aria-hidden="true">
        <div className="vp-skeleton-card-heading">
          <span className="vp-skeleton-block vp-skeleton-avatar" />
          <div className="vp-skeleton-card-title">
            <SkeletonLine className="vp-skeleton-line-medium" />
            <SkeletonLine className="vp-skeleton-line-short" />
          </div>
        </div>
        <SkeletonLine />
        <SkeletonLine className="vp-skeleton-line-long" />
        <SkeletonLine className="vp-skeleton-line-short" />
        <span className="vp-skeleton-block vp-skeleton-action" />
      </div>
    );
  }

  if (variant === 'kpi') {
    return (
      <div className={`${classes} vp-skeleton-kpi`} aria-hidden="true">
        <SkeletonLine className="vp-skeleton-line-short" />
        <SkeletonLine className="vp-skeleton-line-value" />
        <SkeletonLine className="vp-skeleton-line-medium" />
      </div>
    );
  }

  if (variant === 'table') {
    return (
      <div className={classes} aria-hidden="true">
        {Array.from({ length: Math.max(1, rows) }, (_, rowIndex) => (
          <div
            className={`vp-skeleton-table-row${rowIndex === 0 ? ' vp-skeleton-table-header' : ''}`}
            key={rowIndex}
            style={{ '--skeleton-columns': Math.max(1, columns) }}
          >
            {Array.from({ length: Math.max(1, columns) }, (_, columnIndex) => (
              <SkeletonLine
                className={columnIndex === 0 ? 'vp-skeleton-cell-primary' : ''}
                key={columnIndex}
              />
            ))}
          </div>
        ))}
      </div>
    );
  }

  if (variant === 'chart') {
    return (
      <div className={`${classes} vp-skeleton-panel vp-skeleton-chart-compact`} aria-hidden="true">
        <SkeletonLine className="vp-skeleton-line-medium" />
        <span className="vp-skeleton-block vp-skeleton-chart-area" />
      </div>
    );
  }

  return (
    <div className={classes} aria-hidden="true">
      <div className="vp-skeleton-kpis">
        {Array.from({ length: 4 }, (_, index) => (
          <div className="vp-skeleton-kpi" key={index}>
            <SkeletonLine className="vp-skeleton-line-short" />
            <SkeletonLine className="vp-skeleton-line-value" />
            <SkeletonLine className="vp-skeleton-line-medium" />
          </div>
        ))}
      </div>
      <div className="vp-skeleton-dashboard-panels">
        <div className="vp-skeleton-panel vp-skeleton-chart">
          <SkeletonLine className="vp-skeleton-line-medium" />
          <span className="vp-skeleton-block vp-skeleton-chart-area" />
        </div>
        <div className="vp-skeleton-panel">
          <SkeletonLine className="vp-skeleton-line-medium" />
          <SkeletonLine />
          <SkeletonLine className="vp-skeleton-line-long" />
          <SkeletonLine />
          <SkeletonLine className="vp-skeleton-line-short" />
        </div>
      </div>
    </div>
  );
};

export default Skeleton;
