import React from 'react';
import { publicFile } from '../utils/published';

const SHEETS = [
  ['/reference/groundfloor.jpeg', 'Ground floor', 'Porch, living, kitchen, two bedrooms, bath, open shaft and stairs'],
  ['/reference/1stfloor.jpeg', '1st floor', 'Terrace, open living and kitchen, two bedrooms, two baths, open shaft and stairs'],
  ['/reference/elevation.jpeg', 'The site', 'The structure as built: porch bay, twin arches, terrace, stairwell and mumty'],
];

/** The architect's drawings and the site photo everything else is based on. */
export const ReferenceGallery: React.FC = () => (
  <div className="reference">
    {SHEETS.map(([src, title, note]) => (
      <figure key={src}>
        <a href={publicFile(src)} target="_blank" rel="noreferrer" title="Open full size">
          <img src={publicFile(src)} alt={title} />
        </a>
        <figcaption>
          <strong>{title}</strong>
          {note}
        </figcaption>
      </figure>
    ))}
  </div>
);
